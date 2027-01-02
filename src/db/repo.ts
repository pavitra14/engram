/**
 * All SQL lives here. Nothing in this file imports React Native, so the Node
 * tests run the same code against node:sqlite.
 *
 * The tables are PowerSync tables (see schema.ts): no constraints, no cascades,
 * no "ON CONFLICT". The rules those would have enforced are written out below:
 * a link is stored once with a_id < b_id, deleting a thought removes what hangs
 * off it, and "insert or update" is a read followed by one or the other.
 */
import { thinVersions, VERSION_GAP_MS, type VersionRow } from '@/lib/history.logic';
import { tableWords } from '@/lib/tables.logic';
import { ftsQuery } from '@/lib/text';
import { CAPTURE_DRAFT_KEY } from '@/lib/draft.logic';

import type { Db } from './db';
import { DISMISSED_DDL, USAGE_DDL, EMBEDDINGS_DDL, IMAGE_TEXT_DDL, VERSIONS_DDL, VERSIONS_INDEX_DDL, OUTBOX_DDL, REVS_DDL, SEARCH_DDL, TRANSLATIONS_DDL, SYNCED_THOUGHT_COLUMNS, THOUGHT_COLUMNS } from './schema';
import type { Link, LinkKind, NewThought, Notebook, Project, Repeat, Tag, Thought, ThoughtKind, TodoList } from './types';

const order = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);

let makeId: () => string = () => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
};
/** The app passes in the phone's secure random UUID maker. */
export function setIdMaker(fn: () => string): void {
  makeId = fn;
}

// ---------- setup ----------

let searchIndex = false;

/** Creates the tables that are worked out from the thoughts. Safe to call on every launch. */
export async function prepare(db: Db): Promise<void> {
  await db.run(EMBEDDINGS_DDL);
  await db.run(OUTBOX_DDL);
  await db.run(REVS_DDL);
  await db.run(TRANSLATIONS_DDL);
  await db.run(IMAGE_TEXT_DDL);
  await db.run(VERSIONS_DDL);
  await db.run(VERSIONS_INDEX_DDL);
  await db.run(DISMISSED_DDL);
  await db.run(USAGE_DDL);
  try {
    await db.run(SEARCH_DDL);
    searchIndex = true;
  } catch {
    // This SQLite build has no full-text search. Search still works, by plain matching.
    searchIndex = false;
  }
}

export function hasSearchIndex(): boolean {
  return searchIndex;
}

async function index(db: Db, id: string, title: string | null, body: string): Promise<void> {
  if (!searchIndex) return;
  // Searchable alongside the original words: the English version, the words read from a picture, and
  // the words in the note's tables. One query, as this runs with every save while someone types.
  const own = await db.first<{ en_title: string | null; en_body: string | null; seen: string | null; tables: string | null }>(
    `SELECT t.tables, x.title AS en_title, x.body AS en_body, o.text AS seen FROM thoughts t
     LEFT JOIN translations x ON x.thought_id = t.id LEFT JOIN image_text o ON o.thought_id = t.id WHERE t.id = ? LIMIT 1`,
    [id],
  );
  const extra = [own?.en_title, own?.en_body, own?.seen, tableWords(own?.tables)].filter(Boolean).join('\n');
  await db.run('DELETE FROM thoughts_fts WHERE id = ?', [id]);
  await db.run('INSERT INTO thoughts_fts (id, title, body) VALUES (?, ?, ?)', [id, title ?? '', extra ? `${body}\n${extra}` : body]);
}

/** Rebuilds the search index from the thoughts. */
export async function reindexSearch(db: Db): Promise<void> {
  if (!searchIndex) return;
  const rows = await db.all<{ id: string; title: string | null; body: string | null }>('SELECT id, title, body FROM thoughts');
  await db.run('DELETE FROM thoughts_fts');
  for (const r of rows) await index(db, r.id, r.title, r.body ?? '');
}

// ---------- change tracking for Engram Cloud ----------

export type SyncTable = 'thoughts' | 'links' | 'tags' | 'thought_tags';
let tracking = false;

/** Turned on while the person is signed in to Engram Cloud. Off, nothing is recorded and nothing can be sent. */
export function setTracking(on: boolean): void {
  tracking = on;
}

/** Notes that a row changed (or was deleted) on this phone and needs sending. */
async function mark(db: Db, tbl: SyncTable, id: string, del = false): Promise<void> {
  if (!tracking) return;
  await db.run(
    `INSERT INTO outbox (tbl, id, del, n) VALUES (?, ?, ?, 1)
     ON CONFLICT (tbl, id) DO UPDATE SET del = excluded.del, n = outbox.n + 1`,
    [tbl, id, del ? 1 : 0],
  );
}

// ---------- thoughts ----------

const COLS = ['id', ...THOUGHT_COLUMNS].join(', ');
const T_COLS = ['id', ...THOUGHT_COLUMNS].map((c) => `t.${c}`).join(', ');
// A note's English version, when it has one that differs from the original.
const EN = `x.lang AS en_lang, x.title AS en_title, x.body AS en_body, o.text AS seen_text`;
const EN_JOIN = `LEFT JOIN translations x ON x.thought_id = t.id AND x.lang <> 'en' LEFT JOIN image_text o ON o.thought_id = t.id`;
// A thought in the trash is out of every list until it is put back.
const LIVE = 't.trashed_at IS NULL';

/** PowerSync hands back null for a column never written; the app expects these two as numbers and body as text. */
function tidy<T extends Thought>(t: T): T {
  t.body = t.body ?? '';
  t.todo = t.todo ?? 0;
  t.priority = t.priority ?? 0;
  return t;
}
const tidyAll = <T extends Thought>(rows: T[]): T[] => rows.map(tidy);

export async function insertThought(db: Db, t: NewThought): Promise<Thought> {
  const now = Date.now();
  const row: Thought = {
    id: t.id ?? makeId(),
    kind: t.kind,
    body: t.body,
    body_html: t.body_html ?? null,
    title: t.title ?? null,
    url: t.url ?? null,
    source: t.source ?? null,
    media_path: t.media_path ?? null,
    duration_ms: t.duration_ms ?? null,
    file_name: t.file_name ?? null,
    mime_type: t.mime_type ?? null,
    file_size: t.file_size ?? null,
    todo: t.todo ?? 0,
    remind_at: t.remind_at ?? null,
    repeat: t.repeat ?? null,
    priority: t.priority ?? 0,
    done_at: t.done_at ?? null,
    // The phone alarm belongs to the phone that set it; reconcileReminders makes a new one here.
    notif_id: null,
    event_id: t.event_id ?? null,
    event_title: t.event_title ?? null,
    event_at: t.event_at ?? null,
    created_at: t.created_at ?? now,
    updated_at: now,
    pinned: t.pinned ?? null,
    trashed_at: t.trashed_at ?? null,
    recall_step: t.recall_step ?? null,
    recall_at: t.recall_at ?? null,
    list: t.list ?? null,
    focus_min: t.focus_min ?? null,
    repeat_until: t.repeat && t.repeat_until ? t.repeat_until : null,
    notebook_id: t.notebook_id ?? null,
    tables: t.tables ?? null,
  };
  await db.run(
    `INSERT INTO thoughts (${COLS}) VALUES (${['id', ...THOUGHT_COLUMNS].map(() => '?').join(', ')})`,
    [row.id, ...THOUGHT_COLUMNS.map((c) => row[c])],
  );
  await index(db, row.id, row.title, row.body);
  await mark(db, 'thoughts', row.id);
  return row;
}

/** The capture bar's words and their note change places together, or neither changes. */
export async function insertCapturedDraft(db: Db, t: NewThought, expected: string): Promise<Thought> {
  return db.tx(async (tx) => {
    if ((await getMeta(tx, CAPTURE_DRAFT_KEY)) !== expected) throw new Error('The capture draft changed');
    const thought = await insertThought(tx, t);
    await setMeta(tx, CAPTURE_DRAFT_KEY, '');
    return thought;
  });
}

export async function getThought(db: Db, id: string): Promise<Thought | null> {
  const t = await db.first<Thought>(`SELECT ${T_COLS}, ${EN} FROM thoughts t ${EN_JOIN} WHERE t.id = ?`, [id]);
  return t ? tidy(t) : null;
}

