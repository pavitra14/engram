/**
 * Version history (#59): how long versions are kept, and what changed between
 * two of them, word by word. Pure functions, tested in scripts/check.ts.
 */

export type VersionRow = { id: string; at: number };

/** A version under this age is not followed by another, so typing doesn't make dozens. */
export const VERSION_GAP_MS = 2 * 60_000;
/** Every version is kept this long; after it, one a day. */
export const KEEP_ALL_DAYS = 90;
/** The most versions kept for one note. */
export const MAX_VERSIONS = 200;

const dayOf = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/**
 * The versions of one note to delete: after 90 days only the newest of each
 * day stays, and at most 200 stay in all (the newest).
 */
export function thinVersions(rows: VersionRow[], now: number = Date.now()): string[] {
  const newest = [...rows].sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  const cutoff = now - KEEP_ALL_DAYS * 86_400_000;
  const seenDays = new Set<string>();
  const keep: VersionRow[] = [];
  const drop: string[] = [];
  for (const r of newest) {
    if (r.at >= cutoff) {
      keep.push(r);
      continue;
    }
    const day = dayOf(r.at);
    if (seenDays.has(day)) drop.push(r.id);
    else {
      seenDays.add(day);
      keep.push(r);
    }
  }
  for (const r of keep.slice(MAX_VERSIONS)) drop.push(r.id);
  return drop;
}

export type DiffPart = { text: string; kind: 'same' | 'added' | 'removed' };

/** Words and the spaces between them, so a diff can be put back together exactly. */
export function tokens(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

/**
 * What changed from `before` to `after`, word by word (longest common
 * subsequence). Long notes are compared by their changed middle only.
 */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = tokens(before);
  const b = tokens(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const am = a.slice(head, a.length - tail);
  const bm = b.slice(head, b.length - tail);
  const parts: DiffPart[] = [];
  const push = (text: string, kind: DiffPart['kind']) => {
    if (!text) return;
    const last = parts[parts.length - 1];
    if (last && last.kind === kind) last.text += text;
    else parts.push({ text, kind });
  };
  push(a.slice(0, head).join(''), 'same');
  if (am.length * bm.length > 4_000_000) {
    // Too long to compare word by word on a phone: show it as replaced.
    push(am.join(''), 'removed');
    push(bm.join(''), 'added');
  } else {
    const n = am.length;
    const m = bm.length;
    const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) L[i][j] = am[i] === bm[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (am[i] === bm[j]) {
        push(am[i], 'same');
        i += 1;
        j += 1;
      } else if (L[i + 1][j] >= L[i][j + 1]) {
        push(am[i], 'removed');
        i += 1;
      } else {
        push(bm[j], 'added');
        j += 1;
      }
    }
    while (i < n) push(am[i++], 'removed');
    while (j < m) push(bm[j++], 'added');
  }
  push(a.slice(a.length - tail).join(''), 'same');
  return parts;
}

/** "12 words added, 4 removed", "3 words added", "No change to the words". */
export function changeSummary(parts: DiffPart[]): string {
  const count = (kind: DiffPart['kind']) => parts.filter((p) => p.kind === kind).reduce((n, p) => n + (p.text.match(/[^\s]+/g)?.length ?? 0), 0);
  const added = count('added');
  const removed = count('removed');
  if (!added && !removed) return 'No change to the words';
  const w = (n: number) => `${n} ${n === 1 ? 'word' : 'words'}`;
  if (added && removed) return `${w(added)} added, ${removed} removed`;
  return added ? `${w(added)} added` : `${w(removed)} removed`;
}

/** The text a version is compared by: its title on the first line, then the body. */
export function versionText(v: { title: string | null; body: string | null }): string {
  return [v.title ?? '', v.body ?? ''].filter((x) => x.length > 0).join('\n');
}
