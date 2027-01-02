/**
 * How Today orders and groups notes. Plain logic, no React Native, so the Node
 * tests run it. The setting is the `today_order` meta key.
 */
import { dayLabel } from '@/lib/text';

/** Newest first (when a note was made), or last edited first (when it was last changed). */
export type TodayOrder = 'newest' | 'edited';

type Dated = { id: string; created_at: number; updated_at: number | null };

export const parseTodayOrder = (v: string | null | undefined): TodayOrder => (v === 'edited' ? 'edited' : 'newest');

/** When a note was last touched: its last change, or when it was made if it was never changed. */
export const touchedAt = (t: Dated): number => Math.max(t.updated_at ?? 0, t.created_at);

/** The time Today sorts and groups a note by, for the chosen order. */
export const sortTime = (t: Dated, order: TodayOrder): number => (order === 'edited' ? touchedAt(t) : t.created_at);

/** The notes in Today's order. The input is newest first (as `listThoughts` gives it) and is not changed. */
export function inTodayOrder<T extends Dated>(thoughts: T[], order: TodayOrder): T[] {
  if (order === 'newest') return thoughts;
  return [...thoughts].sort((a, b) => touchedAt(b) - touchedAt(a) || b.created_at - a.created_at);
}

/** Today's list split into days ("Today", "Yesterday", a date), in the chosen order. */
export function daySections<T extends Dated>(thoughts: T[], order: TodayOrder, now: number = Date.now()): { title: string; data: T[] }[] {
  const out: { title: string; data: T[] }[] = [];
  for (const t of inTodayOrder(thoughts, order)) {
    const title = dayLabel(sortTime(t, order), now);
    const last = out[out.length - 1];
    if (last && last.title === title) last.data.push(t);
    else out.push({ title, data: [t] });
  }
  return out;
}

/** The note Today shows as "Latest", above its cards: the first in the chosen order. */
export function latestNote<T extends Dated>(thoughts: T[], order: TodayOrder): T | null {
  return inTodayOrder(thoughts, order)[0] ?? null;
}

/** The highlighted latest thought is shown once, not repeated in the stream below it. */
export function afterLatest<T extends Dated>(thoughts: T[], latest: T | null): T[] {
  return latest ? thoughts.filter((thought) => thought.id !== latest.id) : thoughts;
}
