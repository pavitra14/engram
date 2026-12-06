import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useDb } from '@/db/provider';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Thought } from '@/db/types';
import { setDone, setImportant } from '@/lib/reminders';
import { dueLabel, repeatSummary, titleOf } from '@/lib/text';
import { type, useTheme } from '@/theme';

import { useThoughtMenu } from './ThoughtMenu';

/** One to-do: a round check you can tap, the thought's words, and when it is due. */
export function TodoRow({ thought, divider = true }: { thought: Thought; divider?: boolean }) {
  const db = useDb();
  const { c, note } = useTheme();
  const done = thought.done_at != null;
  const [now] = useState(() => Date.now());
  const overdue = !done && thought.remind_at != null && thought.remind_at < now;
  const openMenu = useThoughtMenu();
  const title = titleOf(thought);
  const important = thought.priority === 1;
  return (
    <View style={[styles.row, divider && { borderBottomWidth: 1, borderBottomColor: c.rule }]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={done ? `Mark as not done: ${title}` : `Mark as done: ${title}`}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          void setDone(db, thought, !done);
        }}
        hitSlop={8}
        style={styles.checkWrap}>
        <View style={[styles.check, { borderColor: done ? c.accent : c.soft, backgroundColor: done ? c.accent : 'transparent' }]}>
          {done ? <Feather name="check" size={16} color={c.onAccent} /> : null}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: '/thought/[id]', params: { id: thought.id } })}
        onLongPress={() => openMenu(thought)}
        delayLongPress={350}
        style={({ pressed }) => [styles.words, { opacity: pressed ? 0.6 : 1 }]}>
        <Text
          style={[note.thoughtSmall, { color: done ? c.soft : c.ink, textDecorationLine: done ? 'line-through' : 'none' }]}
          numberOfLines={2}>
          {title}
        </Text>
        {done ? (
          <Text style={[type.meta, { color: c.soft }]}>Done</Text>
        ) : thought.remind_at ? (
          <View style={styles.due}>
            <Feather name="bell" size={12} color={overdue ? c.danger : c.soft} />
            <Text style={[type.meta, { color: overdue ? c.danger : c.soft }]}>
              {dueLabel(thought.remind_at)}
              {thought.repeat ? `, ${repeatSummary(thought.repeat, thought.repeat_until).toLowerCase()}` : ''}
            </Text>
          </View>
        ) : null}
        {!done && thought.focus_min ? <Text style={[type.meta, { color: c.soft }]}>{thought.focus_min} min of focus so far</Text> : null}
      </Pressable>
      {done ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: important }}
          accessibilityLabel={important ? `Important. Tap to unmark: ${title}` : `Mark as important: ${title}`}
          onPress={() => void setImportant(db, thought, !important)}
          style={styles.star}>
          <Feather name="star" size={20} color={important ? c.accent : c.faint} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 12 },
  star: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  checkWrap: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, paddingVertical: 12, gap: 4 },
  due: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
