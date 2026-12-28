import { Feather } from '@expo/vector-icons';
import { type RefObject, useImperativeHandle, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { EnrichedTextInput, type EnrichedTextInputInstance, type OnChangeStateEvent } from 'react-native-enriched-html';

import { linkTrigger } from '@/lib/linkpick.logic';
import { mediaUri } from '@/lib/media';
import { movePictures, showPictures } from '@/lib/pictures.logic';
import { occurrencesBefore, replaceSlashInHtml, slashTrigger } from '@/lib/slash.logic';
import { htmlToText, isFormatted, textToHtml } from '@/lib/text';
import { type, useTheme } from '@/theme';

import type { IconName } from './ui';

export type NoteValue = { title: string; text: string; html: string | null };
export type NoteEditorHandle = {
  /** The note as it stands, read from the editor itself. */
  value: () => Promise<NoteValue>;
  /** The note as the editor last reported it, at once: every change is reported as it is made. Still answers after the editor is gone. */
  typed: () => NoteValue;
  format: (kind: FormatKind) => void;
  /** Puts `[[` at the caret, which opens the link picker. */
  startLink: () => void;
  /** Replaces the open `[[query` with `[[title]]`. */
  chooseLink: (title: string) => void;
  /** Closes the picker or menu and leaves the typed words as they are. */
  dismiss: () => void;
  /** Takes the open `/word` out of the line. `block` is HTML put where the line was (a template). */
  clearSlash: (block?: string) => Promise<boolean>;
  /** A picture at the caret. */
  insertImage: (uri: string, width: number, height: number) => void;
  /** Words at the caret. */
  insertText: (text: string) => void;
};

export type FormatKind = 'bold' | 'italic' | 'underline' | 'strike' | 'heading' | 'subheading' | 'bullets' | 'numbers' | 'checks' | 'quote';

/** What the words at the caret ask for: the [[ link picker or the / menu. */
export type EditorTrigger = { kind: 'link'; start: number; query: string } | { kind: 'slash'; start: number; end: number; filter: string };
type Active = Partial<Record<FormatKind, boolean>>;

/**
 * Asks the editor something, or gives null once Engram is off the screen: React Native stops
 * talking to its views then, so the answer would come only when the person is back, and a note
 * saved on the way out would wait for it and be lost if Android closed Engram first.
 */
async function whileOnScreen<T>(ask: () => Promise<T> | undefined): Promise<T | null> {
  if (AppState.currentState === 'background') return null;
  let stop = () => {};
  const left = new Promise<null>((resolve) => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') resolve(null);
    });
    stop = () => sub.remove();
  });
  try {
    return await Promise.race([ask() ?? null, left]);
  } catch {
    return null;
  } finally {
    stop();
  }
}

/**
 * A note: a title and a body. The body keeps formatting (bold, headings, lists,
 * check boxes, quotes) and is the same editor everywhere a note is written.
 */
