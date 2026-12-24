/**
 * What Settings shows about encryption on the phone (#51): whether the notes are
 * encrypted, how far the old files have got, and whether notes from another phone that
 * couldn't be opened are being kept aside.
 */
import { Directory, Paths } from 'expo-file-system';
import { useCallback, useEffect, useState } from 'react';

import type { Db } from '@/db/db';
import { databaseEncrypted, databaseStatus, encryptRetryAsked, lastEncryptError, tryEncryptingAgain } from '@/db/encrypt';

import { canEncrypt } from './crypto';
import { type DatabaseState, encryptionSummary, sealProgress } from './crypto.logic';
import { plainBodyPictures, sealCounts, sealOldMedia } from './media';

export type EncryptionState = {
  available: boolean;
  database: boolean;
  /** Where the database stands on this launch (#66). */
  status: DatabaseState;
  done: number;
  total: number;
  /** Pictures inside notes' text, which stay unencrypted (#65). */
  bodyPictures: number;
  unreadable: boolean;
  /** True once the person asked for another try; it happens on the next start. */
  retryAsked: boolean;
};

const unreadableDir = () => new Directory(Paths.document, 'unreadable');

export function useEncryption(db: Db, version: number) {
  const [state, setState] = useState<EncryptionState>({
    available: canEncrypt(),
    database: databaseEncrypted(),
    status: databaseStatus(),
    done: 0,
    total: 0,
    bodyPictures: 0,
    unreadable: false,
    retryAsked: encryptRetryAsked(),
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void Promise.all([sealCounts(db), plainBodyPictures(db)]).then(([{ done, total }, bodyPictures]) => {
      if (live) setState((s) => ({ ...s, done, total, bodyPictures, unreadable: unreadableDir().exists }));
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

  /** Lets the next start try to encrypt the database again, after it gave up (#66). */
  const tryAgain = useCallback(() => {
    tryEncryptingAgain();
    setState((s) => ({ ...s, retryAsked: encryptRetryAsked() }));
  }, []);

  const status: DatabaseState = state.retryAsked && state.status === 'gaveUp' ? 'pending' : state.status;
  const files = state.available && status === 'encrypted' ? ` ${sealProgress(state.done, state.total)}` : '';
  const summary = `${encryptionSummary(status, state.bodyPictures)}${files}`;

  return { state, busy, summary, sealNow, removeUnreadable, tryAgain, lastError: lastEncryptError() };
}
