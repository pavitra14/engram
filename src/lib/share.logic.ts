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
    mime_type: t.mime_type,
    file_size: t.file_size,
  };
}
