import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Header } from '@/components/ui';
import { useDb } from '@/db/provider';
import * as repo from '@/db/repo';
import type { Thought } from '@/db/types';
import { dataChanged } from '@/lib/bus';
import { capture, relink } from '@/lib/capture';
import { noteRestored } from '@/lib/history';
import { changeSummary, versionText, wordDiff } from '@/lib/history.logic';
import { when } from '@/lib/text';
import { showToast } from '@/lib/toast';
import { type, useTheme } from '@/theme';

/** Earlier versions of a note (#59), kept on this phone: what changed, and a way back. */
export default function HistoryScreen() {
  const db = useDb();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [note, setNote] = useState<Thought | null>(null);
  const [versions, setVersions] = useState<repo.Version[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all([repo.getThought(db, id), repo.versionsOf(db, id)]).then(([t, v]) => {
      if (!live) return;
      setNote(t);
      setVersions(v);
    });
    return () => {
      live = false;
    };
  }, [db, id]);

  // Each version is compared with the one after it (the text that replaced it), the newest with now.
  const rows = useMemo(() => {
    if (!note || !versions) return [];
    return versions.map((v, i) => {
      const next = i === 0 ? versionText(note) : versionText(versions[i - 1]);
      const prev = versions[i + 1];
      return {
        v,
        sub: prev ? changeSummary(wordDiff(versionText(prev), versionText(v))) : 'First version',
        diff: wordDiff(versionText(v), next),
      };
    });
  }, [note, versions]);
  const chosen = rows.find((r) => r.v.id === picked) ?? null;

  const restore = (v: repo.Version) =>
    Alert.alert('Put this version back?', 'The text you have now is kept as a version, so you can come back to it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Restore',
        onPress: () =>
          void repo.restoreVersion(db, v).then(async () => {
            await relink(db, id).catch(() => {});
            noteRestored(id);
            dataChanged(id);
            showToast('Earlier version put back');
            router.back();
          }),
      },
    ]);

  const copy = async (v: repo.Version) => {
    const made = await capture(db, { kind: 'text', title: v.title ? `${v.title} (earlier version)` : null, body: v.body ?? '', body_html: v.body_html }, { quiet: true });
    showToast('Copied as a new note');
    router.replace({ pathname: '/thought/[id]', params: { id: made.id } });
  };

  const name = note?.title || 'This note';
  const n = versions?.length ?? 0;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40, gap: 16 }}>
        <Header title="Versions" back="Note" sub={versions ? `${name}, ${n} ${n === 1 ? 'version' : 'versions'} kept on this phone` : undefined} />

        <View>
          <View style={[styles.row, { borderColor: c.line }]}>
            <View style={{ flex: 1 }}>
              <Text style={[type.label, { color: c.ink }]}>Now</Text>
              <Text style={[type.meta, { color: c.soft }]}>Current</Text>
            </View>
          </View>
          {rows.map((r) => (
            <Pressable
              key={r.v.id}
              accessibilityRole="button"
              accessibilityState={{ selected: picked === r.v.id }}
              onPress={() => setPicked(picked === r.v.id ? null : r.v.id)}
              style={({ pressed }) => [styles.row, { borderColor: c.line, backgroundColor: picked === r.v.id ? c.surface : 'transparent', opacity: pressed ? 0.7 : 1 }]}>
              <View style={{ flex: 1 }}>
                <Text style={[type.label, { color: c.ink }]}>{capital(when(r.v.at))}</Text>
                <Text style={[type.meta, { color: c.soft }]}>{r.sub}</Text>
              </View>
            </Pressable>
          ))}
          {versions && n === 0 ? (
            <Text style={[type.body, styles.pad, { color: c.soft }]}>No earlier versions yet. Each time you change this note, the text it had is kept here.</Text>
          ) : null}
        </View>

        {chosen ? (
          <View style={styles.pad}>
            <Text style={[type.smallStrong, { color: c.soft }]}>What changed</Text>
            <Text style={[type.meta, { color: c.soft }]}>Underlined words were added after this version. Struck words were taken out.</Text>
            <Text style={[type.body, { color: c.ink }]}>
              {chosen.diff.map((p, i) => (
                <Text
                  key={i}
                  style={
                    p.kind === 'added'
                      ? { color: c.accent, textDecorationLine: 'underline' }
                      : p.kind === 'removed'
                        ? { color: c.soft, textDecorationLine: 'line-through' }
                        : undefined
                  }>
                  {p.text}
                </Text>
              ))}
            </Text>
            <View style={styles.buttons}>
              <Button title="Restore this one" tone="solid" icon="rotate-ccw" onPress={() => restore(chosen.v)} />
              <Button title="Copy as new note" icon="copy" onPress={() => void copy(chosen.v)} />
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const styles = StyleSheet.create({
  row: { minHeight: 56, paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center' },
  pad: { paddingHorizontal: 20, gap: 10 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
});