export async function listThoughts(
  db: Db,
  { kind, limit = 500 }: { kind?: ThoughtKind | null; limit?: number } = {},
): Promise<Thought[]> {
  return tidyAll(
    kind
      ? await db.all<Thought>(`SELECT ${T_COLS}, ${EN} FROM thoughts t ${EN_JOIN} WHERE ${LIVE} AND t.kind = ? ORDER BY t.created_at DESC LIMIT ?`, [kind, limit])
      : await db.all<Thought>(`SELECT ${T_COLS}, ${EN} FROM thoughts t ${EN_JOIN} WHERE ${LIVE} ORDER BY t.created_at DESC LIMIT ?`, [limit]),
  );
}

/** What a search can be narrowed by. Every field is optional; none means no narrowing. */
export type SearchOptions = {
  kind?: ThoughtKind | null;
  /** A tag's name, matched without regard to case. */
  tag?: string | null;
  /** Created at or after this time. */
  from?: number | null;
  /** Created before this time. */
  to?: number | null;
  /** open: on the to-do list and not done. done. reminder: open with a reminder time. pinned. */
  todo?: 'open' | 'done' | 'reminder' | 'pinned' | null;
  /** match: best match first (only when words were typed). newest and oldest sort by when it was written. */
  sort?: 'match' | 'newest' | 'oldest';
  limit?: number;
};

/** True when a search has anything narrowing it besides words. */
export function hasSearchFilters(o: SearchOptions): boolean {
  return !!(o.kind || o.tag || o.from != null || o.to != null || o.todo);
}

