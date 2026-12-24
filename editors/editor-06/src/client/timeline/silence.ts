// What "Remove pauses" would cut out of items.
import { silentRanges, suggestThreshold, type Range } from '@shared/audio';
import { PEAKS_PER_SECOND } from '@shared/segments';
import { localOf } from '@shared/timing';
import type { Clip } from '@shared/types';

export interface SilenceSettings { /** dB */ threshold: number; /** seconds */ minimum: number; /** seconds */ padding: number }

/** Waveform data of the part of the file that an item uses. */
export const partOf = (it: Pick<Clip, 'in' | 'out'>, peaks: Uint8Array): Uint8Array => peaks.subarray(2 * Math.floor(it.in * PEAKS_PER_SECOND), 2 * Math.ceil(it.out * PEAKS_PER_SECOND));

/** Silent stretches in seconds of the file, inside the part that is used. */
export function silencesIn(it: Pick<Clip, 'in' | 'out'>, peaks: Uint8Array, s: SilenceSettings): Range[] {
  const from = Math.floor(it.in * PEAKS_PER_SECOND) / PEAKS_PER_SECOND;
  return silentRanges(partOf(it, peaks), { threshold: s.threshold, minSilence: s.minimum, padding: s.padding })
    .map((r) => ({ start: Math.max(it.in, from + r.start), end: Math.min(it.out, from + r.end) }))
    .filter((r) => r.end > r.start);
}

/** Seconds on the timeline that go. */
export const cutLength = (it: Clip, ranges: Range[]): number => ranges.reduce((sum, r) => sum + Math.abs(localOf(it, r.end) - localOf(it, r.start)), 0);
/** A threshold for all of them: the lowest that suits one, so no quiet speaker is cut off. */
export const thresholdFor = (parts: Uint8Array[]): number => Math.min(...parts.map((p) => suggestThreshold(p)));
