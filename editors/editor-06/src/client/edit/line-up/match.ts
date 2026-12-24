// Finds out by ear how two recordings of the same moment lie to each other. The waveforms of the whole files give a
// few places that could be it (to a hundredth of a second), then short pieces of the real sound decide (to a fraction
// of a millisecond). Loudness, tone and noise may differ: what is compared is when something happens, not how it sounds.
import { Fft } from '@shared/audio/fft';

/** Samples per second of what `read` returns. */
export const RATE = 8000;
const PEAKS_RATE = 100;

export interface Recording {
  /** Waveform of the whole file: peak and average, 0..255, 100 pairs per second. */
  peaks: Uint8Array;
  /** The sound between two moments of the file, mono, at RATE. */
  read(from: number, to: number): Promise<Float32Array>;
  /** The part that is used, in seconds of the file. It is compared if both have it. */
  used: [number, number];
}
/** At its moment `at` the first file has what the second one has at `at + by`. Two clocks never run alike: every second after `at`, `drift` seconds come on top. */
export interface Match { by: number; at: number; drift: number }
export const offsetAt = (m: Match, t: number): number => m.by + m.drift * (t - m.at);

// ---------------------------------------------------------------- where it could be

/** Seconds two recordings must at least have in common. */
const LEAST = 2;
const CANDIDATES = 14;

/** How the loudness changes: independent of how loud it is, and of anything that hums along. */
function changes(peaks: Uint8Array): Float64Array {
  const n = peaks.length >> 1, x = new Float64Array(n), sum = new Float64Array(n + 1), half = 40;
  for (let i = 0; i < n; i++) { x[i] = Math.log(1.5 + peaks[2 * i + 1] + peaks[2 * i] / 4); sum[i + 1] = sum[i] + x[i]; }
  return x.map((v, i) => { const a = Math.max(0, i - half), b = Math.min(n, i + half + 1); return v - (sum[b] - sum[a]) / (b - a); });
}
/** The one used last is used again: all pieces have the same size. */
let lastFft = new Fft(4);
function fftFor(n: number): Fft {
  const size = 2 ** Math.ceil(Math.log2(Math.max(4, n)));
  return lastFft.size === size ? lastFft : (lastFft = new Fft(size));
}
const energy = (x: Float64Array) => { const out = new Float64Array(x.length + 1); for (let i = 0; i < x.length; i++) out[i + 1] = out[i] + x[i] * x[i]; return out; };

/** Offsets in seconds at which the two waveforms go up and down together, the most likely first. */
export function candidates(peaksA: Uint8Array, peaksB: Uint8Array): number[] {
  const a = changes(peaksA), b = changes(peaksB), fft = fftFor(a.length + b.length), { size } = fft;
  const least = Math.min(LEAST * PEAKS_RATE, Math.floor(Math.min(a.length, b.length) / 2));
  if (least < 20) return [];
  // Two real signals in one complex transform.
  const re = new Float64Array(size), im = new Float64Array(size);
  re.set(a); im.set(b);
  fft.forward(re, im);
  const cr = new Float64Array(size), ci = new Float64Array(size);
  for (let k = 0; k < size; k++) {
    const m = (size - k) % size, ar = (re[k] + re[m]) / 2, ai = (im[k] - im[m]) / 2, br = (im[k] + im[m]) / 2, bi = (re[m] - re[k]) / 2;
    cr[k] = ar * br + ai * bi; ci[k] = ar * bi - ai * br;
  }
  fft.inverse(cr, ci);
  const ea = energy(a), eb = energy(b), lags: { lag: number; score: number }[] = [];
  const scoreOf = (lag: number) => {
    const from = Math.max(0, -lag), to = Math.min(a.length, b.length - lag), both = Math.sqrt((ea[to] - ea[from]) * (eb[to + lag] - eb[from + lag]));
    // The same likeness means more the longer it lasts.
    return both > 1e-6 ? (cr[(lag + size) % size] / both) * Math.sqrt(to - from) : 0;
  };
  const first = least - a.length, last = b.length - least, scores = new Float64Array(last - first + 1);
  for (let lag = first; lag <= last; lag++) scores[lag - first] = scoreOf(lag);
  for (let i = 0; i < scores.length; i++) if (scores[i] > 0 && scores[i] >= (scores[i - 1] ?? 0) && scores[i] > (scores[i + 1] ?? 0)) lags.push({ lag: i + first, score: scores[i] });
  const out: number[] = [];
  for (const { lag } of lags.sort((x, y) => y.score - x.score)) {
    if (out.every((o) => Math.abs(o - lag) > 8)) out.push(lag);
    if (out.length === CANDIDATES) break;
  }
  return out.map((lag) => lag / PEAKS_RATE);
}

// ---------------------------------------------------------------- whether it is, and exactly

/** Seconds of a piece that is compared, and how far around the expected place. Together they just fit into one transform. */
const PIECE = 3.9, AROUND = 0.12;
/** Pieces that are compared for a place that looks right. */
const PIECES = 6;
/** How far the best place must stand out, in standard deviations of all others. By chance it is 4 to 5. */
const CLEAR = 7.5;
/** The same when there is only one piece to compare. */
const ALONE = 12;

