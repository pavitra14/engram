import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import type { Thought } from '@/db/types';

import { type Doc, LINK_THRESHOLD, related } from './linker';
import { barsFor, dot } from './meaning.logic';
import { olderRelated } from './resurface.logic';
import { vectors } from './vectors';

/**
 * Up to three notes at least 30 days older than `target`, closest first, that are not already linked
 * to it and were not marked unrelated. By meaning when it is switched on and this note has a vector;
 * otherwise by words, so the section works for everyone. `thoughts` are the live notes.
 */
export async function fromEarlier(db: Db, thoughts: Thought[], target: Thought, linkedIds: string[], byMeaning: boolean): Promise<Thought[]> {
  const skip = new Set(linkedIds);
  const dismissed = await repo.dismissedPairs(db);
  for (const t of thoughts) if (dismissed.has(target.id < t.id ? `${target.id}:${t.id}` : `${t.id}:${target.id}`)) skip.add(t.id);

  const vecs = byMeaning ? await vectors(db) : null;
  const mine = vecs?.get(target.id);
  let scored: { item: Thought; score: number }[];
  if (vecs && mine) {
    const bar = barsFor().RELATED_BAR;
    scored = [];
    for (const t of thoughts) {
      const v = vecs.get(t.id);
      const cos = v ? dot(mine, v) : 0;
      if (cos >= bar) scored.push({ item: t, score: cos });
    }
  } else {
    const doc = (t: Thought): Doc => ({ id: t.id, text: `${t.title ?? ''} ${t.body}`, url: t.url });
    const byId = new Map(thoughts.map((t) => [t.id, t]));
    scored = related(doc(target), thoughts.map(doc), { threshold: LINK_THRESHOLD, topK: 60 })
      .map((s) => ({ item: byId.get(s.id) as Thought, score: s.score }))
      .filter((s) => s.item);
  }
  return olderRelated(target, scored, skip);
}
