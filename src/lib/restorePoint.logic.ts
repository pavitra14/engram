/**
 * The Google backup snapshot (#50), the parts with no phone in them.
 *
 * Android's own backup sends one file of Engram's to the person's Google account: a
 * gzipped copy of the words, links, tags, notebooks and portable settings, sealed with
 * this phone's key. Pictures and recordings stay on the phone. On a new phone the file
 * comes back before Engram first opens, and Engram reads it in when it finds no notes.
 */

/** Settings keys. */
export const RESTORE_ON_KEY = 'restore_on';
export const RESTORE_LAST_KEY = 'restore_last';
export const RESTORE_BYTES_KEY = 'restore_bytes';
export const RESTORE_BIG_KEY = 'restore_big';
export const RESTORE_DONE_KEY = 'restore_done';
/** Set while a sealed snapshot is waiting for its key (Block Store not reachable yet). */
export const RESTORE_WAITING_KEY = 'restore_waiting';

/** The file names inside files/backup/. */
export const SNAPSHOT_SEALED = 'engram-notes.json.gz.enc';
export const SNAPSHOT_PLAIN = 'engram-notes.json.gz';

/**
 * Google keeps at most 25 MB of an app's backup. A snapshot above this is not written,
 * and the last one that fit stays; Settings says so.
 */
export const SNAPSHOT_LIMIT = 24 * 1024 * 1024;

/** Not more often than this, unless something asks for it now. */
export const SNAPSHOT_EVERY = 10 * 60 * 1000;

/** On unless the person switched it off. */
export const restoreOn = (value: string | null | undefined): boolean => value !== 'off';

/**
 * Whether to write a new snapshot now: only when notes changed since the last one, and
 * not more often than every ten minutes unless `force`.
 */
export function snapshotDue(
  { changed, last, now, force = false, waiting = false }: { changed: boolean; last: number; now: number; force?: boolean; waiting?: boolean },
): boolean {
  // A snapshot from the old phone that is still waiting for its key is never written over.
  if (waiting || !changed) return false;
  if (force) return true;
  return !last || now - last >= SNAPSHOT_EVERY;
}

/**
 * Whether to read in the snapshot: on a fresh install, a database made on this launch with
 * no notes in it; or on any launch while a snapshot is still waiting for its key (the read
 * merges by id, so notes written in the meantime stay).
 */
export const shouldRestore = ({ newDatabase, notes, waiting = false }: { newDatabase: boolean; notes: number; waiting?: boolean }): boolean =>
  waiting || (newDatabase && notes === 0);

const mb = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** The line under the Settings row. */
export function restorePointSummary({
  on,
  last,
  bytes,
  big,
  encrypted,
  now,
}: {
  on: boolean;
  last: number;
  bytes: number;
  big: boolean;
  encrypted: boolean;
  now: number;
}): string {
  if (!on) return 'Off. Android backs up nothing of Engram’s.';
  if (big) return 'Your notes are now over 24 MB, more than Google keeps for one app. The last copy that fit stays; use a full backup for the rest.';
  if (!last) return 'On. A copy of your notes is made the next time you leave Engram.';
  const mins = Math.round((now - last) / 60000);
  const when = mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 60 * 24 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 60 / 24)} days ago`;
  return `On. Last copy ${when}, ${mb(bytes)}${encrypted ? ', encrypted' : ''}. Pictures and recordings stay on this phone.`;
}

/** The toast after a new phone read the snapshot in. */
export const restoredMessage = (n: number): string => (n === 1 ? 'Restored 1 note from your Google backup' : `Restored ${n} notes from your Google backup`);
