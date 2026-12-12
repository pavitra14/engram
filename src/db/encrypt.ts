/**
 * Gets the database file ready for SQLCipher before PowerSync opens it (#51).
 *
 * A plain file is copied into an encrypted one with SQLCipher's own export, the copy is
 * opened with the key and every table's rows are counted against the original, and only
 * then is it moved over the plain file. Anything short of that leaves the plain file as
 * it was, to try again on the next launch.
 *
 * An encrypted file that the key can't open (it came from another phone without its key)
 * is moved to `unreadable/`, never deleted, and the app starts empty with a message.
 */
import { open } from '@op-engineering/op-sqlite';
import { Directory, File, Paths } from 'expo-file-system';

import { cipher } from '@/lib/crypto';
import { databasePlan, mayMakeKey, sameCounts, tablesToCompare, unreadableFolder, wrongKey } from '@/lib/crypto.logic';
import { SNAPSHOT_SEALED } from '@/lib/restorePoint.logic';

type Conn = ReturnType<typeof open>;

export type Prepared = {
  /** The key to open the database with, or null to open it plain. */
  key: string | null;
  /** True when a database the key couldn't open was moved aside on this launch. */
  movedAside: boolean;
  /** What happened, for the log. */
  note: string;
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function remove(path: string): void {
  try {
    const f = new File(`file://${path}`);
    if (f.exists) f.delete();
  } catch {
    // Not there is fine.
  }
}

async function counts(db: Conn): Promise<Record<string, number>> {
  const rows = (await db.execute("SELECT name, rootpage FROM sqlite_master WHERE type = 'table'")).rows as { name: string; rootpage: number }[];
  const out: Record<string, number> = {};
  for (const name of tablesToCompare(rows)) {
    const r = (await db.execute(`SELECT count(*) AS n FROM "${name.replace(/"/g, '""')}"`)).rows[0] as { n: number };
    out[name] = Number(r.n);
  }
  return out;
}

/** Copies the plain file into `<name>.enc`, checks it and swaps it in. True when the database is now encrypted. */
async function encryptInPlace(location: string, name: string, key: string): Promise<boolean> {
  const c = cipher();
  if (!c) return false;
  const encName = `${name}.enc`;
  const path = `${location}/${name}`;
  const encPath = `${location}/${encName}`;
  for (const p of [encPath, `${encPath}-wal`, `${encPath}-shm`, `${encPath}-journal`]) remove(p);

  let before: Record<string, number>;
  const plain = open({ name, location });
  try {
    // Everything written so far goes into the main file, so the export sees it all.
    await plain.execute('PRAGMA wal_checkpoint(TRUNCATE)');
    const version = Number(((await plain.execute('PRAGMA user_version')).rows[0] as { user_version?: number })?.user_version ?? 0) | 0;
    before = await counts(plain);
    await plain.execute('ATTACH DATABASE ? AS enc KEY ?', [encPath, key]);
    try {
      await plain.execute("SELECT sqlcipher_export('enc')");
      await plain.execute(`PRAGMA enc.user_version = ${version}`);
    } finally {
      await plain.execute('DETACH DATABASE enc');
    }
  } finally {
    plain.close();
  }

  const copy = open({ name: encName, location, encryptionKey: key });
  let after: Record<string, number>;
  try {
    after = await counts(copy);
    const check = (await copy.execute('PRAGMA quick_check')).rows[0] as Record<string, unknown>;
    if (Object.values(check)[0] !== 'ok') throw new Error('the encrypted copy failed its check');
  } finally {
    copy.close();
  }
  if (!sameCounts(before, after)) {
    remove(encPath);
    throw new Error('the encrypted copy is missing rows');
  }
  // Nothing has the plain file open now. Its journal files go first, so the encrypted file
  // never sits beside a plain WAL under the real name.
  remove(`${path}-wal`);
  remove(`${path}-shm`);
  c.replaceFile(encPath, path);
  return true;
}

/** Whether the key opens the file. A wrong key throws "file is not a database"; other errors are thrown on. */
async function opensWithKey(location: string, name: string, key: string): Promise<boolean> {
  let db: Conn | null = null;
  try {
    db = open({ name, location, encryptionKey: key });
    await db.execute('SELECT count(*) FROM sqlite_master');
    return true;
  } catch (e) {
    if (wrongKey(message(e))) return false;
    throw e;
  } finally {
    db?.close();
  }
}

/** Moves the database, its journal files and the media folder to `unreadable/<time>/`. */
function moveAside(location: string, name: string): void {
  const dest = new Directory(Paths.document, unreadableFolder(Date.now()));
  dest.create({ idempotent: true, intermediates: true });
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      const f = new File(`file://${location}/${name}${suffix}`);
      if (f.exists) f.move(dest);
    } catch (e) {
      console.log('engram: could not move a database file aside', message(e));
    }
  }
  try {
    const media = new Directory(Paths.document, 'media');
    if (media.exists) media.move(dest);
  } catch (e) {
    console.log('engram: could not move the media folder aside', message(e));
  }
}

