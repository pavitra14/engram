import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { BackHandler, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { requestPinWidget } from 'react-native-android-widget';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Header } from '@/components/ui';
import { useDb } from '@/db/provider';
import * as repo from '@/db/repo';
import type { Thought } from '@/db/types';
import { useBrain } from '@/lib/brain';
import { lockSetting } from '@/lib/lock';
import { useNotebooks } from '@/lib/notebooks';
import { titleOf, when } from '@/lib/text';
import { showToast } from '@/lib/toast';
import { kindLabel, type, useTheme } from '@/theme';
import { INBOX, type Pick } from '@/widgets/notewidget.logic';
import { pickForWidget, pickOf } from '@/widgets/snapshot';

/**
 * Chooses what a "Note or notebook" widget shows (#77): opened by Android when the widget is
 * put on the home screen or changed, and by tapping one with nothing to show. Opened from
 * Settings, without a widget's number, it offers to put one there.
 */
export default function WidgetScreen() {
  const db = useDb();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { number } = useLocalSearchParams<{ number?: string }>();
  const widget = number && /^\d+$/.test(number) ? Number(number) : null;
  const books = useNotebooks(db);
  const brain = useBrain(db);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Thought[] | null>(null);
  const [now, setNow] = useState<Pick | null>(null);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    let live = true;
    void lockSetting(db).then((s) => live && setLocked(s.on));
    if (widget !== null) void pickOf(db, widget).then((p) => live && setNow(p));
    return () => {
      live = false;
    };
  }, [db, widget]);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      void (q.trim() ? repo.searchThoughts(db, q.trim(), { limit: 40 }) : Promise.resolve(null)).then((rows) => live && setFound(rows));
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [db, q]);

  const notes = useMemo(() => found ?? (brain?.thoughts ?? []).slice(0, 40), [found, brain]);

  const choose = async (pick: Pick, name: string) => {
    if (widget === null) return;
    await pickForWidget(db, widget, pick);
    showToast(`The widget shows ${name.slice(0, 40)}`);
    // Back to the home screen, where the widget is, and Engram opens on Today next time.
    router.replace('/');
    BackHandler.exitApp();
  };

  const row = (key: string, icon: 'book' | 'inbox' | 'file-text', title: string, sub: string, pick: Pick) => {
    const on = now?.kind === pick.kind && now.id === pick.id;
    return (
      <Pressable
        key={key}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        accessibilityLabel={`${title}. ${sub}`}
        onPress={() => void choose(pick, title)}
        style={({ pressed }) => [styles.row, { borderBottomColor: c.rule, opacity: pressed ? 0.6 : 1 }]}>
        <Feather name={icon} size={18} color={c.soft} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[type.bodyStrong, { color: c.ink }]} numberOfLines={1}>
            {title}
          </Text>
          <Text style={[type.meta, { color: c.soft }]} numberOfLines={1}>
            {sub}
          </Text>
        </View>
        {on ? <Feather name="check" size={18} color={c.accent} accessibilityLabel="Shown now" /> : null}
      </Pressable>
    );
  };

  if (widget === null) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 8, gap: 20 }}>
        <Header title="Note or notebook widget" back="Settings" sub="Keep one note in sight, like a shopping list, or a notebook's latest notes" />
        <View style={{ paddingHorizontal: 24, gap: 16 }}>
          <Text style={[type.body, { color: c.ink }]}>
            Put the widget on your home screen, then tap it to choose what it shows. You can add as many as you like, each with its own note.
          </Text>
          <Button
            title="Add the widget"
            tone="solid"
            style={{ alignSelf: 'flex-start' }}
            onPress={() =>
              void requestPinWidget({ widgetName: 'Note' })
                .catch(() => false)
                .then((ok) => {
                  if (!ok) showToast('Hold an empty spot on your home screen, choose Widgets, then Engram.');
                })
            }
          />
        </View>
      </View>
    );
  }

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: c.bg }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }}
      data={notes}
      keyExtractor={(t) => t.id}
      ListHeaderComponent={
        <View style={{ gap: 16, paddingBottom: 4 }}>
          <Header title="What should the widget show?" back="Today" sub="Tap a notebook or a note" />
          {locked ? (
            <Text style={[type.small, styles.pad, { color: c.soft }]}>App lock is on, so the widget hides the words and opens Engram when you tap it.</Text>
          ) : null}
          <View style={styles.pad}>
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="Search your notes"
              placeholderTextColor={c.faint}
              accessibilityLabel="Search your notes"
              style={[type.body, styles.field, { color: c.ink, borderColor: c.line, backgroundColor: c.surface }]}
              selectionColor={c.accent}
            />
          </View>
          {q.trim() ? null : (
            <View>
              <Text style={[type.labelStrong, styles.pad, { color: c.ink }]}>Notebooks</Text>
              {row(INBOX, 'inbox', 'Inbox', 'Notes in no notebook', { kind: 'notebook', id: INBOX })}
              {(books ?? []).map((b) => row(b.id, 'book', b.name, `${b.count} ${b.count === 1 ? 'note' : 'notes'}`, { kind: 'notebook', id: b.id }))}
            </View>
          )}
          <Text style={[type.labelStrong, styles.pad, { color: c.ink }]}>{q.trim() ? 'Found' : 'Latest notes'}</Text>
        </View>
      }
      ListEmptyComponent={<Text style={[type.body, styles.pad, { color: c.soft }]}>{q.trim() ? 'No notes match that.' : 'No notes yet.'}</Text>}
      renderItem={({ item }) => row(item.id, 'file-text', titleOf(item), `${kindLabel[item.kind]}, ${when(item.created_at)}`, { kind: 'note', id: item.id })}
    />
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: 24 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 24, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  field: { minHeight: 48, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14 },
});
