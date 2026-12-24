import { fft } from '../../shared/audio/analysis.ts';
import { HttpError } from '../errors.ts';
import { PEAK_BLOCK, soundOf } from './derive.ts';
import type { StoredMedia } from './library.ts';

/** Compares sounds: finds the place where one recording sounds like another one. */

export const RATE = 48000;

/** The sound around a moment, both sides mixed. Outside the file it is silent. */
export async function around(media: StoredMedia, t: number, half: number): Promise<Float32Array> {
  const from = Math.round(t * RATE) - half;
  const out = new Float32Array(half * 2);
  const first = Math.max(0, from);
  if (first >= from + half * 2) return out;
  const bytes = await soundOf(media, 'plain').read(first, from + half * 2 - first);
  const s = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1);
  for (let i = 0; i < s.length >> 1; i++) out[first - from + i] = (s[i * 2] + s[i * 2 + 1]) / 65536;
  return out;
}

/** Where `b`, moved by up to `most` values, looks most like `a`. `b` begins `most` values earlier. */
export function match(a: Float32Array, b: Float32Array, most: number, step = 1, from = -most, to = most): { lag: number; score: number } {
  let best = { lag: 0, score: -Infinity };
  for (let lag = from; lag <= to; lag += step) {
    let [xx, yy, xy] = [1e-9, 1e-9, 0];
    for (let i = 0, j = most + lag; i < a.length; i += step, j += step) {
      xx += a[i] * a[i];
      yy += b[j] * b[j];
      xy += a[i] * b[j];
    }
    const score = xy / Math.sqrt(xx * yy);
    if (score > best.score) best = { lag, score };
  }
  return best;
}

// ---- two recordings of the same moment ----------------------------------------------

export interface Match {
  /** What is heard at `t` in the first file is heard at `t + offset` in the second one. */
  offset: number;
  sure: boolean;
  score: number;
}

/** Values per second. */
const FINE = 100;
const BLOCK = 1 << 15;
/** Length of one compared part, in values. */
const PART = 30 * FINE;
const breathe = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** How the volume changes. Two microphones differ in everything else. */
async function changes(media: StoredMedia, from: number, to: number): Promise<Float32Array> {
  const job = soundOf(media, 'plain');
  await job.finished;
  if (job.error && job.samples === 0) throw job.error;
  const per = RATE / PEAK_BLOCK / FINE;
  const level = (i: number): number => {
    let sum = 0;
    for (let k = 0; k < per; k++) sum += job.peaks[Math.min(job.buckets - 1, Math.max(0, i * per + k)) * 2 + 1];
    return sum;
  };
  const first = Math.floor(from * FINE);
  const out = new Float32Array(Math.max(1, Math.min(Math.ceil(to * FINE), Math.floor(job.buckets / per)) - first));
  for (let i = 0; i < out.length; i++) out[i] = level(first + i + 1) - level(first + i - 1);
  return out;
}

