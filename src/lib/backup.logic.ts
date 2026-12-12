/**
 * The parts of a backup that need no phone: what goes into backup.json and how
 * it is put back. Kept apart from backup.ts so scripts/check.ts can run a full
 * export-to-import round trip in Node.
 */
import type { Db } from '@/db/db';
import { movePictures, ownPictures } from './pictures.logic';
import * as repo from '@/db/repo';
import type { Link, Notebook, Thought } from '@/db/types';

export type Backup = {
  app: 'engram';
  version: 1;
  exported_at: number;
  thoughts: Thought[];
  links: Link[];
  tags: { thought_id: string; name: string }[];
  /** Since 0.12. Older backups have none, and their notes restore into Inbox. */
  notebooks?: Omit<Notebook, 'count'>[];
  /** Since 0.14, in the full backup (.zip) only: earlier versions of notes' text. */
  versions?: repo.Version[];
};

/** Everything in the database a backup carries: notes (the trash included), links, tags and notebooks. */
export async function makeBackup(db: Db, now: number = Date.now(), { versions = false }: { versions?: boolean } = {}): Promise<Backup> {
  const [live, trash, links, tags, books] = await Promise.all([
    repo.listThoughts(db, { limit: 100000 }),
    repo.listTrash(db),
    repo.listLinks(db),
    repo.allTagPairs(db),
    repo.listNotebooks(db, { archived: true }),
  ]);
  // The alarm id belongs to this phone and means nothing on another.
  const thoughts = [...live, ...trash].map((t) => ({ ...t, notif_id: null }));
  const notebooks = books.map(({ count: _count, ...n }) => n);
  const backup: Backup = { app: 'engram', version: 1, exported_at: now, thoughts, links, tags, notebooks };
  if (versions) backup.versions = await repo.allVersions(db);
  return backup;
}

/** The file's own name, from the end of its path. */
export const mediaName = (path: string) => decodeURIComponent(path.split('/').pop() ?? 'file');

/**
 * Where a note's file sits in the zip. Keyed by the note's id as well as the
 * name, so two files with the same name cannot overwrite each other.
 * Backups from before 0.9 used the name alone; `mediaKeys` gives both to look for.
 */
export const mediaKey = (t: Pick<Thought, 'id' | 'media_path'>) => (t.media_path ? `media/${t.id}-${mediaName(t.media_path)}` : null);

export const mediaKeys = (t: Pick<Thought, 'id' | 'media_path'>): string[] => (t.media_path ? [mediaKey(t)!, `media/${mediaName(t.media_path)}`] : []);

/** Throws the plain error people see when a file is not a backup. */
export function parseBackup(raw: string): Backup {
  let data: Backup;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('That file is not an Engram backup.');
  }
  if (data?.app !== 'engram' || !Array.isArray(data.thoughts)) throw new Error('That file is not an Engram backup.');
  return data;
}

export type Restored = { added: number; skipped: number; files: number; ids: string[] };

/**
 * Merges a backup into this database. A note that is already here (same id)
 * is left as it is. Everything a note carried comes back with it: to-do,
 * reminder, repeat, star, pin, trash, "remember this", list and focus minutes.
 * `fileFor` puts a note's file into this phone's storage and returns its new
 * path, or null when the backup has no file for it.
 */
export async function restoreBackup(
  db: Db,
  data: Backup,
  fileFor: (t: Thought) => Promise<string | null>,
  pictureFor?: (src: string) => Promise<string | null>,
): Promise<Restored> {
  let added = 0;
  let skipped = 0;
  let files = 0;
  const ids: string[] = [];
  const present = new Set<string>();
  // Notebooks first, so restored notes land in them. A note whose notebook is missing reads as Inbox.
  if (Array.isArray(data.notebooks)) await repo.insertNotebooks(db, data.notebooks);
  for (const t of data.thoughts) {
    if (!t?.id || !t.kind) continue;
    if (await repo.getThought(db, t.id)) {
      skipped += 1;
    } else {
      const media_path = t.media_path ? await fileFor(t) : null;
      if (media_path) files += 1;
      // Pictures inside the body point at where they were put back on this phone.
      let body_html = t.body_html ?? null;
      if (body_html && pictureFor) {
        const moved = new Map<string, string>();
        for (const src of ownPictures(body_html)) {
          const next = await pictureFor(src);
          if (next && next !== src) moved.set(src, next);
        }
        body_html = movePictures(body_html, moved);
      }
      await repo.insertThought(db, { ...t, media_path, body_html });
      added += 1;
      ids.push(t.id);
    }
    present.add(t.id);
  }
  for (const l of data.links ?? []) {
    if (present.has(l.a_id) && present.has(l.b_id)) await repo.upsertLink(db, l.a_id, l.b_id, l.kind, l.weight);
  }
  for (const g of data.tags ?? []) {
    if (present.has(g.thought_id)) await repo.addTag(db, g.thought_id, g.name);
  }
  if (Array.isArray(data.versions)) await repo.addVersions(db, data.versions.filter((v) => v && v.id && present.has(v.thought_id)));
  return { added, skipped, files, ids };
}