export function NoteEditor({
  ref,
  initialTitle,
  initialText,
  initialHtml,
  autoFocus,
  bodyPlaceholder = 'Write here',
  minHeight = 160,
  onChange,
  onBlur,
  onFocusBody,
  onActive,
  onTrigger,
}: {
  ref: RefObject<NoteEditorHandle | null>;
  initialTitle?: string | null;
  initialText?: string;
  initialHtml?: string | null;
  autoFocus?: 'title' | 'body';
  bodyPlaceholder?: string;
  /** The least room the body takes, so there is somewhere to tap when it is empty. */
  minHeight?: number;
  onChange?: (v: NoteValue) => void;
  onBlur?: () => void;
  onFocusBody?: (focused: boolean) => void;
  onActive?: (a: Active) => void;
  onTrigger?: (t: EditorTrigger | null) => void;
}) {
  const { c, note } = useTheme();
  const body = useRef<EnrichedTextInputInstance | null>(null);
  const [title, setTitle] = useState(initialTitle ?? '');
  const now = useRef<NoteValue>({
    title: initialTitle ?? '',
    text: initialText ?? htmlToText(initialHtml ?? ''),
    html: initialHtml ?? null,
  });
  /** The body's HTML as the editor last reported it, formatted or not. */
  const reported = useRef<string | null>(null);
  // Read once: the editor keeps its own text after it is first shown. Engram's own pictures are
  // shown through the app's provider, which decrypts them (#65); what the note keeps is the file's
  // own address, so every way out of the editor moves them back.
  const [start] = useState(() => showPictures(initialHtml ?? textToHtml(initialText ?? ''), mediaUri));
  const back = useRef(start.back);
  const stored = (html: string) => movePictures(html, back.current);

  const emit = (patch: Partial<NoteValue>) => {
    now.current = { ...now.current, ...patch };
    onChange?.(now.current);
  };

  // The caret and the trigger it is in, if any. A trigger the person closed stays closed
  // until the caret leaves it.
  const caret = useRef(0);
  const shown = useRef<EditorTrigger | null>(null);
  const closed = useRef<number | null>(null);
  // The last / menu that was open, so a choice made in a sheet (which takes the keyboard away) still finds it.
  const lastSlash = useRef<Extract<EditorTrigger, { kind: 'slash' }> | null>(null);
  const check = () => {
    const text = now.current.text;
    const at = caret.current;
    const link = linkTrigger(text, at);
    const slash = link ? null : slashTrigger(text, at);
    let next: EditorTrigger | null = link ? { kind: 'link', ...link } : slash ? { kind: 'slash', ...slash } : null;
    if (next && closed.current === next.start) next = null;
    else if (!next || closed.current !== next.start) closed.current = null;
    if (next?.kind === 'slash') lastSlash.current = next;
    if (JSON.stringify(next) !== JSON.stringify(shown.current)) {
      shown.current = next;
      onTrigger?.(next);
    }
  };
  /** Swaps the words in [start, end) for `text` (never empty), keeping the formatting around it. */
  // The editor has no call to replace words, but setting a link over a range does, so the link is
  // set and taken off again.
  const swap = (start: number, end: number, text: string) => {
    const e = body.current;
    if (!e || !text) return;
    e.setLink(start, end, text, 'engram://text');
    e.removeLink(start, start + text.length);
    e.setSelection(start + text.length, start + text.length);
  };

  /** The note with this body, or with the one it already has. */
  const withBody = (html: string | null): NoteValue => (html === null ? now.current : { ...now.current, html: isFormatted(html) ? html : null, text: htmlToText(html) });

  useImperativeHandle(ref, () => ({
    value: async () => {
      const shownHtml = await whileOnScreen(() => body.current?.getHTML());
      // Without an answer, the last change the editor reported, read the same way.
      now.current = withBody(typeof shownHtml === 'string' ? stored(shownHtml) : reported.current);
      return now.current;
    },
    typed: () => withBody(reported.current),
    format: (kind) => {
      const e = body.current;
      if (!e) return;
      if (kind === 'bold') e.toggleBold();
      else if (kind === 'italic') e.toggleItalic();
      else if (kind === 'underline') e.toggleUnderline();
      else if (kind === 'strike') e.toggleStrikeThrough();
      else if (kind === 'heading') e.toggleH2();
      else if (kind === 'subheading') e.toggleH3();
      else if (kind === 'bullets') e.toggleUnorderedList();
      else if (kind === 'numbers') e.toggleOrderedList();
      else if (kind === 'checks') e.toggleCheckboxList(false);
      else if (kind === 'quote') e.toggleBlockQuote();
    },
    startLink: () => {
      const at = caret.current;
      swap(at, at, '[[');
    },
    chooseLink: (title) => {
      const t = shown.current;
      if (t?.kind !== 'link') return;
      swap(t.start, caret.current, `[[${title}]]`);
      shown.current = null;
      onTrigger?.(null);
    },
    dismiss: () => {
      if (shown.current) closed.current = shown.current.start;
      shown.current = null;
      onTrigger?.(null);
    },
    clearSlash: async (block) => {
      const t = shown.current?.kind === 'slash' ? shown.current : lastSlash.current;
      const e = body.current;
      lastSlash.current = null;
      if (!t || !e) return false;
      const slash = now.current.text.slice(t.start, t.end);
      if (!slash.startsWith('/')) return false;
      const k = occurrencesBefore(now.current.text, slash, t.start);
      let html: string | null = null;
      try {
        html = await e.getHTML();
      } catch {}
      const next = html ? replaceSlashInHtml(html, slash, k, block) : null;
      shown.current = null;
      onTrigger?.(null);
      if (!next) return false;
      e.setValue(next);
      e.setSelection(t.start, t.start);
      return true;
    },
    insertImage: (uri, width, height) => {
      const shownUri = mediaUri(uri);
      if (shownUri !== uri) back.current.set(shownUri, uri);
      body.current?.setImage(shownUri, width, height);
    },
    insertText: (text) => {
      const at = caret.current;
      swap(at, at, text);
    },
  }));

  const state = (s: OnChangeStateEvent) =>
    onActive?.({
      bold: s.bold.isActive,
      italic: s.italic.isActive,
      underline: s.underline.isActive,
      strike: s.strikeThrough.isActive,
      heading: s.h2.isActive,
      subheading: s.h3.isActive,
      bullets: s.unorderedList.isActive,
      numbers: s.orderedList.isActive,
      checks: s.checkboxList.isActive,
      quote: s.blockQuote.isActive,
    });

  return (
    <View style={{ gap: 8 }}>
      <TextInput
        value={title}
        onChangeText={(v) => {
          setTitle(v);
          emit({ title: v });
        }}
        onBlur={onBlur}
        onSubmitEditing={() => body.current?.focus()}
        autoFocus={autoFocus === 'title'}
        placeholder="Title"
        placeholderTextColor={c.faint}
        accessibilityLabel="Title"
        returnKeyType="next"
        submitBehavior="submit"
        multiline
        scrollEnabled={false}
        style={[styles.title, note.editorTitle, { color: c.ink }]}
        selectionColor={c.accent}
      />
      <EnrichedTextInput
        ref={body}
        defaultValue={start.html}
        autoFocus={autoFocus === 'body'}
        placeholder={bodyPlaceholder}
        placeholderTextColor={c.faint}
        cursorColor={c.accent}
        selectionColor={c.accent}
        scrollEnabled={false}
        onChangeText={(e) => {
          emit({ text: e.nativeEvent.value });
          check();
        }}
        onChangeSelection={(e) => {
          caret.current = e.nativeEvent.end;
          check();
        }}
        onChangeHtml={(e) => {
          const html = stored(e.nativeEvent.value);
          reported.current = html;
          emit({ html: isFormatted(html) ? html : null });
        }}
        onChangeState={(e) => state(e.nativeEvent)}
        onFocus={() => onFocusBody?.(true)}
        onBlur={() => {
          onFocusBody?.(false);
          onBlur?.();
          if (shown.current) {
            shown.current = null;
            onTrigger?.(null);
          }
        }}
        htmlStyle={{
          h2: { fontSize: 24, bold: true },
          h3: { fontSize: 19, bold: true },
          blockquote: { borderColor: c.line, borderWidth: 3, gapWidth: 14, color: c.soft },
          code: { color: c.ink, backgroundColor: c.surface },
          a: { color: c.accent, textDecorationLine: 'underline' },
          ul: { bulletColor: c.soft, bulletSize: 6, marginLeft: 20, gapWidth: 12 },
          ol: { markerColor: c.soft, marginLeft: 20, gapWidth: 12 },
          ulCheckbox: { boxColor: c.accent, boxSize: 22, marginLeft: 20, gapWidth: 12 },
        }}
        style={{ ...styles.body, ...note.editorBody, minHeight, color: c.ink }}
      />
    </View>
  );
}

