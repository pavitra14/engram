import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { copyAsync } from 'expo-file-system/legacy';
import type { Db } from '@/db/db';

import * as repo from '@/db/repo';
import type { NewThought, Thought, ThoughtKind } from '@/db/types';

import { dataChanged } from './bus';
import { cipher, isEncryptedFile } from './crypto';
import { mediaNameOf, plainSizeFromSealed } from './crypto.logic';
import { splitQuick } from './capture.logic';
import { forgetCaptureDraft, waitForCaptureDraft } from './draft';
import { readPictureLater } from './ocr';
import { addTodo, cancelReminder, reconcileReminders, removeTodo } from './reminders';
import { translateLater } from './translate';
import { type Doc, nearMisses, relateAll, related } from './linker';
import { flagOn } from '@/cloud/flags';
import { barsFor, nearest } from './meaning.logic';
import { likelyRepeat, longEnoughToRepeat } from './resurface.logic';
import { embedText, MODEL_ID, modelReady } from './semantic';
import { vectors } from './vectors';
import { dueLabel, firstUrl, htmlToText, nearDuplicate, peopleIn, renameWikiLink, textToHtml, titleOf, wikiLinks } from './text';
import { ownPictures } from './pictures.logic';
import { tableWords } from './tables.logic';
import { showToast } from './toast';
import { parseWhen } from './when';
import { count, M } from '@/lib/usage';
import { decodeSafely } from './names.logic';
import { writeRestorePoint } from './restorePoint';

async function corpus(db: Db): Promise<Doc[]> {
  const [thoughts, pairs, vectors] = await Promise.all([
    repo.listThoughts(db, { limit: 5000 }),
    repo.allTagPairs(db),
    repo.loadEmbeddings(db, MODEL_ID),
  ]);
  const tags = new Map<string, string[]>();
  for (const p of pairs) tags.set(p.thought_id, [...(tags.get(p.thought_id) ?? []), p.name]);
  return thoughts.map((t) => ({
    id: t.id,
    // An English version, when there is one, lets a Hindi note link to an English one by its words.
    // So do the words read from a picture.
    text: `${t.title ?? ''} ${t.body} ${t.en_title ?? ''} ${t.en_body ?? ''} ${t.seen_text ?? ''} ${tableWords(t.tables)}`,
    url: t.url,
    tags: tags.get(t.id),
    vec: vectors.get(t.id),
  }));
}

/** The words a note's meaning is taken from. */
export const meaningText = (t: Pick<Thought, 'title' | 'body' | 'seen_text'>): string => `${t.title ?? ''} ${t.body} ${t.seen_text ?? ''}`.trim();

/**
 * Refreshes a thought's meaning vector, when the language model is switched on and loaded.
 * While it is not (Engram has just come back, #68), the old vector goes, so that
 * startSmartLinking finds the note and gives it a new one.
 */
async function understand(db: Db, id: string): Promise<void> {
  try {
    const t = await repo.getThought(db, id);
    const vec = t && modelReady() ? await embedText(meaningText(t)) : null;
    if (vec) await repo.saveEmbedding(db, id, MODEL_ID, vec);
    else await repo.forgetEmbedding(db, id);
  } catch {
    // Linking falls back to words for this thought.
  }
}

/** Recomputes the auto links for one thought (after create, edit or retag). */
export async function relink(db: Db, id: string): Promise<number> {
  await understand(db, id);
  const docs = await corpus(db);
  const target = docs.find((d) => d.id === id);
  if (!target) return 0;
  const no = await repo.dismissedPairs(db);
  // A pair the person said is unrelated is never linked again.
  const hits = related(target, docs).filter((h) => !no.has(id < h.id ? `${id}:${h.id}` : `${h.id}:${id}`));
  const hitIds = new Set(hits.map((h) => h.id));
  const stale = (await repo.neighboursOf(db, id)).filter((n) => n.link_kind === 'auto' && !hitIds.has(n.id));
  for (const n of stale) await repo.removeLink(db, id, n.id);
  for (const h of hits) await repo.upsertLink(db, id, h.id, 'auto', h.score);
  return hits.length;
}

export async function rebuildAllLinks(db: Db): Promise<number> {
  const no = await repo.dismissedPairs(db);
  const links = relateAll(await corpus(db)).filter((l) => !no.has(`${l.a}:${l.b}`));
  await repo.replaceAutoLinks(db, links);
  dataChanged();
  return links.length;
}

