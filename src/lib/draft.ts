/**
 * What is typed in the capture bar and not sent yet. Every screen with a bar shows the same
 * words, and they are kept in the notes' own encrypted database, so leaving a screen or
 * Android closing Engram doesn't lose them. They become a note only when they are sent.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import type { Db } from '@/db/db';
import * as repo from '@/db/repo';

import { CAPTURE_DRAFT_KEY, CaptureDraft, type Submission } from './draft.logic';
import { DraftSaver } from './newnote.logic';

const captureDraft = new CaptureDraft();
let saver: DraftSaver<string> | null = null;

/** Reads what an earlier launch left, once, unless something has been typed since. */
function start(db: Db): DraftSaver<string> {
  if (saver) return saver;
  const s = new DraftSaver<string>(
    () => captureDraft.snapshot().words,
    (w) => repo.setMeta(db, CAPTURE_DRAFT_KEY, w),
  );
  saver = s;
  const initial = captureDraft.snapshot();
  void repo
    .getMeta(db, CAPTURE_DRAFT_KEY)
    .then((v) => {
      if (v && captureDraft.snapshot() === initial && !initial.words) captureDraft.edit(v);
    })
    .catch(() => {});
  AppState.addEventListener('change', (state) => {
    // A pending send owns the database draft until its transaction commits.
    if (state === 'background' && !captureDraft.snapshot().saving) void s.save().catch(() => {});
  });
  return s;
}

/**
 * The shared bar's words and its submission lock. A send first flushes the draft,
 * then inserts the thought and clears the stored draft in one transaction.
 */
export function useCaptureDraft(db: Db) {
  const state = useSyncExternalStore(captureDraft.subscribe, captureDraft.snapshot, captureDraft.snapshot);
  useEffect(() => void start(db), [db]);
  return {
    draft: state.words,
    saving: state.saving,
    setDraft: (next: string) => {
      if (captureDraft.edit(next)) start(db).changed();
    },
    begin: () => captureDraft.begin(),
    flush: () => start(db).save(),
    stored: (submission: Submission) => captureDraft.stored(submission),
    finish: (submission: Submission) => captureDraft.finish(submission),
  };
}

/** Deleting everything must not race a capture that is still being committed. */
export async function waitForCaptureDraft(): Promise<void> {
  if (!captureDraft.snapshot().saving) return;
  await new Promise<void>((resolve) => {
    const stop = captureDraft.subscribe(() => {
      if (!captureDraft.snapshot().saving) { stop(); resolve(); }
    });
  });
}

/** Forgets the words, with everything else ("Delete everything"). */
export async function forgetCaptureDraft(db: Db): Promise<void> {
  await waitForCaptureDraft();
  captureDraft.forget();
  await start(db).save();
}