const TOOLS: { kind: FormatKind; icon?: IconName; letter?: string; label: string }[] = [
  { kind: 'bold', icon: 'bold', label: 'Bold' },
  { kind: 'italic', icon: 'italic', label: 'Italic' },
  { kind: 'underline', icon: 'underline', label: 'Underline' },
  { kind: 'heading', icon: 'type', label: 'Heading' },
  { kind: 'subheading', letter: 'H3', label: 'Smaller heading' },
  { kind: 'checks', icon: 'check-square', label: 'Check list' },
  { kind: 'bullets', icon: 'list', label: 'Bulleted list' },
  { kind: 'numbers', letter: '1.', label: 'Numbered list' },
  { kind: 'quote', letter: '“', label: 'Quote' },
  { kind: 'strike', letter: 'S', label: 'Strike through' },
];

/** The row of formatting buttons that sits above the keyboard while the body is being edited. */
export type BlockKind = 'table' | 'picture' | 'link';

const BLOCKS: { kind: BlockKind; icon: IconName; label: string }[] = [
  { kind: 'link', icon: 'link', label: 'Link to a note' },
  { kind: 'table', icon: 'grid', label: 'Table' },
  { kind: 'picture', icon: 'image', label: 'Picture' },
];

export function FormatBar({ active, onFormat, onBlock }: { active: Active; onFormat: (kind: FormatKind) => void; onBlock?: (kind: BlockKind) => void }) {
  const { c } = useTheme();
  return (
    <View style={[styles.bar, { backgroundColor: c.bg, borderTopColor: c.rule }]}>
      <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tools}>
        {TOOLS.map((t) => {
          const on = !!active[t.kind];
          return (
            <Pressable
              key={t.kind}
              accessibilityRole="button"
              accessibilityLabel={t.label}
              accessibilityState={{ selected: on }}
              onPress={() => onFormat(t.kind)}
              style={({ pressed }) => [styles.tool, { backgroundColor: on ? c.ink : pressed ? c.surface : 'transparent' }]}>
              {t.icon ? (
                <Feather name={t.icon} size={20} color={on ? c.bg : c.ink} />
              ) : (
                <Text
                  style={[
                    type.labelStrong,
                    { color: on ? c.bg : c.ink, fontSize: 17, textDecorationLine: t.kind === 'strike' ? 'line-through' : 'none' },
                  ]}>
                  {t.letter}
                </Text>
              )}
            </Pressable>
          );
        })}
        {onBlock
          ? BLOCKS.map((b) => (
              <Pressable
                key={b.kind}
                accessibilityRole="button"
                accessibilityLabel={b.label}
                onPress={() => onBlock(b.kind)}
                style={({ pressed }) => [styles.tool, { backgroundColor: pressed ? c.surface : 'transparent' }]}>
                <Feather name={b.icon} size={20} color={c.ink} />
              </Pressable>
            ))
          : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { padding: 0 },
  body: { padding: 0 },
  bar: { borderTopWidth: 1 },
  tools: { paddingHorizontal: 8, paddingVertical: 4, gap: 2 },
  tool: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
