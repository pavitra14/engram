import { Feather } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useDb } from '@/db/provider';
import { useSelectableList } from '@/lib/selection';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, SectionList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CAPTURE_BAR_SPACE, CaptureBar } from '@/components/CaptureBar';
import { Entry } from '@/components/Entry';
import { GroupMap } from '@/components/GroupMap';
import { TodoRow } from '@/components/TodoRow';
import { Button, Header, Pill, RoundButton } from '@/components/ui';
import * as repo from '@/db/repo';
import type { Thought } from '@/db/types';
import { useFlag } from '@/cloud/flags';
import { barsFor, dot } from '@/lib/meaning.logic';
import { olderForRecent } from '@/lib/resurface.logic';
import { vectors } from '@/lib/vectors';
import { placement, useBrain } from '@/lib/brain';
import { answerSuggestion, removeThought, type Suggestion, suggestLinks } from '@/lib/capture';
import { askLater, keepRemembering, stopRemembering } from '@/lib/actions';
import { type DayEvent, eventsToday, noteForEvent } from '@/lib/calendar';
import { DECISION_STEP, dueRecalls, milestone, onThisDay, surprise } from '@/lib/recall';
import { showToast } from '@/lib/toast';
import { loadSamples } from '@/lib/samples';
import { questionFor, streak, weekOf } from '@/lib/habits';
import { useContentWidth } from '@/lib/layout';
import { inFilter, type NotebookFilter, setCaptureNotebook, useNotebooks } from '@/lib/notebooks';
import { afterLatest, daySections, inTodayOrder, latestNote, parseTodayOrder, type TodayOrder } from '@/lib/today.logic';
import { daysAgo, longDate, timeOfDay, titleOf, when } from '@/lib/text';
import { font, type, useTheme } from '@/theme';
import { BackupNotice } from '@/components/BackupNotice';
import { UpdateNotice } from '@/components/UpdateNotice';
import { UpdateQuestion } from '@/components/UpdateQuestion';
import { UsageQuestion } from '@/components/UsageQuestion';
import { useExitPrompt } from '@/lib/exitPrompt';
import { DAILY_ON_KEY } from '@/lib/daily.logic';

type HomeView = 'list' | 'split' | 'map';

/** Link suggestions answered since the app opened. A few at a sitting is enough. */
let suggestionsAnswered = 0;
const SUGGESTIONS_PER_SITTING = 3;

/**
 * Home. Three layouts, chosen in Settings: the list of thoughts (the default),
 * the map above the list, or the map on its own.
 */
