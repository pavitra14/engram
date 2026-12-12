/**
 * Bringing in a Notion export (#60). Notion's "Markdown & CSV" export is a zip
 * of `Page Title <32 hex id>.md` files, a folder of the same name for each
 * page's sub-pages, a `.csv` for each database and the pictures pages show.
 * Pure functions, tested in scripts/check.ts; backup.ts does the file work.
 */
import { markdownToHtml } from './markdown';
import { extractMarkdownTables, type NoteTable, parseCsv, tableFromRows } from './tables.logic';

export const NOTION_NOTEBOOK = 'Notion';

/** A file in the export: its path inside the zip, and its text for pages and databases. */
export type NotionFile = { path: string; text?: string };

export type NotionNote = {
  /** The page's or database's Notion id, or its path when it has none. */
  key: string;
  title: string;
  body: string;
  html: string | null;
  tables: NoteTable[];
  /** Picture paths inside the zip that this note shows, in the order of its markers. */
  pictures: string[];
};

export type NotionPlan = { notes: NotionNote[]; pages: number; databases: number; pictures: number };

const ID_RE = /\s([0-9a-f]{32})(?:_all)?\.(md|csv)$/i;
export const PICTURE_RE = /\.(png|jpe?g|gif|webp|heic)$/i;
/** Text the marker for a picture is written as, until the file layer puts the picture in. */
export const pictureMarker = (i: number) => `\u0001PIC${i}\u0001`;

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Notion's id at the end of a file name, if it has one. */
export function notionId(path: string): string | null {
  return path.match(ID_RE)?.[1]?.toLowerCase() ?? null;
}

/** A page's title from its file name: the name without the id or the extension. */
export function titleFromPath(path: string): string {
  const base = decode(path.split('/').pop() ?? path);
  return base
    .replace(ID_RE, '')
    .replace(/\.(md|csv)$/i, '')
    .trim() || 'Untitled';
}

/** The folder a path is in, with a trailing slash ('' at the top). */
const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '');

/** A link's target made into a path inside the zip, from the folder of the page it is in. */
export function resolvePath(from: string, href: string): string {
  const parts = (folderOf(from) + decode(href.replace(/[?#].*$/, ''))).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

/**
 * Plans the import: one note per page, one note with a table per database.
 * Links to other pages and databases become [[Title]]; pictures become markers
 * the file layer replaces with the copied pictures.
 */
export function planNotion(files: NotionFile[]): NotionPlan {
  const isPage = (f: NotionFile) => /\.md$/i.test(f.path) && f.text != null;
  const csvs = files.filter((f) => /\.csv$/i.test(f.path) && f.text != null);
  // A database comes as "Name <id>.csv" and, in newer exports, "Name <id>_all.csv" with every row: keep the fuller one.
  const dbById = new Map<string, NotionFile>();
  for (const f of csvs) {
    const id = notionId(f.path) ?? f.path;
    const had = dbById.get(id);
    if (!had || /_all\.csv$/i.test(f.path)) dbById.set(id, f);
  }
  const pages = files.filter(isPage);
  const titles = new Map<string, string>();
  const pathTitle = new Map<string, string>();
  for (const f of [...pages, ...dbById.values()]) {
    const first = f.text && /\.md$/i.test(f.path) ? f.text.replace(/^﻿/, '').match(/^\s*# (.+)/)?.[1]?.trim() : null;
    const title = first || titleFromPath(f.path);
    const id = notionId(f.path);
    if (id) titles.set(id, title);
    pathTitle.set(f.path, title);
  }
  const all = new Set(files.map((f) => f.path));
  const notes: NotionNote[] = [];
  let pictureCount = 0;

  for (const f of pages) {
    let text = f.text!.replace(/\r/g, '').replace(/^﻿/, '');
    const title = pathTitle.get(f.path)!;
    const h = text.match(/^\s*# .+\n?/);
    if (h) text = text.slice(h[0].length);
    const pictures: string[] = [];
    // Pictures: ![alt](Page/image.png) on a line of their own become markers.
    text = text.replace(/!\[[^\]]*\]\(([^)]+)\)/g, (all0, href: string) => {
      if (/^[a-z]+:/i.test(href)) return all0;
      const path = resolvePath(f.path, href);
      if (!PICTURE_RE.test(path) || !all.has(path)) return all0;
      pictures.push(path);
      return `\n${pictureMarker(pictures.length - 1)}\n`;
    });
    // Links to pages and databases: [Text](Other%20Page%20<id>.md) becomes [[Title]].
    text = text.replace(/\[([^\]]*)\]\(([^)]+)\)/g, (all0, label: string, href: string) => {
      if (/^[a-z]+:/i.test(href)) return all0;
      const id = notionId(decode(href));
      if (!id) return all0;
      const target = titles.get(id) ?? (label.trim() || null);
      return target ? `[[${target}]]` : all0;
    });
    const { rest, tables } = extractMarkdownTables(text);
    const md = rest.replace(/\n{3,}/g, '\n\n').trim();
    // A marker sits in a paragraph of its own; the file layer puts the picture there.
    const html = md ? markdownToHtml(md) : null;
    const body = md.replace(/\u0001PIC\d+\u0001/g, '').replace(/\n{3,}/g, '\n\n').trim();
    pictureCount += pictures.length;
    notes.push({ key: notionId(f.path) ?? f.path, title, body, html, tables, pictures });
  }

  for (const f of dbById.values()) {
    const rows = parseCsv(f.text!.replace(/^﻿/, '')).filter((r) => r.some((c) => c.trim()));
    const table = tableFromRows(rows.slice(0, 200).map((r) => r.slice(0, 12)));
    const title = pathTitle.get(f.path)!;
    const more = rows.length > 200 ? ` The first 200 of ${rows.length} rows are here.` : '';
    notes.push({ key: notionId(f.path) ?? f.path, title, body: `A database from Notion.${more}`.trim(), html: null, tables: table ? [table] : [], pictures: [] });
  }

  return { notes, pages: pages.length, databases: dbById.size, pictures: pictureCount };
}

/** The HTML with each picture marker swapped for the picture, or dropped when it couldn't be copied. */
export function placePictures(html: string, pictures: ({ uri: string; width: number; height: number } | null)[]): string {
  return html
    .replace(/\u0001PIC(\d+)\u0001/g, (_m, n: string) => {
      const p = pictures[Number(n)];
      return p ? `<img src="${p.uri.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" width="${p.width}" height="${p.height}" />` : '';
    })
    .replace(/<p><\/p>/g, '');
}

/** The preview's sentence: "128 pages found, from your Notion export". */
export function notionSummary(plan: NotionPlan): string {
  const n = plan.notes.length;
  return `${n} ${n === 1 ? 'page' : 'pages'} found, from your Notion export`;
}
