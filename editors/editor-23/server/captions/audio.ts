// Reading the conformed PCM (s16le, 48 kHz, stereo) for speech recognition: an
// energy envelope, where somebody is (probably) speaking, how to cut that into
// windows of at most 28 s at quiet points, and 16 kHz mono audio for each window.
// Everything is read in blocks, so hours of audio do not have to fit in memory.
import { open } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';

const RATE = 48000;
const BYTES_PER_FRAME = 4;
/** samples per envelope step: 10 ms */
const HOP = 480;
export const STEP = HOP / RATE;

/** longest window handed to the model (its own limit is 30 s) */
export const MAX_WINDOW = 28;
const PAD_BEFORE = 0.25;
const PAD_AFTER = 0.35;
/** silences shorter than this stay as they are; longer ones are cut out */
const KEEP_GAP = 0.6;

export interface Region {
  start: number;
  end: number;
}

export type Channel = 'mix' | 'left' | 'right';

export interface Envelope {
  /** level in dBFS per 10 ms, with rumble removed */
  db: Float32Array;
  /**
   * how sharp the sound is per 10 ms: energy of the sample-to-sample change over the
   * energy. A hum like "mm" is near 0.001, vowels near 0.01, "s", "t" or "th" above 0.1.
   */
  bright: Float32Array;
  /** which channel feeds the recogniser */
  channel: Channel;
  /** length of the file in seconds */
  duration: number;
}

export interface Window {
  /** parts of the file that are glued together, in order */
  pieces: Region[];
  /** seconds of audio in the window */
  length: number;
  /** seconds of it with activity */
  speech: number;
}

export async function analyzePcm(file: string): Promise<Envelope> {
  const handle = await open(file, 'r');
  try {
    const size = (await handle.stat()).size;
    const frames = Math.floor(size / BYTES_PER_FRAME);
    const steps = Math.ceil(frames / HOP);
    const left = new Float32Array(steps);
    const right = new Float32Array(steps);
    const mid = new Float32Array(steps);
    const leftChange = new Float32Array(steps);
    const rightChange = new Float32Array(steps);
    const midChange = new Float32Array(steps);
    const block = Buffer.alloc(HOP * 200 * BYTES_PER_FRAME);
    // one-pole high-pass at about 90 Hz
    const a = Math.exp((-2 * Math.PI * 90) / RATE);
    let xl = 0, xr = 0, yl = 0, yr = 0;
    let frame = 0;
    while (frame < frames) {
      const want = Math.min(block.length, (frames - frame) * BYTES_PER_FRAME);
      const { bytesRead } = await handle.read(block, 0, want, frame * BYTES_PER_FRAME);
      const got = Math.floor(bytesRead / BYTES_PER_FRAME);
      if (got <= 0) break;
      for (let i = 0; i < got; i++) {
        const l = block.readInt16LE(i * 4) / 32768;
        const r = block.readInt16LE(i * 4 + 2) / 32768;
        const pl = yl, pr = yr;
        yl = a * (yl + l - xl);
        yr = a * (yr + r - xr);
        xl = l;
        xr = r;
        const s = ((frame + i) / HOP) | 0;
        left[s] += yl * yl;
        right[s] += yr * yr;
        const m = (yl + yr) / 2;
        mid[s] += m * m;
        leftChange[s] += (yl - pl) * (yl - pl);
        rightChange[s] += (yr - pr) * (yr - pr);
        midChange[s] += (m - (pl + pr) / 2) * (m - (pl + pr) / 2);
      }
      frame += got;
    }
    let sumL = 0, sumR = 0, sumM = 0;
    for (let i = 0; i < steps; i++) {
      sumL += left[i];
      sumR += right[i];
      sumM += mid[i];
    }
    // A microphone on one side only, or two channels out of phase, would lose level
    // in a plain mix: use the louder channel then.
    let channel: Channel = 'mix';
    const loud = Math.max(sumL, sumR);
    if (loud > 0 && sumM < loud * 0.35) channel = sumL >= sumR ? 'left' : 'right';
    const used = channel === 'mix' ? mid : channel === 'left' ? left : right;
    const change = channel === 'mix' ? midChange : channel === 'left' ? leftChange : rightChange;
    const db = new Float32Array(steps);
    const bright = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const n = i === steps - 1 ? frames - i * HOP : HOP;
      db[i] = 10 * Math.log10(used[i] / Math.max(1, n) + 1e-12);
      bright[i] = used[i] > 0 ? change[i] / used[i] : 0;
    }
    return { db, bright, channel, duration: frames / RATE };
  } finally {
    await handle.close();
  }
}

