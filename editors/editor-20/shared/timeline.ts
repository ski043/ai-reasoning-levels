/** Timing rules used by the editor, the server and the renderer. */
import type { AudioItem, Clip, Ease, Keyframe, MediaItem, Overlay, ProjectData } from './types.ts';

export const EPS = 1e-6;

export const speedOf = (item: { speed?: number }) => (item.speed && item.speed > 0 ? item.speed : 1);
export const lengthOf = (item: { in: number; out: number; speed?: number }) => (item.out - item.in) / speedOf(item);
export const endOf = (item: { start: number; in: number; out: number; speed?: number }) => item.start + lengthOf(item);

export function mediaItems(p: ProjectData): Array<Clip | Overlay | AudioItem> {
  return [...p.clips, ...(p.overlays ?? []), ...p.audio];
}

export function projectDuration(p: ProjectData): number {
  let end = 0;
  for (const c of mediaItems(p)) end = Math.max(end, endOf(c));
  for (const t of p.titles) end = Math.max(end, t.end);
  for (const s of p.shapes ?? []) end = Math.max(end, s.end);
  for (const c of p.captions ?? []) end = Math.max(end, c.end);
  return end;
}

export const frameCount = (p: ProjectData) => Math.max(0, Math.ceil(projectDuration(p) * p.fps - 1e-4));

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function easeValue(t: number, ease: Ease | 'back' | undefined = 'inOut'): number {
  t = clamp(t, 0, 1);
  switch (ease) {
    case 'linear': return t;
    case 'in': return t * t * t;
    case 'out': return 1 - (1 - t) ** 3;
    case 'hold': return 0;
    case 'back': { const c = 1.70158; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; }
    default: return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  }
}

/** Value of a keyframed property at local time t (seconds from the start of the item). */
export function keyValue(kfs: Keyframe[] | undefined, t: number, fallback: number): number {
  if (!kfs || kfs.length === 0) return fallback;
  if (t <= kfs[0]!.t) return kfs[0]!.v;
  for (let i = 1; i < kfs.length; i++) {
    const b = kfs[i]!;
    if (t <= b.t) {
      const a = kfs[i - 1]!;
      const span = b.t - a.t;
      return span <= 0 ? b.v : lerp(a.v, b.v, easeValue((t - a.t) / span, a.ease ?? 'inOut'));
    }
  }
  return kfs[kfs.length - 1]!.v;
}

/** Fade in/out factor at local time t for an item of the given length. */
export function fadeFactor(item: { fadeIn: number; fadeOut: number }, t: number, len: number): number {
  let f = 1;
  if (item.fadeIn > 0) f *= clamp(t / item.fadeIn, 0, 1);
  if (item.fadeOut > 0) f *= clamp((len - t) / item.fadeOut, 0, 1);
  return f;
}

/** Source time shown at timeline time t. */
export function sourceTime(item: MediaItem, t: number, fps: number): number {
  const s = speedOf(item);
  if (item.reverse) return item.out - (t - item.start + 1 / fps) * s;
  return item.in + (t - item.start) * s;
}

export interface TransitionSpan {
  a: Clip | null; // outgoing, null = from black
  b: Clip;
  cut: number;
  from: number;
  to: number;
  type: string;
}

/** Clips of the main track in playing order. */
export const sortedClips = (p: ProjectData) => [...p.clips].sort((a, b) => a.start - b.start);

export function transitionSpans(p: ProjectData): TransitionSpan[] {
  const clips = sortedClips(p);
  const out: TransitionSpan[] = [];
  for (let i = 0; i < clips.length; i++) {
    const b = clips[i]!;
    if (!b.transition || !(b.transition.duration > 0)) continue;
    const prev = clips[i - 1];
    const a = prev && Math.abs(endOf(prev) - b.start) < 0.05 ? prev : null;
    const cut = b.start;
    if (a) {
      const d = Math.min(b.transition.duration, lengthOf(a), lengthOf(b));
      out.push({ a, b, cut, from: cut - d / 2, to: cut + d / 2, type: b.transition.type });
    } else {
      const d = Math.min(b.transition.duration, lengthOf(b));
      out.push({ a: null, b, cut, from: cut, to: cut + d, type: b.transition.type });
    }
  }
  return out;
}

/** Stack items that overlap in time into lanes (used for titles, shapes and new audio). */
export function assignLanes<T>(items: T[], start: (i: T) => number, end: (i: T) => number, preferred: (i: T) => number | undefined): Map<T, number> {
  const lanes: Array<Array<[number, number]>> = [];
  const out = new Map<T, number>();
  const free = (lane: number, s: number, e: number) => !(lanes[lane] ?? []).some(([a, b]) => s < b - 1e-4 && e > a + 1e-4);
  const sorted = [...items].sort((a, b) => (preferred(a) ?? 1e9) - (preferred(b) ?? 1e9) || start(a) - start(b));
  for (const item of sorted) {
    const s = start(item);
    const e = end(item);
    let lane = preferred(item) ?? 0;
    while (!free(lane, s, e)) lane++;
    (lanes[lane] ??= []).push([s, e]);
    out.set(item, lane);
  }
  return out;
}

/** Rational form of a frame rate, so that 29.97 means exactly 30000/1001. */
export function fpsRational(fps: number): [number, number] {
  for (const base of [24, 30, 48, 60, 120]) {
    if (Math.abs(fps - (base * 1000) / 1001) < 0.006) return [base * 1000, 1001];
  }
  if (Number.isInteger(fps)) return [fps, 1];
  return [Math.round(fps * 1000), 1000];
}
