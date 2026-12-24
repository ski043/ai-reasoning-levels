/** The highest value (0..255) in each of `count` equal parts of a signal. */
export function barsOf(length: number, count: number, at: (i: number) => number): Uint8Array {
  const out = new Uint8Array(count);
  for (let b = 0; b < count; b++) {
    const from = Math.floor((b * length) / count), to = Math.max(from + 1, Math.floor(((b + 1) * length) / count));
    let top = 0;
    for (let i = from; i < Math.min(to, length); i++) { const v = at(i); if (v > top) top = v; }
    out[b] = Math.min(255, Math.round(top));
  }
  return out;
}
