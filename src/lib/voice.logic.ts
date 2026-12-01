/**
 * Pieces of a voice note recorded across pauses. Plain logic, no React Native,
 * so the Node tests run it.
 */

/** Words from each stretch of recording (between a pause and the next), one paragraph each. */
export function joinSections(sections: string[], current: string): string {
  return [...sections, current].map((s) => s.trim()).filter(Boolean).join('\n\n');
}

type Wav = { fmt: Uint8Array; data: Uint8Array };

const tag = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** Reads a PCM WAV file's format and sound bytes, or null if it is not one this can handle. */
function readWav(b: Uint8Array): Wav | null {
  if (b.length < 12 || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WAVE') return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let fmt: Uint8Array | null = null;
  let at = 12;
  while (at + 8 <= b.length) {
    const id = tag(b, at);
    let size = view.getUint32(at + 4, true);
    const start = at + 8;
    if (id === 'data') {
      // A file cut off while writing may claim more bytes than it has; take what is there.
      if (start + size > b.length || size === 0xffffffff) size = b.length - start;
      return fmt ? { fmt, data: b.subarray(start, start + size) } : null;
    }
    if (id === 'fmt ') {
      fmt = b.subarray(start, start + size);
      if (view.getUint16(start, true) !== 1) return null; // not plain PCM
    }
    at = start + size + (size % 2);
  }
  return null;
}

/**
 * Joins several WAV recordings into one, in order. Returns null when any piece
 * is not a plain PCM WAV or the pieces were recorded differently, so the caller
 * can keep the pieces apart instead.
 */
export function joinWav(parts: Uint8Array[]): Uint8Array | null {
  if (parts.length === 0) return null;
  const wavs = parts.map(readWav);
  if (wavs.some((w) => !w)) return null;
  const first = wavs[0] as Wav;
  for (const w of wavs as Wav[]) {
    if (w.fmt.length !== first.fmt.length || w.fmt.some((x, i) => x !== first.fmt[i])) return null;
  }
  const bytes = (wavs as Wav[]).reduce((n, w) => n + w.data.length, 0);
  const out = new Uint8Array(12 + 8 + first.fmt.length + 8 + bytes);
  const view = new DataView(out.buffer);
  const put = (at: number, s: string) => [...s].forEach((ch, i) => (out[at + i] = ch.charCodeAt(0)));
  put(0, 'RIFF');
  view.setUint32(4, out.length - 8, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  view.setUint32(16, first.fmt.length, true);
  out.set(first.fmt, 20);
  const dataAt = 20 + first.fmt.length;
  put(dataAt, 'data');
  view.setUint32(dataAt + 4, bytes, true);
  let at = dataAt + 8;
  for (const w of wavs as Wav[]) {
    out.set(w.data, at);
    at += w.data.length;
  }
  return out;
}

/** The nearest allowed position when dragging or skipping: never before the start or past the end. */
export function clampSeek(seconds: number, duration: number): number {
  if (!(duration > 0)) return 0;
  return Math.max(0, Math.min(duration, seconds));
}

export const SPEEDS = [1, 1.25, 1.5, 2] as const;
/** The next playback speed in the cycle 1×, 1.25×, 1.5×, 2×. */
export function nextSpeed(rate: number): number {
  const i = SPEEDS.indexOf(rate as (typeof SPEEDS)[number]);
  return SPEEDS[(i + 1) % SPEEDS.length];
}
export const speedLabel = (rate: number): string => `${rate}×`;
