// Brings a finished mix to another loudness: one gain for all of it, and a limiter that holds back what would then be
// too loud. It looks at the true peak, the highest point of the wave between the samples, because that is what players
// and encoders run into.
import { dbToGain, SAMPLE_RATE } from '@shared/audio/index';

/** No peak gets above this. The usual limit of streaming services, which leaves room for what encoders add. */
const CEILING = dbToGain(-1);
/** The limiter starts so many samples before a peak, which makes it inaudible, and lets go again slowly. */
const ATTACK = SAMPLE_RATE * 0.005, RELEASE = 1 - Math.exp(-1 / (SAMPLE_RATE * 0.12));

/** Points between two samples, and samples on each side that decide about them. */
const PHASES = 4, SIDE = 8;
/** For each point the weights of the samples around it: a windowed sinc. */
const WEIGHTS = Array.from({ length: PHASES - 1 }, (_, p) => {
  const at = (p + 1) / PHASES, w = Float64Array.from({ length: 2 * SIDE }, (__, i) => {
    const x = i - (SIDE - 1) - at, window = 0.5 + 0.5 * Math.cos((Math.PI * x) / SIDE);
    return (Math.sin(Math.PI * x) / (Math.PI * x)) * window;
  }), sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / sum);
});
/** Between samples a wave can hardly be more than this times as high as they are. */
const OVERSHOOT = 2;

/** Room for everything that waits; a power of two. */
const RING = 1024, MASK = RING - 1;

/** Takes sound of any length and gives back just as much, only later: what is missing comes out of `finish`. */
export class Leveller {
  readonly #left = new Float64Array(RING);
  readonly #right = new Float64Array(RING);
  /** How much each sample must be turned down, and the lowest of these within ATTACK, as a queue of rising values. */
  readonly #need = new Float64Array(RING).fill(1);
  readonly #queue = new Int32Array(RING);
  #first = 0;
  #last = 0;
  /** The gain after the release, and its running mean over ATTACK. */
  readonly #held = new Float64Array(RING).fill(1);
  #gainNow = 1;
  #sum = ATTACK + 1;
  /** Samples taken in. */
  #n = 0;
  /** Up to this sample something nearby may be too loud. */
  #loudUntil = -1;

  constructor(readonly gain: number) {}

  process(left: Float32Array, right: Float32Array): [Float32Array, Float32Array] {
    const count = left.length, late = SIDE + ATTACK, skip = Math.max(0, Math.min(count, late - this.#n));
    const outL = new Float32Array(count - skip), outR = new Float32Array(count - skip);
    for (let i = 0; i < count; i++) this.#step(left[i] * this.gain, right[i] * this.gain, i - skip, outL, outR);
    return [outL, outR];
  }

  finish(): [Float32Array, Float32Array] {
    const silence = new Float32Array(SIDE + ATTACK);
    return this.process(silence, silence);
  }

  #step(l: number, r: number, to: number, outL: Float32Array, outR: Float32Array): void {
    const n = this.#n++, L = this.#left, R = this.#right, need = this.#need, held = this.#held, queue = this.#queue;
    L[n & MASK] = l;
    R[n & MASK] = r;
    if (Math.max(Math.abs(l), Math.abs(r)) * OVERSHOOT > CEILING) this.#loudUntil = n + 2 * SIDE;

    // Sample k has everything around it now.
    const k = n - SIDE, peak = n <= this.#loudUntil ? this.#peakAt(k) : 0;
    need[k & MASK] = peak > CEILING ? CEILING / peak : 1;
    while (this.#last > this.#first && need[queue[(this.#last - 1) & MASK] & MASK] >= need[k & MASK]) this.#last--;
    queue[this.#last++ & MASK] = k;

    // The lowest of m .. k is what sample m has to come down to in time.
    const m = k - ATTACK;
    while (queue[this.#first & MASK] < m) this.#first++;
    const lowest = need[queue[this.#first & MASK] & MASK];
    this.#gainNow = Math.min(lowest, this.#gainNow + (1 - this.#gainNow) * RELEASE);
    if (this.#gainNow > 0.999999) this.#gainNow = 1;
    // The mean of ATTACK + 1 of them goes down in a straight line and arrives together with the peak.
    this.#sum += this.#gainNow - held[(m - ATTACK - 1) & MASK];
    held[m & MASK] = this.#gainNow;
    if (to < 0) return;
    const gain = Math.min(1, this.#sum / (ATTACK + 1));
    outL[to] = L[m & MASK] * gain;
    outR[to] = R[m & MASK] * gain;
  }

  /** The highest point of both channels from sample k to the next one. */
  #peakAt(k: number): number {
    const L = this.#left, R = this.#right;
    let peak = Math.max(Math.abs(L[k & MASK]), Math.abs(R[k & MASK]));
    for (const w of WEIGHTS) {
      let l = 0, r = 0;
      for (let i = 0; i < 2 * SIDE; i++) { const at = (k - SIDE + 1 + i) & MASK; l += w[i] * L[at]; r += w[i] * R[at]; }
      peak = Math.max(peak, Math.abs(l), Math.abs(r));
    }
    return peak;
  }
}
