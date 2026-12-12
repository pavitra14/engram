/**
 * The [[ link picker: when it opens, what it looks for, and which notes come first.
 * Pure functions, tested in scripts/check.ts.
 */

export type LinkTrigger = { start: number; query: string };

/**
 * When the words just before the caret are `[[` and up to 60 characters with
 * no `]` and no new line, the picker is open with those characters as the query.
 * `start` is where the `[[` begins.
 */
export function linkTrigger(text: string, caret: number): LinkTrigger | null {
  if (caret < 2 || caret > text.length) return null;
  const before = text.slice(Math.max(0, caret - 62), caret);
  const at = before.lastIndexOf('[[');
  if (at < 0) return null;
  const query = before.slice(at + 2);
  if (query.length > 60 || /[\]\n[]/.test(query)) return null;
  return { start: caret - before.length + at, query };
}

export type Pickable = { id: string; title: string | null; body: string; created_at: number; trashed_at?: number | null };

/** How well a note answers the query: lower is better, null is no match. */
function rank(n: Pickable, q: string): number | null {
  const title = (n.title ?? '').trim().toLowerCase();
  if (!q) return title ? 3 : null;
  if (title === q) return 0;
  if (title.startsWith(q)) return 1;
  if (title.includes(q)) return 2;
  if (n.body.toLowerCase().includes(q)) return 4;
  return null;
}

/**
 * Notes to offer for `[[query`: exact title, title starts with, title
 * contains, then words contain; newer first within each; never the note being
 * edited or one in the trash; at most `max`.
 */
export function rankLinks<T extends Pickable>(notes: T[], query: string, selfId: string, max = 8): T[] {
  const q = query.trim().toLowerCase();
  const scored: { n: T; r: number }[] = [];
  for (const n of notes) {
    if (n.id === selfId || n.trashed_at) continue;
    const r = rank(n, q);
    if (r !== null) scored.push({ n, r });
  }
  scored.sort((a, b) => a.r - b.r || b.n.created_at - a.n.created_at);
  return scored.slice(0, max).map((s) => s.n);
}

/** The title to give a new note made from the picker, or null when there is nothing to name it. */
export function newNoteTitle(query: string): string | null {
  const t = query.trim().replace(/\s+/g, ' ');
  return t ? t.slice(0, 140) : null;
}

/** Splits a title into runs, the query's words marked, for drawing in bold. */
export function boldRuns(title: string, query: string): { text: string; hit: boolean }[] {
  const q = query.trim();
  if (!q) return [{ text: title, hit: false }];
  const i = title.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return [{ text: title, hit: false }];
  return [
    { text: title.slice(0, i), hit: false },
    { text: title.slice(i, i + q.length), hit: true },
    { text: title.slice(i + q.length), hit: false },
  ].filter((r) => r.text);
}
