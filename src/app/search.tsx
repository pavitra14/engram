import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useDb } from '@/db/provider';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { Entry } from '@/components/Entry';
import { useFlag } from '@/cloud/flags';
import { barsFor, nearest } from '@/lib/meaning.logic';
import { mergeResults, type Merged } from '@/lib/search.logic';
import { embedText, loadModel, modelReady, useSemanticState } from '@/lib/semantic';
import { vectors } from '@/lib/vectors';
import { Pill, RoundButton } from '@/components/ui';
import * as repo from '@/db/repo';
import type { Thought, ThoughtKind } from '@/db/types';
import type { Db } from '@/db/db';
import { placement, useBrain } from '@/lib/brain';
import { useSelectableList } from '@/lib/selection';
import { pickDay } from '@/lib/reminders';
import {
  dateLabel,
  dateRange,
  effectiveSort,
  hasAnyFilter,
  isSavedSearch,
  NO_FILTERS,
  parseRecent,
  parseSaved,
  pushRecent,
  type SavedSearch,
  savedLabel,
  type SearchFilters,
  SORT_LABEL,
  type SortChoice,
  TODO_LABEL,
  type TodoFilter,
  toOptions,
  toggleSaved,
} from '@/lib/searchfilters.logic';
import { font, KINDS, type, useTheme } from '@/theme';
import { count, M } from '@/lib/usage';
import { type Found, whereFound } from '@/lib/searchwhere.logic';
import { tableWords } from '@/lib/tables.logic';

const PLURAL: Record<ThoughtKind, string> = {
  text: 'Notes',
  voice: 'Voice',
  link: 'Links',
  image: 'Images',
  video: 'Videos',
  file: 'Files',
};

type Menu = 'tag' | 'date' | 'todo' | 'sort' | null;

