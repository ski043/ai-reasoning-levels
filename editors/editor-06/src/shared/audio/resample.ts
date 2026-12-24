import { BLOCK } from './base';

const CROSSINGS = 24;
const PHASES = 512;
const CUTOFF = 0.92;

/** Half of a Kaiser-windowed sinc, `PHASES` values per zero crossing. */
const kernel = (() => {
  const bessel = (x: number) => { let sum = 1, term = 1; for (let k = 1; k < 40; k++) { term *= (x / (2 * k)) ** 2; sum += term; } return sum; };
  const beta = 7.5, size = CROSSINGS * PHASES, table = new Float64Array(size + 2);
  for (let i = 0; i <= size; i++) {
    const x = i / PHASES, sinc = i === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    table[i] = sinc * (bessel(beta * Math.sqrt(1 - (i / size) ** 2)) / bessel(beta));
  }
  return table;
})();

type Read = (from: number, count: number, left: Float32Array, right: Float32Array) => void;

/** When reading faster, everything above the new limit has to go first or it would fold back. */
const scaleFor = (ratio: number) => CUTOFF / Math.max(1, ratio);

/** Band-limited reading at `ratio` times the speed, or at most that. Has no memory: the same position always gives the same samples. */
export class Resampler {
  /** Samples needed to each side of a position. */
  readonly reach: number;
  private readonly scale: number;
  private readonly left: Float32Array;
  private readonly right: Float32Array;

  constructor(private readonly ratio: number) {
    this.scale = scaleFor(ratio);
    this.reach = Math.ceil(CROSSINGS / this.scale) + 1;
    const size = Math.ceil(BLOCK * ratio) + 2 * this.reach + 4;
    this.left = new Float32Array(size);
    this.right = new Float32Array(size);
  }

  /** Output sample i is the input at `position + i * ratio`. */
  render(position: number, outL: Float32Array, outR: Float32Array, read: Read): void {
    const { ratio, scale } = this;
    const from = this.load(position, position + (BLOCK - 1) * ratio, read);
    this.weigh((i) => position + i * ratio - from, () => scale, outL, outR);
  }

  /** Output sample i is the input at `course.at(n + i)`; the speed changes all the time, but is never above `ratio`. */
  renderAlong(n: number, course: { at(n: number): number; speedAt(n: number): number }, outL: Float32Array, outR: Float32Array, read: Read): void {
    const from = this.load(course.at(n), course.at(n + BLOCK - 1), read);
    this.weigh((i) => course.at(n + i) - from, (i) => scaleFor(course.speedAt(n + i)), outL, outR);
  }

  /** Reads the input around `first` to `last`. Returns the position of what is now at index 0. */
  private load(first: number, last: number, read: Read): number {
    const from = Math.floor(first) - this.reach;
    read(from, Math.floor(last) + this.reach + 1 - from, this.left, this.right);
    return from;
  }

  private weigh(place: (i: number) => number, scaleAt: (i: number) => number, outL: Float32Array, outR: Float32Array): void {
    const { left, right } = this, limit = CROSSINGS * PHASES;
    for (let i = 0; i < BLOCK; i++) {
      const p = place(i), scale = scaleAt(i), step = scale * PHASES;
      const mid = Math.floor(p), frac = p - mid;
      let l = 0, r = 0;
      for (let j = mid, x = frac * step; x < limit; j--, x += step) {
        const k = x | 0, a = kernel[k], c = a + (kernel[k + 1] - a) * (x - k);
        l += left[j] * c; r += right[j] * c;
      }
      for (let j = mid + 1, x = (1 - frac) * step; x < limit; j++, x += step) {
        const k = x | 0, a = kernel[k], c = a + (kernel[k + 1] - a) * (x - k);
        l += left[j] * c; r += right[j] * c;
      }
      outL[i] = l * scale;
      outR[i] = r * scale;
    }
  }
}
