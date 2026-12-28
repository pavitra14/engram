import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type EditorTrigger, NoteEditor, type NoteEditorHandle, type NoteValue } from '@/components/NoteEditor';
import { EditorTools } from '@/components/EditorTools';
import { useBodyBlocks } from '@/components/BodyBlocks';
import { TableBlock } from '@/components/TableBlock';
import { newTable, type NoteTable, stringifyTables } from '@/lib/tables.logic';
import { Pill, RoundButton } from '@/components/ui';
import { TEMPLATES } from '@/lib/habits';
import { useDb } from '@/db/provider';
import { NewNote } from '@/lib/newnote';
import { isUntouched } from '@/lib/newnote.logic';
import { bodyPictures } from '@/lib/pictures.logic';
import { htmlToText, when } from '@/lib/text';
import { type, useTheme } from '@/theme';
import { count, M } from '@/lib/usage';

/**
 * A new note: a title and a body with formatting. Opened from the capture bar, a widget, or a calendar event.
 * It saves itself while it is written, when the screen closes and when Engram goes behind another app.
 */
export default function ComposeScreen() {
  const db = useDb();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ text?: string; title?: string; event_id?: string; event_at?: string; from?: string }>();
  useEffect(() => {
    if (params.from === 'widget') count(M.fromWidget);
    else if (params.from === 'shortcut' || params.from === 'tile') count(M.fromTileOrShortcut);
  }, [params.from]);
  const editor = useRef<NoteEditorHandle | null>(null);
  const [has, setHas] = useState(() => !!(params.text || params.title));
  const [typed, setTyped] = useState(false);
  const [saving, setSaving] = useState(false);
  const [inBody, setInBody] = useState(false);
  const [active, setActive] = useState({});
  const [trigger, setTrigger] = useState<EditorTrigger | null>(null);
  const [tables, setTables] = useState<NoteTable[]>([]);
  // Choosing a template restarts the editor with that outline in it.
  const [seed, setSeed] = useState<{ key: number; name?: string; title?: string; html?: string }>({ key: 0 });
  const eventAt = params.event_at ? Number(params.event_at) : null;

  // The note as it was last typed, for when the editor is already gone.
  const latest = useRef<NoteValue>({ title: params.title ?? '', text: params.text ?? '', html: null });
  const tablesNow = useRef<NoteTable[]>([]);
  const [note] = useState(
    () =>
      new NewNote(
        db,
        { title: params.title ?? '', text: params.text ?? '' },
        params.event_id ? { event_id: params.event_id, event_title: params.title ?? null, event_at: eventAt } : null,
      ),
  );

  useEffect(
    () =>
      note.readFrom(
        () => ({ ...(editor.current?.typed() ?? latest.current), tables: stringifyTables(tablesNow.current) }),
        async () => ({ ...((await editor.current?.value()) ?? latest.current), tables: stringifyTables(tablesNow.current) }),
      ),
    [note],
  );

  const changeTables = (next: NoteTable[]) => {
    tablesNow.current = next;
    setTables(next);
    setTyped(true);
    setHas(next.length > 0 || latest.current.title.trim().length > 0 || latest.current.text.trim().length > 0 || bodyPictures(latest.current.html).length > 0);
    note.changed();
  };
  const blocks = useBodyBlocks({ editor, onTable: () => changeTables([...tables, newTable()]) });

  // Android may close Engram while it is behind another app, without a word to this screen.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') void note.away().catch(() => {});
    });
    return () => sub.remove();
  }, [note]);
  // And something else may open in this screen's place.
  useEffect(
    () => () => {
      const v = latest.current;
      note.closed({ ...v, text: v.html ? htmlToText(v.html) : v.text, tables: stringifyTables(tablesNow.current) });
    },
    [note],
  );

  const leaving = useRef(false);
  const leave = useCallback(
    async (how: 'saved' | 'left') => {
      if (leaving.current) return;
      leaving.current = true;
      setSaving(true);
      const go = () => (router.canGoBack() ? router.back() : router.replace('/'));
      const stay = () => {
        leaving.current = false;
        setSaving(false);
      };
      try {
        const kept = await note.save(how === 'saved');
        if (!kept && how === 'saved') {
          stay();
          return;
        }
        note.done(how);
        go();
      } catch (e) {
        stay();
        Alert.alert('The note was not saved', e instanceof Error ? e.message : 'Try again.', [
          { text: 'Keep writing', style: 'cancel' },
          {
            text: 'Leave without it',
            style: 'destructive',
            onPress: () => {
              note.drop();
              go();
            },
          },
        ]);
      }
    },
    [note],
  );

  // The phone's back button saves on the way out, like the button at the top.
  useEffect(() => {
    if (!typed) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      void leave('left');
      return true;
    });
    return () => sub.remove();
  }, [typed, leave]);

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
        <RoundButton icon="x" label="Close" tone="plain" onPress={() => void leave('left')} />
        <Text style={[type.meta, { color: c.soft }]}>{eventAt ? `For ${when(eventAt)}` : 'New note'}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save note"
          disabled={!has || saving}
          onPress={() => void leave('saved')}
          style={({ pressed }) => [styles.save, { backgroundColor: c.accent, opacity: !has || saving ? 0.4 : pressed ? 0.7 : 1 }]}>
          <Text style={[type.labelStrong, { color: c.onAccent }]}>Save</Text>
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 8, paddingBottom: 48 }}>
        {!typed && !params.text && !params.title ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.templates}>
            <Text style={[type.meta, { color: c.soft }]}>Start from</Text>
            {TEMPLATES.map((t) => (
              <Pill
                key={t.name}
                label={t.name}
                selected={seed.key > 0 && seed.html === t.html}
                onPress={() => {
                  setSeed({ key: seed.key + 1, name: t.name, title: t.title, html: t.html });
                  latest.current = { title: t.title, text: htmlToText(t.html), html: t.html };
                  note.startFrom({ title: t.title, text: htmlToText(t.html), decision: t.name === 'Decision' });
                  setHas(true);
                }}
              />
            ))}
          </ScrollView>
        ) : null}
        <NoteEditor
          key={seed.key}
          ref={editor}
          initialTitle={seed.title ?? params.title}
          initialHtml={seed.html}
          initialText={params.text}
          autoFocus={params.title ? 'body' : 'title'}
          bodyPlaceholder="Write here. Lists, headings and check boxes are in the bar above the keyboard."
          onChange={(v) => {
            latest.current = v;
            note.changed();
            // The editor also reports the words it opens with, which nobody typed.
            const start = seed.html ? { title: seed.title ?? '', text: htmlToText(seed.html) } : { title: params.title ?? '', text: params.text ?? '' };
            if (!isUntouched({ ...v, text: v.html ? htmlToText(v.html) : v.text, tables: null }, start)) setTyped(true);
            setHas(v.title.trim().length > 0 || v.text.trim().length > 0 || tables.length > 0 || bodyPictures(v.html).length > 0);
          }}
          onFocusBody={setInBody}
          onActive={setActive}
          onTrigger={setTrigger}
        />
        <View style={{ paddingTop: tables.length ? 16 : 0 }}>
          <TableBlock tables={tables} onChange={changeTables} />
        </View>
      </ScrollView>
      {inBody ? <EditorTools editor={editor} trigger={trigger} selfId={null} active={active} onBlock={blocks.onBlock} /> : <View style={{ height: insets.bottom }} />}
      {blocks.sheet}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  templates: { alignItems: 'center', gap: 8, paddingBottom: 16 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingBottom: 8 },
  save: { height: 48, paddingHorizontal: 22, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
