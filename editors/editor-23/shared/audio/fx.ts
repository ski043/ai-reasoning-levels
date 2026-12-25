// Per-item sound effects: noise reduction, voice enhancement and a 3-band equaliser.
// `processFx` always starts from a clean state; the mixer calls it on fixed blocks with
// a warm-up in front, which is what makes random access equal sequential rendering.
import type { AudioAnalysis, AudioFx } from '../types.ts';
import { FFT, hann } from './fft.ts';

export const NOISE_FRAME = 1024;
/** buffers must start on a multiple of this so that noise reduction frames line up */
export const NOISE_HOP = 256;
const RATE = 48000;

export interface FxSettings {
  denoise: number; // 0..1
  voice: boolean;
  low: number; // dB
  mid: number;
  high: number;
  /** noise magnitude spectrum from the analysis; needed for noise reduction */
  noise: number[] | null;
  /** voice enhancement first brings the recording's speech to a standard level */
  level: number;
}

const clamp = (v: number | undefined, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v!)) : 0);

/** where voice enhancement wants the louder parts of speech, as RMS */
const VOICE_TARGET = 0.14;
const levels = new WeakMap<AudioAnalysis, number>();

/** gain that brings a recording's speech to the target level (1 without an analysis) */
export function voiceLevel(a: AudioAnalysis | null): number {
  if (!a) return 1;
  let level = levels.get(a);
  if (level === undefined) {
    const step = Math.max(1, Math.floor(a.rms.length / 20000));
    const audible: number[] = [];
    for (let i = 0; i < a.rms.length; i += step) if (a.rms[i] > 0.003) audible.push(a.rms[i]);
    audible.sort((x, y) => x - y);
    // the level that only a tenth of the sound exceeds: speech, not its pauses
    const loud = audible[Math.floor(audible.length * 0.9)];
    // only ever upwards: the compressor already takes care of loud recordings
    levels.set(a, (level = loud ? Math.min(8, Math.max(1, VOICE_TARGET / loud)) : 1));
  }
  return level;
}

/** the settings to process with, or null when the item's sound stays as it is */
export function fxSettings(fx: AudioFx | undefined, analysis: AudioAnalysis | null): FxSettings | null {
  if (!fx) return null;
  const noise = analysis?.noise;
  const hasNoise = !!noise && noise.length > NOISE_FRAME / 2 && noise.some((v) => v > 0);
  const s: FxSettings = {
    denoise: hasNoise ? clamp(fx.denoise, 0, 1) : 0,
    voice: !!fx.voice,
    low: clamp(fx.eq?.low, -18, 18),
    mid: clamp(fx.eq?.mid, -18, 18),
    high: clamp(fx.eq?.high, -18, 18),
    noise: hasNoise ? noise : null,
    level: fx.voice ? voiceLevel(analysis) : 1,
  };
  return s.denoise || s.voice || s.low || s.mid || s.high ? s : null;
}

// ---------------------------------------------------------------- noise reduction

let fft: FFT | null = null;
const window1024 = hann(NOISE_FRAME);
const re = new Float64Array(NOISE_FRAME);
const im = new Float64Array(NOISE_FRAME);

/**
 * Spectral subtraction (Wiener gain with decision-directed smoothing, which avoids the
 * "musical noise" of plain subtraction). Both channels get the same gain per frequency;
 * they share one complex transform (left = real part, right = imaginary part).
 */
export function denoise(l: Float32Array, r: Float32Array, noise: number[], amount: number): void {
  fft ??= new FFT(NOISE_FRAME);
  const N = NOISE_FRAME;
  const half = N / 2;
  const len = l.length;
  const over = 1 + 0.8 * amount;
  const floor = 10 ** (-(34 * amount) / 20);
  const lambda = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) lambda[k] = Math.max((noise[k] * over) ** 2, 1e-12);
  const previous = new Float64Array(half + 1); // cleaned power of the last frame
  const gain = new Float64Array(half + 1);
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  for (let start = NOISE_HOP - N; start < len; start += NOISE_HOP) {
    let silent = true;
    for (let i = 0; i < N; i++) {
      const j = start + i;
      const inside = j >= 0 && j < len;
      re[i] = inside ? l[j] * window1024[i] : 0;
      im[i] = inside ? r[j] * window1024[i] : 0;
      if (re[i] !== 0 || im[i] !== 0) silent = false;
    }
    if (silent) {
      previous.fill(0);
      continue;
    }
    fft.transform(re, im);
    for (let k = 0; k <= half; k++) {
      const m = (N - k) % N;
      const power = (re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) * 0.25;
      const post = power / lambda[k];
      const prior = 0.96 * (previous[k] / lambda[k]) + 0.04 * Math.max(post - 1, 0);
      const g = Math.max(floor, prior / (1 + prior));
      gain[k] = g;
      previous[k] = g * g * power;
    }
    // a little smoothing across frequency removes isolated peaks; clear signal is left alone
    let before = gain[0];
    for (let k = 1; k < half; k++) {
      const here = gain[k];
      if (here < 0.7) gain[k] = Math.max(floor, 0.25 * before + 0.5 * here + 0.25 * gain[k + 1]);
      before = here;
    }
    for (let k = 0; k <= half; k++) {
      re[k] *= gain[k];
      im[k] *= gain[k];
      if (k > 0 && k < half) {
        re[N - k] *= gain[k];
        im[N - k] *= gain[k];
      }
    }
    fft.transform(re, im, true);
    const i0 = Math.max(0, -start);
    const i1 = Math.min(N, len - start);
    // Hann in, Hann out, hop N/4: the squared windows add up to 1.5
    for (let i = i0; i < i1; i++) {
      const w = window1024[i] / 1.5;
      outL[start + i] += re[i] * w;
      outR[start + i] += im[i] * w;
    }
  }
  l.set(outL);
  r.set(outR);
}

