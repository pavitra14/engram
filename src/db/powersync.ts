/**
 * Opens the database on the phone.
 *
 * It is a PowerSync database: SQLite on the device, shaped so that it can later
 * sync with Postgres (Supabase, for example) by connecting a backend. Today no
 * backend is connected and every table is local-only, so nothing leaves the phone.
 */
import { ANDROID_DATABASE_PATH, ANDROID_FILES_PATH, IOS_DOCUMENT_PATH, open } from '@op-engineering/op-sqlite';
import { column, PowerSyncDatabase, Schema, Table } from '@powersync/react-native';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { NativeModules, Platform } from 'react-native';

import { UNREADABLE_KEY } from '@/lib/crypto.logic';
import { RESTORE_WAITING_KEY, shouldRestore } from '@/lib/restorePoint.logic';

import type { Db } from './db';
import { prepareDatabase } from './encrypt';
import { importLegacy } from './legacy';
import * as repo from './repo';
import { INDEXES, TABLES, type TableName } from './schema';

const FILE = 'engram-v3.sqlite';
/** The file version 0.2 and earlier kept their thoughts in. */
const LEGACY_FILE = 'engram.db';

function schema(): Schema {
  const tables: Record<string, Table> = {};
  for (const name of Object.keys(TABLES) as TableName[]) {
    const cols: Record<string, (typeof column)[keyof typeof column]> = {};
    for (const [c, type] of Object.entries(TABLES[name])) cols[c] = column[type];
    tables[name] = new Table(cols, { localOnly: true, indexes: INDEXES[name] });
  }
  return new Schema(tables);
}

type Runner = {
  execute: (sql: string, params?: unknown[]) => Promise<unknown>;
  getAll: <T>(sql: string, params?: unknown[]) => Promise<T[]>;
  getOptional: <T>(sql: string, params?: unknown[]) => Promise<T | null>;
};

function wrap(r: Runner, tx: Db['tx']): Db {
  return {
    run: async (sql, params = []) => {
      await r.execute(sql, params);
    },
    all: (sql, params = []) => r.getAll(sql, params),
    first: (sql, params = []) => r.getOptional(sql, params),
    tx,
  };
}

/**
 * The folder the database file is in. PowerSync picks it the same way: the files folder
 * for a database made by its older SDK, else the databases folder. Fixed here so the
 * encryption step and PowerSync look at the same file.
 */
function databaseFolder(): string {
  const helper = NativeModules.NativePowerSyncHelper as { resolveDefaultDatabaseLocation?: (name: string) => string | null } | undefined;
  const old = Platform.OS === 'android' ? helper?.resolveDefaultDatabaseLocation?.(FILE) : null;
  const dir = old || (Platform.OS === 'android' ? ANDROID_DATABASE_PATH : IOS_DOCUMENT_PATH);
  return String(dir).replace(/\/+$/, '');
}

/** Whether the database file is already there, before anything opens it. */
function databaseExists(location: string): boolean {
  try {
    return new File(`file://${location}/${FILE}`).exists;
  } catch {
    // Can't tell: treat it as there, so a snapshot is never read over notes.
    return true;
  }
}

/** The pre-0.3 file is plain. Once its notes are in the encrypted database, it goes. */
function removeLegacyFile(): void {
  try {
    const old = new File(Paths.document, 'SQLite', LEGACY_FILE);
    for (const f of [old, new File(Paths.document, 'SQLite', `${LEGACY_FILE}-wal`), new File(Paths.document, 'SQLite', `${LEGACY_FILE}-shm`)]) if (f.exists) f.delete();
  } catch (e) {
    console.log('engram: the old database file stays for now', e instanceof Error ? e.message : String(e));
  }
}

/** Carries thoughts over from the old expo-sqlite file, once. */
async function carryOver(db: Db, encrypted: boolean): Promise<void> {
  if ((await repo.getMeta(db, 'legacy_imported')) === '1') {
    if (encrypted) removeLegacyFile();
    return;
  }
  try {
    const old = new File(Paths.document, 'SQLite', LEGACY_FILE);
    if (old.exists && (await repo.countThoughts(db)) === 0) {
      const base = Platform.OS === 'android' ? ANDROID_FILES_PATH : IOS_DOCUMENT_PATH;
      const legacy = open({ name: LEGACY_FILE, location: `${base}/SQLite` });
      try {
        const n = await importLegacy(db, async (sql) => (await legacy.execute(sql)).rows as Record<string, unknown>[]);
        console.log(`engram: carried over ${n} thoughts from the old database`);
      } finally {
        legacy.close();
      }
    }
  } catch (e) {
    // The old file stays where it is, so a later version can try again.
    console.log('engram: could not read the old database', e instanceof Error ? e.message : String(e));
    return;
  }
  await repo.setMeta(db, 'legacy_imported', '1');
}

export async function openDatabase(): Promise<Db> {
  repo.setIdMaker(randomUUID);
  const location = databaseFolder();
  // Whether this launch starts a new database: Android may have put a Google backup snapshot back first (#50).
  const existed = databaseExists(location);
  const prepared = await prepareDatabase(location, FILE);
  console.log(`engram: database: ${prepared.note}`);
  const ps = new PowerSyncDatabase({
    schema: schema(),
    database: { dbFilename: FILE, dbLocation: location, ...(prepared.key ? { sqliteOptions: { encryptionKey: prepared.key } } : {}) },
  });
  await ps.init();
  const db: Db = wrap(ps as unknown as Runner, (fn) =>
    ps.writeTransaction(async (t) => {
      const inner: Db = wrap(t as unknown as Runner, (nested) => nested(inner));
      return fn(inner);
    }),
  );
  await repo.prepare(db);
  if (prepared.movedAside) await repo.setMeta(db, UNREADABLE_KEY, String(Date.now()));
  await carryOver(db, prepared.key !== null);
  const waiting = (await repo.getMeta(db, RESTORE_WAITING_KEY)) === '1';
  if (shouldRestore({ newDatabase: !existed || prepared.movedAside, notes: await repo.countThoughts(db), waiting })) {
    try {
      const { restoreFromPoint } = await import('@/lib/restorePoint');
      const n = await restoreFromPoint(db);
      if (n > 0) console.log(`engram: restored ${n} notes from the backup snapshot`);
    } catch (e) {
      console.log('engram: backup snapshot not read', e instanceof Error ? e.message : String(e));
    }
  }
  return db;
}
