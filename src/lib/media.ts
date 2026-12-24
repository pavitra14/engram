/**
 * How the app reads its own photos, recordings and files (#51).
 *
 * They are kept encrypted in `files/media/`, so nothing reads them by path. `mediaUri`
 * gives the content:// address the app's own provider serves them through, decrypted as
 * they are read, with no plain copy written. A file that isn't encrypted yet is served
 * the same way, so callers never need to know which it is.
 */
import { Directory, File, Paths } from 'expo-file-system';

import type { Db } from '@/db/db';
import * as repo from '@/db/repo';

import { cipher } from './crypto';
import { MEDIA_SEALED_KEY, mediaNameOf } from './crypto.logic';
import { filesToEncrypt } from './pictures.logic';

const mediaFolder = () => new Directory(Paths.document, 'media').uri;

/** True for a file inside Engram's own media folder, the only files a backup or a delete may touch. */
export const isOwnMedia = (path: string | null | undefined): boolean => !!mediaNameOf(path, mediaFolder());

/** The address to read a note's file at: content:// through the provider for Engram's own files, else as it was. */
export function mediaUri(path: string): string;
export function mediaUri(path: string | null | undefined): string | null;
export function mediaUri(path: string | null | undefined): string | null {
  if (!path) return null;
  const c = cipher();
  if (!c || !mediaNameOf(path, mediaFolder())) return path;
  try {
    return c.contentUri(path);
  } catch {
    return path;
  }
}

/** True when a note points at a file that isn't on this phone (a restore without its media, say). */
export function mediaMissing(t: { media_path: string | null }): boolean {
  if (!t.media_path) return false;
  try {
    return !new File(t.media_path).exists;
  } catch {
    return true;
  }
}

/** Opens a note's file in another app, with a read grant for that one file. False when this build can't. */
export async function openMedia(path: string, mime: string): Promise<boolean> {
  const c = cipher();
  if (!c || !mediaNameOf(path, mediaFolder())) return false;
  await c.openUri(path, mime);
  return true;
}

/** Shares a note's file through the share sheet, decrypted for the app it goes to. False when this build can't. */
export async function shareMedia(path: string, mime: string): Promise<boolean> {
  const c = cipher();
  if (!c || !mediaNameOf(path, mediaFolder())) return false;
  await c.shareUri(path, mime);
  return true;
}

/**
 * Writes the plain bytes of a note's file to a file in the cache and returns it, for an
 * export. The caller deletes it as soon as it has been read.
 */
export async function plainCopy(path: string): Promise<File | null> {
  const c = cipher();
  if (!c || !c.isEncrypted(path)) return null;
  const tmp = new File(Paths.cache, `export-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  await c.decryptFile(path, tmp.uri);
  return tmp;
}

/** Encrypts a plain file of Engram's own where it is (after a restore wrote it, say). Quietly does nothing without the module. */
export async function sealFile(path: string): Promise<void> {
  const c = cipher();
  if (!c || !mediaNameOf(path, mediaFolder())) return;
  try {
    await c.sealInPlace(path);
  } catch (e) {
    // It stays plain and readable; the next sweep tries again.
    console.log('engram: a file stays plain for now', e instanceof Error ? e.message : String(e));
  }
}

let sweeping = false;

/**
 * Every file in Engram's media folder that should be encrypted: the notes' own, the pictures
 * inside their text (#65), and any other that has been there for a day. No note points at
 * those last ones (0.14 to 0.16 could save a note without its picture), but they are still
 * the person's. A newer one may still be being written, by a restore say.
 */
async function noteFiles(db: Db): Promise<string[]> {
  const folder = mediaFolder();
  const byName = new Map(filesToEncrypt(await repo.mediaPaths(db), await repo.bodiesWithPictures(db), folder).map((p) => [mediaNameOf(p, folder), p]));
  try {
    for (const f of new Directory(folder).list()) {
      if (!(f instanceof File) || f.name.endsWith('.tmp') || Date.now() - (f.modificationTime ?? Date.now()) < 86_400_000) continue;
      const name = mediaNameOf(f.uri, folder);
      if (name && !byName.has(name)) byName.set(name, f.uri);
    }
  } catch {
    // No folder yet: nothing has been saved.
  }
  return [...byName.values()];
}

/**
 * Encrypts the files saved before Engram encrypted them, one at a time, after the app has
 * drawn: notes' own files from before 0.14, and pictures placed inside a note's text before
 * 0.16 (#65). The files keep their names, so no note changes. Resumable: each file is
 * checked before it replaces the plain one, and one already encrypted is passed over.
 * Returns how many files it encrypted.
 */
export async function sealOldMedia(db: Db, onProgress?: (done: number, total: number) => void): Promise<number> {
  const c = cipher();
  if (!c || sweeping) return 0;
  sweeping = true;
  let sealed = 0;
  try {
    const ours = await noteFiles(db);
    let done = 0;
    for (const path of ours) {
      try {
        if (new File(path).exists && !c.isEncrypted(path)) {
          await c.sealInPlace(path);
          sealed += 1;
        }
      } catch (e) {
        console.log('engram: a file stays plain for now', e instanceof Error ? e.message : String(e));
      }
      done += 1;
      onProgress?.(done, ours.length);
      // Let the screen draw between files.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    await repo.setMeta(db, MEDIA_SEALED_KEY, String(Date.now()));
  } finally {
    sweeping = false;
  }
  return sealed;
}

/** How many of the notes' files are encrypted, for Settings. */
export async function sealCounts(db: Db): Promise<{ done: number; total: number }> {
  const c = cipher();
  const ours = await noteFiles(db);
  if (!c) return { done: 0, total: ours.length };
  let done = 0;
  for (const p of ours) {
    try {
      if (!new File(p).exists || c.isEncrypted(p)) done += 1;
    } catch {
      done += 1;
    }
  }
  return { done, total: ours.length };
}

/**
 * Removes Engram's own plain temporary files from the cache (joined voice recordings,
 * export copies) once they are an hour old: a crash between writing one and deleting it
 * must not leave a plain copy behind for good.
 */
export function sweepCache(now = Date.now()): void {
  try {
    const cache = new Directory(Paths.cache);
    for (const item of cache.list()) {
      if (!(item instanceof File)) continue;
      // Recordings being joined, plain copies made for an export, and the export files
      // themselves (backups and Markdown zips hold every note unencrypted) once shared.
      if (!/^(voice-joined-|export-|engram-backup-|engram-notes-)/.test(item.name)) continue;
      const at = item.modificationTime ?? 0;
      if (now - at > 3600_000) item.delete();
    }
  } catch {
    // The cache is the system's to clear too.
  }
}
