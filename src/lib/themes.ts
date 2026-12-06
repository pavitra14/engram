/**
 * Engram's themes. Plain data and logic, no React Native, so the Node tests can
 * check every theme's contrast.
 *
 * To add a theme, add one entry to THEMES with `makeTheme`: its id, name, whether
 * it is dark, its base colours and the lightness and chroma of its group colours.
 * Settings lists every entry with a preview; `npm run check` fails if its text,
 * soft text or any accent falls below the contrast DESIGN.md asks for.
 */

export type Palette = {
  bg: string;
  bgClear: string;
  surface: string;
  ink: string;
  soft: string;
  faint: string;
  line: string;
  rule: string;
  accent: string;
  onAccent: string;
  onInk: string;
  danger: string;
  highlight: string;
  scrim: string;
  groupFill: string[];
  groupLine: string[];
  groupText: string;
  connector: string;
};

export type ThemeId = 'light' | 'sepia' | 'contrast' | 'dark' | 'black' | 'midnight';

export type ThemeDef = {
  id: ThemeId;
  label: string;
  /** One line in Settings. */
  about: string;
  dark: boolean;
  palette: Palette;
};

/** What the person chose: follow the phone, or one theme always. */
export type AppearanceSetting = 'system' | ThemeId;

/**
 * Accent colours the person can choose. Each has a value for light themes and one
 * for dark themes, picked to keep text contrast: white on the light one, black on the other.
 * The second colour of each pair is the soft highlight behind selected things.
 */
export const ACCENTS = {
  cobalt: { label: 'Cobalt', light: ['#1F3FBF', '#C7DEFF'], dark: ['#8FA6FF', '#233971'] },
  forest: { label: 'Forest', light: ['#1E6B3A', '#CDEBD5'], dark: ['#7FD49B', '#17422A'] },
  teal: { label: 'Teal', light: ['#0F6B73', '#C9EBEE'], dark: ['#7FD3DB', '#0E4347'] },
  plum: { label: 'Plum', light: ['#7A2E8E', '#EBD3F3'], dark: ['#D7A3F0', '#46205A'] },
  rust: { label: 'Rust', light: ['#A63D1F', '#FBD9CC'], dark: ['#FFAB8F', '#5A2413'] },
} as const;
export type AccentName = keyof typeof ACCENTS;
export const ACCENT_NAMES = Object.keys(ACCENTS) as AccentName[];

// --- colour maths ---

