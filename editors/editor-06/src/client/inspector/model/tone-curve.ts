// The points of a tone curve: adding, moving and taking away. Everything stays in order from dark to bright.
import type { AnyItem, Clip, ColorAdjust } from '@shared/types';
import { clamp } from '../../ui';
import type { Lens } from './shared';

export type Point = [x: number, y: number];
export type Channel = 'rgb' | 'r' | 'g' | 'b';

/** From corner to corner: nothing is changed. */
export const STRAIGHT: Point[] = [[0, 0], [1, 1]];
export const MOST_POINTS = 16;
/** Points closer than this could not be told apart. */
const GAP = 0.015;

const round = (v: number) => Math.round(clamp(v, 0, 1) * 1000) / 1000;
export const samePoints = (a: readonly Point[], b: readonly Point[]): boolean => a.length === b.length && a.every(([x, y], i) => x === b[i][0] && y === b[i][1]);

/** One of the four curves. The one that nobody has touched is not written down. */
export const curveLens = (channel: Channel): Lens<Point[]> => ({
  initial: STRAIGHT,
  get: (it) => { const own = (it as Clip).color?.curves?.[channel]; return own && own.length > 1 ? own : STRAIGHT; },
  set: (it: AnyItem, points) => {
    const { curves, ...color } = (it as Clip).color ?? {}, { [channel]: _, ...others } = curves ?? {};
    const next = samePoints(points, STRAIGHT) ? others : { ...others, [channel]: points };
    const all: ColorAdjust = Object.keys(next).length ? { ...color, curves: next } : color;
    return { color: Object.keys(all).length ? all : undefined };
  },
});

/** Moves a point as far as its neighbours let it. */
export function movePoint(points: readonly Point[], i: number, x: number, y: number): Point[] {
  const from = i ? points[i - 1][0] + GAP : 0, to = i < points.length - 1 ? points[i + 1][0] - GAP : 1;
  return points.map((p, k) => (k === i ? [round(clamp(x, from, to)), round(y)] : p));
}

/** A new point on the curve at x, and its place in the list; null where there is no room. */
export function addPoint(points: readonly Point[], x: number, yAt: (x: number) => number): { points: Point[]; index: number } | null {
  const at = round(x);
  if (points.length >= MOST_POINTS || points.some((p) => Math.abs(p[0] - at) < GAP)) return null;
  const found = points.findIndex((p) => p[0] > at), index = found < 0 ? points.length : found;
  return { points: [...points.slice(0, index), [at, round(yAt(at))], ...points.slice(index)], index };
}

/** Without this point. The ends stay, they go back to their corners. */
export function removePoint(points: readonly Point[], i: number): Point[] {
  if (i === 0) return points.map((p, k) => (k ? p : [0, 0]));
  if (i === points.length - 1) return points.map((p, k) => (k === i ? [1, 1] : p));
  return points.filter((_, k) => k !== i);
}
