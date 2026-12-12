import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Alert, BackHandler } from 'react-native';

import type { Db } from '@/db/db';
import * as repo from '@/db/repo';

import { exitLine, savedToday } from './exitPrompt.logic';

export { EXIT_LINES } from './exitPrompt.logic';

/** Meta key: 'off' when the person turned the question off in Settings (#52). */
export const EXIT_CONFIRM_KEY = 'exit_confirm';

let asking = false;

/**
 * Asks "Leave Engram?" when back would close the app from Today (#52), with a calm line
 * under the question (#61). Registered only while Today is focused, so other screens keep
 * their own back. Anything opened later on top of Today (selection mode, a sheet, the
 * keyboard) registers after this and is asked first. `madeAt` is when each note Today
 * already has was made, so the line can say how many were saved today.
 */
export function useExitPrompt(db: Db, madeAt: readonly number[] = []): void {
  const made = useRef(madeAt);
  useEffect(() => {
    made.current = madeAt;
  }, [madeAt]);
  useFocusEffect(
    useCallback(() => {
      let off = false;
      void repo.getMeta(db, EXIT_CONFIRM_KEY).then((v) => {
        off = v === 'off';
      });
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (off) return false;
        if (asking) return true;
        asking = true;
        Alert.alert(
          'Leave Engram?',
          exitLine(savedToday(made.current, Date.now())),
          [
            { text: 'Stay', style: 'cancel', onPress: () => (asking = false) },
            {
              text: 'Leave',
              onPress: () => {
                asking = false;
                BackHandler.exitApp();
              },
            },
          ],
          { cancelable: true, onDismiss: () => (asking = false) },
        );
        return true;
      });
      return () => sub.remove();
    }, [db]),
  );
}
