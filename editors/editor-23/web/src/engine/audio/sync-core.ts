// Finds where one recording sits inside another: the camera's sound and a separate
// microphone's sound of the same take. Two stages:
//  1. coarse: how loud each of three frequency bands is, 500 times a second, and only its
//     changes (syllables, claps). That looks the same through very different microphones.
//     The two are cross-correlated over every possible offset at once.
//  2. fine: for the best candidates, a few short passages with a lot going on are compared
//     sample by sample (phase-weighted cross-correlation).
import { FFT } from '../../../../shared/audio/fft.ts';
import { highPass } from '../../../../shared/audio/fx.ts';
import type { Biquad } from '../../../../shared/audio/fx.ts';
import { SAMPLE_RATE } from '../../../../shared/types.ts';

export interface SoundReader {
  /** samples at 48 kHz */
  readonly length: number;
  /** mono samples [start, start + count), zero outside the file */
  read(start: number, count: number): Promise<Float32Array>;
}

export interface SoundOffset {
  /** seconds: time s of the first file sounds like time s + offset of the second */
  offset: number;
  /** 0..1: how sure the match is. Below about 0.5, do not trust it without listening. */
  confidence: number;
}

/** samples per feature frame (2 ms) */
const HOP = 96;
const FRAMES_PER_SECOND = SAMPLE_RATE / HOP;
const BANDS: [number, number][] = [[120, 600], [600, 2000], [2000, 6000]];
const CHUNK = SAMPLE_RATE * 10;
/** candidates from the coarse stage that are looked at closely */
const CANDIDATES = 4;
/** fine stage: passage length and how far around the coarse offset it searches */
const PASSAGE = Math.round(SAMPLE_RATE * 1.5);
const MARGIN = Math.round(SAMPLE_RATE * 0.08);
const PASSAGES = 7;

function lowPass(freq: number, q = Math.SQRT1_2): Biquad {
  const w = (2 * Math.PI * freq) / SAMPLE_RATE;
  const c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  return { b0: (1 - c) / 2 / a0, b1: (1 - c) / a0, b2: (1 - c) / 2 / a0, a1: (-2 * c) / a0, a2: (1 - al) / a0 };
}

/** a biquad that keeps its state between chunks */
function running(f: Biquad): (x: Float32Array, n: number) => void {
  let z1 = 0, z2 = 0;
  return (x, n) => {
    for (let i = 0; i < n; i++) {
      const v = x[i];
      const y = f.b0 * v + z1;
      z1 = f.b1 * v - f.a1 * y + z2;
      z2 = f.b2 * v - f.a2 * y;
      x[i] = y;
    }
  };
}

function check(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new DOMException('Cancelled.', 'AbortError');
}

/** per band: how the level changes, one value every 2 ms */
export async function soundFeatures(source: SoundReader, signal?: AbortSignal): Promise<Float64Array[]> {
  const frames = Math.floor(source.length / HOP);
  const energy = BANDS.map(() => new Float64Array(frames));
  const chains = BANDS.map(([lo, hi]) => [running(highPass(lo)), running(lowPass(hi))]);
  const band = new Float32Array(CHUNK);
  for (let at = 0; at < frames * HOP; at += CHUNK) {
    check(signal);
    const n = Math.min(CHUNK, frames * HOP - at);
    const x = await source.read(at, n);
    BANDS.forEach((_, b) => {
      band.set(x);
      for (const f of chains[b]) f(band, n);
      const e = energy[b];
      for (let i = 0; i < n; i++) e[(at + i) / HOP | 0] += band[i] * band[i];
    });
  }
  return energy.map(levelChanges);
}