export async function matchSound(a: StoredMedia, b: StoredMedia, from: number, to: number): Promise<Match> {
  if (!a.hasAudio || !b.hasAudio) throw new HttpError(400, 'Both files need sound.');
  if (!(to > from + 0.5)) throw new HttpError(400, 'At least half a second of sound is needed.');
  const [x, y] = [await changes(a, from, to), await changes(b, 0, b.duration ?? 0)];

  // Several parts vote, because the second recording may cover only some of them.
  const count = Math.min(8, Math.max(1, Math.round(x.length / PART)));
  const size = Math.min(PART, x.length);
  const parts = Array.from({ length: count }, (_, i) => {
    const at = count === 1 ? 0 : Math.round((i * (x.length - size)) / (count - 1));
    const [re, im] = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    let power = 1e-9;
    for (let k = 0; k < size; k++) { const v = x[at + k]; power += v * v; re[k] = v; }
    fft(re, im);
    // How alike it is for every place in the second file, from `1 - size` on.
    return { at, re, im, power, alike: new Float32Array(y.length + size) };
  });
  const energy = new Float64Array(y.length + 1);
  for (let i = 0; i < y.length; i++) energy[i + 1] = energy[i] + y[i] * y[i];
  const mean = energy[y.length] / Math.max(1, y.length);
  const hop = BLOCK - size;
  for (let start = 1 - size; start < y.length; start += hop) {
    const [re, im] = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    for (let k = Math.max(0, -start); k < BLOCK && start + k < y.length; k++) re[k] = y[start + k];
    fft(re, im);
    for (const p of parts) {
      // Correlation: one spectrum times the mirrored other one. Turned around it goes back.
      const [zr, zi] = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      for (let k = 0; k < BLOCK; k++) { zr[k] = re[k] * p.re[k] + im[k] * p.im[k]; zi[k] = -(im[k] * p.re[k] - re[k] * p.im[k]); }
      fft(zr, zi);
      for (let k = 0; k < hop && start + k + size - 1 < p.alike.length; k++) {
        const lag = start + k;
        const here = energy[Math.min(y.length, Math.max(0, lag + size))] - energy[Math.max(0, lag)];
        // Next to nothing is alike to everything, so silence counts like average sound.
        p.alike[lag + size - 1] = zr[k] / BLOCK / Math.sqrt(p.power * Math.max(here, mean * size * 0.25));
      }
      await breathe();
    }
  }

  /** All parts together, if the second file is `shift` values later. */
  const total = (shift: number): number => {
    let [sum, n] = [0, 0];
    for (const p of parts) {
      const i = p.at + shift + size - 1;
      if (i < size / 2 || i > y.length + size / 2) continue;
      let top = 0;
      for (let k = -1; k <= 1; k++) top = Math.max(top, p.alike[i + k] ?? 0);
      sum += top;
      n++;
    }
    // One part alone proves less than several.
    return n === 0 ? 0 : (sum / n) * Math.min(1, 0.7 + 0.3 * n / Math.min(count, 3));
  };
  const places = parts.flatMap((p) => {
    const order: { shift: number; score: number }[] = [];
    for (let i = 1; i < p.alike.length - 1; i++) {
      const v = p.alike[i];
      if (v < 0.08 || v < p.alike[i - 1] || v < p.alike[i + 1]) continue;
      order.push({ shift: i - size + 1 - p.at, score: v });
    }
    return order.sort((m, n) => n.score - m.score).slice(0, 6);
  }).map(({ shift }) => ({ shift, score: total(shift) })).sort((m, n) => n.score - m.score);
  if (places.length === 0) return { offset: 0, sure: false, score: 0 };
  const best = places[0];
  const second = places.find((p) => Math.abs(p.shift - best.shift) > FINE * 0.15)?.score ?? 0;
  const sure = best.score > 0.22 && best.score > second * 1.25;

  // The last hundredth of a second comes from the waves themselves.
  const begin = Math.floor(from * FINE) / FINE;
  let offset = best.shift / FINE - begin;
  const loud = parts.filter((p) => p.at + best.shift >= 0 && p.at + best.shift + size <= y.length).sort((m, n) => (n.alike[n.at + best.shift + size - 1] ?? 0) - (m.alike[m.at + best.shift + size - 1] ?? 0))[0] ?? parts[0];
  // The liveliest second and a half that both of them recorded.
  const first = Math.max(0, -best.shift - loud.at);
  const last = Math.min(size, y.length - best.shift - loud.at);
  const width = Math.min(Math.max(1, last - first), 1.5 * FINE);
  let [top, sum, now] = [(first + last) / 2, 0, 0];
  for (let k = first; k < last; k++) {
    now += Math.abs(x[loud.at + k]) - (k - width >= first ? Math.abs(x[loud.at + k - width]) : 0);
    if (k - first >= width - 1 && now > sum) { sum = now; top = k - width / 2; }
  }
  const t = begin + (loud.at + top) / FINE;
  const [half, most] = [Math.round(RATE * 0.75), Math.round(RATE * 0.025)];
  const [w, v] = [await around(a, t, half), await around(b, t + offset, half + most)];
  const near = match(w, v, most, 6);
  const exact = match(w, v, most, 1, Math.max(-most, near.lag - 6), Math.min(most, near.lag + 6));
  if (exact.score > 0.2) offset += exact.lag / RATE;
  return { offset: Math.round(offset * 1e5) / 1e5, sure, score: Math.round(best.score * 1000) / 1000 };
}
