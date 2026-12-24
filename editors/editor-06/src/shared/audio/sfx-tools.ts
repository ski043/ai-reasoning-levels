// The small synthesiser behind the sound effects.
import { BLOCK, SAMPLE_RATE, dbToGain } from './base';
import { Biquad } from './biquad';
import { Reverb } from './fx/space';

export const TAU = 2 * Math.PI;

/** Random numbers that are the same every time. */
export class Dice {
  private state: number;
  constructor(seed: number) { this.state = (seed * 2654435761) >>> 0 || 1; }
  /** 0..1 */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  between(a: number, b: number): number { return a + (b - a) * this.next(); }
  /** White noise, -1..1 */
  noise(): number { return this.next() * 2 - 1; }
}

/** A filter whose corner can move with every sample. */
export class Sweep {
  private z1 = 0; private z2 = 0;
  low = 0; band = 0; high = 0;
  /** `q` around 0.7 is neutral, higher values whistle. `band` has its peak at 1. */
  tick(x: number, freq: number, q: number): this {
    const g = Math.tan((Math.PI * Math.min(freq, 20000)) / SAMPLE_RATE), k = 1 / q;
    const a = 1 / (1 + g * (g + k));
    const v1 = a * (this.z1 + g * (x - this.z2)), v2 = this.z2 + g * v1;
    this.z1 = 2 * v1 - this.z1; this.z2 = 2 * v2 - this.z2;
    this.low = v2; this.band = v1 * k; this.high = x - k * v1 - v2;
    return this;
  }
}

/** A bump over 0..1 that starts and ends at 0 and reaches 1 at a / (a + b). */
export const bump = (x: number, a: number, b: number) => {
  if (x <= 0 || x >= 1) return 0;
  const m = a / (a + b);
  return (x / m) ** a * ((1 - x) / (1 - m)) ** b;
};
export const ramp = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
/** From a to b by equal ratios. */
export const glideTo = (a: number, b: number, x: number) => a * (b / a) ** ramp(x);
/** Quick but click-free start, then exponential decay with the given time constant. */
export const strike = (t: number, decay: number, attack = 0.001) => (t < 0 ? 0 : Math.min(1, t / attack) * Math.exp(-t / decay));

/** A piece of stereo sound that things are added to. */
export class Sketch {
  readonly left: Float32Array;
  readonly right: Float32Array;
  constructor(readonly seconds: number) {
    this.left = new Float32Array(Math.round(seconds * SAMPLE_RATE));
    this.right = new Float32Array(this.left.length);
  }

  /** Adds `fn(t)` (t from 0 to `length`) at `at` seconds. `pan` is -1..1 or a function of t. */
  add(at: number, length: number, fn: (t: number) => number, pan: number | ((t: number) => number) = 0): this {
    const from = Math.round(at * SAMPLE_RATE), n = Math.min(Math.round(length * SAMPLE_RATE), this.left.length - from);
    let l = 1, r = 1;
    for (let i = 0; i < n; i++) {
      if (typeof pan === 'function' ? i % 32 === 0 : i === 0) {
        const angle = (((typeof pan === 'function' ? pan(i / SAMPLE_RATE) : pan) + 1) * Math.PI) / 4;
        l = Math.SQRT2 * Math.cos(angle); r = Math.SQRT2 * Math.sin(angle);
      }
      const v = fn(i / SAMPLE_RATE);
      this.left[from + i] += v * l; this.right[from + i] += v * r;
    }
    return this;
  }

  /** Adds a different sound to each side, for width. */
  addWide(at: number, length: number, make: (side: 0 | 1) => (t: number) => number): this {
    const from = Math.round(at * SAMPLE_RATE), n = Math.min(Math.round(length * SAMPLE_RATE), this.left.length - from);
    const a = make(0), b = make(1);
    for (let i = 0; i < n; i++) { this.left[from + i] += a(i / SAMPLE_RATE); this.right[from + i] += b(i / SAMPLE_RATE); }
    return this;
  }

