import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
  clearSharedPayloads,
  getResolvedSharedPayloadsAsync,
  getSharedPayloads,
  type ResolvedSharePayload,
  type SharePayload,
} from 'expo-sharing';
import { File } from 'expo-file-system';
import { useDb } from '@/db/provider';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { entryMeta } from '@/components/Entry';
import { Button, KindGlyph } from '@/components/ui';
import type { Thought } from '@/db/types';
import { loadBrain, placement } from '@/lib/brain';
import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import { captureFile, captureText, mergeInto } from '@/lib/capture';
import { copySources, shareFailureReason, sharedFileWord } from '@/lib/share.logic';
import { firstUrl, titleOf } from '@/lib/text';
import { font, type, useTheme } from '@/theme';
import { count, M } from '@/lib/usage';
import { centred } from '@/lib/layout';
import { NotebookSheet } from '@/components/NotebookSheet';
import { useNotebooks } from '@/lib/notebooks';

type State =
  | { phase: 'saving' }
  | { phase: 'saved'; first: Thought; all: Thought[]; count: number; where: string; into?: boolean; missed?: Missed }
  | { phase: 'failed'; message: string; details?: string; retry?: boolean };

/** A shared file that could not be kept while other parts of the same share were. */
type Missed = { word: string; reason: string };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The brain as it is this moment, not a cached one. */
const freshBrain = (db: Db) => loadBrain(db, Date.now());

/** True while one share screen is saving, so a second one opened for the same share does nothing. */
let saving = false;

const isWords = (p: SharePayload) => p.shareType === 'text' || p.shareType === 'url';

/** The copy of a shared file that the share library made in Engram's cache, if it made one. */
function cachedCopy(r: ResolvedSharePayload | undefined): string | null {
  const uri = r?.contentUri;
  if (!uri || !uri.startsWith('file:')) return null;
  try {
    return new File(uri).exists ? uri : null;
  } catch {
    return null;
  }
}

