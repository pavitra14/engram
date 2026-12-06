import { Feather } from '@expo/vector-icons';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ACCENT_NAMES, ACCENTS, type AccentName, DARK_THEMES, type Palette, paletteFor, THEMES, type ThemeDef } from '@/lib/themes';
import { type, useTheme } from '@/theme';

/** A small picture of a screen in a palette: a title bar, two notes, an accent button and group dots. */
function Swatch({ p, label }: { p: Palette; label?: string }) {
  return (
    <View style={[styles.swatch, { backgroundColor: p.bg, borderColor: p.line }]}>
      <View style={[styles.bar, { backgroundColor: p.ink, width: '46%' }]} />
      <View style={[styles.note, { backgroundColor: p.surface, borderColor: p.rule }]}>
        <View style={[styles.line, { backgroundColor: p.ink, width: '80%' }]} />
        <View style={[styles.line, { backgroundColor: p.soft, width: '55%' }]} />
      </View>
      <View style={styles.foot}>
        {p.groupFill.slice(0, 3).map((g, i) => (
          <View key={g} style={[styles.dot, { backgroundColor: g, borderColor: p.groupLine[i] }]} />
        ))}
        <View style={{ flex: 1 }} />
        <View style={[styles.button, { backgroundColor: p.accent }]} />
      </View>
      {label ? <Text style={[styles.tag, { color: p.soft }]}>{label}</Text> : null}
    </View>
  );
}

function Card({ selected, title, about, onPress, children }: { selected: boolean; title: string; about: string; onPress: () => void; children: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${title}. ${about}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { borderColor: selected ? c.accent : c.line, backgroundColor: c.bg, opacity: pressed ? 0.7 : 1 }]}>
      {children}
      <View style={styles.cardHead}>
        <Text style={[type.smallStrong, { color: c.ink, flex: 1 }]} numberOfLines={1}>
          {title}
        </Text>
        {selected ? (
          <View style={[styles.check, { backgroundColor: c.accent }]}>
            <Feather name="check" size={12} color={c.onAccent} />
          </View>
        ) : null}
      </View>
      <Text style={[type.meta, { color: c.soft }]} numberOfLines={2}>
        {about}
      </Text>
    </Pressable>
  );
}

/**
 * Settings' theme choice: "Follow phone", then a card for every theme in THEMES,
 * each drawn in its own colours with the chosen accent. Adding a theme there adds it here.
 */
export function ThemePicker() {
  const { c, appearance, setAppearance, accent, night, setNight } = useTheme();
  const light = THEMES.find((t) => t.id === 'light') as ThemeDef;
  const nightTheme = THEMES.find((t) => t.id === night) as ThemeDef;
  return (
    <View style={{ gap: 14 }}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Theme" style={styles.grid}>
        <Card selected={appearance === 'system'} title="Follow phone" about={`Light by day, ${nightTheme.label} at night.`} onPress={() => setAppearance('system')}>
          <View style={styles.split}>
            <View style={{ flex: 1 }}>
              <Swatch p={paletteFor(light, accent)} />
            </View>
            <View style={{ flex: 1 }}>
              <Swatch p={paletteFor(nightTheme, accent)} />
            </View>
          </View>
        </Card>
        {THEMES.map((t) => (
          <Card key={t.id} selected={appearance === t.id} title={t.label} about={t.about} onPress={() => setAppearance(t.id)}>
            <Swatch p={paletteFor(t, accent)} />
          </Card>
        ))}
      </View>
      {appearance === 'system' ? (
        <View style={{ gap: 8 }}>
          <Text style={[type.smallStrong, { color: c.ink }]}>At night, use</Text>
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Theme at night">
            {DARK_THEMES.map((t) => {
              const on = t.id === night;
              return (
                <Pressable
                  key={t.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => setNight(t.id)}
                  style={[styles.chip, { borderColor: on ? c.ink : c.line, backgroundColor: on ? c.ink : 'transparent' }]}>
                  <View style={[styles.chipDot, { backgroundColor: t.palette.bg, borderColor: t.palette.line }]} />
                  <Text style={[type.smallStrong, { color: on ? c.onInk : c.ink }]}>{t.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** The accent colours as round swatches, with the chosen one's name below. */
export function AccentPicker() {
  const { c, accent, setAccent, dark } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 2 }} accessibilityRole="radiogroup">
        {ACCENT_NAMES.map((a: AccentName) => {
          const on = a === accent;
          const [main] = ACCENTS[a][dark ? 'dark' : 'light'];
          return (
            <Pressable
              key={a}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={ACCENTS[a].label}
              onPress={() => setAccent(a)}
              style={[styles.accentRing, { borderColor: on ? c.ink : 'transparent' }]}>
              <View style={[styles.accentDot, { backgroundColor: main }]}>{on ? <Feather name="check" size={18} color={c.onAccent} /> : null}</View>
            </Pressable>
          );
        })}
      </ScrollView>
      <Text style={[type.meta, { color: c.soft }]}>{ACCENTS[accent].label}. The colour of buttons and links. Widgets and the app icon stay cobalt.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { width: '48%', flexGrow: 1, borderWidth: 2, borderRadius: 20, padding: 8, gap: 4, minHeight: 48 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, paddingTop: 4 },
  check: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  split: { flexDirection: 'row', gap: 4 },
  swatch: { height: 92, borderRadius: 14, borderWidth: 1, padding: 8, gap: 6, overflow: 'hidden' },
  bar: { height: 7, borderRadius: 4 },
  note: { borderRadius: 8, borderWidth: 1, padding: 6, gap: 4 },
  line: { height: 5, borderRadius: 3 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1 },
  button: { width: 26, height: 12, borderRadius: 6 },
  tag: { fontSize: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, borderRadius: 24, borderWidth: 1 },
  chipDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 1 },
  accentRing: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  accentDot: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
