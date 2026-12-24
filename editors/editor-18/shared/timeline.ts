import type { AudioItem, Clip, Keyframe, ProjectData, Transition } from './types.ts';

export const EPS = 1e-6;
export const SAMPLE_RATE = 48000;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export function itemSpeed(it: Clip | AudioItem): number {
  if ((it as Clip).freezeAt != null) return 1;
  const s = it.speed;
  return typeof s === 'number' && s > 0 ? s : 1;
}
/** Length of a clip or sound on the timeline. */
export const itemDuration = (it: Clip | AudioItem): number => (it.out - it.in) / itemSpeed(it);
export const itemEnd = (it: Clip | AudioItem): number => it.start + itemDuration(it);

export function projectDuration(p: ProjectData): number {
  let end = 0;
  for (const c of p.clips) end = Math.max(end, itemEnd(c));
  for (const c of p.overlays ?? []) end = Math.max(end, itemEnd(c));
  for (const a of p.audio) end = Math.max(end, itemEnd(a));
  for (const t of p.titles) end = Math.max(end, t.end);
  for (const t of p.captions ?? []) end = Math.max(end, t.end);
  for (const t of p.effects ?? []) end = Math.max(end, t.end);
  return end;
}

export const frameCount = (p: ProjectData): number => Math.ceil(projectDuration(p) * p.fps - 1e-4);

/** Value of an animated property at local time t (seconds from item start). */
export function keyed(kf: Keyframe[] | undefined, t: number, fallback: number): number {
  if (!kf || kf.length === 0) return fallback;
  if (t <= kf[0].t) return kf[0].v;
  const last = kf[kf.length - 1];
  if (t >= last.t) return last.v;
  let i = 1;
  while (kf[i].t < t) i++;
  const a = kf[i - 1], b = kf[i];
  const u = (t - a.t) / Math.max(EPS, b.t - a.t);
  const e = u * u * (3 - 2 * u);
  return a.v + (b.v - a.v) * e;
}

/** Fade multiplier (0..1) for an item spanning [start, end) with the given fades. */
export function fadeAt(t: number, start: number, end: number, fadeIn: number, fadeOut: number): number {
  let f = 1;
  if (fadeIn > 0) f = Math.min(f, clamp((t - start) / fadeIn, 0, 1));
  if (fadeOut > 0) f = Math.min(f, clamp((end - t) / fadeOut, 0, 1));
  return f;
}

export interface Cut { a: Clip; b: Clip; transition: Transition; at: number; from: number; to: number }

/** Transitions of the main track. Each is centred on the cut and does not move any clip. */
export function cuts(clips: Clip[]): Cut[] {
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  const out: Cut[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1], b = sorted[i];
    const tr = b.transition;
    if (!tr || !(tr.duration > 0)) continue;
    if (Math.abs(itemEnd(a) - b.start) > 0.002) continue;
    const d = Math.min(tr.duration, itemDuration(a), itemDuration(b));
    out.push({ a, b, transition: tr, at: b.start, from: b.start - d / 2, to: b.start + d / 2 });
  }
  return out;
}

/** Source time shown by a clip at timeline time t (may run into the handles during transitions). */
export function sourceTime(c: Clip, t: number): number {
  if (c.freezeAt != null) return c.freezeAt;
  return c.in + (t - c.start) * itemSpeed(c);
}

/** Index of the source frame shown at source time s, on the media's frame grid. */
export function frameIndex(s: number, fps: number, duration: number | null): number {
  const max = duration ? Math.max(0, Math.ceil(duration * fps - 0.01) - 1) : 0;
  return clamp(Math.floor(s * fps + 0.01), 0, max);
}