async function savePayload(
  db: Db,
  p: SharePayload,
  resolved: ResolvedSharePayload | undefined,
): Promise<Thought | null> {
  const value = p.value?.trim();
  if (!value) return null;
  count(M.shared);
  const kind = p.shareType;
  if (kind === 'text' || kind === 'url') return captureText(db, value, 'share');
  if (kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'file') {
    // A shared "file" whose value is really a web address is kept as a link.
    if (kind === 'file' && /^https?:\/\//i.test(value)) return captureText(db, value, 'share');
    const mimeType = resolved?.contentMimeType ?? p.mimeType ?? undefined;
    const name = resolved?.originalName && resolved.originalName !== 'unknown' ? resolved.originalName : undefined;
    // Try the share library's cache copy first, then the other app's own address: some apps
    // (Instagram among them) refuse one read and allow the other.
    let last: unknown = new Error('No address to copy the file from.');
    for (const uri of copySources(cachedCopy(resolved), value)) {
      try {
        return await captureFile(db, uri, { mimeType, name, source: 'share' });
      } catch (e) {
        last = e;
        console.log('engram: share copy failed', uri.split(':')[0], errorText(e));
      }
    }
    throw last;
  }
  return firstUrl(value) ? captureText(db, value, 'share') : null;
}

/**
 * Shown when another app shares something to Engram. Saves at once, says where
 * the item landed, then steps out of the way so you return to what you were doing.
 */
export default function HandleShareScreen() {
  const db = useDb();
  const { c, note } = useTheme();
  const insets = useSafeAreaInsets();
  // Read once, directly. The library's hook also "resolves" every share, which for a shared
  // web address means fetching it. Engram never goes online with what you share.
  const [sharedPayloads] = useState<SharePayload[]>(() => getSharedPayloads());
  const [state, setState] = useState<State>({ phase: 'saving' });
  const [stay, setStay] = useState(false);
  const books = useNotebooks(db);
  const [choosingBook, setChoosingBook] = useState(false);
  const handled = useRef(false);

  /**
   * Saves every item in the share (the caller sets `saving` first). One item that fails does not stop the others.
   * The share is cleared only once something is kept or the person dismisses it,
   * so "Try again" can retry without going back to the other app.
   */
  const run = async () => {
    try {
      // Files are copied into Engram's cache by the share library; that step is local.
      // It is skipped when the share is words or a web address, because there it would go online.
      let resolved: ResolvedSharePayload[] = [];
      if (!sharedPayloads.some(isWords)) {
        resolved = await getResolvedSharedPayloadsAsync().catch((e) => {
          console.log('engram: share resolve failed', errorText(e));
          return [];
        });
      }
      const saved: Thought[] = [];
      const failed: { type: string; error: string }[] = [];
      for (const p of sharedPayloads) {
        try {
          const t = await savePayload(db, p, resolved.find((r) => r.value === p.value));
          if (t) saved.push(t);
        } catch (e) {
          failed.push({ type: p.shareType, error: errorText(e) });
        }
      }
      if (saved.length === 0 && failed.length > 0) {
        saving = false;
        console.log('engram: share failed', failed.map((f) => f.error).join(' | '));
        setState({
          phase: 'failed',
          message: `${shareFailureReason(failed[0].error)} Try again, or share it once more from the other app.`,
          details: failed.map((f) => f.error).join('\n'),
          retry: true,
        });
        return;
      }
      clearSharedPayloads();
      saving = false;
      if (saved.length === 0) {
        setState({ phase: 'failed', message: 'There was nothing in that share that Engram could save.' });
        return;
      }
      const missed = failed[0] ? { word: sharedFileWord(failed[0].type), reason: shareFailureReason(failed[0].error) } : undefined;
      const brain = await loadBrain(db, Date.now());
      setState({ phase: 'saved', first: saved[0], all: saved, count: saved.length, where: placement(brain, saved[0]), missed });
    } catch (e) {
      saving = false;
      console.log('engram: share failed', errorText(e));
      setState({ phase: 'failed', message: 'Engram could not save that share. Try again.', details: errorText(e), retry: true });
    }
  };

  /** "Try again": saves the same share once more, unless a save is already running. */
  const retry = () => {
    if (saving) return;
    saving = true;
    setState({ phase: 'saving' });
    void run();
  };

  /** Lets go of a share that could not be saved, so it is not offered again. */
  const dismiss = () => {
    try {
      clearSharedPayloads();
    } catch {}
    router.replace('/');
  };

  useEffect(() => {
    if (handled.current) return;
    if (sharedPayloads.length === 0) {
      const t = setTimeout(() => {
        if (!handled.current) router.replace('/');
      }, 700);
      return () => clearTimeout(t);
    }
    handled.current = true;
    if (saving) {
      // Another share screen is already saving this share (the app was opened by it and also found it waiting).
      if (router.canGoBack()) router.back();
      return;
    }
    saving = true;
    // Started from a promise so its state changes land after this effect, never inside it.
    void Promise.resolve().then(run);
    // run() reads only db and the payloads, which never change for this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, sharedPayloads]);

  // "Add to another note": pick from the latest notes, or search for one.
  const [choosing, setChoosing] = useState(false);
  const [query, setQuery] = useState('');
  const [notes, setNotes] = useState<Thought[]>([]);
  useEffect(() => {
    if (!choosing || state.phase !== 'saved') return;
    let live = true;
    const mine = new Set(state.all.map((t) => t.id));
    const timer = setTimeout(async () => {
      const rows = query.trim() ? await repo.searchThoughts(db, query, { limit: 20 }) : await repo.listThoughts(db, { limit: 20 });
      if (live) setNotes(rows.filter((r) => !mine.has(r.id) && (r.kind === 'text' || r.kind === 'link')).slice(0, 5));
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [db, choosing, query, state]);

  const addTo = async (target: Thought) => {
    if (state.phase !== 'saved') return;
    setChoosing(false);
    const merged = await mergeInto(db, state.all, target.id);
    if (!merged) return;
    const brain = await freshBrain(db);
    setState({ phase: 'saved', first: merged, all: [merged], count: 1, where: placement(brain, merged), into: true });
    setStay(false);
  };

  const leave = () => {
    router.replace('/');
    BackHandler.exitApp();
  };

  useEffect(() => {
    if (state.phase !== 'saved' || stay) return;
    const t = setTimeout(leave, 2600);
    return () => clearTimeout(t);
  }, [state.phase, stay]);

  return (
    <Animated.View entering={FadeIn.duration(160)} style={[styles.screen, { backgroundColor: c.scrim }]}>
      <Pressable style={{ flex: 1 }} accessibilityLabel="Close" onPress={state.phase === 'failed' ? dismiss : leave} />
      <Animated.View
        entering={SlideInDown.duration(260)}
        accessibilityLiveRegion="polite"
        style={[styles.sheet, { backgroundColor: c.bg, borderColor: c.line, paddingBottom: insets.bottom + 20 }]}>
        <View style={[styles.handle, { backgroundColor: c.line }]} />
        {state.phase === 'saved' && choosing ? (
          <>
            <Text style={[type.title, { color: c.ink }]}>Add to which note?</Text>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Find a note"
              placeholderTextColor={c.faint}
              accessibilityLabel="Find a note to add this to"
              style={[styles.find, { color: c.ink, borderColor: c.line, backgroundColor: c.surface }]}
              selectionColor={c.accent}
            />
            <View>
              {notes.map((n) => (
                <Pressable key={n.id} accessibilityRole="button" onPress={() => void addTo(n)} style={({ pressed }) => [styles.pick, { borderBottomColor: c.rule, opacity: pressed ? 0.6 : 1 }]}>
                  <Text style={[note.thoughtSmall, { color: c.ink }]} numberOfLines={1}>
                    {titleOf(n)}
                  </Text>
                </Pressable>
              ))}
              {notes.length === 0 ? <Text style={[type.small, { color: c.soft }]}>No notes match. It stays saved as its own note.</Text> : null}
            </View>
            <Button title="Keep it as its own note" onPress={() => setChoosing(false)} />
          </>
        ) : state.phase === 'saved' ? (
          <>
            <View style={styles.head}>
              <View style={[styles.tick, { backgroundColor: c.accent }]}>
                <Feather name="check" size={22} color={c.onAccent} />
              </View>
              <Text style={[type.title, { color: c.ink }]}>{state.into ? 'Added to your note' : state.count === 1 ? 'Saved to Engram' : `Saved ${state.count} items`}</Text>
            </View>
            <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
              <View style={styles.meta}>
                <KindGlyph kind={state.first.kind} />
                <Text style={[type.meta, { color: c.soft }]}>{entryMeta(state.first)}</Text>
              </View>
              <Text style={[note.thought, { color: c.ink }]} numberOfLines={3}>
                {titleOf(state.first)}
              </Text>
              <Text style={[type.small, { color: c.soft }]}>{state.where}</Text>
            </View>
            {books && books.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityHint="Choose a notebook for this"
                onPress={() => {
                  setStay(true);
                  setChoosingBook(true);
                }}
                style={styles.instead}>
                <Text style={[type.smallStrong, { color: c.accent }]}>
                  {`In ${books.find((b) => b.id === state.first.notebook_id)?.name ?? 'Inbox'}. Change notebook`}
                </Text>
              </Pressable>
            ) : null}
            {state.missed ? (
              <Text style={[type.small, { color: c.soft }]}>
                {`The ${state.missed.word} itself was not saved. ${state.missed.reason}`}
              </Text>
            ) : null}
            <View style={styles.buttons}>
              <Button
                title="Add a note"
                style={{ flex: 1 }}
                onPress={() => {
                  setStay(true);
                  router.replace({ pathname: '/thought/[id]', params: { id: state.first.id } });
                }}
              />
              <Button title="Done" tone="solid" style={{ flex: 1 }} onPress={leave} />
            </View>
            {state.into ? null : (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setStay(true);
                  setChoosing(true);
                }}
                style={styles.instead}>
                <Text style={[type.smallStrong, { color: c.accent }]}>Add to another note instead</Text>
              </Pressable>
            )}
            <Text style={[type.meta, { color: c.soft, textAlign: 'center' }]}>This closes on its own if you do nothing.</Text>
          </>
        ) : state.phase === 'failed' ? (
          <>
            <Text style={[type.title, { color: c.ink }]}>Not saved</Text>
            <Text style={[type.body, { color: c.soft }]}>{state.message}</Text>
            {state.details ? (
              <Text selectable style={[type.meta, { color: c.faint }]} numberOfLines={4}>
                {`Details: ${state.details}`}
              </Text>
            ) : null}
            <View style={styles.buttons}>
              <Button title={state.retry ? 'Dismiss' : 'Open Engram'} style={{ flex: 1 }} onPress={dismiss} />
              {state.retry ? (
                <Button
                  title="Try again"
                  tone="solid"
                  style={{ flex: 1 }}
                  onPress={retry}
                />
              ) : null}
            </View>
          </>
        ) : (
          <Text style={[type.title, { color: c.soft }]}>Saving</Text>
        )}
      </Animated.View>
      {state.phase === 'saved' ? (
        <NotebookSheet
          ids={state.all.map((t) => t.id)}
          current={state.first.notebook_id}
          visible={choosingBook}
          onClose={() => {
            setChoosingBook(false);
            // Show where it went now.
            void Promise.all(state.all.map((t) => repo.getThought(db, t.id))).then((rows) => {
              const all = rows.filter((t): t is Thought => !!t);
              if (all.length) setState({ ...state, first: all[0], all });
            });
          }}
        />
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, paddingHorizontal: 24, paddingTop: 12, gap: 18, ...centred },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  tick: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  card: { padding: 16, borderRadius: 20, borderWidth: 1, gap: 6 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  buttons: { flexDirection: 'row', gap: 12 },
  instead: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  find: { height: 52, borderRadius: 26, borderWidth: 1, paddingHorizontal: 18, fontFamily: font.regular, fontSize: 16 },
  pick: { minHeight: 52, justifyContent: 'center', borderBottomWidth: 1 },
});
