import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';

import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import type { Thought } from '@/db/types';

import { dataChanged } from './bus';
import { capture, importMedia, relink, removeThought } from './capture';
import { noteToMarkdown, safeFileName } from './markdown';
import { shareMedia } from './media';
import { duplicateOf, shareText, sharesFile } from './share.logic';
import { titleOf } from './text';
import { showToast } from './toast';

/** Opens the phone's share sheet with the note's title and words, or its file if the file is the point. */
export async function shareNote(t: Thought): Promise<void> {
  if (sharesFile(t) && t.media_path) {
    // Engram's own files go out decrypted, through a one-time read grant.
    if (await shareMedia(t.media_path, t.mime_type ?? 'application/octet-stream')) return;
    await Sharing.shareAsync(t.media_path, { mimeType: t.mime_type ?? undefined });
    return;
  }
  await Share.share({ title: titleOf(t), message: shareText(t) });
}

/** Sends one note as a Markdown file, with its tags and [[links]] as in the full export. */
export async function shareMarkdown(db: Db, t: Thought): Promise<void> {
  const [tags, neighbours] = await Promise.all([repo.tagsOf(db, t.id), repo.neighboursOf(db, t.id)]);
  const title = safeFileName(titleOf(t));
  const text = noteToMarkdown({
    title,
    body: t.body,
    body_html: t.body_html,
    url: t.url,
    created_at: t.created_at,
    tags: tags.map((g) => g.name),
    links: [...new Set(neighbours.map((n) => safeFileName(titleOf(n))))],
    tables: t.tables,
  });
  const file = new File(Paths.cache, `${title}.md`);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/markdown', dialogTitle: 'Share as a Markdown file' });
}

/**
 * Makes a copy of a note at the top of Today. A file is copied to a new path, so
 * deleting one note for good never takes the other's file with it. Tags come
 * along; the to-do, reminder, pin and links do not. Undo moves the copy to the trash.
 */
export async function duplicateNote(db: Db, t: Thought): Promise<Thought> {
  const media = t.media_path ? await importMedia(t.media_path, t.mime_type ?? undefined, 'bin', t.file_name ?? t.media_path) : null;
  const copy = await capture(db, duplicateOf(t, media), { quiet: true });
  for (const g of await repo.tagsOf(db, t.id)) await repo.addTag(db, copy.id, g.name);
  await relink(db, copy.id);
  dataChanged(copy.id);
  showToast('Duplicated', 'Undo', () => void removeThought(db, copy, { quiet: true }));
  return copy;
}
