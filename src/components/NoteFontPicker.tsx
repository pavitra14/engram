import { Feather } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { loadNoteFont, NOTE_FONTS, noteFont, noteFontReady } from '@/lib/noteFonts';
import { type, useTheme } from '@/theme';

const SAMPLE_TITLE = 'Weekly letter to myself';
const SAMPLE_BODY = 'Write it on Sunday night, before the week starts. What went well, and what I keep putting off.';

/**
 * Settings' note font choice: a live preview of a note in the chosen font, then one
 * row per font in NOTE_FONTS, each with its name set in itself. Adding a font to
 * NOTE_FONTS adds it here.
 */
export function NoteFontPicker() {
  const { c, noteFont: chosen, setNoteFont } = useTheme();
  // Every font's files, so each row can preview itself. Loaded once, when Settings shows this.
  const [ready, setReady] = useState(() => NOTE_FONTS.filter(noteFontReady).map((f) => f.id));
  useEffect(() => {
    let live = true;
    for (const f of NOTE_FONTS) {
      void loadNoteFont(f).then((ok) => {
        if (live && ok) setReady((r) => (r.includes(f.id) ? r : [...r, f.id]));
      });
    }
    return () => {
      live = false;
    };
  }, []);

  const current = noteFont(chosen);
  const shown = ready.includes(current.id) ? current.type : null;

  return (
    <View style={{ gap: 12 }}>
      <View
        accessible
        accessibilityLabel={`Preview in ${current.label}`}
        style={[styles.preview, { backgroundColor: c.surface, borderColor: c.line }]}>
        <Text style={[type.meta, { color: c.soft }]}>Preview</Text>
        <Text style={[shown ? shown.editorTitle : type.title, { color: c.ink }]}>{SAMPLE_TITLE}</Text>
        <Text style={[shown ? shown.thoughtSmall : type.body, { color: c.ink }]}>{SAMPLE_BODY}</Text>
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel="Note font">
        {NOTE_FONTS.map((f, i) => {
          const on = f.id === chosen;
          return (
            <Pressable
              key={f.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${f.label}. ${f.about}`}
              onPress={() => setNoteFont(f.id)}
              style={({ pressed }) => [
                styles.row,
                { borderBottomColor: c.rule, borderBottomWidth: i < NOTE_FONTS.length - 1 ? 1 : 0, opacity: pressed ? 0.6 : 1 },
              ]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[ready.includes(f.id) ? f.type.thoughtSmall : type.label, { color: c.ink }]}>{f.label}</Text>
                <Text style={[type.meta, { color: c.soft }]}>{f.about}</Text>
              </View>
              <View style={[styles.radio, { borderColor: on ? c.accent : c.line, backgroundColor: on ? c.accent : 'transparent' }]}>
                {on ? <Feather name="check" size={16} color={c.onAccent} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { padding: 16, borderRadius: 20, borderWidth: 1, gap: 6 },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  radio: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
