/** The daily note (#58): making a day's note and linking what was saved that day to it. */
import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import type { Thought } from '@/db/types';
import { dataChanged } from './bus';
import { capture } from './capture';
import { addDays, DAILY_TEMPLATE, DAILY_TEMPLATE_KEY, dailyHtml, dailyKey, dailyTitle, dayStart, htmlText, unticked } from './daily.logic';
import { TEMPLATES } from './habits';

/** The template chosen in Settings, or the Top three one. */
export async function dailyTemplate(db: Db): Promise<{ name: string; html: string }> {
  const name = await repo.getMeta(db, DAILY_TEMPLATE_KEY);
  return TEMPLATES.find((t) => t.name === name) ?? DAILY_TEMPLATE;
}

/**
 * Makes a day's daily note: the chosen template, with the unticked boxes of
 * the last daily note before it carried over once.
 */
export async function makeDaily(db: Db, day: string): Promise<Thought> {
  const key = dailyKey(day);
  const had = await repo.dailyNote(db, key);
  if (had) return had;
  const before = await repo.dailyNoteBefore(db, key);
  const template = await dailyTemplate(db);
  const html = dailyHtml(template.html, before ? unticked(before.body_html) : []);
  const now = Date.now();
  const start = dayStart(day);
  const end = dayStart(addDays(day, 1));
  // A past day's note is dated that day, so it sits with the day it is about.
  const created_at = now >= start && now < end ? now : start + 12 * 3600_000;
  const note = await capture(db, { kind: 'text', title: dailyTitle(day), body: htmlText(html), body_html: html, created_at }, { quiet: true });
  await repo.setMeta(db, key, note.id);
  await linkSavedThatDay(db, day, note.id);
  return note;
}

/** Links every other note saved that day to the day's note, as links the person made. */
export async function linkSavedThatDay(db: Db, day: string, dailyId: string): Promise<Thought[]> {
  const rows = (await repo.madeBetween(db, dayStart(day), dayStart(addDays(day, 1)))).filter((t) => t.id !== dailyId);
  const linked = new Set((await repo.neighboursOf(db, dailyId)).filter((n) => n.link_kind === 'manual').map((n) => n.id));
  const fresh = rows.filter((t) => !linked.has(t.id));
  // Only new links are written, so opening the screen again changes nothing.
  for (const t of fresh) await repo.upsertLink(db, dailyId, t.id, 'manual', 1);
  if (fresh.length) dataChanged();
  return rows;
}
