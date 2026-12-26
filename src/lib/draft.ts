/**
 * What is typed in the capture bar and not sent yet. Every screen with a bar shows the same
 * words, and they are kept in the notes' own encrypted database, so leaving a screen or
 * Android closing Engram doesn't lose them. They become a note only when they are sent.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import type { Db } from '@/db/db';
import * as repo from '@/db/repo';

import { DraftSaver } from './newnote.logic';

const DRAFT_KEY = 'capture_draft';

let words = '';
let saver: DraftSaver<string> | null = null;
const listeners = new Set<() => void>();

function show(next: string): void {
  if (next === words) return;
  words = next;
  listeners.forEach((l) => l());
}

/** Reads what an earlier launch left, once, unless something has been typed since. */
function start(db: Db): DraftSaver<string> {
  if (saver) return saver;
  const s = new DraftSaver<string>(
    async () => words,
    (w) => repo.setMeta(db, DRAFT_KEY, w),
    400,
    2000,
  );
  saver = s;
  void repo
    .getMeta(db, DRAFT_KEY)
    .then((v) => {
      if (v && !words) show(v);
    })
    .catch(() => {});
  AppState.addEventListener('change', (state) => {
    if (state === 'background') void s.save().catch(() => {});
  });
  return s;
}

/**
 * The bar's words, how to change them, and `sent`: called once they are a note, so that they
 * are forgotten here only after they are safe there.
 */
export function useCaptureDraft(db: Db): { draft: string; setDraft: (next: string) => void; clear: () => void; sent: () => void } {
  const draft = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => words,
    () => words,
  );
  useEffect(() => void start(db), [db]);
  return {
    draft,
    setDraft: (next) => {
      show(next);
      start(db).changed();
    },
    clear: () => show(''),
    sent: () => void start(db).save().catch(() => {}),
  };
}

/** Forgets the words, with everything else ("Delete everything"). */
export async function forgetCaptureDraft(db: Db): Promise<void> {
  show('');
  await start(db).save();
}