/** logarithmic level over 8 ms, above the recording's noise, without its slow drift */
function levelChanges(e: Float64Array): Float64Array {
  const n = e.length;
  const level = new Float64Array(n);
  for (let i = 0; i < n; i++) level[i] = ((e[i - 1] ?? 0) + e[i] + (e[i + 1] ?? 0) + (e[i + 2] ?? 0)) / 4;
  // the quiet parts of this recording; what moves below it is noise
  const step = Math.max(1, Math.floor(n / 20000));
  const sample: number[] = [];
  for (let i = 0; i < n; i += step) if (level[i] > 1e-9) sample.push(level[i]);
  sample.sort((a, b) => a - b);
  const floor = (sample[Math.floor(sample.length * 0.2)] ?? 0) + 1e-8;
  const log = level.map((v) => Math.log(v + floor));
  const half = FRAMES_PER_SECOND * 0.2;
  const out = new Float64Array(n);
  let sum = 0, from = 0, to = 0;
  for (let i = 0; i < n; i++) {
    while (to < Math.min(n, i + half + 1)) sum += log[to++];
    while (from < i - half) sum -= log[from++];
    out[i] = log[i] - sum / (to - from);
  }
  return out;
}

const nextPower = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(4, n)));

interface Candidate {
  /** feature frames: frame t of the first file matches frame t + lag of the second */
  lag: number;
  score: number;
}

/** the best few offsets by the features, best first */
export function coarseOffsets(a: Float64Array[], b: Float64Array[]): Candidate[] {
  const na = a[0].length, nb = b[0].length;
  if (!na || !nb) return [];
  const size = nextPower(na + nb);
  const fft = new FFT(size);
  const crossRe = new Float64Array(size), crossIm = new Float64Array(size);
  const re = new Float64Array(size), im = new Float64Array(size);
  for (let band = 0; band < a.length; band++) {
    // two real signals share one complex transform
    re.fill(0);
    im.fill(0);
    re.set(a[band]);
    im.set(b[band]);
    fft.transform(re, im);
    for (let k = 0; k < size; k++) {
      const m = (size - k) % size;
      const ar = (re[k] + re[m]) / 2, ai = (im[k] - im[m]) / 2;
      const br = (im[k] + im[m]) / 2, bi = (re[m] - re[k]) / 2;
      crossRe[k] += ar * br + ai * bi;
      crossIm[k] += ar * bi - ai * br;
    }
  }
  fft.transform(crossRe, crossIm, true);

  // energy before each frame, to judge each offset by what overlaps at it
  const running = (f: Float64Array[]) => {
    const out = new Float64Array(f[0].length + 1);
    for (let i = 0; i < f[0].length; i++) {
      let e = 0;
      for (const band of f) e += band[i] * band[i];
      out[i + 1] = out[i] + e;
    }
    return out;
  };
  const ea = running(a), eb = running(b);
  const least = Math.max(50, Math.min(2 * FRAMES_PER_SECOND, Math.floor(Math.min(na, nb) * 0.5)));
  const first = -(na - least), last = nb - least;
  if (last < first) return [];
  const scores = new Float64Array(last - first + 1);
  for (let lag = first; lag <= last; lag++) {
    const lo = Math.max(0, -lag), hi = Math.min(na, nb - lag);
    const n = hi - lo;
    const norm = Math.sqrt((ea[hi] - ea[lo]) * (eb[hi + lag] - eb[lo + lag]));
    // a short overlap matches by chance more easily
    if (n >= least && norm > 1e-9) scores[lag - first] = (crossRe[lag >= 0 ? lag : size + lag] / norm) * Math.sqrt(n / (n + FRAMES_PER_SECOND));
  }
  const out: Candidate[] = [];
  const apart = FRAMES_PER_SECOND / 4;
  for (let c = 0; c < CANDIDATES; c++) {
    let best = -1;
    for (let i = 0; i < scores.length; i++) if (scores[i] > (best < 0 ? 0 : scores[best])) best = i;
    if (best < 0) break;
    out.push({ lag: best + first, score: scores[best] });
    scores.fill(0, Math.max(0, best - apart), Math.min(scores.length, best + apart + 1));
  }
  return out;
}

interface Match {
  /** centre of the passage in the first file, seconds */
  at: number;
  /** measured offset, seconds */
  offset: number;
  /** how far the correlation peak stands above its surroundings */
  sharp: number;
}

