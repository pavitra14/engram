import { IBMPlexSans_400Regular } from '@expo-google-fonts/ibm-plex-sans/400Regular';
import { IBMPlexSans_600SemiBold } from '@expo-google-fonts/ibm-plex-sans/600SemiBold';
import { SourceSans3_400Regular } from '@expo-google-fonts/source-sans-3/400Regular';
import { SourceSans3_600SemiBold } from '@expo-google-fonts/source-sans-3/600SemiBold';
import * as Font from 'expo-font';

/**
 * The typefaces a person can set their notes in (Settings, Appearance, "Note font").
 * Only notes follow this: list rows, to-do rows, the note editor and the share card.
 * Screen titles, Today's question and the tour stay in Newsreader.
 *
 * To add a font:
 *   1. `npx expo install @expo-google-fonts/<name>` and import only the two weights
 *      used, from their own folders (`/400Regular`, `/600SemiBold`), so the APK does
 *      not carry every weight.
 *   2. Add an entry to NOTE_FONTS below: its regular and strong family names, the
 *      files to load, and a `scale` so its body text looks the same size as Inter's
 *      (fonts with a smaller x-height need a scale above 1).
 *   3. Nothing else: Settings lists every entry, with a live preview.
 *
 * Fonts other than Inter and Newsreader (which `_layout.tsx` loads at launch) are
 * loaded when chosen, or when the picker in Settings is opened.
 */
export type NoteFontId = 'inter' | 'source-sans' | 'plex' | 'system' | 'newsreader';

/** One text style for notes. `fontFamily` is absent for the phone's own font. */
export type NoteText = {
  fontFamily?: string;
  fontWeight?: '400' | '600';
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
};

export type NoteType = {
  thought: NoteText;
  thoughtSmall: NoteText;
  thoughtLarge: NoteText;
  /** The title field of the note editor. */
  editorTitle: NoteText;
  /** The body of the note editor. */
  editorBody: { fontFamily?: string; fontSize: number };
};

export type NoteFont = {
  id: NoteFontId;
  label: string;
  /** One line under the name in Settings. */
  about: string;
  /** Files to load before use, keyed by family name. Empty when the font is always there. */
  files: Record<string, Font.FontSource>;
  type: NoteType;
};

/** Note styles for a plain sans. A sans reads best with no negative tracking and about 1.5 line height. */
function sans(regular: string | undefined, strong: string | undefined, scale = 1): NoteType {
  const s = (n: number) => Math.round(n * scale * 2) / 2;
  const reg = regular ? { fontFamily: regular } : { fontWeight: '400' as const };
  const str = strong ? { fontFamily: strong } : { fontWeight: '600' as const };
  return {
    thought: { ...reg, fontSize: s(19), lineHeight: s(28), letterSpacing: 0 },
    thoughtSmall: { ...reg, fontSize: s(17), lineHeight: s(25), letterSpacing: 0 },
    thoughtLarge: { ...reg, fontSize: s(23), lineHeight: s(34), letterSpacing: 0 },
    editorTitle: { ...str, fontSize: s(25), lineHeight: s(32), letterSpacing: -0.2 },
    editorBody: { ...(regular ? { fontFamily: regular } : {}), fontSize: s(18) },
  };
}

export const NOTE_FONTS: NoteFont[] = [
  {
    id: 'inter',
    label: 'Inter',
    about: 'Neutral and clear, like most note apps.',
    files: {},
    type: sans('Inter_400Regular', 'Inter_600SemiBold'),
  },
  {
    id: 'source-sans',
    label: 'Source Sans 3',
    about: 'Softer and a little narrower. Friendly for long notes.',
    files: { SourceSans3_400Regular, SourceSans3_600SemiBold },
    type: sans('SourceSans3_400Regular', 'SourceSans3_600SemiBold', 1.06),
  },
  {
    id: 'plex',
    label: 'IBM Plex Sans',
    about: 'A little more character. Clear at small sizes.',
    files: { IBMPlexSans_400Regular, IBMPlexSans_600SemiBold },
    type: sans('IBMPlexSans_400Regular', 'IBMPlexSans_600SemiBold'),
  },
  {
    id: 'system',
    label: 'Phone default',
    about: "Your phone's own font, usually Roboto.",
    files: {},
    type: sans(undefined, undefined),
  },
  {
    id: 'newsreader',
    label: 'Newsreader',
    about: 'A book serif. The original Engram look.',
    files: {},
    type: {
      thought: { fontFamily: 'Newsreader_400Regular', fontSize: 22, lineHeight: 30, letterSpacing: -0.1 },
      thoughtSmall: { fontFamily: 'Newsreader_400Regular', fontSize: 20, lineHeight: 27, letterSpacing: -0.1 },
      thoughtLarge: { fontFamily: 'Newsreader_400Regular', fontSize: 27, lineHeight: 36, letterSpacing: -0.3 },
      editorTitle: { fontFamily: 'Newsreader_500Medium', fontSize: 28, lineHeight: 34, letterSpacing: -0.4 },
      editorBody: { fontFamily: 'Newsreader_400Regular', fontSize: 19 },
    },
  },
];

export const DEFAULT_NOTE_FONT: NoteFontId = 'inter';

export function noteFont(id: string | null | undefined): NoteFont {
  return NOTE_FONTS.find((f) => f.id === id) ?? NOTE_FONTS.find((f) => f.id === DEFAULT_NOTE_FONT)!;
}

/** True once a font's files are ready to draw with. */
export function noteFontReady(f: NoteFont): boolean {
  return Object.keys(f.files).every((family) => Font.isLoaded(family));
}

/** Loads a font's files, if it has any that are not loaded yet. Never throws. */
export async function loadNoteFont(f: NoteFont): Promise<boolean> {
  if (noteFontReady(f)) return true;
  try {
    await Font.loadAsync(f.files);
    return true;
  } catch {
    return false;
  }
}
