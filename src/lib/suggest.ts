import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import type { Thought } from '@/db/types';

import { type Doc, LINK_THRESHOLD, related } from './linker';
import { barsFor, nearest } from './meaning.logic';
import { addDismissed, parseDismissed, suggestTags, VERY_CLOSE } from './suggest.logic';
import { vectors } from './vectors';

const META = 'tag_dismissed';

/**
 * Tags this note might take, borrowed from its closest notes. By meaning when it is switched on
 * and the note has a vector; by words otherwise. Worked out when the note screen opens, never during capture.
 */
export async function suggestFor(db: Db, thoughts: Thought[], target: Thought, own: string[], byMeaning: boolean): Promise<string[]> {
  const pairs = await repo.allTagPairs(db);
  const tagsOf = new Map<string, string[]>();
  for (const p of pairs) tagsOf.set(p.thought_id, [...(tagsOf.get(p.thought_id) ?? []), p.name]);
  const live = new Set(thoughts.map((t) => t.id));
  const taggedNotes = [...tagsOf.keys()].filter((id) => live.has(id)).length;
  const dismissed = parseDismissed(await repo.getMeta(db, META))[target.id] ?? [];

  const vecs = byMeaning ? await vectors(db) : null;
  const mine = vecs?.get(target.id);
  let neighbours: { id: string; score: number }[];
  let bar: number;
  let veryClose = VERY_CLOSE;
  if (vecs && mine) {
    bar = barsFor().TAG_VOTE_BAR;
    neighbours = nearest(mine, vecs, bar, 8).filter((n) => n.id !== target.id && live.has(n.id)).map((n) => ({ id: n.id, score: n.cos }));
  } else {
    bar = LINK_THRESHOLD;
    veryClose = 0.6;
    const doc = (t: Thought): Doc => ({ id: t.id, text: `${t.title ?? ''} ${t.body}`, url: t.url });
    neighbours = related(doc(target), thoughts.map(doc), { threshold: LINK_THRESHOLD, topK: 7 });
  }
  return suggestTags({ neighbours, tagsOf, own, words: `${target.title ?? ''} ${target.body}`, dismissed, taggedNotes, bar, veryClose });
}

/** Remembers that a suggested tag was refused for this note. Phone-only, never synced. */
export async function dismissSuggestion(db: Db, noteId: string, tag: string): Promise<void> {
  const all = parseDismissed(await repo.getMeta(db, META));
  await repo.setMeta(db, META, JSON.stringify(addDismissed(all, noteId, tag)));
}