function percentile(sorted: Float32Array, p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)))];
}

/** level above which a 10 ms step counts as activity; null when there is nothing to hear */
export function speechThreshold(db: Float32Array): number | null {
  const audible = db.filter((v) => v > -90);
  if (audible.length < 8) return null;
  audible.sort();
  const loud = percentile(audible, 0.99);
  if (loud < -70) return null;
  // the floor includes digital silence, so that in a clean recording the soft ends
  // of words are not mistaken for background noise
  const floor = percentile(db.slice().sort(), 0.1);
  return Math.max(-74, Math.min(loud - 20, Math.max(floor + 8, loud - 35)));
}

/** stretches with activity; pauses of 0.2 s and more separate them */
export function findSpeech(env: Envelope): Region[] {
  const { db, duration } = env;
  const threshold = speechThreshold(db);
  if (threshold === null) return [];
  const raw: Region[] = [];
  let from = -1;
  for (let i = 0; i <= db.length; i++) {
    const on = i < db.length && db[i] > (from < 0 ? threshold : threshold - 3);
    if (on && from < 0) from = i;
    else if (!on && from >= 0) {
      const start = from * STEP;
      const end = Math.min(duration, i * STEP);
      const last = raw[raw.length - 1];
      if (last && start - last.end < 0.2) last.end = end;
      else raw.push({ start, end });
      from = -1;
    }
  }
  // Clicks are too short to be words. A long stretch whose level hardly moves is a
  // tone, hum or steady noise: speech always rises and falls with its syllables.
  return raw.filter((r) => {
    if (r.end - r.start < 0.06) return false;
    if (r.end - r.start < 1.5) return true;
    const part = db.slice(Math.round(r.start / STEP), Math.round(r.end / STEP)).sort();
    return percentile(part, 0.9) - percentile(part, 0.1) >= 4;
  });
}

/** the quietest moment between two times, judged over 150 ms */
function quietestPoint(db: Float32Array, from: number, to: number): number {
  const lo = Math.max(7, Math.round(from / STEP));
  const hi = Math.min(db.length - 8, Math.round(to / STEP));
  let best = hi;
  let bestSum = Infinity;
  for (let i = lo; i <= hi; i++) {
    let sum = 0;
    for (let k = -7; k <= 7; k++) sum += Math.max(db[i + k], -90);
    // prefer later cuts when equally quiet
    if (sum <= bestSum + 1) {
      if (sum < bestSum) bestSum = sum;
      best = i;
    }
  }
  return best * STEP;
}

const grid = (t: number) => Math.round(t / STEP) * STEP;

export function planWindows(env: Envelope, regions: Region[]): Window[] {
  // pad, then join what is close together
  const chunks: Region[] = [];
  for (const r of regions) {
    const start = grid(Math.max(0, r.start - PAD_BEFORE));
    const end = grid(Math.min(env.duration, r.end + PAD_AFTER));
    const last = chunks[chunks.length - 1];
    if (last && start - last.end <= KEEP_GAP) last.end = Math.max(last.end, end);
    else chunks.push({ start, end });
  }
  // cut talk without pauses at its quietest points
  const parts: Region[] = [];
  for (const c of chunks) {
    let start = c.start;
    while (c.end - start > MAX_WINDOW) {
      const cut = quietestPoint(env.db, start + MAX_WINDOW * 0.6, start + MAX_WINDOW);
      parts.push({ start, end: cut });
      start = cut;
    }
    if (c.end - start > 0.02) parts.push({ start, end: c.end });
  }
  const windows: Window[] = [];
  let current: Window | null = null;
  for (const p of parts) {
    const length = p.end - p.start;
    if (!current || current.length + length > MAX_WINDOW) {
      current = { pieces: [], length: 0, speech: 0 };
      windows.push(current);
    }
    current.pieces.push({ ...p });
    current.length += length;
    for (const r of regions) current.speech += Math.max(0, Math.min(r.end, p.end) - Math.max(r.start, p.start));
  }
  return windows;
}

