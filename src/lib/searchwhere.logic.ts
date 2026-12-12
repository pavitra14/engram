/**
 * Where a search found its words in a note (#57): the title, the body, the
 * words read from a picture, the English version, or a table. Pure functions,
 * tested in scripts/check.ts.
 */

export type FoundIn = 'title' | 'body' | 'voice' | 'picture' | 'translation' | 'table';
export type Found = { where: FoundIn; label: string | null; line: string | null };

export type Searchable = {
  kind: string;
  title: string | null;
  body: string;
  seen_text?: string | null;
  en_title?: string | null;
  en_body?: string | null;
  table_text?: string | null;
};

/** The query's words, lower case, as search matches them. */
export function queryWords(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0)
    .slice(0, 8);
}

const has = (text: string | null | undefined, words: string[]) => {
  if (!text || words.length === 0) return false;
  const t = text.toLowerCase();
  return words.every((w) => t.includes(w));
};

/**
 * The line of `text` where the words first show, cut to `max` characters
 * around the first word, with … where it was cut.
 */
export function snippet(text: string, words: string[], max = 90): string | null {
  const lower = text.toLowerCase();
  let at = -1;
  for (const w of words) {
    const i = lower.indexOf(w);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) return null;
  const start = text.lastIndexOf('\n', at) + 1;
  let end = text.indexOf('\n', at);
  if (end < 0) end = text.length;
  const line = text.slice(start, end).replace(/\s+/g, ' ').trim();
  if (line.length <= max) return line;
  const ll = line.toLowerCase();
  const pos = Math.max(0, Math.min(...words.map((w) => ll.indexOf(w)).filter((i) => i >= 0)));
  const from = Math.max(0, Math.min(pos - Math.floor(max / 3), line.length - max));
  const cut = line.slice(from, from + max).trim();
  return `${from > 0 ? '…' : ''}${cut}${from + max < line.length ? '…' : ''}`;
}

/**
 * Where the words were found, looked for in order: title, body, picture
 * words, the English version, tables. Null when none holds them all (a match
 * by meaning, or by a tag).
 */
export function whereFound(n: Searchable, query: string): Found | null {
  const words = queryWords(query);
  if (words.length === 0) return null;
  if (has(n.title, words)) return { where: 'title', label: null, line: null };
  if (has(n.body, words)) {
    const voice = n.kind === 'voice';
    return { where: voice ? 'voice' : 'body', label: voice ? 'Found in what you said' : null, line: snippet(n.body, words) };
  }
  if (has(n.seen_text, words)) return { where: 'picture', label: 'Found in the picture', line: snippet(n.seen_text!, words) };
  const en = [n.en_title, n.en_body].filter(Boolean).join('\n');
  if (has(en, words)) return { where: 'translation', label: 'Found in the English version', line: snippet(en, words) };
  if (has(n.table_text, words)) return { where: 'table', label: 'Found in a table', line: snippet(n.table_text!, words) };
  return null;
}
