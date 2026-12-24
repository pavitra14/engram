import { Feather } from '@expo/vector-icons';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Header } from '@/components/ui';
import { type, useTheme } from '@/theme';

type Library = { name: string; license: string; by?: string; texts: number[] };

/**
 * The open source libraries inside Engram, each with the license it asks to be shown with.
 * The list is made by `npm run licenses` (scripts/licenses.mjs) from what the app really holds.
 */
export default function LicensesScreen() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  // Read when the screen opens, not at launch: the texts are long and rarely looked at.
  const [{ items, texts }] = useState(() => require('@/lib/licenses.json') as { items: Library[]; texts: string[] });
  const [open, setOpen] = useState<string | null>(null);

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }}
      data={items}
      keyExtractor={(l) => l.name}
      extraData={open}
      initialNumToRender={14}
      ListHeaderComponent={
        <View style={{ paddingBottom: 12 }}>
          <Header title="Open source licenses" back="Settings" sub={`Engram is built with ${items.length} open source libraries. Tap one to read its license.`} />
        </View>
      }
      renderItem={({ item }) => {
        const shown = open === item.name;
        return (
          <View style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.rule }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: shown }}
              onPress={() => setOpen(shown ? null : item.name)}
              style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[type.label, { color: c.ink }]}>{item.name}</Text>
                <Text style={[type.meta, { color: c.soft }]}>{item.by ? `${item.license}. ${item.by}` : item.license}</Text>
              </View>
              <Feather name={shown ? 'chevron-up' : 'chevron-down'} size={18} color={c.soft} />
            </Pressable>
            {shown ? (
              <Text selectable style={[type.meta, styles.text, { color: c.ink, backgroundColor: c.surface }]}>
                {item.texts.map((n) => texts[n]).join('\n\n')}
              </Text>
            ) : null}
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 24, paddingVertical: 10 },
  text: { marginHorizontal: 24, marginBottom: 16, padding: 14, borderRadius: 12, overflow: 'hidden' },
});
