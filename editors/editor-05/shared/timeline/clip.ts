import type { Clip, MediaUse, SpeedPoint } from '../model/types.ts';

/**
 * Speed maths. A clip uses the source range in..out. With a constant speed v it
 * lasts (out - in) / v on the timeline. A speed ramp gives the speed at
 * positions of that range; between two points the speed changes evenly, which
 * has an exact solution in both directions.
 */

type Timed = Pick<MediaUse, 'in' | 'out' | 'speed' | 'ramp' | 'reverse'>;

export const MIN_SPEED = 0.05;
export const MAX_SPEED = 20;

interface RampSegment {
  p0: number;
  p1: number;
  v0: number;
  v1: number;
  /** Timeline time at p0, and the time this segment lasts. */
  t0: number;
  dt: number;
}

const constantSpeed = (item: Timed): number => {
  const v = item.speed ?? 1;
  return v > 0 && Number.isFinite(v) ? v : 1;
};

export const hasRamp = (item: Pick<MediaUse, 'ramp'>): item is { ramp: SpeedPoint[] } =>
  Array.isArray(item.ramp) && item.ramp.length > 0;

const rampCache = new WeakMap<SpeedPoint[], { span: number; speed: number; segments: RampSegment[]; total: number }>();

function rampTable(item: Timed & { ramp: SpeedPoint[] }) {
  const span = item.out - item.in;
  const speed = constantSpeed(item);
  const cached = rampCache.get(item.ramp);
  if (cached && cached.span === span && cached.speed === speed) return cached;
  const points = item.ramp
    .map((q) => ({ p: Math.min(1, Math.max(0, q.p)), v: Math.min(MAX_SPEED, Math.max(MIN_SPEED, q.v)) * speed }))
    .sort((a, b) => a.p - b.p);
  if (points[0].p > 0) points.unshift({ p: 0, v: points[0].v });
  if (points[points.length - 1].p < 1) points.push({ p: 1, v: points[points.length - 1].v });
  const segments: RampSegment[] = [];
  let t0 = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const width = (b.p - a.p) * span;
    if (width <= 0) continue;
    const dt = Math.abs(b.v - a.v) < 1e-9 ? width / a.v : (width * Math.log(b.v / a.v)) / (b.v - a.v);
    segments.push({ p0: a.p, p1: b.p, v0: a.v, v1: b.v, t0, dt });
    t0 += dt;
  }
  const table = { span, speed, segments, total: t0 };
  rampCache.set(item.ramp, table);
  return table;
}

/** How long the clip lasts on the timeline. */
export function clipLength(item: Timed): number {
  if (hasRamp(item)) return rampTable(item as Timed & { ramp: SpeedPoint[] }).total;
  return (item.out - item.in) / constantSpeed(item);
}

/** Distance travelled in the source after `local` seconds, in playing direction. */
export function sourceTravel(item: Timed, local: number): number {
  const span = item.out - item.in;
  if (!hasRamp(item)) return local * constantSpeed(item);
  const { segments, total } = rampTable(item as Timed & { ramp: SpeedPoint[] });
  if (segments.length === 0) return local;
  if (local <= 0) return local * segments[0].v0;
  if (local >= total) return span + (local - total) * segments[segments.length - 1].v1;
  let s = segments[0];
  for (const candidate of segments) {
    if (candidate.t0 <= local) s = candidate;
    else break;
  }
  const t = local - s.t0;
  const width = (s.p1 - s.p0) * span;
  if (Math.abs(s.v1 - s.v0) < 1e-9) return s.p0 * span + t * s.v0;
  const k = (s.v1 - s.v0) / width;
  return s.p0 * span + (s.v0 * (Math.exp(k * t) - 1)) / k;
}

/** Inverse of sourceTravel for positions inside the used range. */
export function timelineTravel(item: Timed, travel: number): number {
  const span = item.out - item.in;
  if (!hasRamp(item)) return travel / constantSpeed(item);
  const { segments, total } = rampTable(item as Timed & { ramp: SpeedPoint[] });
  if (segments.length === 0 || span <= 0) return travel;
  if (travel <= 0) return travel / segments[0].v0;
  if (travel >= span) return total + (travel - span) / segments[segments.length - 1].v1;
  let s = segments[0];
  for (const candidate of segments) {
    if (candidate.p0 * span <= travel) s = candidate;
    else break;
  }
  const d = travel - s.p0 * span;
  const width = (s.p1 - s.p0) * span;
  if (Math.abs(s.v1 - s.v0) < 1e-9) return s.t0 + d / s.v0;
  const k = (s.v1 - s.v0) / width;
  return s.t0 + Math.log(1 + (k * d) / s.v0) / k;
}

/** Position in the source file after `local` seconds on the timeline. */
export function sourceTime(item: Timed, local: number): number {
  const travel = sourceTravel(item, local);
  return item.reverse ? item.out - travel : item.in + travel;
}

/** Timeline offset (from the clip's start) at which a source position plays. */
export function localTimeOf(item: Timed, source: number): number {
  return timelineTravel(item, item.reverse ? item.out - source : source - item.in);
}

const heard = new WeakMap<MediaUse, MediaUse>();

/** What is heard of a clip: its own sound, or that of another recording of the same moment. */
export function heardOf<T extends MediaUse>(item: T): T {
  const { sound } = item as Partial<Clip>;
  if (!sound) return item;
  let other = heard.get(item);
  if (!other) heard.set(item, (other = { ...item, mediaId: sound.mediaId, in: item.in + sound.shift, out: item.out + sound.shift }));
  return other as T;
}

/** Speed at a timeline offset, for sound and for labels. */
export function speedAt(item: Timed, local: number): number {
  if (!hasRamp(item)) return constantSpeed(item);
  const { segments, total } = rampTable(item as Timed & { ramp: SpeedPoint[] });
  if (segments.length === 0) return constantSpeed(item);
  const t = Math.min(total, Math.max(0, local));
  let s = segments[0];
  for (const candidate of segments) {
    if (candidate.t0 <= t) s = candidate;
    else break;
  }
  if (Math.abs(s.v1 - s.v0) < 1e-9) return s.v0;
  const width = (s.p1 - s.p0) * (item.out - item.in);
  return s.v0 * Math.exp(((s.v1 - s.v0) / width) * (t - s.t0));
}

/**
 * Which frame of the source's frame grid is on screen. Going forward this is
 * the latest frame that has begun; in reverse it is the one just before.
 */
export function sourceFrame(item: Timed, local: number, fps: number, frames: number): number {
  const s = sourceTime(item, local) * fps;
  const index = item.reverse ? Math.ceil(s - 1e-3) - 1 : Math.floor(s + 1e-3);
  return Math.min(Math.max(0, frames - 1), Math.max(0, index));
}
