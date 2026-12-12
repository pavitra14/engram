import { Feather } from '@expo/vector-icons';
import { type RefObject, useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as repo from '@/db/repo';
import { useDb } from '@/db/provider';
import type { Thought } from '@/db/types';
import { useDataVersion } from '@/lib/bus';
import { capture } from '@/lib/capture';
import { boldRuns, newNoteTitle, rankLinks } from '@/lib/linkpick.logic';
import { useNotebooks } from '@/lib/notebooks';
import { matchSlash, menuListHeight, type SlashKind } from '@/lib/slash.logic';
import { relativeTime } from '@/lib/text';
import { font, kindLabel, type, useTheme } from '@/theme';

import { type BlockKind, type EditorTrigger, FormatBar, type FormatKind, type NoteEditorHandle } from './NoteEditor';

type Active = Partial<Record<FormatKind, boolean>>;

// What else must fit between the status bar and the keyboard while a menu is open:
// the screen's top bar (64), the format bar (57), the menu's header and footer (84)
// and the least of the note that stays in sight (160). If the note's scroll area is
// squeezed until the editor is out of sight, Android drops its focus and the keyboard.
const RESERVED = 64 + 57 + 84 + 160;

/** The keyboard's height while it is up, 0 when it is down or not known yet. */
function useKeyboardHeight() {
  const [height, setHeight] = useState(() => Keyboard.metrics()?.height ?? 0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

/** How tall a menu's list may be so the note keeps room above it. */
function useMenuHeight(most: number) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  return menuListHeight(height, keyboard, RESERVED + insets.top, most);
}

/**
 * Everything that sits above the keyboard while a note's body is being
 * written: the [[ link picker or the / menu when the words ask for one, then
 * the format bar. Blocks the editor can't make itself (a table, a picture, a
 * template) go to `onBlock`.
 */
export function EditorTools({
  editor,
  trigger,
  selfId,
  active,
  onBlock,
}: {
  editor: RefObject<NoteEditorHandle | null>;
  trigger: EditorTrigger | null;
  selfId: string | null;
  active: Active;
  onBlock: (kind: 'table' | 'picture' | 'template') => void;
}) {
  const block = (kind: BlockKind) => {
    if (kind === 'link') editor.current?.startLink();
    else onBlock(kind);
  };
  return (
    <View>
      {trigger?.kind === 'link' ? <LinkPicker editor={editor} query={trigger.query} selfId={selfId} /> : null}
      {trigger?.kind === 'slash' ? <SlashMenu editor={editor} filter={trigger.filter} onBlock={onBlock} /> : null}
      <FormatBar active={active} onFormat={(k) => editor.current?.format(k)} onBlock={block} />
    </View>
  );
}

function LinkPicker({ editor, query, selfId }: { editor: RefObject<NoteEditorHandle | null>; query: string; selfId: string | null }) {
  const { c } = useTheme();
  const db = useDb();
  const version = useDataVersion();
  const books = useNotebooks(db, { archived: true });
  const [notes, setNotes] = useState<Thought[]>([]);
  useEffect(() => {
    let live = true;
    void repo.listThoughts(db, { limit: 5000 }).then((rows) => {
      if (live) setNotes(rows);
    });
    return () => {
      live = false;
    };
  }, [db, version]);
  const hits = useMemo(() => rankLinks(notes, query, selfId ?? '').filter((n) => n.title?.trim()), [notes, query, selfId]);
  const fresh = newNoteTitle(query);
  const exact = hits.some((h) => h.title?.trim().toLowerCase() === query.trim().toLowerCase());
  const bookName = (id: string | null) => (id ? books?.find((b) => b.id === id)?.name : null);
  const listHeight = useMenuHeight(260);

  return (
    <View style={[styles.sheet, { backgroundColor: c.bg, borderTopColor: c.rule }]}>
      <Text style={[type.labelStrong, styles.head, { color: c.ink }]}>Link to a note</Text>
      <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: listHeight }}>
        {hits.map((n) => {
          const book = bookName(n.notebook_id);
          return (
            <Pressable
              key={n.id}
              accessibilityRole="button"
              onPress={() => editor.current?.chooseLink(n.title!.trim())}
              style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.surface : 'transparent' }]}>
              <Text style={[type.body, { color: c.ink }]} numberOfLines={1}>
                {boldRuns(n.title!.trim(), query).map((r, i) => (
                  <Text key={i} style={r.hit ? { fontFamily: font.semibold } : undefined}>
                    {r.text}
                  </Text>
                ))}
              </Text>
              <Text style={[type.meta, { color: c.soft }]} numberOfLines={1}>
                {kindLabel[n.kind]}, {relativeTime(n.created_at)}
                {book ? `, in ${book}` : ''}
              </Text>
            </Pressable>
          );
        })}
        {fresh && !exact ? (
          <Pressable
            accessibilityRole="button"
            onPress={async () => {
              await capture(db, { kind: 'text', title: fresh, body: '' }, { quiet: true });
              editor.current?.chooseLink(fresh);
            }}
            style={({ pressed }) => [styles.row, styles.newRow, { backgroundColor: pressed ? c.surface : 'transparent' }]}>
            <Feather name="plus" size={18} color={c.accent} />
            <Text style={[type.bodyStrong, { color: c.accent, flex: 1 }]} numberOfLines={1}>
              New note called “{fresh}”
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
      <View style={styles.foot}>
        <Text style={[type.meta, { color: c.soft, flex: 1 }]}>{hits.length || fresh ? 'Pick one, or keep typing' : 'Type a title to find a note'}</Text>
        <Pressable accessibilityRole="button" onPress={() => editor.current?.dismiss()} hitSlop={8} style={styles.footBtn}>
          <Text style={[type.smallStrong, { color: c.accent, fontFamily: font.semibold }]}>Cancel link</Text>
        </Pressable>
      </View>
    </View>
  );
}

