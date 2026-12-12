/**
 * Turning the last part of an address into a file name Engram can write to.
 * Names come from shares, backups and imports, so they are never trusted:
 * a stray "%" must not throw, and "%2F" or ".." must not reach outside the folder.
 */

/** Undoes %-escapes, or gives the text back as it is when they are broken. */
export function decodeSafely(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** True when `name` is one plain file name: no folder parts, not "." or "..", no control characters. */
export function isPlainName(name: string): boolean {
  return name.length > 0 && name !== '.' && name !== '..' && !/[/\\\u0000-\u001f]/.test(name);
}

/**
 * A file name safe to write inside one folder: decoded, with anything that could
 * point elsewhere taken out. Falls back to `fallback` when nothing usable is left.
 */
export function safeFileName(raw: string | null | undefined, fallback = 'file'): string {
  const decoded = decodeSafely(raw ?? '')
      .replace(/[/\\\u0000-\u001f]/g, '_')
    .replace(/^\.+/, (dots) => '_'.repeat(dots.length))
    .trim()
    .slice(0, 180);
  return isPlainName(decoded) && /[^_.\s]/.test(decoded) ? decoded : fallback;
}
