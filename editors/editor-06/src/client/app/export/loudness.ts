// How loud the finished video will be, worked out from the waveforms: good to about one decibel, without mixing the
// whole sound. Effects on the sound are not part of it.
import { PEAKS_PER_SECOND } from '@shared/segments';
import { compileProject, fadeAt, propAt, sourceTimeAt, voicesOf, type MediaLookup, type Voice } from '@shared/timing';
import type { MediaItem, Project } from '@shared/types';

/** Steps per second, and how many make one block of 400 ms. */
const RATE = 10, BLOCK = 4;
const LEAST = -70;
const powerOf = (lufs: number) => 10 ** ((lufs + 0.691) / 10);
const lufsOf = (power: number) => 10 * Math.log10(power) - 0.691;
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

/** Integrated loudness of the power in each tenth of a second, with the two gates of ITU-R BS.1770. */
export function integrated(steps: ArrayLike<number>): number | null {
  const blocks: number[] = [];
  for (let i = BLOCK - 1; i < steps.length; i++) blocks.push((steps[i] + steps[i - 1] + steps[i - 2] + steps[i - 3]) / BLOCK);
  const heard = blocks.filter((p) => p > powerOf(LEAST));
  if (!heard.length) return null;
  const gate = mean(heard) / 10;
  return lufsOf(mean(heard.filter((p) => p > gate)));
}

/** Power of both channels in the step that starts at `t` of the file. The waveform holds peak and rms of the mono mix. */
function powerAt(peaks: Uint8Array, t: number): number {
  const width = PEAKS_PER_SECOND / RATE, from = Math.max(0, Math.round(t * PEAKS_PER_SECOND)), to = Math.min(peaks.length >> 1, from + width);
  let sum = 0;
  for (let i = from; i < to; i++) sum += (peaks[2 * i + 1] / 255) ** 2;
  return (2 * sum) / width;
}

/** What to multiply the waveform's power with, so that it gives the loudness that was measured for the file. */
function correction(peaks: Uint8Array, measured: number | null): number {
  if (measured === null) return 1;
  const steps = Array.from({ length: Math.floor(((peaks.length >> 1) / PEAKS_PER_SECOND) * RATE) }, (_, i) => powerAt(peaks, i / RATE));
  const plain = integrated(steps);
  return plain === null ? 1 : 10 ** ((measured - plain) / 10);
}

const crossGain = (v: Voice, t: number) => {
  const part = (range: [number, number] | null) => (range ? Math.min(1, Math.max(0, (t - range[0]) / (range[1] - range[0]))) : null);
  const a = part(v.crossIn), b = part(v.crossOut);
  return (a === null ? 1 : Math.sin((a * Math.PI) / 2)) * (b === null ? 1 : Math.cos((b * Math.PI) / 2));
};

export type LoudMedia = (id: string) => MediaItem | undefined;
export const soundFiles = (p: Project, media: MediaLookup): string[] => [...new Set(voicesOf(compileProject(p), media).map((v) => v.mediaId))];

/** Loudness in LUFS of the project or a part of it, null when nothing can be heard. `peaks`: the waveforms of `soundFiles`. */
export function estimateLoudness(p: Project, media: LoudMedia, peaks: ReadonlyMap<string, Uint8Array>, range?: { start: number; end: number }): number | null {
  const cp = compileProject(p), start = range?.start ?? 0, end = range?.end ?? cp.duration;
  const steps = new Float64Array(Math.max(0, Math.ceil((end - start) * RATE))), factor = new Map<string, number>();
  for (const v of voicesOf(cp, media)) {
    const wave = peaks.get(v.mediaId), m = media(v.mediaId);
    if (!wave || !m) continue;
    if (!factor.has(v.mediaId)) factor.set(v.mediaId, correction(wave, m.loudness));
    const { item } = v, first = Math.max(0, Math.floor((v.from - start) * RATE)), last = Math.min(steps.length, Math.ceil((v.to - start) * RATE));
    for (let i = first; i < last; i++) {
      const t = start + i / RATE, local = t - v.start;
      const fade = fadeAt(local, v.end - v.start, v.crossIn ? 0 : item.fadeIn, v.crossOut ? 0 : item.fadeOut);
      const gain = propAt(item, 'volume', local, 1) * v.trackGain * fade * crossGain(v, t);
      if (gain > 0) steps[i] += gain * gain * factor.get(v.mediaId)! * powerAt(wave, sourceTimeAt(item, local, m.fps, m.duration));
    }
  }
  const loud = integrated(steps), master = p.master?.volume ?? 1;
  return loud === null || master <= 0 ? null : loud + 20 * Math.log10(master);
}