// ---------------------------------------------------------------- filters

export interface Biquad {
  b0: number; b1: number; b2: number; a1: number; a2: number;
}

function norm(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Biquad {
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/** filter designs from the Audio EQ Cookbook (R. Bristow-Johnson) */
export function highPass(freq: number, q = Math.SQRT1_2): Biquad {
  const w = (2 * Math.PI * freq) / RATE;
  const c = Math.cos(w), al = Math.sin(w) / (2 * q);
  return norm((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al);
}

export function peaking(freq: number, gainDb: number, q: number): Biquad {
  const A = 10 ** (gainDb / 40);
  const w = (2 * Math.PI * freq) / RATE;
  const c = Math.cos(w), al = Math.sin(w) / (2 * q);
  return norm(1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A);
}

export function lowShelf(freq: number, gainDb: number): Biquad {
  const A = 10 ** (gainDb / 40);
  const w = (2 * Math.PI * freq) / RATE;
  const c = Math.cos(w), al = (Math.sin(w) / 2) * Math.SQRT2, s = 2 * Math.sqrt(A) * al;
  return norm(
    A * (A + 1 - (A - 1) * c + s), 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - s),
    A + 1 + (A - 1) * c + s, -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - s,
  );
}

export function highShelf(freq: number, gainDb: number): Biquad {
  const A = 10 ** (gainDb / 40);
  const w = (2 * Math.PI * freq) / RATE;
  const c = Math.cos(w), al = (Math.sin(w) / 2) * Math.SQRT2, s = 2 * Math.sqrt(A) * al;
  return norm(
    A * (A + 1 + (A - 1) * c + s), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - s),
    A + 1 - (A - 1) * c + s, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - s,
  );
}

export function filter(x: Float32Array, f: Biquad): void {
  let z1 = 0, z2 = 0;
  const { b0, b1, b2, a1, a2 } = f;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const y = b0 * v + z1;
    z1 = b1 * v - a1 * y + z2;
    z2 = b2 * v - a2 * y;
    x[i] = y;
  }
}

/** both channels in one pass */
function filterStereo(l: Float32Array, r: Float32Array, f: Biquad): void {
  let z1 = 0, z2 = 0, w1 = 0, w2 = 0;
  const { b0, b1, b2, a1, a2 } = f;
  for (let i = 0; i < l.length; i++) {
    const u = l[i], v = r[i];
    const x = b0 * u + z1, y = b0 * v + w1;
    z1 = b1 * u - a1 * x + z2;
    z2 = b2 * u - a2 * x;
    w1 = b1 * v - a1 * y + w2;
    w2 = b2 * v - a2 * y;
    l[i] = x;
    r[i] = y;
  }
}

// ---------------------------------------------------------------- compressor

/** stereo-linked soft-knee compressor */
export function compress(
  l: Float32Array, r: Float32Array,
  o: { threshold: number; ratio: number; knee: number; attack: number; release: number; makeup: number },
): void {
  const up = Math.exp(-1 / (o.attack * RATE));
  const down = Math.exp(-1 / (o.release * RATE));
  const slope = 1 / o.ratio - 1;
  const low = o.threshold - o.knee / 2;
  const lowLin = 10 ** (low / 20);
  const toLin = Math.LN10 / 20;
  const unity = Math.exp(o.makeup * toLin);
  let env = 0; // gain reduction in dB, <= 0
  for (let i = 0; i < l.length; i++) {
    const a = Math.abs(l[i]), b = Math.abs(r[i]);
    const x = a > b ? a : b;
    let target = 0;
    if (x > lowLin) {
      const db = 20 * Math.log10(x);
      target = db >= o.threshold + o.knee / 2 ? slope * (db - o.threshold) : (slope * (db - low) ** 2) / (2 * o.knee);
    }
    const k = target < env ? up : down;
    env = k * env + (1 - k) * target;
    const g = env > -1e-4 ? unity : Math.exp((env + o.makeup) * toLin);
    l[i] *= g;
    r[i] *= g;
  }
}

// ---------------------------------------------------------------- chain

function same(a: Float32Array, b: Float32Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** process both buffers in place, starting from silence */
export function processFx(l: Float32Array, r: Float32Array, s: FxSettings): void {
  // most voice recordings are mono: then one channel is processed and copied
  const mono = same(l, r);
  if (s.denoise > 0 && s.noise) denoise(l, r, s.noise, s.denoise);
  if (s.level !== 1) {
    for (let i = 0; i < l.length; i++) {
      l[i] *= s.level;
      r[i] *= s.level;
    }
  }
  const chain: Biquad[] = [];
  if (s.voice) chain.push(highPass(80, 0.54), highPass(80, 1.31), peaking(280, -2.5, 1), peaking(3200, 3.5, 0.9), highShelf(9000, 2));
  if (s.low) chain.push(lowShelf(180, s.low));
  if (s.mid) chain.push(peaking(1100, s.mid, 0.8));
  if (s.high) chain.push(highShelf(4500, s.high));
  for (const f of chain) {
    if (mono) filter(l, f);
    else filterStereo(l, r, f);
  }
  if (mono) r.set(l);
  if (s.voice) compress(l, r, { threshold: -18, ratio: 3, knee: 8, attack: 0.006, release: 0.14, makeup: 5 });
}