export default function SearchScreen() {
  const db = useDb();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const brain = useBrain(db);
  const params = useLocalSearchParams<{ q?: string; tag?: string }>();
  const [query, setQuery] = useState(() => (typeof params.q === 'string' ? params.q : ''));
  const [filters, setFilters] = useState<SearchFilters>(() => ({ ...NO_FILTERS, tag: typeof params.tag === 'string' && params.tag ? params.tag : null }));
  const [menu, setMenu] = useState<Menu>(null);
  const set = (patch: Partial<SearchFilters>) => setFilters((f) => ({ ...f, ...patch }));
  // One search per visit, however many letters are typed.
  const searched = useRef(false);
  useEffect(() => {
    if (searched.current || !query.trim()) return;
    searched.current = true;
    count(M.searched);
  }, [query]);
  const { kind } = filters;
  const [hits, setHits] = useState<Thought[] | null>(null);

  const q = query.trim();
  const browsing = !q && hasAnyFilter({ ...filters, kind: null });
  const active = !!q || hasAnyFilter(filters);
  const askOn = useFlag('ask');
  const meaningOn = useFlag('meaning_search');
  const semantic = useSemanticState();
  const [smartOn, setSmartOn] = useState(false);
  const [merged, setMerged] = useState<Merged<Thought> | null>(null);
  const [saved, setSaved] = useState<SavedSearch[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [people, setPeople] = useState<string[]>([]);
  const [tagList, setTagList] = useState<{ name: string; n: number }[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      const list = parseSaved(await repo.getMeta(db, 'saved_searches'));
      const last = parseRecent(await repo.getMeta(db, 'recent_searches'));
      const names = [...new Set((await repo.allTagPairs(db)).map((p) => p.name).filter((n) => n.startsWith('@')))].sort();
      const tags = await repo.tagCounts(db);
      if (!live) return;
      setSaved(list);
      setRecent(last);
      setPeople(names);
      setTagList(tags);
    })();
    return () => {
      live = false;
    };
  }, [db, brain]);

  const current: SavedSearch = { q, ...filters };
  const isSaved = isSavedSearch(saved, current);
  const savedOn = saved.map((x) => isSavedSearch([{ ...x }], current));
  const toggleSave = () => {
    const next = toggleSaved(saved, current);
    setSaved(next);
    void repo.setMeta(db, 'saved_searches', JSON.stringify(next));
  };

  // A search counts as made when it is submitted or a result is opened, not on every letter.
  const remember = () => {
    if (!q) return;
    const next = pushRecent(recent, q);
    setRecent(next);
    void repo.setMeta(db, 'recent_searches', JSON.stringify(next));
  };
  const clearRecent = () => {
    setRecent([]);
    void repo.setMeta(db, 'recent_searches', '[]');
  };

  // With "Understand meaning" on, the model is made ready as soon as search opens; typing never waits for it.
  useEffect(() => {
    let live = true;
    void repo.getMeta(db, 'semantic').then((v) => {
      if (!live) return;
      setSmartOn(v === 'on');
      if (v === 'on' && meaningOn && !modelReady()) void loadModel().catch(() => {});
    });
    return () => {
      live = false;
    };
  }, [db, meaningOn]);

  const opts = useMemo(() => toOptions(filters), [filters]);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      const rows = q || browsing ? await repo.searchThoughts(db, q, opts) : [];
      if (live) setHits(rows);
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [db, q, opts, browsing, brain]);

  // Then, after a pause in typing, notes that mean the same join the list below the word matches.
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      if (!meaningOn || !smartOn || !q || hits === null || !modelReady()) {
        if (live) setMerged(null);
        return;
      }
      try {
        const qv = await embedText(q);
        if (!qv || !live) return;
        const bar = barsFor().SEARCH_BAR;
        const near = nearest(qv, await vectors(db), bar, 30);
        const rows = await repo.thoughtsByIds(db, near.map((n) => n.id), opts);
        const byId = new Map(rows.map((r) => [r.id, r]));
        const meaning = near.filter((n) => byId.has(n.id)).map((n) => ({ item: byId.get(n.id) as Thought, cos: n.cos }));
        if (live) setMerged(mergeResults(hits, meaning, bar));
      } catch {
        if (live) setMerged(null);
      }
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [db, q, hits, opts, meaningOn, smartOn, semantic.status, semantic.loaded]);

  const all = useMemo(() => (q && merged ? merged.rows : hits) ?? [], [q, merged, hits]);
  const counts = useMemo(() => {
    const m = new Map<ThoughtKind, number>();
    for (const h of all) m.set(h.kind, (m.get(h.kind) ?? 0) + 1);
    return m;
  }, [all]);

  const shown = all.filter((h) => !kind || h.kind === kind);
  const foundFor = useFoundIn(db, shown.map((t) => t.id).join(','), q);
  const groups = q && brain ? brain.groups.filter((g) => g.name.toLowerCase().includes(q.toLowerCase())).slice(0, 2) : [];
  useSelectableList(useMemo(() => shown.map((t) => t.id), [shown]));
  const dateName = dateLabel(filters.from, filters.to);
  const sortNow = effectiveSort(filters.sort, !!q);

  const pickRange = async () => {
    const from = await pickDay(filters.from ?? undefined);
    if (from == null) return;
    const last = await pickDay(Math.max(from, filters.to ? filters.to - 1 : from));
    if (last == null) return;
    const [a, b] = last < from ? [last, from] : [from, last];
    set({ from: a, to: b + 86_400_000 });
  };

  const sheet: SheetOption[] =
    menu === 'tag'
      ? [
          ...tagList.map((t) => ({ label: `${t.name}, ${t.n}`, icon: 'hash' as const, onPress: () => set({ tag: t.name }) })),
          ...(tagList.length === 0 ? [{ label: 'No tags yet. Add one on a note.', icon: 'info' as const, onPress: () => {} }] : []),
        ]
      : menu === 'date'
        ? [
            ...(['today', 'week', 'month', 'old'] as const).map((p) => {
              const r = dateRange(p);
              return { label: dateLabel(r.from, r.to) as string, icon: 'calendar' as const, onPress: () => set(r) };
            }),
            { label: 'Pick a range', icon: 'sliders' as const, onPress: () => void pickRange() },
          ]
        : menu === 'todo'
          ? (Object.keys(TODO_LABEL) as TodoFilter[]).map((k) => ({ label: TODO_LABEL[k], icon: 'check-square' as const, onPress: () => set({ todo: k }) }))
          : menu === 'sort'
            ? (Object.keys(SORT_LABEL) as SortChoice[]).map((k) => ({ label: SORT_LABEL[k], icon: 'arrow-down' as const, onPress: () => set({ sort: k }) }))
            : [];
  const sheetTitle = menu === 'tag' ? 'Tag' : menu === 'date' ? 'Written' : menu === 'todo' ? 'To-do' : menu === 'sort' ? 'Sort by' : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 12 }}>
      <View style={styles.top}>
        <View style={[styles.field, { backgroundColor: c.surface, borderColor: c.accent }]}>
          <Feather name="search" size={18} color={c.soft} />
          <TextInput
            autoFocus={!filters.tag}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={remember}
            placeholder="Search your thoughts"
            placeholderTextColor={c.faint}
            accessibilityLabel="Search your thoughts"
            returnKeyType="search"
            style={[styles.input, { color: c.ink }]}
            selectionColor={c.accent}
          />
          {query ? <RoundButton icon="x" label="Clear search" tone="plain" onPress={() => setQuery('')} /> : null}
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={styles.cancel}>
          <Text style={[type.label, { color: c.ink }]}>Cancel</Text>
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.filters} style={styles.filterBar}>
        {filters.tag ? <Pill selected icon="x" label={`#${filters.tag}`} onPress={() => set({ tag: null })} /> : <Pill icon="hash" label="Tag" onPress={() => setMenu('tag')} />}
        {dateName ? <Pill selected icon="x" label={dateName} onPress={() => set({ from: null, to: null })} /> : <Pill icon="calendar" label="Date" onPress={() => setMenu('date')} />}
        {filters.todo ? <Pill selected icon="x" label={TODO_LABEL[filters.todo]} onPress={() => set({ todo: null })} /> : <Pill icon="check-square" label="To-do" onPress={() => setMenu('todo')} />}
        {filters.sort ? <Pill selected icon="x" label={SORT_LABEL[filters.sort]} onPress={() => set({ sort: null })} /> : <Pill icon="arrow-down" label={`Sort: ${SORT_LABEL[sortNow].toLowerCase()}`} onPress={() => setMenu('sort')} />}
        {hasAnyFilter(filters) ? <Pill label="Clear filters" onPress={() => setFilters(NO_FILTERS)} /> : null}
      </ScrollView>

      {active && saved.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
          <Text style={[type.meta, { color: c.soft, alignSelf: 'center' }]}>Saved</Text>
          {saved.map((x, i) => (
            <Pill
              key={`${i}:${savedLabel(x)}`}
              label={savedLabel(x)}
              icon="bookmark"
              selected={savedOn[i]}
              onPress={() => {
                setQuery(x.q);
                setFilters({ ...NO_FILTERS, ...x });
              }}
            />
          ))}
        </ScrollView>
      ) : null}
      {active ? (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.kinds}>
            <Pill label={isSaved ? 'Saved' : 'Save this search'} icon="bookmark" selected={isSaved} onPress={toggleSave} />
            <Pill label={`All, ${all.length}`} selected={kind === null} onPress={() => set({ kind: null })} />
            {KINDS.map((k) => (
              <Pill key={k} label={`${PLURAL[k]}, ${counts.get(k) ?? 0}`} selected={kind === k} onPress={() => set({ kind: kind === k ? null : k })} />
            ))}
          </ScrollView>
        </View>
      ) : null}
      {!active && askOn ? (
        <View style={{ paddingHorizontal: 24, paddingBottom: 4 }}>
          <Pill label="Ask your notes a question" icon="message-circle" onPress={() => router.push('/ask')} />
        </View>
      ) : null}
      {active ? null : (
        <View style={{ gap: 4 }}>
          {saved.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
              <Text style={[type.meta, { color: c.soft, alignSelf: 'center' }]}>Saved</Text>
              {saved.map((x, i) => (
                <Pill
                  key={`${i}:${savedLabel(x)}`}
                  label={savedLabel(x)}
                  icon="bookmark"
                  onPress={() => {
                    setQuery(x.q);
                    setFilters({ ...NO_FILTERS, ...x });
                  }}
                />
              ))}
            </ScrollView>
          ) : null}
          {recent.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
              <Text style={[type.meta, { color: c.soft, alignSelf: 'center' }]}>Recent</Text>
              {recent.map((x) => (
                <Pill key={x} label={x} icon="clock" onPress={() => setQuery(x)} />
              ))}
              <Pill label="Clear" icon="x" onPress={clearRecent} />
            </ScrollView>
          ) : null}
          {tagList.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
              <Text style={[type.meta, { color: c.soft, alignSelf: 'center' }]}>Tags</Text>
              {tagList.map((t) => (
                <Pill key={t.name} label={`${t.name}, ${t.n}`} icon="hash" onPress={() => set({ tag: t.name })} />
              ))}
            </ScrollView>
          ) : null}
          {people.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
              <Text style={[type.meta, { color: c.soft, alignSelf: 'center' }]}>People</Text>
              {people.map((x) => (
                <Pill key={x} label={x} onPress={() => setQuery(x)} />
              ))}
            </ScrollView>
          ) : null}
        </View>
      )}

      <FlatList
        data={shown}
        keyExtractor={(t) => t.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        ListHeaderComponent={
          groups.length > 0 ? (
            <View style={styles.groups}>
              {groups.map((g) => (
                <Pressable
                  key={g.id}
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/group/[id]', params: { id: g.id } })}
                  style={({ pressed }) => [
                    styles.group,
                    { backgroundColor: c.groupFill[g.tone], borderColor: c.groupLine[g.tone], opacity: pressed ? 0.7 : 1 },
                  ]}>
                  <Text style={{ fontFamily: font.serifMedium, fontSize: 20, color: c.ink }}>{g.name}</Text>
                  <Text style={[type.small, { color: c.groupText }]}>Group, {g.members.length} thoughts</Text>
                </Pressable>
              ))}
            </View>
          ) : undefined
        }
        renderItem={({ item, index }) => (
          <Entry
            thought={item}
            size="small"
            query={q}
            found={foundFor(item)}
            sub={merged?.byMeaning.has(item.id) ? `Similar meaning. ${brain ? placement(brain, item) : ''}`.trim() : brain ? placement(brain, item) : undefined}
            divider={index < shown.length - 1}
            onPress={() => {
              remember();
              router.push({ pathname: '/thought/[id]', params: { id: item.id } });
            }}
          />
        )}
        ListEmptyComponent={
          <Text style={[type.body, styles.none, { color: c.soft }]}>
            {!active
              ? 'Search the words in any thought, transcript, link or picture. Write @name in a note and that person appears here.'
              : hits === null
                ? ''
                : 'Nothing matches. Try fewer words or another filter.'}
            {active && hits !== null && hits.length === 0 && meaningOn && !smartOn ? (
              <Text style={{ color: c.accent }} onPress={() => router.push('/settings')}>
                {'\n\nTurn on Understand meaning to also find notes by idea.'}
              </Text>
            ) : null}
          </Text>
        }
      />
      <ActionSheet visible={menu !== null} title={sheetTitle} options={sheet} onClose={() => setMenu(null)} />
    </View>
  );
}

