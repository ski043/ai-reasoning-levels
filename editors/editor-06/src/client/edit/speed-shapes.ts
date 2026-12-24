// Ready-made ways for the speed to change within a clip. Values are factors on the speed the clip has.
import type { CurvePoint } from '@shared/timing';

export interface SpeedShape {
  id: string;
  name: string;
  /** null: no curve. */
  points: readonly CurvePoint[] | null;
}

const curve = (...points: [at: number, v: number][]): CurvePoint[] => points.map(([at, v]) => ({ at, v }));

export const SPEED_SHAPES: readonly SpeedShape[] = [
  { id: 'steady', name: 'Steady', points: null },
  { id: 'into-slow', name: 'Into slow motion', points: curve([0, 1], [0.35, 1], [0.65, 0.3], [1, 0.3]) },
  { id: 'out-of-slow', name: 'Out of slow motion', points: curve([0, 0.3], [0.35, 0.3], [0.65, 1], [1, 1]) },
  { id: 'slow-middle', name: 'Slow in the middle', points: curve([0, 1], [0.25, 1], [0.42, 0.3], [0.58, 0.3], [0.75, 1], [1, 1]) },
  { id: 'fast-middle', name: 'Fast in the middle', points: curve([0, 1], [0.15, 1], [0.35, 5], [0.65, 5], [0.85, 1], [1, 1]) },
  { id: 'fast-start', name: 'Fast start', points: curve([0, 5], [0.4, 5], [0.7, 1], [1, 1]) },
  { id: 'fast-end', name: 'Fast end', points: curve([0, 1], [0.3, 1], [0.6, 5], [1, 5]) },
  { id: 'pulse', name: 'Pulse', points: curve([0, 0.5], [0.16, 3], [0.33, 0.5], [0.5, 3], [0.67, 0.5], [0.84, 3], [1, 0.5]) },
];

/** The shape a curve has, if it is one of these. */
export function shapeOf(points: readonly CurvePoint[] | undefined): SpeedShape | undefined {
  if (!points) return SPEED_SHAPES[0];
  return SPEED_SHAPES.find((s) => s.points?.length === points.length && s.points.every((p, i) => Math.abs(p.at - points[i].at) < 0.005 && Math.abs(p.v / points[i].v - 1) < 0.01));
}
