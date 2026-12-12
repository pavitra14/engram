import { Feather } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Header } from '@/components/ui';
import { useDb } from '@/db/provider';
import { exportFullBackup, exportMarkdown, importNotes, importNotion, type NotionExport, pickNotionExport } from '@/lib/backup';
import { rebuildAllLinks } from '@/lib/capture';
import { notionSummary, NOTION_NOTEBOOK } from '@/lib/notion.logic';
import { type, useTheme } from '@/theme';

type IconName = React.ComponentProps<typeof Feather>['name'];

function Item({ icon, title, sub, badge, busy, onPress }: { icon: IconName; title: string; sub: string; badge?: string; busy: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.item, { borderColor: c.line, opacity: busy ? 0.5 : pressed ? 0.65 : 1 }]}>
      <Feather name={icon} size={20} color={c.accent} />
      <View style={{ flex: 1 }}>
        <View style={styles.titleRow}>
          <Text style={[type.label, { color: c.ink }]}>{title}</Text>
          {badge ? <Text style={[type.meta, styles.badge, { color: c.onAccent, backgroundColor: c.accent }]}>{badge}</Text> : null}
        </View>
        <Text style={[type.meta, { color: c.soft }]}>{sub}</Text>
      </View>
      <Feather name="chevron-right" size={18} color={c.soft} />
    </Pressable>
  );
}

/** Moving notes in and out of Engram in one place (#60). */
export default function MoveScreen() {
  const db = useDb();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notion, setNotion] = useState<NotionExport | null>(null);

  const run = async (work: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const message = await work();
      if (message) setStatus(message);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const fromFiles = () =>
    run(async () => {
      const r = await importNotes(db, rebuildAllLinks);
      if (!r) return null;
      return `Added ${r.added} ${r.added === 1 ? 'note' : 'notes'}.${r.skipped ? ` ${r.skipped} ${r.skipped === 1 ? 'file was' : 'files were'} not notes and were left out.` : ''}`;
    });

  const plan = notion?.plan;
  const date = notion?.modified ? new Date(notion.modified).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40, gap: 16 }}>
        <Header title="Move your notes" back="Settings" sub="Everything stays on this phone until you share a file" />

        {plan ? (
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
            <Text style={[type.label, { color: c.ink }]}>
              {notionSummary(plan)}
              {date ? `, ${date}` : ''}
            </Text>
            <Text style={[type.small, { color: c.soft }]}>
              {plan.pages} {plan.pages === 1 ? 'page' : 'pages'}, {plan.databases} {plan.databases === 1 ? 'table' : 'tables'}, {plan.pictures} {plan.pictures === 1 ? 'picture' : 'pictures'}.
            </Text>
            <Text style={[type.small, { color: c.soft }]}>
              Sub-pages become [[links]]. Each database becomes a note with a table. Everything goes into a new notebook called {NOTION_NOTEBOOK}.
            </Text>
            <View style={styles.buttons}>
              <Button
                title={`Bring in ${plan.notes.length} ${plan.notes.length === 1 ? 'page' : 'pages'}`}
                tone="solid"
                disabled={busy}
                onPress={() =>
                  run(async () => {
                    const r = await importNotion(db, notion!, rebuildAllLinks);
                    setNotion(null);
                    return `Added ${r.added} ${r.added === 1 ? 'note' : 'notes'} to ${NOTION_NOTEBOOK}${r.pictures ? `, with ${r.pictures} ${r.pictures === 1 ? 'picture' : 'pictures'}` : ''}.`;
                  })
                }
              />
              <Button title="Not now" disabled={busy} onPress={() => setNotion(null)} />
            </View>
          </View>
        ) : null}

        {busy ? <ActivityIndicator color={c.accent} /> : null}
        {status ? <Text style={[type.small, styles.pad, { color: c.ink }]}>{status}</Text> : null}

        <View>
          <Text style={[type.smallStrong, styles.heading, { color: c.soft }]}>Take notes out</Text>
          <Item busy={busy} icon="file-text" title="Export as Markdown" sub="One file per note, links kept; opens in Obsidian" onPress={() => run(async () => `Exported ${await exportMarkdown(db)} notes.`)} />
          <Item
            busy={busy}
            icon="archive"
            title="Full backup"
            sub="Notes, pictures, recordings and versions"
            onPress={() =>
              run(async () => {
                const r = await exportFullBackup(db);
                return `Backup created with ${r.thoughts} thoughts and ${r.files} files.${r.leftOut ? ` ${r.leftOut} files could not be included.` : ''}`;
              })
            }
          />
        </View>

        <View>
          <Text style={[type.smallStrong, styles.heading, { color: c.soft }]}>Bring notes in</Text>
          <Item
            busy={busy}
            icon="box"
            title="From Notion"
            badge="New"
            sub="The zip from Export, Markdown & CSV"
            onPress={() =>
              run(async () => {
                const exp = await pickNotionExport();
                if (exp) setNotion(exp);
                return null;
              })
            }
          />
          <Item busy={busy} icon="inbox" title="From Google Keep" sub="The Takeout zip" onPress={fromFiles} />
          <Item busy={busy} icon="file" title="From Markdown or text files" sub="Single files, or a zip of a folder" onPress={fromFiles} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: 20, paddingBottom: 4 },
  pad: { paddingHorizontal: 20 },
  item: { minHeight: 64, paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { paddingHorizontal: 8, borderRadius: 10, overflow: 'hidden' },
  card: { marginHorizontal: 16, padding: 16, borderRadius: 16, borderWidth: 1, gap: 8 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 4 },
});
