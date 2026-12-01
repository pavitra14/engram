/**
 * Suggesting tags from the notes a person has already organised. Plain logic,
 * no React Native, so the Node tests run it. Nothing is ever applied by itself.
 */

/** How many tagged notes there must be before a suggestion is worth making. */
export const MIN_TAGGED_NOTES = 10;
/** A single neighbour this close is enough on its own. */
export const VERY_CLOSE = 0.85;

export type Neighbour = { id: string; score: number };

/**
 * Up to three tags for a note. `neighbours` are its closest notes, each with a closeness;
 * the seven nearest at or above `bar` vote. A tag scores the sum of the closeness of the
 * neighbours that carry it, and needs two of them (or one at `veryClose`). Tags the note
 * already has or was told not to suggest are left out, and so is an `@person` unless the
 * name appears in the note's own words. With fewer than ten tagged notes: nothing.
 */
export function suggestTags({
  neighbours,
  tagsOf,
  own,
  words,
  dismissed,
  taggedNotes,
  bar,
  veryClose = VERY_CLOSE,
}: {
  neighbours: Neighbour[];
  tagsOf: Map<string, string[]>;
  own: string[];
  words: string;
  dismissed: string[];
  taggedNotes: number;
  bar: number;
  veryClose?: number;
}): string[] {
  if (taggedNotes < MIN_TAGGED_NOTES) return [];
  const skip = new Set([...own, ...dismissed].map((t) => t.toLowerCase()));
  const text = words.toLowerCase();
  const top = [...neighbours].filter((n) => n.score >= bar).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1)).slice(0, 7);
  const votes = new Map<string, { name: string; score: number; n: number; best: number }>();
  for (const n of top) {
    for (const tag of new Set(tagsOf.get(n.id) ?? [])) {
      const key = tag.toLowerCase();
      if (skip.has(key)) continue;
      if (tag.startsWith('@') && !text.includes(tag.slice(1).toLowerCase())) continue;
      const v = votes.get(key) ?? { name: tag, score: 0, n: 0, best: 0 };
      v.score += n.score;
      v.n += 1;
      v.best = Math.max(v.best, n.score);
      votes.set(key, v);
    }
  }
  return [...votes.values()]
    .filter((v) => v.n >= 2 || v.best >= veryClose)
    .sort((a, b) => b.score - a.score || (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1))
    .slice(0, 3)
    .map((v) => v.name);
}

/** The refusals kept per note: a short list of tag names for each of at most `cap` notes, newest last. */
export type Dismissed = Record<string, string[]>;

export function addDismissed(all: Dismissed, noteId: string, tag: string, cap = 200): Dismissed {
  const next: Dismissed = { ...all };
  const names = new Set([...(next[noteId] ?? []), tag]);
  delete next[noteId];
  next[noteId] = [...names].slice(-20);
  const keys = Object.keys(next);
  for (const k of keys.slice(0, Math.max(0, keys.length - cap))) delete next[k];
  return next;
}

export function parseDismissed(raw: string | null): Dismissed {
  try {
    const v = JSON.parse(raw ?? '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Dismissed = {};
    for (const [k, list] of Object.entries(v)) if (Array.isArray(list)) out[k] = list.filter((x): x is string => typeof x === 'string');
    return out;
  } catch {
    return {};
  }
}
