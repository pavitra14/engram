/**
 * The calm line under "Leave Engram?" (#61). Pure, so `npm run check` can test it.
 * Copy follows docs/DESIGN.md: plain words, sentence case, no exclamation marks,
 * no guilt and no streak pressure. Each line stays under 80 characters so the
 * dialog keeps to two lines on a phone.
 */

/** The lines to choose from. Easy to change; the check keeps each one short. */
export const EXIT_LINES: readonly string[] = [
  'Your thoughts are saved. Take a breath before the next thing.',
  'Everything you wrote is safe here.',
  'Pause for a moment. What’s one thing worth remembering from today?',
  'Done for now? Your notes will be here when you come back.',
];

/** The line that is true only on a day something was saved. */
export function savedTodayLine(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? 'You saved 1 thought today. It’s safe here.' : `You saved ${n} thoughts today. They’re safe here.`;
}

/** How many notes were made since local midnight, from what Today already has. */
export function savedToday(createdAt: readonly number[], now: number): number {
  const d = new Date(now);
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return createdAt.filter((t) => t >= midnight && t <= now).length;
}

/** One line for this time the dialog opens: any of the lines, or the personal one when it's true. `pick` is in [0, 1). */
export function exitLine(saved: number, pick: number = Math.random()): string {
  const personal = savedTodayLine(saved);
  const lines = personal ? [...EXIT_LINES, personal] : EXIT_LINES;
  const i = Math.min(lines.length - 1, Math.max(0, Math.floor(pick * lines.length)));
  return lines[i];
}
