// Timeline arithmetic. Everything visible is decided per output frame, so the
// preview and the export agree exactly about where each cut falls.
import type { AudioClip, Clip, Easing, Keyframe, ProjectData, Title } from './model.ts';

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export function speedOf(c: { speed?: number }): number {
  const s = c.speed ?? 1;
  return s > 0 ? s : 1;
}

/** Length of a clip on the timeline in seconds. */
export function clipDuration(c: { in: number; out: number; speed?: number }): number {
  return (c.out - c.in) / speedOf(c);
}

export function clipEnd(c: { start: number; in: number; out: number; speed?: number }): number {
  return c.start + clipDuration(c);
}

export function itemEnd(item: Clip | AudioClip | Title): number {
  return 'end' in item ? item.end : clipEnd(item);
}

export function itemDuration(item: Clip | AudioClip | Title): number {
  return itemEnd(item) - item.start;
}

/** The frame on which a time falls (boundaries are rounded to the nearest frame). */
export function frameAt(time: number, fps: number): number {
  return Math.round(time * fps);
}

/** Half-open frame range [from, to) covered by an item. */
export function frameRange(start: number, end: number, fps: number): [number, number] {
  return [frameAt(start, fps), frameAt(end, fps)];
}

export function projectDuration(p: ProjectData): number {
  let end = 0;
  for (const c of p.clips) end = Math.max(end, clipEnd(c));
  for (const c of p.overlays ?? []) end = Math.max(end, clipEnd(c));
  for (const c of p.audio) end = Math.max(end, clipEnd(c));
  for (const t of p.titles) end = Math.max(end, t.end);
  return end;
}

/** Number of frames in the finished video (0 for an empty project). */
export function frameCount(p: ProjectData): number {
  const d = projectDuration(p);
  return d <= 0 ? 0 : Math.max(1, frameAt(d, p.fps));
}

/** Position in the source file shown at timeline time `t`. */
export function sourceTimeAt(
  c: { start: number; in: number; out: number; speed?: number; reversed?: boolean },
  t: number,
): number {
  const local = (t - c.start) * speedOf(c);
  return c.reversed ? c.out - local : c.in + local;
}

/**
 * Index of the source frame (at `fps` constant rate) for a source time. The
 * quarter frame of slack keeps nearly equal rates in step (29.97 fps footage in
 * a 30 fps project would otherwise lag a whole frame after its first one).
 */
export function sourceFrameAt(sourceTime: number, fps: number, reversed?: boolean): number {
  return reversed ? Math.ceil(sourceTime * fps - 0.25) - 1 : Math.floor(sourceTime * fps + 0.25);
}

export function fadeEnvelope(local: number, duration: number, fadeIn: number, fadeOut: number): number {
  let v = 1;
  if (fadeIn > 0) v *= clamp(local / Math.min(fadeIn, duration), 0, 1);
  if (fadeOut > 0) v *= clamp((duration - local) / Math.min(fadeOut, duration), 0, 1);
  return v;
}

export function ease(x: number, mode: Easing | undefined): number {
  x = clamp(x, 0, 1);
  switch (mode) {
    case 'in':
      return x * x * x;
    case 'out':
      return 1 - (1 - x) ** 3;
    case 'inout':
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
    case 'hold':
      return x >= 1 ? 1 : 0;
    default:
      return x;
  }
}

/** Value of a keyframed property at `local` seconds, or `fallback` without keyframes. */
export function keyframeValue(frames: Keyframe[] | undefined, local: number, fallback: number): number {
  if (!frames || frames.length === 0) return fallback;
  if (local <= frames[0].t) return frames[0].v;
  const last = frames[frames.length - 1];
  if (local >= last.t) return last.v;
  for (let i = 1; i < frames.length; i++) {
    const b = frames[i];
    if (local <= b.t) {
      const a = frames[i - 1];
      const span = b.t - a.t;
      const x = span <= 0 ? 1 : (local - a.t) / span;
      return a.v + (b.v - a.v) * ease(x, a.e);
    }
  }
  return last.v;
}

/** Clips of one track in timeline order. */
export function sortByStart<T extends { start: number; id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1));
}

export function formatTimecode(seconds: number, fps: number): string {
  const total = Math.max(0, Math.round(seconds * fps));
  const nominal = Math.max(1, Math.round(fps));
  const f = total % nominal;
  const s = Math.floor(total / nominal);
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return (hh ? `${p(hh)}:` : '') + `${p(mm)}:${p(ss)}:${p(f)}`;
}

export function formatClock(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`;
}
