import type { Keyframe } from '../types';
import { evalKeyframes } from '../timing';
import { dbToGain, type Range } from './base';
import { mergeRanges } from './silence';

export interface DuckOptions {
  /** Where the music item lies on the timeline. */
  start: number; length: number;
  /** Its volume without ducking: a fixed value or keyframes in seconds from its start. */
  volume: number | Keyframe[];
  /** How far the music goes down, in dB (a positive number). */
  amount?: number;
  /** Seconds to go down before speech begins, and to come back after it. */
  attack?: number; release?: number;
}

/**
 * Volume keyframes that lower music while somebody speaks. `speech` is on the timeline (see timelineActivity).
 * Pauses too short to come back and go down again are bridged, so the music does not pump.
 * Returns an empty list when there is no speech over the music.
 */
export function duckKeyframes(speech: Range[], options: DuckOptions): Keyframe[] {
  const { start, length, volume, amount = 12, attack = 0.25, release = 0.6 } = options;
  const talk = mergeRanges(speech, attack + release + 0.4)
    .map((r) => ({ start: r.start - start, end: r.end - start }))
    .filter((r) => r.end > 0 && r.start < length);
  if (!talk.length) return [];
  const low = dbToGain(-Math.abs(amount));
  const base = (t: number) => (typeof volume === 'number' || !volume.length ? (typeof volume === 'number' ? volume : 1) : evalKeyframes(volume, t));
  let next = 0;
  /** 1 without speech, `low` during speech. For ever later times: only the speech around each of them matters. */
  const duck = (t: number) => {
    while (next < talk.length - 1 && talk[next + 1].start - attack <= t) next++;
    let g = 1;
    for (const r of talk.slice(Math.max(0, next - 1), next + 2)) {
      const x = t < r.start ? (r.start - t) / attack : t > r.end ? (t - r.end) / release : 0;
      g = Math.min(g, low + (1 - low) * Math.min(1, x));
    }
    return g;
  };
  const times = new Set([0, length]);
  for (const r of talk) for (const t of [r.start - attack, r.start, r.end, r.end + release]) if (t > 0 && t < length) times.add(t);
  if (typeof volume !== 'number') for (const k of volume) if (k.t > 0 && k.t < length) times.add(k.t);
  const round = (x: number) => Math.round(x * 1000) / 1000;
  const points = [...times].sort((a, b) => a - b).map((t) => ({ t: round(t), v: round(base(t) * duck(t)) }));
  // Leave out points that lie on a flat line between their neighbours.
  return points.filter((p, i) => i === 0 || i === points.length - 1 || p.t > points[i - 1].t && !(p.v === points[i - 1].v && p.v === points[i + 1].v));
}
