let first: number | null = null;
let n = 0, last = Date.now(), max = 0, late = 0, ticks = 0, seen = 0;
export const typed = () => { first ??= Date.now(); n += 1; seen += 1; };
export const take = () => { const f = first; const k = n; first = null; n = 0; return { f, k, at: Date.now() }; };
export const saved = (what: string, t: { f: number | null; k: number; at: number }) => {
  if (t.f !== null) console.log(`engram-t ${what} waited=${Date.now() - t.f} write=${Date.now() - t.at} changes=${t.k}`);
};
setInterval(() => {
  const now = Date.now(); const gap = now - last; last = now; ticks += 1;
  if (gap > max) max = gap; if (gap > 66) late += 1;
  if (ticks % 125 === 0) { if (seen) console.log(`engram-t js max=${max} over66=${late} changes=${seen}`); max = 0; late = 0; seen = 0; }
}, 16);
