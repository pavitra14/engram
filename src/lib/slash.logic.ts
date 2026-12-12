/**
 * The slash menu: when typing `/` on an empty line opens it, and which
 * blocks match what follows. Pure functions, tested in scripts/check.ts.
 */
import type { IconName } from '@/components/ui';

export type SlashKind = 'heading' | 'subheading' | 'checks' | 'table' | 'picture' | 'link' | 'divider' | 'template';

export type SlashItem = { kind: SlashKind; label: string; hint: string; icon: IconName; words: string[] };

export const SLASH_ITEMS: SlashItem[] = [
  { kind: 'heading', label: 'Heading', hint: 'Big title', icon: 'type', words: ['heading', 'title', 'h2'] },
  { kind: 'subheading', label: 'Smaller heading', hint: 'Section', icon: 'type', words: ['smaller', 'subheading', 'section', 'h3'] },
  { kind: 'checks', label: 'Check list', hint: 'Shows in To do', icon: 'check-square', words: ['check', 'list', 'todo', 'tasks'] },
  { kind: 'table', label: 'Table', hint: 'Rows and columns', icon: 'grid', words: ['table', 'grid', 'rows', 'columns'] },
  { kind: 'picture', label: 'Picture', hint: 'Camera or gallery', icon: 'image', words: ['picture', 'image', 'photo', 'camera'] },
  { kind: 'link', label: 'Link to a note', hint: 'Same as [[', icon: 'link', words: ['link', 'note', 'wiki'] },
  { kind: 'divider', label: 'Divider', hint: 'A line', icon: 'minus', words: ['divider', 'line', 'rule', 'hr'] },
  { kind: 'template', label: 'Template', hint: 'Trip, meeting, recipe', icon: 'layout', words: ['template', 'trip', 'meeting', 'recipe'] },
];

export type SlashTrigger = { start: number; end: number; filter: string };

/**
 * The menu is open while the line under the caret is exactly `/` and
 * optionally one word of letters, with the caret at its end.
 */
export function slashTrigger(text: string, caret: number): SlashTrigger | null {
  if (caret < 1 || caret > text.length) return null;
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1;
  let lineEnd = text.indexOf('\n', caret);
  if (lineEnd < 0) lineEnd = text.length;
  // Zero-width marks some editors use for list markers are not words.
  const line = text.slice(lineStart, lineEnd).replace(/[​‌‍﻿]/g, '');
  const m = /^\/(\p{L}{0,20})$/u.exec(line);
  if (!m || caret !== lineEnd) return null;
  return { start: lineEnd - m[0].length, end: lineEnd, filter: m[1] };
}

/** The blocks that match the typed filter, in menu order. */
export function matchSlash(filter: string): SlashItem[] {
  const f = filter.trim().toLowerCase();
  if (!f) return SLASH_ITEMS;
  return SLASH_ITEMS.filter((i) => i.label.toLowerCase().includes(f) || i.words.some((w) => w.startsWith(f)));
}

/**
 * Takes the `k`-th run of `/filter` (counted in the plain words) out of the
 * editor's HTML. When that leaves its paragraph empty, `block` takes the
 * paragraph's place (a blank line by default); otherwise `block` follows the
 * paragraph. Returns null when the words cannot be found in a text run.
 */
export function replaceSlashInHtml(html: string, slash: string, k: number, block = '<br>'): string | null {
  const MARK = '\u0000slash\u0000';
  let seen = 0;
  let done = false;
  const parts = html.split(/(<[^>]*>)/);
  for (let i = 0; i < parts.length && !done; i++) {
    const part = parts[i];
    if (part.startsWith('<')) continue;
    let from = 0;
    for (;;) {
      const at = part.indexOf(slash, from);
      if (at < 0) break;
      if (seen === k) {
        parts[i] = part.slice(0, at) + MARK + part.slice(at + slash.length);
        done = true;
        break;
      }
      seen++;
      from = at + slash.length;
    }
  }
  if (!done) return null;
  const out = parts.join('');
  const emptied = new RegExp(`<p[^>]*>\\s*${MARK}\\s*</p>`);
  if (emptied.test(out)) return out.replace(emptied, block);
  if (block === '<br>') return out.replace(MARK, '');
  // Inside a paragraph with other words: the block goes after that paragraph.
  const at = out.indexOf(MARK);
  const close = out.indexOf('</p>', at);
  const cut = out.replace(MARK, '');
  if (close < 0) return cut.replace(/<\/html>\s*$/, '') + block + (/<\/html>\s*$/.test(cut) ? '</html>' : '');
  const pos = close - MARK.length + 4;
  return cut.slice(0, pos) + block + cut.slice(pos);
}

/** The inside of a template's HTML, without its <html> wrapper. */
export function templateBody(html: string): string {
  return html.replace(/^\s*<html>/, '').replace(/<\/html>\s*$/, '');
}

/** How many times `needle` occurs in `text` before `end`. */
export function occurrencesBefore(text: string, needle: string, end: number): number {
  let n = 0;
  let at = text.indexOf(needle);
  while (at >= 0 && at < end) {
    n++;
    at = text.indexOf(needle, at + needle.length);
  }
  return n;
}

/**
 * How tall (dp) the list in the / menu or the [[ picker may be, so the note
 * keeps room above it. When the menu took the whole space between the top bar
 * and the keyboard, the note's scroll area shrank to almost nothing, the editor
 * ended up out of sight and Android took the keyboard away (the menu never showed).
 * `reserved` is everything else on screen: the top bar, the format bar, the menu's
 * own header and footer, and the least room the note keeps.
 */
export function menuListHeight(windowHeight: number, keyboardHeight: number, reserved: number, most = 280): number {
  const kb = keyboardHeight > 0 ? keyboardHeight : windowHeight * 0.45;
  const room = Math.floor(windowHeight - kb - reserved);
  return Math.max(56, Math.min(most, room));
}
