// Loudness as broadcasters and YouTube measure it: ITU-R BS.1770 (K-weighting, 400 ms blocks, two gates).
import { SAMPLE_RATE } from './base';

const STEP = SAMPLE_RATE / 10;
const OFFSET = -0.691;
const lufs = (power: number) => OFFSET + 10 * Math.log10(power);
const powerOf = (l: number) => 10 ** ((l - OFFSET) / 10);

/** One channel through the head filter and the low cut of BS.1770, coefficients for 48 kHz. */
class KWeighting {
  private a1 = 0; private a2 = 0; private b1 = 0; private b2 = 0;
  tick(x: number): number {
    const y = 1.53512485958697 * x + this.a1;
    this.a1 = -2.69169618940638 * x + 1.69065929318241 * y + this.a2;
    this.a2 = 1.19839281085285 * x - 0.73248077421585 * y;
    const z = y + this.b1;
    this.b1 = -2 * y + 1.99004745483398 * z + this.b2;
    this.b2 = y - 0.99007225036621 * z;
    return z;
  }
}

export interface Loudness { /** Integrated loudness in LUFS, null for silence. */ integrated: number | null; /** Highest sample, 0..1. */ peak: number }

/** Measures while the sound streams through; chunks can have any size. */
export class LoudnessMeter {
  private readonly left = new KWeighting();
  private readonly right = new KWeighting();
  /** Summed power of each finished 100 ms. */
  private readonly steps: number[] = [];
  private power = 0;
  private filled = 0;
  private peak = 0;

  /** Interleaved s16 stereo. */
  push(pcm: Int16Array): void {
    for (let i = 0; i + 1 < pcm.length; i += 2) this.add(pcm[i] / 32768, pcm[i + 1] / 32768);
  }
  pushFloat(left: Float32Array, right: Float32Array): void {
    for (let i = 0; i < left.length; i++) this.add(left[i], right[i]);
  }

  private add(l: number, r: number): void {
    const a = Math.max(Math.abs(l), Math.abs(r));
    if (a > this.peak) this.peak = a;
    const x = this.left.tick(l), y = this.right.tick(r);
    this.power += x * x + y * y;
    if (++this.filled === STEP) { this.steps.push(this.power); this.power = 0; this.filled = 0; }
  }

  result(): Loudness {
    const { steps, peak } = this;
    const blocks: number[] = [];
    for (let i = 3; i < steps.length; i++) blocks.push((steps[i] + steps[i - 1] + steps[i - 2] + steps[i - 3]) / (4 * STEP));
    if (!blocks.length) {
      // Too short for one block, such as a click sound: take what is there.
      const n = steps.length * STEP + this.filled;
      if (n > 0) blocks.push((steps.reduce((a, b) => a + b, 0) + this.power) / n);
    }
    const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    const heard = blocks.filter((p) => p > powerOf(-70));
    if (!heard.length) return { integrated: null, peak };
    const gate = powerOf(lufs(mean(heard)) - 10);
    return { integrated: lufs(mean(heard.filter((p) => p > gate))), peak };
  }
}

/** YouTube turns louder videos down to this level. */
export const YOUTUBE_LOUDNESS = -14;

/** The volume (0..2) that brings a sound from its measured loudness to the target. */
export function loudnessGain(measured: number, target: number = YOUTUBE_LOUDNESS): number {
  return Math.min(2, 10 ** ((target - measured) / 20));
}
