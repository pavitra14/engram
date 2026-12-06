/**
 * Notebooks (#15): named places the person keeps related notes in. One notebook
 * per note, one level, kept on this phone. No notebook means Inbox. All SQL is in
 * repo.ts; this file holds the screens' shared pieces.
 */
import { useEffect, useState } from 'react';

import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import type { Notebook } from '@/db/types';

import { dataChanged, useDataVersion } from './bus';
import { captureNotebook, removeThought, setCaptureNotebook } from './capture';
import { showToast } from './toast';

export { captureNotebook, setCaptureNotebook } from './capture';

/** Today's filter: everything, Inbox only, or one notebook. */
export type NotebookFilter = 'all' | 'inbox' | string;

/** Whether a note passes a filter. A note whose notebook no longer exists counts as Inbox. */
export function inFilter(t: { notebook_id: string | null }, filter: NotebookFilter, known: Set<string>): boolean {
  if (filter === 'all') return true;
  const home = t.notebook_id && known.has(t.notebook_id) ? t.notebook_id : null;
  return filter === 'inbox' ? home === null : home === filter;
}

/** The notebooks, reloaded whenever data changes. Null until the first load. */
export function useNotebooks(db: Db, { archived = false }: { archived?: boolean } = {}): Notebook[] | null {
  const version = useDataVersion();
  const [list, setList] = useState<Notebook[] | null>(null);
  useEffect(() => {
    let live = true;
    void repo.listNotebooks(db, { archived }).then((rows) => {
      if (live) setList(rows);
    });
    return () => {
      live = false;
    };
  }, [db, version, archived]);
  return list;
}

/** Puts notes in a notebook (or Inbox with null) and says where, with Undo. */
export async function moveToNotebook(db: Db, ids: string[], to: Notebook | null): Promise<void> {
  const before = await Promise.all(ids.map((id) => repo.getThought(db, id)));
  await repo.setNotebook(db, ids, to?.id ?? null);
  dataChanged();
  const n = ids.length;
  showToast(`${n === 1 ? 'Moved' : `Moved ${n} notes`} to ${to ? to.name : 'Inbox'}`, 'Undo', () => {
    void (async () => {
      for (const t of before) if (t) await repo.setNotebook(db, [t.id], t.notebook_id);
      dataChanged();
    })();
  });
}

/** Deletes a notebook; its notes move to Inbox. Undo puts it back as it was. */
export async function deleteNotebookKeepNotes(db: Db, id: string): Promise<void> {
  const gone = await repo.deleteNotebook(db, id);
  if (!gone) return;
  if (captureNotebook() === id) setCaptureNotebook(null);
  dataChanged();
  showToast(`Deleted ${gone.notebook.name}. Its notes are in Inbox.`, 'Undo', () => {
    void repo.restoreNotebook(db, gone.notebook, gone.ids).then(() => dataChanged());
  });
}

/** Deletes a notebook and moves its notes to the trash, where they stay for 30 days. */
export async function deleteNotebookAndNotes(db: Db, id: string): Promise<number> {
  const notes = (await repo.listThoughts(db, { limit: 100000 })).filter((t) => t.notebook_id === id);
  for (const t of notes) await removeThought(db, t, { quiet: true });
  await repo.deleteNotebook(db, id);
  if (captureNotebook() === id) setCaptureNotebook(null);
  dataChanged();
  showToast(`Deleted the notebook. ${notes.length} ${notes.length === 1 ? 'note is' : 'notes are'} in the trash for 30 days.`);
  return notes.length;
}

/** Turns a group into a notebook: makes one with the group's name and moves its notes in. */
export async function notebookFromGroup(db: Db, name: string, ids: string[], color: number): Promise<Notebook> {
  const n = await repo.createNotebook(db, name, color);
  await repo.setNotebook(db, ids, n.id);
  dataChanged();
  return n;
}
