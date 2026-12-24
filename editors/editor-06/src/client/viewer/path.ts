// The way an item takes through the picture when its position has keyframes.
import type { Clip } from '@shared/types';
import { itemDuration, valueAt } from '../edit/ops';
import { getProject } from '../state/store';
import { distance, type Point } from './geometry';
import type { Seen } from './seen';

export interface PathPoint { /** Seconds after the item's start. */ t: number; at: Point }
export interface Path {
  /** The whole way, close enough together for a smooth line. */
  way: Point[];
  /** The keyframes. */
  points: PathPoint[];
}

const STEPS = 160;
export function pathOf(x: Seen): Path | null {
  const p = getProject(), { keyframes } = x.item as Clip;
  const times = [...(keyframes?.x ?? []), ...(keyframes?.y ?? [])].map((k) => k.t).sort((a, b) => a - b).filter((t, i, all) => !i || t - all[i - 1] > 1e-4);
  if (!p || !times.length) return null;
  const at = (t: number): Point => ({ x: valueAt(x.item, 'x', x.item.start + t) * p.width, y: valueAt(x.item, 'y', x.item.start + t) * p.height });
  const from = Math.max(0, times[0]), to = Math.min(itemDuration(x.item), times[times.length - 1]), count = Math.min(STEPS, Math.max(1, Math.ceil((to - from) * p.fps)));
  // The keyframes themselves belong to the line, or it would cut corners.
  const samples = [...Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count), ...times].sort((a, b) => a - b);
  return { way: samples.map(at), points: times.map((t) => ({ t, at: at(t) })) };
}

/** The point nearest to `at`; both in project pixels. Later points lie on top. */
export function pathPointAt(path: Path, at: Point, reach: number): PathPoint | null {
  let best: PathPoint | null = null, near = reach;
  for (const q of path.points) { const d = distance(q.at, at); if (d <= near) { near = d; best = q; } }
  return best;
}
