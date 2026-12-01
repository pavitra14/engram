/**
 * Bringing old thoughts back at the moment they matter. Plain logic, no React
 * Native, so the Node tests run it.
 */
const DAY = 86_400_000;

type Dated = { id: string; created_at: number };

/**
 * Up to `max` notes at least `minAgeDays` older than `target`, closest first, leaving out the
 * target itself, notes already linked to it and pairs the person said are unrelated (`skip`).
 * `scored` carries a closeness for each candidate (by meaning, or by words when meaning is off).
 */
export function olderRelated<T extends Dated>(target: Dated, scored: { item: T; score: number }[], skip: Set<string>, minAgeDays = 30, max = 3): T[] {
  return scored
    .filter((s) => s.item.id !== target.id && !skip.has(s.item.id) && target.created_at - s.item.created_at >= minAgeDays * DAY)
    .sort((a, b) => b.score - a.score || (a.item.id < b.item.id ? -1 : 1))
    .slice(0, max)
    .map((s) => s.item);
}

/** The pair keys ("a:b", a < b) that stand for `id` with each of `others`. */
export function pairKeys(id: string, others: string[]): Set<string> {
  return new Set(others.map((o) => (id < o ? `${id}:${o}` : `${o}:${id}`)));
}

/** True for a note long enough to say it repeats another: four words or more. */
export function longEnoughToRepeat(text: string): boolean {
  return text.trim().split(/\s+/).filter(Boolean).length >= 4;
}

/** The note a new one most likely repeats: the closest at or above `bar`, or null. `candidates` are live notes. */
export function likelyRepeat(near: { id: string; cos: number }[], bar: number, selfId: string): string | null {
  const best = near.filter((n) => n.id !== selfId && n.cos >= bar).sort((a, b) => b.cos - a.cos || (a.id < b.id ? -1 : 1))[0];
  return best ? best.id : null;
}

/**
 * "Worth another look": an older note (a week or more old) that is close in meaning to something
 * saved in the last two days, or null. The same data always gives the same answer.
 */
export function olderForRecent<T extends Dated>(
  notes: T[],
  vectors: Map<string, Float32Array>,
  now: number,
  bar: number,
  dot: (a: Float32Array, b: Float32Array) => number,
): T | null {
  const recent = notes.filter((n) => now - n.created_at < 2 * DAY && vectors.has(n.id));
  const old = notes.filter((n) => now - n.created_at >= 7 * DAY && vectors.has(n.id));
  let best: { note: T; cos: number } | null = null;
  for (const r of recent) {
    for (const o of old) {
      const cos = dot(vectors.get(r.id) as Float32Array, vectors.get(o.id) as Float32Array);
      if (cos >= bar && (!best || cos > best.cos || (cos === best.cos && o.id < best.note.id))) best = { note: o, cos };
    }
  }
  return best ? best.note : null;
}
