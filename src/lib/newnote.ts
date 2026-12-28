/**
 * The note being written on the new-note screen (`compose.tsx`). It is an ordinary note
 * from its first saved word: one row with one id, written again as it changes, in the same
 * encrypted database as every other note. There is no draft anywhere else.
 */
import { randomUUID } from 'expo-crypto';

import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import type { NewThought } from '@/db/types';
import { count, M } from '@/lib/usage';

import { dataChanged } from './bus';
import { captureNotebook, deleteForever, noticeRepeat, readMarks, relink, removeThought } from './capture';
import { type Draft, DraftSaver, isEmpty, isPlainLine, isUntouched, noteWords, type NoteWords } from './newnote.logic';
import { decisionRecall } from './recall';
import { addTodo, canNotify, removeTodo } from './reminders';
import { dueLabel } from './text';
import { showToast } from './toast';
import { translateLater } from './translate';
import { parseWhen } from './when';

export type NoteStart = { title: string; text: string; decision?: boolean };
type FromEvent = Pick<NewThought, 'event_id' | 'event_title' | 'event_at'>;

export class NewNote {
  readonly id = randomUUID();
  /** The row as this screen last wrote it, or null while there is none. */
  private row: NoteWords | null = null;
  private plain = false;
  /** Set by the Save button, which keeps a template or an event's name as it is. */
  private asIs = false;
  /** The words that links, tags and the reminder were last worked out from. */
  private settled: string | null = null;
  /** The line the reminder was last read from, and when it is for. */
  private remindLine: string | null = null;
  private remindAt: number | null = null;
  private shown = false;
  /** The screen is closing. Only then does an emptied note go: until then its words may be about to be pasted back. */
  private leaving = false;
  private over = false;
  private after: Promise<void> = Promise.resolve();
  private read: () => Promise<Draft> = async () => this.typed();
  private typed: () => Draft = () => ({ title: this.start.title, text: this.start.text, html: null, tables: null });
  private readonly saver: DraftSaver<Draft>;

  constructor(
    private readonly db: Db,
    private start: NoteStart,
    private readonly event: FromEvent | null,
  ) {
    this.saver = new DraftSaver(() => this.typed(), (d) => this.write(d));
  }

  /**
   * Where the note is read from: the editor on the screen. `typed` is what the editor last
   * reported, for the saves made while typing; `read` asks the editor itself.
   */
  readFrom(typed: () => Draft, read: () => Promise<Draft>): void {
    this.typed = typed;
    this.read = read;
  }

  /** A template was chosen: the note now starts from its outline. */
  startFrom(start: NoteStart): void {
    this.start = start;
  }

  changed(): void {
    this.saver.changed();
  }

  /** Engram went behind another app, which is when Android may close it: save, then link. */
  async away(): Promise<void> {
    if (this.over) return;
    await this.saver.save(this.read);
    await this.finish(false);
  }

  /**
   * Saves before the screen closes. Gives whether there is a note, and rejects if it could
   * not be saved. `asIs` keeps an outline nobody filled in, which only the Save button asks for.
   */
  async save(asIs: boolean): Promise<boolean> {
    this.asIs = asIs;
    this.leaving = true;
    try {
      await this.saver.save(this.read);
    } finally {
      this.leaving = false;
    }
    return this.row !== null;
  }

  /** The screen has closed on a saved note. Links are worked out without anyone waiting for them. */
  done(how: 'saved' | 'left'): void {
    this.over = true;
    this.saver.stop();
    if (!this.row) return;
    dataChanged(this.shown ? undefined : this.id);
    this.shown = true;
    const finished = this.finish(true);
    // Deleting waits for the links and the reminder, so that none is made for a note in the trash.
    if (how === 'left' && !this.start.decision) showToast('Note saved.', 'Delete', () => void finished.then(() => this.trash()));
  }

  /** The person chose to leave without a note that could not be saved. */
  drop(): void {
    this.over = true;
    this.saver.stop();
    if (this.row) void this.finish(false);
  }

