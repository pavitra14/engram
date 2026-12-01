/**
 * Groups: thoughts that link to each other are gathered into named groups.
 *
 * Pure TypeScript, no model. Communities come from label propagation over the
 * link graph (each thought repeatedly takes the label most common among its
 * neighbours, weighted by link strength). A group is named after the
 * distinctive word most of its members share.
 */
import { surfaceTokens } from './linker';

import type { Project } from '@/db/types';

export type GroupThought = { id: string; text: string; created_at: number };
export type GroupLink = { a: string; b: string; weight: number };

export type Group = {
  /** Stable while the membership's smallest id stays the same. */
  id: string;
  name: string;
  /** Member ids, newest first. */
  members: string[];
  /** Index into the theme's group colours. */
  tone: number;
  /** Other groups this one has links into, strongest first. */
  near: string[];
  newest: number;
  /** The name Engram worked out, kept when the person has given the group a name of their own. */
  autoName?: string;
  /** What the person has said about this group: a name, and a goal and date if it is a project. */
  project?: Project;
};

export type Grouping = {
  groups: Group[];
  /** Thought id to group id. Thoughts with no group are absent. */
  groupOf: Map<string, string>;
  /** Thoughts that link to nothing. */
  loose: string[];
};

const ROUNDS = 12;
/** Words too generic to name a group, even when its members share them. */
const BLAND = new Set(
  'thought link long short easy hard good bad big small old less more best better start end use app view page side part kind sort set put take look feel'.split(' '),
);
const TONES = 8;

/** A group keeps its colour for as long as it keeps its id, whatever happens to other groups. */
function toneOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) % TONES;
}

