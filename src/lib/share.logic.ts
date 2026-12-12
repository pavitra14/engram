/**
 * Sending a note out, and copying one. Plain logic, no React Native, so the Node
 * tests run it. The screens and menus call src/lib/share.ts.
 */
import type { NewThought, Thought } from '@/db/types';

const joinParts = (parts: (string | null | undefined)[]) => parts.map((p) => p?.trim()).filter(Boolean).join('\n\n');

/** What the share sheet gets for a note: its title and words, or its address, or its file's name. */
export function shareText(t: Pick<Thought, 'title' | 'body' | 'url' | 'file_name'>): string {
  const words = joinParts([t.title, t.body]);
  if (t.url && !words.includes(t.url)) return joinParts([words, t.url]);
  return words || t.url || t.file_name || '';
}

/** A note whose point is its file: a picture, video, document or voice recording with no words of its own. */
export function sharesFile(t: Pick<Thought, 'kind' | 'media_path' | 'body'>): boolean {
  if (!t.media_path) return false;
  if (t.kind === 'image' || t.kind === 'video' || t.kind === 'file') return true;
  return t.kind === 'voice' && !t.body.trim();
}

/**
 * The fields a copy of a note keeps: its title (followed by " copy"), words,
 * formatting, kind and file details. Not the to-do, reminder, pin, remember
 * schedule, group name, trash state or links; the copy starts fresh. The file
 * path is given separately, because two notes must never share one file.
 */
export function duplicateOf(t: Thought, media_path: string | null): NewThought {
  const title = t.title?.trim() ? `${t.title.trim()} copy` : null;
  return {
    kind: t.kind,
    title,
    body: t.body,
    body_html: t.body_html,
    url: t.url,
    source: t.source,
    media_path,
    duration_ms: t.duration_ms,
    file_name: t.file_name,
    notebook_id: t.notebook_id ?? null,
    tables: t.tables ?? null,
    mime_type: t.mime_type,
    file_size: t.file_size,
  };
}

// --- Receiving a share from another app ---

/**
 * A short, plain reason for a failed share, from the error the copy or save threw.
 * The full error is shown separately as "Details" so a tester can screenshot it.
 */
export function shareFailureReason(error: string): string {
  const e = error.toLowerCase();
  if (/permission|securityexception|not allowed|denied|isn't readable|is not readable|unable to read/.test(e)) {
    return 'The other app did not allow Engram to read the file.';
  }
  if (/enospc|no space|not enough space|disk full|storage is full/.test(e)) {
    return 'Your phone is out of space, so the file could not be copied.';
  }
  if (/not found|no such file|enoent|does not exist|doesn't exist|filenotfound/.test(e)) {
    return 'The file was gone before Engram could copy it.';
  }
  return 'The file could not be copied into Engram.';
}

/** What the person sees for a shared file that was not kept: "picture", "video" and so on. */
export function sharedFileWord(shareType: string): string {
  return { image: 'picture', video: 'video', audio: 'recording' }[shareType] ?? 'file';
}

/** The ways to read a shared file, best first and without repeats: the share library's cache copy, then the other app's address. */
export function copySources(cached: string | null, original: string): string[] {
  return [...new Set([cached, original].filter((s): s is string => !!s))];
}
