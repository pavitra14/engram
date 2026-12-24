import { Redirect, useLocalSearchParams } from 'expo-router';
import { useDb } from '@/db/provider';
import { useEffect, useState } from 'react';

import { loadSamples } from '@/lib/samples';

/**
 * engram://samples loads the demo thoughts into an empty brain. Used by the automated smoke test.
 * engram://samples?extra=1000 adds that many made-up notes, for the memory test (scripts/memory.sh).
 */
export default function SamplesRoute() {
  const db = useDb();
  const { extra } = useLocalSearchParams<{ extra?: string }>();
  const [done, setDone] = useState(false);
  useEffect(() => {
    loadSamples(db, Number(extra) || 0).finally(() => setDone(true));
  }, [db, extra]);
  return done ? <Redirect href="/" /> : null;
}