/**
 * What a note's own words ask for: a tag for each @person, and a link made by
 * hand to each note named with [[Title]].
 */
export async function readMarks(db: Db, id: string, title: string | null, body: string): Promise<void> {
  const text = `${title ?? ''}\n${body}`;
  for (const person of peopleIn(text)) await repo.addTag(db, id, person);
  for (const name of wikiLinks(text)) {
    const target = await repo.findByTitle(db, name);
    if (target && target.id !== id) await repo.upsertLink(db, id, target.id, 'manual', 1);
  }
}

/** Says so, once, when a new note repeats an older one nearly word for word. */
export async function noticeRepeat(db: Db, t: Thought): Promise<void> {
  if (t.kind !== 'text' && t.kind !== 'voice') return;
  // By meaning, when it is switched on and this note has a vector: a close copy, however it was worded.
  if (flagOn('meaning_search') && modelReady()) {
    if (!longEnoughToRepeat(`${t.title ?? ''} ${t.body}`)) return;
    const all = await vectors(db);
    const mine = all.get(t.id);
    if (mine) {
      const bar = barsFor().DUPLICATE_BAR;
      const twinId = likelyRepeat(nearest(mine, all, bar, 5), bar, t.id);
      const twin = twinId ? await repo.getThought(db, twinId) : null;
      if (twin && !twin.trashed_at) {
        showToast(`Looks like '${titleOf(twin).slice(0, 40)}'`, 'Open', () => {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          (require('expo-router') as typeof import('expo-router')).router.push({ pathname: '/thought/[id]', params: { id: twin.id } });
        });
        return;
      }
    }
  }
  const others = (await repo.listThoughts(db, { limit: 600 })).filter((o) => o.id !== t.id).map((o) => ({ id: o.id, text: `${o.title ?? ''} ${o.body}` }));
  const twin = nearDuplicate(`${t.title ?? ''} ${t.body}`, others);
  if (!twin) return;
  showToast('You wrote something like this before.', 'Open it', () => {
    // Imported here so this file does not pull the router into the Node tests.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require('expo-router') as typeof import('expo-router')).router.push({ pathname: '/thought/[id]', params: { id: twin.id } });
  });
}

/**
 * The notebook new notes go into (#15): the one being looked at (a notebook screen, or
 * Today filtered to one), otherwise null for Inbox. Set by those screens.
 */
let captureInto: string | null = null;
export const captureNotebook = (): string | null => captureInto;
export function setCaptureNotebook(id: string | null): void {
  captureInto = id;
}

/** Save first, then link. Capture never waits on anything slower than one insert. */
type CaptureOptions = { quiet?: boolean; draft?: string; onStored?: (thought: Thought) => void };

export async function capture(db: Db, input: NewThought, { quiet = false, draft, onStored }: CaptureOptions = {}): Promise<Thought> {
  // A note says where it goes when it knows (a duplicate, an import); otherwise it goes where the person is looking.
  const notebook_id = input.notebook_id !== undefined ? input.notebook_id : input.source === 'import' ? null : captureInto;
  const row = { ...input, notebook_id };
  const thought = draft === undefined ? await repo.insertThought(db, row) : await repo.insertCapturedDraft(db, row, draft);
  // The words are durable now, before slower linking and reminders.
  onStored?.(thought);
  try {
    await readMarks(db, thought.id, thought.title, thought.body);
    await relink(db, thought.id);
  } finally {
    dataChanged(thought.id);
  }
  translateLater(db, thought.id);
  if (thought.kind === 'image' && thought.media_path) readPictureLater(db, thought.id, thought.media_path, (id) => relink(db, id).then(() => dataChanged()));
  if (!quiet) void noticeRepeat(db, thought).catch(() => {});
  return thought;
}

/**
 * Words typed or spoken straight into Engram can carry their own reminder
 * ("call the bank Friday 10am"). Things shared or pasted in are someone else's
 * words, so they never set one.
 */
export async function remindFromWords(db: Db, thought: Thought, source?: string | null): Promise<Thought> {
  if (source === 'share' || source === 'clipboard' || source === 'import') return thought;
  if ((await repo.getMeta(db, 'plain_reminders')) === 'off') return thought;
  const found = parseWhen(thought.title ?? thought.body);
  if (!found) return thought;
  await addTodo(db, thought, found.at, null);
  count(M.reminderSet);
  const now = (await repo.getThought(db, thought.id)) ?? thought;
  showToast(`Reminder set: ${dueLabel(found.at).toLowerCase()}`, 'Undo', () => void removeTodo(db, now));
  return now;
}

