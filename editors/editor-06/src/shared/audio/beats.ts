// Finds the beat of music, for cutting on it.
import { PEAKS_PER_SECOND } from '../segments';
import { SAMPLE_RATE } from './base';
import { Fft } from './fft';

export interface Beats { /** 0 when no steady beat was found. */ bpm: number; /** Seconds from the start of the data. */ beats: number[]; /** 0..1 */ confidence: number }

/** Steps per second at which changes in the sound are measured. */
const RATE = 100;
const NONE: Beats = { bpm: 0, beats: [], confidence: 0 };

/** Data is interleaved s16 stereo (exact) or waveform data from peaks.bin (good enough for clear beats). */
export function detectBeats(data: Int16Array | Uint8Array): Beats {
  const onsets = data instanceof Int16Array ? onsetsFromPcm(data) : onsetsFromPeaks(data);
  if (onsets.length < 3 * RATE || !normalise(onsets)) return NONE;
  const tempo = findTempo(onsets);
  if (!tempo) return NONE;
  const steps = followBeat(onsets, tempo.period);
  if (steps.length < 4) return NONE;
  return { ...regular(steps, tempo.period), confidence: Math.round(tempo.strength * 100) / 100 };
}

/** How much louder each step is than the one before, summed over 24 frequency bands. */
function onsetsFromPcm(pcm: Int16Array): Float64Array {
  const size = 1024, hop = SAMPLE_RATE / RATE, frames = pcm.length >> 1, count = Math.ceil(frames / hop);
  const fft = new Fft(size), re = new Float64Array(size), im = new Float64Array(size);
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const edges = Array.from({ length: 25 }, (_, b) => Math.round(1 + (300 ** (b / 24) - 1) + b * 0.9));
  let before = new Float64Array(24), now = new Float64Array(24);
  const out = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    const at = k * hop - size / 2;
    for (let i = 0; i < size; i++) {
      const n = at + i;
      re[i] = n >= 0 && n < frames ? ((pcm[2 * n] + pcm[2 * n + 1]) / 65536) * window[i] : 0;
      im[i] = 0;
    }
    fft.forward(re, im);
    let sum = 0;
    for (let b = 0; b < 24; b++) {
      let p = 0;
      for (let j = edges[b]; j < edges[b + 1]; j++) p += re[j] * re[j] + im[j] * im[j];
      now[b] = Math.log10(1 + 100 * Math.sqrt(p));
      if (now[b] > before[b]) sum += now[b] - before[b];
    }
    out[k] = sum;
    [before, now] = [now, before];
  }
  return out;
}

function onsetsFromPeaks(peaks: Uint8Array): Float64Array {
  const n = peaks.length >> 1, out = new Float64Array(n);
  const level = (i: number) => Math.log10(1 + 40 * (peaks[2 * i] + peaks[2 * i + 1]) / 510);
  for (let i = 0; i < n; i++) out[i] = Math.max(0, level(i) - (i ? level(i - 1) : 0));
  return resampleTo(out);
}
const resampleTo = (x: Float64Array) => {
  if (PEAKS_PER_SECOND === RATE) return x;
  return Float64Array.from({ length: Math.floor((x.length * RATE) / PEAKS_PER_SECOND) }, (_, i) => x[Math.floor((i * PEAKS_PER_SECOND) / RATE)]);
};

/** Removes the slow part and scales to unit variance. False if nothing ever happens in the sound. */
function normalise(x: Float64Array): boolean {
  const reach = RATE / 2, n = x.length, sums = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + x[i];
  let power = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - reach), b = Math.min(n, i + reach + 1);
    x[i] = Math.max(0, x[i] - (sums[b] - sums[a]) / (b - a));
    power += x[i] * x[i];
  }
  const scale = Math.sqrt(power / n);
  if (scale < 1e-3) return false;
  for (let i = 0; i < n; i++) x[i] /= scale;
  return true;
}

function correlation(x: Float64Array, lag: number): number {
  let sum = 0;
  for (let i = lag; i < x.length; i++) sum += x[i] * x[i - lag];
  return sum / Math.max(1, x.length - lag);
}

