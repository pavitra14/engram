import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Entry } from '@/components/Entry';
import { Button, Header, RoundButton } from '@/components/ui';
import { useDb } from '@/db/provider';
import * as repo from '@/db/repo';
import type { Thought } from '@/db/types';
import { useDataVersion } from '@/lib/bus';
import { checkItems } from '@/lib/checks';
import { linkSavedThatDay, makeDaily, dailyTemplate } from '@/lib/daily';
import { addDays, CARRIED_HEADING, dailyHeading, dailyKey, dayOf, dayStart, isDay } from '@/lib/daily.logic';
import { timeOfDay } from '@/lib/text';
import { font, type, useTheme } from '@/theme';

type Day = { note: Thought | null; saved: Thought[]; template: string };

/**
 * The daily note (#58). Today's is made on first open, from the template
 * chosen in Settings; other days show what was saved and offer to make one.
 */
export default function DailyScreen() {
  const db = useDb();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const version = useDataVersion();
  const params = useLocalSearchParams<{ d?: string }>();
  const [today] = useState(() => dayOf(Date.now()));
  const day = isDay(params.d) ? params.d : today;
  const isToday = day === today;
  const [data, setData] = useState<Day | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      let note = await repo.dailyNote(db, dailyKey(day));
      if (!note && isToday) note = await makeDaily(db, day);
      const saved = note
        ? await linkSavedThatDay(db, day, note.id)
        : await repo.madeBetween(db, dayStart(day), dayStart(addDays(day, 1)));
      const template = (await dailyTemplate(db)).name;
      if (live) setData({ note, saved, template });
    })();
    return () => {
      live = false;
    };
  }, [db, day, isToday, version]);

  const go = (n: number) => {
    const next = addDays(day, n);
    if (next > today) return;
    router.setParams({ d: next });
  };
  const swipe = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-40, 40])
    .failOffsetY([-20, 20])
    .onEnd((e) => {
      if (e.translationX < -80) go(1);
      else if (e.translationX > 80) go(-1);
    });

  const carried = useMemo(() => {
    const html = data?.note?.body_html ?? '';
    const at = html.indexOf(`<h2>${CARRIED_HEADING}</h2>`);
    if (at < 0) return [];
    const end = html.indexOf('</ul>', at);
    return checkItems(html.slice(at, end < 0 ? undefined : end + 5));
  }, [data]);

  const open = (id: string) => router.push({ pathname: '/thought/[id]', params: { id } });
  const make = async () => {
    const note = await makeDaily(db, day);
    open(note.id);
  };

  return (
    <GestureDetector gesture={swipe}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40, gap: 16 }}>
          <Header title="Daily note" back="Today" sub={data?.note ? `Daily note, from your ${data.template} template` : undefined}>
            <RoundButton icon="chevron-left" label="The day before" onPress={() => go(-1)} />
            <RoundButton icon="chevron-right" label="The day after" onPress={() => go(1)} disabled={isToday} />
          </Header>
          <Text style={[styles.date, { color: c.ink }]}>{dailyHeading(day)}</Text>

          {data && !data.note ? (
            <View style={styles.pad}>
              <Text style={[type.body, { color: c.soft }]}>There is no daily note for this day.</Text>
              <Button title="Make one for this day" icon="plus" onPress={() => void make()} />
            </View>
          ) : null}

          {carried.length ? (
            <View>
              <Text style={[type.smallStrong, styles.heading, { color: c.soft }]}>Carried from yesterday, {carried.length}</Text>
              {carried.map((x) => (
                <Text key={x.index} style={[type.body, styles.pad, { color: x.done ? c.soft : c.ink, textDecorationLine: x.done ? 'line-through' : 'none' }]}>
                  {x.done ? '☑' : '☐'} {x.text}
                </Text>
              ))}
            </View>
          ) : null}

          <View>
            <Text style={[type.smallStrong, styles.heading, { color: c.soft }]}>Saved {isToday ? 'today' : 'that day'}, {data?.saved.length ?? 0}</Text>
            {data && data.saved.length === 0 ? <Text style={[type.small, styles.pad, { color: c.soft }]}>Nothing yet.</Text> : null}
            {data?.saved.map((t, i) => (
              <Entry key={t.id} thought={t} size="small" trailing={timeOfDay(t.created_at)} divider={i < data.saved.length - 1} onPress={() => open(t.id)} />
            ))}
          </View>

          {data?.note ? (
            <View style={styles.pad}>
              <Text style={[type.smallStrong, { color: c.soft }]}>Notes</Text>
              <Text style={[type.body, { color: c.ink }]} numberOfLines={8}>
                {data.note.body || 'Empty so far.'}
              </Text>
              <Button title="Write in the daily note" icon="edit-3" onPress={() => open(data.note!.id)} />
            </View>
          ) : null}
        </ScrollView>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  date: { fontFamily: font.serifMedium, fontSize: 26, lineHeight: 32, paddingHorizontal: 20 },
  heading: { paddingHorizontal: 20, paddingBottom: 4 },
  pad: { paddingHorizontal: 20, gap: 10 },
});