  /** The screen went away by itself (a link opened in its place): save what it last held. */
  closed(last: Draft): void {
    this.saver.stop();
    if (this.over) return;
    this.over = true;
    this.leaving = true;
    void this.saver
      .save(() => last)
      .then(() => this.finish(false))
      .catch((e) => console.log('engram: a new note was not saved', e instanceof Error ? e.message : String(e)));
  }

  private async write(d: Draft): Promise<void> {
    if (isEmpty(d) || (!this.asIs && isUntouched(d, this.start))) {
      // Everything was taken back out, so there is no note after all.
      if (this.row && this.leaving) await this.takeBack();
      return;
    }
    const words = noteWords(d, !!this.event);
    this.plain = isPlainLine(d, !!this.event);
    if (JSON.stringify(words) === JSON.stringify(this.row)) return;
    const recall = this.start.decision ? decisionRecall() : null;
    await repo.putNewNote(
      this.db,
      {
        id: this.id,
        ...words,
        ...this.event,
        // A decision comes back in three months to ask how it turned out.
        ...(recall ? { recall_step: recall.step, recall_at: recall.at } : {}),
        notebook_id: captureNotebook(),
      },
      this.row,
    );
    this.row = words;
  }

  private async takeBack(): Promise<void> {
    await this.after;
    const t = await repo.getThought(this.db, this.id);
    if (t) await deleteForever(this.db, t);
    this.row = null;
    this.settled = null;
    this.remindLine = null;
    this.remindAt = null;
    this.shown = false;
  }

  private async trash(): Promise<void> {
    const t = await repo.getThought(this.db, this.id);
    if (t) await removeThought(this.db, t);
  }

  /** What follows from a note's words: tags, links, a reminder. The note is already saved, so a fault here loses nothing. */
  private async finish(leaving: boolean): Promise<void> {
    this.after = this.after.then(() => this.link()).catch((e) => console.log('engram: a new note was not linked', e instanceof Error ? e.message : String(e)));
    await this.after;
    if (!this.row) return;
    try {
      await this.remind(leaving);
      if (!leaving) return;
      count(M.titledNote);
      if (this.start.decision) showToast('Engram will ask how this turned out in three months.');
      const t = await repo.getThought(this.db, this.id);
      if (t) await noticeRepeat(this.db, t);
    } catch (e) {
      console.log('engram: a new note was not finished', e instanceof Error ? e.message : String(e));
    }
  }

  private async link(): Promise<void> {
    const words = JSON.stringify(this.row);
    if (!this.row || words === this.settled) return;
    await readMarks(this.db, this.id, this.row.title, this.row.body);
    await relink(this.db, this.id);
    this.settled = words;
    dataChanged(this.shown ? undefined : this.id);
    this.shown = true;
    translateLater(this.db, this.id);
  }

  /** "Call the bank Friday 10am", as from the capture bar. It follows the words if they change later. */
  private async remind(leaving: boolean): Promise<void> {
    const line = this.plain && this.row ? (this.row.title ?? this.row.body) : null;
    // Read once per wording: "in 20 minutes" counts from when it was written.
    if (line !== this.remindLine) {
      const on = line !== null && (await repo.getMeta(this.db, 'plain_reminders')) !== 'off';
      const found = on ? parseWhen(line) : null;
      // Behind another app there is nobody to answer Android's question about notifications.
      if (found && !leaving && !(await canNotify())) return;
      const t = await repo.getThought(this.db, this.id);
      if (!t) return;
      if (found) {
        await addTodo(this.db, t, found.at, null);
        if (this.remindAt === null) count(M.reminderSet);
      } else if (this.remindAt !== null) {
        await removeTodo(this.db, t);
      }
      this.remindLine = line;
      this.remindAt = found?.at ?? null;
    }
    if (leaving && this.remindAt !== null) {
      const t = await repo.getThought(this.db, this.id);
      if (t) showToast(`Reminder set: ${dueLabel(this.remindAt).toLowerCase()}`, 'Undo', () => void removeTodo(this.db, t));
    }
  }
}
