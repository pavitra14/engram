/**
 * The "Note or notebook" widget (#77), the parts with no phone in them: which note or
 * notebook each placed widget shows, what it says, and how much of that fits. Tested in
 * scripts/check.ts.
 */
import { htmlToText } from '@/lib/text';

export type Pick = { kind: 'note' | 'notebook'; id: string };
/** The choice for each placed widget, by Android's number for it, and when it was made. */
export type Picks = Record<string, Pick & { at: number }>;

/** The notebook id that stands for Inbox. */
export const INBOX = 'inbox';

export function parsePicks(raw: string | null | undefined): Picks {
  try {
    const v = JSON.parse(raw || '{}') as Record<string, Partial<Picks[string]>>;
    const out: Picks = {};
    for (const [n, p] of Object.entries(v ?? {})) {
      if (!/^\d+$/.test(n) || !p || typeof p.id !== 'string' || !p.id || (p.kind !== 'note' && p.kind !== 'notebook')) continue;
      out[n] = { kind: p.kind, id: p.id, at: Number(p.at) || 0 };
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Forgets widgets that are no longer on the home screen. A choice made in the last hour
 * stays: Android lists a new widget only once it has been put down.
 */
export function prunePicks(picks: Picks, placed: number[], now: number): Picks {
  const there = new Set(placed.map(String));
  return Object.fromEntries(Object.entries(picks).filter(([n, p]) => there.has(n) || now - p.at < 3_600_000));
}

export type Line = { text: string; box?: 'done' | 'open' };

/** What one placed widget shows. Kept in the encrypted widget file, so Android can draw it while Engram is closed. */
export type NoteWidgetContent =
  | { is: 'note'; id: string; title: string; lines: Line[] }
  | { is: 'notebook'; id: string; title: string; notes: { id: string; title: string }[] }
  /** Nothing chosen yet. */
  | { is: 'choose' }
  /** The note or notebook was deleted. */
  | { is: 'gone'; what: Pick['kind'] }
  /** App lock is on, so the home screen shows no words. */
  | { is: 'locked'; pick: Pick };

/** Enough to fill the tallest widget; the rest is read in Engram. */
const MAX_LINES = 40;
const MAX_CHARS = 240;

const DONE = '\u0001';
const OPEN = '\u0002';
const LIST = /<(ul|ol)\b([^>]*)>([\s\S]*?)<\/\1>/gi;

/** A note's words line by line, with its check boxes marked as ticked or not. For reading only. */
export function noteLines(html: string | null | undefined, body: string): Line[] {
  const marked = html?.replace(LIST, (_all, tag: string, attrs: string, inner: string) => {
    const boxes = /data-type=["']checkbox["']/i.test(attrs);
    let n = 0;
    return inner.replace(/<li\b([^>]*)>/gi, (_li, a: string) => {
      n += 1;
      if (boxes) return `<li>${/(^|\s)checked(\s|=|$)/i.test(a) ? DONE : OPEN}`;
      return `<li>${tag.toLowerCase() === 'ol' ? `${n}. ` : '• '}`;
    });
  });
  const out: Line[] = [];
  for (const raw of (marked ? htmlToText(marked) : body).split('\n')) {
    const mark = raw.trimStart()[0];
    const text = raw.replace(/[\u0001\u0002]/g, '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const short = text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS - 1).trimEnd()}…` : text;
    out.push(mark === DONE ? { text: short, box: 'done' } : mark === OPEN ? { text: short, box: 'open' } : { text: short });
    if (out.length === MAX_LINES) break;
  }
  return out;
}

/** A first line this short can stand as an untitled note's heading. */
const HEADING = 24;

/**
 * What a note's widget puts in bold and what goes under it. A note with no title of its own
 * is named by its first line elsewhere; here that line is only a heading when it is short
 * enough to be read whole. Otherwise there is no heading, and every word is in the rows.
 */
export function headAndLines(title: string | null | undefined, named: string, lines: Line[]): { title: string; lines: Line[] } {
  if (title?.trim() || lines.length === 0) return { title: named, lines };
  if (lines.length > 1 && !lines[0].box && lines[0].text.length <= HEADING) return { title: lines[0].text, lines: lines.slice(1) };
  return { title: '', lines };
}

/** What the widget's own chrome takes: the padding, and the title with the gap under it. */
const PADDING = 28;
const HEAD = 30;
/** One line of 14 sp words, the gap between two rows, and the line that says how many are left. */
const ROW = 19;
const GAP = 5;
const MORE = 18;
/** Letters of 14 sp Roboto to a dp, on the generous side so a row is never cut through. */
const CHAR = 7.4;
/** A long paragraph gets this many lines, then an ellipsis. */
export const MAX_ROWS_EACH = 4;

/** How many lines of text each row takes at this width. */
export function rowsFor(text: string, width: number, scale = 1): number {
  const perLine = Math.max(8, Math.floor((width - PADDING - 24) / (CHAR * scale)));
  return Math.min(MAX_ROWS_EACH, Math.max(1, Math.ceil(text.length / perLine)));
}

/**
 * How many rows fit a widget of this size, in dp, with the phone's text size. When not
 * all do, room is kept for "and 5 more". With no heading, its room goes to the rows.
 */
export function howManyFit(texts: string[], width: number, height: number, scale = 1, heading = true): number {
  const room = height - PADDING - (heading ? HEAD * scale : 0);
  const sizes = texts.map((t) => rowsFor(t, width, scale) * ROW * scale + GAP);
  if (sizes.reduce((a, b) => a + b, 0) <= room) return texts.length;
  let used = MORE * scale;
  let n = 0;
  for (const s of sizes) {
    if (used + s > room) break;
    used += s;
    n += 1;
  }
  return Math.max(1, Math.min(n, texts.length));
}