/** The length of a beat in steps, with fractions. */
function findTempo(raw: Float64Array): { period: number; strength: number } | null {
  // Slightly blurred, so that beats that fall between two steps still meet.
  const x = raw.map((v, i) => 0.5 * v + 0.25 * (raw[i - 1] ?? 0) + 0.25 * (raw[i + 1] ?? 0));
  const longest = Math.min(Math.floor(x.length / 2), RATE * 8);
  const own = correlation(x, 0);
  const mean = x.reduce((a, b) => a + b, 0) / x.length;
  const ac = Float64Array.from({ length: longest + 2 }, (_, lag) => (lag < 20 ? 0 : (correlation(x, lag) - mean * mean) / (own - mean * mean)));
  const at = (lag: number) => { const i = Math.floor(lag), f = lag - i; return i + 1 < ac.length ? ac[i] * (1 - f) + ac[i + 1] * f : 0; };
  let best = 0, period = 0;
  for (let lag = 28; lag <= Math.min(170, longest); lag += 0.25) {
    // A real beat also repeats after two, three and four beats.
    let score = 0, weight = 0;
    for (let m = 1; m <= 4; m++) if (lag * m < longest) { score += at(lag * m) / m; weight += 1 / m; }
    const octaves = Math.log2(lag / (RATE / 2));
    score = (score / weight) * Math.exp(-0.5 * (octaves / 0.75) ** 2);
    if (score > best) { best = score; period = lag; }
  }
  if (best < 0.06) return null;
  // Far multiples of the beat pin down its length.
  for (let m = 2; period * m * 1.02 < longest; m *= 2) {
    let top = -Infinity, exact = period;
    const reach = Math.min(0.6, 1.2 / m) + 0.05;
    for (let p = period - reach; p <= period + reach; p += 0.1 / m) { const v = at(p * m); if (v > top) { top = v; exact = p; } }
    if (top < 0.05) break;
    period = exact;
  }
  return { period, strength: Math.min(1, at(period)) };
}

/** Dynamic programming after Ellis: the chain of beats that hits the most onsets while keeping its pace. */
function followBeat(x: Float64Array, period: number): number[] {
  const n = x.length, score = new Float64Array(n), from = new Int32Array(n).fill(-1);
  const lo = Math.round(period * 0.6), hi = Math.round(period * 1.7);
  const cost = Float64Array.from({ length: hi + 1 }, (_, d) => (d < lo ? 0 : 120 * Math.log(d / period) ** 2));
  for (let i = 0; i < n; i++) {
    let top = 0;
    for (let d = lo; d <= hi && d <= i; d++) {
      const s = score[i - d] - cost[d];
      if (s > top) { top = s; from[i] = i - d; }
    }
    score[i] = x[i] + top;
  }
  let end = n - 1;
  for (let i = Math.max(0, n - Math.ceil(period * 1.2)); i < n; i++) if (score[i] > score[end]) end = i;
  const steps: number[] = [];
  for (let i = end; i >= 0; i = from[i]) steps.push(i);
  steps.reverse();
  // Beats before the music starts and after it ends are guesses.
  const strong = (i: number) => { for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) if (x[j] > 0.5) return true; return false; };
  while (steps.length && !strong(steps[0])) steps.shift();
  while (steps.length && !strong(steps[steps.length - 1])) steps.pop();
  return steps.map((i) => {
    const a = x[i - 1] ?? 0, b = x[i], c = x[i + 1] ?? 0, d = a - 2 * b + c;
    return d < 0 && b >= a && b >= c ? i + (0.5 * (a - c)) / d : i;
  });
}

/** Most music is made to a click: then a straight line through all beats is more exact than each single one. */
function regular(steps: number[], period: number): { bpm: number; beats: number[] } {
  const n = steps.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  const places = [0];
  for (let i = 1; i < n; i++) places.push(places[i - 1] + Math.max(1, Math.round((steps[i] - steps[i - 1]) / period)));
  for (let i = 0; i < n; i++) { sx += places[i]; sy += steps[i]; sxx += places[i] ** 2; sxy += places[i] * steps[i]; }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx), begin = (sy - slope * sx) / n;
  const miss = Math.sqrt(steps.reduce((s, y, i) => s + (y - begin - slope * places[i]) ** 2, 0) / n);
  const seconds = (step: number) => Math.max(0, Math.round((step / RATE) * 1e4) / 1e4);
  const bpm = Math.round(((60 * RATE) / slope) * 10) / 10;
  if (miss > 2) return { bpm, beats: steps.map(seconds) };
  return { bpm, beats: Array.from({ length: places[n - 1] + 1 }, (_, i) => seconds(begin + slope * i)) };
}