export async function captureText(db: Db, raw: string, source?: string | null, options?: CaptureOptions): Promise<Thought> {
  const text = raw.trim();
  const url = firstUrl(text);
  // A bare web address stays a link with nothing else; its address is what is shown.
  if (url && text.replace(url, '').trim().length < 3) return capture(db, { kind: 'link', body: '', url, source: source ?? null }, options);
  const { title, body } = splitQuick(text);
  const thought = await capture(db, { kind: url ? 'link' : 'text', title, body, url, source: source ?? null }, options);
  return remindFromWords(db, thought, source);
}

/** The words of a note as its row keeps them. */
export const rowWords = (note: { title: string; text: string; html: string | null }): repo.Words => ({ title: note.title.trim() || null, body: note.text.trim(), body_html: note.html });

/** Saves an edit to a note, then links it again. */
export async function saveNote(db: Db, id: string, note: { title: string; text: string; html: string | null }): Promise<void> {
  await repo.putWords(db, id, rowWords(note), null);
  await settleNote(db, id);
}

let settling: Promise<unknown> = Promise.resolve();

/**
 * What follows from a note's saved words: notes that name it, tags and links. It is slower
 * than saving the words, so it waits until an edit is over. One at a time.
 */
export function settleNote(db: Db, id: string): Promise<void> {
  const run = settling.then(() => settleNow(db, id));
  settling = run.catch(() => {});
  return run;
}

async function settleNow(db: Db, id: string): Promise<void> {
  const before = (await repo.unsettledNotes(db)).find((n) => n.id === id);
  const t = await repo.getThought(db, id);
  if (!t) {
    await repo.settled(db, id, { title: null, body: '', body_html: null });
    return;
  }
  const title = t.title ?? null;
  // Notes that point here with [[the old title]] follow the new one.
  if (before?.title && title && before.title !== title) {
    for (const m of await repo.mentioning(db, before.title)) {
      if (m.id === id) continue;
      await repo.updateThought(db, m.id, {
        title: m.title,
        body: renameWikiLink(m.body, before.title, title),
        body_html: m.body_html ? renameWikiLink(m.body_html, before.title, title) : null,
      });
    }
  }
  await readMarks(db, id, title, t.body);
  await relink(db, id);
  await repo.settled(db, id, { title, body: t.body, body_html: t.body_html ?? null });
  dataChanged();
  translateLater(db, id);
}

/** Finishes what an edit left undone because Android ended Engram in the middle of it. */
export async function settleLeftovers(db: Db): Promise<void> {
  for (const n of await repo.unsettledNotes(db)) await settleNote(db, n.id);
}

// ---------- media files ----------

function mediaDir(): Directory {
  const dir = new Directory(Paths.document, 'media');
  if (!dir.exists) dir.create({ idempotent: true, intermediates: true });
  return dir;
}

function extensionOf(name: string, mimeType: string | undefined, fallback: string): string {
  const fromName = name.match(/\.([a-z0-9]{1,8})(?:\?|$)/i);
  if (fromName) return fromName[1].toLowerCase();
  const fromMime = mimeType?.split('/')[1]?.split(/[;+]/)[0];
  const known: Record<string, string> = { jpeg: 'jpg', 'x-wav': 'wav', mpeg: 'mp3', 'x-m4a': 'm4a', quicktime: 'mov', plain: 'txt' };
  if (fromMime && fromMime !== '*' && fromMime !== 'octet-stream') return known[fromMime] ?? fromMime;
  return fallback;
}

/**
 * Copies a file (file:// or content://) into the app's own storage and returns the new URI.
 * A note's own file is encrypted on the way in (#51), read straight from the source so no
 * plain copy is written.
 */
export async function importMedia(uri: string, mimeType: string | undefined, fallbackExt: string, name?: string): Promise<string> {
  const dest = new File(mediaDir(), `${randomUUID()}.${extensionOf(name ?? uri, mimeType, fallbackExt)}`);
  const c = cipher();
  // Already Engram's own encrypted file (a duplicate): a plain copy keeps it encrypted.
  if (c && !isEncryptedFile(uri)) {
    try {
      await c.encryptFile(uri, dest.uri);
      return dest.uri;
    } catch (e) {
      console.log('engram: saved without encryption', e instanceof Error ? e.message : String(e));
    }
  }
  // The legacy copy reads content:// addresses (what the share sheet and pickers hand over);
  // File.copy only accepts real file paths.
  await copyAsync({ from: uri, to: dest.uri });
  return dest.uri;
}

