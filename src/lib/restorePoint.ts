/**
 * The Google backup snapshot (#50). See restorePoint.logic.ts for what it holds and
 * plugins/withBackupRules.js for what Android sends.
 *
 * The snapshot is written when Engram goes to the background after notes changed, at
 * most every ten minutes, and right after an import. A write goes to a .tmp file first
 * and replaces the old snapshot only once it is complete.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import type { Db } from '@/db/db';

import * as repo from '@/db/repo';

import { applySettings, makeBackup, parseBackup, readSettings, restoreBackup } from './backup.logic';
import { subscribeData } from './bus';
import { canEncrypt, keyReachable, openBytes, sealBytes } from './crypto';
import { UNREADABLE_KEY, unreadableFolder } from './crypto.logic';
import {
  RESTORE_BIG_KEY,
  RESTORE_BYTES_KEY,
  RESTORE_DONE_KEY,
  RESTORE_LAST_KEY,
  RESTORE_ON_KEY,
  RESTORE_WAITING_KEY,
  SNAPSHOT_LIMIT,
  SNAPSHOT_PLAIN,
  SNAPSHOT_SEALED,
  restoreOn,
  snapshotDue,
} from './restorePoint.logic';

const folder = () => new Directory(Paths.document, 'backup');
const sealedFile = () => new File(folder(), SNAPSHOT_SEALED);
const plainFile = () => new File(folder(), SNAPSHOT_PLAIN);

// Anything written since launch, or since the last snapshot, makes the next one due.
let changed = true;
let watching = false;
let writing: Promise<void> | null = null;

function watch(): void {
  if (watching) return;
  watching = true;
  subscribeData(() => {
    changed = true;
  });
}

function remove(f: File): void {
  try {
    if (f.exists) f.delete();
  } catch {
    // Left for the next write to replace.
  }
}

/** Writes the snapshot if it is due. `force` skips the ten-minute wait (after an import). */
export function writeRestorePoint(db: Db, { force = false }: { force?: boolean } = {}): Promise<void> {
  watch();
  if (writing) return writing;
  writing = write(db, force)
    .catch((e) => console.log('engram: backup snapshot not written', e instanceof Error ? e.message : String(e)))
    .finally(() => {
      writing = null;
    });
  return writing;
}

async function write(db: Db, force: boolean): Promise<void> {
  if (!restoreOn(await repo.getMeta(db, RESTORE_ON_KEY))) {
    remove(sealedFile());
    remove(plainFile());
    return;
  }
  const last = Number(await repo.getMeta(db, RESTORE_LAST_KEY)) || 0;
  const now = Date.now();
  const waiting = (await repo.getMeta(db, RESTORE_WAITING_KEY)) === '1';
  if (!snapshotDue({ changed: changed || (!sealedFile().exists && !plainFile().exists), last, now, force, waiting })) return;
  changed = false;
  try {
    await writeSnapshot(db, now);
  } catch (e) {
    // Not written: the next time Engram goes to the background tries again.
    changed = true;
    throw e;
  }
}

async function writeSnapshot(db: Db, now: number): Promise<void> {

  const backup = await makeBackup(db, now);
  backup.settings = await readSettings(db);
  const gz = gzipSync(strToU8(JSON.stringify(backup)), { level: 6 });
  const sealed = canEncrypt() ? await sealBytes(gz) : null;
  const body = sealed ?? '';
  const size = sealed ? sealed.length : gz.length;
  if (size > SNAPSHOT_LIMIT) {
    await repo.setMeta(db, RESTORE_BIG_KEY, '1');
    return;
  }

  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true });
  const target = sealed ? sealedFile() : plainFile();
  const tmp = new File(dir, `${target.name}.tmp`);
  remove(tmp);
  tmp.create();
  if (sealed) await tmp.write(body);
  else await tmp.write(gz);
  remove(target);
  await tmp.move(target);
  // Only one kind of snapshot is ever kept.
  remove(sealed ? plainFile() : sealedFile());

  await repo.setMeta(db, RESTORE_LAST_KEY, String(now));
  await repo.setMeta(db, RESTORE_BYTES_KEY, String(size));
  await repo.setMeta(db, RESTORE_BIG_KEY, '');
}

/** Switches the snapshot on or off. Off deletes it, so Android has nothing of Engram's to send. */
export async function setRestorePoint(db: Db, on: boolean): Promise<void> {
  await repo.setMeta(db, RESTORE_ON_KEY, on ? 'on' : 'off');
  changed = true;
  if (on) await writeRestorePoint(db, { force: true });
  else {
    remove(sealedFile());
    remove(plainFile());
    await repo.setMeta(db, RESTORE_LAST_KEY, '');
    await repo.setMeta(db, RESTORE_BYTES_KEY, '');
    await repo.setMeta(db, RESTORE_BIG_KEY, '');
  }
}

export type RestorePointStatus = { on: boolean; last: number; bytes: number; big: boolean; encrypted: boolean };

export async function restorePointStatus(db: Db): Promise<RestorePointStatus> {
  return {
    on: restoreOn(await repo.getMeta(db, RESTORE_ON_KEY)),
    last: Number(await repo.getMeta(db, RESTORE_LAST_KEY)) || 0,
    bytes: Number(await repo.getMeta(db, RESTORE_BYTES_KEY)) || 0,
    big: (await repo.getMeta(db, RESTORE_BIG_KEY)) === '1',
    encrypted: sealedFile().exists,
  };
}

/**
 * Reads a snapshot that Android put back on a new phone into the empty database.
 * Returns how many notes came back. A snapshot this phone's key can't open is moved to
 * unreadable/ and the person is told once, as for a database.
 */
export async function restoreFromPoint(db: Db): Promise<number> {
  const sealed = sealedFile();
  const plain = plainFile();
  let gz: Uint8Array;
  if (sealed.exists) {
    try {
      gz = await openBytes(sealed.textSync());
    } catch (e) {
      console.log('engram: backup snapshot could not be opened', e instanceof Error ? e.message : String(e));
      if (!(await keyReachable())) {
        // The old phone's key hasn't come back from Block Store yet. The snapshot stays, is
        // never written over, and is read on a later launch.
        await repo.setMeta(db, RESTORE_WAITING_KEY, '1');
        return 0;
      }
      await repo.setMeta(db, RESTORE_WAITING_KEY, '');
      const aside = new Directory(Paths.document, unreadableFolder(Date.now()));
      aside.create({ intermediates: true, idempotent: true });
      await sealed.move(aside);
      await repo.setMeta(db, UNREADABLE_KEY, String(Date.now()));
      return 0;
    }
  } else if (plain.exists) {
    gz = plain.bytesSync();
  } else {
    return 0;
  }
  const data = parseBackup(strFromU8(gunzipSync(gz)));
  await repo.setMeta(db, RESTORE_WAITING_KEY, '');
  // Pictures and recordings were never in the snapshot. A note keeps its file's path, so it shows that the file is
  // missing, and a full backup imported later puts the file back (restoreBackup's `missing`).
  const done = await restoreBackup(db, data, async (t) => t.media_path);
  await applySettings(db, data.settings);
  await repo.setMeta(db, RESTORE_DONE_KEY, String(done.added));
  restoredIds = done.ids;
  return done.added;
}

let restoredIds: string[] = [];

/** The notes the snapshot brought back on this launch, once, so their reminders get alarms on this phone. */
export function takeRestoredIds(): string[] {
  const ids = restoredIds;
  restoredIds = [];
  return ids;
}
