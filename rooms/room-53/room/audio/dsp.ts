// Sample-level synthesis. Everything here works on plain Float32Arrays: modal
// (damped sine) strikes, filtered noise bursts, pitch glides and a few filters.
// No Web Audio graph in this file.

export const TAU = Math.PI * 2;

export const clamp01 = (x: number) => (x > 1 ? 1 : x > 0 ? x : 0); // NaN -> 0
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const irand = (n: number) => Math.floor(Math.random() * n);
export const pick = <T>(list: readonly T[]): T => list[irand(list.length)];
export const mtof = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Add a struck resonance: a sine that falls to 1/e after `tau` seconds. */
export function mode(
  d: Float32Array,
  sr: number,
  at: number,
  freq: number,
  tau: number,
  amp: number,
  attack = 0,
): void {
  if (freq >= sr * 0.45) return;
  const start = Math.max(0, Math.floor(at * sr));
  const n = Math.min(d.length - start, Math.ceil(tau * sr * 7));
  const w = (TAU * freq) / sr;
  const r = Math.exp(-1 / (tau * sr));
  const k = 2 * r * Math.cos(w);
  const r2 = r * r;
  const rise = Math.max(1, attack * sr);
  let y2 = 0;
  let y1 = r * Math.sin(w);
  for (let i = 1; i < n; i++) {
    d[start + i] += amp * y1 * (i < rise ? i / rise : 1);
    const y = k * y1 - r2 * y2;
    y2 = y1;
    y1 = y;
  }
}

type Burst = {
  amp: number;
  /** Decay time constant, seconds. */
  tau: number;
  hp: number;
  lp: number;
  attack?: number;
};

/** Add a burst of band-limited noise with a quick rise and exponential fall. */
export function burst(d: Float32Array, sr: number, at: number, o: Burst): void {
  const start = Math.max(0, Math.floor(at * sr));
  const rise = Math.max(2, (o.attack ?? 0.0004) * sr);
  const n = Math.min(d.length - start, Math.ceil(rise + o.tau * sr * 7));
  const aL = 1 - Math.exp((-TAU * o.lp) / sr);
  const aH = 1 - Math.exp((-TAU * o.hp) / sr);
  const fall = Math.exp(-1 / (o.tau * sr));
  let l1 = 0;
  let l2 = 0;
  let h1 = 0;
  let env = 1;
  for (let i = 0; i < n; i++) {
    const x = Math.random() * 2 - 1;
    l1 += aL * (x - l1);
    l2 += aL * (l1 - l2);
    h1 += aH * (l2 - h1);
    let e: number;
    if (i < rise) e = i / rise;
    else e = env *= fall;
    d[start + i] += (l2 - h1) * e * o.amp;
  }
}

/** Add a sine (plus optional harmonics) gliding from f0 to f1. */
export function glide(
  d: Float32Array,
  sr: number,
  at: number,
  o: {
    dur: number;
    f0: number;
    f1: number;
    amp: number;
    attack: number;
    tau: number;
    harmonics?: readonly number[];
    /** Amplitude trill in Hz (for chirps). */
    trill?: number;
  },
): void {
  const start = Math.max(0, Math.floor(at * sr));
  const n = Math.min(d.length - start, Math.ceil(o.dur * sr));
  const harmonics = o.harmonics ?? [1];
  const release = Math.min(n * 0.3, 0.03 * sr);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const x = i / n;
    const f = o.f0 * (o.f1 / o.f0) ** x;
    phase += (TAU * f) / sr;
    let env = t < o.attack ? t / o.attack : Math.exp(-(t - o.attack) / o.tau);
    if (i > n - release) env *= (n - i) / release;
    if (o.trill) env *= 0.62 + 0.38 * Math.cos(TAU * o.trill * t);
    let s = 0;
    for (let h = 0; h < harmonics.length; h++) s += harmonics[h] * Math.sin(phase * (h + 1));
    d[start + i] += s * env * o.amp;
  }
}

export type FilterKind = "lowpass" | "highpass" | "bandpass";

/** RBJ biquad, applied in place. */
export function biquad(d: Float32Array, sr: number, kind: FilterKind, freq: number, q: number): void {
  const w = (TAU * Math.min(freq, sr * 0.45)) / sr;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0: number;
  let b1: number;
  let b2: number;
  if (kind === "lowpass") {
    b1 = 1 - cos;
    b0 = b2 = b1 / 2;
  } else if (kind === "highpass") {
    b1 = -(1 + cos);
    b0 = b2 = (1 + cos) / 2;
  } else {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i];
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    d[i] = y;
  }
}

export function peakOf(d: Float32Array): number {
  let p = 0;
  for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i]);
    if (a > p) p = a;
  }
  return p;
}

export function normalise(d: Float32Array, peak = 0.9): void {
  const p = peakOf(d);
  if (p < 1e-9) return;
  const k = peak / p;
  for (let i = 0; i < d.length; i++) d[i] *= k;
}

/** Short linear fades at both ends so a buffer can never click. */
export function fadeEdges(d: Float32Array, sr: number, inSec = 0.0005, outSec = 0.01): void {
  const a = Math.min(d.length, Math.floor(inSec * sr));
  for (let i = 0; i < a; i++) d[i] *= i / a;
  const b = Math.min(d.length, Math.floor(outSec * sr));
  for (let i = 0; i < b; i++) d[d.length - 1 - i] *= i / b;
}

export type NoiseColor = "white" | "pink" | "brown";

/** Fill `d` with noise whose end runs seamlessly back into its start. */
export function loopNoise(d: Float32Array, sr: number, color: NoiseColor): void {
  const n = d.length;
  const x = Math.min(n >> 2, Math.floor(sr * 0.25));
  const raw = new Float32Array(n + x);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let brown = 0;
  for (let i = 0; i < raw.length; i++) {
    const w = Math.random() * 2 - 1;
    if (color === "white") raw[i] = w * 0.5;
    else if (color === "pink") {
      // Paul Kellet's economy pink filter.
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      raw[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16;
    } else {
      brown = (brown + 0.02 * w) / 1.02;
      raw[i] = brown * 3.2;
    }
  }
  for (let i = 0; i < n; i++) d[i] = raw[i];
  // Equal-power crossfade of the overhang into the head.
  for (let i = 0; i < x; i++) {
    const t = ((i / x) * Math.PI) / 2;
    d[i] = raw[i] * Math.sin(t) + raw[n + i] * Math.cos(t);
  }
}

/** Periodic smooth random curve in [0, 1] with about `hz` new values a second. */
export function smoothRandom(d: Float32Array, sr: number, hz: number, shape = 1): void {
  const points = Math.max(4, Math.round((d.length / sr) * hz));
  const v = Array.from({ length: points }, () => Math.random());
  const lo = Math.min(...v);
  const span = Math.max(...v) - lo || 1;
  for (let i = 0; i < points; i++) v[i] = ((v[i] - lo) / span) ** shape;
  for (let i = 0; i < d.length; i++) {
    const p = (i / d.length) * points;
    const k = Math.floor(p);
    const t = 0.5 - 0.5 * Math.cos((p - k) * Math.PI);
    d[i] = v[k % points] + (v[(k + 1) % points] - v[k % points]) * t;
  }
}