/** The size of a saved file as the person knows it: the plain size, not the encrypted one. */
export function plainSizeOf(uri: string): number | null {
  try {
    const size = new File(uri).size ?? null;
    if (size === null || !isEncryptedFile(uri)) return size;
    return plainSizeFromSealed(size);
  } catch {
    return null;
  }
}

export function kindOfMime(mimeType: string | undefined, name?: string): ThoughtKind {
  const m = (mimeType ?? '').toLowerCase();
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'voice';
  const ext = (name ?? '').split('.').pop()?.toLowerCase() ?? '';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic'].includes(ext)) return 'image';
  if (['mp4', 'mov', 'mkv', 'webm', '3gp'].includes(ext)) return 'video';
  if (['mp3', 'm4a', 'wav', 'ogg', 'aac', 'flac'].includes(ext)) return 'voice';
  return 'file';
}

function nameFromUri(uri: string): string | null {
  const last = decodeSafely(uri.split('?')[0].split('/').pop() ?? '');
  return /\.[a-z0-9]{1,8}$/i.test(last) ? last : null;
}

/**
 * Saves any file as a thought: a picture, a video, a recording or a document.
 * The file is copied into Engram's own storage, so it stays even if the
 * original is deleted. Its name is searchable.
 */
export async function captureFile(
  db: Db,
  uri: string,
  { mimeType, name, source, durationMs }: { mimeType?: string; name?: string | null; source?: string; durationMs?: number | null } = {},
): Promise<Thought> {
  const fileName = name || nameFromUri(uri);
  const kind = kindOfMime(mimeType, fileName ?? undefined);
  const fallback = { image: 'jpg', video: 'mp4', voice: 'm4a', file: 'bin', text: 'txt', link: 'txt' }[kind];
  const media = await importMedia(uri, mimeType, fallback, fileName ?? undefined);
  const size = plainSizeOf(media);
  return capture(db, {
    kind,
    body: '',
    // Pictures and recordings read better untitled; videos and documents are known by their name.
    title: kind === 'video' || kind === 'file' ? fileName : null,
    media_path: media,
    file_name: fileName,
    mime_type: mimeType ?? null,
    file_size: size,
    duration_ms: durationMs ?? null,
    source: source ?? null,
  });
}

export function deleteMedia(uri: string | null): void {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // A missing file is fine; the row is what matters.
  }
}

/** Adds words to the end of a note that already exists (from the share sheet, for example). */
export async function appendToThought(db: Db, id: string, addition: string): Promise<Thought | null> {
  const t = await repo.getThought(db, id);
  const extra = addition.trim();
  if (!t || !extra) return t;
  const body = t.body ? `${t.body}\n\n${extra}` : extra;
  // A formatted note gets the new words as paragraphs of their own, just before its end.
  const paragraphs = textToHtml(extra).replace(/^<html>|<\/html>$/g, '');
  const html = t.body_html ? (/<\/html>\s*$/.test(t.body_html) ? t.body_html.replace(/<\/html>\s*$/, `${paragraphs}</html>`) : `${t.body_html}${paragraphs}`) : null;
  await repo.updateThought(db, id, { title: t.title, body: html ? htmlToText(html) : body, body_html: html });
  await readMarks(db, id, t.title, body);
  await relink(db, id);
  dataChanged();
  translateLater(db, id);
  return repo.getThought(db, id);
}

/** Deletes a thought for good, with its file. */
export async function deleteForever(db: Db, thought: Thought): Promise<void> {
  await cancelReminder(thought);
  await repo.deleteThought(db, thought.id);
  await deleteNoteFiles(db, thought);
  dataChanged();
}

/**
 * Deletes a note's own file and the pictures inside its body, once its row is gone.
 * Only files in Engram's media folder are touched, and a file another note still
 * uses (a duplicate, or a conflict copy from sync) stays.
 */
async function deleteNoteFiles(db: Db, thought: Pick<Thought, 'id' | 'media_path' | 'body_html'>): Promise<void> {
  const folder = mediaDir().uri;
  const paths = [thought.media_path, ...ownPictures(thought.body_html)];
  for (const path of new Set(paths)) {
    if (!path || !mediaNameOf(path, folder)) continue;
    if (await repo.pictureUsedElsewhere(db, path, thought.id)) continue;
    deleteMedia(path);
  }
}

