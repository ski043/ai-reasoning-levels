import { RATE } from './dsp.ts';

/** Measures sound: loudness after ITU-R BS.1770, highest peak, and the beat of music. */

export interface SoundAnalysis {
  /** Integrated loudness in LUFS, or null for silence. */
  lufs: number | null;
  /** Highest sample, 1 = full scale. */
  peak: number;
  bpm: number | null;
  /** Times of the beats in seconds. */
  beats: number[];
}

/** Loudness and highest peak of anything that is handed over piece by piece. */
export class LoudnessMeter {
  private s = new Float64Array(8);
  private step = Math.round(RATE * 0.1);
  private filled = 0;
  private sum = 0;
  private parts: number[] = [];
  peak = 0;

  add(l: Float32Array, r: Float32Array, n: number): void {
    const { s } = this;
    for (let i = 0; i < n; i++) {
      let power = 0;
      for (let c = 0; c < 2; c++) {
        const x = c ? r[i] : l[i];
        const a = Math.abs(x);
        if (a > this.peak) this.peak = a;
        const o = c * 4;
        // High shelf for the head, then a high-pass.
        const y = 1.53512485958697 * x + s[o];
        s[o] = -2.69169618940638 * x + 1.69065929318241 * y + s[o + 1];
        s[o + 1] = 1.19839281085285 * x - 0.73248077421585 * y;
        const z = y + s[o + 2];
        s[o + 2] = -2 * y + 1.99004745483398 * z + s[o + 3];
        s[o + 3] = y - 0.99007225036621 * z;
        power += z * z;
      }
      this.sum += power;
      if (++this.filled === this.step) {
        this.parts.push(this.sum / this.step);
        this.sum = 0;
        this.filled = 0;
      }
    }
  }

  get lufs(): number | null {
    const { parts } = this;
    // Short sounds are padded, so even a click gets a value.
    if (this.filled > 0 && parts.length < 4) parts.push(this.sum / this.step);
    const blocks: number[] = [];
    const span = Math.min(4, Math.max(1, parts.length));
    for (let i = 0; i + span <= parts.length; i++) {
      let p = 0;
      for (let k = 0; k < span; k++) p += parts[i + k];
      blocks.push(p / span);
    }
    const level = (p: number) => -0.691 + 10 * Math.log10(Math.max(p, 1e-12));
    const loud = blocks.filter((p) => level(p) > -70);
    if (loud.length === 0) return null;
    const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    const gate = level(mean(loud)) - 10;
    const kept = loud.filter((p) => level(p) > gate);
    return Math.round(level(mean(kept.length ? kept : loud)) * 10) / 10;
  }
}

const HOP = 480;
const SIZE = 1024;
const FRAMES_PER_SECOND = RATE / HOP;

/** How much new sound begins at every moment (100 values per second). */
export class OnsetMeter {
  private ring = new Float32Array(SIZE);
  private fresh = 0;
  private before = new Float32Array(24);
  private re = new Float32Array(SIZE);
  private im = new Float32Array(SIZE);
  private window = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  private edges = Array.from({ length: 25 }, (_, i) => Math.round(1 + (SIZE / 2 - 1) * ((2 ** ((i / 24) * 7) - 1) / 127)));
  readonly flux: number[] = [];
  /** Only what starts in the lowest tones. */
  readonly low: number[] = [];

  add(l: Float32Array, r: Float32Array, n: number): void {
    for (let i = 0; i < n; i++) {
      this.ring[SIZE - HOP + this.fresh] = (l[i] + r[i]) * 0.5;
      if (++this.fresh === HOP) {
        this.frame();
        this.ring.copyWithin(0, HOP);
        this.fresh = 0;
      }
    }
  }

