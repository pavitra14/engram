/**
 * Tables inside a note (#56). A note keeps its tables as JSON in the phone's
 * own `thoughts.tables` column: [{ id, rows: string[][] }]. The first row is the
 * header. Pure functions, tested in scripts/check.ts.
 */

export type NoteTable = { id: string; rows: string[][] };

const MAX_ROWS = 200;
const MAX_COLS = 12;

let n = 0;
const newId = () => `t${Date.now().toString(36)}${(n++).toString(36)}`;

/** Reads the column, dropping anything that is not a table. Never throws. */
export function parseTables(json: string | null | undefined): NoteTable[] {
  if (!json) return [];
  try {
    const v: unknown = JSON.parse(json);
    if (!Array.isArray(v)) return [];
    const out: NoteTable[] = [];
    for (const t of v) {
      if (!t || typeof t !== 'object') continue;
      const { id, rows } = t as { id?: unknown; rows?: unknown };
      if (typeof id !== 'string' || !Array.isArray(rows)) continue;
      const clean = rows
        .filter(Array.isArray)
        .slice(0, MAX_ROWS)
        .map((r) => (r as unknown[]).slice(0, MAX_COLS).map((c) => (typeof c === 'string' ? c : c == null ? '' : String(c))));
      if (clean.length) out.push({ id, rows: square(clean) });
    }
    return out;
  } catch {
    return [];
  }
}

/** Every row as long as the longest. */
function square(rows: string[][]): string[][] {
  const w = Math.max(1, ...rows.map((r) => r.length));
  return rows.map((r) => (r.length < w ? [...r, ...Array<string>(w - r.length).fill('')] : r));
}

/** The JSON to store, or null when there are no tables. */
export function stringifyTables(tables: NoteTable[]): string | null {
  return tables.length ? JSON.stringify(tables.map((t) => ({ id: t.id, rows: t.rows }))) : null;
}

/** A new empty table: a header and two rows, three columns. */
export function newTable(cols = 3, rows = 3): NoteTable {
  return { id: newId(), rows: Array.from({ length: rows }, () => Array<string>(cols).fill('')) };
}

/** The plain words of the tables: one line per row, cells joined by " | ", empty rows left out. */
export function tablesToText(tables: NoteTable[]): string {
  return tables
    .map((t) =>
      t.rows
        .filter((r) => r.some((c) => c.trim()))
        .map((r) => r.map((c) => c.trim()).join(' | '))
        .join('\n'),
    )
    .filter(Boolean)
    .join('\n\n');
}

export function tableWords(json: string | null | undefined): string {
  return tablesToText(parseTables(json));
}

const replace = (tables: NoteTable[], id: string, fn: (rows: string[][]) => string[][]): NoteTable[] =>
  tables.map((t) => (t.id === id ? { ...t, rows: fn(t.rows) } : t));

export function setCell(tables: NoteTable[], id: string, r: number, c: number, text: string): NoteTable[] {
  return replace(tables, id, (rows) => rows.map((row, i) => (i === r ? row.map((cell, j) => (j === c ? text : cell)) : row)));
}

export function addRow(tables: NoteTable[], id: string, after?: number): NoteTable[] {
  return replace(tables, id, (rows) => {
    if (rows.length >= MAX_ROWS) return rows;
    const at = after === undefined ? rows.length : after + 1;
    const blank = Array<string>(rows[0]?.length ?? 1).fill('');
    return [...rows.slice(0, at), blank, ...rows.slice(at)];
  });
}

export function addColumn(tables: NoteTable[], id: string, after?: number): NoteTable[] {
  return replace(tables, id, (rows) => {
    if ((rows[0]?.length ?? 0) >= MAX_COLS) return rows;
    return rows.map((r) => {
      const at = after === undefined ? r.length : after + 1;
      return [...r.slice(0, at), '', ...r.slice(at)];
    });
  });
}

/** Removes a row. The last row of a table cannot go: the table is deleted instead. */
export function deleteRow(tables: NoteTable[], id: string, r: number): NoteTable[] {
  const t = tables.find((x) => x.id === id);
  if (t && t.rows.length <= 1) return deleteTable(tables, id);
  return replace(tables, id, (rows) => rows.filter((_, i) => i !== r));
}

export function deleteColumn(tables: NoteTable[], id: string, c: number): NoteTable[] {
  const t = tables.find((x) => x.id === id);
  if (t && (t.rows[0]?.length ?? 0) <= 1) return deleteTable(tables, id);
  return replace(tables, id, (rows) => rows.map((r) => r.filter((_, j) => j !== c)));
}

export function deleteTable(tables: NoteTable[], id: string): NoteTable[] {
  return tables.filter((t) => t.id !== id);
}

const cellMd = (s: string) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\n/g, ' ').trim();

/** A pipe table in Markdown. The first row is the header. */
export function tableToMarkdown(t: NoteTable): string {
  const rows = t.rows.length ? t.rows : [['']];
  const head = `| ${rows[0].map(cellMd).join(' | ')} |`;
  const rule = `| ${rows[0].map(() => '---').join(' | ')} |`;
  return [head, rule, ...rows.slice(1).map((r) => `| ${r.map(cellMd).join(' | ')} |`)].join('\n');
}

function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && (s[i + 1] === '|' || s[i + 1] === '\\')) {
      cur += s[i + 1];
      i++;
    } else if (ch === '|') {
      cells.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

const isRule = (line: string) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);

/** Takes the pipe tables out of Markdown: what is left, and the tables. */
export function extractMarkdownTables(md: string): { rest: string; tables: NoteTable[] } {
  const lines = md.split('\n');
  const keep: string[] = [];
  const tables: NoteTable[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('|') && i + 1 < lines.length && isRule(lines[i + 1])) {
      const rows = [splitRow(lines[i])];
      let j = i + 2;
      while (j < lines.length && lines[j].includes('|') && lines[j].trim()) rows.push(splitRow(lines[j++]));
      tables.push({ id: newId(), rows: square(rows) });
      i = j - 1;
      continue;
    }
    keep.push(lines[i]);
  }
  return { rest: keep.join('\n').replace(/\n{3,}/g, '\n\n').trim(), tables };
}

/** Rows of a CSV file (quoted cells, doubled quotes, new lines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return square(rows.filter((r) => r.some((c) => c.trim())).slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS)));
}

/** A table made from rows, or null when there are none. */
export function tableFromRows(rows: string[][]): NoteTable | null {
  return rows.length ? { id: newId(), rows: square(rows) } : null;
}
