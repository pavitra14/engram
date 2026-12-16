/**
 * The decisions behind encryption on the phone (#51), kept apart from the native
 * module so `npm run check` can test them.
 */

import { decodeSafely, isPlainName } from './names.logic';

/** How the key was found on this launch: kept on this phone, brought from Google Block Store, or made new. */
export type KeyState = 'local' | 'restored' | 'new';

/** The first 16 bytes of every plain SQLite file. An encrypted file starts with random bytes instead. */
export const SQLITE_HEADER = 'SQLite format 3\u0000';

/** What to do with the database file before PowerSync opens it. */
export type DatabasePlan =
  /** No file yet: PowerSync makes a new one, encrypted when there is a key. */
  | 'fresh'
  /** A plain file and a key: copy it into an encrypted file, check it and swap it in. */
  | 'encrypt'
  /** A plain file and no key (a build without the module, or the key couldn't be had): open it as it is. */
  | 'plain'
  /** Already encrypted: open it with the key. */
  | 'encrypted';

export function databasePlan(header: string, hasKey: boolean): DatabasePlan {
  if (!header) return 'fresh';
  if (header.startsWith(SQLITE_HEADER)) return hasKey ? 'encrypt' : 'plain';
  return 'encrypted';
}

/** Tables whose rows are compared after the copy: real tables only, not SQLite's own or virtual ones. */
export function tablesToCompare(rows: { name: string; rootpage: number }[]): string[] {
  return rows
    .filter((r) => r.rootpage > 0 && !r.name.startsWith('sqlite_'))
    .map((r) => r.name)
    .sort();
}

/** True when the encrypted copy has every table of the plain file with the same number of rows. */
export function sameCounts(plain: Record<string, number>, copy: Record<string, number>): boolean {
  const names = Object.keys(plain);
  if (names.length === 0) return false;
  return names.every((n) => copy[n] === plain[n]);
}

/**
 * A new phone waits this many launches for Google Block Store to hand back the key
 * before it makes a new one, while a sealed backup snapshot is waiting to be read.
 */
export const KEY_WAIT_LAUNCHES = 5;

/**
 * Whether this launch may make a new key. Only while nothing is encrypted yet, and not
 * while a sealed snapshot from the old phone is waiting: a new key would leave it
 * unreadable for good, so Engram opens plain and asks Block Store again next launch.
 *
 * An encrypted database with no key on this phone (a phone-to-phone transfer) waits the
 * same number of launches for Block Store to hand the old key back (#64). Only after that
 * is a new key made, and the database it can't open is moved aside, never deleted.
 */
export function mayMakeKey(plan: DatabasePlan, { snapshotWaiting, waited }: { snapshotWaiting: boolean; waited: number }): boolean {
  if (plan === 'encrypted') return waited >= KEY_WAIT_LAUNCHES;
  if (plan !== 'fresh' && plan !== 'encrypt') return false;
  return !snapshotWaiting || waited >= KEY_WAIT_LAUNCHES;
}

/**
 * The native module's answer when Block Store was read and holds no key yet (#64). A new
 * phone can see this for a while after setup, before Google has put the old key back.
 */
export const keyNotThereYet = (message: string): boolean => /has no key for this phone yet/i.test(message);

/** Launches that may fail to encrypt the database before Engram leaves it plain (#66). */
export const ENCRYPT_TRIES = 3;

/**
 * Failed tries to encrypt the database, as kept in `files/db-encrypt-tries`: the count, the
 * app version they were made on and the last error. Tries made on another version don't
 * count, so an update that may have fixed the cause gets a fresh start (#66).
 */
export type EncryptTries = { count: number; version: string; error: string };

export function parseTries(text: string | null | undefined, version: string): EncryptTries {
  const empty = { count: 0, version, error: '' };
  if (!text) return empty;
  const trimmed = text.trim();
  // Before 0.16 the file held only the count, with no version: an update starts afresh.
  if (/^\d+$/.test(trimmed)) return empty;
  try {
    const r = JSON.parse(trimmed) as Partial<EncryptTries>;
    if (r.version !== version) return empty;
    const count = Number(r.count);
    return { count: Number.isFinite(count) && count > 0 ? Math.floor(count) : 0, version, error: typeof r.error === 'string' ? r.error : '' };
  } catch {
    return empty;
  }
}

export const formatTries = (t: EncryptTries): string => JSON.stringify(t);