  private frame(): void {
    const { re, im, ring, window, edges, before } = this;
    for (let i = 0; i < SIZE; i++) {
      re[i] = ring[i] * window[i];
      im[i] = 0;
    }
    fft(re, im);
    let sum = 0;
    let low = 0;
    for (let b = 0; b < 24; b++) {
      let p = 0;
      for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]); k++) p += re[k] * re[k] + im[k] * im[k];
      const level = Math.log10(1e-3 + Math.sqrt(p));
      // Low notes and drums count more than the rest.
      const rise = Math.max(0, level - before[b]);
      sum += rise * (b < 6 ? 1.6 : 1);
      if (b < 6) low += rise;
      before[b] = level;
    }
    this.flux.push(sum);
    this.low.push(low);
  }
}

export function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    const wr = Math.cos(a);
    const wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k;
        const q = p + len / 2;
        const xr = re[q] * cr - im[q] * ci;
        const xi = re[q] * ci + im[q] * cr;
        re[q] = re[p] - xr;
        im[q] = im[p] - xi;
        re[p] += xr;
        im[p] += xi;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
}

const TONE_SIZE = 4096;
const TONE_RATE = RATE / 4;
const TONE_HOP = TONE_RATE / 10;
/** Numbers per moment: twelve for the notes, six for the balance from deep to bright. */
export const TONE_VALUES = 18;
export const TONES_PER_SECOND = 10;
const TONE_EDGES = [0, 100, 250, 600, 1500, 3500, TONE_RATE / 2];

/** Which notes sound and how bright it is, ten times per second. Two moments that look alike sound alike. */
class ToneMeter {
  private ring = new Float32Array(TONE_SIZE);
  private fresh = 0;
  private sum = 0;
  private taken = 0;
  private re = new Float32Array(TONE_SIZE);
  private im = new Float32Array(TONE_SIZE);
  private window = Float32Array.from({ length: TONE_SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / TONE_SIZE));
  private note = Int8Array.from({ length: TONE_SIZE / 2 }, (_, k) => {
    const f = (k * TONE_RATE) / TONE_SIZE;
    return f < 100 || f > 2100 ? -1 : ((Math.round(12 * Math.log2(f / 440)) % 12) + 12) % 12;
  });
  private band = Int8Array.from({ length: TONE_SIZE / 2 }, (_, k) => TONE_EDGES.findIndex((_, i) => (k * TONE_RATE) / TONE_SIZE < TONE_EDGES[i + 1]));
  readonly values: number[] = [];

  add(l: Float32Array, r: Float32Array, n: number): void {
    for (let i = 0; i < n; i++) {
      this.sum += l[i] + r[i];
      if (++this.taken < 4) continue;
      this.ring[TONE_SIZE - TONE_HOP + this.fresh] = this.sum / 8;
      this.sum = 0;
      this.taken = 0;
      if (++this.fresh === TONE_HOP) {
        this.frame();
        this.ring.copyWithin(0, TONE_HOP);
        this.fresh = 0;
      }
    }
  }

  private frame(): void {
    const { re, im, ring, window, note, band } = this;
    for (let i = 0; i < TONE_SIZE; i++) { re[i] = ring[i] * window[i]; im[i] = 0; }
    fft(re, im);
    const notes = new Float64Array(12);
    const bands = new Float64Array(6);
    for (let k = 1; k < TONE_SIZE / 2; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      if (note[k] >= 0) notes[note[k]] += Math.sqrt(p);
      bands[band[k]] += p;
    }
    const top = Math.max(...notes, 1e-6);
    for (const v of notes) this.values.push(Math.round((v / top) * 255));
    for (const p of bands) this.values.push(Math.round(Math.min(1, Math.max(0, (10 * Math.log10(p + 1e-9) + 30) / 80)) * 255));
  }
}

