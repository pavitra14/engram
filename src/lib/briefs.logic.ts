/**
 * The evening nudge's timing and words (issue #25). Plain logic, no React Native,
 * so the Node tests run it. Scheduling is in briefs.ts.
 */

/** Evening times on offer, in hours (18.5 is 6:30 pm). The suggested one is 18.5. */
export const EVENINGS = [18, 18.5, 19, 20, 21, 22];
export const SUGGESTED_EVENING = 18.5;
/** How many evenings are scheduled ahead. If Engram is not opened for this long, the nudges stop by themselves. */
export const NUDGE_DAYS = 7;

/** "6 pm", "6:30 pm". */
export function timeLabel(h: number): string {
  const whole = Math.floor(h);
  const mins = Math.round((h - whole) * 60);
  const h12 = whole % 12 === 0 ? 12 : whole % 12;
  return `${h12}${mins ? `:${String(mins).padStart(2, '0')}` : ''} ${whole < 12 ? 'am' : 'pm'}`;
}

/** The next time of day `h` (hours, may be fractional) after `now`, at least a minute ahead. */
export function nextAt(h: number, now: number): number {
  const d = new Date(now);
  d.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0);
  if (d.getTime() <= now + 60_000) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** The next `days` evenings at time `h`, one per day, starting with the soonest. */
export function nextEvenings(h: number, now: number, days = NUDGE_DAYS): number[] {
  const first = new Date(nextAt(h, now));
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(first);
    d.setDate(first.getDate() + i);
    return d.getTime();
  });
}

/** Warm, short, never guilt-tripping. One a day, turned over by date. */
export const IDEA_PROMPTS = [
  'Anything on your mind? Jot it down.',
  'Had an idea today? Catch it before it slips away.',
  'One thing from today worth keeping?',
  'Something you want to remember tomorrow?',
  'A thought, a link, a plan? Put it somewhere safe.',
];

const dayIndex = (ts: number) => {
  const d = new Date(ts);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
};

/**
 * The nudge for one evening. With notes saved that day it is the wrap-up ("You saved 3
 * things today"), which opens Today; otherwise a prompt to write, which opens a new note.
 * Only the soonest evening can know its saves; later ones assume none until Engram is opened again.
 */
export function eveningNudge(saved: number, at: number): { title: string; body: string; open: string } {
  if (saved > 0) return { title: 'Before the day ends', body: `You saved ${saved} ${saved === 1 ? 'thing' : 'things'} today. Any to-dos in them?`, open: '/' };
  return { title: 'Before the day ends', body: IDEA_PROMPTS[dayIndex(at) % IDEA_PROMPTS.length], open: '/compose' };
}
