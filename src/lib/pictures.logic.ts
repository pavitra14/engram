/**
 * Pictures inside a note's body (#56): the editor keeps them as <img src="…">
 * in the HTML. Pure functions, tested in scripts/check.ts.
 */

import { mediaNameOf } from './crypto.logic';
import { safeFileName } from './names.logic';

/** The picture addresses in a body's HTML, each once, in order. */
export function bodyPictures(html: string | null | undefined): string[] {
  if (!html) return [];
  const out: string[] = [];
  for (const m of html.matchAll(/<img\b[^>]*?\bsrc\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    const src = (m[2] ?? m[3] ?? '').replace(/&amp;/g, '&');
    if (src && !out.includes(src)) out.push(src);
  }
  return out;
}

/** The pictures that live in the app's own media folder, so a backup or a delete may touch them. */
export function ownPictures(html: string | null | undefined): string[] {
  return bodyPictures(html).filter((s) => s.startsWith('file://') && /\/media\/[^/]+$/.test(s));
}

/**
 * Every file in Engram's media folder that notes point at, each once: their own files and
 * the pictures inside their text (#65). `mediaDir` is the folder's file:// address.
 */
export function filesToEncrypt(media: string[], bodies: string[], mediaDir: string): string[] {
  const all = new Set([...media, ...bodies.flatMap(ownPictures)]);
  return [...all].filter((p) => mediaNameOf(p, mediaDir));
}

/** The file's own name, the last part of its address. */
export const pictureName = (src: string) => safeFileName(src.replace(/[?#].*$/, '').split('/').pop(), 'picture');

/** The key a body picture has inside a full backup's zip. */
export const bodyPictureKey = (src: string) => `media/body/${pictureName(src)}`;

/** The same HTML with each picture address in `moved` changed to its new one. */
export function movePictures(html: string, moved: Map<string, string>): string {
  if (moved.size === 0) return html;
  return html.replace(/(<img\b[^>]*?\bsrc\s*=\s*)("([^"]*)"|'([^']*)')/gi, (all, head: string, _q, a?: string, b?: string) => {
    const src = (a ?? b ?? '').replace(/&amp;/g, '&');
    const next = moved.get(src);
    return next ? `${head}"${next.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"` : all;
  });
}

/**
 * The same HTML with Engram's own pictures moved to the address `shown` gives them, and the
 * map back. The editor reads an encrypted picture through the app's provider (#65), so it is
 * shown a content:// address while the note keeps the file's own one.
 */
export function showPictures(html: string, shown: (src: string) => string): { html: string; back: Map<string, string> } {
  const to = new Map<string, string>();
  const back = new Map<string, string>();
  for (const src of ownPictures(html)) {
    const s = shown(src);
    if (s && s !== src) {
      to.set(src, s);
      back.set(s, src);
    }
  }
  return { html: movePictures(html, to), back };
}

/** A picture's size in the note: as wide as `max` at most, keeping its shape. */
export function fitPicture(width: number, height: number, max = 320): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: max, height: Math.round((max * 3) / 4) };
  const w = Math.min(width, max);
  return { width: Math.round(w), height: Math.round((w * height) / width) };
}
