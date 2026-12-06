import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { Button, Header } from '@/components/ui';
import { useDb } from '@/db/provider';
import * as repo from '@/db/repo';
import type { Notebook } from '@/db/types';
import { dataChanged } from '@/lib/bus';
import { deleteNotebookAndNotes, deleteNotebookKeepNotes, moveToNotebook, useNotebooks } from '@/lib/notebooks';
import { type, useTheme } from '@/theme';

/** Colours a notebook can take: the theme's group colours, so every theme keeps them readable. */
export function ColourChoice({ value, onChange }: { value: number; onChange: (i: number) => void }) {
  const { c } = useTheme();
  return (
    <View style={styles.colours} accessibilityRole="radiogroup" accessibilityLabel="Colour">
      {c.groupFill.map((fill, i) => (
        <Pressable
          key={fill}
          accessibilityRole="radio"
          accessibilityState={{ selected: i === value }}
          accessibilityLabel={`Colour ${i + 1}`}
          onPress={() => onChange(i)}
          style={[styles.ring, { borderColor: i === value ? c.ink : 'transparent' }]}>
          <View style={[styles.swatch, { backgroundColor: fill, borderColor: c.groupLine[i] }]} />
        </Pressable>
      ))}
    </View>
  );
}

/**
 * Notebooks: the places you keep related notes on purpose. Make one, open it, and
 * rename, recolour, reorder, archive or delete it. Opened with ?move=id,id from
 * "Move to notebook", a new notebook takes those notes.
 */
