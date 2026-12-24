/**
 * What the widgets show. Android can redraw a widget while the app is closed,
 * so the few facts they need are kept in a small file the widget code can read
 * without opening the database.
 */
import { File, Paths } from 'expo-file-system';
import { createElement } from 'react';
import { Appearance, PixelRatio, Platform } from 'react-native';
import { getWidgetInfo, requestWidgetUpdate } from 'react-native-android-widget';

import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import { canEncrypt, openText, sealText } from '@/lib/crypto';
import { dueLabel, titleOf, when } from '@/lib/text';

import { INBOX, noteLines, type NoteWidgetContent, parsePicks, type Pick, type Picks, prunePicks } from './notewidget.logic';
import { MemoryWidget, noteForNow, NoteWidget, QuickThoughtWidget, TodoWidget, type WidgetData } from './widgets';
import { lockSetting } from '@/lib/lock';
import { parseAppearance, parseNightTheme, resolveTheme } from '@/lib/themes';

const file = () => new File(Paths.document, 'widgets.json');
/** The same data, encrypted (#51). The plain file is only read when this build can't encrypt. */
const sealedFile = () => new File(Paths.document, 'widgets.bin');

const EMPTY: WidgetData = { dark: false, todos: [], open: 0 };

export async function readWidgetData(): Promise<WidgetData> {
  try {
    const sealed = sealedFile();
    if (canEncrypt() && sealed.exists) return JSON.parse(await openText(sealed.base64Sync())) as WidgetData;
    const f = file();
    if (f.exists) return JSON.parse(f.textSync()) as WidgetData;
  } catch {
    // Fall through to an empty widget.
  }
  return EMPTY;
}

/** Keeps the widget data encrypted when this build can, and removes the plain copy older versions wrote. */
async function writeWidgetData(data: WidgetData): Promise<void> {
  const text = JSON.stringify(data);
  const sealed = await sealText(text).catch(() => null);
  if (sealed) {
    const out = sealedFile();
    if (!out.exists) out.create();
    out.writeSync(sealed, { encoding: 'base64' });
    const old = file();
    if (old.exists) old.delete();
    return;
  }
  const f = file();
  if (!f.exists) f.create();
  f.write(text);
}

const PICKS_KEY = 'widget_picks';

/** Remembers what a placed widget shows, and draws it. */
export async function pickForWidget(db: Db, number: number, pick: Pick): Promise<void> {
  const picks = parsePicks(await repo.getMeta(db, PICKS_KEY));
  picks[String(number)] = { ...pick, at: Date.now() };
  await repo.setMeta(db, PICKS_KEY, JSON.stringify(picks));
  await refreshWidgets(db);
}

/** What a placed widget shows now, for the screen that changes it. */
export async function pickOf(db: Db, number: number): Promise<Pick | null> {
  return parsePicks(await repo.getMeta(db, PICKS_KEY))[String(number)] ?? null;
}

/** How many of a notebook's notes are kept for its widget. */
const NOTEBOOK_NOTES = 20;

async function contentOf(db: Db, pick: Pick, locked: boolean): Promise<NoteWidgetContent> {
  if (pick.kind === 'note') {
    const t = await repo.getThought(db, pick.id);
    if (!t || t.trashed_at) return { is: 'gone', what: 'note' };
    if (locked) return { is: 'locked', pick };
    const title = titleOf(t);
    const lines = noteLines(t.body_html, t.body);
    // An untitled note is named by its first line, which is not said twice.
    if (!t.title?.trim() && lines.length && !lines[0].box) lines.shift();
    return { is: 'note', id: t.id, title, lines };
  }
  const books = await repo.listNotebooks(db, { archived: true });
  const book = books.find((b) => b.id === pick.id);
  if (!book && pick.id !== INBOX) return { is: 'gone', what: 'notebook' };
  if (locked) return { is: 'locked', pick };
  const known = new Set(books.map((b) => b.id));
  const notes = (await repo.listThoughts(db, { limit: 5000 }))
    .filter((t) => (book ? t.notebook_id === book.id : !t.notebook_id || !known.has(t.notebook_id)))
    .slice(0, NOTEBOOK_NOTES)
    .map((t) => ({ id: t.id, title: titleOf(t).slice(0, 140) }));
  return { is: 'notebook', id: pick.id, title: book?.name ?? 'Inbox', notes };
}

/** What every placed note widget shows. Reads nothing more when none is placed. */
async function placedNotes(db: Db): Promise<Record<string, NoteWidgetContent>> {
  const all = parsePicks(await repo.getMeta(db, PICKS_KEY));
  if (Object.keys(all).length === 0) return {};
  const placed = (await getWidgetInfo('Note')).map((w) => w.widgetId);
  const picks: Picks = prunePicks(all, placed, Date.now());
  if (Object.keys(picks).length !== Object.keys(all).length) await repo.setMeta(db, PICKS_KEY, JSON.stringify(picks));
  const locked = (await lockSetting(db)).on;
  const out: Record<string, NoteWidgetContent> = {};
  for (const [n, pick] of Object.entries(picks)) out[n] = await contentOf(db, { kind: pick.kind, id: pick.id }, locked);
  return out;
}

/** The note widget as it should look now, from the stored data. */
export const drawNoteWidget = (data: WidgetData, w: { widgetId: number; width: number; height: number }) =>
  createElement(NoteWidget, { dark: data.dark, number: w.widgetId, content: data.placed?.[String(w.widgetId)], size: { width: w.width, height: w.height }, scale: PixelRatio.getFontScale() });

/** Writes the latest to-dos for the widgets and asks Android to redraw them. */
export async function refreshWidgets(db: Db): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const todos = await repo.listOpenTodos(db);
    const dark = resolveTheme(
      parseAppearance(await repo.getMeta(db, 'appearance')),
      Appearance.getColorScheme() === 'dark',
      parseNightTheme(await repo.getMeta(db, 'night_theme')),
    ).dark;
    const now = Date.now();
    // A dozen older notes, spread through the collection, for the "From your notes" widget to turn over.
    const old = (await repo.listThoughts(db, { limit: 2000 })).filter((t) => now - t.created_at > 7 * 86_400_000 && !t.todo);
    const stride = Math.max(1, Math.floor(old.length / 12));
    const older = old.filter((_, i) => i % stride === 0).slice(0, 12).map((t) => ({ id: t.id, title: titleOf(t).slice(0, 140), when: when(t.created_at, now) }));
    const data: WidgetData = {
      dark,
      older,
      open: todos.length,
      placed: await placedNotes(db),
      todos: todos.slice(0, 4).map((t) => ({
        id: t.id,
        title: titleOf(t),
        due: t.remind_at ? dueLabel(t.remind_at) : null,
        overdue: !!t.remind_at && t.remind_at < now,
      })),
    };
    await writeWidgetData(data);
    await requestWidgetUpdate({ widgetName: 'Todo', renderWidget: () => createElement(TodoWidget, data), widgetNotFound: () => {} });
    await requestWidgetUpdate({ widgetName: 'Memory', renderWidget: () => createElement(MemoryWidget, { dark, note: noteForNow(older, now) }), widgetNotFound: () => {} });
    await requestWidgetUpdate({ widgetName: 'QuickThought', renderWidget: () => createElement(QuickThoughtWidget, { dark }), widgetNotFound: () => {} });
    await requestWidgetUpdate({ widgetName: 'Note', renderWidget: (w) => drawNoteWidget(data, w), widgetNotFound: () => {} });
  } catch (e) {
    // Widgets are a convenience; the app carries on without them.
    console.log('engram: widgets not refreshed', e instanceof Error ? e.message : String(e));
  }
}