function SlashMenu({ editor, filter, onBlock }: { editor: RefObject<NoteEditorHandle | null>; filter: string; onBlock: (kind: 'table' | 'picture' | 'template') => void }) {
  const { c } = useTheme();
  const items = matchSlash(filter);
  const listHeight = useMenuHeight(280);
  const choose = async (kind: SlashKind) => {
    const e = editor.current;
    if (!e) return;
    if (kind === 'template') {
      // The template is put in after it is chosen, where the line was.
      onBlock('template');
      return;
    }
    if (kind === 'divider') {
      await e.clearSlash('<p>———</p>');
      return;
    }
    await e.clearSlash();
    if (kind === 'heading') e.format('heading');
    else if (kind === 'subheading') e.format('subheading');
    else if (kind === 'checks') e.format('checks');
    else if (kind === 'link') e.startLink();
    else onBlock(kind);
  };
  return (
    <View style={[styles.sheet, { backgroundColor: c.bg, borderTopColor: c.rule }]}>
      <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: listHeight }}>
        {items.map((i) => (
          <Pressable
            key={i.kind}
            accessibilityRole="button"
            onPress={() => void choose(i.kind)}
            style={({ pressed }) => [styles.row, styles.slashRow, { backgroundColor: pressed ? c.surface : 'transparent' }]}>
            <View style={[styles.icon, { backgroundColor: c.surface }]}>
              <Feather name={i.icon} size={18} color={c.ink} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[type.bodyStrong, { color: c.ink }]}>{i.label}</Text>
              <Text style={[type.meta, { color: c.soft }]}>{i.hint}</Text>
            </View>
          </Pressable>
        ))}
        {items.length === 0 ? <Text style={[type.small, styles.head, { color: c.soft }]}>Nothing called that. A space closes this menu.</Text> : null}
      </ScrollView>
      <View style={styles.foot}>
        <Text style={[type.meta, { color: c.soft, flex: 1 }]}>Keep typing to filter</Text>
        <Pressable accessibilityRole="button" onPress={() => editor.current?.dismiss()} hitSlop={8} style={styles.footBtn}>
          <Text style={[type.smallStrong, { color: c.accent, fontFamily: font.semibold }]}>Close</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { borderTopWidth: StyleSheet.hairlineWidth },
  head: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  row: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 8, justifyContent: 'center', gap: 2 },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  slashRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  foot: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 48 },
  footBtn: { minHeight: 48, justifyContent: 'center', paddingLeft: 12 },
});
