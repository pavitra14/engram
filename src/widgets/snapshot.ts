/**
 * What the widgets show. Android can redraw a widget while the app is closed,
 * so the few facts they need are kept in a small file the widget code can read
 * without opening the database.
 */
import { File, Paths } from 'expo-file-system';
import { createElement } from 'react';
import { Appearance, Platform } from 'react-native';
import { requestWidgetUpdate } from 'react-native-android-widget';

import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import { canEncrypt, openText, sealText } from '@/lib/crypto';
import { dueLabel, titleOf, when } from '@/lib/text';

import { MemoryWidget, noteForNow, QuickThoughtWidget, TodoWidget, type WidgetData } from './widgets';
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
  } catch (e) {
    // Widgets are a convenience; the app carries on without them.
    console.log('engram: widgets not refreshed', e instanceof Error ? e.message : String(e));
  }
}
