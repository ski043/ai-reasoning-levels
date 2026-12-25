// Programme loudness after ITU-R BS.1770-4 (the number video sites normalise to), and a
// prediction of what a gain plus the limiter will do to it.
import { SAMPLE_RATE } from '../types.ts';
import { CEILING, LIMIT_BLOCK, limiterReduction, reductionFor } from './limiter.ts';

/** 100 ms: a quarter of a gating block */
const STEP = SAMPLE_RATE / 10;
/** limiter blocks per step (a whole number) */
const PER_STEP = STEP / LIMIT_BLOCK;

/** the two K-weighting filters at 48 kHz, from the recommendation: b0 b1 b2 a1 a2 */
const SHELF = [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585] as const;
const HIGH = [1, -2, 1, -1.99004745483398, 0.99007225036621] as const;

/** a running K-weighting filter for one channel; returns the filtered sample squared */
export function kWeighting(): (x: number) => number {
  let s1 = 0, s2 = 0, h1 = 0, h2 = 0;
  return (x) => {
    const y = SHELF[0] * x + s1;
    s1 = SHELF[1] * x - SHELF[3] * y + s2;
    s2 = SHELF[2] * x - SHELF[4] * y;
    const z = HIGH[0] * y + h1;
    h1 = HIGH[1] * y - HIGH[3] * z + h2;
    h2 = HIGH[2] * y - HIGH[4] * z;
    return z * z;
  };
}

const loudnessOf = (meanSquare: number) => -0.691 + 10 * Math.log10(meanSquare);
const meanSquareOf = (lufs: number) => 10 ** ((lufs + 0.691) / 10);

/**
 * Integrated loudness from the energy (sum of squared K-weighted samples of both channels)
 * of consecutive 100 ms steps: 400 ms blocks every 100 ms, gated at -70 LUFS and then at
 * 10 LU below the mean of what passed. -Infinity when nothing is loud enough.
 */
export function gatedLoudness(steps: ArrayLike<number>): number {
  const n = steps.length;
  const blocks: number[] = [];
  if (n && n < 4) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += steps[i];
    blocks.push(sum / (n * STEP));
  }
  for (let i = 3; i < n; i++) blocks.push((steps[i - 3] + steps[i - 2] + steps[i - 1] + steps[i]) / (4 * STEP));
  const mean = (floor: number) => {
    let sum = 0, count = 0;
    for (const z of blocks) {
      if (z > floor) {
        sum += z;
        count++;
      }
    }
    return count ? sum / count : 0;
  };
  const absolute = meanSquareOf(-70);
  const first = mean(absolute);
  if (!first) return -Infinity;
  const second = mean(Math.max(absolute, meanSquareOf(loudnessOf(first) - 10)));
  return second ? loudnessOf(second) : -Infinity;
}

export interface LoudnessMeter {
  /** feed the next `n` samples (default: all of them) */
  push(l: Float32Array, r: Float32Array, n?: number): void;
  /** integrated loudness of everything pushed so far, LUFS */
  integrated(): number;
  /** highest sample value so far, linear (1 = full scale) */
  peak(): number;
}

export function createLoudnessMeter(): LoudnessMeter {
  const left = kWeighting(), right = kWeighting();
  const steps: number[] = [];
  let energy = 0;
  let filled = 0;
  let peak = 0;
  return {
    push(l, r, n = Math.min(l.length, r.length)) {
      for (let i = 0; i < n; i++) {
        const a = l[i], b = r[i];
        const m = Math.max(a < 0 ? -a : a, b < 0 ? -b : b);
        if (m > peak) peak = m;
        energy += left(a) + right(b);
        if (++filled === STEP) {
          steps.push(energy);
          energy = 0;
          filled = 0;
        }
      }
    },
    // (a last step that is not full yet counts only when there is nothing else)
    integrated: () => gatedLoudness(steps.length || !filled ? steps : [(energy * STEP) / filled]),
    peak: () => peak,
  };
}

/** what of an unlimited mix is needed to say how loud it gets with a gain and the limiter */
export interface MixSummary {
  /** per limiter block: highest sample */
  peaks: Float32Array;
  /** per limiter block: sum of squared K-weighted samples of both channels */
  energy: Float32Array;
}

/** collects a MixSummary from the unlimited mix, fed in order */
export function createSummary(samples: number): { push(l: Float32Array, r: Float32Array, n: number): void; finish(): MixSummary } {
  const blocks = Math.ceil(samples / LIMIT_BLOCK);
  const peaks = new Float32Array(blocks);
  const energy = new Float32Array(blocks);
  const left = kWeighting(), right = kWeighting();
  let at = 0;
  return {
    push(l, r, n) {
      for (let i = 0; i < n; i++, at++) {
        const block = Math.floor(at / LIMIT_BLOCK);
        const a = l[i], b = r[i];
        const m = Math.max(a < 0 ? -a : a, b < 0 ? -b : b);
        if (m > peaks[block]) peaks[block] = m;
        energy[block] += left(a) + right(b);
      }
    },
    finish: () => ({ peaks, energy }),
  };
}

/** integrated loudness after multiplying the summarised mix by `gain` and limiting it */
export function limitedLoudness(summary: MixSummary, gain: number): number {
  const { peaks, energy } = summary;
  const n = peaks.length;
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) need[i] = reductionFor(peaks[i] * gain);
  const reduction = new Float64Array(n + 1);
  limiterReduction(need, 0, 0, n, reduction);
  const steps = new Float64Array(Math.ceil(n / PER_STEP));
  let before = 10 ** (-reduction[0] / 20);
  for (let i = 0; i < n; i++) {
    const after = reduction[i + 1] > 0 ? 10 ** (-reduction[i + 1] / 20) : 1;
    // the gain runs straight from one grid point to the next: mean of its square
    steps[(i / PER_STEP) | 0] += energy[i] * gain * gain * ((before * before + before * after + after * after) / 3);
    before = after;
  }
  return gatedLoudness(steps);
}

/** the largest gain the limiter is asked for */
export const MAX_GAIN = 32;
/** how far the limiter may pull down the louder peaks before it starts to be heard, dB */
const MAX_REDUCTION = 9;

/**
 * The largest sensible gain for a mix: single clicks and bumps may be limited as hard as it
 * takes, but the loud peaks that keep coming back (the 98th percentile) by 9 dB at most.
 */
export function gainCeiling(summary: MixSummary): number {
  const audible = summary.peaks.filter((p) => p > 1e-3).sort();
  if (!audible.length) return 1;
  const loud = audible[Math.floor((audible.length - 1) * 0.98)];
  return Math.min(MAX_GAIN, (CEILING / loud) * 10 ** (MAX_REDUCTION / 20));
}
