/**
 * Backlinks: which notes point at a note with [[its title]], the sentence
 * around each mention, and notes that name it without linking.
 * Pure functions, tested in scripts/check.ts.
 */

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Letters and digits in any script count as part of a word. */
const WORD = '[\\p{L}\\p{N}_]';

export type Context = { before: string; match: string; after: string };

/** Ranges of the text that sit inside [[ … ]]. */
function bracketRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of text.matchAll(/\[\[[^\[\]\n]{1,140}\]\]/g)) out.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
  return out;
}

const inside = (at: number, ranges: [number, number][]) => ranges.some(([a, b]) => at >= a && at < b);

/** The sentence (at most about 140 characters) around the first mention of `title`, linked or not. */
export function contextAround(text: string, title: string, max = 140): Context | null {
  const t = title.trim();
  if (!t) return null;
  const linked = new RegExp(`\\[\\[\\s*${esc(t)}\\s*(?:\\|[^\\]\\n]*)?\\]\\]`, 'iu').exec(text);
  const plain = linked ? null : new RegExp(`(?<!${WORD})${esc(t)}(?!${WORD})`, 'iu').exec(text);
  const hit = linked ?? plain;
  if (!hit) return null;
  const start = hit.index;
  const end = start + hit[0].length;
  // The sentence: back to the last . ! ? or new line, on to the next one.
  let a = start;
  while (a > 0 && !/[.!?\n]/.test(text[a - 1])) a--;
  let b = end;
  while (b < text.length && !/[.!?\n]/.test(text[b])) b++;
  if (b < text.length && text[b] !== '\n') b++;
  let before = text.slice(a, start).trimStart();
  let after = text.slice(end, b).trimEnd();
  const room = Math.max(0, max - t.length);
  if (before.length + after.length > room) {
    const half = Math.floor(room / 2);
    if (before.length > half && after.length > half) {
      before = `…${before.slice(before.length - half).trimStart()}`;
      after = `${after.slice(0, half).trimEnd()}…`;
    } else if (before.length > half) {
      const keep = room - after.length;
      before = `…${before.slice(before.length - keep).trimStart()}`;
    } else {
      after = `${after.slice(0, room - before.length).trimEnd()}…`;
    }
  }
  return { before, match: linked ? t : hit[0], after };
}

/** Whether the text has [[title]] (or [[title|alias]]). */
export function linksTo(text: string, title: string): boolean {
  const t = title.trim();
  if (!t) return false;
  return new RegExp(`\\[\\[\\s*${esc(t)}\\s*(?:\\|[^\\]\\n]*)?\\]\\]`, 'iu').test(text);
}

/** Index of the first whole-word mention of `title` outside [[ ]], or -1. */
export function firstPlainMention(text: string, title: string): number {
  const t = title.trim();
  if (!t) return -1;
  const ranges = bracketRanges(text);
  const re = new RegExp(`(?<!${WORD})${esc(t)}(?!${WORD})`, 'giu');
  for (const m of text.matchAll(re)) if (!inside(m.index ?? 0, ranges)) return m.index ?? 0;
  return -1;
}

export type Mentionable = { id: string; title: string | null; body: string };

/**
 * Notes whose words name `title` (whole words, any case) but which have no
 * [[link]] to it. Titles shorter than 4 characters are too common to look for.
 */
export function plainMentions<T extends Mentionable>(notes: T[], title: string, selfId: string): T[] {
  const t = title.trim();
  if (t.length < 4) return [];
  return notes.filter((n) => n.id !== selfId && !linksTo(n.body, t) && firstPlainMention(n.body, t) >= 0);
}

/**
 * Turns the first plain mention of `title` into [[title]], in the plain words
 * and in the HTML. The HTML is changed only where the same words appear in a
 * text run (not inside a tag); when they don't, the HTML is left for the
 * editor to rebuild and null is returned for it.
 */
export function linkFirstMention(text: string, html: string | null, title: string): { text: string; html: string | null } | null {
  const t = title.trim();
  const at = firstPlainMention(text, t);
  if (at < 0) return null;
  const words = text.slice(at, at + t.length);
  const nextText = `${text.slice(0, at)}[[${words}]]${text.slice(at + t.length)}`;
  if (!html) return { text: nextText, html: null };
  // Walk the HTML's text runs only.
  const re = new RegExp(`(?<!${WORD})${esc(t)}(?!${WORD})`, 'iu');
  let out = '';
  let done = false;
  for (const part of html.split(/(<[^>]*>)/)) {
    if (done || part.startsWith('<')) {
      out += part;
      continue;
    }
    const ranges = bracketRanges(part);
    const all = [...part.matchAll(new RegExp(re.source, 'giu'))].filter((m) => !inside(m.index ?? 0, ranges));
    if (all.length) {
      const m = all[0];
      const i = m.index ?? 0;
      out += `${part.slice(0, i)}[[${m[0]}]]${part.slice(i + m[0].length)}`;
      done = true;
    } else out += part;
  }
  return { text: nextText, html: done ? out : null };
}
