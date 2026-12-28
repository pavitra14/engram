/**
 * A note that is already saved and open on its own screen (`thought/[id].tsx`). Its words are
 * written as they are typed, in the same encrypted database as every other note (D83). Links,
 * tags and notes that name it follow when the edit is over: leaving the field, the screen or Engram.
 */
import type { Db } from '@/db/db';
import * as repo from '@/db/repo';

import { rowWords, settleNote } from './capture';
import { DraftSaver } from './newnote.logic';

type Written = { title: string; text: string; html: string | null };

export class OpenNote {
  /** What the note says, as this screen last saved it or opened it. */
  private kept: repo.Words;
  /** The same, once something was saved in this edit: a save after it adds to the edit and is not a version of its own. */
  private mine: repo.Words | null = null;
  private over = false;
  private read: () => Promise<Written> = async () => this.typed();
  private typed: () => Written;
  private readonly saver: DraftSaver<Written>;

  constructor(
    private readonly db: Db,
    readonly id: string,
    opened: Written,
  ) {
    this.kept = rowWords(opened);
    this.typed = () => opened;
    this.saver = new DraftSaver(() => this.typed(), (n) => this.write(rowWords(n)));
  }

  /** Where the note is read from: `typed` is what the editor last reported, `read` asks the editor itself. */
  readFrom(typed: () => Written, read: () => Promise<Written>): void {
    this.typed = typed;
    this.read = read;
  }

  /** Something was typed. */
  changed(): void {
    this.saver.changed();
  }

  /** The edit is over for now: save, then let links and tags follow. Nothing happens if nothing changed. */
  async commit(): Promise<void> {
    if (this.over) return;
    await this.saver.save(this.read);
    if (!this.mine) return;
    this.mine = null;
    await settleNote(this.db, this.id);
  }

  /** The note is being deleted: nothing more is written to it. */
  stop(): void {
    this.over = true;
    this.saver.stop();
  }

  private async write(words: repo.Words): Promise<void> {
    if (this.over || JSON.stringify(words) === JSON.stringify(this.kept)) return;
    await repo.putWords(this.db, this.id, words, this.mine);
    this.kept = words;
    this.mine = words;
  }
}
