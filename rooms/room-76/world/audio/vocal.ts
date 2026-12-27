// Additive formant synthesis: a harmonic series whose partial levels follow a
// moving vocal tract. Used for the whale, the crowd and the party horns.

import { TAU, clamp, lerp } from './dsp';

export type Formants = [number, number, number];

export const VOWELS: Record<'ah' | 'eh' | 'oh' | 'oo' | 'ee', Formants> = {
  ah: [760, 1180, 2700],
  eh: [530, 1840, 2480],
  oh: [500, 870, 2450],
  oo: [330, 720, 2400],
  ee: [290, 2200, 2950],
};

const BW = [95, 125, 200];
const GAIN = [1, 0.62, 0.22];

/** Spectral level of a vocal tract with the given formants at frequency f. */
export function formantGain(f: number, fm: Formants, sharp = 1): number {
  let g = 0.025;
  for (let j = 0; j < 3; j++) {
    const d = (f - fm[j]) / (BW[j] * sharp);
    g += GAIN[j] / (1 + d * d);
  }
  return g;
}

export interface VocalPart {
  start: number;
  dur: number;
  /** Fundamental in Hz at local time t. */
  f0: (t: number) => number;
  formants: (t: number) => Formants;
  amp: (t: number) => number;
  /** -1 left .. 1 right */
  pan?: number;
  /** Highest harmonic frequency. */
  ceiling?: number;
  /** Source roll-off exponent; larger is darker. */
  tilt?: number;
  maxHarmonics?: number;
  sharp?: number;
}

/** Adds one voice into a stereo pair (R may equal L for mono). */
export function addVocal(L: Float32Array, R: Float32Array, sr: number, p: VocalPart): void {
  const block = 96;
  const i0 = Math.max(0, Math.round(p.start * sr));
  const len = Math.min(L.length - i0, Math.ceil(p.dur * sr));
  if (len <= 0) return;
  const pan = clamp(p.pan ?? 0, -1, 1);
  const stereo = L !== R;
  const gl = stereo ? Math.cos(((pan + 1) * Math.PI) / 4) * 1.414 : 1;
  const gr = stereo ? Math.sin(((pan + 1) * Math.PI) / 4) * 1.414 : 0;
  const maxH = p.maxHarmonics ?? 24;
  const ceiling = Math.min(p.ceiling ?? 4000, sr * 0.45);
  const tilt = p.tilt ?? 0.9;
  const prev = new Float64Array(maxH + 1);
  const next = new Float64Array(maxH + 1);
  let phase = 0;
  let f = p.f0(0);

  const spectrum = (t: number, f0: number, into: Float64Array) => {
    const fm = p.formants(t);
    const a = p.amp(t);
    for (let k = 1; k <= maxH; k++) {
      const hz = k * f0;
      if (hz > ceiling) {
        into[k] = 0;
        continue;
      }
      // fade the top harmonics so gliding pitch never switches one on abruptly
      const edge = clamp((ceiling - hz) / (ceiling * 0.2), 0, 1);
      into[k] = (a * edge * formantGain(hz, fm, p.sharp)) / Math.pow(k, tilt);
    }
  };

  spectrum(0, f, prev);
  for (let b = 0; b < len; b += block) {
    const n = Math.min(block, len - b);
    const t1 = (b + n) / sr;
    const f1 = p.f0(t1);
    spectrum(t1, f1, next);
    let top = 0;
    for (let k = maxH; k >= 1; k--) {
      if (next[k] > 0 || prev[k] > 0) {
        top = k;
        break;
      }
    }
    for (let i = 0; i < n; i++) {
      const x = i / n;
      phase += (TAU * lerp(f, f1, x)) / sr;
      if (phase > TAU) phase -= TAU;
      const s = Math.sin(phase);
      const c = 2 * Math.cos(phase);
      let y2 = 0;
      let y1 = s;
      let sum = 0;
      for (let k = 1; k <= top; k++) {
        sum += y1 * (prev[k] + (next[k] - prev[k]) * x);
        const y = c * y1 - y2;
        y2 = y1;
        y1 = y;
      }
      const at = i0 + b + i;
      L[at] += sum * gl;
      if (stereo) R[at] += sum * gr;
    }
    prev.set(next);
    f = f1;
  }
}

/** Piecewise curve through [time, value] points with cosine easing. */
export function curve(points: [number, number][]): (t: number) => number {
  return (t: number) => {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      const [t1, v1] = points[i];
      if (t <= t1) {
        const [t0, v0] = points[i - 1];
        const x = (t - t0) / (t1 - t0);
        return v0 + (v1 - v0) * (0.5 - 0.5 * Math.cos(Math.PI * x));
      }
    }
    return points[points.length - 1][1];
  };
}
