/**
 * A note saves itself while it is written. This decides what is worth keeping, what
 * row it makes, and when it is written, and knows nothing about the phone, so
 * scripts/check.ts can test it. newnote.ts joins it to the database.
 */
import { splitQuick } from './capture.logic';
import { bodyPictures } from './pictures.logic';
import { firstUrl } from './text';

/** What is on the new-note screen. `tables` is the JSON a note keeps, or null for none. */
export type Draft = { title: string; text: string; html: string | null; tables: string | null };

/** The part of a note's row that its words decide. */
export type NoteWords = { kind: 'text' | 'link'; title: string | null; body: string; body_html: string | null; url: string | null; tables: string | null };

// The editor may space an outline its own way, and marks empty lines with a character nobody sees.
const squash = (s: string) => s.replace(/[\s\u200B\uFEFF]+/g, ' ').trim();

export const isEmpty = (d: Draft): boolean => !squash(d.title) && !squash(d.text) && !d.tables && bodyPictures(d.html).length === 0;

/** Whether a note still says only what it opened with: nothing, a template, an event's name. */
export const isUntouched = (d: Draft, start: Pick<Draft, 'title' | 'text'>): boolean =>
  squash(d.title) === squash(start.title) && squash(d.text) === squash(start.text) && !d.tables && bodyPictures(d.html).length === 0;

/** An untitled note of plain words, which is kept the way a line from the capture bar is. */
export const isPlainLine = (d: Draft, forEvent: boolean): boolean => !d.title.trim() && !d.html && !d.tables && !forEvent;

/** The words of the row a note makes. It is worked out from the whole note each time, as an address may come late. */
export function noteWords(d: Draft, forEvent = false): NoteWords {
  const title = d.title.trim();
  const body = d.text.trim();
  const url = firstUrl(body) ?? firstUrl(title);
  if (isPlainLine(d, forEvent)) {
    // Only a web address: a link, with nothing else. Otherwise the first line is the title.
    if (url && body.replace(url, '').trim().length < 3) return { kind: 'link', title: null, body: '', body_html: null, url, tables: null };
    return { kind: url ? 'link' : 'text', ...splitQuick(body), body_html: null, url, tables: null };
  }
  return { kind: url ? 'link' : 'text', title: title || null, body, body_html: d.html, url, tables: d.tables };
}

/** Saved this long after the last change... */
export const QUIET_MS = 150;
/** ...and at least this often while someone types on without a pause. */
export const LONGEST_MS = 300;
/** A save that took long is followed by a rest this many times as long, so a very long note on a slow phone stays smooth to type in. */
const REST = 4;
const LONGEST_REST_MS = 3000;

/**
 * Writes one draft over and over to the same place. Writes never overlap: one asked for
 * while another is under way waits for it, then reads the draft afresh, so Save, back and
 * leaving the app at the same moment end in one note with the latest words.
 */
export class DraftSaver<T> {
  private queue: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private since: number | null = null;
  /** A timed save is in the queue and has not read the draft yet, so it will pick up whatever is typed until then. */
  private due = false;
  private took = 0;
  private stopped = false;

  constructor(
    /** Called for the saves made while typing, so it should answer at once. */
    private readonly read: () => T | Promise<T>,
    /** Puts the draft away, or takes it back out if there is nothing left to keep. Throws if it can't. */
    private readonly write: (draft: T) => Promise<void>,
    private readonly quiet = QUIET_MS,
    private readonly longest = LONGEST_MS,
  ) {}

  /** Something was typed: write it once there is a pause. */
  changed(): void {
    if (this.stopped) return;
    const now = Date.now();
    this.since ??= now;
    const rest = Math.min(this.took * REST, LONGEST_REST_MS);
    this.wait(Math.min(Math.max(this.quiet, rest), Math.max(0, this.since + Math.max(this.longest, rest) - now)));
  }

  /** Writes now. Rejects if the draft could not be written; the next change or `save` tries again. */
  save(read: () => T | Promise<T> = this.read): Promise<void> {
    this.wait(null);
    const run = this.queue.then(async () => {
      this.since = null;
      this.due = false;
      const draft = await read();
      const from = Date.now();
      await this.write(draft);
      this.took = Date.now() - from;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  /** Nothing more is written unless `save` is called. */
  stop(): void {
    this.stopped = true;
    this.wait(null);
  }

  private wait(ms: number | null): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = ms === null ? null : setTimeout(() => this.timed(), ms);
  }

  private timed(): void {
    this.timer = null;
    if (this.due) return;
    const run = this.save();
    this.due = true;
    void run.catch(() => {});
  }
}
