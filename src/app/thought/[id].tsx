import * as Clipboard from 'expo-clipboard';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useDb } from '@/db/provider';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Image, KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { GestureDetector, usePanGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Feather } from '@expo/vector-icons';

import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { Entry, entryMeta } from '@/components/Entry';
import { KeyPoints } from '@/components/KeyPoints';
import { Backlinks } from '@/components/Backlinks';
import { linksTo } from '@/lib/backlinks.logic';
import { type EditorTrigger, NoteEditor, type NoteEditorHandle, type NoteValue } from '@/components/NoteEditor';
import { EditorTools } from '@/components/EditorTools';
import { useBodyBlocks } from '@/components/BodyBlocks';
import { TableBlock } from '@/components/TableBlock';
import { newTable, type NoteTable, parseTables, stringifyTables } from '@/lib/tables.logic';
import { Button, KindGlyph, Pill, RoundButton } from '@/components/ui';
import * as repo from '@/db/repo';
import type { Tag, Thought } from '@/db/types';
import { useBrain } from '@/lib/brain';
import { dataChanged } from '@/lib/bus';
import { addToCalendar } from '@/lib/calendar';
import { setPinned, setRemember } from '@/lib/actions';
import { capture, deleteForever, relink, removeThought, restoreThought } from '@/lib/capture';
import { startFocus } from '@/lib/focus';
import { canReadPictures, readPicture, wordsInPicture } from '@/lib/ocr';
import { whyLinked } from '@/lib/linker';
import { openFile } from '@/lib/open';
import { LONGEST_MS } from '@/lib/newnote.logic';
import { OpenNote } from '@/lib/opennote';
import { type Assistant, chatWith, installedAssistants, planPrompt } from '@/lib/assistants';
import { addTodo, pickDateTime, reminderPresets, removeTodo, setDone, setImportant } from '@/lib/reminders';
import { languageName } from '@/lib/translate';
import { useFlag } from '@/cloud/flags';
import { fromEarlier } from '@/lib/resurface';
import { dismissSuggestion, suggestFor } from '@/lib/suggest';
import { duplicateNote, shareMarkdown, shareNote } from '@/lib/share';
import { showToast } from '@/lib/toast';
import { takeRestored } from '@/lib/history';
import { clampSeek, nextSpeed, speedLabel } from '@/lib/voice.logic';
import { clock, dueLabel, endOfDay, fileSize, hostOf, repeatLabel, repeatSummary, when, wikiLinks } from '@/lib/text';
import { font, kindLabel, type, useTheme } from '@/theme';
import { count, M } from '@/lib/usage';
import { NotebookSheet } from '@/components/NotebookSheet';
import { useNotebooks } from '@/lib/notebooks';
import { mediaMissing, mediaUri } from '@/lib/media';
import { MissingMedia } from '@/components/MissingMedia';

/** "Written 4 months earlier. " for a linked note that is much older than this one, so old thinking stands out. */
function earlier(theirs: number, mine: number): string {
  const months = Math.round((mine - theirs) / (30 * 86_400_000));
  return months >= 2 ? `Written ${months} months earlier. ` : '';
}