/** Finds the tempo, then the row of beats that fits the onsets best. */
export function findBeats(flux: number[]): { bpm: number | null; beats: number[] } {
  const n = flux.length;
  if (n < FRAMES_PER_SECOND * 4) return { bpm: null, beats: [] };
  // Removes the slowly changing part, so only clear hits remain.
  const onset = new Float32Array(n);
  let mean = 0;
  const R = 50;
  let sum = 0;
  for (let i = 0; i < Math.min(n, R); i++) sum += flux[i];
  for (let i = 0; i < n; i++) {
    if (i + R < n) sum += flux[i + R];
    if (i - R - 1 >= 0) sum -= flux[i - R - 1];
    onset[i] = Math.max(0, flux[i] - (sum / Math.min(n, 2 * R + 1)) * 1.15);
    mean += onset[i];
  }
  mean /= n;
  if (mean < 1e-4) return { bpm: null, beats: [] };
  let deviation = 0;
  for (let i = 0; i < n; i++) deviation += (onset[i] - mean) ** 2;
  deviation = Math.sqrt(deviation / n) || 1;
  for (let i = 0; i < n; i++) onset[i] /= deviation;

  const span = Math.min(n, FRAMES_PER_SECOND * 180);
  const lo = Math.round((60 / 190) * FRAMES_PER_SECOND);
  const hi = Math.round((60 / 55) * FRAMES_PER_SECOND);
  const echo = new Float32Array(hi * 2 + 2);
  for (let lag = lo; lag < echo.length; lag++) {
    let c = 0;
    for (let i = lag; i < span; i++) c += onset[i] * onset[i - lag];
    echo[lag] = c / span;
  }
  let period = 0;
  let top = 0;
  for (let lag = lo; lag <= hi; lag++) {
    const tempo = (60 * FRAMES_PER_SECOND) / lag;
    const liked = Math.exp(-0.5 * (Math.log2(tempo / 118) / 0.75) ** 2);
    const score = (echo[lag] + 0.5 * (echo[lag * 2] ?? 0)) * liked;
    if (score > top) { top = score; period = lag; }
  }
  if (!period || top < 0.05) return { bpm: null, beats: [] };
  const [a, b, c] = [echo[period - 1], echo[period], echo[period + 1]];
  const exact = period + (a + c !== 2 * b ? (0.5 * (a - c)) / (a - 2 * b + c) : 0);

  // Dynamic programming: every beat follows another one about a period earlier.
  const score = new Float32Array(n);
  const from = new Int32Array(n).fill(-1);
  const far = Math.round(exact * 2);
  const near = Math.round(exact / 2);
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let j = Math.max(0, i - far); j <= i - near; j++) {
      const s = score[j] - 90 * Math.log((i - j) / exact) ** 2;
      if (s > best) { best = s; from[i] = j; }
    }
    const here = onset[i] + 0.5 * ((onset[i - 1] ?? 0) + (onset[i + 1] ?? 0));
    score[i] = here + best;
  }
  let at = n - 1;
  for (let i = Math.max(0, n - far); i < n; i++) if (score[i] > score[at]) at = i;
  const beats: number[] = [];
  for (; at >= 0; at = from[at]) beats.push(Math.round((at / FRAMES_PER_SECOND) * 1000) / 1000);
  beats.reverse();
  return { bpm: Math.round(((60 * FRAMES_PER_SECOND) / exact) * 10) / 10, beats };
}

/** Feeds samples piece by piece, then `result` tells everything. */
export class SoundAnalyser {
  private loudness = new LoudnessMeter();
  private onsets = new OnsetMeter();
  private tones = new ToneMeter();
  add(l: Float32Array, r: Float32Array, n: number): void {
    this.loudness.add(l, r, n);
    // An hour of beats is more than anybody needs.
    if (this.onsets.flux.length >= 3600 * FRAMES_PER_SECOND) return;
    this.onsets.add(l, r, n);
    this.tones.add(l, r, n);
  }
  get tone(): Uint8Array { return Uint8Array.from(this.tones.values); }
  result(): SoundAnalysis {
    return { lufs: this.loudness.lufs, peak: Math.round(this.loudness.peak * 1e4) / 1e4, ...findBeats(this.onsets.flux) };
  }
}
