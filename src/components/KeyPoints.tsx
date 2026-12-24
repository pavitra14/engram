import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useFlag } from '@/cloud/flags';
import { groupKeyPoints, keyPoints, splitSentences } from '@/lib/keypoints.logic';
import { barsFor } from '@/lib/meaning.logic';
import { embedText, useSemanticState } from '@/lib/semantic';
import { type, useTheme } from '@/theme';

/**
 * A collapsed "Key points" row on a long note: up to three of its own sentences, worked out
 * on the spot and never stored. By words always; by meaning too when that is on and ready.
 */
export function KeyPoints({ text }: { text: string }) {
  const { c } = useTheme();
  const meaningOn = useFlag('meaning_search');
  const { loaded } = useSemanticState();
  const [open, setOpen] = useState(false);
  const byWords = useMemo(() => keyPoints(text), [text]);
  const [byMeaning, setByMeaning] = useState<{ text: string; points: string[] } | null>(null);

  useEffect(() => {
    if (!open || !meaningOn || !loaded || byWords.length === 0) return;
    let live = true;
    void (async () => {
      const sentences = splitSentences(text).slice(0, 80);
      const vecs: Float32Array[] = [];
      for (const s of sentences) {
        const v = await embedText(s);
        if (!v) return;
        vecs.push(v);
      }
      if (live) setByMeaning({ text, points: keyPoints(text, { vecs, bar: barsFor().KEYPOINT_BAR }) });
    })().catch(() => {});
    return () => {
      live = false;
    };
  }, [open, text, meaningOn, loaded, byWords.length]);

  const points = byMeaning && byMeaning.text === text && byMeaning.points.length > 0 ? byMeaning.points : byWords;
  if (points.length === 0) return null;
  return (
    <View style={[styles.box, { borderColor: c.line, backgroundColor: c.surface }]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)} style={styles.head}>
        <Text style={[type.labelStrong, { color: c.ink, flex: 1 }]}>Key points</Text>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.soft} />
      </Pressable>
      {open ? (
        <View style={{ gap: 10, paddingHorizontal: 16, paddingBottom: 14 }}>
          <Text style={[type.meta, { color: c.soft }]}>Picked from your note</Text>
          {points.map((p) => (
            <Text key={p} style={[type.body, { color: c.ink }]}>
              {p}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Up to three sentences from different notes in a group, each opening its note. */
export function GroupKeyPoints({ notes }: { notes: { id: string; text: string }[] }) {
  const { c } = useTheme();
  // The notes are rebuilt on every render, so what they hold is the key.
  const key = notes.map((n) => `${n.id}:${n.text.length}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const points = useMemo(() => groupKeyPoints(notes), [key]);
  if (points.length === 0) return null;
  return (
    <View style={{ gap: 8, paddingHorizontal: 24 }}>
      <Text style={[type.labelStrong, { color: c.ink }]}>Key points</Text>
      <Text style={[type.meta, { color: c.soft }]}>Picked from these notes</Text>
      {points.map((p) => (
        <Pressable
          key={`${p.id}:${p.sentence}`}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/thought/[id]', params: { id: p.id } })}
          style={{ minHeight: 48, justifyContent: 'center' }}>
          <Text style={[type.body, { color: c.ink }]}>{p.sentence}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 20, borderWidth: 1 },
  head: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
});
