// Small DSP toolbox: seeded random, note maths, a JS biquad, damped-mode
// synthesis and buffer helpers. Pure functions, no Web Audio graph here.

export const TAU = Math.PI * 2;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export type Rand = () => number;

/** mulberry32: small, fast, deterministic. */
export function rng(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const range = (r: Rand, lo: number, hi: number) => lo + (hi - lo) * r();

export const mtof = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "C4" is 60, "F#5", "Db3". */
export function noteToMidi(name: string): number {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  return 12 * (Number(m[3]) + 1) + STEP[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

// ------------------------------------------------------------------ filters

export type BiquadKind = 'lowpass' | 'highpass' | 'bandpass' | 'peaking';

/** RBJ biquad for offline sample-by-sample rendering. */
export class Biq {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(private kind: BiquadKind, private sr: number, f = 1000, q = 0.707, gainDb = 0) {
    this.set(f, q, gainDb);
  }

  set(f: number, q = 0.707, gainDb = 0): this {
    const w = (TAU * clamp(f, 10, this.sr * 0.45)) / this.sr;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
    if (this.kind === 'lowpass') {
      b1 = 1 - cos;
      b0 = b2 = b1 / 2;
      a0 = 1 + alpha;
      a1 = -2 * cos;
      a2 = 1 - alpha;
    } else if (this.kind === 'highpass') {
      b1 = -(1 + cos);
      b0 = b2 = (1 + cos) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cos;
      a2 = 1 - alpha;
    } else if (this.kind === 'bandpass') {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * cos;
      a2 = 1 - alpha;
    } else {
      const A = Math.pow(10, gainDb / 40);
      b0 = 1 + alpha * A;
      b1 = -2 * cos;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cos;
      a2 = 1 - alpha / A;
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
    return this;
  }

  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

// ------------------------------------------------------------- rendering

/** Adds an exponentially decaying sinusoid (one vibration mode) into out. */
export function addMode(
  out: Float32Array,
  sr: number,
  freq: number,
  amp: number,
  tau: number,
  start = 0,
  phase = 0,
): void {
  if (freq <= 0 || freq >= sr * 0.48 || amp === 0) return;
  const i0 = Math.max(0, Math.round(start * sr));
  const len = Math.min(out.length - i0, Math.ceil(tau * sr * 9));
  if (len <= 0) return;
  const r = Math.exp(-1 / (tau * sr));
  const w = (TAU * freq) / sr;
  const k = 2 * r * Math.cos(w);
  const r2 = r * r;
  let y2 = amp * Math.sin(phase);
  let y1 = amp * r * Math.sin(phase + w);
  out[i0] += y2;
  if (len > 1) out[i0 + 1] += y1;
  for (let n = 2; n < len; n++) {
    const y = k * y1 - r2 * y2;
    out[i0 + n] += y;
    y2 = y1;
    y1 = y;
  }
}

export interface BurstOptions {
  start: number;
  amp: number;
  /** Decay time constant. */
  tau: number;
  attack?: number;
  /** Optional filter the noise passes through. */
  filter?: Biq;
}

/** Adds an enveloped noise burst. */
export function addNoise(out: Float32Array, sr: number, r: Rand, o: BurstOptions): void {
  const i0 = Math.max(0, Math.round(o.start * sr));
  const attack = Math.max(1, Math.round((o.attack ?? 0.0005) * sr));
  const len = Math.min(out.length - i0, attack + Math.ceil(o.tau * sr * 8));
  const d = Math.exp(-1 / (o.tau * sr));
  let env = 1;
  for (let n = 0; n < len; n++) {
    let e: number;
    if (n < attack) e = n / attack;
    else {
      e = env;
      env *= d;
    }
    let x = r() * 2 - 1;
    if (o.filter) x = o.filter.run(x);
    out[i0 + n] += x * e * o.amp;
  }
}

export function peakOf(chs: Float32Array[]): number {
  let p = 0;
  for (const c of chs) {
    for (let i = 0; i < c.length; i++) {
      const a = Math.abs(c[i]);
      if (a > p) p = a;
    }
  }
  return p;
}

export function normalizePeak(chs: Float32Array[], peak: number): void {
  const p = peakOf(chs);
  if (p < 1e-9) return;
  const g = peak / p;
  for (const c of chs) for (let i = 0; i < c.length; i++) c[i] *= g;
}

/** Short fades so a one-shot never starts or ends with a step. */
export function fadeEdges(chs: Float32Array[], sr: number, inSec = 0.001, outSec = 0.02): void {
  for (const c of chs) {
    const a = Math.min(c.length, Math.round(inSec * sr));
    const b = Math.min(c.length, Math.round(outSec * sr));
    for (let i = 0; i < a; i++) c[i] *= i / a;
    for (let i = 0; i < b; i++) c[c.length - 1 - i] *= i / b;
  }
}

/** Turns an (length + overlap) signal into a seamless loop of the given length. */
export function makeLoop(src: Float32Array, length: number): Float32Array {
  const out = new Float32Array(length);
  const extra = src.length - length;
  out.set(src.subarray(0, length));
  for (let i = 0; i < extra && i < length; i++) {
    const t = i / extra;
    out[i] = src[i] * Math.sin((t * Math.PI) / 2) + src[length + i] * Math.cos((t * Math.PI) / 2);
  }
  return out;
}

export type NoiseColour = 'white' | 'pink' | 'brown';

export function noise(colour: NoiseColour, length: number, r: Rand): Float32Array {
  const out = new Float32Array(length);
  if (colour === 'white') {
    for (let i = 0; i < length; i++) out[i] = r() * 2 - 1;
  } else if (colour === 'pink') {
    // Paul Kellet's filter.
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const w = r() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else {
    let last = 0;
    for (let i = 0; i < length; i++) {
      last = (last + 0.02 * (r() * 2 - 1)) / 1.02;
      out[i] = last * 3.5;
    }
  }
  return out;
}

export function toBuffer(ctx: BaseAudioContext, chs: Float32Array[], sr: number): AudioBuffer {
  const buf = ctx.createBuffer(chs.length, chs[0].length, sr);
  for (let c = 0; c < chs.length; c++) buf.getChannelData(c).set(chs[c]);
  return buf;
}

export const seconds = (s: number, sr: number) => new Float32Array(Math.ceil(s * sr));

/** Impulse response: sparse early reflections and a darkening exponential tail. */
export function impulse(
  sr: number,
  o: { length: number; t60: number; preDelay: number; bright: number; dark: number; seed: number },
): Float32Array[] {
  const out: Float32Array[] = [];
  const n = Math.ceil(o.length * sr);
  const pre = Math.round(o.preDelay * sr);
  for (let c = 0; c < 2; c++) {
    const r = rng(o.seed + c * 7919);
    const d = new Float32Array(n);
    let lp = 0;
    const k = Math.exp(-6.91 / (o.t60 * sr));
    let env = 1;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / (n - pre);
      const a = o.bright + (o.dark - o.bright) * Math.min(1, t * 2.2);
      lp += a * (r() * 2 - 1 - lp);
      const build = Math.min(1, (i - pre) / (0.012 * sr));
      d[i] = lp * env * build;
      env *= k;
    }
    for (let e = 0; e < 7; e++) {
      const at = pre + Math.round(range(r, 0.004, 0.06) * sr);
      if (at < n) d[at] += (r() < 0.5 ? -1 : 1) * range(r, 0.25, 0.6) * (1 - e / 9);
    }
    fadeEdges([d], sr, 0, 0.2);
    out.push(d);
  }
  return out;
}

/** Transparent below 0.8, then eases into a ceiling under full scale. */
export function softClipCurve(n = 4097): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a < 0.8 ? a : 0.8 + 0.17 * Math.tanh((a - 0.8) / 0.17);
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

/** Gentle even/odd harmonics for the gramophone horn. */
export function warmCurve(drive: number, n = 2049): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(n);
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x) / norm;
  }
  return curve;
}
