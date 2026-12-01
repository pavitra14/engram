/**
 * What a search remembers: the filters a person chose, saved searches that keep
 * them, and the last few things searched for. Plain logic, no React Native.
 */
import type { SearchOptions } from '@/db/repo';
import type { ThoughtKind } from '@/db/types';

export type DatePreset = 'today' | 'week' | 'month' | 'old' | 'range';
export type TodoFilter = NonNullable<SearchOptions['todo']>;
export type SortChoice = 'match' | 'newest' | 'oldest';

/** Everything a person can set on the search screen besides the words. */
export type SearchFilters = {
  kind: ThoughtKind | null;
  tag: string | null;
  from: number | null;
  to: number | null;
  todo: TodoFilter | null;
  sort: SortChoice | null;
};

export const NO_FILTERS: SearchFilters = { kind: null, tag: null, from: null, to: null, todo: null, sort: null };

/** A saved search: the words and every filter that was set. */
export type SavedSearch = { q: string } & Partial<SearchFilters>;

const DAY = 86_400_000;
const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** The from and to (to excluded) a preset stands for. */
export function dateRange(preset: Exclude<DatePreset, 'range'>, now: number = Date.now()): { from: number | null; to: number | null } {
  const today = startOfDay(now);
  if (preset === 'today') return { from: today, to: today + DAY };
  if (preset === 'week') return { from: today - 6 * DAY, to: null };
  if (preset === 'month') return { from: today - 29 * DAY, to: null };
  const d = new Date(today);
  d.setMonth(d.getMonth() - 6);
  return { from: null, to: d.getTime() };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayName = (t: number) => `${new Date(t).getDate()} ${MONTHS[new Date(t).getMonth()]}`;

/** The name of a date filter: "Today", "This week", "This month", "Older than 6 months", or "3 Mar to 9 Mar". */
export function dateLabel(from: number | null, to: number | null, now: number = Date.now()): string | null {
  if (from == null && to == null) return null;
  for (const p of ['today', 'week', 'month', 'old'] as const) {
    const r = dateRange(p, now);
    if (r.from === from && r.to === to) return { today: 'Today', week: 'This week', month: 'This month', old: 'Older than 6 months' }[p];
  }
  if (from != null && to != null) return `${dayName(from)} to ${dayName(to - 1)}`;
  if (from != null) return `Since ${dayName(from)}`;
  return `Before ${dayName(to as number)}`;
}

export const TODO_LABEL: Record<TodoFilter, string> = { open: 'Open to-dos', done: 'Done', reminder: 'Has a reminder', pinned: 'Pinned' };
export const SORT_LABEL: Record<SortChoice, string> = { match: 'Best match', newest: 'Newest', oldest: 'Oldest' };

/** The sort in force: what was chosen, else best match when words were typed, else newest. */
export function effectiveSort(chosen: SortChoice | null, hasWords: boolean): SortChoice {
  return chosen ?? (hasWords ? 'match' : 'newest');
}

export const hasAnyFilter = (f: SearchFilters): boolean => !!(f.kind || f.tag || f.from != null || f.to != null || f.todo || f.sort);

/** The options handed to the database: the kind is applied on the screen, so the counts per kind stay true. */
export function toOptions(f: SearchFilters, limit = 300): SearchOptions {
  return { tag: f.tag, from: f.from, to: f.to, todo: f.todo, sort: f.sort ?? undefined, limit };
}

/** Reads what is stored: old entries were plain strings. Anything unreadable is dropped. */
export function parseSaved(raw: string | null): SavedSearch[] {
  let v: unknown;
  try {
    v = JSON.parse(raw ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(v)) return [];
  const out: SavedSearch[] = [];
  for (const x of v) {
    if (typeof x === 'string' && x.trim()) out.push({ q: x.trim() });
    else if (x && typeof x === 'object' && typeof (x as SavedSearch).q === 'string') {
      const s = x as SavedSearch;
      out.push({
        q: s.q.trim(),
        kind: s.kind ?? null,
        tag: typeof s.tag === 'string' ? s.tag : null,
        from: typeof s.from === 'number' ? s.from : null,
        to: typeof s.to === 'number' ? s.to : null,
        todo: s.todo ?? null,
        sort: s.sort ?? null,
      });
    }
  }
  return out.filter((s) => s.q || s.tag || s.from != null || s.to != null || s.todo || s.kind);
}

const same = (a: SavedSearch, b: SavedSearch) =>
  a.q.toLowerCase() === b.q.toLowerCase() &&
  (a.kind ?? null) === (b.kind ?? null) &&
  (a.tag ?? null)?.toLowerCase() === (b.tag ?? null)?.toLowerCase() &&
  (a.from ?? null) === (b.from ?? null) &&
  (a.to ?? null) === (b.to ?? null) &&
  (a.todo ?? null) === (b.todo ?? null) &&
  (a.sort ?? null) === (b.sort ?? null);

export const isSavedSearch = (list: SavedSearch[], s: SavedSearch): boolean => list.some((x) => same(x, s));

/** Saves a search, or removes it if it is already saved. At most 12. */
export function toggleSaved(list: SavedSearch[], s: SavedSearch): SavedSearch[] {
  return isSavedSearch(list, s) ? list.filter((x) => !same(x, s)) : [s, ...list].slice(0, 12);
}

/** A short name for a saved search's chip: its words, then its filters. */
export function savedLabel(s: SavedSearch, now: number = Date.now()): string {
  const bits = [s.q, s.tag ? `#${s.tag}` : null, s.todo ? TODO_LABEL[s.todo] : null, dateLabel(s.from ?? null, s.to ?? null, now), s.kind ?? null];
  return bits.filter(Boolean).join(' · ');
}

/** The last 8 searches, newest first, each once whatever its capitals. */
export function pushRecent(list: string[], q: string): string[] {
  const t = q.trim();
  if (!t) return list;
  return [t, ...list.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 8);
}

export function parseRecent(raw: string | null): string[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}
