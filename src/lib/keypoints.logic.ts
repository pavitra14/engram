/**
 * Key points: the sentences of a long note, or a group, that carry its main idea.
 * Picked, never written: each is a piece of the person's own text. Plain logic,
 * no React Native, so the Node tests run it. Nothing is stored.
 */
import { tokenize } from './linker';

/** A note shorter than this has no use for key points. */
export const MIN_SENTENCES = 5;
export const MIN_CHARS = 600;
const MAX_POINTS = 3;

/** Sentences in order, split at . ! ? and the Hindi full stop, and at line breaks. Each is a piece of the text itself. */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?।])\s+|\n+/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const dotp = (a: Float32Array, b: Float32Array) => {
  let d = 0;
  for (let i = 0; i < a.length && i < b.length; i++) d += a[i] * b[i];
  return d;
};

type Sparse = Map<string, number>;

function cosineSparse(a: Sparse, b: Sparse): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [k, v] of a) {
    na += v * v;
    const w = b.get(k);
    if (w) dot += v * w;
  }
  for (const v of b.values()) nb += v * v;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** How near each sentence is to the middle of the text, by words (TF-IDF over the sentences). */
function wordCloseness(sentences: string[]): number[] {
  const toks = sentences.map((s) => tokenize(s));
  const df = new Map<string, number>();
  for (const t of toks) for (const w of new Set(t)) df.set(w, (df.get(w) ?? 0) + 1);
  const n = sentences.length;
  const weigh = (words: string[]): Sparse => {
    const tf = new Map<string, number>();
    for (const w of words) tf.set(w, (tf.get(w) ?? 0) + 1);
    const out: Sparse = new Map();
    for (const [w, c] of tf) out.set(w, c * (Math.log((n + 1) / (df.get(w) ?? 1)) + 0.5));
    return out;
  };
  const centre: Sparse = new Map();
  for (const t of toks) for (const [w, v] of weigh(t)) centre.set(w, (centre.get(w) ?? 0) + v);
  return toks.map((t) => (t.length < 3 ? 0 : cosineSparse(weigh(t), centre)));
}

/** The same, by meaning: each sentence's vector against the average vector. */
function meaningCloseness(vecs: Float32Array[]): number[] {
  const mid = new Float32Array(vecs[0].length);
  for (const v of vecs) v.forEach((x, i) => (mid[i] += x));
  const norm = Math.sqrt(mid.reduce((s, x) => s + x * x, 0)) || 1;
  const unit = mid.map((x) => x / norm);
  return vecs.map((v) => dotp(v, unit));
}

/**
 * Up to three sentences that carry a long note's main idea, in the order written, or none when the
 * note is short or no sentence clearly stands out. `vecs` are unit meaning vectors for each sentence
 * of `splitSentences(text)` (when the language model is on); without them, words are used.
 * `bar` is the least closeness a sentence needs when `vecs` are given.
 */
export function keyPoints(text: string, { vecs, bar = 0.2 }: { vecs?: Float32Array[]; bar?: number } = {}): string[] {
  const sentences = splitSentences(text);
  if (sentences.length < MIN_SENTENCES || text.trim().length < MIN_CHARS) return [];
  const scores = vecs && vecs.length === sentences.length && vecs[0] ? meaningCloseness(vecs) : wordCloseness(sentences);
  const mean = scores.reduce((s, x) => s + x, 0) / scores.length;
  const sd = Math.sqrt(scores.reduce((s, x) => s + (x - mean) ** 2, 0) / scores.length);
  // A sentence stands out when it is clearly closer to the middle than a typical one.
  const floor = Math.max(vecs ? bar : 0.1, mean + 0.5 * sd);
  const chosen = scores
    .map((score, i) => ({ score, i }))
    .filter((s) => s.score >= floor && sentences[s.i].split(/\s+/).length >= 4)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, MAX_POINTS)
    .sort((a, b) => a.i - b.i);
  return chosen.map((s) => sentences[s.i]);
}

/**
 * Up to three sentences for a group, each from a different note, closest to the group's middle by words;
 * none unless they come from at least two notes.
 */
export function groupKeyPoints(notes: { id: string; text: string }[]): { id: string; sentence: string }[] {
  if (notes.length < 2) return [];
  const pieces: { id: string; sentence: string }[] = [];
  for (const n of notes) for (const s of splitSentences(n.text)) pieces.push({ id: n.id, sentence: s });
  if (pieces.length < 2) return [];
  const scores = wordCloseness(pieces.map((p) => p.sentence));
  const ranked = pieces
    .map((p, i) => ({ ...p, score: scores[i], i }))
    .filter((p) => p.score > 0 && p.sentence.split(/\s+/).length >= 4)
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const out: { id: string; sentence: string }[] = [];
  for (const r of ranked) {
    if (out.some((o) => o.id === r.id)) continue;
    out.push({ id: r.id, sentence: r.sentence });
    if (out.length === MAX_POINTS) break;
  }
  return out.length >= 2 ? out : [];
}
