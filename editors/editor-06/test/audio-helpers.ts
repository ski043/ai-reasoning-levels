// Small tools for the audio tests: projects made of a few sounds, files kept in memory, and measurements.
import type { MediaLookup } from '@shared/timing';
import { compileProject } from '@shared/timing';
import type { AudioItem, Clip, Project } from '@shared/types';
import { Mixer, SAMPLE_RATE, type PcmReader } from '@shared/audio';

export type Files = Record<string, Int16Array>;

export const project = (p: Partial<Project>): Project => ({ id: 'p', version: 1, name: 'Test', width: 640, height: 360, fps: 30, clips: [], audio: [], titles: [], ...p });
export const sound = (p: Partial<AudioItem> & { mediaId: string; out: number }): AudioItem => ({ id: 'a', start: 0, in: 0, volume: 1, fadeIn: 0, fadeOut: 0, ...p });
export const clip = (p: Partial<Clip> & { mediaId: string; out: number }): Clip => ({ id: 'c', start: 0, in: 0, volume: 1, fadeIn: 0, fadeOut: 0, ...p });

export const mediaOf = (files: Files): MediaLookup => (id) =>
  files[id] ? { id, type: 'audio', duration: files[id].length / 2 / SAMPLE_RATE, width: null, height: null, hasAudio: true, fps: null } : undefined;

/** Reads from memory. With `limit`, only ranges that were announced by needs() may be read. */
export function readerOf(files: Files, limit?: { ranges: { mediaId: string; start: number; count: number }[] }): PcmReader {
  return {
    get(mediaId, start, count) {
      if (limit && !limit.ranges.some((r) => r.mediaId === mediaId && start >= r.start && start + count <= r.start + r.count)) {
        throw new Error(`Read ${start}+${count} of ${mediaId} without announcing it: ${JSON.stringify(limit.ranges)}`);
      }
      const f = files[mediaId], out = new Int16Array(count * 2);
      const lo = Math.max(0, start), hi = Math.min(f.length / 2, start + count);
      if (hi > lo) out.set(f.subarray(lo * 2, hi * 2), (lo - start) * 2);
      return out;
    },
  };
}

export interface Stereo { left: Float32Array; right: Float32Array }

/** Renders samples [from, from + count) in pieces of the given sizes (used in turn), checking needs() on the way. */
export function render(p: Project, files: Files, from: number, count: number, sizes: number[] = [4800], mixer = new Mixer(compileProject(p), mediaOf(files))): Stereo {
  const left = new Float32Array(count), right = new Float32Array(count);
  for (let done = 0, i = 0; done < count; i++) {
    const size = Math.min(sizes[i % sizes.length], count - done);
    const ranges = mixer.needs(from + done, size);
    mixer.render(from + done, size, readerOf(files, { ranges }), left.subarray(done, done + size), right.subarray(done, done + size));
    done += size;
  }
  return { left, right };
}

/** Interleaves float channels (or one function of time for both) into a file. */
export function pcm(seconds: number, fn: (t: number, i: number) => number | [number, number]): Int16Array {
  const n = Math.round(seconds * SAMPLE_RATE), out = new Int16Array(n * 2);
  for (let i = 0; i < n; i++) {
    const v = fn(i / SAMPLE_RATE, i), [l, r] = typeof v === 'number' ? [v, v] : v;
    out[2 * i] = Math.max(-32768, Math.min(32767, Math.round(l * 32768)));
    out[2 * i + 1] = Math.max(-32768, Math.min(32767, Math.round(r * 32768)));
  }
  return out;
}
export const sine = (freq: number, amp = 0.25) => (t: number) => amp * Math.sin(2 * Math.PI * freq * t);

export function random(seed = 1): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
}

export function rms(x: Float32Array, from = 0, to = x.length): number {
  const a = Math.round(from), b = Math.min(x.length, Math.round(to));
  let e = 0;
  for (let i = a; i < b; i++) e += x[i] * x[i];
  return Math.sqrt(e / Math.max(1, b - a));
}
export const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
export const peak = (x: Float32Array, from = 0, to = x.length) => { let p = 0; for (let i = Math.round(from); i < to; i++) p = Math.max(p, Math.abs(x[i])); return p; };
export const peakAt = (x: Float32Array) => { let p = 0, at = 0; x.forEach((v, i) => { if (Math.abs(v) > p) { p = Math.abs(v); at = i; } }); return at; };
/** Loudness of the difference relative to the first signal, in dB. */
export function difference(a: Float32Array, b: Float32Array, from = 0, to = a.length): number {
  let e = 0, s = 0;
  for (let i = Math.round(from); i < to; i++) { e += (a[i] - b[i]) ** 2; s += a[i] ** 2; }
  return 10 * Math.log10(Math.max(1e-20, e) / Math.max(1e-20, s));
}

/** Frequency of a clean tone, from the times of its upward zero crossings. */
export function frequency(x: Float32Array, from = 0, to = x.length): number {
  let first = NaN, last = NaN, n = 0;
  for (let i = Math.round(from) + 1; i < to; i++) {
    if (x[i - 1] < 0 && x[i] >= 0) { const t = i - x[i] / (x[i] - x[i - 1]); if (Number.isNaN(first)) first = t; else n++; last = t; }
  }
  return (n * SAMPLE_RATE) / (last - first);
}

/** Strength of one frequency (Hann-windowed), as an amplitude. */
export function toneLevel(x: Float32Array, freq: number, from = 0, to = x.length): number {
  let re = 0, im = 0;
  const a = Math.round(from), n = Math.round(to) - a;
  for (let i = 0; i < n; i++) {
    const w = 1 - Math.cos((2 * Math.PI * (i + 0.5)) / n), p = (2 * Math.PI * freq * i) / SAMPLE_RATE;
    re += x[a + i] * w * Math.cos(p); im += x[a + i] * w * Math.sin(p);
  }
  return (2 * Math.hypot(re, im)) / n;
}