function propagate(ids: string[], links: GroupLink[]): Map<string, string> {
  const neighbours = new Map<string, { id: string; w: number }[]>();
  for (const l of links) {
    if (!neighbours.has(l.a)) neighbours.set(l.a, []);
    if (!neighbours.has(l.b)) neighbours.set(l.b, []);
    neighbours.get(l.a)!.push({ id: l.b, w: l.weight });
    neighbours.get(l.b)!.push({ id: l.a, w: l.weight });
  }
  const label = new Map(ids.map((id) => [id, id]));
  const order = [...ids].sort();
  for (let round = 0; round < ROUNDS; round++) {
    let changed = false;
    for (const id of order) {
      const ns = neighbours.get(id);
      if (!ns || ns.length === 0) continue;
      const score = new Map<string, number>();
      for (const n of ns) {
        const l = label.get(n.id);
        if (l) score.set(l, (score.get(l) ?? 0) + n.w);
      }
      let best = label.get(id)!;
      let bestScore = -1;
      for (const [l, s] of score) {
        // Ties go to the smaller label so the result does not depend on iteration luck.
        if (s > bestScore + 1e-9 || (Math.abs(s - bestScore) <= 1e-9 && l < best)) {
          best = l;
          bestScore = s;
        }
      }
      if (best !== label.get(id)) {
        label.set(id, best);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return label;
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** The first line of a note, trimmed, as a group name when no word or phrase describes it. */
function headline(text: string): string {
  const line = text.trim().split('\n')[0].replace(/\s+/g, ' ').trim();
  return line.length > 40 ? `${line.slice(0, 39).trimEnd()}…` : line;
}

const dotProduct = (a: Float32Array, b: Float32Array) => {
  let d = 0;
  for (let i = 0; i < a.length && i < b.length; i++) d += a[i] * b[i];
  return d;
};

/** The member closest to the group's middle (the average of its vectors), if enough of them have one. */
function middleOf(members: string[], vectors: Map<string, Float32Array>): string | null {
  const have = members.filter((m) => vectors.has(m));
  if (have.length < 2) return null;
  const dim = (vectors.get(have[0]) as Float32Array).length;
  const mid = new Float32Array(dim);
  for (const m of have) (vectors.get(m) as Float32Array).forEach((x, i) => (mid[i] += x));
  let best: { id: string; cos: number } | null = null;
  for (const m of [...have].sort()) {
    const cos = dotProduct(vectors.get(m) as Float32Array, mid);
    if (!best || cos > best.cos) best = { id: m, cos };
  }
  return best?.id ?? null;
}

function nameGroups(buckets: string[][], textOf: Map<string, string>, total: number, vectors?: Map<string, Float32Array>): string[] {
  // Two words next to each other, as they appear in each note.
  const pairs = new Map<string, Map<string, string>>(); // thought id -> "stemA stemB" -> "worda wordb"
  const pairDf = new Map<string, number>();
  for (const [id, text] of textOf) {
    const seq = surfaceTokens(text).filter((t) => t.stem.length >= 3 && !/^\d+$/.test(t.stem) && !BLAND.has(t.stem));
    const map = new Map<string, string>();
    for (let i = 0; i + 1 < seq.length; i++) {
      const key = `${seq[i].stem} ${seq[i + 1].stem}`;
      if (!map.has(key)) map.set(key, `${seq[i].surface} ${seq[i + 1].surface}`);
    }
    pairs.set(id, map);
    for (const k of map.keys()) pairDf.set(k, (pairDf.get(k) ?? 0) + 1);
  }
  const tokens = new Map<string, Map<string, string>>(); // thought id -> stem -> surface
  const df = new Map<string, number>();
  for (const [id, text] of textOf) {
    const map = new Map<string, string>();
    for (const t of surfaceTokens(text)) if (!map.has(t.stem)) map.set(t.stem, t.surface);
    tokens.set(id, map);
    for (const stem of map.keys()) df.set(stem, (df.get(stem) ?? 0) + 1);
  }
  const used = new Set<string>();
  return buckets.map((members) => {
    const inGroup = new Map<string, number>();
    const surface = new Map<string, Map<string, number>>();
    for (const id of members) {
      for (const [stem, word] of tokens.get(id) ?? []) {
        inGroup.set(stem, (inGroup.get(stem) ?? 0) + 1);
        if (!surface.has(stem)) surface.set(stem, new Map());
        const forms = surface.get(stem)!;
        forms.set(word, (forms.get(word) ?? 0) + 1);
      }
    }
    const ranked = [...inGroup]
      .filter(([stem, n]) => n >= 2 && stem.length >= 3 && !/^\d+$/.test(stem) && !BLAND.has(stem))
      .map(([stem, n]) => {
        const coverage = n / members.length;
        const rarity = Math.log((total + 1) / (df.get(stem) ?? 1)) + 0.3;
        // Words used mostly inside this group describe it best.
        const focus = n / (df.get(stem) ?? n);
        return { stem, score: coverage * rarity * (0.5 + focus) };
      })
      .sort((x, y) => y.score - x.score || (x.stem < y.stem ? -1 : 1));
    const pick = ranked.find((r) => !used.has(r.stem));

    // A two-word phrase wins when it covers as many of the notes as the best word and is clearly stronger.
    const inPairs = new Map<string, { n: number; shown: Map<string, number> }>();
    for (const id of members) {
      for (const [key, shown] of pairs.get(id) ?? []) {
        const e = inPairs.get(key) ?? { n: 0, shown: new Map<string, number>() };
        e.n += 1;
        e.shown.set(shown, (e.shown.get(shown) ?? 0) + 1);
        inPairs.set(key, e);
      }
    }
    const bestPair = [...inPairs]
      .filter(([key, e]) => e.n >= 2 && !used.has(key))
      .map(([key, e]) => {
        const df = pairDf.get(key) ?? e.n;
        return { key, e, score: (e.n / members.length) * (Math.log((total + 1) / df) + 0.3) * (0.5 + e.n / df) };
      })
      .sort((x, y) => y.score - x.score || (x.key < y.key ? -1 : 1))[0];
    const pickN = pick ? (inGroup.get(pick.stem) ?? 0) : 0;
    if (bestPair && (!pick || (bestPair.e.n >= pickN && bestPair.score >= pick.score))) {
      used.add(bestPair.key);
      const shown = [...bestPair.e.shown].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0][0];
      return titleCase(shown);
    }

    if (!pick) {
      // Nothing describes the group: the note nearest its middle, if meaning vectors are at hand.
      const mid = vectors ? middleOf(members, vectors) : null;
      const head = mid ? headline(textOf.get(mid) ?? '') : '';
      return head || `${members.length} linked thoughts`;
    }
    used.add(pick.stem);
    const forms = [...(surface.get(pick.stem) ?? [])].sort((x, y) => y[1] - x[1] || x[0].length - y[0].length);
    return titleCase(forms[0]?.[0] ?? pick.stem);
  });
}

export function computeGroups(thoughts: GroupThought[], links: GroupLink[], vectors?: Map<string, Float32Array>): Grouping {
  const known = new Set(thoughts.map((t) => t.id));
  const usable = links.filter((l) => known.has(l.a) && known.has(l.b) && l.a !== l.b);
  const label = propagate([...known], usable);

  const byLabel = new Map<string, string[]>();
  for (const t of thoughts) {
    const l = label.get(t.id)!;
    if (!byLabel.has(l)) byLabel.set(l, []);
    byLabel.get(l)!.push(t.id);
  }

  const created = new Map(thoughts.map((t) => [t.id, t.created_at]));
  const buckets = [...byLabel.values()]
    .filter((m) => m.length >= 2)
    .map((m) => m.sort((x, y) => (created.get(y) ?? 0) - (created.get(x) ?? 0)))
    // Biggest first; ties by smallest id so the order is the same on every run.
    .sort((x, y) => y.length - x.length || ([...x].sort()[0] < [...y].sort()[0] ? -1 : 1));

  const textOf = new Map(thoughts.map((t) => [t.id, t.text]));
  const names = nameGroups(buckets, textOf, thoughts.length, vectors);

  const groupOf = new Map<string, string>();
  const groups: Group[] = buckets.map((members, i) => {
    const id = [...members].sort()[0];
    for (const m of members) groupOf.set(m, id);
    return { id, name: names[i], members, tone: toneOf(id), near: [], newest: created.get(members[0]) ?? 0 };
  });

  const cross = new Map<string, Map<string, number>>();
  for (const l of usable) {
    const ga = groupOf.get(l.a);
    const gb = groupOf.get(l.b);
    if (!ga || !gb || ga === gb) continue;
    for (const [x, y] of [
      [ga, gb],
      [gb, ga],
    ]) {
      if (!cross.has(x)) cross.set(x, new Map());
      cross.get(x)!.set(y, (cross.get(x)!.get(y) ?? 0) + l.weight);
    }
  }
  for (const g of groups) {
    g.near = [...(cross.get(g.id) ?? [])].sort((x, y) => y[1] - x[1]).map(([id]) => id);
  }

  const loose = thoughts.filter((t) => !groupOf.has(t.id)).map((t) => t.id);
  return { groups, groupOf, loose };
}
