import { PEAKS_PER_SECOND } from '../segments';
import { localOf, type Played } from '../speed';
import { clamp, dbToGain, gainToDb, type Range } from './base';
import { buildPeaks } from './peaks';

export interface SilenceOptions {
  /** dB relative to full scale; quieter than this counts as silence. */
  threshold?: number;
  /** Seconds. Shorter pauses are left alone. */
  minSilence?: number;
  /** Seconds kept free next to speech, so that no word is clipped. */
  padding?: number;
}

/** Sounds shorter than this inside a pause (a click of the tongue) do not end it. */
const BLIP = 5;

const levels = (data: Uint8Array | Int16Array) => (data instanceof Int16Array ? buildPeaks(data) : data);

/**
 * Pauses in seconds from the start of the data, which is either waveform data (peaks.bin) or interleaved s16 stereo.
 * At the very start and end of the file no padding is kept.
 */
export function silentRanges(data: Uint8Array | Int16Array, options: SilenceOptions = {}): Range[] {
  const { threshold = -38, minSilence = 0.5, padding = 0.1 } = options;
  const peaks = levels(data), n = peaks.length >> 1;
  const limit = dbToGain(threshold) * 255;
  const loud = (i: number) => peaks[2 * i + 1] > limit;
  const out: Range[] = [];
  const close = (from: number, to: number) => {
    if ((to - from) / PEAKS_PER_SECOND < minSilence - 1e-9) return;
    const start = from === 0 ? 0 : from / PEAKS_PER_SECOND + padding, end = to === n ? n / PEAKS_PER_SECOND : to / PEAKS_PER_SECOND - padding;
    if (end - start > 0.02) out.push({ start, end });
  };
  let quietFrom = 0, i = 0;
  while (i < n) {
    if (!loud(i)) { i++; continue; }
    let end = i;
    while (end < n && loud(end)) end++;
    if (end - i < BLIP && end < n && i > 0) { i = end; continue; }
    close(quietFrom, i);
    quietFrom = i = end;
  }
  if (quietFrom < n) close(quietFrom, n);
  return out;
}

/** The parts between the pauses, within 0..duration. */
export function soundRanges(silent: Range[], duration: number): Range[] {
  const out: Range[] = [];
  let at = 0;
  for (const s of silent) {
    if (s.start > at + 1e-6) out.push({ start: at, end: Math.min(s.start, duration) });
    at = Math.max(at, s.end);
  }
  if (duration > at + 1e-6) out.push({ start: at, end: duration });
  return out;
}

/** A sensible threshold for this recording: above its background noise, below its speech. */
export function suggestThreshold(data: Uint8Array | Int16Array): number {
  const peaks = levels(data), count = new Uint32Array(256), n = peaks.length >> 1;
  for (let i = 0; i < n; i++) count[peaks[2 * i + 1]]++;
  const percentile = (share: number) => { let sum = 0; for (let v = 0; v < 256; v++) { sum += count[v]; if (sum >= share * n) return v; } return 255; };
  const noise = gainToDb(Math.max(0.5, percentile(0.1)) / 255), speech = gainToDb(Math.max(1, percentile(0.9)) / 255);
  return Math.round(clamp(noise + (speech - noise) * 0.4, -46, -20));
}

/** Tenths of a second whose level goes up and down by fewer dB than this are a machine, the road or rain: even speech as quiet as the noise around it moves it by 4. */
const STEADY = 2.5;
/** dB above steady noise from which on something else is heard in it. */
const STANDS_OUT = 4;

/**
 * Like suggestThreshold(), for finding speech and nothing else: a recording that is all even noise is background as a
 * whole, however loud it is, and only what stands out from it is above the threshold.
 */
export function speechThreshold(data: Uint8Array | Int16Array): number {
  const peaks = levels(data), usual = suggestThreshold(peaks), step = PEAKS_PER_SECOND / 10, count = Math.floor(peaks.length / 2 / step);
  // Too short to tell.
  if (count < 20) return usual;
  const tenths = Array.from({ length: count }, (_, i) => {
    let power = 0;
    for (let k = i * step; k < (i + 1) * step; k++) power += peaks[2 * k + 1] ** 2;
    return gainToDb(Math.max(0.5, Math.sqrt(power / step)) / 255);
  }).sort((a, b) => a - b);
  const low = tenths[Math.floor(0.1 * count)], high = tenths[Math.floor(0.9 * count)];
  return high - low < STEADY ? Math.max(usual, Math.ceil(high + STANDS_OUT)) : usual;
}

export interface TimelinePart extends Played { peaks: Uint8Array; start: number; /** Seconds of the file that count at all. Missing: all. */ within?: readonly Range[] }

/** Where on the timeline there is speech (or any sound above the threshold) in at least one of the items. */
export function timelineActivity(parts: TimelinePart[], options: SilenceOptions = {}): Range[] {
  const found: Range[] = [];
  for (const p of parts) {
    const a = Math.floor(p.in * PEAKS_PER_SECOND), b = Math.ceil(p.out * PEAKS_PER_SECOND);
    const part = p.peaks.subarray(2 * a, 2 * b);
    const length = part.length / 2 / PEAKS_PER_SECOND, within = (p.within ?? [{ start: p.in, end: p.out }]).filter((w) => w.end > p.in && w.start < p.out);
    for (const r of soundRanges(silentRanges(part, { minSilence: 0.25, padding: 0.05, ...options }), length)) for (const w of within) {
      const start = Math.max(p.in, w.start), end = Math.min(p.out, w.end), from = clamp(a / PEAKS_PER_SECOND + r.start, start, end), to = clamp(a / PEAKS_PER_SECOND + r.end, start, end);
      if (to <= from) continue;
      const [first, last] = p.reverse ? [to, from] : [from, to];
      found.push({ start: p.start + localOf(p, first), end: p.start + localOf(p, last) });
    }
  }
  return mergeRanges(found);
}

/** Sorted ranges without overlaps; gaps up to `gap` seconds are closed. */
export function mergeRanges(ranges: Range[], gap = 0): Range[] {
  const out: Range[] = [];
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && r.start <= last.end + gap) last.end = Math.max(last.end, r.end); else out.push({ ...r });
  }
  return out;
}
