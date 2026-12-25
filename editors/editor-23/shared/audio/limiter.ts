// The peak limiter behind the loudness match.
//
// The signal is looked at in blocks of 64 samples that lie on a fixed grid. Each block that
// is too loud needs some gain reduction; that reduction is spread a few milliseconds ahead
// (a smooth attack), held, and let go again (release). The gain at a grid point is the
// largest of those shapes, so it depends only on the blocks in a fixed window around it,
// never on where rendering started: preview and export come out the same to the sample.

/** samples per block */
export const LIMIT_BLOCK = 64;
/** peaks stay at or below this (-1.5 dBFS leaves room for the AAC encoder) */
export const CEILING = 10 ** (-1.5 / 20);

/** blocks before a peak over which the gain comes down (5.3 ms) */
const ATTACK = 4;
/** blocks the reduction is held, so that the gain does not follow a low note's waveform (21 ms) */
const HOLD = 16;
/** blocks over which it is let go (200 ms) */
const RELEASE = 150;

/** the gain at grid point k depends on blocks [k - LIMIT_BEFORE, k + LIMIT_AFTER] */
export const LIMIT_BEFORE = HOLD + RELEASE + 1;
export const LIMIT_AFTER = ATTACK;

/** share of a block's reduction felt `d` grid points after it (negative: before it) */
const SHAPE = (() => {
  const w = new Float64Array(ATTACK + HOLD + RELEASE + 1);
  for (let d = -ATTACK; d <= HOLD + RELEASE; d++) {
    let v = 1;
    if (d < 0) v = 0.5 + 0.5 * Math.cos((Math.PI * -d) / (ATTACK + 1));
    else if (d > HOLD) v = (1 - (d - HOLD) / (RELEASE + 1)) ** 2;
    w[d + ATTACK] = v;
  }
  return w;
})();

/** gain reduction in dB that a block with this peak needs */
export function reductionFor(peak: number): number {
  return peak > CEILING ? 20 * Math.log10(peak / CEILING) : 0;
}

/**
 * Gain reduction in dB at the grid points [from, to], written to `out`.
 * `need[j - first]` is the reduction block j asks for; blocks outside the array ask for none.
 */
export function limiterReduction(need: Float32Array, first: number, from: number, to: number, out: Float64Array): void {
  out.fill(0, 0, to - from + 1);
  const n = need.length;
  const lo = from - HOLD - RELEASE, hi = to + ATTACK;
  let before = lo - 1 - first >= 0 && lo - 1 - first < n ? need[lo - 1 - first] : 0;
  for (let j = lo; j <= hi; j++) {
    const i = j - first;
    const here = i >= 0 && i < n ? need[i] : 0;
    // grid point j sits between blocks j-1 and j and must satisfy both
    const c = here > before ? here : before;
    before = here;
    if (!(c > 0)) continue;
    const a = Math.max(from, j - ATTACK);
    let b = Math.min(to, j + HOLD + RELEASE);
    // when the next grid point asks for at least as much, its shape covers all that follows
    if (j < hi && Math.max(here, i + 1 >= 0 && i + 1 < n ? need[i + 1] : 0) >= c) b = Math.min(b, j);
    for (let k = a; k <= b; k++) {
      const v = c * SHAPE[k - j + ATTACK];
      if (v > out[k - from]) out[k - from] = v;
    }
  }
}