export default function HomeScreen() {
  const db = useDb();
  const { c, note } = useTheme();
  const insets = useSafeAreaInsets();
  const brain = useBrain(db);
  const [now] = useState(() => Date.now());
  const madeAt = useMemo(() => brain?.thoughts.map((t) => t.created_at) ?? [], [brain]);
  useExitPrompt(db, madeAt);
  const [todos, setTodos] = useState<Thought[]>([]);
  const [events, setEvents] = useState<DayEvent[]>([]);
  const [view, setView] = useState<HomeView>('list');
  const [order, setOrder] = useState<TodayOrder>('newest');
  const [toured, setToured] = useState(false);
  const [question, setQuestion] = useState<'show' | 'hide'>('hide');
  const [dailyOn, setDailyOn] = useState(false);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [agendaOpen, setAgendaOpen] = useState(false);

  // One pair that nearly linked, worked out a moment after the list has settled.
  useEffect(() => {
    if (!brain || brain.thoughts.length < 4 || suggestionsAnswered >= SUGGESTIONS_PER_SITTING) return;
    let live = true;
    const timer = setTimeout(() => {
      void suggestLinks(db, 1)
        .then((rows) => {
          if (live) setSuggestion(rows[0] ?? null);
        })
        .catch(() => {});
    }, 900);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [db, brain]);

  // A milestone is mentioned once, quietly. Loading many thoughts at once (samples, a backup) passes them without comment.
  useEffect(() => {
    if (!brain) return;
    void (async () => {
      const n = brain.thoughts.length;
      const before = Number(await repo.getMeta(db, 'count_seen')) || 0;
      if (n === before) return;
      await repo.setMeta(db, 'count_seen', String(n));
      let seen: string[] = [];
      try {
        seen = JSON.parse((await repo.getMeta(db, 'milestones')) ?? '[]');
      } catch {
        seen = [];
      }
      const all: string[] = [];
      for (let m = milestone(n, streak(brain.thoughts), [...seen, ...all]); m; m = milestone(n, streak(brain.thoughts), [...seen, ...all])) all.push(m.key);
      if (all.length === 0) return;
      const newest = milestone(n, streak(brain.thoughts), seen);
      await repo.setMeta(db, 'milestones', JSON.stringify([...seen, ...all]));
      if (newest && n - before === 1) showToast(newest.text);
    })();
  }, [db, brain]);

  // A new install starts with the tour. A phone that already holds thoughts has no need of it.
  useEffect(() => {
    let live = true;
    (async () => {
      if ((await repo.getMeta(db, 'tour_done')) === '1' || (await repo.countThoughts(db)) > 0) {
        await repo.setMeta(db, 'tour_done', '1');
        if (live) setToured(true);
        return;
      }
      if (live) router.replace('/tour');
    })();
    return () => {
      live = false;
    };
  }, [db]);
  const { height } = useWindowDimensions();
  const width = useContentWidth();

  // `brain` changes whenever the data does, which is the reload signal here.
  useEffect(() => {
    let live = true;
    repo.listOpenTodos(db).then((rows) => {
      if (live) setTodos(rows);
    });
    return () => {
      live = false;
    };
  }, [db, brain]);

  // Today's calendar, if the person switched it on in Settings.
  useFocusEffect(
    useCallback(() => {
      let live = true;
      (async () => {
        // Today's question shows until it is answered or hidden for the day, unless switched off in Settings.
        const off = (await repo.getMeta(db, 'daily_question')) === 'off';
        const hidden = (await repo.getMeta(db, 'question_hidden')) === questionFor();
        if (live) setQuestion(off || hidden ? 'hide' : 'show');
        const daily = (await repo.getMeta(db, DAILY_ON_KEY)) === 'on';
        if (live) setDailyOn(daily);
        const v = await repo.getMeta(db, 'home_view');
        if (live) setView(v === 'split' || v === 'map' ? v : 'list');
        const o = parseTodayOrder(await repo.getMeta(db, 'today_order'));
        if (live) setOrder(o);
        const on = (await repo.getMeta(db, 'calendar')) === 'on';
        const rows = on ? await eventsToday().catch(() => []) : [];
        if (live) setEvents(rows);
      })();
      return () => {
        live = false;
      };
    }, [db]),
  );

  // Notebooks (#15): a row of chips to filter Today, shown only once a notebook exists.
  const notebooks = useNotebooks(db);
  const [picked, setPicked] = useState<NotebookFilter>('all');
  const known = useMemo(() => new Set((notebooks ?? []).map((b) => b.id)), [notebooks]);
  const filter: NotebookFilter = picked === 'all' || picked === 'inbox' || known.has(picked) ? picked : 'all';
  // What is written on Today while filtered to a notebook goes into it.
  useEffect(() => {
    setCaptureNotebook(filter === 'all' || filter === 'inbox' ? null : filter);
  }, [filter]);
  const shown = useMemo(() => (brain?.thoughts ?? []).filter((t) => inFilter(t, filter, known)), [brain, filter, known]);
  const latest = useMemo(() => latestNote(view === 'map' ? brain?.thoughts ?? [] : shown, order), [brain, view, shown, order]);
  const sections = useMemo(() => daySections(afterLatest(shown, latest), order), [shown, order, latest]);

  // When a new note becomes the latest (just written, or just edited with "Last edited first"),
  // go back to the top so it is on the first screen.
  const list = useRef<SectionList<Thought>>(null);
  const lastLatest = useRef<string | null>(null);
  useEffect(() => {
    if (!latest) return;
    if (lastLatest.current && lastLatest.current !== latest.id) list.current?.getScrollResponder()?.scrollTo({ y: 0, animated: true });
    lastLatest.current = latest.id;
  }, [latest]);

  useSelectableList(useMemo(() => (brain?.thoughts ?? []).map((t) => t.id), [brain]));

  // One older thought a day, so things written weeks ago get a second look.
  const meaningOn = useFlag('meaning_search');
  const [close, setClose] = useState<Thought | null>(null);
  // With meaning on, prefer an older note close to what was written in the last two days.
  useEffect(() => {
    if (!meaningOn || !brain || brain.thoughts.length === 0) return;
    let live = true;
    void vectors(db).then((v) => {
      if (live) setClose(olderForRecent(brain.thoughts.filter((t) => !t.todo), v, now, barsFor().RELATED_BAR, dot));
    });
    return () => {
      live = false;
    };
  }, [db, brain, now, meaningOn]);
  const again = useMemo(() => {
    if (meaningOn && close) return close;
    const old = (brain?.thoughts ?? []).filter((t) => daysAgo(t.created_at) >= 7 && !t.todo);
    return old.length ? old[Math.floor(now / 86_400_000) % old.length] : null;
  }, [brain, now, meaningOn, close]);

  const pinned = useMemo(() => (brain?.thoughts ?? []).filter((t) => t.pinned).sort((a, b) => (b.pinned ?? 0) - (a.pinned ?? 0)), [brain]);
  // Something that asked to come back today takes the place of "Worth another look".
  const due = useMemo(() => dueRecalls(brain?.thoughts ?? [], now)[0] ?? null, [brain, now]);
  const thisDay = useMemo(() => onThisDay(brain?.thoughts ?? [], now), [brain, now]);
  const openThought = (id: string) => router.push({ pathname: '/thought/[id]', params: { id } });

  const today = brain?.thoughts.filter((t) => daysAgo(t.created_at) <= 0).length ?? 0;
  const empty = brain !== null && brain.thoughts.length === 0;

  const header = (
    <Header title="Today" sub={`${longDate(now)}, ${today} ${today === 1 ? 'thought' : 'thoughts'}`}>
      <RoundButton icon="search" label="Search your thoughts" onPress={() => router.push('/search')} />
      <RoundButton icon="map" caption="Map" label="Open the map of your groups" onPress={() => router.push('/map')} />
      <RoundButton icon="check-square" label="To-do list" onPress={() => router.push('/todo')} />
      <RoundButton icon="sliders" label="Settings" onPress={() => router.push('/settings')} />
    </Header>
  );

  const groupPills =
    brain && brain.groups.length > 0 ? (
      <View style={styles.chipSection}>
        <Text accessibilityRole="header" style={[type.meta, styles.chipLabel, { color: c.soft }]}>Groups</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.groups} accessibilityLabel="Open a group of linked thoughts">
          {brain.groups.map((g) => (
            <Pill key={g.id} tone={g.tone} label={`${g.name}, ${g.members.length}`} onPress={() => router.push({ pathname: '/group/[id]', params: { id: g.id } })} />
          ))}
        </ScrollView>
      </View>
    ) : null;

  const notebookChips =
    notebooks && notebooks.length > 0 ? (
      <View style={styles.chipSection}>
        <Text accessibilityRole="header" style={[type.meta, styles.chipLabel, { color: c.soft }]}>Show notes from</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.groups} accessibilityLabel="Show notes from">
          <Pill label="All" selected={filter === 'all'} onPress={() => setPicked('all')} />
          <Pill label="Inbox" icon="inbox" selected={filter === 'inbox'} onPress={() => setPicked('inbox')} />
          {notebooks.map((b) => (
            <Pill
              key={b.id}
              tone={b.color}
              filter
              icon={filter === b.id ? 'check' : 'book'}
              label={`${b.name}, ${b.count}`}
              selected={filter === b.id}
              onPress={() => setPicked(filter === b.id ? 'all' : b.id)}
            />
          ))}
          <Pill label="Notebooks" icon="book-open" onPress={() => router.push('/notebooks')} />
        </ScrollView>
      </View>
    ) : null;

  const ask = questionFor(now);
  const answered = (brain?.thoughts ?? []).some((t) => t.title === ask && daysAgo(t.created_at) === 0);
  const week = useMemo(() => weekOf(brain?.thoughts ?? [], now), [brain, now]);

  const agenda = (
    <>
      {dailyOn ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/daily')}
          style={({ pressed }) => [styles.daily, { backgroundColor: c.surface, borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}>
          <Feather name="sun" size={18} color={c.accent} />
          <View style={{ flex: 1 }}>
            <Text style={[type.label, { color: c.ink }]}>Daily note</Text>
            <Text style={[type.meta, { color: c.soft }]}>{longDate(now)}</Text>
          </View>
          <Feather name="chevron-right" size={18} color={c.soft} />
        </Pressable>
      ) : null}
      {question === 'show' && !answered && !empty ? (
        <View style={[styles.ask, { backgroundColor: c.surface, borderColor: c.line }]}>
          <Text style={[type.meta, { color: c.soft }]}>Today&rsquo;s question</Text>
          <Text style={{ fontFamily: font.serifMedium, fontSize: 21, lineHeight: 27, color: c.ink }}>{ask}</Text>
          <View style={styles.askRow}>
            <Button title="Answer" onPress={() => router.push({ pathname: '/compose', params: { title: ask } })} />
            <Button
              title="Not today"
              onPress={() => {
                setQuestion('hide');
                void repo.setMeta(db, 'question_hidden', ask);
              }}
            />
          </View>
        </View>
      ) : null}

      {pinned.length > 0 ? (
        <View>
          <Text style={[type.labelStrong, styles.heading, { color: c.ink }]}>Pinned</Text>
          {pinned.map((t, i) => (
            <Entry key={t.id} thought={t} size="small" divider={i < pinned.length - 1} onPress={() => openThought(t.id)} />
          ))}
        </View>
      ) : null}

      {brain && brain.thoughts.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Opens your weekly review"
          onPress={() => router.push('/review')}
          style={({ pressed }) => [styles.week, { opacity: pressed ? 0.6 : 1 }]}>
          <Feather name="bar-chart-2" size={16} color={c.accent} />
          <Text style={[type.small, { color: c.ink, flex: 1 }]}>
            This week: {week.captured} {week.captured === 1 ? 'note' : 'notes'}, {week.done} done
            {week.streak > 1 ? `, ${week.streak} days in a row` : ''}
          </Text>
          <Text style={[type.smallStrong, { color: c.accent }]}>Review</Text>
        </Pressable>
      ) : null}

      {events.length > 0 ? (
        <View>
          <Text style={[type.labelStrong, styles.heading, { color: c.ink }]}>On your calendar today</Text>
          {events.slice(0, 4).map((e) => (
            <Pressable
              key={e.id + e.start}
              accessibilityRole="button"
              accessibilityHint="Starts a note about this event"
              onPress={() => router.push(noteForEvent(e))}
              style={({ pressed }) => [styles.event, { opacity: pressed ? 0.6 : 1 }]}>
              <Text style={[type.small, { color: c.soft, width: 76 }]}>{e.allDay ? 'All day' : timeOfDay(e.start)}</Text>
              <Text style={[type.label, { color: c.ink, flex: 1 }]} numberOfLines={1}>
                {e.title}
              </Text>
              <Feather name="edit-3" size={16} color={c.accent} />
            </Pressable>
          ))}
        </View>
      ) : null}

      {todos.length > 0 ? (
        <View>
          <View style={styles.todoHead}>
            <Text style={[type.labelStrong, { color: c.ink }]}>To do, {todos.length}</Text>
            {todos.length > 3 ? (
              <Pressable accessibilityRole="button" onPress={() => router.push('/todo')} hitSlop={8} style={styles.seeAll}>
                <Text style={[type.smallStrong, { color: c.accent }]}>See all</Text>
              </Pressable>
            ) : null}
          </View>
          {todos.slice(0, 3).map((t, i) => (
            <TodoRow key={t.id} thought={t} divider={i < Math.min(todos.length, 3) - 1} />
          ))}
        </View>
      ) : null}

      {due ? (
        <View style={[styles.ask, { backgroundColor: c.surface, borderColor: c.line }]}>
          <Text style={[type.meta, { color: c.soft }]}>
            {due.recall_step === DECISION_STEP ? `You decided this ${when(due.created_at)}. How did it turn out?` : `You asked to remember this. Still useful?`}
          </Text>
          <Pressable accessibilityRole="button" accessibilityHint="Opens this note" onPress={() => openThought(due.id)}>
            <Text style={{ fontFamily: font.serifMedium, fontSize: 21, lineHeight: 27, color: c.ink }} numberOfLines={3}>
              {titleOf(due)}
            </Text>
          </Pressable>
          {due.recall_step === DECISION_STEP ? (
            <View style={styles.askRow}>
              <Button
                title="Write what happened"
                onPress={() => {
                  void stopRemembering(db, due);
                  openThought(due.id);
                }}
              />
              <Button title="Ask in a month" onPress={() => void askLater(db, due)} />
            </View>
          ) : (
            <View style={styles.askRow}>
              <Button
                title="Keep"
                onPress={() => void keepRemembering(db, due).then((more) => showToast(more ? 'It will come back again later.' : 'That was the last time. It stays in your notes.'))}
              />
              <Button title="Done with it" onPress={() => void stopRemembering(db, due)} />
              <Button title="Delete" tone="danger" onPress={() => void removeThought(db, due)} />
            </View>
          )}
        </View>
      ) : null}

      {!due && (thisDay || again) ? (
        <View>
          <View style={styles.todoHead}>
            <Text style={[type.labelStrong, { color: c.ink }]}>{thisDay ? thisDay.ago : 'Worth another look'}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityHint="Opens an older note chosen at random"
              onPress={() => {
                const pick = surprise(brain?.thoughts ?? [], Math.random());
                if (pick) openThought(pick.id);
              }}
              hitSlop={8}
              style={styles.seeAll}>
              <Text style={[type.smallStrong, { color: c.accent }]}>Surprise me</Text>
            </Pressable>
          </View>
          {thisDay ? (
            <Entry thought={thisDay.thought} size="small" sub="You wrote this on this day." divider={false} onPress={() => openThought(thisDay.thought.id)} />
          ) : again ? (
            <Entry thought={again} size="small" sub={`You saved this ${when(again.created_at)}. Still true? Still to do?`} divider={false} onPress={() => openThought(again.id)} />
          ) : null}
        </View>
      ) : null}

      {suggestion ? (
        <View style={[styles.ask, { backgroundColor: c.surface, borderColor: c.line }]}>
          <Text style={[type.meta, { color: c.soft }]}>These two seem related</Text>
          {[suggestion.a, suggestion.b].map((t) => (
            <Pressable key={t.id} accessibilityRole="button" accessibilityHint="Opens this note" onPress={() => openThought(t.id)} style={styles.pair}>
              <Text style={[note.thoughtSmall, { color: c.ink }]} numberOfLines={2}>
                {titleOf(t)}
              </Text>
            </Pressable>
          ))}
          <View style={styles.askRow}>
            <Button
              title="Link them"
              onPress={() => {
                suggestionsAnswered += 1;
                setSuggestion(null);
                void answerSuggestion(db, suggestion, true);
              }}
            />
            <Button
              title="Not related"
              onPress={() => {
                suggestionsAnswered += 1;
                setSuggestion(null);
                void answerSuggestion(db, suggestion, false);
              }}
            />
          </View>
        </View>
      ) : null}
    </>
  );

  // Keep the words first. Optional prompts and review are one disclosure; backup
  // and update warnings remain visible without having to open it.
  const hasAgenda = dailyOn || (question === 'show' && !answered && !empty) || pinned.length > 0 || events.length > 0 || todos.length > 0 || !!due || !!thisDay || !!again || !!suggestion || !!brain?.thoughts.length;
  const agendaSummary = [
    todos.length ? `${todos.length} ${todos.length === 1 ? 'to-do' : 'to-dos'}` : '',
    events.length ? `${events.length} ${events.length === 1 ? 'event' : 'events'}` : '',
    due ? 'Reminder to revisit' : '',
  ].filter(Boolean).join(' · ');
  const todayExtras = hasAgenda ? (
    <View style={{ gap: 16 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: agendaOpen }}
        onPress={() => setAgendaOpen((open) => !open)}
        style={({ pressed }) => [styles.agendaToggle, { backgroundColor: c.surface, borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[type.labelStrong, { color: c.ink }]}>More for today</Text>
          <Text style={[type.meta, { color: c.soft }]}>{agendaSummary || 'Questions, review and earlier thoughts'}</Text>
        </View>
        <Feather name={agendaOpen ? 'chevron-up' : 'chevron-down'} size={20} color={c.soft} />
      </Pressable>
      {agendaOpen ? agenda : null}
    </View>
  ) : null;
  const latestRow =
    latest ? (
      <Animated.View key={latest.id} entering={FadeIn.duration(240)}>
        <Text style={[type.labelStrong, styles.heading, { color: c.ink }]}>{order === 'edited' ? 'Last edited' : 'Latest'}</Text>
        <Entry
          thought={latest}
          size="small"
          sub={brain ? placement(brain, latest) : undefined}
          divider={false}
          onPress={() => openThought(latest.id)}
        />
      </Animated.View>
    ) : null;

  const emptyState = empty ? (
    <View style={styles.empty}>
      <Text style={[type.title, { color: c.ink }]}>Nothing here yet</Text>
      <Text style={[type.body, { color: c.soft }]}>
        Write or speak a thought below, or share something to Engram from any app. Related thoughts link themselves and
        gather into groups.
      </Text>
      <Button title="Load sample thoughts" onPress={() => void loadSamples(db)} style={{ alignSelf: 'flex-start' }} />
    </View>
  ) : undefined;

  const map = brain && brain.thoughts.length > 0 ? <GroupMap brain={brain} width={width} /> : null;
  const bottom = insets.bottom + CAPTURE_BAR_SPACE + 40;

  if (!toured) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  if (view === 'map') {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 20, paddingBottom: bottom, gap: 24 }}>
          {header}
          {latestRow}
          <BackupNotice />
          <UpdateNotice />
          {map}
          {emptyState}
          {todayExtras}
          {brain && brain.thoughts.length > 1 ? (
            <View>
              <Text style={[type.labelStrong, styles.heading, { color: c.ink }]}>More thoughts</Text>
              {afterLatest(inTodayOrder(brain.thoughts, order), latest).slice(0, 4).map((t, i) => (
                <Entry
                  key={t.id}
                  thought={t}
                  size="small"
                  sub={placement(brain, t)}
                  divider={i < Math.min(brain.thoughts.length - 1, 4) - 1}
                  onPress={() => router.push({ pathname: '/thought/[id]', params: { id: t.id } })}
                />
              ))}
            </View>
          ) : null}
        </ScrollView>
        <CaptureBar clipboard />
        <UsageQuestion />
        <UpdateQuestion />
      </View>
    );
  }

  const split = view === 'split';
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {split ? (
        <View style={{ paddingTop: insets.top + 20 }}>
          {header}
          {map ? (
            <ScrollView
              nestedScrollEnabled
              style={{ height: Math.round(height * 0.36), marginTop: 12, borderBottomWidth: 1, borderBottomColor: c.rule }}
              contentContainerStyle={{ paddingVertical: 16 }}>
              {map}
            </ScrollView>
          ) : null}
        </View>
      ) : null}
      <SectionList
        ref={list}
        sections={sections}
        keyExtractor={(t) => t.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: split ? 16 : insets.top + 20, paddingBottom: bottom }}
        ListHeaderComponent={
          <View style={{ gap: 20, paddingBottom: 8 }}>
            {split ? null : header}
            {split ? null : groupPills}
            {notebookChips}
            {latestRow}
            <BackupNotice />
            <UpdateNotice />
            {todayExtras}
          </View>
        }
        renderSectionHeader={({ section }) =>
          section.title === 'Today' ? null : <Text style={[type.labelStrong, styles.day, { color: c.ink }]}>{section.title}</Text>
        }
        renderItem={({ item, index, section }) => (
          <Entry
            thought={item}
            sub={brain ? placement(brain, item) : undefined}
            divider={index < section.data.length - 1}
            onPress={() => router.push({ pathname: '/thought/[id]', params: { id: item.id } })}
          />
        )}
        ListEmptyComponent={
          latest ? undefined : emptyState ??
          (filter !== 'all' ? (
            <Text style={[type.body, styles.empty, { color: c.soft }]}>
              {filter === 'inbox'
                ? 'Inbox is empty: every note is in a notebook.'
                : `Nothing in ${notebooks?.find((b) => b.id === filter)?.name ?? 'this notebook'} yet. What you write here goes into it.`}
            </Text>
          ) : undefined)
        }
      />
      <CaptureBar clipboard />
      <UsageQuestion />
      <UpdateQuestion />
    </View>
  );
}

const styles = StyleSheet.create({
  daily: { minHeight: 56, marginHorizontal: 16, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 16, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  ask: { marginHorizontal: 16, padding: 18, borderRadius: 20, borderWidth: 1, gap: 10 },
  askRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  pair: { minHeight: 48, justifyContent: 'center' },
  week: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 24 },
  groups: { gap: 8, paddingHorizontal: 24 },
  chipSection: { gap: 4 },
  chipLabel: { paddingHorizontal: 24 },
  agendaToggle: { minHeight: 56, marginHorizontal: 16, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 16, borderWidth: 1, flexDirection: 'row', gap: 12, alignItems: 'center' },
  heading: { paddingHorizontal: 24, paddingBottom: 4 },
  event: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 24 },
  todoHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, minHeight: 32 },
  seeAll: { minHeight: 32, justifyContent: 'center' },
  day: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 2 },
  empty: { gap: 16, paddingHorizontal: 24, paddingTop: 24 },
});
