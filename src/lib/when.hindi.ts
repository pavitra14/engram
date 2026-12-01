/**
 * Reminder times written in Hindi, in Devanagari or in Latin letters (Hinglish):
 * "kal subah 9 baje bank jaana hai", "कल शाम 6 बजे मीटिंग". Plain logic, no React Native.
 *
 * Same caution as the English reader (D43). "kal" means both yesterday and
 * tomorrow, so it counts as tomorrow only with a cue that the thing is still to
 * come (a clock time, or a verb like "jaana hai"), and never with a past cue
 * ("tha", "gaya"). A bare "aaj" or "subah" sets nothing.
 */
import type { When } from './when';

// JavaScript's \b does not work for Devanagari, so word edges are spelled out.
const L = '[\\p{L}\\p{M}\\p{N}]';
const BEFORE = `(?<!${L})`;
const AFTER = `(?!${L})`;
const word = (alts: string) => new RegExp(`${BEFORE}(?:${alts})${AFTER}`, 'iu');

const NUMBERS: [string, number][] = [
  ['ek|एक', 1], ['do|दो', 2], ['teen|तीन', 3], ['char|chaar|चार', 4], ['paanch|panch|पांच|पाँच', 5],
  ['chhe|chhah|chah|che|छह|छः|छे|छ', 6], ['saat|सात', 7], ['aath|आठ', 8], ['nau|नौ', 9], ['das|दस', 10],
  ['gyarah|gyaarah|ग्यारह', 11], ['barah|baarah|बारह', 12],
];
const NUM = `[0-9०-९]{1,3}|${NUMBERS.map(([w]) => w).join('|')}`;

function numberOf(s: string): number | null {
  const t = s.toLowerCase();
  if (/^[0-9०-९]+$/u.test(t)) return Number([...t].map((c) => (c >= '०' && c <= '९' ? String(c.charCodeAt(0) - 0x966) : c)).join(''));
  for (const [alts, n] of NUMBERS) if (new RegExp(`^(?:${alts})$`, 'iu').test(t)) return n;
  return null;
}

const DAYS: [string, number][] = [
  ['ravivar|itwar|रविवार|इतवार', 0], ['somvar|somwar|सोमवार', 1], ['mangalvar|mangalwar|मंगलवार', 2],
  ['budhvar|budhwar|बुधवार', 3], ['guruvar|guruwar|veervar|virvar|brihaspativar|गुरुवार|वीरवार|बृहस्पतिवार', 4],
  ['shukravar|shukrawar|शुक्रवार', 5], ['shanivar|shaniwar|शनिवार', 6],
];

// What "subah", "dopahar", "shaam" and "raat" mean on their own, and how they colour "6 baje".
const PERIODS: { re: RegExp; hour: number; shift: (n: number) => number }[] = [
  { re: word('subah|सुबह|savere|सवेरे'), hour: 8, shift: (n) => (n === 12 ? 0 : n) },
  { re: word('dopahar|dophar|दोपहर'), hour: 13, shift: (n) => (n === 12 ? 12 : n < 7 ? n + 12 : n) },
  { re: word('shaam|sham|शाम'), hour: 18, shift: (n) => (n < 12 ? n + 12 : n) },
  { re: word('raat|rat|रात'), hour: 21, shift: (n) => (n === 12 ? 0 : n >= 6 && n < 12 ? n + 12 : n) },
];

const PAST = word('tha|thi|the|gaya|gayi|gaye|kiya|kiye|hua|hui|huye|था|थी|थे|गया|गयी|गई|गये|गए|किया|हुआ|हुई');
const FUTURE = word('hai|hoga|hogi|hain|chahiye|karna|karni|jaana|jana|bhejna|lena|dena|milna|dekhna|aana|karo|jaao|है|होगा|होगी|चाहिए|करना|जाना|भेजना|लेना|देना|मिलना|देखना|आना|करो');

type Span = { start: number; end: number; text: string };
const spanOf = (m: RegExpMatchArray): Span => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, text: m[0] });
const phraseOf = (spans: Span[]): string => [...spans].sort((a, b) => a.start - b.start).map((s) => s.text).join(' ');

