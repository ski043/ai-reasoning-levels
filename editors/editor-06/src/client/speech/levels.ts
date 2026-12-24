// How loud it is between the words, from the waveforms: recognised times are a little off, the sound is not.
import { useEffect, useMemo, useState } from 'react';
import { suggestThreshold } from '@shared/audio';
import { PEAKS_PER_SECOND } from '@shared/segments';
import { sourceAt } from '@shared/timing';
import type { AudioItem, Clip } from '@shared/types';
import type { Placed } from '../edit/ops';
import { peaksOf } from '../library/common/peaks';
import { useEditor } from '../state/store';
import type { Span } from './cut';

export interface Loudness { /** Peak and average, 100 pairs per second. */ peaks: Uint8Array; /** Average below which nobody speaks. */ quiet: number }
export type PeaksReader = (mediaId: string) => Loudness | undefined;

/** The waveforms of these files, as soon as they are there. */
export function usePeaks(files: readonly string[]): PeaksReader {
  const [known, setKnown] = useState<ReadonlyMap<string, Loudness>>(new Map()), media = useEditor((s) => s.media);
  const ready = files.filter((id) => media[id]?.derived.audio === 'ready').join();
  useEffect(() => {
    let gone = false;
    for (const id of ready.split(',').filter(Boolean)) if (!known.has(id)) {
      peaksOf(id).then((peaks) => { if (!gone) setKnown((all) => new Map(all).set(id, { peaks, quiet: 255 * 10 ** (suggestThreshold(peaks) / 20) })); }, () => { /* cuts then rely on the recognised times alone */ });
    }
    return () => { gone = true; };
  }, [ready]);
  return useMemo(() => (id) => known.get(id), [known]);
}

interface Heard { start: number; end: number; it: Clip | AudioItem }
const itemAt = (items: readonly Heard[], t: number): Heard | undefined => {
  let lo = 0, hi = items.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (items[m].start <= t) lo = m + 1; else hi = m; }
  const x = items[lo - 1];
  return x && t < x.end ? x : undefined;
};
const heardItems = (items: readonly Placed[]): Heard[] => items.map((x) => ({ start: x.start, end: x.end, it: x.item as Clip })).sort((a, b) => a.start - b.start);
const sourceOf = ({ start, it }: Heard, t: number) => sourceAt(it, t - start);

/** Finds the quietest moment between two times of the timeline. Of equal ones the one nearest to the wish. */
export function quietIn(placed: readonly Placed[], peaks: PeaksReader): (from: number, to: number, wish: number) => number {
  const items = heardItems(placed);
  return (from, to, wish) => {
    const x = itemAt(items, wish), sound = x && peaks(x.it.mediaId);
    if (!x || !sound) return wish;
    const level = (t: number) => { const i = Math.round(sourceOf(x, t) * PEAKS_PER_SECOND); return Math.max(sound.quiet * 0.5, sound.peaks[2 * i + 1] ?? 0, sound.peaks[2 * i - 1] ?? 0); };
    let best = wish, least = level(wish);
    for (let t = Math.max(from, x.start); t <= Math.min(to, x.end); t += 0.01) {
      const l = level(t) * (1 + Math.abs(t - wish));
      if (l < least - 1e-6) { least = l; best = t; }
    }
    return best;
  };
}

/** Sounds shorter than this in a pause, like a click, do not end it. */
const BLIP = 0.06;
/** With music under the voice it is never quiet; then the recognised times have to do. */
const MOSTLY = 0.4, UNSURE = 0.08;
/** The part between two times in which really nothing is said: the longest quiet stretch. */
export function silenceIn(placed: readonly Placed[], peaks: PeaksReader): (from: number, to: number) => Span {
  const items = heardItems(placed);
  return (from, to) => {
    const given = { start: from + UNSURE, end: to - UNSURE };
    let best: Span | null = null, start: number | null = null, loud = 0;
    for (let t = from; t <= to + 1e-6; t += 0.01) {
      const x = itemAt(items, Math.min(t, to - 0.001)), sound = x && peaks(x.it.mediaId);
      if (!x || !sound) return given;
      const quiet = (sound.peaks[2 * Math.floor(sourceOf(x, t) * PEAKS_PER_SECOND) + 1] ?? 0) <= sound.quiet;
      if (quiet) { start ??= t; loud = 0; } else if (start !== null && (loud += 0.01) > BLIP) start = null;
      if (start !== null && quiet && (!best || t - start > best.end - best.start)) best = { start, end: t };
    }
    return best && best.end - best.start > (to - from) * MOSTLY ? best : given;
  };
}