/** How the database stands on this launch, for Settings (#66). */
export type DatabaseState =
  /** A build without the module. */
  | 'unavailable'
  | 'encrypted'
  /** Plain, and Engram will try to encrypt it on the next start. */
  | 'pending'
  /** Plain, because the key hasn't come back from the Google account yet. */
  | 'waiting'
  /** Plain, because encrypting it failed on every try with this version. */
  | 'gaveUp';

/** Where the database stands after `prepareDatabase`, from whether it opened with a key and the note it left. */
export function databaseState({ available, key, gaveUp, noKey }: { available: boolean; key: boolean; gaveUp: boolean; noKey: boolean }): DatabaseState {
  if (!available) return 'unavailable';
  if (key) return 'encrypted';
  if (gaveUp) return 'gaveUp';
  if (noKey) return 'waiting';
  return 'pending';
}

/**
 * What Settings says about encryption. True to the phone: pictures placed inside a note's
 * text before 0.16 are still stored plain (#65), so it says how many while there are any.
 */
export function encryptionSummary(state: DatabaseState, bodyPictures: number): string {
  if (state === 'unavailable') return "Not in this build. Your notes are protected by the phone's own encryption.";
  const pictures =
    bodyPictures > 0
      ? ` ${bodyPictures === 1 ? '1 picture placed inside a note before version 0.16 is' : `${bodyPictures} pictures placed inside notes before version 0.16 are`} not encrypted yet.`
      : '';
  switch (state) {
    case 'encrypted':
      return `Your notes, recordings, pictures and files are stored encrypted. The key is kept by this phone and in your Google account, so a new phone can open your backup.${pictures}`;
    case 'waiting':
      return "Your notes are not encrypted yet. Engram is waiting for this phone's key from your Google account, and will encrypt them once it arrives.";
    case 'gaveUp':
      return "Engram couldn't encrypt your notes on this phone, so they are stored without Engram's encryption. The phone's own encryption still protects them.";
    case 'pending':
      return 'Your notes will be encrypted the next time Engram starts.';
  }
}

/** SQLite's "file is not a database": what a file encrypted with another key gives. Anything else may be passing. */
export const wrongKey = (message: string): boolean => /not a database|SQLITE_NOTADB|file is encrypted/i.test(message);

/**
 * The file name of a path inside Engram's media folder, or null for anything else.
 * `mediaDir` is the folder's file:// URI, with or without a trailing slash.
 */
export function mediaNameOf(path: string | null | undefined, mediaDir: string): string | null {
  if (!path) return null;
  const dir = mediaDir.endsWith('/') ? mediaDir : `${mediaDir}/`;
  const plainDir = dir.replace(/^file:\/\//, '');
  const p = path.startsWith('file://') ? path : path.startsWith('/') ? `file://${path}` : path;
  const rest = p.startsWith(dir) ? p.slice(dir.length) : p.replace(/^file:\/\//, '').startsWith(plainDir) ? p.replace(/^file:\/\//, '').slice(plainDir.length) : null;
  if (!rest || rest.includes('/') || rest === '.' || rest === '..') return null;
  const name = decodeSafely(rest);
  return isPlainName(name) ? name : null;
}

/** The folder a database the key can't open is moved to, never deleted. */
export const unreadableFolder = (now: number): string => `unreadable/${new Date(now).toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;

/** Meta key: notes whose files are already encrypted are counted here, so the work resumes. */
export const MEDIA_SEALED_KEY = 'media_sealed';
/** Meta key: set when the database or files from another phone couldn't be opened and were moved aside. */
export const UNREADABLE_KEY = 'unreadable_moved';

export const UNREADABLE_MESSAGE = "Engram couldn't open the notes from your old phone. Import a backup to bring them in.";

/** Progress through a note's own files to encrypt, for Settings. Pictures inside a note's text are not among them. */
export function sealProgress(done: number, total: number): string {
  if (total <= 0 || done >= total) return 'All attached photos, recordings and files are encrypted.';
  return `Encrypting photos, recordings and files: ${done} of ${total}.`;
}

/**
 * The plain size of an encrypted file from its size on disk. After the 4-byte magic comes
 * Tink's ciphertext: 4 KB segments that each carry a 16-byte tag, the first of which also
 * holds Tink's 40-byte header.
 */
export function plainSizeFromSealed(size: number): number {
  const sealed = size - 4;
  if (sealed <= 56) return 0;
  return sealed - 40 - 16 * Math.ceil(sealed / 4096);
}
