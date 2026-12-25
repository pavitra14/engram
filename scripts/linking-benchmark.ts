/**
 * Offline auto-link quality benchmark for issue #14.
 * Run with: npx tsx scripts/linking-benchmark.ts
 * These are fictional notes, not a sample of users' private data.
 */
import { readFileSync } from 'node:fs';
import { related, relateAll, type Doc } from '../src/lib/linker';

type Pair = readonly [string, string];
type Scenario = { name: string; notes: Doc[]; related: Pair[] };
type Counts = { tp: number; fp: number; fn: number; tn: number };
type Mode = 'rebuild' | 'related';
type Result = Counts & { name: string; falseLinks: string[]; missedLinks: string[] };

const key = (a: string, b: string): string => (a < b ? `${a}:${b}` : `${b}:${a}`);

function evaluate(scenario: Scenario, mode: Mode): Result {
  const { name, notes, related: expected } = scenario;
  const ids = new Set(notes.map((note) => note.id));
  if (ids.size !== notes.length || notes.some((note) => note.id.includes(':'))) throw new Error(`Invalid note ids: ${name}`);
  const wanted = new Set(expected.map(([a, b]) => {
    if (a === b || !ids.has(a) || !ids.has(b)) throw new Error(`Invalid labelled pair: ${name}, ${a}:${b}`);
    return key(a, b);
  }));
  if (wanted.size !== expected.length) throw new Error(`Duplicate labelled pair: ${name}`);

  // Rebuild returns undirected links. Related asks for each note's
  // neighbours in the same corpus, taking the union for comparison. It doesn't
  // simulate capture order, saved links or real device usage.
  const predicted = mode === 'rebuild'
    ? new Set(relateAll(notes).map(({ a, b }) => key(a, b)))
    : new Set(notes.flatMap((note) => related(note, notes).map(({ id }) => key(note.id, id))));
  const result: Result = { name, tp: 0, fp: 0, fn: 0, tn: 0, falseLinks: [], missedLinks: [] };
  for (let i = 0; i < notes.length; i++) {
    for (let j = i + 1; j < notes.length; j++) {
      const a = notes[i];
      const b = notes[j];
      const pair = key(a.id, b.id);
      const label = `${a.text} ↔ ${b.text}`;
      if (wanted.has(pair)) {
        if (predicted.has(pair)) result.tp++;
        else { result.fn++; result.missedLinks.push(label); }
      } else if (predicted.has(pair)) {
        result.fp++;
        result.falseLinks.push(label);
      } else result.tn++;
    }
  }
  return result;
}

function metrics({ tp, fp, fn }: Counts) {
  const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
  const f1 = precision + recall === 0 ? 0 : 2 * precision * recall / (precision + recall);
  return { precision, recall, f1 };
}

const pct = (n: number) => `${(100 * n).toFixed(1)}%`;
const scenarios: Scenario[] = JSON.parse(readFileSync('scripts/fixtures/linking-cases.json', 'utf8'));

for (const mode of ['rebuild', 'related'] as const) {
  const results = scenarios.map((scenario) => evaluate(scenario, mode));
  const totals = results.reduce<Counts>((sum, r) => ({ tp: sum.tp + r.tp, fp: sum.fp + r.fp, fn: sum.fn + r.fn, tn: sum.tn + r.tn }), { tp: 0, fp: 0, fn: 0, tn: 0 });
  console.log(`\n${mode} (word and metadata signals; no model vectors)`);
  console.table(results.map((r) => ({ scenario: r.name, TP: r.tp, FP: r.fp, FN: r.fn, TN: r.tn, precision: pct(metrics(r).precision), recall: pct(metrics(r).recall), F1: pct(metrics(r).f1) })));
  const m = metrics(totals);
  console.log(`${totals.tp + totals.fp + totals.fn + totals.tn} labelled pairs: ${totals.tp} TP, ${totals.fp} FP, ${totals.fn} FN, ${totals.tn} TN`);
  console.log(`Precision ${pct(m.precision)}; recall ${pct(m.recall)}; F1 ${pct(m.f1)}`);
  if (process.argv.includes('--verbose')) {
    for (const r of results) {
      if (!r.falseLinks.length && !r.missedLinks.length) continue;
      console.log(`\n${r.name}`);
      for (const label of r.falseLinks) console.log(`  false:  ${label}`);
      for (const label of r.missedLinks) console.log(`  missed: ${label}`);
    }
  }
}
