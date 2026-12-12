/**
 * The daily note (#58): one note a day, made from a template the first time
 * the day's note is opened, carrying yesterday's unticked check boxes. Pure
 * functions, tested in scripts/check.ts.
 */
import { checkItems } from './checks';

export const DAILY_ON_KEY = 'daily_note';
export const DAILY_TEMPLATE_KEY = 'daily_template';
/** meta key that holds the id of the daily note for a day, `daily:2026-12-12`. */
export const dailyKey = (day: string) => `daily:${day}`;

/** The template the daily note starts from when the person hasn't chosen one. */
export const DAILY_TEMPLATE = {
  name: 'Top three',
  html: '<html><h2>Top three</h2><ul data-type="checkbox"><li></li></ul><h2>Notes</h2><p></p></html>',
};

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');

/** The day a time falls on, on this phone's clock, as YYYY-MM-DD. */
export function dayOf(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** True for a real date written as YYYY-MM-DD. */
export function isDay(s: string | null | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return dayOf(dayStart(s)) === s;
}

/** Local midnight at the start of a day. */
export function dayStart(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** The day `n` days after (or before, when negative) a day. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return dayOf(new Date(y, m - 1, d + n).getTime());
}

/** The daily note's title: "Saturday 12 December". */
export function dailyTitle(day: string): string {
  const d = new Date(dayStart(day));
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** The date as the screen shows it: "Saturday, 12 December", with the year when it isn't this year's. */
export function dailyHeading(day: string, now: number = Date.now()): string {
  const d = new Date(dayStart(day));
  const year = d.getFullYear() !== new Date(now).getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
}

/** The words of every check box left unticked in a note. */
export function unticked(html: string | null | undefined): string[] {
  return checkItems(html)
    .filter((c) => !c.done)
    .map((c) => c.text);
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The heading the carried boxes sit under, so the screen and the note agree. */
export const CARRIED_HEADING = 'Carried from yesterday';

/**
 * A new day's note: the template, with yesterday's unticked boxes first
 * under their own heading.
 */
export function dailyHtml(template: string, carried: string[]): string {
  const inner = template.replace(/^\s*<html>/i, '').replace(/<\/html>\s*$/i, '');
  const unique = [...new Set(carried.map((c) => c.trim()).filter(Boolean))];
  const head = unique.length ? `<h2>${CARRIED_HEADING}</h2><ul data-type="checkbox">${unique.map((c) => `<li>${escape(c)}</li>`).join('')}</ul>` : '';
  return `<html>${head}${inner}</html>`;
}

/** The plain text of a template, for the note's body until the editor writes its own. */
export function htmlText(html: string): string {
  return html
    .replace(/<\/(h\d|p|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\n{2,}/g, '\n')
    .trim();
}