/** The shared WHERE clauses for every search path. The thoughts table is aliased `t`. */
function searchClauses(o: SearchOptions): { sql: string; params: (string | number)[] } {
  const sql: string[] = [];
  const params: (string | number)[] = [];
  if (o.kind) {
    sql.push('t.kind = ?');
    params.push(o.kind);
  }
  if (o.tag) {
    sql.push('EXISTS (SELECT 1 FROM thought_tags tt JOIN tags g ON g.id = tt.tag_id WHERE tt.thought_id = t.id AND lower(g.name) = lower(?))');
    params.push(o.tag.replace(/^#+/, '').trim());
  }
  if (o.from != null) {
    sql.push('t.created_at >= ?');
    params.push(o.from);
  }
  if (o.to != null) {
    sql.push('t.created_at < ?');
    params.push(o.to);
  }
  if (o.todo === 'open') sql.push('t.todo = 1 AND t.done_at IS NULL');
  else if (o.todo === 'done') sql.push('t.done_at IS NOT NULL');
  else if (o.todo === 'reminder') sql.push('t.todo = 1 AND t.done_at IS NULL AND t.remind_at IS NOT NULL');
  else if (o.todo === 'pinned') sql.push('t.pinned IS NOT NULL');
  return { sql: sql.map((x) => ` AND ${x}`).join(''), params };
}

const byDate = (sort: SearchOptions['sort']) => (sort === 'oldest' ? 'ASC' : 'DESC');

export async function searchThoughts(db: Db, query: string, o: SearchOptions = {}): Promise<Thought[]> {
  const limit = o.limit ?? 200;
  const { sql: where, params } = searchClauses(o);
  const match = ftsQuery(query);
  // No words: list what the filters allow, newest first unless asked otherwise.
  if (!match) {
    return tidyAll(
      await db.all<Thought>(
        `SELECT ${T_COLS}, ${EN} FROM thoughts t ${EN_JOIN} WHERE ${LIVE}${where} ORDER BY t.created_at ${byDate(o.sort)} LIMIT ?`,
        [...params, limit],
      ),
    );
  }
  const order = o.sort === 'newest' || o.sort === 'oldest' ? `t.created_at ${byDate(o.sort)}` : null;
  let rows: Thought[];
  if (searchIndex) {
    rows = tidyAll(
      await db.all<Thought>(
        `SELECT ${T_COLS} FROM thoughts_fts f JOIN thoughts t ON t.id = f.id
         WHERE thoughts_fts MATCH ? AND ${LIVE}${where}
         ORDER BY ${order ?? 'bm25(thoughts_fts, 0.0, 4.0, 1.0)'} LIMIT ?`,
        [match, ...params, limit],
      ),
    );
  } else {
    // No index: every word must appear somewhere in the title, body or file name.
    const words = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const like = words.map(() => "(lower(coalesce(t.title, '') || ' ' || coalesce(t.body, '') || ' ' || coalesce(t.file_name, '')) LIKE ?)");
    rows = tidyAll(
      await db.all<Thought>(
        `SELECT ${T_COLS} FROM thoughts t WHERE ${LIVE} AND ${like.join(' AND ')}${where} ORDER BY ${order ?? `t.created_at ${byDate('newest')}`} LIMIT ?`,
        [...words.map((w) => `%${w.replace(/[%_]/g, '')}%`), ...params, limit],
      ),
    );
  }
  // A tag's name typed on its own finds the notes that carry it, even if the word is not in their text.
  const name = query.trim().replace(/^#+/, '');
  if (name && !o.tag && !/\s/.test(name)) {
    const { sql: w2, params: p2 } = searchClauses({ ...o, tag: name });
    const tagged = tidyAll(
      await db.all<Thought>(
        `SELECT ${T_COLS} FROM thoughts t WHERE ${LIVE}${w2} ORDER BY t.created_at ${byDate(o.sort)} LIMIT ?`,
        [...p2, limit],
      ),
    );
    const seen = new Set(rows.map((r) => r.id));
    rows = [...rows, ...tagged.filter((r) => !seen.has(r.id))];
    if (order) rows.sort((a, b) => (o.sort === 'oldest' ? a.created_at - b.created_at : b.created_at - a.created_at));
    rows = rows.slice(0, limit);
  }
  return rows;
}

/** Live notes by id that also pass the search filters (kind, tag, dates, to-do). Order is not promised. */
export async function thoughtsByIds(db: Db, ids: string[], o: SearchOptions = {}): Promise<Thought[]> {
  const { sql: where, params } = searchClauses(o);
  const out: Thought[] = [];
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    out.push(
      ...tidyAll(
        await db.all<Thought>(`SELECT ${T_COLS} FROM thoughts t WHERE ${LIVE} AND t.id IN (${chunk.map(() => '?').join(', ')})${where}`, [...chunk, ...params]),
      ),
    );
  }
  return out;
}

/** Whether a note other than `id` (in the trash or not) still shows this picture in its body. */
export async function pictureUsedElsewhere(db: Db, src: string, id: string): Promise<boolean> {
  const like = `%${src.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
  const r = await db.first<{ id: string }>("SELECT id FROM thoughts WHERE id != ? AND (body_html LIKE ? ESCAPE '\\' OR media_path = ?) LIMIT 1", [id, like, src]);
  return !!r;
}

/** The formatted bodies that hold a picture, trashed notes and earlier versions included, to find the pictures inside notes (#65). */
export async function bodiesWithPictures(db: Db): Promise<string[]> {
  const rows = await db.all<{ body_html: string }>(
    "SELECT body_html FROM thoughts WHERE body_html LIKE '%<img%' UNION SELECT body_html FROM versions WHERE body_html LIKE '%<img%'",
  );
  return rows.map((r) => r.body_html);
}

/** Every note's own file (its media_path), trash included. */
export async function mediaPaths(db: Db): Promise<string[]> {
  const rows = await db.all<{ media_path: string }>('SELECT DISTINCT media_path FROM thoughts WHERE media_path IS NOT NULL');
  return rows.map((r) => r.media_path);
}

/** Adds the words read from a picture in a note's body to what is already stored for the note. */
export async function appendImageText(db: Db, id: string, text: string): Promise<void> {
  const words = text.trim();
  if (!words) return;
  const old = await db.first<{ text: string }>('SELECT text FROM image_text WHERE thought_id = ?', [id]);
  await saveImageText(db, id, old?.text ? `${old.text}\n\n${words}` : words);
}

/** Saves a note's tables (a phone-only column, so nothing is sent) and refreshes the search index. */
export async function setTables(db: Db, id: string, tables: string | null): Promise<void> {
  await db.run('UPDATE thoughts SET tables = ? WHERE id = ?', [tables, id]);
  const t = await db.first<{ title: string | null; body: string | null }>('SELECT title, body FROM thoughts WHERE id = ?', [id]);
  if (t) await index(db, id, t.title, t.body ?? '');
}

/** Saves a note's title and body. `body` is the plain words; `body_html` the formatted version, if any. */
export async function updateThought(
  db: Db,
  id: string,
  { title, body, body_html }: { title: string | null; body: string; body_html: string | null },
): Promise<void> {
  await keepVersion(db, id, { title, body, body_html });
  await db.run('UPDATE thoughts SET title = ?, body = ?, body_html = ?, updated_at = ? WHERE id = ?', [
    title,
    body,
    body_html,
    Date.now(),
    id,
  ]);
  await index(db, id, title, body);
  await mark(db, 'thoughts', id);
}

/**
 * Writes a note that is still being written for the first time (`newnote.ts`): the first call
 * makes the row and later ones change it, so however often it is saved there is one note.
 * `last` is what the caller wrote before. Its own half-written words are not kept as versions,
 * but words that came from anywhere else in between are.
 */
export async function putNewNote(
  db: Db,
  t: NewThought & { id: string },
  last: Words | null,
): Promise<void> {
  // One transaction, as this runs every moment while someone types and Android may end Engram in the middle of it.
  await db.tx(async (x) => {
    const title = t.title ?? null;
    const body_html = t.body_html ?? null;
    const now = await wordsNow(x, t.id);
    if (!now) {
      await insertThought(x, t);
      return;
    }
    if (!last || !sameWords(now, last)) await keepVersion(x, t.id, { title, body: t.body, body_html });
    // Someone still writing in a note they had put in the trash wants it back.
    await x.run('UPDATE thoughts SET kind = ?, title = ?, body = ?, body_html = ?, url = ?, tables = ?, trashed_at = NULL, updated_at = ? WHERE id = ?', [
      t.kind,
      title,
      t.body,
      body_html,
      t.url ?? null,
      t.tables ?? null,
      Date.now(),
      t.id,
    ]);
    await index(x, t.id, title, t.body);
    await mark(x, 'thoughts', t.id);
  });
}

/** What a note says: the part of its row that is edited on its screen. */
export type Words = { title: string | null; body: string; body_html: string | null };
type Stored = { title: string | null; body: string | null; body_html: string | null };
const wordsNow = (db: Db, id: string) => db.first<Stored>('SELECT title, body, body_html FROM thoughts WHERE id = ?', [id]);
const sameWords = (now: Stored, w: Words) => (now.title ?? null) === w.title && (now.body ?? '') === w.body && (now.body_html ?? null) === w.body_html;

const UNSETTLED = 'unsettled:';

/**
 * Writes the words of a note that is open on its own screen, again and again while they are
 * typed (D83). `last` is what the screen wrote before, or null at the first save of an edit:
 * then the words the edit started from are kept as a version. The note is noted as unsettled,
 * with the title it had, until its links and tags have followed (`settled`).
 */
export async function putWords(db: Db, id: string, next: Words, last: Words | null): Promise<void> {
  await db.tx(async (x) => {
    const now = await x.first<Stored & { unsettled: string | null }>('SELECT title, body, body_html, (SELECT value FROM meta WHERE id = ?) AS unsettled FROM thoughts WHERE id = ?', [UNSETTLED + id, id]);
    // Deleted for good meanwhile: nothing to write to.
    if (!now || sameWords(now, next)) return;
    if (!last || !sameWords(now, last)) await keepVersion(x, id, next);
    if (now.unsettled === null) await setMeta(x, UNSETTLED + id, now.title ?? '');
    await x.run('UPDATE thoughts SET title = ?, body = ?, body_html = ?, updated_at = ? WHERE id = ?', [next.title, next.body, next.body_html, Date.now(), id]);
    await index(x, id, next.title, next.body);
    await mark(x, 'thoughts', id);
  });
}

/** The notes whose words were saved but whose links and tags have not followed yet, each with the title it had before. */
export async function unsettledNotes(db: Db): Promise<{ id: string; title: string | null }[]> {
  const rows = await db.all<{ id: string; value: string | null }>('SELECT id, value FROM meta WHERE id LIKE ?', [`${UNSETTLED}%`]);
  return rows.map((r) => ({ id: r.id.slice(UNSETTLED.length), title: r.value || null }));
}

/** Links and tags have followed these words. If more was typed meanwhile, the note stays unsettled, from the title they had. */
export async function settled(db: Db, id: string, words: Words): Promise<void> {
  await db.tx(async (x) => {
    const now = await wordsNow(x, id);
    if (now && !sameWords(now, words)) await setMeta(x, UNSETTLED + id, words.title ?? '');
    else await x.run('DELETE FROM meta WHERE id = ?', [UNSETTLED + id]);
  });
}

/** Deletes a thought's rows. Records nothing for sending. */
async function eraseThought(t: Db, id: string): Promise<void> {
  await t.run('DELETE FROM links WHERE a_id = ? OR b_id = ?', [id, id]);
  await t.run('DELETE FROM thought_tags WHERE thought_id = ?', [id]);
  await t.run('DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM thought_tags)');
  await t.run('DELETE FROM embeddings WHERE thought_id = ?', [id]);
  await t.run('DELETE FROM sync_revs WHERE id = ?', [id]);
  await t.run('DELETE FROM translations WHERE thought_id = ?', [id]);
  await t.run('DELETE FROM image_text WHERE thought_id = ?', [id]);
  await t.run('DELETE FROM versions WHERE thought_id = ?', [id]);
  if (searchIndex) await t.run('DELETE FROM thoughts_fts WHERE id = ?', [id]);
  await t.run('DELETE FROM thoughts WHERE id = ?', [id]);
}

/** Removes a thought and everything that hangs off it. */
export async function deleteThought(db: Db, id: string): Promise<void> {
  await db.tx(async (t) => {
    if (tracking) {
      const links = await t.all<{ id: string }>(`SELECT id FROM links WHERE kind = 'manual' AND (a_id = ? OR b_id = ?)`, [id, id]);
      const tagged = await t.all<{ id: string }>('SELECT id FROM thought_tags WHERE thought_id = ?', [id]);
      for (const l of links) await mark(t, 'links', l.id, true);
      for (const x of tagged) await mark(t, 'thought_tags', x.id, true);
      await mark(t, 'thoughts', id, true);
    }
    await eraseThought(t, id);
  });
}

/** Points a note at its file again, after a restore put the file back. */
export async function setMediaPath(db: Db, id: string, path: string): Promise<void> {
  await db.run('UPDATE thoughts SET media_path = ? WHERE id = ?', [path, id]);
}

export async function countThoughts(db: Db): Promise<number> {
  const r = await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM thoughts WHERE trashed_at IS NULL');
  return r?.n ?? 0;
}

// ---------- to-dos and reminders ----------

/** Puts a thought on the to-do list, optionally with a reminder time and a repeat. Clears any "done" state. */
export async function setTodo(
  db: Db,
  id: string,
  { remindAt, notifId, repeat = null, repeatUntil = null }: { remindAt: number | null; notifId: string | null; repeat?: Repeat | null; repeatUntil?: number | null },
): Promise<void> {
  const repeating = remindAt ? repeat : null;
  // The end date is the phone's own (LOCAL_THOUGHT_COLUMNS), so it is written without mark().
  await db.run(
    'UPDATE thoughts SET todo = 1, remind_at = ?, notif_id = ?, repeat = ?, repeat_until = ?, done_at = NULL, updated_at = ? WHERE id = ?',
    [remindAt, notifId, repeating, repeating ? repeatUntil : null, Date.now(), id],
  );
  await mark(db, 'thoughts', id);
}

/** Records which phone alarm belongs to a reminder. The alarm id is this phone's own business and is never sent. */
export async function setNotifId(db: Db, id: string, notifId: string | null): Promise<void> {
  await db.run('UPDATE thoughts SET notif_id = ? WHERE id = ?', [notifId, id]);
}

export async function clearTodo(db: Db, id: string): Promise<void> {
  await db.run(
    'UPDATE thoughts SET todo = 0, remind_at = NULL, notif_id = NULL, repeat = NULL, repeat_until = NULL, priority = 0, done_at = NULL, list = NULL, updated_at = ? WHERE id = ?',
    [Date.now(), id],
  );
  await mark(db, 'thoughts', id);
}

export async function setDone(db: Db, id: string, done: boolean): Promise<void> {
  if (done) {
    await db.run('UPDATE thoughts SET done_at = ?, notif_id = NULL, updated_at = ? WHERE id = ?', [Date.now(), Date.now(), id]);
  } else {
    await db.run('UPDATE thoughts SET done_at = NULL, updated_at = ? WHERE id = ?', [Date.now(), id]);
  }
  await mark(db, 'thoughts', id);
}

export async function setPriority(db: Db, id: string, important: boolean): Promise<void> {
  await db.run('UPDATE thoughts SET priority = ?, updated_at = ? WHERE id = ?', [important ? 1 : 0, Date.now(), id]);
  await mark(db, 'thoughts', id);
}

/** Open to-dos: important first, then those with a time (soonest first), then the rest, newest first. */
export async function listOpenTodos(db: Db): Promise<Thought[]> {
  return tidyAll(
    await db.all<Thought>(
      `SELECT ${COLS} FROM thoughts WHERE todo = 1 AND done_at IS NULL AND trashed_at IS NULL
       ORDER BY (remind_at IS NULL), remind_at ASC, created_at DESC`,
    ),
  );
}

export async function listDoneTodos(db: Db, limit = 100): Promise<Thought[]> {
  return tidyAll(
    await db.all<Thought>(`SELECT ${COLS} FROM thoughts WHERE todo = 1 AND done_at IS NOT NULL AND trashed_at IS NULL ORDER BY done_at DESC LIMIT ?`, [limit]),
  );
}

// ---------- meaning vectors ----------

const HEX = '0123456789abcdef';

/** A vector as hex text. PowerSync tables hold text, whole numbers and decimals only, and hex needs no helper library. */
export function vectorToHex(v: Float32Array): string {
  const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += HEX[bytes[i] >> 4] + HEX[bytes[i] & 15];
  return out;
}

export function hexToVector(hex: string): Float32Array {
  const bytes = new Uint8Array(hex.length >> 1);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  return new Float32Array(bytes.buffer, 0, bytes.length >> 2);
}

export async function saveEmbedding(db: Db, id: string, model: string, vector: Float32Array): Promise<void> {
  await db.run(
    `INSERT INTO embeddings (thought_id, model, vector) VALUES (?, ?, ?)
     ON CONFLICT (thought_id) DO UPDATE SET model = excluded.model, vector = excluded.vector`,
    [id, model, vectorToHex(vector)],
  );
}

export async function loadEmbeddings(db: Db, model: string): Promise<Map<string, Float32Array>> {
  const rows = await db.all<{ thought_id: string; vector: string }>('SELECT thought_id, vector FROM embeddings WHERE model = ?', [model]);
  const out = new Map<string, Float32Array>();
  for (const r of rows) if (typeof r.vector === 'string') out.set(r.thought_id, hexToVector(r.vector));
  return out;
}

export async function idsWithoutEmbedding(db: Db, model: string): Promise<string[]> {
  const rows = await db.all<{ id: string }>(
    `SELECT t.id FROM thoughts t LEFT JOIN embeddings e ON e.thought_id = t.id AND e.model = ?
     WHERE e.thought_id IS NULL AND t.trashed_at IS NULL ORDER BY t.created_at DESC`,
    [model],
  );
  return rows.map((r) => r.id);
}

/** Forgets one note's vector, when its words changed while the model was away; it gets a new one later. */
export async function forgetEmbedding(db: Db, id: string): Promise<void> {
  await db.run('DELETE FROM embeddings WHERE thought_id = ?', [id]);
}

export async function dropEmbeddings(db: Db): Promise<void> {
  await db.run('DELETE FROM embeddings');
}

// ---------- English versions ----------

/** Saves a note's English version (or, with lang 'en', records that it needs none) and makes it searchable. */
export async function saveTranslation(db: Db, id: string, lang: string, title: string | null, body: string | null): Promise<void> {
  await db.run(
    `INSERT INTO translations (thought_id, lang, title, body) VALUES (?, ?, ?, ?)
     ON CONFLICT (thought_id) DO UPDATE SET lang = excluded.lang, title = excluded.title, body = excluded.body`,
    [id, lang, title, body],
  );
  const t = await db.first<{ title: string | null; body: string | null }>('SELECT title, body FROM thoughts WHERE id = ?', [id]);
  if (t) await index(db, id, t.title, t.body ?? '');
}

export async function idsWithoutTranslation(db: Db, limit = 300): Promise<string[]> {
  const rows = await db.all<{ id: string }>(
    `SELECT t.id FROM thoughts t LEFT JOIN translations x ON x.thought_id = t.id
     WHERE x.thought_id IS NULL AND t.trashed_at IS NULL ORDER BY t.created_at DESC LIMIT ?`,
    [limit],
  );
  return rows.map((r) => r.id);
}

export async function dropTranslations(db: Db): Promise<void> {
  await db.run('DELETE FROM translations');
  await reindexSearch(db);
}

// ---------- links ----------

export function listLinks(db: Db): Promise<Link[]> {
  return db.all<Link>('SELECT a_id, b_id, kind, weight FROM links');
}

/** Writes a link. Records nothing for sending. */
async function writeLink(db: Db, x: string, y: string, kind: LinkKind, weight: number): Promise<string | null> {
  if (x === y) return null;
  const [a, b] = order(x, y);
  const id = `${a}:${b}`;
  const existing = await db.first<{ kind: LinkKind }>('SELECT kind FROM links WHERE id = ?', [id]);
  if (!existing) {
    await db.run('INSERT INTO links (id, a_id, b_id, kind, weight) VALUES (?, ?, ?, ?, ?)', [id, a, b, kind, weight]);
  } else if (existing.kind === 'manual' && kind === 'auto') {
    // Keep the person's own link exactly as it is.
  } else {
    await db.run('UPDATE links SET kind = ?, weight = ? WHERE id = ?', [kind, weight, id]);
  }
  return id;
}

/** Adds a link or updates its weight. A manual link is never downgraded to an automatic one. */
export async function upsertLink(db: Db, x: string, y: string, kind: LinkKind, weight: number): Promise<void> {
  const id = await writeLink(db, x, y, kind, weight);
  // Only links the person made are sent. Automatic ones are worked out again on each phone.
  if (id && kind === 'manual') await mark(db, 'links', id);
}

export async function removeLink(db: Db, x: string, y: string): Promise<void> {
  const [a, b] = order(x, y);
  await db.run('DELETE FROM links WHERE id = ?', [`${a}:${b}`]);
  await mark(db, 'links', `${a}:${b}`, true);
}

export type Neighbour = Thought & { link_kind: LinkKind; weight: number };

export async function neighboursOf(db: Db, id: string): Promise<Neighbour[]> {
  return tidyAll(
    await db.all<Neighbour>(
      `SELECT ${T_COLS}, l.kind AS link_kind, l.weight AS weight
       FROM links l JOIN thoughts t ON t.id = CASE WHEN l.a_id = ? THEN l.b_id ELSE l.a_id END
       WHERE (l.a_id = ? OR l.b_id = ?) AND t.trashed_at IS NULL
       ORDER BY (l.kind = 'manual') DESC, l.weight DESC`,
      [id, id, id],
    ),
  );
}

export async function replaceAutoLinks(db: Db, links: { a: string; b: string; score: number }[]): Promise<void> {
  await db.tx(async (t) => {
    await t.run(`DELETE FROM links WHERE kind = 'auto'`);
    for (const l of links) await upsertLink(t, l.a, l.b, 'auto', l.score);
  });
}

// ---------- tags ----------

export function tagsOf(db: Db, thoughtId: string): Promise<Tag[]> {
  return db.all<Tag>(
    `SELECT g.id, g.name FROM thought_tags tt JOIN tags g ON g.id = tt.tag_id
     WHERE tt.thought_id = ? ORDER BY g.name`,
    [thoughtId],
  );
}

export function allTagPairs(db: Db): Promise<{ thought_id: string; name: string }[]> {
  return db.all(`SELECT tt.thought_id, g.name FROM thought_tags tt JOIN tags g ON g.id = tt.tag_id`);
}

export async function addTag(db: Db, thoughtId: string, rawName: string): Promise<void> {
  const name = rawName.trim().replace(/^#+/, '').slice(0, 32);
  if (!name) return;
  let tag = await db.first<{ id: string }>('SELECT id FROM tags WHERE lower(name) = lower(?)', [name]);
  if (!tag) {
    tag = { id: makeId() };
    await db.run('INSERT INTO tags (id, name) VALUES (?, ?)', [tag.id, name]);
    await mark(db, 'tags', tag.id);
  }
  const id = `${thoughtId}:${tag.id}`;
  const has = await db.first<{ id: string }>('SELECT id FROM thought_tags WHERE id = ?', [id]);
  if (!has) {
    await db.run('INSERT INTO thought_tags (id, thought_id, tag_id) VALUES (?, ?, ?)', [id, thoughtId, tag.id]);
    await mark(db, 'thought_tags', id);
  }
}

export async function removeTag(db: Db, thoughtId: string, tagId: string): Promise<void> {
  await db.run('DELETE FROM thought_tags WHERE id = ?', [`${thoughtId}:${tagId}`]);
  await mark(db, 'thought_tags', `${thoughtId}:${tagId}`, true);
  const used = await db.first<{ id: string }>('SELECT id FROM thought_tags WHERE tag_id = ? LIMIT 1', [tagId]);
  if (!used) {
    await db.run('DELETE FROM tags WHERE id = ?', [tagId]);
    await mark(db, 'tags', tagId, true);
  }
}

/** Every plain tag (not an @person) on a live note, with how many notes carry it, most used first. */
export function tagCounts(db: Db): Promise<{ name: string; n: number }[]> {
  return db.all(
    `SELECT g.name AS name, COUNT(*) AS n FROM thought_tags tt
     JOIN tags g ON g.id = tt.tag_id JOIN thoughts t ON t.id = tt.thought_id
     WHERE t.trashed_at IS NULL AND g.name NOT LIKE '@%'
     GROUP BY g.id ORDER BY n DESC, lower(g.name)`,
  );
}

/**
 * Existing tags a note could take: those starting with what was typed first, then those containing it,
 * most used first. With nothing typed, the most used. Never a tag the note has, and never an @person.
 */
export async function tagSuggestions(db: Db, thoughtId: string, typed: string, limit = 5): Promise<string[]> {
  const mine = new Set((await tagsOf(db, thoughtId)).map((g) => g.name.toLowerCase()));
  const t = typed.trim().replace(/^#+/, '').toLowerCase();
  const rows = await tagCounts(db);
  const starts: string[] = [];
  const has: string[] = [];
  for (const r of rows) {
    const n = r.name.toLowerCase();
    if (mine.has(n)) continue;
    if (!t || n.startsWith(t)) starts.push(r.name);
    else if (n.includes(t)) has.push(r.name);
  }
  return [...starts, ...has].slice(0, limit);
}

/** Pins or unpins many thoughts in one pass. */
export async function setPinnedMany(db: Db, ids: string[], pinned: boolean): Promise<void> {
  await db.tx(async (t) => {
    for (const id of ids) await setPinned(t, id, pinned);
  });
}

/** Gives the same tag to many thoughts in one pass. */
export async function addTagMany(db: Db, ids: string[], name: string): Promise<void> {
  await db.tx(async (t) => {
    for (const id of ids) await addTag(t, id, name);
  });
}

/** Puts many thoughts on the to-do list (those already on it are left alone). */
export async function addTodoMany(db: Db, ids: string[]): Promise<number> {
  let added = 0;
  await db.tx(async (t) => {
    for (const id of ids) {
      const row = await t.first<{ todo: number | null }>('SELECT todo FROM thoughts WHERE id = ? AND trashed_at IS NULL', [id]);
      if (!row || row.todo === 1) continue;
      await setTodo(t, id, { remindAt: null, notifId: null });
      added += 1;
    }
  });
  return added;
}

// ---------- this phone's own marks: pinned, trash, remember, parked, focus ----------
// None of these are sent to Engram Cloud, so they record nothing for sending.

export async function setPinned(db: Db, id: string, pinned: boolean): Promise<void> {
  await db.run('UPDATE thoughts SET pinned = ? WHERE id = ?', [pinned ? Date.now() : null, id]);
}

/** Moves a thought to the trash. It stays there, with its links, until it is put back or thrown away. */
export async function trashThought(db: Db, id: string): Promise<void> {
  await db.run('UPDATE thoughts SET trashed_at = ?, notif_id = NULL, pinned = NULL WHERE id = ?', [Date.now(), id]);
  if (searchIndex) await db.run('DELETE FROM thoughts_fts WHERE id = ?', [id]);
}

export async function restoreThought(db: Db, id: string): Promise<void> {
  await db.run('UPDATE thoughts SET trashed_at = NULL WHERE id = ?', [id]);
  const t = await db.first<{ title: string | null; body: string | null }>('SELECT title, body FROM thoughts WHERE id = ?', [id]);
  if (t) await index(db, id, t.title, t.body ?? '');
}

/** What is in the trash, most recently thrown away first. `before` limits it to things trashed earlier than that. */
export async function listTrash(db: Db, before?: number): Promise<Thought[]> {
  return tidyAll(
    await db.all<Thought>(
      `SELECT ${COLS} FROM thoughts WHERE trashed_at IS NOT NULL ${before ? 'AND trashed_at < ?' : ''} ORDER BY trashed_at DESC`,
      before ? [before] : [],
    ),
  );
}

/** Sets when a thought next comes back ("Remember this"), or clears it with nulls. */
export async function setRecall(db: Db, id: string, step: number | null, at: number | null): Promise<void> {
  await db.run('UPDATE thoughts SET recall_step = ?, recall_at = ? WHERE id = ?', [step, at, id]);
}

/** Parks a to-do under Waiting or Someday, or brings it back with null. */
export async function setList(db: Db, id: string, list: TodoList | null): Promise<void> {
  await db.run('UPDATE thoughts SET list = ? WHERE id = ?', [list, id]);
}

export async function addFocus(db: Db, id: string, minutes: number): Promise<void> {
  await db.run('UPDATE thoughts SET focus_min = coalesce(focus_min, 0) + ? WHERE id = ?', [minutes, id]);
}

/** The newest thought with exactly this title, ignoring capitals. Used by [[links]]. */
export async function findByTitle(db: Db, title: string): Promise<Thought | null> {
  const t = await db.first<Thought>(
    `SELECT ${COLS} FROM thoughts WHERE lower(title) = lower(?) AND trashed_at IS NULL ORDER BY created_at DESC LIMIT 1`,
    [title.trim()],
  );
  return t ? tidy(t) : null;
}

/** Thoughts whose words mention [[title]]. */
export async function mentioning(db: Db, title: string): Promise<Thought[]> {
  return tidyAll(
    await db.all<Thought>(`SELECT ${COLS} FROM thoughts WHERE lower(body) LIKE ? AND trashed_at IS NULL`, [
      `%[[${title.trim().toLowerCase().replace(/[%_]/g, '')}]]%`,
    ]),
  );
}

/** Live notes whose title or words contain `title` anywhere. The caller keeps the whole-word ones. */
export async function mentionsOf(db: Db, title: string, limit = 200): Promise<Thought[]> {
  const t = title.trim().toLowerCase().replace(/[%_]/g, '');
  if (!t) return [];
  return tidyAll(
    await db.all<Thought>(`SELECT ${COLS} FROM thoughts WHERE lower(body) LIKE ? AND trashed_at IS NULL ORDER BY created_at DESC LIMIT ?`, [`%${t}%`, limit]),
  );
}

/**
 * What else a search could have matched in these notes: the words read from
 * their pictures and their English versions. One query each.
 */
export async function imageTextFor(db: Db, ids: string[]): Promise<Map<string, { seen: string | null; en_title: string | null; en_body: string | null }>> {
  const out = new Map<string, { seen: string | null; en_title: string | null; en_body: string | null }>();
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    const qs = chunk.map(() => '?').join(', ');
    const seen = await db.all<{ thought_id: string; text: string }>(`SELECT thought_id, text FROM image_text WHERE thought_id IN (${qs})`, chunk);
    const en = await db.all<{ thought_id: string; title: string | null; body: string | null }>(`SELECT thought_id, title, body FROM translations WHERE thought_id IN (${qs})`, chunk);
    for (const s of seen) out.set(s.thought_id, { seen: s.text || null, en_title: null, en_body: null });
    for (const e of en) out.set(e.thought_id, { seen: out.get(e.thought_id)?.seen ?? null, en_title: e.title, en_body: e.body });
  }
  return out;
}

// ---------- words read from pictures ----------

export async function saveImageText(db: Db, id: string, text: string): Promise<void> {
  await db.run('INSERT INTO image_text (thought_id, text) VALUES (?, ?) ON CONFLICT (thought_id) DO UPDATE SET text = excluded.text', [id, text]);
  const t = await db.first<{ title: string | null; body: string | null }>('SELECT title, body FROM thoughts WHERE id = ?', [id]);
  if (t) await index(db, id, t.title, t.body ?? '');
}

export async function imagesNotRead(db: Db, limit = 200): Promise<{ id: string; media_path: string }[]> {
  return db.all(
    `SELECT t.id, t.media_path FROM thoughts t LEFT JOIN image_text o ON o.thought_id = t.id
     WHERE t.kind = 'image' AND t.media_path IS NOT NULL AND o.thought_id IS NULL AND t.trashed_at IS NULL
     ORDER BY t.created_at DESC LIMIT ?`,
    [limit],
  );
}

// ---------- pairs the person said are not related ----------

export async function dismissPair(db: Db, x: string, y: string): Promise<void> {
  const [a, b] = order(x, y);
  await db.run('INSERT INTO dismissed_links (id) VALUES (?) ON CONFLICT (id) DO NOTHING', [`${a}:${b}`]);
  // If Engram had linked them by itself, that link goes too.
  await db.run(`DELETE FROM links WHERE id = ? AND kind = 'auto'`, [`${a}:${b}`]);
}

export async function dismissedPairs(db: Db): Promise<Set<string>> {
  return new Set((await db.all<{ id: string }>('SELECT id FROM dismissed_links')).map((r) => r.id));
}

// ---------- notebooks (#15) ----------
// Kept on this phone like projects. A note's notebook_id is a LOCAL_THOUGHT_COLUMN, written without
// mark() and without touching updated_at (moving a note is not editing it).

const NB_COLS = 'n.id, n.name, n.color, n.position, n.archived_at, n.created_at, n.updated_at';

/** Every notebook, in the person's order, with its count of notes not in the trash. Archived ones only when asked. */
export async function listNotebooks(db: Db, { archived = false }: { archived?: boolean } = {}): Promise<Notebook[]> {
  return db.all<Notebook>(
    `SELECT ${NB_COLS}, (SELECT COUNT(*) FROM thoughts t WHERE t.notebook_id = n.id AND ${LIVE}) AS count
     FROM notebooks n ${archived ? '' : 'WHERE n.archived_at IS NULL'} ORDER BY n.position, n.created_at`,
  );
}

export async function getNotebook(db: Db, id: string): Promise<Notebook | null> {
  return db.first<Notebook>(`SELECT ${NB_COLS}, (SELECT COUNT(*) FROM thoughts t WHERE t.notebook_id = n.id AND ${LIVE}) AS count FROM notebooks n WHERE n.id = ?`, [id]);
}

/** Makes a notebook at the end of the list and returns it. */
export async function createNotebook(db: Db, name: string, color: number, id: string = makeId()): Promise<Notebook> {
  const now = Date.now();
  const last = await db.first<{ p: number | null }>('SELECT MAX(position) AS p FROM notebooks');
  const position = (last?.p ?? -1) + 1;
  await db.run('INSERT INTO notebooks (id, name, color, position, archived_at, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)', [id, name.trim(), color, position, now, now]);
  return { id, name: name.trim(), color, position, archived_at: null, created_at: now, updated_at: now, count: 0 };
}

/** Renames, recolours, archives or brings back a notebook. */
export async function updateNotebook(db: Db, id: string, p: { name?: string; color?: number; archived?: boolean }): Promise<void> {
  const n = await getNotebook(db, id);
  if (!n) return;
  const archived_at = p.archived === undefined ? n.archived_at : p.archived ? (n.archived_at ?? Date.now()) : null;
  await db.run('UPDATE notebooks SET name = ?, color = ?, archived_at = ?, updated_at = ? WHERE id = ?', [
    p.name?.trim() || n.name,
    p.color ?? n.color,
    archived_at,
    Date.now(),
    id,
  ]);
}

/** Moves a notebook one place up (-1) or down (+1) in the list. */
export async function moveNotebook(db: Db, id: string, by: -1 | 1): Promise<void> {
  const all = await listNotebooks(db, { archived: true });
  const i = all.findIndex((n) => n.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= all.length) return;
  [all[i], all[j]] = [all[j], all[i]];
  await db.tx(async (t) => {
    for (let k = 0; k < all.length; k++) await t.run('UPDATE notebooks SET position = ? WHERE id = ?', [k, all[k].id]);
  });
}

/**
 * Deletes a notebook. Its notes are never lost: they move to Inbox. Returns their ids,
 * so Undo can put the notebook back with `restoreNotebook`. To delete the notes too,
 * move them to the trash first (removeThought), then call this.
 */
export async function deleteNotebook(db: Db, id: string): Promise<{ notebook: Notebook; ids: string[] } | null> {
  const notebook = await getNotebook(db, id);
  if (!notebook) return null;
  const ids = (await db.all<{ id: string }>('SELECT id FROM thoughts WHERE notebook_id = ?', [id])).map((r) => r.id);
  await db.tx(async (t) => {
    await t.run('UPDATE thoughts SET notebook_id = NULL WHERE notebook_id = ?', [id]);
    await t.run('DELETE FROM notebooks WHERE id = ?', [id]);
  });
  return { notebook, ids };
}

/** Undoes deleteNotebook: the notebook comes back where it was, with the same notes. */
export async function restoreNotebook(db: Db, n: Notebook, ids: string[]): Promise<void> {
  await db.tx(async (t) => {
    if (!(await t.first<{ id: string }>('SELECT id FROM notebooks WHERE id = ?', [n.id]))) {
      await t.run('INSERT INTO notebooks (id, name, color, position, archived_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        n.id,
        n.name,
        n.color,
        n.position,
        n.archived_at,
        n.created_at,
        Date.now(),
      ]);
    }
    for (const id of ids) await t.run('UPDATE thoughts SET notebook_id = ? WHERE id = ? AND notebook_id IS NULL', [n.id, id]);
  });
}

/** Puts notes in a notebook, or in Inbox with null. */
export async function setNotebook(db: Db, ids: string[], notebookId: string | null): Promise<void> {
  await db.tx(async (t) => {
    for (const id of ids) await t.run('UPDATE thoughts SET notebook_id = ? WHERE id = ?', [notebookId, id]);
  });
}

/** Puts back notebooks from a backup that are not here yet (same id). Returns how many were added. */
export async function insertNotebooks(db: Db, list: Omit<Notebook, 'count'>[]): Promise<number> {
  let added = 0;
  for (const n of list) {
    if (!n?.id || !n.name || (await db.first<{ id: string }>('SELECT id FROM notebooks WHERE id = ?', [n.id]))) continue;
    await db.run('INSERT INTO notebooks (id, name, color, position, archived_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      n.id,
      n.name,
      n.color ?? 0,
      n.position ?? 0,
      n.archived_at ?? null,
      n.created_at ?? Date.now(),
      n.updated_at ?? Date.now(),
    ]);
    added += 1;
  }
  return added;
}

// ---------- groups the person has named or made into projects ----------

type ProjectRow = { id: string; name: string | null; goal: string | null; due_at: number | null; members: string | null; notif_id: string | null };

export async function listProjects(db: Db): Promise<Project[]> {
  const rows = await db.all<ProjectRow>('SELECT id, name, goal, due_at, members, notif_id FROM projects');
  return rows.map((r) => {
    let members: string[] = [];
    try {
      const m = JSON.parse(r.members ?? '[]');
      if (Array.isArray(m)) members = m.filter((x) => typeof x === 'string');
    } catch {
      members = [];
    }
    return { id: r.id, name: r.name, goal: r.goal, due_at: r.due_at, members, notif_id: r.notif_id };
  });
}

/** Saves what the person said about a group. Pass the id of the one being changed, or none to make a new one. */
export async function saveProject(db: Db, p: Omit<Project, 'id'> & { id?: string }): Promise<string> {
  const now = Date.now();
  const members = JSON.stringify(p.members);
  if (p.id && (await db.first<{ id: string }>('SELECT id FROM projects WHERE id = ?', [p.id]))) {
    await db.run('UPDATE projects SET name = ?, goal = ?, due_at = ?, members = ?, notif_id = ?, updated_at = ? WHERE id = ?', [
      p.name, p.goal, p.due_at, members, p.notif_id, now, p.id,
    ]);
    return p.id;
  }
  const id = p.id ?? makeId();
  await db.run('INSERT INTO projects (id, name, goal, due_at, members, notif_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    id, p.name, p.goal, p.due_at, members, p.notif_id, now, now,
  ]);
  return id;
}

export async function deleteProject(db: Db, id: string): Promise<void> {
  await db.run('DELETE FROM projects WHERE id = ?', [id]);
}

// ---------- usage counts (derived, local, never synced) ----------

/** Adds to today's tally for one metric. */
export async function addUsage(db: Db, day: string, metric: number, n = 1): Promise<void> {
  const has = await db.first<{ uses: number }>('SELECT uses FROM usage_counts WHERE day = ? AND metric = ?', [day, metric]);
  if (has) await db.run('UPDATE usage_counts SET uses = uses + ? WHERE day = ? AND metric = ?', [n, day, metric]);
  else await db.run('INSERT INTO usage_counts (day, metric, uses) VALUES (?, ?, ?)', [day, metric, n]);
}

/** Days with counts waiting, oldest first. */
export async function usageDays(db: Db): Promise<string[]> {
  return (await db.all<{ day: string }>('SELECT DISTINCT day FROM usage_counts ORDER BY day')).map((r) => r.day);
}

export async function usageFor(db: Db, day: string): Promise<{ metric: number; uses: number }[]> {
  return db.all<{ metric: number; uses: number }>('SELECT metric, uses FROM usage_counts WHERE day = ? ORDER BY metric', [day]);
}

/** Deletes one day's counts, or all of them. */
export async function clearUsage(db: Db, day?: string): Promise<void> {
  if (day) await db.run('DELETE FROM usage_counts WHERE day = ?', [day]);
  else await db.run('DELETE FROM usage_counts');
}

/** When the oldest note still kept was made, for the "installed for" range. */
export async function firstThoughtAt(db: Db): Promise<number | null> {
  const r = await db.first<{ at: number | null }>('SELECT MIN(created_at) AS at FROM thoughts WHERE trashed_at IS NULL');
  return r?.at ?? null;
}

// ---------- version history (#59) ----------

export type Version = { id: string; thought_id: string; at: number; saved_at: number; title: string | null; body: string | null; body_html: string | null };

/**
 * Before a note's text changes, keeps the text it had as a version, unless
 * the last version is under two minutes old (the edit is still going on).
 */
async function keepVersion(db: Db, id: string, next: { title: string | null; body: string; body_html: string | null }): Promise<void> {
  const now = await db.first<{ title: string | null; body: string | null; body_html: string | null; created_at: number; updated_at: number | null }>(
    'SELECT title, body, body_html, created_at, updated_at FROM thoughts WHERE id = ?',
    [id],
  );
  if (!now) return;
  if ((now.title ?? null) === (next.title ?? null) && (now.body ?? '') === next.body && (now.body_html ?? null) === (next.body_html ?? null)) return;
  const at = Date.now();
  const last = await db.first<{ saved_at: number }>('SELECT saved_at FROM versions WHERE thought_id = ? ORDER BY saved_at DESC LIMIT 1', [id]);
  if (last && at - last.saved_at < VERSION_GAP_MS) return;
  await db.run('INSERT INTO versions (id, thought_id, at, saved_at, title, body, body_html) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    makeId(),
    id,
    now.updated_at ?? now.created_at,
    at,
    now.title,
    now.body,
    now.body_html,
  ]);
}

/** A note's versions, newest first. */
export async function versionsOf(db: Db, id: string): Promise<Version[]> {
  return db.all<Version>('SELECT id, thought_id, at, saved_at, title, body, body_html FROM versions WHERE thought_id = ? ORDER BY saved_at DESC, at DESC', [id]);
}

/** Every version, for the full backup. */
export async function allVersions(db: Db): Promise<Version[]> {
  return db.all<Version>('SELECT id, thought_id, at, saved_at, title, body, body_html FROM versions ORDER BY thought_id, saved_at');
}

/** Puts versions back from a backup, keeping any already here. */
export async function addVersions(db: Db, rows: Version[]): Promise<void> {
  for (const v of rows) {
    await db.run('INSERT OR IGNORE INTO versions (id, thought_id, at, saved_at, title, body, body_html) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      v.id,
      v.thought_id,
      v.at,
      v.saved_at ?? v.at,
      v.title ?? null,
      v.body ?? null,
      v.body_html ?? null,
    ]);
  }
}

/** Puts a version's text back. The current text is kept as a version first, whatever its age. */
export async function restoreVersion(db: Db, v: Version): Promise<void> {
  const now = await db.first<{ title: string | null; body: string | null; body_html: string | null; created_at: number; updated_at: number | null }>(
    'SELECT title, body, body_html, created_at, updated_at FROM thoughts WHERE id = ?',
    [v.thought_id],
  );
  if (!now) return;
  await db.run('INSERT INTO versions (id, thought_id, at, saved_at, title, body, body_html) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    makeId(),
    v.thought_id,
    now.updated_at ?? now.created_at,
    Date.now(),
    now.title,
    now.body,
    now.body_html,
  ]);
  // The current text is already kept, so this write adds no second version.
  await db.run('UPDATE thoughts SET title = ?, body = ?, body_html = ?, updated_at = ? WHERE id = ?', [v.title, v.body ?? '', v.body_html, Date.now(), v.thought_id]);
  await index(db, v.thought_id, v.title, v.body ?? '');
  await mark(db, 'thoughts', v.thought_id);
}

/** Thins every note's versions: all for 90 days, then one a day, at most 200. */
export async function thinAllVersions(db: Db, now: number = Date.now()): Promise<number> {
  const rows = await db.all<{ id: string; thought_id: string; saved_at: number }>('SELECT id, thought_id, saved_at FROM versions');
  const byNote = new Map<string, VersionRow[]>();
  for (const r of rows) {
    const list = byNote.get(r.thought_id) ?? [];
    list.push({ id: r.id, at: r.saved_at });
    byNote.set(r.thought_id, list);
  }
  let gone = 0;
  for (const list of byNote.values()) {
    for (const id of thinVersions(list, now)) {
      await db.run('DELETE FROM versions WHERE id = ?', [id]);
      gone += 1;
    }
  }
  return gone;
}

// ---------- daily note (#58) ----------

/** The live note that is a day's daily note, if there is one. `key` is the meta key, `daily:YYYY-MM-DD`. */
export async function dailyNote(db: Db, key: string): Promise<Thought | null> {
  const id = await getMeta(db, key);
  if (!id) return null;
  const t = await getThought(db, id);
  return t && t.trashed_at == null ? t : null;
}

/** The newest live daily note from a day before `key`. */
export async function dailyNoteBefore(db: Db, key: string): Promise<Thought | null> {
  const rows = await db.all<{ id: string; value: string }>("SELECT id, value FROM meta WHERE id LIKE 'daily:%' AND id < ? ORDER BY id DESC LIMIT 30", [key]);
  for (const r of rows) {
    const t = await getThought(db, r.value);
    if (t && t.trashed_at == null) return t;
  }
  return null;
}

/** Live notes made between two times, oldest first. */
export async function madeBetween(db: Db, from: number, to: number, limit = 200): Promise<Thought[]> {
  return tidyAll(await db.all<Thought>(`SELECT ${T_COLS}, ${EN} FROM thoughts t ${EN_JOIN} WHERE ${LIVE} AND t.created_at >= ? AND t.created_at < ? ORDER BY t.created_at ASC LIMIT ?`, [from, to, limit]));
}

// ---------- settings ----------

export async function getMeta(db: Db, key: string): Promise<string | null> {
  const r = await db.first<{ value: string }>('SELECT value FROM meta WHERE id = ?', [key]);
  return r?.value ?? null;
}

export async function setMeta(db: Db, key: string, value: string): Promise<void> {
  const has = await db.first<{ id: string }>('SELECT id FROM meta WHERE id = ?', [key]);
  if (has) await db.run('UPDATE meta SET value = ? WHERE id = ?', [value, key]);
  else await db.run('INSERT INTO meta (id, value) VALUES (?, ?)', [key, value]);
}

/** Deletes every thought and what hangs off them. Settings stay. */
export async function wipeAll(db: Db): Promise<void> {
  await db.tx(async (t) => {
    if (tracking) {
      // Deleting everything here deletes it from the cloud copy and the person's other phones too.
      for (const [tbl, where] of [['thought_tags', ''], ['tags', ''], ['links', ` WHERE kind = 'manual'`], ['thoughts', '']] as const) {
        for (const r of await t.all<{ id: string }>(`SELECT id FROM ${tbl}${where}`)) await mark(t, tbl, r.id, true);
      }
    }
    for (const table of ['links', 'thought_tags', 'tags', 'embeddings', 'sync_revs', 'translations', 'image_text', 'versions', 'dismissed_links', 'projects', 'notebooks', 'thoughts']) await t.run(`DELETE FROM ${table}`);
    if (searchIndex) await t.run('DELETE FROM thoughts_fts');
  });
}

// ---------- Engram Cloud: what to send, and applying what comes back ----------

export type OutboxEntry = { tbl: SyncTable; id: string; del: number; n: number };
export type SyncOp = { t: SyncTable; id: string; del?: boolean; base?: number | null; row?: Record<string, unknown> };

/** Queues every thought, hand-made link and tag for sending. Used when sync is first turned on. */
export async function markEverything(db: Db): Promise<void> {
  await db.tx(async (t) => {
    for (const [tbl, where] of [['thoughts', 'true'], ['links', `kind = 'manual'`], ['tags', 'true'], ['thought_tags', 'true']] as const) {
      await t.run(`INSERT INTO outbox (tbl, id, del, n) SELECT '${tbl}', id, 0, 1 FROM ${tbl} WHERE ${where} ON CONFLICT (tbl, id) DO NOTHING`);
    }
  });
}

export function outboxEntries(db: Db, limit = 200): Promise<OutboxEntry[]> {
  // Thoughts first, so a link or tag never arrives before the thought it belongs to.
  return db.all<OutboxEntry>(
    `SELECT tbl, id, del, n FROM outbox ORDER BY CASE tbl WHEN 'thoughts' THEN 0 WHEN 'tags' THEN 1 ELSE 2 END LIMIT ?`,
    [limit],
  );
}

export async function outboxCount(db: Db): Promise<number> {
  return (await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM outbox'))?.n ?? 0;
}

/** Forgets a sent change, unless the row changed again while it was being sent. */
export async function clearOutbox(db: Db, e: OutboxEntry): Promise<void> {
  await db.run('DELETE FROM outbox WHERE tbl = ? AND id = ? AND n = ?', [e.tbl, e.id, e.n]);
}

export async function isQueued(db: Db, tbl: SyncTable, id: string): Promise<boolean> {
  return !!(await db.first<{ id: string }>('SELECT id FROM outbox WHERE tbl = ? AND id = ?', [tbl, id]));
}

/** Empties the sync bookkeeping. The thoughts themselves are untouched. */
export async function resetSync(db: Db): Promise<void> {
  await db.run('DELETE FROM outbox');
  await db.run('DELETE FROM sync_revs');
}

export async function getRev(db: Db, id: string): Promise<number | null> {
  return (await db.first<{ rev: number }>('SELECT rev FROM sync_revs WHERE id = ?', [id]))?.rev ?? null;
}

export async function setRev(db: Db, id: string, rev: number): Promise<void> {
  await db.run('INSERT INTO sync_revs (id, rev) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET rev = excluded.rev', [id, rev]);
}

/** One queued change as the cloud expects it. Null when the row no longer exists and is not marked deleted. */
export async function buildOp(db: Db, e: OutboxEntry): Promise<SyncOp | null> {
  if (e.del) return { t: e.tbl, id: e.id, del: true };
  if (e.tbl === 'thoughts') {
    const t = await getThought(db, e.id);
    if (!t) return null;
    const row: Record<string, unknown> = {};
    for (const c of SYNCED_THOUGHT_COLUMNS) row[c] = t[c];
    return { t: 'thoughts', id: e.id, base: await getRev(db, e.id), row };
  }
  if (e.tbl === 'links') {
    const l = await db.first<Link>(`SELECT a_id, b_id, kind, weight FROM links WHERE id = ? AND kind = 'manual'`, [e.id]);
    return l ? { t: 'links', id: e.id, row: { a_id: l.a_id, b_id: l.b_id, weight: l.weight } } : null;
  }
  if (e.tbl === 'tags') {
    const g = await db.first<Tag>('SELECT id, name FROM tags WHERE id = ?', [e.id]);
    return g ? { t: 'tags', id: e.id, row: { name: g.name } } : null;
  }
  const x = await db.first<{ thought_id: string; tag_id: string }>('SELECT thought_id, tag_id FROM thought_tags WHERE id = ?', [e.id]);
  return x ? { t: 'thought_tags', id: e.id, row: x } : null;
}

/**
 * Applies one row that came from the cloud, using only writes that record
 * nothing for sending back (and without switching tracking off, so an edit the
 * person makes at the same moment is still recorded). Returns the thought id it touched, if any. A row that is waiting to be
 * sent from this phone is left alone, so the next push can detect the conflict.
 */
export async function applyRemote(db: Db, r: Record<string, unknown> & { t: SyncTable; id: string; deleted?: boolean }): Promise<string | null> {
  if (await isQueued(db, r.t, r.id)) return null;
  {
    if (r.t === 'thoughts') {
      const existing = await getThought(db, r.id);
      if (r.deleted) {
        if (existing) await db.tx((t) => eraseThought(t, r.id));
        return existing ? r.id : null;
      }
      const cols = SYNCED_THOUGHT_COLUMNS;
      if (existing) {
        await db.run(`UPDATE thoughts SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...cols.map((c) => r[c] ?? null), r.id]);
      } else {
        await db.run(`INSERT INTO thoughts (id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})`, [r.id, ...cols.map((c) => r[c] ?? null)]);
      }
      await index(db, r.id, (r.title as string | null) ?? null, (r.body as string | null) ?? '');
      if (typeof r.revision === 'number') await setRev(db, r.id, r.revision);
      return r.id;
    }
    if (r.t === 'links') {
      if (r.deleted) await db.run('DELETE FROM links WHERE id = ?', [r.id]);
      else await writeLink(db, String(r.a_id), String(r.b_id), 'manual', Number(r.weight ?? 1));
      return null;
    }
    if (r.t === 'tags') {
      const has = await db.first<{ id: string }>('SELECT id FROM tags WHERE id = ?', [r.id]);
      if (r.deleted) await db.run('DELETE FROM tags WHERE id = ?', [r.id]);
      else if (has) await db.run('UPDATE tags SET name = ? WHERE id = ?', [r.name, r.id]);
      else await db.run('INSERT INTO tags (id, name) VALUES (?, ?)', [r.id, r.name]);
      return null;
    }
    const has = await db.first<{ id: string }>('SELECT id FROM thought_tags WHERE id = ?', [r.id]);
    if (r.deleted) await db.run('DELETE FROM thought_tags WHERE id = ?', [r.id]);
    else if (!has) await db.run('INSERT INTO thought_tags (id, thought_id, tag_id) VALUES (?, ?, ?)', [r.id, r.thought_id, r.tag_id]);
    return typeof r.thought_id === 'string' ? r.thought_id : null;
  }
}
