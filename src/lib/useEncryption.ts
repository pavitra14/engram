/**
 * What Settings shows about encryption on the phone (#51): whether the notes are
 * encrypted, how far the old files have got, and whether notes from another phone that
 * couldn't be opened are being kept aside.
 */
import { Directory, Paths } from 'expo-file-system';
import { useCallback, useEffect, useState } from 'react';

import type { Db } from '@/db/db';
import { databaseEncrypted } from '@/db/encrypt';

import { canEncrypt } from './crypto';
import { sealProgress } from './crypto.logic';
import { sealCounts, sealOldMedia } from './media';

export type EncryptionState = {
  available: boolean;
  database: boolean;
  done: number;
  total: number;
  unreadable: boolean;
};

const unreadableDir = () => new Directory(Paths.document, 'unreadable');

export function useEncryption(db: Db, version: number) {
  const [state, setState] = useState<EncryptionState>({ available: canEncrypt(), database: databaseEncrypted(), done: 0, total: 0, unreadable: false });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void sealCounts(db).then(({ done, total }) => {
      if (live) setState((s) => ({ ...s, done, total, unreadable: unreadableDir().exists }));
    });
    return () => {
      live = false;
    };
  }, [db, version]);

  const sealNow = useCallback(async () => {
    setBusy(true);
    try {
      await sealOldMedia(db, (done, total) => setState((s) => ({ ...s, done: Math.max(s.done, done), total })));
      const counts = await sealCounts(db);
      setState((s) => ({ ...s, ...counts }));
    } finally {
      setBusy(false);
    }
  }, [db]);

  const removeUnreadable = useCallback(() => {
    const dir = unreadableDir();
    if (dir.exists) dir.delete();
    setState((s) => ({ ...s, unreadable: false }));
  }, []);

  const summary = !state.available
    ? "Not in this build. Your notes are protected by the phone's own encryption."
    : `${state.database ? 'Your notes, photos and recordings are stored encrypted. The key is kept by this phone and in your Google account, so a new phone can open your backup.' : 'Your notes will be encrypted the next time Engram starts.'} ${sealProgress(state.done, state.total)}`;

  return { state, busy, summary, sealNow, removeUnreadable };
}
