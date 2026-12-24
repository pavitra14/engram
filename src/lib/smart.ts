import type { Db } from '@/db/db';

import * as repo from '@/db/repo';

import { dataChanged } from './bus';
import { meaningText, rebuildAllLinks, relink } from './capture';
import { meaningSimilarity } from './linker';
import { embedText, hideModel, loadModel, MODEL_ID, modelReady, setSemanticState, unloadModel } from './semantic';

let running = false;
/** Asked for again while a run was going, which then runs once more. */
let again = false;
/** Whether the spread of similarities was logged on this launch. */
let logged = false;

/** Up to this many notes are linked one by one; more, and all links are worked out afresh. */
const FEW = 10;
/** Set while a big run is under way, so one cut short still ends by linking everything. */
const LINKS_DUE = 'meaning_links_due';

/**
 * Brings meaning-based linking up: loads the model (downloading it the first
 * time), gives every thought that lacks one a vector, then links them.
 * Safe to call on every launch and every return; it does nothing when the setting is off.
 * Leaving Engram stops it between two notes (#68), and coming back carries on.
 */
export async function startSmartLinking(db: Db): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    if ((await repo.getMeta(db, 'semantic')) !== 'on') return;
    await loadModel();
    // Notes with nothing to read a meaning from (a photo with no words), so they are not tried twice.
    const blank = new Set<string>();
    for (;;) {
      const ids: string[] = [];
      for (const id of await repo.idsWithoutEmbedding(db, MODEL_ID)) {
        if (blank.has(id)) continue;
        const t = await repo.getThought(db, id);
        if (t && meaningText(t)) ids.push(id);
        else blank.add(id);
      }
      if (ids.length === 0 || !modelReady()) break;
      const many = ids.length > FEW;
      if (many) {
        await repo.setMeta(db, LINKS_DUE, 'yes');
        setSemanticState({ status: 'indexing', done: 0, total: ids.length });
      }
      let done = 0;
      for (const id of ids) {
        if (!modelReady()) break;
        const t = await repo.getThought(db, id);
        const vec = t ? await embedText(meaningText(t)) : null;
        if (vec) {
          await repo.saveEmbedding(db, id, MODEL_ID, vec);
          if (!many) await relink(db, id);
        } else if (modelReady()) blank.add(id);
        done += 1;
        if (many && (done % 5 === 0 || done === ids.length)) setSemanticState({ done });
      }
      if (!many) dataChanged();
    }
    // Engram was left, or this was switched off, part way: the next return carries on from here.
    if (!modelReady()) return;
    if ((await repo.getMeta(db, LINKS_DUE)) === 'yes') {
      await rebuildAllLinks(db);
      await repo.setMeta(db, LINKS_DUE, '');
    }
    setSemanticState({ status: 'ready' });
    if (!logged) await logSpread(db);
  } catch (e) {
    console.log('engram: meaning error', e instanceof Error ? e.message : String(e));
    setSemanticState({
      status: 'error',
      message: e instanceof Error ? e.message : 'The language model could not be loaded.',
    });
  } finally {
    running = false;
    if (again) {
      again = false;
      void startSmartLinking(db);
    }
  }
}

/**
 * The automated test waits for this line. The spread of similarities is logged
 * to help tune the linker; it contains numbers only, none of the person's words.
 */
async function logSpread(db: Db): Promise<void> {
  logged = true;
  const vecs = [...(await repo.loadEmbeddings(db, MODEL_ID)).values()].slice(0, 150);
  const sims: number[] = [];
  for (let i = 0; i < vecs.length; i++) for (let j = i + 1; j < vecs.length; j++) sims.push(meaningSimilarity(vecs[i], vecs[j]));
  sims.sort((x, y) => x - y);
  const q = (f: number) => (sims.length ? sims[Math.min(sims.length - 1, Math.floor(f * sims.length))].toFixed(2) : 'n/a');
  console.log(`engram: meaning ready; ${vecs.length} vectors of ${vecs[0]?.length ?? 0}; similarity p10=${q(0.1)} p50=${q(0.5)} p90=${q(0.9)} p99=${q(0.99)} max=${q(1)}`);
}

/** Engram left the screen: the language model leaves memory (#68). Nothing else has to be called. */
export const pauseSmartLinking = (): void => hideModel(true);

/** Engram is back: the model is loaded again, and notes saved meanwhile get their meaning. */
export function resumeSmartLinking(db: Db): void {
  hideModel(false);
  void startSmartLinking(db);
}

export async function enableSmartLinking(db: Db): Promise<void> {
  await repo.setMeta(db, 'semantic', 'on');
  await startSmartLinking(db);
}

/** Switches meaning-based linking off and returns links to word matching only. */
export async function disableSmartLinking(db: Db): Promise<void> {
  await repo.setMeta(db, 'semantic', 'off');
  unloadModel();
  await repo.dropEmbeddings(db);
  await repo.setMeta(db, LINKS_DUE, '');
  await rebuildAllLinks(db);
  setSemanticState({ status: 'off', progress: 0, done: 0, total: 0, message: undefined });
}