export default function NotebooksScreen() {
  const db = useDb();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { move } = useLocalSearchParams<{ move?: string }>();
  const moving = move ? move.split(',').filter(Boolean) : [];
  const books = useNotebooks(db, { archived: true });
  const live = (books ?? []).filter((b) => !b.archived_at);
  const archived = (books ?? []).filter((b) => b.archived_at);
  const [name, setName] = useState('');
  const [colour, setColour] = useState(0);
  const [editing, setEditing] = useState<{ book: Notebook; name: string; colour: number } | null>(null);
  const [menu, setMenu] = useState<Notebook | null>(null);
  const [confirm, setConfirm] = useState<Notebook | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const create = async () => {
    const n = name.trim();
    if (!n) return;
    const book = await repo.createNotebook(db, n, colour);
    setName('');
    setColour((colour + 1) % c.groupFill.length);
    dataChanged();
    if (moving.length) {
      await moveToNotebook(db, moving, book);
      router.back();
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    await repo.updateNotebook(db, editing.book.id, { name: editing.name, color: editing.colour });
    setEditing(null);
    dataChanged();
  };

  const menuOptions: SheetOption[] = menu
    ? [
        { label: 'Open', icon: 'arrow-up-right', onPress: () => router.push({ pathname: '/notebook/[id]', params: { id: menu.id } }) },
        { label: 'Rename or recolour', icon: 'edit-2', onPress: () => setEditing({ book: menu, name: menu.name, colour: menu.color }) },
        ...(menu.archived_at
          ? []
          : [
              { label: 'Move up', icon: 'arrow-up' as const, onPress: () => void repo.moveNotebook(db, menu.id, -1).then(() => dataChanged()) },
              { label: 'Move down', icon: 'arrow-down' as const, onPress: () => void repo.moveNotebook(db, menu.id, 1).then(() => dataChanged()) },
            ]),
        {
          label: menu.archived_at ? 'Bring back from the archive' : 'Archive',
          icon: 'archive',
          onPress: () => void repo.updateNotebook(db, menu.id, { archived: !menu.archived_at }).then(() => dataChanged()),
        },
        { label: 'Delete', icon: 'trash-2', danger: true, onPress: () => setTimeout(() => setConfirm(menu), 260) },
      ]
    : [];
  const confirmOptions: SheetOption[] = confirm
    ? [
        { label: 'Delete the notebook, keep its notes in Inbox', icon: 'inbox', onPress: () => void deleteNotebookKeepNotes(db, confirm.id) },
        { label: `Delete the notebook and its ${confirm.count} ${confirm.count === 1 ? 'note' : 'notes'}`, icon: 'trash-2', danger: true, onPress: () => void deleteNotebookAndNotes(db, confirm.id) },
      ]
    : [];

  const row = (b: Notebook) => (
    <Pressable
      key={b.id}
      accessibilityRole="button"
      accessibilityLabel={`${b.name}, ${b.count} ${b.count === 1 ? 'note' : 'notes'}`}
      accessibilityHint={moving.length ? 'Moves the notes here' : 'Opens this notebook'}
      onPress={() =>
        moving.length ? void moveToNotebook(db, moving, b).then(() => router.back()) : router.push({ pathname: '/notebook/[id]', params: { id: b.id } })
      }
      onLongPress={() => setMenu(b)}
      style={({ pressed }) => [styles.row, { borderBottomColor: c.rule, opacity: pressed ? 0.6 : 1 }]}>
      <View style={[styles.icon, { backgroundColor: c.groupFill[b.color % c.groupFill.length], borderColor: c.groupLine[b.color % c.groupLine.length] }]}>
        <Feather name="book" size={18} color={c.groupText} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.bodyStrong, { color: c.ink }]} numberOfLines={1}>
          {b.name}
        </Text>
        <Text style={[type.meta, { color: c.soft }]}>
          {b.count} {b.count === 1 ? 'note' : 'notes'}
        </Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`More for ${b.name}`} hitSlop={8} onPress={() => setMenu(b)} style={styles.more}>
        <Feather name="more-horizontal" size={20} color={c.soft} />
      </Pressable>
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40, gap: 22 }}>
        <Header title="Notebooks" back={moving.length ? 'Back' : 'Today'} sub={moving.length ? `Choose where ${moving.length === 1 ? 'the note goes' : `the ${moving.length} notes go`}` : 'Keep related notes together'} />
        <View style={{ paddingHorizontal: 24, gap: 22 }}>
          {editing ? (
            <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.accent }]}>
              <Text style={[type.labelStrong, { color: c.ink }]}>Rename or recolour</Text>
              <TextInput
                autoFocus
                value={editing.name}
                onChangeText={(t) => setEditing({ ...editing, name: t })}
                onSubmitEditing={() => void saveEdit()}
                maxLength={40}
                accessibilityLabel="Notebook name"
                style={[styles.field, { color: c.ink, borderColor: c.line, backgroundColor: c.bg }]}
                selectionColor={c.accent}
              />
              <ColourChoice value={editing.colour} onChange={(i) => setEditing({ ...editing, colour: i })} />
              <View style={styles.buttons}>
                <Button title="Cancel" style={{ flex: 1 }} onPress={() => setEditing(null)} />
                <Button title="Save" tone="solid" style={{ flex: 1 }} onPress={() => void saveEdit()} />
              </View>
            </View>
          ) : (
            <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
              <Text style={[type.labelStrong, { color: c.ink }]}>New notebook</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                onSubmitEditing={() => void create()}
                placeholder="Work, Trip to Goa, Recipes"
                placeholderTextColor={c.faint}
                maxLength={40}
                returnKeyType="done"
                accessibilityLabel="Name for a new notebook"
                style={[styles.field, { color: c.ink, borderColor: c.line, backgroundColor: c.bg }]}
                selectionColor={c.accent}
              />
              <ColourChoice value={colour} onChange={setColour} />
              <Button title={moving.length ? 'Make it and move the notes' : 'Make notebook'} tone="solid" disabled={!name.trim()} onPress={() => void create()} />
            </View>
          )}

          {books && live.length === 0 ? (
            <Text style={[type.body, { color: c.soft }]}>
              A notebook is a place you choose for notes, like Work or Recipes. Groups still form by themselves across notebooks, and notes with no
              notebook stay in Inbox.
            </Text>
          ) : null}

          <View>{live.map(row)}</View>

          {archived.length ? (
            <View style={{ gap: 6 }}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: showArchived }} onPress={() => setShowArchived(!showArchived)} style={styles.archHead}>
                <Text style={[type.labelStrong, { color: c.ink, flex: 1 }]}>Archived, {archived.length}</Text>
                <Feather name={showArchived ? 'chevron-up' : 'chevron-down'} size={20} color={c.soft} />
              </Pressable>
              {showArchived ? <View>{archived.map(row)}</View> : null}
            </View>
          ) : null}
          <Text style={[type.meta, { color: c.soft }]}>Hold a notebook, or tap its three dots, to rename, reorder, archive or delete it.</Text>
        </View>
      </ScrollView>
      <ActionSheet visible={menu !== null} title={menu?.name} options={menuOptions} onClose={() => setMenu(null)} />
      <ActionSheet visible={confirm !== null} title={confirm ? `Delete ${confirm.name}?` : undefined} options={confirmOptions} onClose={() => setConfirm(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 18, borderRadius: 24, borderWidth: 1, gap: 14 },
  field: { height: 52, borderRadius: 26, borderWidth: 1, paddingHorizontal: 18, fontSize: 16 },
  colours: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  ring: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 1 },
  buttons: { flexDirection: 'row', gap: 12 },
  row: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 14, borderBottomWidth: 1, paddingVertical: 8 },
  icon: { width: 44, height: 44, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  more: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  archHead: { minHeight: 48, flexDirection: 'row', alignItems: 'center' },
});