/** The reminder time a line of Hindi or Hinglish asks for, or null. */
export function parseHindiWhen(text: string, now: number): When | null {
  const base = new Date(now);
  const spans: Span[] = [];
  const at = (d: Date, h: number, m = 0) => {
    const out = new Date(d);
    out.setHours(h, m, 0, 0);
    return out.getTime();
  };

  // Part of the day, then "6 baje" or "6:30 baje".
  const period = PERIODS.find((p) => p.re.test(text));
  const periodMatch = period ? text.match(period.re) : null;
  const baje = text.match(new RegExp(`${BEFORE}(${NUM})(?::([0-9०-९]{2}))?\\s*(?:baje|बजे)${AFTER}`, 'iu'));
  let clock: { h: number; m: number } | null = null;
  if (baje) {
    const n = numberOf(baje[1]);
    const mins = baje[2] ? numberOf(baje[2]) ?? 0 : 0;
    if (n === null || n < 0 || n > 24 || mins > 59) return null;
    let h = n;
    if (period && n <= 12) h = period.shift(n);
    else if (!period && n >= 1 && n < 7) h = n + 12; // the next such hour in waking time, as "at 6" does in English
    clock = { h: h % 24, m: mins };
    spans.push(spanOf(baje));
  }
  if (periodMatch && (clock || /kal|कल|aaj|आज|parso|परसों|परसो/iu.test(text))) spans.push(spanOf(periodMatch));
  const when = (d: Date, fallback: number) => at(d, clock ? clock.h : fallback, clock ? clock.m : 0);
  const fallbackHour = period ? period.hour : 9;

  // "2 din mein", "3 ghante mein", "30 minute mein", "do hafte mein"
  const rel = text.match(new RegExp(`${BEFORE}(${NUM})\\s*(din|दिन|ghante|ghanta|घंटे|घंटा|minute|minat|मिनट|hafte|hafta|हफ्ते|हफ्ता|महीने|महीना|mahine|mahina)\\s*(?:mein|me|में|baad|बाद)${AFTER}`, 'iu'));
  if (rel) {
    const n = numberOf(rel[1]);
    if (n && n > 0 && n < 1000) {
      const unit = rel[2].toLowerCase();
      if (/^(ghant|घंट)/u.test(unit)) return { at: now + n * 3_600_000, phrase: rel[0] };
      if (/^(minute|minat|मिनट)/u.test(unit)) return { at: now + n * 60_000, phrase: rel[0] };
      const d = new Date(base);
      if (/^(din|दिन)/u.test(unit)) d.setDate(d.getDate() + n);
      else if (/^(haf|हफ)/u.test(unit)) d.setDate(d.getDate() + n * 7);
      else d.setMonth(d.getMonth() + n);
      return { at: when(d, 9), phrase: phraseOf([spanOf(rel), ...spans]) };
    }
  }

  // "kal", "aaj", "parso"
  const dayWord = text.match(word('kal|कल|aaj|आज|parso|parson|परसों|परसो'));
  if (dayWord) {
    const w = dayWord[0].toLowerCase();
    const d = new Date(base);
    if (/^(kal|कल)$/u.test(w) || /^(parso|parson|परसों|परसो)$/u.test(w)) {
      // Yesterday or tomorrow? Only a cue that it is still to come says tomorrow.
      if (PAST.test(text)) return null;
      if (!clock && !FUTURE.test(text)) return null;
      d.setDate(d.getDate() + (/^(kal|कल)$/u.test(w) ? 1 : 2));
    } else if (!clock) {
      return null; // a bare "aaj" says nothing about when
    }
    const t = when(d, fallbackHour);
    if (t <= now) return null;
    return { at: t, phrase: phraseOf([spanOf(dayWord), ...spans]) };
  }

  // "agle hafte", "agle mahine"
  const next = text.match(word('agle\\s+(?:hafte|hafta|mahine|mahina)|अगले\\s+(?:हफ्ते|हफ्ता|महीने|महीना)'));
  if (next) {
    const d = new Date(base);
    if (/haf|हफ/u.test(next[0])) d.setDate(d.getDate() + 7);
    else d.setMonth(d.getMonth() + 1);
    return { at: when(d, 9), phrase: phraseOf([spanOf(next), ...spans]) };
  }

  // A weekday: the next one, or today if the time named is still ahead.
  for (const [alts, idx] of DAYS) {
    const m = text.match(word(alts));
    if (!m) continue;
    const d = new Date(base);
    let ahead = (idx - d.getDay() + 7) % 7;
    if (ahead === 0) ahead = clock && when(d, 9) > now ? 0 : 7;
    d.setDate(d.getDate() + ahead);
    return { at: when(d, fallbackHour), phrase: phraseOf([spanOf(m), ...spans]) };
  }

  // A clock time said clearly ("6 baje"): today if still ahead, otherwise tomorrow.
  if (baje && clock) {
    const d = new Date(base);
    if (when(d, 9) <= now) d.setDate(d.getDate() + 1);
    return { at: when(d, 9), phrase: phraseOf(spans) };
  }
  return null;
}
