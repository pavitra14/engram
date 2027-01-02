/**
 * Joining the notes search found by words with those it found by meaning.
 * Plain logic, no React Native, so the Node tests run it.
 */

const RRF_K = 60;
const rrf = (rank: number) => 1 / (RRF_K + rank + 1);

export type Merged<T> = { rows: T[]; byMeaning: Set<string> };

/** A result belongs only to the exact request that produced it, including its filters. */
export type SearchSnapshot<R, T> = { request: R; value: T };
export function forRequest<R, T>(snapshot: SearchSnapshot<R, T> | null, request: R): T | null {
  return snapshot !== null && snapshot.request === request ? snapshot.value : null;
}

/**
 * Reciprocal rank fusion. Notes found by words come first, in the order their two
 * ranks (by words, and by meaning if it found them too) earn; notes found only by
 * meaning follow, closest first. A meaning hit below `bar` is dropped, and a note
 * in both lists appears once. `meaning` is closest first.
 */
export function mergeResults<T extends { id: string }>(keyword: T[], meaning: { item: T; cos: number }[], bar: number): Merged<T> {
  const close = meaning.filter((m) => m.cos >= bar);
  const meaningRank = new Map(close.map((m, i) => [m.item.id, i]));
  const keywordIds = new Set(keyword.map((k) => k.id));
  const scored = keyword.map((k, i) => ({ k, score: rrf(i) + (meaningRank.has(k.id) ? rrf(meaningRank.get(k.id) as number) : 0), i }));
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  const only = close.filter((m) => !keywordIds.has(m.item.id)).map((m) => m.item);
  return { rows: [...scored.map((s) => s.k), ...only], byMeaning: new Set(only.map((o) => o.id)) };
}
