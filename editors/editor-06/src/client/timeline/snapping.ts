// Pulls edges to other edges, the playhead, markers and beats, and shows the line they stick to.
import { snapTime } from '@shared/timing';
import type { Project } from '@shared/types';
import { snap, snapPoints, type SnapPoint } from '../edit/ops';
import { useEditor } from '../state/store';
import { showSnap } from './marks';
import { heldTime } from './peek';
import { view } from './view';

/** Pixels within which things stick. Once they do, it takes a little more to get them off, unless they come near something else. */
const REACH = 8, HOLD = 11;

export interface Snapper {
  /** Nearest frame to `time`, or the point it sticks to. `off`: the key that turns snapping round is held. */
  at(time: number, off: boolean): number;
  /** For something that starts at `time` and has several edges, given as distances from there. */
  edges(time: number, offsets: number[], off: boolean): number;
  /** It sticks to something right now. */
  readonly stuck: boolean;
}

interface Hit { time: number; point: SnapPoint; /** Pixels away. */ d: number }

export function makeSnapper(p: Project, exclude: Iterable<string> = [], more: { playhead?: 'none' | 'only'; skip?: number[] } = {}): Snapper {
  const points = snapPoints(p, { exclude, playhead: more.playhead === 'none' ? undefined : heldTime() })
    .filter((s) => (more.playhead !== 'only' || s.kind === 'playhead') && !more.skip?.some((t) => Math.abs(t - s.t) < 1e-4));
  const start = points.find((s) => s.t === 0);
  let held: SnapPoint | null = null;
  const hit = (point: SnapPoint | null, time: number, offset: number, reach: number): Hit[] => {
    const d = point ? Math.abs(point.t - time - offset) * view.pps : Infinity;
    return point && d <= reach + 1e-6 ? [{ time: point.t - offset, point, d }] : [];
  };
  /** The nearest one. What it sticks to already reaches further, but never past something that is nearer. */
  const nearest = (time: number, offsets: number[]): Hit | undefined => offsets
    .flatMap((o) => [...hit(snap(time + o, points, REACH / view.pps).point, time, o, REACH), ...hit(held, time, o, HOLD)])
    .sort((a, b) => a.d - b.d)[0];
  const go = (time: number, off: boolean, find: () => Hit | undefined): number => {
    const best = useEditor.getState().ui.snapping === off ? undefined : find();
    held = best?.point ?? null;
    showSnap(held?.t ?? null);
    return best ? best.time : snapTime(time, p.fps);
  };
  return {
    at: (time, off) => go(time, off, () => nearest(time, [0])),
    // What is put down beside the start of the video is meant to begin there, however close the next cut is when zoomed far out.
    edges: (time, offsets, off) => go(time, off, () => hit(start ?? null, time, 0, REACH)[0] ?? nearest(time, offsets)),
    get stuck() { return !!held; },
  };
}