/** time inside a window -> time in the file; `end` picks the earlier piece on a seam */
export function toSource(window: Window, t: number, end = false): number {
  let offset = 0;
  for (const p of window.pieces) {
    const length = p.end - p.start;
    if (t < offset + length - 1e-6 || (end && t <= offset + length + 1e-6)) return p.start + Math.max(0, t - offset);
    offset += length;
  }
  return window.pieces[window.pieces.length - 1].end;
}

// ---------------------------------------------------------------- 48 kHz -> 16 kHz

const TAPS = 96;
const FILTER = (() => {
  // windowed sinc low-pass at 7.4 kHz
  const h = new Float32Array(TAPS + 1);
  const fc = 7400 / RATE;
  let sum = 0;
  for (let i = 0; i <= TAPS; i++) {
    const x = i - TAPS / 2;
    const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / TAPS) + 0.08 * Math.cos((4 * Math.PI * i) / TAPS);
    h[i] = sinc * w;
    sum += h[i];
  }
  for (let i = 0; i <= TAPS; i++) h[i] /= sum;
  return h;
})();

async function readMono(handle: FileHandle, channel: Channel, first: number, count: number): Promise<Float32Array> {
  const out = new Float32Array(count);
  const from = Math.max(0, first);
  const buffer = Buffer.alloc(Math.max(0, first + count - from) * BYTES_PER_FRAME);
  let bytes = 0;
  while (bytes < buffer.length) {
    const { bytesRead } = await handle.read(buffer, bytes, buffer.length - bytes, from * BYTES_PER_FRAME + bytes);
    if (!bytesRead) break; // past the end of the file: silence
    bytes += bytesRead;
  }
  const got = Math.floor(bytes / BYTES_PER_FRAME);
  for (let i = 0; i < got; i++) {
    const l = buffer.readInt16LE(i * 4) / 32768;
    const r = buffer.readInt16LE(i * 4 + 2) / 32768;
    out[from - first + i] = channel === 'left' ? l : channel === 'right' ? r : (l + r) / 2;
  }
  return out;
}

/** the window as 16 kHz mono, with quiet recordings turned up */
export async function readWindow(file: string, env: Envelope, window: Window): Promise<Float32Array> {
  const handle = await open(file, 'r');
  try {
    const parts: Float32Array[] = [];
    for (const piece of window.pieces) {
      const first = Math.round(piece.start * RATE);
      const length = Math.round((piece.end - piece.start) * 16000);
      const source = await readMono(handle, env.channel, first - TAPS / 2, length * 3 + TAPS + 1);
      const out = new Float32Array(length);
      for (let n = 0; n < length; n++) {
        let sum = 0;
        for (let k = 0, i = n * 3; k <= TAPS; k++, i++) sum += FILTER[k] * source[i];
        out[n] = sum;
      }
      // 5 ms ramps so that the seams do not click
      const ramp = Math.min(80, length >> 1);
      if (window.pieces.length > 1) {
        for (let i = 0; i < ramp; i++) {
          out[i] *= i / ramp;
          out[length - 1 - i] *= i / ramp;
        }
      }
      parts.push(out);
    }
    const audio = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
    let offset = 0;
    for (const p of parts) {
      audio.set(p, offset);
      offset += p.length;
    }
    let peak = 0;
    for (let i = 0; i < audio.length; i++) peak = Math.max(peak, Math.abs(audio[i]));
    if (peak > 1e-4 && peak < 0.6) {
      const gain = Math.min(30, 0.6 / peak);
      for (let i = 0; i < audio.length; i++) audio[i] *= gain;
    }
    return audio;
  } finally {
    await handle.close();
  }
}
