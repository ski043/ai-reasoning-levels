// Time semantics shared by preview, export and editing.
import type { Clip, Keyframe, MediaInfo, ProjectData, TimedSound, Transition } from './types.ts';

export const EPS = 1e-6;

export function speedOf(c: { speed?: number }): number {
  const s = c.speed ?? 1;
  return Number.isFinite(s) && s > 0 ? Math.min(8, Math.max(0.1, s)) : 1;
}

/** length on the timeline, seconds */
export function clipDuration(c: { in: number; out: number; speed?: number }): number {
  return Math.max(0, (c.out - c.in) / speedOf(c));
}

export function clipEnd(c: { start: number; in: number; out: number; speed?: number }): number {
  return c.start + clipDuration(c);
}

export function isActive(start: number, end: number, t: number): boolean {
  return t >= start - EPS && t < end - EPS;
}

/** The video ends where the last clip, audio, title (or caption, shape, overlay) ends. */
export function projectDuration(p: ProjectData): number {
  let d = 0;
  for (const c of p.clips ?? []) d = Math.max(d, clipEnd(c));
  for (const c of p.overlays ?? []) d = Math.max(d, clipEnd(c));
  for (const c of p.audio ?? []) d = Math.max(d, clipEnd(c));
  for (const t of p.titles ?? []) d = Math.max(d, t.end);
  for (const t of p.captions ?? []) d = Math.max(d, t.end);
  for (const t of p.shapes ?? []) d = Math.max(d, t.end);
  return d;
}

/** number of video frames in the finished film */
export function frameCount(p: ProjectData): number {
  const d = projectDuration(p);
  return d <= 0 ? 0 : Math.max(1, Math.ceil(d * p.fps - 1e-4));
}

/**
 * The frames of an export limited to part of the timeline: those with
 * start <= n/fps < end that the video has. `count` is 0 when there are none.
 */
export function rangeFrames(p: ProjectData, range: { start: number; end: number }): { first: number; count: number } {
  const first = Math.max(0, Math.ceil(range.start * p.fps - 1e-4));
  const last = Math.min(frameCount(p), Math.ceil(range.end * p.fps - 1e-4));
  return { first, count: Math.max(0, last - first) };
}

/** time sampled for output frame n */
export function frameTime(n: number, fps: number): number {
  return n / fps;
}

/** frame shown at time t */
export function frameAt(t: number, fps: number): number {
  return Math.max(0, Math.floor(t * fps + 1e-4));
}

/** position in the source file for timeline time t (not clamped) */
export function sourceTime(c: TimedSound, t: number): number {
  return c.in + (t - c.start) * speedOf(c);
}

/** index on the media's conform frame grid for a source time */
export function sourceFrameIndex(media: MediaInfo, st: number): number {
  if (media.type !== 'video' || !media.fps) return 0;
  const last = Math.max(0, Math.ceil((media.duration ?? 0) * media.fps - 1e-3) - 1);
  return Math.min(last, Math.max(0, Math.floor(st * media.fps + 1e-3)));
}

export interface ResolvedTransition {
  a: Clip;
  b: Clip;
  /** cut time */
  at: number;
  duration: number;
  type: Transition['type'];
}

/** Transitions between adjacent clips of one track. The window is centred on the cut. */
export function resolveTransitions(clips: Clip[]): ResolvedTransition[] {
  const sorted = [...clips].sort((x, y) => x.start - y.start);
  const out: ResolvedTransition[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1];
    const b = sorted[i];
    const tr = b.transition;
    if (!tr || !(tr.duration > 0)) continue;
    if (Math.abs(clipEnd(a) - b.start) > 0.02) continue;
    const duration = Math.min(tr.duration, clipDuration(a), clipDuration(b));
    if (duration <= 0) continue;
    out.push({ a, b, at: b.start, duration, type: tr.type });
  }
  return out;
}

/** linear fade envelope 0..1 for an item that occupies [start, end] */
export function fadeGain(t: number, start: number, end: number, fadeIn: number, fadeOut: number): number {
  let g = 1;
  if (fadeIn > 0) g = Math.min(g, Math.max(0, (t - start) / fadeIn));
  if (fadeOut > 0) g = Math.min(g, Math.max(0, (end - t) / fadeOut));
  return g;
}

export function ease(kind: Keyframe['ease'], p: number): number {
  switch (kind) {
    case 'easeIn': return p * p * p;
    case 'easeOut': return 1 - (1 - p) ** 3;
    case 'easeInOut': return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
    case 'hold': return 0;
    default: return p;
  }
}

/** value of a keyframed property at local time t; `fallback` when there are no keyframes */
export function keyframeValue(kfs: Keyframe[] | undefined, t: number, fallback: number): number {
  if (!kfs || kfs.length === 0) return fallback;
  let prev: Keyframe | undefined;
  let next: Keyframe | undefined;
  for (const k of kfs) {
    if (k.t <= t + EPS && (!prev || k.t >= prev.t)) prev = k;
    if (k.t > t + EPS && (!next || k.t < next.t)) next = k;
  }
  if (!prev) return next!.v;
  if (!next) return prev.v;
  const p = (t - prev.t) / (next.t - prev.t);
  return prev.v + (next.v - prev.v) * ease(prev.ease, p);
}
