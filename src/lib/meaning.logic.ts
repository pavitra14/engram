/**
 * Every similarity bar that works on meaning vectors, in one place, keyed by the
 * model that produced the vectors. A new model must bring its own numbers; it can
 * never silently inherit the old one's. Plain logic, no React Native.
 *
 * Measured with `scripts/fixtures/meaning-pairs.json` through the debug action
 * `engram://meaning-report` (see docs/STATUS.md and D63).
 */

/** Stored with every vector, so vectors from an older model are never compared with a newer one. */
export const MODEL_ID = 'distiluse-base-multilingual-cased-v2';

export type Bars = {
  /** Linking: the least cosine a neighbour must have to be considered at all. */
  LINK_FLOOR: number;
  /** Linking: how many nearest thoughts each thought may link to. */
  LINK_NEIGHBOURS: number;
  /** Linking: the fixed bar used while there are too few thoughts to know a usual similarity. */
  LINK_SMALL_BAR: number;
  /** Linking: standard deviations above a thought's average similarity that a neighbour must reach. */
  LINK_STAND_OUT: number;
  /** Search by meaning: a note this close to the query may join the results. Prefer missing one to showing a wrong one. */
  SEARCH_BAR: number;
  /** "From earlier": a note this close may be offered as related. */
  RELATED_BAR: number;
  /** "Looks like...": a new note this close to an old one is a likely duplicate. Prefer a possible match to missing one. */
  DUPLICATE_BAR: number;
  /** Suggested tags: a neighbour this close gets a vote for its tags. Prefer missing one to a wrong one. */
  TAG_VOTE_BAR: number;
  /** Key points: a sentence this close to the note's middle may be picked. */
  KEYPOINT_BAR: number;
};

/**
 * The linker's values are those it used before they moved here. The rest were set on 1 Dec 2026 from the pair
 * set on the test emulator (D63): unrelated pairs reach 0.34 (Hinglish highest), paraphrases run 0.10 to 0.88,
 * duplicates never fall below 0.88. Provisional until the same report has run on two real phones (#26).
 */
export const BARS: Record<string, Bars> = {
  [MODEL_ID]: {
    LINK_FLOOR: 0.25,
    LINK_NEIGHBOURS: 3,
    LINK_SMALL_BAR: 0.25,
    LINK_STAND_OUT: 1.25,
    SEARCH_BAR: 0.43,
    RELATED_BAR: 0.4,
    DUPLICATE_BAR: 0.88,
    TAG_VOTE_BAR: 0.45,
    KEYPOINT_BAR: 0.2,
  },
};

/** The bars for a model. Throws for a model with none, so a missing entry is found by the tests, not by a person. */
export function barsFor(modelId: string = MODEL_ID): Bars {
  const b = BARS[modelId];
  if (!b) throw new Error(`No similarity bars for model ${modelId}`);
  return b;
}

export type Spread = { n: number; min: number; p10: number; p50: number; p90: number; max: number };

/** Where a list of similarities sits: numbers only. */
export function spread(values: number[]): Spread {
  const v = [...values].sort((a, b) => a - b);
  const at = (f: number) => (v.length ? v[Math.min(v.length - 1, Math.floor(f * v.length))] : NaN);
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return { n: v.length, min: r(at(0)), p10: r(at(0.1)), p50: r(at(0.5)), p90: r(at(0.9)), max: r(at(1)) };
}

/**
 * The bar that separates pairs that should match (`yes`) from pairs that should not (`no`)
 * with the fewest wrong calls. `missCost` is how much worse missing a true pair is than
 * accepting a false one: below 1 prefers misses (search, tags), above 1 prefers catches (duplicates).
 */
export function pickBar(yes: number[], no: number[], missCost = 1): number {
  const candidates = [...new Set([...yes, ...no])].sort((a, b) => a - b);
  let best = candidates[0] ?? 0;
  let bestCost = Infinity;
  for (const bar of candidates) {
    const cost = yes.filter((x) => x < bar).length * missCost + no.filter((x) => x >= bar).length;
    // On a tie, the higher bar: fewer false matches.
    if (cost < bestCost || (cost === bestCost && bar > best)) {
      best = bar;
      bestCost = cost;
    }
  }
  return Math.round(best * 1000) / 1000;
}

export type Cosine = (a: Float32Array, b: Float32Array) => number;

/** Dot product of two unit vectors. */
export function dot(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += a[i] * b[i];
  return d;
}

/** The ids whose vectors are at least `bar` close to `query`, closest first. */
export function nearest(query: Float32Array, vectors: Map<string, Float32Array>, bar: number, max = 50, skip?: Set<string>): { id: string; cos: number }[] {
  const out: { id: string; cos: number }[] = [];
  for (const [id, v] of vectors) {
    if (skip?.has(id)) continue;
    const cos = dot(query, v);
    if (cos >= bar) out.push({ id, cos });
  }
  return out.sort((a, b) => b.cos - a.cos).slice(0, max);
}