/** passages of the first file worth comparing: the liveliest in each part of the overlap */
function passages(features: Float64Array[], from: number, to: number): { start: number; count: number }[] {
  const count = Math.min(PASSAGE, to - from);
  if (count < SAMPLE_RATE / 4) return [];
  const parts = Math.max(1, Math.min(PASSAGES, Math.floor((to - from) / count)));
  const n = features[0].length;
  const total = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (const band of features) e += Math.abs(band[i]);
    total[i + 1] = total[i] + e;
  }
  const width = Math.floor(count / HOP);
  const out: { start: number; count: number }[] = [];
  for (let p = 0; p < parts; p++) {
    const lo = Math.floor((from + ((to - from) * p) / parts) / HOP);
    const hi = Math.max(lo, Math.floor((from + ((to - from) * (p + 1)) / parts) / HOP) - width);
    let best = lo;
    for (let i = lo; i <= hi; i += 25) if (total[i + width] - total[i] > total[best + width] - total[best]) best = i;
    out.push({ start: best * HOP, count });
  }
  return out;
}

/** where x (from the first file) sits in y, which starts `MARGIN` samples before the expected place */
function align(x: Float32Array, y: Float32Array, fft: FFT): { shift: number; sharp: number } | null {
  const size = fft.n;
  const re = new Float64Array(size), im = new Float64Array(size);
  re.set(x);
  im.set(y);
  fft.transform(re, im);
  const outRe = new Float64Array(size), outIm = new Float64Array(size);
  const low = Math.ceil((150 * size) / SAMPLE_RATE), high = Math.floor((7000 * size) / SAMPLE_RATE);
  const cross = new Float64Array(2 * (high + 1));
  let typical = 0;
  for (let k = low; k <= high; k++) {
    const m = size - k;
    const ar = (re[k] + re[m]) / 2, ai = (im[k] - im[m]) / 2;
    const br = (im[k] + im[m]) / 2, bi = (re[m] - re[k]) / 2;
    const cr = ar * br + ai * bi, ci = ar * bi - ai * br;
    cross[2 * k] = cr;
    cross[2 * k + 1] = ci;
    typical += Math.hypot(cr, ci);
  }
  typical /= high - low + 1;
  if (!(typical > 1e-9)) return null;
  for (let k = low; k <= high; k++) {
    const cr = cross[2 * k], ci = cross[2 * k + 1];
    // mostly phase: the microphones' different colouring hardly matters
    const w = 1 / (Math.hypot(cr, ci) ** 0.8 + typical ** 0.8 * 0.05);
    outRe[k] = outRe[size - k] = cr * w;
    outIm[k] = ci * w;
    outIm[size - k] = -ci * w;
  }
  fft.transform(outRe, outIm, true);
  let best = 0;
  // (a microphone may record upside down: the strongest peak of either sign counts)
  for (let i = 1; i <= 2 * MARGIN; i++) if (Math.abs(outRe[i]) > Math.abs(outRe[best])) best = i;
  let sum = 0, n = 0;
  for (let i = 0; i <= 2 * MARGIN; i++) {
    if (Math.abs(i - best) <= 48) continue;
    sum += outRe[i] * outRe[i];
    n++;
  }
  const rms = Math.sqrt(sum / n);
  if (!(rms > 0)) return null;
  const sign = outRe[best] < 0 ? -1 : 1;
  const before = sign * (outRe[best - 1] ?? 0), here = sign * outRe[best], after = sign * outRe[best + 1];
  const curve = before - 2 * here + after;
  const sub = best > 0 && curve < 0 ? Math.max(-0.5, Math.min(0.5, (before - after) / (2 * curve))) : 0;
  return { shift: best + sub - MARGIN, sharp: here / rms };
}

const median = (x: number[]) => {
  const s = [...x].sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : 0;
};

/** a peak this far above its surroundings is not chance */
const SHARP = 6;
/** passages that agree within this belong to the same offset, seconds */
const TOLERANCE = 0.002;

/**
 * The offset most passages agree on. Two recorders never run at exactly the same speed, so
 * a slow steady drift between them is allowed for; the offset is the one half way through.
 */
