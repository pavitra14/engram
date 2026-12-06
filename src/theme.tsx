import { useDb } from '@/db/provider';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, AppState } from 'react-native';

import * as repo from '@/db/repo';
import type { ThoughtKind } from '@/db/types';
import {
  ACCENTS,
  type AccentName,
  type AppearanceSetting,
  DEFAULT_NIGHT_THEME,
  type Palette,
  paletteFor,
  parseAppearance,
  parseNightTheme,
  resolveTheme,
  THEMES,
  type ThemeDef,
  type ThemeId,
} from '@/lib/themes';
import { DEFAULT_NOTE_FONT, loadNoteFont, noteFont as fontById, noteFontReady, type NoteFontId, type NoteType } from '@/lib/noteFonts';

export { ACCENT_NAMES, ACCENTS, type AccentName, type AppearanceSetting, type Palette, parseAppearance, THEMES, type ThemeDef, type ThemeId } from '@/lib/themes';

export const font = {
  serif: 'Newsreader_400Regular',
  serifMedium: 'Newsreader_500Medium',
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
} as const;

export const type = {
  display: { fontFamily: font.serifMedium, fontSize: 38, lineHeight: 44, letterSpacing: -0.8 },
  title: { fontFamily: font.serifMedium, fontSize: 28, lineHeight: 34, letterSpacing: -0.4 },
  thought: { fontFamily: font.serif, fontSize: 22, lineHeight: 30, letterSpacing: -0.1 },
  thoughtSmall: { fontFamily: font.serif, fontSize: 20, lineHeight: 27, letterSpacing: -0.1 },
  thoughtLarge: { fontFamily: font.serif, fontSize: 27, lineHeight: 36, letterSpacing: -0.3 },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 22 },
  bodyStrong: { fontFamily: font.medium, fontSize: 16, lineHeight: 22 },
  label: { fontFamily: font.medium, fontSize: 15, lineHeight: 20 },
  labelStrong: { fontFamily: font.semibold, fontSize: 15, lineHeight: 20 },
  small: { fontFamily: font.regular, fontSize: 14, lineHeight: 20 },
  smallStrong: { fontFamily: font.medium, fontSize: 14, lineHeight: 20 },
  meta: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
} as const;

export const space = { xs: 6, sm: 8, md: 16, lg: 24, xl: 36 } as const;

export const kindLabel: Record<ThoughtKind, string> = {
  text: 'Note',
  voice: 'Voice',
  link: 'Link',
  image: 'Image',
  video: 'Video',
  file: 'File',
};
export const KINDS: ThoughtKind[] = ['text', 'voice', 'link', 'image', 'video', 'file'];

type ThemeValue = {
  c: Palette;
  dark: boolean;
  /** The theme in use right now (the night theme while following a phone in dark mode). */
  theme: ThemeDef;
  appearance: AppearanceSetting;
  /** The dark theme used when following the phone at night. */
  night: ThemeId;
  setNight: (t: ThemeId) => void;
  setAppearance: (a: AppearanceSetting) => void;
  accent: AccentName;
  setAccent: (a: AccentName) => void;
  /** Type styles for the person's notes, in the font they chose. */
  note: NoteType;
  noteFont: NoteFontId;
  setNoteFont: (f: NoteFontId) => void;
};

const ThemeContext = createContext<ThemeValue>({
  c: THEMES[0].palette,
  dark: false,
  theme: THEMES[0],
  appearance: 'system',
  night: DEFAULT_NIGHT_THEME,
  setNight: () => {},
  setAppearance: () => {},
  accent: 'cobalt',
  setAccent: () => {},
  note: fontById(DEFAULT_NOTE_FONT).type,
  noteFont: DEFAULT_NOTE_FONT,
  setNoteFont: () => {},
});

/**
 * The phone's light/dark setting, read fresh.
 *
 * React Native caches the colour scheme in JS and only updates it from a
 * change event. If the setting changes while the app has no activity (after
 * leaving through the share sheet, say), no event arrives and the cache goes
 * stale. Resetting the override makes React Native re-read the real value.
 */
function readSystemScheme(): 'light' | 'dark' {
  Appearance.setColorScheme('unspecified');
  return Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const db = useDb();
  const [system, setSystem] = useState<'light' | 'dark'>(readSystemScheme);
  const [appearance, setState] = useState<AppearanceSetting>('system');
  const [accent, setAccentState] = useState<AccentName>('cobalt');
  const [night, setNightState] = useState<ThemeId>(DEFAULT_NIGHT_THEME);
  const [noteFont, setNoteFontState] = useState<NoteFontId>(DEFAULT_NOTE_FONT);
  // The font notes are drawn in right now: the chosen one once its files are loaded.
  const [drawn, setDrawn] = useState<NoteFontId>(DEFAULT_NOTE_FONT);

  useEffect(() => {
    const scheme = Appearance.addChangeListener((p) => setSystem(p.colorScheme === 'dark' ? 'dark' : 'light'));
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') setSystem(readSystemScheme());
    });
    return () => {
      scheme.remove();
      app.remove();
    };
  }, []);

  useEffect(() => {
    repo.getMeta(db, 'appearance').then((v) => setState(parseAppearance(v)));
    repo.getMeta(db, 'night_theme').then((v) => setNightState(parseNightTheme(v)));
    repo.getMeta(db, 'accent').then((v) => {
      if (v && v in ACCENTS) setAccentState(v as AccentName);
    });
    repo.getMeta(db, 'note_font').then((v) => {
      if (v) setNoteFontState(fontById(v).id);
    });
  }, [db]);

  const setAccent = useCallback(
    (a: AccentName) => {
      setAccentState(a);
      repo.setMeta(db, 'accent', a).catch(() => {});
    },
    [db],
  );

  // A font not bundled with the first screen is loaded before notes switch to it,
  // so they never flash in the phone's fallback font.
  useEffect(() => {
    const f = fontById(noteFont);
    let live = true;
    void loadNoteFont(f).then((ok) => {
      if (live) setDrawn(ok && noteFontReady(f) ? f.id : DEFAULT_NOTE_FONT);
    });
    return () => {
      live = false;
    };
  }, [noteFont]);

  const setNoteFont = useCallback(
    (f: NoteFontId) => {
      setNoteFontState(f);
      repo.setMeta(db, 'note_font', f).catch(() => {});
    },
    [db],
  );

  const setNight = useCallback(
    (t: ThemeId) => {
      setNightState(t);
      repo.setMeta(db, 'night_theme', t).catch(() => {});
    },
    [db],
  );

  const setAppearance = useCallback(
    (a: AppearanceSetting) => {
      setState(a);
      repo.setMeta(db, 'appearance', a).catch(() => {});
    },
    [db],
  );

  const value = useMemo<ThemeValue>(() => {
    const theme = resolveTheme(appearance, system === 'dark', night);
    return {
      c: paletteFor(theme, accent),
      dark: theme.dark,
      theme,
      appearance,
      night,
      setNight,
      setAppearance,
      accent,
      setAccent,
      note: fontById(drawn).type,
      noteFont,
      setNoteFont,
    };
  }, [appearance, system, night, setNight, setAppearance, accent, setAccent, noteFont, setNoteFont, drawn]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}