/** A count kept in a small file beside the database's folder, across launches. Pass a number to set it. */
function counter(name: string, set?: number): number {
  const f = new File(Paths.document, name);
  try {
    if (set !== undefined) {
      if (!f.exists) f.create();
      f.write(String(set));
      return set;
    }
    return f.exists ? Number(f.textSync()) || 0 : 0;
  } catch {
    return 0;
  }
}

/** How many launches tried to encrypt the database and failed. */
const failedTries = (set?: number) => counter('db-encrypt-tries', set);
/** How many launches waited for Block Store to hand back the key for a waiting snapshot. */
const keyWaits = (set?: number) => counter('key-wait-tries', set);

/** True when Android put back a sealed backup snapshot (#50), which only the old phone's key opens. */
function sealedSnapshotWaiting(): boolean {
  try {
    return new File(new Directory(Paths.document, 'backup'), SNAPSHOT_SEALED).exists;
  } catch {
    return false;
  }
}

let encrypted = false;

/** Whether the database was opened encrypted on this launch. */
export const databaseEncrypted = (): boolean => encrypted;

export async function prepareDatabase(location: string, name: string): Promise<Prepared> {
  const done = await prepare(location, name);
  encrypted = done.key !== null;
  return done;
}

async function prepare(location: string, name: string): Promise<Prepared> {
  const c = cipher();
  if (!c) return { key: null, movedAside: false, note: 'no encryption in this build' };
  const header = c.fileHeader(`${location}/${name}`, 16);
  const plan = databasePlan(header, true);

  let key: string;
  const snapshotWaiting = plan !== 'encrypted' && sealedSnapshotWaiting();
  const waited = snapshotWaiting ? keyWaits() : 0;
  try {
    // A new key may be made only while nothing is encrypted yet, and not while the old
    // phone's snapshot waits for the old key from Block Store.
    key = await c.databaseKey(mayMakeKey(plan, { snapshotWaiting, waited }));
  } catch (e) {
    // No key right now. A plain or missing file opens plain; an encrypted one can't open,
    // and is left exactly where it is for the next launch.
    if (plan === 'encrypted') throw new Error(`The key for your notes is not available right now (${message(e)}). Try again in a moment.`);
    if (snapshotWaiting) keyWaits(waited + 1);
    return { key: null, movedAside: false, note: `no key: ${message(e)}` };
  }
  if (waited) keyWaits(0);

  if (plan === 'fresh') return { key, movedAside: false, note: 'new encrypted database' };
  if (plan === 'encrypt') {
    const tries = failedTries();
    // A copy that fails the same way every time would cost a full copy on every launch; stop after three.
    if (tries >= 3) return { key: null, movedAside: false, note: 'left plain after three failed tries' };
    try {
      const done = await encryptInPlace(location, name, key);
      return done ? { key, movedAside: false, note: 'database encrypted' } : { key: null, movedAside: false, note: 'left plain' };
    } catch (e) {
      remove(`${location}/${name}.enc`);
      failedTries(tries + 1);
      return { key: null, movedAside: false, note: `left plain: ${message(e)}` };
    }
  }
  if (await opensWithKey(location, name, key)) return { key, movedAside: false, note: 'encrypted database' };
  moveAside(location, name);
  return { key, movedAside: true, note: 'moved a database this key cannot open to unreadable/' };
}
