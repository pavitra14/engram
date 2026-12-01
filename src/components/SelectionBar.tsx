import { Feather } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDb } from '@/db/provider';
import * as repo from '@/db/repo';
import type { Thought } from '@/db/types';
import { dataChanged } from '@/lib/bus';
import { relink, removeThought, restoreThought } from '@/lib/capture';
import { addTodo } from '@/lib/reminders';
import { clearSelection, selectAll, useSelection } from '@/lib/selection';
import { showToast } from '@/lib/toast';
import { font, type, useTheme } from '@/theme';

import { Pill } from './ui';

const plural = (n: number) => `${n} ${n === 1 ? 'thought' : 'thoughts'}`;

async function load(db: ReturnType<typeof useDb>, ids: string[]): Promise<Thought[]> {
  const rows = await Promise.all(ids.map((id) => repo.getThought(db, id)));
  return rows.filter((t): t is Thought => !!t);
}

/**
 * The bar that appears while several thoughts are selected: the count at the top
 * and the actions at the bottom. One Undo covers a batch delete, and the links are
 * worked out once at the end.
 */
export function SelectionBar() {
  const db = useDb();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { active, ids, visible } = useSelection();
  const [tagging, setTagging] = useState(false);
  const [draft, setDraft] = useState('');
  const [ideas, setIdeas] = useState<{ name: string; n: number }[]>([]);

  // Back leaves selection before it leaves the screen.
  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      clearSelection();
      return true;
    });
    return () => sub.remove();
  }, [active]);

  useEffect(() => {
    if (!tagging) return;
    let live = true;
    void repo.tagCounts(db).then((r) => {
      if (live) setIdeas(r);
    });
    return () => {
      live = false;
    };
  }, [db, tagging]);

  if (!active) return null;
  const n = ids.length;

  const remove = async () => {
    const rows = await load(db, ids);
    clearSelection();
    for (const t of rows) await removeThought(db, t, { quiet: true });
    showToast(`Moved ${rows.length} to the trash`, 'Undo', () => {
      void (async () => {
        for (const t of rows) await restoreThought(db, t.id);
      })();
    });
  };
  const pin = async () => {
    const rows = await load(db, ids);
    const pinned = rows.some((t) => !t.pinned);
    await repo.setPinnedMany(db, ids, pinned);
    clearSelection();
    dataChanged();
    showToast(pinned ? `Pinned ${plural(rows.length)}.` : `Unpinned ${plural(rows.length)}.`);
  };
  const todo = async () => {
    const rows = await load(db, ids);
    clearSelection();
    for (const t of rows) if (!t.todo) await addTodo(db, t, null);
    showToast(`Added ${plural(rows.length)} to your to-do list.`);
  };
  const tag = async (name: string) => {
    const t = name.trim();
    if (!t) return;
    const chosen = [...ids];
    setTagging(false);
    setDraft('');
    clearSelection();
    await repo.addTagMany(db, chosen, t);
    for (const id of chosen) await relink(db, id);
    dataChanged();
    showToast(`Tagged ${plural(chosen.length)} ${t.replace(/^#+/, '')}.`);
  };

  const actions: { label: string; icon: keyof typeof Feather.glyphMap; run: () => void; danger?: boolean }[] = [
    { label: 'Delete', icon: 'trash-2', run: () => void remove(), danger: true },
    { label: 'Pin', icon: 'bookmark', run: () => void pin() },
    { label: 'Add a tag', icon: 'hash', run: () => setTagging(true) },
    { label: 'To-do', icon: 'check-square', run: () => void todo() },
  ];

  return (
    <>
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <View style={[styles.top, { paddingTop: insets.top + 8, backgroundColor: c.surface, borderBottomColor: c.line }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close selection" onPress={clearSelection} style={styles.hit}>
            <Feather name="x" size={22} color={c.ink} />
          </Pressable>
          <Text accessibilityLiveRegion="polite" style={[type.labelStrong, { color: c.ink, flex: 1 }]}>
            {n} selected
          </Text>
          <Pressable accessibilityRole="button" onPress={selectAll} disabled={visible.length === 0} style={styles.hit}>
            <Text style={[type.label, { color: c.accent }]}>Select all</Text>
          </Pressable>
        </View>
        <View style={{ flex: 1 }} pointerEvents="none" />
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 8, backgroundColor: c.surface, borderTopColor: c.line }]}>
          {actions.map((a) => (
            <Pressable key={a.label} accessibilityRole="button" accessibilityLabel={a.label} disabled={n === 0} onPress={a.run} style={[styles.action, { opacity: n === 0 ? 0.4 : 1 }]}>
              <Feather name={a.icon} size={20} color={a.danger ? c.danger : c.ink} />
              <Text style={[type.meta, { color: a.danger ? c.danger : c.ink }]}>{a.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Modal visible={tagging} transparent animationType="fade" onRequestClose={() => setTagging(false)}>
        <KeyboardAvoidingView behavior="padding" style={[styles.scrim]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setTagging(false)} accessibilityLabel="Cancel" />
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
            <Text style={[type.labelStrong, { color: c.ink }]}>Add a tag to {plural(n)}</Text>
            <TextInput
              autoFocus
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={() => void tag(draft)}
              placeholder="Tag name"
              placeholderTextColor={c.faint}
              accessibilityLabel="Tag name"
              autoCapitalize="none"
              returnKeyType="done"
              style={[styles.input, { color: c.ink, borderColor: c.accent, backgroundColor: c.bg }]}
              selectionColor={c.accent}
            />
            <View style={styles.pills}>
              {ideas
                .filter((i) => !draft.trim() || i.name.toLowerCase().includes(draft.trim().replace(/^#+/, '').toLowerCase()))
                .slice(0, 6)
                .map((i) => (
                  <Pill key={i.name} label={i.name} icon="hash" onPress={() => void tag(i.name)} />
                ))}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
              <Pressable accessibilityRole="button" onPress={() => setTagging(false)} style={styles.hit}>
                <Text style={[type.label, { color: c.ink }]}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => void tag(draft)} disabled={!draft.trim()} style={[styles.hit, { opacity: draft.trim() ? 1 : 0.4 }]}>
                <Text style={[type.label, { color: c.accent }]}>Add</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingBottom: 6, borderBottomWidth: 1 },
  bottom: { flexDirection: 'row', paddingTop: 6, paddingHorizontal: 8, borderTopWidth: 1 },
  hit: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  action: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
  card: { borderRadius: 20, borderWidth: 1, padding: 18, gap: 12 },
  input: { height: 48, borderRadius: 24, borderWidth: 2, paddingHorizontal: 16, fontFamily: font.medium, fontSize: 15 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
