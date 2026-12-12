/** Version history (#59): thinning old versions once a day. */
import type { Db } from '@/db/db';
import * as repo from '@/db/repo';

const THINNED_KEY = 'versions_thinned';

/** Thins every note's versions, at most once a day. */
export async function thinVersionsIfDue(db: Db, now: number = Date.now()): Promise<void> {
  const last = Number((await repo.getMeta(db, THINNED_KEY)) ?? 0);
  if (now - last < 86_400_000) return;
  await repo.thinAllVersions(db, now);
  await repo.setMeta(db, THINNED_KEY, String(now));
}

/** Notes whose text was put back from an earlier version, so an open note screen reloads its editor. */
const restored = new Set<string>();
export const noteRestored = (id: string) => void restored.add(id);
/** True once after a note was restored. */
export function takeRestored(id: string): boolean {
  return restored.delete(id);
}