/** Where `b` lies within `a` (seconds from its beginning, a is longer) and how clearly. All tones count nearly the same, however loud they are. */
export function placeOf(a: Float32Array, b: Float32Array): { at: number; clear: number } {
  const fft = fftFor(a.length + b.length), { size } = fft, re = new Float64Array(size), im = new Float64Array(size);
  re.set(a); im.set(b);
  fft.forward(re, im);
  const cr = new Float64Array(size), ci = new Float64Array(size), low = Math.ceil((120 / RATE) * size), high = Math.floor((3600 / RATE) * size);
  for (let k = low; k <= high; k++) {
    const m = size - k, ar = (re[k] + re[m]) / 2, ai = (im[k] - im[m]) / 2, br = (im[k] + im[m]) / 2, bi = (re[m] - re[k]) / 2;
    const xr = ar * br + ai * bi, xi = ai * br - ar * bi, weight = 1 / (Math.hypot(xr, xi) ** 0.85 + 1e-12);
    cr[k] = xr * weight; ci[k] = xi * weight;
    cr[m] = cr[k]; ci[m] = -ci[k];
  }
  fft.inverse(cr, ci);
  const n = Math.max(1, a.length - b.length);
  let best = 0;
  for (let i = 1; i < n; i++) if (cr[i] > cr[best]) best = i;
  let sum = 0, squares = 0, count = 0;
  const near = 0.003 * RATE;
  for (let i = 0; i < n; i++) if (Math.abs(i - best) > near) { sum += cr[i]; squares += cr[i] * cr[i]; count++; }
  const mean = sum / Math.max(1, count), spread = Math.sqrt(Math.max(1e-30, squares / Math.max(1, count) - mean * mean));
  const [l, c, r] = [cr[(best - 1 + size) % size], cr[best], cr[best + 1]], bend = l - 2 * c + r;
  return { at: (best + (best > 0 && bend < 0 ? (l - r) / (2 * bend) : 0)) / RATE, clear: (c - mean) / spread };
}

interface Piece { /** Seconds in the first file. */ t: number; by: number; clear: number }

/** The liveliest pieces of what both have, spread over it. */
function pieces(a: Recording, b: Recording, by: number, count: number): number[] {
  const end = (r: Recording) => (r.peaks.length >> 1) / PEAKS_RATE;
  let from = Math.max(AROUND, -by + AROUND), to = Math.min(end(a) - AROUND, end(b) - by - AROUND);
  const usedFrom = Math.max(from, a.used[0], b.used[0] - by), usedTo = Math.min(to, a.used[1], b.used[1] - by);
  if (usedTo - usedFrom >= LEAST) { from = usedFrom; to = usedTo; }
  const length = Math.min(PIECE, to - from);
  if (length < LEAST / 2) return [];
  const loud = (r: Recording, t: number) => r.peaks[2 * Math.floor(t * PEAKS_RATE) + 1] ?? 0, step = 0.05;
  const life = (t: number) => { let sum = 0; for (let x = 0; x < length; x += step) sum += Math.min(loud(a, t + x), 4 * loud(b, t + x + by) + 1); return sum; };
  const n = Math.max(1, Math.min(count, Math.floor((to - from) / length))), part = (to - from) / n;
  return Array.from({ length: n }, (_, i) => {
    let best = from + i * part, most = -1;
    for (let t = best, last = from + (i + 1) * part - length + 1e-6; t <= last; t += Math.max(0.1, part / 200)) { const x = life(t); if (x > most) { most = x; best = t; } }
    return best;
  });
}
async function compare(a: Recording, b: Recording, by: number, t: number): Promise<Piece> {
  const end = Math.min((a.peaks.length >> 1) / PEAKS_RATE - AROUND, (b.peaks.length >> 1) / PEAKS_RATE - by), to = Math.min(t + PIECE, end);
  const [x, y] = await Promise.all([a.read(t - AROUND, to + AROUND), b.read(t + by, to + by)]);
  const { at, clear } = placeOf(x, y);
  return { t: (t + to) / 2, by: by + AROUND - at, clear };
}

/** Pieces that agree with each other, allowing for clocks that run a little differently, and the line through them. */
function agreement(all: Piece[]): { match: Match; weight: number; agree: number } | null {
  const good = all.filter((p) => p.clear >= CLEAR);
  let best: Piece[] = [];
  for (const p of good) {
    const same = good.filter((q) => Math.abs(q.by - p.by) <= 0.004 + 2e-4 * Math.abs(q.t - p.t));
    if (same.length > best.length) best = same;
  }
  if (!best.length) return null;
  const mean = (f: (p: Piece) => number) => best.reduce((s, p) => s + f(p), 0) / best.length, at = mean((p) => p.t), by = mean((p) => p.by);
  const wide = mean((p) => (p.t - at) ** 2), span = Math.max(...best.map((p) => p.t)) - Math.min(...best.map((p) => p.t));
  // Over a short time a difference between clocks cannot be told from chance.
  const drift = best.length > 2 && span > 60 ? mean((p) => (p.t - at) * (p.by - by)) / wide : 0;
  return { match: { by, at, drift }, weight: best.reduce((s, p) => s + p.clear, 0), agree: best.length };
}

/** null when the two have nothing in common. */
export async function findMatch(a: Recording, b: Recording): Promise<Match | null> {
  let found: ReturnType<typeof agreement> = null;
  for (const by of candidates(a.peaks, b.peaks)) {
    const all = pieces(a, b, by, PIECES);
    if (!all.length) continue;
    // Noise can cover one piece. Two that are both unclear mean another place.
    const heard: Piece[] = [];
    for (const t of [...new Set([all[all.length >> 1], all[0]])]) heard.push(await compare(a, b, by, t));
    const best = heard.reduce((x, y) => (y.clear > x.clear ? y : x));
    if (best.clear < (all.length > 1 ? CLEAR : ALONE)) continue;
    for (const t of all) if (t !== all[all.length >> 1] && t !== all[0]) heard.push(await compare(a, b, best.by, t));
    const result = agreement(heard);
    if (result && (result.agree > 1 || all.length === 1) && (!found || result.weight > found.weight)) found = result;
    if (found && found.agree >= 3) break;
  }
  return found?.match ?? null;
}