/** Brings a thought back from the trash, with its reminder if that is still ahead. */
export async function restoreThought(db: Db, id: string): Promise<void> {
  await repo.restoreThought(db, id);
  await reconcileReminders(db, [id]);
  await relink(db, id);
  dataChanged();
}

/** How long the trash keeps things. */
export const TRASH_DAYS = 30;

/**
 * "Delete" moves a thought to the trash, where it waits 30 days. A message offers
 * Undo straight away. Its reminder is cancelled; its links are kept for if it comes back.
 */
export async function removeThought(db: Db, thought: Thought, { quiet = false }: { quiet?: boolean } = {}): Promise<void> {
  await cancelReminder(thought);
  await repo.trashThought(db, thought.id);
  dataChanged();
  if (!quiet) showToast(`Moved to the trash: ${titleOf(thought).slice(0, 40)}`, 'Undo', () => void restoreThought(db, thought.id));
}

/** Throws away what has been in the trash longer than 30 days. Run when the app opens. */
/**
 * "Delete everything": every note, its reminders and its files go, and the Google
 * backup snapshot is rewritten at once so it doesn't keep the notes until the next write.
 */
export async function wipeEverything(db: Db): Promise<void> {
  await waitForCaptureDraft();
  for (const r of await db.all<{ notif_id: string | null }>('SELECT notif_id FROM thoughts WHERE notif_id IS NOT NULL')) {
    await cancelReminder(r).catch(() => {});
  }
  await repo.wipeAll(db);
  await forgetCaptureDraft(db);
  try {
    for (const item of mediaDir().list()) {
      try {
        item.delete();
      } catch {
        // One file that won't go doesn't stop the rest.
      }
    }
  } catch {
    // No media folder is fine.
  }
  dataChanged();
  await writeRestorePoint(db, { force: true });
}

export async function emptyOldTrash(db: Db, now: number = Date.now()): Promise<number> {
  const old = await repo.listTrash(db, now - TRASH_DAYS * 86_400_000);
  for (const t of old) {
    await repo.deleteThought(db, t.id);
    await deleteNoteFiles(db, t);
  }
  if (old.length) dataChanged();
  return old.length;
}

export type Suggestion = { a: Thought; b: Thought };

/**
 * Pairs of recent thoughts that nearly linked, for the person to judge. Only the
 * newest few hundred are compared, so this stays quick on a large collection.
 */
export async function suggestLinks(db: Db, max = 3): Promise<Suggestion[]> {
  const docs = (await corpus(db)).slice(0, 300);
  const [links, no] = await Promise.all([repo.listLinks(db), repo.dismissedPairs(db)]);
  const skip = new Set([...no, ...links.map((l) => `${l.a_id}:${l.b_id}`)]);
  const out: Suggestion[] = [];
  for (const m of nearMisses(docs, skip, { max })) {
    const [a, b] = await Promise.all([repo.getThought(db, m.a), repo.getThought(db, m.b)]);
    if (a && b) out.push({ a, b });
  }
  return out;
}

/** The person's answer to a suggestion: link the two by hand, or never suggest or link them again. */
export async function answerSuggestion(db: Db, s: Suggestion, related: boolean): Promise<void> {
  if (related) await repo.upsertLink(db, s.a.id, s.b.id, 'manual', 1);
  else await repo.dismissPair(db, s.a.id, s.b.id);
  dataChanged();
}

/**
 * Moves just-saved thoughts into a note that already exists. Words and web
 * addresses are added to the end of that note and their own thought is removed.
 * A file stays a thought of its own (a note holds one file at most) and is linked to the note by hand.
 */
export async function mergeInto(db: Db, saved: Thought[], targetId: string): Promise<Thought | null> {
  for (const t of saved) {
    if (t.id === targetId) continue;
    if (t.media_path) {
      await repo.upsertLink(db, t.id, targetId, 'manual', 1);
      continue;
    }
    const words = [t.title, t.body, t.url && !`${t.title ?? ''} ${t.body}`.includes(t.url) ? t.url : null].filter(Boolean).join('\n');
    await appendToThought(db, targetId, words);
    await cancelReminder(t);
    await repo.deleteThought(db, t.id);
  }
  dataChanged();
  return repo.getThought(db, targetId);
}