/** An oklch colour as #rrggbb, clamped into sRGB. React Native styles do not accept oklch(). */
export function oklchToHex(l: number, c: number, hDeg: number): string {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return (
    '#' +
    lin
      .map((v) => {
        const x = Math.min(1, Math.max(0, v));
        const g = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
        return Math.round(g * 255)
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
      .toUpperCase()
  );
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1, 7), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** WCAG contrast ratio between two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The eight group hues, in the order groups take them (DESIGN.md). */
export const GROUP_HUES = [75, 285, 185, 20, 140, 240, 330, 105];

type Base = Omit<Palette, 'accent' | 'highlight' | 'onAccent' | 'groupFill' | 'groupLine' | 'bgClear'>;

/** Builds a theme from its base colours and the lightness and chroma of its group fills and borders. */
export function makeTheme(t: {
  id: ThemeId;
  label: string;
  about: string;
  dark: boolean;
  base: Base;
  groups: { fill: [number, number]; line: [number, number] };
}): ThemeDef {
  const [accent, highlight] = ACCENTS.cobalt[t.dark ? 'dark' : 'light'];
  const n = parseInt(t.base.bg.slice(1), 16);
  return {
    id: t.id,
    label: t.label,
    about: t.about,
    dark: t.dark,
    palette: {
      ...t.base,
      bgClear: `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},0)`,
      accent,
      highlight,
      onAccent: t.dark ? '#000000' : '#FFFFFF',
      groupFill: GROUP_HUES.map((h) => oklchToHex(t.groups.fill[0], t.groups.fill[1], h)),
      groupLine: GROUP_HUES.map((h) => oklchToHex(t.groups.line[0], t.groups.line[1], h)),
    },
  };
}

// --- the themes ---

const lightDef: ThemeDef = {
  id: 'light',
  label: 'Light',
  about: 'Cool paper and ink. The Engram look.',
  dark: false,
  palette: {
    bg: '#F3F4F1',
    bgClear: 'rgba(243,244,241,0)',
    surface: '#FFFFFF',
    ink: '#15171A',
    soft: '#5A5F66',
    faint: '#7A8088',
    line: '#D5D8D2',
    rule: '#DADDD6',
    accent: '#1F3FBF',
    onAccent: '#FFFFFF',
    onInk: '#FFFFFF',
    danger: '#B3261E',
    highlight: '#C7DEFF',
    scrim: 'rgba(21,23,26,0.45)',
    groupFill: ['#F8E5CB', '#E4E5FF', '#CBF1EB', '#FFDEDD', '#DAEFD6', '#D1ECFF', '#F8DFF5', '#EBEACC'],
    groupLine: ['#C69D63', '#9E9DDB', '#5BB7AC', '#D78E8D', '#86B37D', '#6EACD7', '#C590C0', '#ADA864'],
    groupText: '#3F444B',
    connector: '#9EA39B',
  },
};

const blackDef: ThemeDef = {
  id: 'black',
  label: 'Black',
  about: 'True black. Saves power on AMOLED screens.',
  dark: true,
  palette: {
    bg: '#000000',
    bgClear: 'rgba(0,0,0,0)',
    surface: '#111312',
    ink: '#E8EAE4',
    soft: '#A3A8A0',
    faint: '#7E847C',
    line: '#2A2D2B',
    rule: '#1F2220',
    accent: '#8FA6FF',
    onAccent: '#000000',
    onInk: '#000000',
    danger: '#F2B8B5',
    highlight: '#233971',
    scrim: 'rgba(0,0,0,0.6)',
    groupFill: ['#2F1E02', '#1F1E38', '#002925', '#361717', '#14270F', '#062437', '#2F182D', '#252302'],
    groupLine: ['#876125', '#64619B', '#087970', '#965253', '#4C7643', '#316F97', '#865582', '#716C26'],
    groupText: '#C9CEC6',
    connector: '#4A4E4B',
  },
};

export const THEMES: ThemeDef[] = [
  lightDef,
  makeTheme({
    id: 'sepia',
    label: 'Sepia',
    about: 'Warm paper. Easy on the eyes for long reading.',
    dark: false,
    base: {
      bg: '#F4ECDC',
      surface: '#FBF7EE',
      ink: '#2B2118',
      soft: '#64533F',
      faint: '#857360',
      line: '#DCCFB6',
      rule: '#E4D9C3',
      onInk: '#FBF7EE',
      danger: '#A32A1C',
      scrim: 'rgba(43,33,24,0.45)',
      groupText: '#4A3F33',
      connector: '#A8997F',
    },
    groups: { fill: [0.91, 0.045], line: [0.68, 0.09] },
  }),
  makeTheme({
    id: 'contrast',
    label: 'High contrast',
    about: 'Black on white with strong lines. The clearest to read.',
    dark: false,
    base: {
      bg: '#FFFFFF',
      surface: '#F2F2F2',
      ink: '#000000',
      soft: '#2E2E2E',
      faint: '#555555',
      line: '#767676',
      rule: '#9E9E9E',
      onInk: '#FFFFFF',
      danger: '#9B1C14',
      scrim: 'rgba(0,0,0,0.55)',
      groupText: '#000000',
      connector: '#555555',
    },
    groups: { fill: [0.93, 0.05], line: [0.45, 0.12] },
  }),
  makeTheme({
    id: 'dark',
    label: 'Dark',
    about: 'Soft graphite. Calmer than black on most screens.',
    dark: true,
    base: {
      bg: '#17181A',
      surface: '#222326',
      ink: '#E6E7E3',
      soft: '#A6AAA4',
      faint: '#81867F',
      line: '#36383C',
      rule: '#2B2D30',
      onInk: '#17181A',
      danger: '#F2B8B5',
      scrim: 'rgba(0,0,0,0.55)',
      groupText: '#CDD1CA',
      connector: '#575B5E',
    },
    groups: { fill: [0.3, 0.05], line: [0.55, 0.09] },
  }),
  blackDef,
  makeTheme({
    id: 'midnight',
    label: 'Midnight',
    about: 'Deep blue for late-night notes.',
    dark: true,
    base: {
      bg: '#0E1626',
      surface: '#172138',
      ink: '#E4E9F5',
      soft: '#A6B1C9',
      faint: '#7F8BA5',
      line: '#2A3754',
      rule: '#1E2A44',
      onInk: '#0E1626',
      danger: '#F2B8B5',
      scrim: 'rgba(4,8,18,0.6)',
      groupText: '#C9D1E3',
      connector: '#4B5979',
    },
    groups: { fill: [0.29, 0.05], line: [0.56, 0.09] },
  }),
];

export const DARK_THEMES = THEMES.filter((t) => t.dark);
export const DEFAULT_NIGHT_THEME: ThemeId = 'black';

export const themeById = (id: string | null | undefined): ThemeDef | undefined => THEMES.find((t) => t.id === id);

/** A stored appearance, read safely: an unknown value means following the phone. */
export const parseAppearance = (v: string | null | undefined): AppearanceSetting => (themeById(v) ? (v as ThemeId) : 'system');

/** The dark theme used when following the phone at night. Only dark themes qualify. */
export const parseNightTheme = (v: string | null | undefined): ThemeId => (themeById(v)?.dark ? (v as ThemeId) : DEFAULT_NIGHT_THEME);

/** The theme in use for a setting, the phone's light or dark mode, and the chosen night theme. */
export function resolveTheme(appearance: AppearanceSetting, systemDark: boolean, night: ThemeId = DEFAULT_NIGHT_THEME): ThemeDef {
  if (appearance !== 'system') return themeById(appearance) ?? lightDef;
  return systemDark ? (themeById(night) ?? blackDef) : lightDef;
}

/** The palette for a theme with the person's accent colour. */
export function paletteFor(theme: ThemeDef, accent: AccentName): Palette {
  if (accent === 'cobalt' && (theme.id === 'light' || theme.id === 'black')) return theme.palette;
  const [main, highlight] = ACCENTS[accent][theme.dark ? 'dark' : 'light'];
  return { ...theme.palette, accent: main, highlight };
}