function AudioPlayer({ uri }: { uri: string }) {
  const { c } = useTheme();
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const duration = status.duration || 0;
  const [rate, setRate] = useState(1);
  const [barWidth, setBarWidth] = useState(0);
  // While a finger is on the bar the position follows it instead of the player.
  const [dragTo, setDragTo] = useState<number | null>(null);
  const shown = dragTo ?? status.currentTime;
  const progress = duration > 0 ? Math.min(1, shown / duration) : 0;

  const toggle = () => {
    if (status.playing) {
      player.pause();
      return;
    }
    if (duration > 0 && status.currentTime >= duration - 0.05) void player.seekTo(0);
    player.play();
  };
  const seek = (s: number) => void player.seekTo(clampSeek(s, duration));
  const skip = (by: number) => seek(status.currentTime + by);
  const faster = () => {
    const next = nextSpeed(rate);
    setRate(next);
    player.setPlaybackRate(next, 'high'); // pitch stays natural
  };
  const at = (x: number) => (barWidth > 0 ? clampSeek((x / barWidth) * duration, duration) : 0);
  // Drag or tap the bar to jump.
  const dragAt = (x: number) => setDragTo(at(x));
  const dropAt = (x: number) => {
    seek(at(x));
    setDragTo(null);
  };
  const letGo = () => setDragTo(null);
  const pan = usePanGesture({
    minDistance: 0,
    onBegin: (e) => {
      'worklet';
      scheduleOnRN(dragAt, e.x);
    },
    onUpdate: (e) => {
      'worklet';
      scheduleOnRN(dragAt, e.x);
    },
    onDeactivate: (e) => {
      'worklet';
      scheduleOnRN(dropAt, e.x);
    },
    onFinalize: () => {
      'worklet';
      scheduleOnRN(letGo);
    },
  });
  // A quick tap never moves far enough to start a drag, so it jumps by itself.
  const tap = useTapGesture({
    onDeactivate: (e) => {
      'worklet';
      scheduleOnRN(dropAt, e.x);
    },
  });
  const barGesture = useSimultaneousGestures(pan, tap);

  return (
    <View style={[styles.playerBox, { backgroundColor: c.surface, borderColor: c.line }]}>
      <View style={styles.player}>
        <RoundButton
          icon={status.playing ? 'pause' : 'play'}
          label={status.playing ? 'Pause voice note' : 'Play voice note'}
          tone="solid"
          onPress={toggle}
        />
        <GestureDetector gesture={barGesture}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="Position in the voice note"
            accessibilityValue={{ text: `${clock(shown * 1000)} of ${clock(duration * 1000)}` }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) => skip(e.nativeEvent.actionName === 'increment' ? 10 : -10)}
            onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
            style={styles.trackHit}>
            <View style={[styles.track, { backgroundColor: c.rule }]}>
              <View style={{ height: 4, borderRadius: 2, width: `${progress * 100}%`, backgroundColor: c.accent }} />
            </View>
            <View style={{ position: 'absolute', left: `${progress * 100}%`, marginLeft: -8, width: 16, height: 16, borderRadius: 8, backgroundColor: c.accent }} />
          </View>
        </GestureDetector>
        <Text style={[type.meta, { color: c.soft, fontVariant: ['tabular-nums'] }]}>
          {clock(shown * 1000)} / {clock(duration * 1000)}
        </Text>
      </View>
      <View style={styles.playerRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back 10 seconds" onPress={() => skip(-10)} style={styles.skip}>
          <Feather name="rotate-ccw" size={18} color={c.ink} />
          <Text style={[type.meta, { color: c.ink }]}>10 s</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Playback speed ${speedLabel(rate)}. Tap to change.`} onPress={faster} style={[styles.skip, styles.speed, { borderColor: c.line }]}>
          <Text style={[type.smallStrong, { color: c.ink }]}>{speedLabel(rate)}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Forward 10 seconds" onPress={() => skip(10)} style={styles.skip}>
          <Text style={[type.meta, { color: c.ink }]}>10 s</Text>
          <Feather name="rotate-cw" size={18} color={c.ink} />
        </Pressable>
      </View>
    </View>
  );
}

export default function ThoughtScreen() {
  const { id, menu: startMenu, edit } = useLocalSearchParams<{ id: string; menu?: string; edit?: string }>();
  useEffect(() => count(M.openedNote), [id]);
  const db = useDb();
  const { c, note: noteType } = useTheme();
  const insets = useSafeAreaInsets();
  const brain = useBrain(db);
  const notebooks = useNotebooks(db, { archived: true });
  const [choosingBook, setChoosingBook] = useState(false);

  const [thought, setThought] = useState<Thought | null | undefined>(undefined);
  // The note's file isn't on this phone (a Google backup snapshot carries words only, #50).
  const missing = useMemo(() => (thought ? mediaMissing(thought) : false), [thought]);
  const [body, setBody] = useState('');
  const [titleNow, setTitleNow] = useState('');
  const [tags, setTags] = useState<Tag[]>([]);
  const [neighbours, setNeighbours] = useState<repo.Neighbour[]>([]);
  const [tagDraft, setTagDraft] = useState<string | null>(null);
  const [tagIdeas, setTagIdeas] = useState<string[]>([]);
  const [linking, setLinking] = useState(false);
  const [relatedOpen, setRelatedOpen] = useState(false);
  const [linkQuery, setLinkQuery] = useState('');
  const [candidates, setCandidates] = useState<Thought[]>([]);
  const [menu, setMenu] = useState<'more' | 'todo' | 'repeat' | 'until' | null>(startMenu === 'todo' ? 'todo' : null);
  const [assistants, setAssistants] = useState<Assistant[]>([]);

  useEffect(() => {
    void installedAssistants().then(setAssistants);
  }, []);
  const [note, setNote] = useState<string | null>(null);
  const editor = useRef<NoteEditorHandle | null>(null);
  const latest = useRef<NoteValue>({ title: '', text: '', html: null });
  // Whether someone has been in the body since the editor opened.
  const bodyUsed = useRef(false);
  // Saves the note as it is typed, once it has been read.
  const open = useRef<OpenNote | null>(null);
  const reading = useRef<(() => NoteValue) | null>(null);
  const startNote = useCallback(
    (t: Thought) => {
      latest.current = { title: t.title ?? '', text: t.body, html: t.body_html };
      reading.current = null;
      bodyUsed.current = false;
      const was = latest.current;
      const typed = () => reading.current?.() ?? was;
      open.current = new OpenNote(db, t.id, was);
      open.current.readFrom(typed, async () => (reading.current && editor.current ? editor.current.value() : typed()));
      setBody(t.body);
      setTitleNow(t.title ?? '');
    },
    [db],
  );
  const [inBody, setInBody] = useState(false);
  const [active, setActive] = useState({});
  const [trigger, setTrigger] = useState<EditorTrigger | null>(null);
  // Bumped when an earlier version is put back (#59), so the editor starts again from the restored text.
  const [edition, setEdition] = useState(0);
  useFocusEffect(
    useCallback(() => {
      if (!takeRestored(id)) return;
      let live = true;
      void repo.getThought(db, id).then((t) => {
        if (!live || !t) return;
        open.current?.stop();
        startNote(t);
        setThought(t);
        setEdition((e) => e + 1);
      });
      return () => {
        live = false;
      };
    }, [db, id, startNote]),
  );
  // The note's tables (#56), kept here while they are edited and saved a moment after each change.
  const [tables, setTablesNow] = useState<NoteTable[]>([]);
  const tablesLoaded = useRef(false);
  const tableTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tablesDraft = useRef<NoteTable[] | null>(null);
  const flushTables = useCallback(() => {
    if (tableTimer.current) clearTimeout(tableTimer.current);
    tableTimer.current = null;
    const next = tablesDraft.current;
    tablesDraft.current = null;
    if (next) void repo.setTables(db, id, stringifyTables(next));
  }, [db, id]);
  const changeTables = (next: NoteTable[]) => {
    setTablesNow(next);
    tablesDraft.current = next;
    tableTimer.current ??= setTimeout(flushTables, LONGEST_MS);
  };
  useEffect(() => () => flushTables(), [flushTables]);
  const blocks = useBodyBlocks({
    editor,
    onTable: () => changeTables([...tables, newTable()]),
    onPicture: (uri) => {
      // Words in a picture added to the body are kept with the note's other picture words.
      void wordsInPicture(uri)
        .then((words) => repo.appendImageText(db, id, words))
        .then(() => dataChanged())
        .catch(() => {});
    },
  });

  useEffect(() => {
    let live = true;
    (async () => {
      const t = await repo.getThought(db, id);
      if (!live) return;
      setThought(t);
      if (!t) return;
      if (!open.current) startNote(t);
      if (!tablesLoaded.current) {
        tablesLoaded.current = true;
        setTablesNow(parseTables(t.tables));
      }
      const [g, n] = await Promise.all([repo.tagsOf(db, id), repo.neighboursOf(db, id)]);
      if (!live) return;
      setTags(g);
      setNeighbours(n);
    })();
    return () => {
      live = false;
    };
    // `brain` changes whenever the data does, which is the reload signal here.
  }, [db, id, brain, startNote]);

  // The words are saved as they are typed. Leaving the field or the screen ends the edit: links and tags follow.
  const commit = useCallback(async () => {
    try {
      await open.current?.commit();
    } catch (e) {
      console.log('engram: an edit was not saved', e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(
    () => () => {
      void commit();
    },
    [commit],
  );
  // And when you leave the app with the note open: Android may close Engram in the
  // background without the screen ever unmounting.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'background') return;
      flushTables();
      void commit();
    });
    return () => sub.remove();
  }, [commit, flushTables]);

  useEffect(() => {
    if (!linking) return;
    let live = true;
    const timer = setTimeout(async () => {
      const linked = new Set(neighbours.map((n) => n.id));
      const rows = await repo.searchThoughts(db, linkQuery, { limit: 30 });
      if (live) setCandidates(rows.filter((r) => r.id !== id && !linked.has(r.id)).slice(0, 6));
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [db, id, linking, linkQuery, neighbours]);

  const meaningOn = useFlag('meaning_search');

  // Tags borrowed from the notes it is closest to, worked out when the note opens.
  const [suggested, setSuggested] = useState<string[]>([]);
  useEffect(() => {
    if (!brain || !thought) return;
    let live = true;
    void suggestFor(db, brain.thoughts, thought, tags.map((t) => t.name), meaningOn).then((r) => {
      if (live) setSuggested(r);
    });
    return () => {
      live = false;
    };
    // Only when the note, its tags or the data change, not on every keystroke in the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, brain, thought?.id, tags, meaningOn]);

  // Older notes that mean much the same, not yet linked: "From earlier".
  const [fromBefore, setFromBefore] = useState<Thought[]>([]);
  useEffect(() => {
    if (!brain || !thought) return;
    let live = true;
    void fromEarlier(db, brain.thoughts, thought, neighbours.map((n) => n.id), meaningOn).then((r) => {
      if (live) setFromBefore(r);
    });
    return () => {
      live = false;
    };
  }, [db, brain, thought, neighbours, meaningOn]);

  // Tags already in use that match what is typed, most used first; five of the most used when nothing is typed.
  useEffect(() => {
    if (tagDraft === null) return;
    let live = true;
    void repo.tagSuggestions(db, id, tagDraft).then((r) => {
      if (live) setTagIdeas(r);
    });
    return () => {
      live = false;
    };
  }, [db, id, tagDraft, tags]);

  if (thought === undefined) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  if (thought === null) {
    return (
      <View style={[styles.missing, { backgroundColor: c.bg, paddingTop: insets.top + 80 }]}>
        <Text style={[type.title, { color: c.ink }]}>This thought was deleted</Text>
        <Button title="Back to today" onPress={() => router.replace('/')} />
      </View>
    );
  }

  const group = brain?.groupById.get(brain.groupOf.get(id) ?? '');
  const host = hostOf(thought.url);

  const addTag = async () => {
    const name = (tagDraft ?? '').trim();
    setTagDraft(null);
    if (!name) return;
    await repo.addTag(db, id, name);
    await relink(db, id);
    dataChanged();
  };

  // One deliberate tap on the x, and the message that follows offers Undo.
  const dropTag = async (tag: Tag) => {
    await repo.removeTag(db, id, tag.id);
    await relink(db, id);
    dataChanged();
    showToast(`Removed the tag ${tag.name}`, 'Undo', () => {
      void repo.addTag(db, id, tag.name).then(() => relink(db, id)).then(() => dataChanged());
    });
  };

  const pickTag = async (name: string) => {
    setTagDraft(null);
    await repo.addTag(db, id, name);
    await relink(db, id);
    dataChanged();
  };

  // Deleting moves the note to the trash; the message that follows offers Undo.
  const confirmDelete = async () => {
    await commit();
    open.current?.stop();
    await removeThought(db, thought);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const remind = async (at: number | null) => {
    const alerting = await addTodo(db, thought, at);
    if (at) count(M.reminderSet);
    setNote(alerting ? null : 'Saved, but notifications are off for Engram, so the phone will not alert you. Turn them on in system settings.');
  };

  const todoOptions: SheetOption[] = thought.done_at
    ? [
        { label: 'Mark as not done', icon: 'rotate-ccw', onPress: () => void setDone(db, thought, false) },
        { label: 'Remove from to-do', icon: 'x', onPress: () => void removeTodo(db, thought) },
      ]
    : [
        ...(thought.todo ? [{ label: 'Mark as done', icon: 'check' as const, onPress: () => void setDone(db, thought, true) }] : []),
        ...(thought.todo && !thought.remind_at ? [] : [{ label: thought.todo ? 'Keep on the list, no reminder' : 'Add to my to-do list', icon: 'list' as const, onPress: () => void remind(null) }]),
        ...reminderPresets().map((p) => ({ label: `Remind me: ${p.label.charAt(0).toLowerCase()}${p.label.slice(1)}`, icon: 'bell' as const, onPress: () => void remind(p.at) })),
        {
          label: 'Pick a date and time',
          icon: 'calendar' as const,
          onPress: () => {
            void pickDateTime(thought.remind_at ?? undefined).then((at) => {
              if (at) void remind(at);
            });
          },
        },
        ...(thought.remind_at
          ? [{ label: thought.repeat ? repeatSummary(thought.repeat, thought.repeat_until) : 'Repeat', icon: 'repeat' as const, onPress: () => setTimeout(() => setMenu('repeat'), 260) }]
          : []),
        ...(thought.todo
          ? [{ label: thought.priority ? 'Not important after all' : 'Mark as important', icon: 'star' as const, onPress: () => void setImportant(db, thought, !thought.priority) }]
          : []),
        ...(thought.todo ? [{ label: 'Remove from to-do', icon: 'x' as const, onPress: () => void removeTodo(db, thought) }] : []),
      ];

  const repeatOptions: SheetOption[] = [
    ...(['daily', 'weekly', 'monthly'] as const).map((r) => ({
      label: repeatLabel[r],
      icon: 'repeat' as const,
      onPress: () => {
        void addTodo(db, thought, thought.remind_at, r, null);
        setTimeout(() => setMenu('until'), 260);
      },
    })),
    { label: 'Does not repeat', icon: 'x' as const, onPress: () => void addTodo(db, thought, thought.remind_at, null) },
  ];

  const untilOptions: SheetOption[] = [
    { label: 'Keep repeating', icon: 'repeat' as const, onPress: () => void addTodo(db, thought, thought.remind_at, thought.repeat, null) },
    {
      label: 'Stop on a date',
      icon: 'calendar' as const,
      onPress: () => {
        void pickDateTime(thought.repeat_until ?? thought.remind_at ?? undefined).then((picked) => {
          if (picked) void addTodo(db, thought, thought.remind_at, thought.repeat, endOfDay(picked));
        });
      },
    },
  ];

  // [[A title]] in the body opens that note, or offers to make it when there is none.
  const openLink = async (name: string) => {
    const target = await repo.findByTitle(db, name);
    if (target) {
      router.push({ pathname: '/thought/[id]', params: { id: target.id } });
      return;
    }
    Alert.alert(`No note called “${name}”`, 'Make one now? It links back here.', [
      { text: 'Not now', style: 'cancel' },
      {
        text: 'Make it',
        onPress: async () => {
          const made = await capture(db, { kind: 'text', title: name, body: '' }, { quiet: true });
          await repo.upsertLink(db, id, made.id, 'manual', 1);
          dataChanged();
          router.push({ pathname: '/thought/[id]', params: { id: made.id } });
        },
      },
    ]);
  };

  // Notes joined by [[a title]] either way show as links; the rest are Engram's own finds.
  const related = neighbours.filter((n) => !(titleNow.trim() && linksTo(n.body, titleNow)) && !(n.title && linksTo(body, n.title)));

  const moreOptions: SheetOption[] = [
    { label: thought.pinned ? 'Unpin' : 'Pin to the top of Today', icon: 'bookmark', onPress: () => void setPinned(db, thought, !thought.pinned) },
    thought.recall_at
      ? { label: 'Stop bringing this back', icon: 'rotate-cw', onPress: () => void setRemember(db, thought, false) }
      : { label: 'Remember this', icon: 'rotate-cw', onPress: () => void setRemember(db, thought, true) },
    ...(thought.todo && !thought.done_at
      ? [{ label: 'Focus on this for 25 minutes', icon: 'clock' as const, onPress: () => void startFocus(db, thought).then((ok) => setNote(ok ? 'Focus started. The phone tells you when 25 minutes are up.' : 'Focus started, but notifications are off for Engram, so the phone will not tell you when time is up.')) }]
      : []),
    { label: 'Add to calendar', icon: 'calendar', onPress: () => void addToCalendar(thought).catch(() => setNote('The calendar could not be opened.')) },
    ...assistants.map((a) => ({
      label: `Think this through with ${a.name}`,
      icon: 'message-circle' as const,
      onPress: () => {
        const linked = neighbours.slice(0, 12);
        void chatWith(a, planPrompt(null, [thought, ...linked])).catch(() => setNote(`${a.name} could not be opened. The message is on your clipboard.`));
      },
    })),
    { label: 'Share', icon: 'share-2', onPress: () => void shareNote(thought).catch(() => setNote('This could not be shared.')) },
    { label: 'Share as a Markdown file', icon: 'file-text', onPress: () => void shareMarkdown(db, thought).catch(() => setNote('This could not be shared.')) },
    {
      label: 'Version history',
      icon: 'clock',
      onPress: () => {
        void commit().then(() => router.push({ pathname: '/history/[id]', params: { id } }));
      },
    },
    { label: 'Duplicate', icon: 'copy', onPress: () => void duplicateNote(db, thought).catch(() => setNote('This could not be duplicated.')) },
    { label: 'Copy text', icon: 'clipboard', onPress: () => void Clipboard.setStringAsync([latest.current.title, latest.current.text].filter(Boolean).join('\n\n') || thought.url || thought.file_name || '') },
    { label: 'Delete', icon: 'trash-2', danger: true, onPress: () => void confirmDelete() },
  ];

  const todoLabel = thought.done_at ? 'Done' : thought.remind_at ? dueLabel(thought.remind_at) : thought.todo ? 'On your to-do list' : 'To do';
  const hasFile = (thought.kind === 'video' || thought.kind === 'file') && !!thought.media_path;

  const notebook = notebooks?.find((b) => b.id === thought.notebook_id) ?? null;
  const me = { id, text: `${titleNow} ${body}`, url: thought.url, tags: tags.map((t) => t.name) };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
        <RoundButton
          icon="chevron-left"
          label="Back"
          tone="plain"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
        <RoundButton icon="more-horizontal" label="More actions" onPress={() => setMenu('more')} />
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: insets.bottom + 40, gap: 16 }}>
        <View style={styles.meta}>
          <KindGlyph kind={thought.kind} />
          <Text style={[type.meta, { color: c.soft }]}>{entryMeta(thought)}</Text>
        </View>

        {thought.trashed_at ? (
          <View style={{ gap: 10, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface }}>
            <Text style={[type.small, { color: c.ink }]}>This note is in the trash. It is deleted for good 30 days after it was put there.</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Put it back" tone="solid" onPress={() => void restoreThought(db, id)} />
              <Button
                title="Delete for good"
                tone="danger"
                onPress={() =>
                  Alert.alert('Delete this for good?', 'The note, its links and any file are deleted. This cannot be undone.', [
                    { text: 'Keep', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: async () => {
                        open.current?.stop();
                        await deleteForever(db, thought);
                        if (router.canGoBack()) router.back();
                        else router.replace('/');
                      },
                    },
                  ])
                }
              />
            </View>
          </View>
        ) : null}

        {thought.focus_min ? <Text style={[type.small, { color: c.soft }]}>{thought.focus_min} minutes of focus spent on this</Text> : null}

        {thought.event_id && thought.event_at ? (
          <Text style={[type.small, { color: c.soft }]}>
            Notes for {thought.event_title ?? 'a calendar event'}, {when(thought.event_at)}
          </Text>
        ) : null}

        {thought.kind === 'image' && thought.media_path && missing ? <MissingMedia kind="image" style={styles.image} /> : null}
        {thought.kind === 'image' && thought.media_path && !missing ? (
          <Pressable
            onPress={() => router.push(`/picture/${thought.id}`)}
            accessibilityRole="imagebutton"
            accessibilityLabel="View picture full screen"
            style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
          >
            <Image source={{ uri: mediaUri(thought.media_path) }} style={[styles.image, { backgroundColor: c.surface }]} resizeMode="contain" />
          </Pressable>
        ) : null}

        <NoteEditor
          key={edition}
          ref={editor}
          initialTitle={thought.title}
          initialText={thought.body}
          initialHtml={thought.body_html}
          autoFocus={edit === '1' && edition === 0 ? 'body' : undefined}
          minHeight={56}
          bodyPlaceholder={thought.kind === 'voice' ? 'No transcript. Add a note about this recording.' : thought.kind === 'text' ? 'Write here' : 'Add a note about this'}
          onChange={(v) => {
            // The editor also reports the words it opens with, which nobody typed.
            const typing = bodyUsed.current || v.title !== latest.current.title;
            latest.current = v;
            reading.current = editor.current?.typed ?? reading.current;
            if (typing) open.current?.changed();
            setBody(v.text);
            setTitleNow(v.title);
          }}
          onBlur={() => void commit()}
          onFocusBody={(on) => {
            if (on) bodyUsed.current = true;
            setInBody(on);
          }}
          onActive={setActive}
          onTrigger={setTrigger}
        />

        <TableBlock tables={tables} onChange={changeTables} />

        {wikiLinks(body).length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <Text style={[type.meta, { color: c.soft }]}>Links in this note</Text>
            {wikiLinks(body)
              .slice(0, 12)
              .map((name) => (
                <Pill key={name} label={name} icon="link" onPress={() => void openLink(name)} />
              ))}
          </View>
        ) : null}

        {thought.kind === 'text' || thought.kind === 'voice' ? <KeyPoints text={body} /> : null}

        {thought.en_lang && (thought.en_title || thought.en_body) ? (
          <View style={{ gap: 6, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface }}>
            <Text style={[type.meta, { color: c.soft }]}>In English, translated on this phone from {languageName(thought.en_lang)}</Text>
            {thought.en_title ? <Text style={[noteType.thoughtSmall, { color: c.ink }]}>{thought.en_title}</Text> : null}
            {thought.en_body ? (
              <Text selectable style={[type.body, { color: c.ink }]}>
                {thought.en_body}
              </Text>
            ) : null}
          </View>
        ) : null}

        {thought.seen_text ? (
          <View style={{ gap: 6, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <Text style={[type.meta, { color: c.soft, flex: 1 }]}>{thought.kind === 'image' ? 'Text in this picture, read on this phone' : 'Text in the pictures in this note, read on this phone'}</Text>
              <Pressable accessibilityRole="button" onPress={() => void Clipboard.setStringAsync(thought.seen_text ?? '').then(() => setNote('Copied the text in the picture.'))} hitSlop={8} style={styles.linkAnother}>
                <Text style={[type.smallStrong, { color: c.accent }]}>Copy</Text>
              </Pressable>
            </View>
            {/* All of it, in a panel that scrolls by itself: the page behind keeps its own scroll. */}
            <ScrollView nestedScrollEnabled style={{ maxHeight: 280 }} contentContainerStyle={{ paddingVertical: 4 }} showsVerticalScrollIndicator accessibilityLabel="Text in this picture">
              <Text selectable style={[type.small, { color: c.ink }]}>
                {thought.seen_text}
              </Text>
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                void readPicture(db, thought.id, thought.media_path ?? '')
                  .then((found) => {
                    setNote(found ? 'Read the picture again.' : 'No words found this time.');
                    return relink(db, thought.id);
                  })
                  .catch((e) => setNote(`The picture could not be read. ${e instanceof Error ? e.message : ''}`.trim()))
              }
              hitSlop={8}
              style={[styles.linkAnother, { alignSelf: 'flex-start' }]}>
              <Text style={[type.smallStrong, { color: c.accent }]}>Read it again</Text>
            </Pressable>
          </View>
        ) : null}

        {thought.kind === 'image' && thought.media_path && !thought.seen_text && canReadPictures() ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <Text style={[type.small, { color: c.soft, flex: 1 }]}>
              {thought.seen_text === '' ? 'No words were found in this picture.' : 'This picture has not been read for words yet.'}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                void readPicture(db, thought.id, thought.media_path ?? '')
                  .then((found) => {
                    setNote(found ? 'Read the words in the picture.' : 'Still no words found. Clear, printed text works best.');
                    return relink(db, thought.id);
                  })
                  .catch((e) => setNote(`The picture could not be read. ${e instanceof Error ? e.message : ''}`.trim()))
              }
              hitSlop={8}
              style={styles.linkAnother}>
              <Text style={[type.smallStrong, { color: c.accent }]}>{thought.seen_text === '' ? 'Try again' : 'Read it'}</Text>
            </Pressable>
          </View>
        ) : null}

        {thought.url ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => Linking.openURL(thought.url as string).catch(() => {})}
            style={({ pressed }) => [styles.link, { backgroundColor: c.surface, borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}>
            <Text style={[type.label, { color: c.accent }]} numberOfLines={1}>
              {host ?? 'Open link'}
            </Text>
            <Text style={[type.meta, { color: c.soft }]} numberOfLines={2}>
              {thought.url}
            </Text>
          </Pressable>
        ) : null}

        {thought.kind === 'voice' && thought.media_path ? (
          missing ? <MissingMedia kind="voice" /> : <AudioPlayer uri={mediaUri(thought.media_path)} />
        ) : null}

        {hasFile ? (
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Opens the file in another app"
            onPress={() => void openFile(thought).catch(() => setNote('No app on this phone can open that file.'))}
            style={({ pressed }) => [styles.file, { backgroundColor: c.surface, borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}>
            <View style={[styles.fileIcon, { backgroundColor: c.accent }]}>
              <Feather name={thought.kind === 'video' ? 'play' : 'file-text'} size={20} color={c.onAccent} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[type.label, { color: c.ink }]} numberOfLines={2}>
                {thought.file_name ?? kindLabel[thought.kind]}
              </Text>
              <Text style={[type.meta, { color: c.soft }]}>
                {[kindLabel[thought.kind], fileSize(thought.file_size), 'Tap to open'].filter(Boolean).join(', ')}
              </Text>
            </View>
          </Pressable>
        ) : null}

        {note ? <Text style={[type.small, { color: c.soft }]}>{note}</Text> : null}

        <View style={styles.pills}>
          <Pill
            label={todoLabel}
            icon={thought.done_at ? 'check-circle' : 'bell'}
            selected={thought.todo === 1 && !thought.done_at}
            onPress={() => setMenu('todo')}
          />
          {notebooks && notebooks.length > 0 ? (
            <Pill
              icon={notebook ? 'book' : 'inbox'}
              tone={notebook ? notebook.color : undefined}
              label={notebook ? notebook.name : 'Inbox'}
              onPress={() => setChoosingBook(true)}
            />
          ) : null}
          {group ? (
            <Pill tone={group.tone} label={`In ${group.name}`} onPress={() => router.push({ pathname: '/group/[id]', params: { id: group.id } })} />
          ) : null}
          {tags.map((g) => (
            <View key={g.id} style={styles.tagPair}>
              <Pill label={g.name} icon="hash" onPress={() => router.push({ pathname: '/search', params: { tag: g.name } })} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove the tag ${g.name}`}
                hitSlop={4}
                onPress={() => void dropTag(g)}
                style={styles.tagX}>
                <Feather name="x" size={14} color={c.soft} />
              </Pressable>
            </View>
          ))}
          {suggested.map((name) => (
            <View key={`s:${name}`} style={styles.tagPair}>
              <Pill label={name} icon="plus" onPress={() => void pickTag(name)} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Do not suggest ${name}`}
                hitSlop={4}
                onPress={() => {
                  setSuggested((s) => s.filter((x) => x !== name));
                  void dismissSuggestion(db, id, name);
                }}
                style={styles.tagX}>
                <Feather name="x" size={14} color={c.faint} />
              </Pressable>
            </View>
          ))}
          {tagDraft === null ? (
            <Pill label="Add a tag" icon="plus" onPress={() => setTagDraft('')} />
          ) : (
            <TextInput
              autoFocus
              value={tagDraft}
              onChangeText={setTagDraft}
              onSubmitEditing={() => void addTag()}
              onBlur={() => void addTag()}
              placeholder="Tag name"
              placeholderTextColor={c.faint}
              accessibilityLabel="New tag"
              autoCapitalize="none"
              returnKeyType="done"
              style={[styles.tagInput, { color: c.ink, borderColor: c.accent, backgroundColor: c.surface }]}
              selectionColor={c.accent}
            />
          )}
          {tagDraft !== null
            ? tagIdeas.map((name) => <Pill key={name} label={name} icon="hash" onPress={() => void pickTag(name)} />)
            : null}
        </View>

        <Backlinks db={db} id={id} title={titleNow} />

        <View>
          <View style={styles.linksHead}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: relatedOpen || linking }}
              onPress={() => setRelatedOpen(!relatedOpen)}
              style={{ flex: 1, minHeight: 48, justifyContent: 'center' }}>
              <Text style={[type.labelStrong, { color: c.ink }]}>
                {related.length === 0 ? 'Related, found by Engram' : `Related, ${related.length}, found by Engram`}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setLinking(!linking);
                setLinkQuery('');
                setRelatedOpen(true);
              }}
              hitSlop={8}
              style={styles.linkAnother}>
              <Text style={[type.smallStrong, { color: c.accent, fontFamily: font.semibold }]}>{linking ? 'Done' : 'Link another'}</Text>
            </Pressable>
          </View>

          {linking ? (
            <View style={[styles.picker, { backgroundColor: c.surface, borderColor: c.line }]}>
              <TextInput
                autoFocus
                value={linkQuery}
                onChangeText={setLinkQuery}
                placeholder="Find a thought to link"
                placeholderTextColor={c.faint}
                accessibilityLabel="Find a thought to link"
                style={[styles.pickerInput, { color: c.ink, borderBottomColor: c.rule }]}
                selectionColor={c.accent}
              />
              {candidates.map((cand, i) => (
                <Entry
                  key={cand.id}
                  thought={cand}
                  size="small"
                  trailing="Link"
                  divider={i < candidates.length - 1}
                  onPress={async () => {
                    await repo.upsertLink(db, id, cand.id, 'manual', 1);
                    dataChanged();
                  }}
                />
              ))}
              {candidates.length === 0 ? <Text style={[type.small, styles.hint, { color: c.soft }]}>No other thoughts match.</Text> : null}
            </View>
          ) : null}

          {related.length === 0 && !linking && relatedOpen ? (
            <Text style={[type.small, { color: c.soft, paddingTop: 4 }]}>
              Nothing linked yet. Engram links thoughts that share words, a tag or a website, and you can link any two yourself.
            </Text>
          ) : null}

          {(relatedOpen ? related : []).map((n) => (
            <View key={n.id} style={[styles.neighbour, { borderTopColor: c.rule }]}>
              <View style={{ flex: 1, marginHorizontal: -24 }}>
                <Entry
                  thought={n}
                  size="small"
                  divider={false}
                  sub={`${earlier(n.created_at, thought.created_at)}${n.link_kind === 'manual' ? 'Linked by you' : whyLinked(me, { id: n.id, text: `${n.title ?? ''} ${n.body}`, url: n.url })}`}
                  onPress={() => router.push({ pathname: '/thought/[id]', params: { id: n.id } })}
                />
              </View>
              <RoundButton
                icon="x"
                label="Remove this link"
                tone="plain"
                onPress={async () => {
                  await repo.removeLink(db, id, n.id);
                  dataChanged();
                }}
              />
            </View>
          ))}

          {fromBefore.length > 0 ? (
            <View style={{ gap: 4, paddingTop: 16 }}>
              <Text style={[type.labelStrong, { color: c.ink }]}>From earlier</Text>
              {fromBefore.map((o) => (
                <View key={o.id} style={[styles.neighbour, { borderTopColor: c.rule }]}>
                  <View style={{ flex: 1, marginHorizontal: -24 }}>
                    <Entry
                      thought={o}
                      size="small"
                      divider={false}
                      sub={when(o.created_at)}
                      onPress={() => router.push({ pathname: '/thought/[id]', params: { id: o.id } })}
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Not related"
                    onPress={async () => {
                      await repo.dismissPair(db, id, o.id);
                      setFromBefore((list) => list.filter((x) => x.id !== o.id));
                    }}
                    style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 }}>
                    <Text style={[type.small, { color: c.soft }]}>Not related</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>
      {inBody ? <EditorTools editor={editor} trigger={trigger} selfId={id} active={active} onBlock={blocks.onBlock} /> : null}
      {blocks.sheet}
      <NotebookSheet ids={[id]} current={thought.notebook_id} visible={choosingBook} onClose={() => setChoosingBook(false)} />
      <ActionSheet
        visible={menu !== null}
        title={menu === 'todo' ? 'To do' : menu === 'repeat' ? 'Repeat this reminder' : menu === 'until' ? 'How long?' : undefined}
        options={menu === 'todo' ? todoOptions : menu === 'repeat' ? repeatOptions : menu === 'until' ? untilOptions : moreOptions}
        onClose={() => setMenu(null)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  missing: { flex: 1, alignItems: 'center', gap: 24, paddingHorizontal: 24 },
  bar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingBottom: 8 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  image: { width: '100%', aspectRatio: 4 / 3, borderRadius: 20 },
  link: { padding: 16, gap: 4, borderRadius: 20, borderWidth: 1 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 20, borderWidth: 1 },
  fileIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  playerBox: { borderRadius: 32, borderWidth: 1, paddingBottom: 6 },
  player: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 8, paddingRight: 18 },
  playerRow: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingHorizontal: 12 },
  skip: { minHeight: 48, minWidth: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10 },
  speed: { borderWidth: 1, borderRadius: 24 },
  trackHit: { flex: 1, height: 48, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tagPair: { flexDirection: 'row', alignItems: 'center' },
  tagX: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  tagInput: { height: 48, minWidth: 140, borderRadius: 24, borderWidth: 2, paddingHorizontal: 16, fontFamily: font.medium, fontSize: 14 },
  linksHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  linkAnother: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 },
  picker: { borderRadius: 20, borderWidth: 1, overflow: 'hidden', marginBottom: 8 },
  pickerInput: { height: 52, paddingHorizontal: 18, fontFamily: font.regular, fontSize: 16, borderBottomWidth: 1 },
  hint: { padding: 18 },
  neighbour: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, paddingLeft: 24, marginLeft: -24 },
});