  map(fn: (x: number, t: number) => number): this {
    for (const side of [this.left, this.right]) for (let i = 0; i < side.length; i++) side[i] = fn(side[i], i / SAMPLE_RATE);
    return this;
  }

  filter(f: Biquad): this { f.run(this.left, this.right); return this; }

  /** Rounds off single high peaks, so that the whole sound can be louder. */
  dense(amount: number): this {
    const peak = this.peak();
    return this.map((x) => Math.tanh((x / peak) * amount));
  }

  private peak(): number {
    let peak = 1e-9;
    for (let i = 0; i < this.left.length; i++) peak = Math.max(peak, Math.abs(this.left[i]), Math.abs(this.right[i]));
    return peak;
  }

  /** Puts the sound into a room. */
  room(amount: number): this {
    const reverb = new Reverb(amount), l = new Float32Array(BLOCK), r = new Float32Array(BLOCK);
    for (let at = 0; at < this.left.length; at += BLOCK) {
      l.fill(0); r.fill(0);
      const a = this.left.subarray(at, at + BLOCK), b = this.right.subarray(at, at + BLOCK);
      l.set(a); r.set(b);
      reverb.process(l, r);
      a.set(l.subarray(0, a.length)); b.set(r.subarray(0, b.length));
    }
    return this;
  }

  /** Removes rumble below hearing, sets the peak to -3 dBFS and makes sure both ends are silent. */
  finish(fadeOut = 0.02): { left: Float32Array; right: Float32Array } {
    this.filter(new Biquad('highpass', 22, 0.7));
    const { left, right } = this, n = left.length;
    const fade = Math.min(n, Math.round(fadeOut * SAMPLE_RATE)), rise = 24;
    for (const side of [left, right]) {
      for (let i = 0; i < rise; i++) side[i] *= i / rise;
      for (let i = 0; i < fade; i++) { const x = (i + 1) / fade; side[n - fade + i] *= 0.5 + 0.5 * Math.cos(Math.PI * x); }
    }
    const gain = dbToGain(-3) / this.peak();
    for (let i = 0; i < n; i++) { left[i] *= gain; right[i] *= gain; }
    return { left, right };
  }
}

/** Sine oscillator that follows a changing frequency without jumps. */
export function tone(freq: (t: number) => number, shape: (phase: number) => number = Math.sin): (t: number) => number {
  let phase = 0;
  return (t) => { phase += (TAU * freq(t)) / SAMPLE_RATE; return shape(phase); };
}
/** Bright waves made of a limited number of overtones, so nothing folds back. */
export const saw = (freq: number, partials = Math.min(40, Math.floor(16000 / freq))) => (phase: number) => {
  let s = 0;
  for (let k = 1; k <= partials; k++) s += Math.sin(phase * k) / k;
  return s * 0.6;
};
export const square = (freq: number, partials = Math.min(25, Math.floor(8000 / freq))) => (phase: number) => {
  let s = 0;
  for (let k = 0; k < partials; k++) s += Math.sin(phase * (2 * k + 1)) / (2 * k + 1);
  return s;
};
/** A struck piece of metal, glass or wood: partials as [ratio, level, decay in seconds]. */
export const struck = (freq: number, partials: [number, number, number][], attack = 0.001) => (t: number) => {
  let s = 0;
  for (const [ratio, level, decay] of partials) if (freq * ratio < 20000) s += level * Math.sin(TAU * freq * ratio * t) * Math.exp(-t / decay);
  return s * Math.min(1, t / attack);
};
/** Noise through a band filter whose corner can move. */
export function wind(dice: Dice, freq: (t: number) => number, q: number, level: (t: number) => number, kind: 'low' | 'band' | 'high' = 'band'): (t: number) => number {
  const f = new Sweep();
  return (t) => f.tick(dice.noise(), freq(t), q)[kind] * level(t);
}
/** A short burst of filtered noise. */
export const knock = (dice: Dice, freq: number, q: number, decay: number, attack = 0.0005) => wind(dice, () => freq, q, (t) => strike(t, decay, attack));