function agree(matches: Match[], middle: number): { offset: number; inliers: Match[] } {
  const sharp = matches.filter((m) => m.sharp >= SHARP);
  let best: { offset: number; drift: number; inliers: Match[]; weight: number } | null = null;
  const consider = (at: number, offset: number, drift: number) => {
    const inliers = sharp.filter((m) => Math.abs(m.offset - (offset + drift * (m.at - at))) <= TOLERANCE);
    const weight = inliers.reduce((sum, m) => sum + Math.min(30, m.sharp), 0);
    if (!best || weight > best.weight) best = { offset: offset + drift * (middle - at), drift, inliers, weight };
  };
  for (const a of sharp) {
    consider(a.at, a.offset, 0);
    for (const b of sharp) {
      if (b.at - a.at < 20) continue;
      const drift = (b.offset - a.offset) / (b.at - a.at);
      if (Math.abs(drift) <= 3e-4) consider(a.at, a.offset, drift);
    }
  }
  const found = best as { offset: number; drift: number; inliers: Match[] } | null;
  if (!found) return { offset: 0, inliers: [] };
  // the middle of what agrees, with the drift taken out
  const offset = median(found.inliers.map((m) => m.offset - found.drift * (m.at - middle)));
  return { offset, inliers: found.inliers };
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** where the sound of `first` is found in `second` */
export async function findOffset(first: SoundReader, second: SoundReader, signal?: AbortSignal): Promise<SoundOffset> {
  const a = await soundFeatures(first, signal);
  const b = await soundFeatures(second, signal);
  check(signal);
  const candidates = coarseOffsets(a, b);
  if (!candidates.length) return { offset: 0, confidence: 0 };
  const fft = new FFT(nextPower(PASSAGE + 2 * MARGIN));
  const tried: { offset: number; inliers: Match[]; count: number; score: number; weight: number }[] = [];
  for (const candidate of candidates) {
    const shift = candidate.lag * HOP;
    const from = Math.max(0, -shift), to = Math.min(first.length, second.length - shift);
    const matches: Match[] = [];
    const chosen = passages(a, from, to);
    for (const p of chosen) {
      check(signal);
      const x = await first.read(p.start, p.count);
      const y = await second.read(p.start + shift - MARGIN, p.count + 2 * MARGIN);
      const found = align(x, y, fft);
      if (found) matches.push({ at: (p.start + p.count / 2) / SAMPLE_RATE, offset: (shift + found.shift) / SAMPLE_RATE, sharp: found.sharp });
    }
    const { offset, inliers } = agree(matches, (from + to) / 2 / SAMPLE_RATE);
    const count = Math.max(1, chosen.length);
    const weight = (inliers.reduce((s, m) => s + Math.min(30, m.sharp), 0) / count) * (0.5 + candidate.score);
    tried.push({ offset: inliers.length ? offset : shift / SAMPLE_RATE, inliers, count, score: candidate.score, weight });
  }
  const best = tried.reduce((x, y) => (y.weight > x.weight ? y : x));
  const { offset, inliers, count, score } = best;
  const rival = Math.max(0, ...candidates.filter((c) => c.score !== score).map((c) => c.score));
  const sharp = inliers.length ? median(inliers.map((m) => m.sharp)) : 0;
  // passages that agree matter most (one alone proves little), then how clear the peaks are
  const together = inliers.length >= 2 ? inliers.length / count : inliers.length ? 0.4 / count : 0;
  const distinct = clamp((score / Math.max(rival, 1e-6) - 1) / 0.6);
  let confidence = 0.55 * clamp(together * 1.25) + 0.2 * distinct + 0.25 * clamp((sharp - SHARP) / 10);
  if (inliers.length < 2) confidence = Math.min(confidence, count === 1 && sharp > 12 && distinct > 0.5 ? 0.6 : 0.3);
  // what the loudness of the two does over time must agree as well
  confidence *= clamp(score / 0.2);
  // another place that holds up nearly as well (a loop, a repeated phrase) makes this a guess
  const other = Math.max(0, ...tried.filter((t) => t !== best).map((t) => t.weight)) / Math.max(best.weight, 1e-9);
  confidence *= 1 - 2 * Math.max(0, Math.min(1, other) - 0.7);
  return { offset, confidence: clamp(confidence) };
}
