import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import * as repo from '@/db/repo';
import type { Db } from '@/db/db';
import type { Thought } from '@/db/types';
import { contextAround, linkFirstMention, plainMentions } from '@/lib/backlinks.logic';
import { useDataVersion } from '@/lib/bus';
import { saveNote } from '@/lib/capture';
import { showToast } from '@/lib/toast';
import { relativeTime, titleOf } from '@/lib/text';
import { font, kindLabel, type, useTheme } from '@/theme';

/** "Links here" and "Mentioned, not linked" under a note that has a title. */
export function Backlinks({ db, id, title }: { db: Db; id: string; title: string }) {
  const { c } = useTheme();
  const version = useDataVersion();
  const [here, setHere] = useState<Thought[]>([]);
  const [unlinked, setUnlinked] = useState<Thought[]>([]);
  const name = title.trim();

  useEffect(() => {
    let live = true;
    (async () => {
      if (!name) {
        if (live) {
          setHere([]);
          setUnlinked([]);
        }
        return;
      }
      const [linking, naming] = await Promise.all([repo.mentioning(db, name), repo.mentionsOf(db, name)]);
      if (!live) return;
      setHere(linking.filter((t) => t.id !== id).sort((a, b) => b.created_at - a.created_at));
      setUnlinked(plainMentions(naming, name, id));
    })();
    return () => {
      live = false;
    };
  }, [db, id, name, version]);

  if (!name || (here.length === 0 && unlinked.length === 0)) return null;

  const link = async (t: Thought) => {
    const next = linkFirstMention(t.body, t.body_html, name);
    if (!next) return;
    // When the formatting could not be matched, the plain words win and the HTML is rebuilt from them.
    await saveNote(db, t.id, { title: t.title ?? '', text: next.text, html: next.html });
    showToast(`Linked in '${titleOf(t).slice(0, 40)}'`);
  };

  const row = (t: Thought, trailing?: { label: string; onPress: () => void }) => {
    const ctx = contextAround(t.body, name);
    return (
      <View key={t.id} style={[styles.row, { borderTopColor: c.rule }]}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/thought/[id]', params: { id: t.id } })}
          style={({ pressed }) => [styles.main, { opacity: pressed ? 0.7 : 1 }]}>
          <Text style={[type.bodyStrong, { color: c.ink }]} numberOfLines={1}>
            {titleOf(t)}
          </Text>
          <Text style={[type.meta, { color: c.soft }]}>
            {kindLabel[t.kind]}, {relativeTime(t.created_at)}
          </Text>
          {ctx ? (
            <Text style={[type.small, { color: c.soft }]} numberOfLines={3}>
              {ctx.before}
              <Text style={{ color: c.ink, fontFamily: font.semibold }}>{ctx.match}</Text>
              {ctx.after}
            </Text>
          ) : null}
        </Pressable>
        {trailing ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${trailing.label} ${titleOf(t)}`} onPress={trailing.onPress} hitSlop={8} style={styles.trailing}>
            <Text style={[type.smallStrong, { color: c.accent, fontFamily: font.semibold }]}>{trailing.label}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  };

  return (
    <View style={{ gap: 16 }}>
      {here.length > 0 ? (
        <View>
          <Text style={[type.labelStrong, styles.head, { color: c.ink }]}>Links here, {here.length}</Text>
          {here.map((t) => row(t))}
        </View>
      ) : null}
      {unlinked.length > 0 ? (
        <View>
          <Text style={[type.labelStrong, styles.head, { color: c.ink }]}>Mentioned, not linked, {unlinked.length}</Text>
          {unlinked.map((t) => row(t, { label: 'Link', onPress: () => void link(t) }))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, minHeight: 48 },
  main: { flex: 1, gap: 2, paddingVertical: 10 },
  trailing: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'flex-end', paddingLeft: 12 },
});