/** Picture words and English versions of the hits, so each row can say where its words were found. */
function useFoundIn(db: Db, shownKey: string, q: string): (t: Thought) => Found | null {
  const [extras, setExtras] = useState<Awaited<ReturnType<typeof repo.imageTextFor>>>(new Map());
  useEffect(() => {
    let live = true;
    const ids = shownKey ? shownKey.split(',') : [];
    void repo.imageTextFor(db, ids.slice(0, 300)).then((m) => {
      if (live) setExtras(m);
    });
    return () => {
      live = false;
    };
  }, [db, shownKey]);
  return (t) => {
    if (!q) return null;
    const x = extras.get(t.id);
    const f = whereFound({ ...t, seen_text: x?.seen ?? null, en_title: x?.en_title ?? null, en_body: x?.en_body ?? null, table_text: tableWords(t.tables) }, q);
    return f && f.where !== 'title' ? f : null;
  };
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  field: { flex: 1, height: 56, borderRadius: 28, borderWidth: 2, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 18, paddingRight: 4 },
  input: { flex: 1, fontFamily: font.regular, fontSize: 16, paddingVertical: 0 },
  cancel: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 6 },
  filterBar: { flexGrow: 0 },
  filters: { gap: 8, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 2 },
  kinds: { gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  row: { gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 2 },
  groups: { gap: 8, paddingHorizontal: 24, paddingTop: 16 },
  group: { minHeight: 56, borderRadius: 20, borderWidth: 1, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  none: { paddingHorizontal: 24, paddingTop: 28 },
});
