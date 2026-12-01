import type { Db } from '@/db/db';
import * as repo from '@/db/repo';

import { dataVersion } from './bus';
import { MODEL_ID } from './meaning.logic';

let cached: { model: string; version: number; vectors: Map<string, Float32Array> } | null = null;
let loading: Promise<Map<string, Float32Array>> | null = null;

/**
 * Every meaning vector, decoded once per data version and model, so search,
 * "From earlier" and suggested tags do not each decode them again.
 */
export function vectors(db: Db): Promise<Map<string, Float32Array>> {
  const version = dataVersion();
  if (cached && cached.model === MODEL_ID && cached.version === version) return Promise.resolve(cached.vectors);
  if (loading) return loading;
  loading = repo
    .loadEmbeddings(db, MODEL_ID)
    .then((v) => {
      cached = { model: MODEL_ID, version, vectors: v };
      return v;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}
