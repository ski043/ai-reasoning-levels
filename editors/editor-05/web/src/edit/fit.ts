import type { AudioItem, Keyframe, Project } from '../../../shared/model/types.ts';
import { clipLength } from '../../../shared/timeline/clip.ts';
import { roundTime } from '../../../shared/timeline/time.ts';
import { newId } from '../lib/id.ts';
import { entries, isUpper, tidy } from './model.ts';
import { freeLane, settle, shiftKeys, type Added } from './ops.ts';

/** Music that is as long as the video: one file, played in pieces that join on the beat. */

export interface Fit {
  /** Parts of the file, in seconds, in the order in which they play. */
  pieces: { from: number; to: number }[];
  speed: number;
}

/** A piece of music and everything an earlier fit made of it. */
export function musicParts(p: Project, id: string): AudioItem[] {
  const item = p.audio.find((a) => a.id === id);
  if (!item) return [];
  if (item.group === undefined) return [item];
  return p.audio.filter((a) => a.group === item.group && a.mediaId === item.mediaId).sort((a, b) => a.start - b.start);
}

/** Where the pictures end. Without any, the voices and sounds decide. */
export function videoEnd(p: Project, music: readonly AudioItem[] = []): number {
  const last = (list: { end: number }[]) => list.reduce((end, e) => Math.max(end, e.end), 0);
  const all = entries(p);
  const mine = new Set(music.map((a) => a.id));
  return last(all.filter((e) => (e.row === 'main' || isUpper(e.row)) && e.list !== 'adjustments')) || last(all.filter((e) => e.list === 'audio' && !mine.has(e.id)));
}

/** A speed that somebody chose. The tiny change of an earlier fit does not count. */
export const chosenSpeed = (item: AudioItem): number => (Math.abs((item.speed ?? 1) - 1) < 0.0151 ? 1 : item.speed!);

/** Fades and volume keep their distance to the start or, close to the end, to the end. */
function volumeOver(old: readonly AudioItem[], length: number): Keyframe[] | undefined {
  const start = old[0].start;
  const end = old[old.length - 1].start + clipLength(old[old.length - 1]);
  const keys = old.flatMap((a) => (a.keys?.volume ?? []).map((k) => ({ ...k, t: a.start + k.t - start })));
  if (keys.length === 0) return undefined;
  const later = length - (end - start);
  return keys.map((k) => (k.t > Math.max(end - start - 6, (end - start) / 2) ? { ...k, t: roundTime(k.t + later) } : k)).filter((k) => k.t >= 0).sort((a, b) => a.t - b.t);
}

export function applyFit(p: Project, id: string, fit: Fit, fileLength: number): Added {
  const old = musicParts(p, id);
  if (old.length === 0 || fit.pieces.length === 0) return { project: p, ids: [] };
  const [first, last] = [old[0], old[old.length - 1]];
  const speed = chosenSpeed(first) * fit.speed;
  const total = fit.pieces.reduce((sum, q) => sum + q.to - q.from, 0) / speed;
  const volume = volumeOver(old, total);
  const gone = new Set(old.map((a) => a.id));
  const rest: Project = { ...p, audio: p.audio.filter((a) => !gone.has(a.id)) };
  const shared = first.group !== undefined && entries(rest).some((e) => (e.item as AudioItem).group === first.group);
  const group = fit.pieces.length > 1 ? first.group ?? newId('g') : shared ? first.group : undefined;
  const end = first.start + total;
  const free = !entries(rest).some((e) => e.list === 'audio' && e.lane === (first.lane ?? 1) && e.start < end && first.start < e.end);
  const lane = free ? first.lane ?? 1 : freeLane(rest, 'a', first.start, end);
  // Music that stops before its own ending fades out.
  const rings = fit.pieces[fit.pieces.length - 1].to > fileLength - 0.3;

  let start = first.start;
  const made = fit.pieces.map((q, i): AudioItem => {
    const item: AudioItem = {
      ...first, id: i === 0 ? first.id : newId('a'), start: roundTime(start), in: roundTime(q.from), out: roundTime(q.to), group, lane,
      speed: speed === 1 ? undefined : speed, ramp: undefined, reverse: undefined,
      // A change this small is not heard, and the sound stays untouched without correcting it.
      keepPitch: chosenSpeed(first) === 1 ? (speed === 1 ? undefined : false) : first.keepPitch,
      fadeIn: i === 0 ? first.fadeIn : 0,
      fadeOut: i === fit.pieces.length - 1 ? last.fadeOut || (rings ? 0 : Math.min(2, total / 4)) : 0,
    };
    const length = clipLength(item);
    if (volume) item.keys = { ...first.keys, ...shiftKeys({ volume }, first.start - start, length) };
    start += length;
    return tidy(item);
  });
  return { project: settle({ ...rest, audio: [...rest.audio, ...made] }), ids: made.map((a) => a.id) };
}
