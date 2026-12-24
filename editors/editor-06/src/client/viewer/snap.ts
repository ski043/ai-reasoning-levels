// What things in the picture stick to while they are moved or resized, and the guide lines that show it.
import { boundsOf, type Bounds, type Box } from './geometry';

/** `centre`: only the middle of what is moved sticks to it, `edge`: only its edges. */
export interface Target { at: number; for: 'centre' | 'edge' }
export interface Targets { x: Target[]; y: Target[] }
export interface Guide { axis: 'x' | 'y'; at: number }

/** Text stays readable on every screen inside this part of the picture (SMPTE ST 2046-1), and action inside the other. */
export const TITLE_SAFE = 0.9;
export const ACTION_SAFE = 0.93;

export function snapTargets(W: number, H: number, others: Box[]): Targets {
  const inset = (1 - TITLE_SAFE) / 2;
  const own = (size: number): Target[] => [
    { at: size / 2, for: 'centre' }, { at: 0, for: 'edge' }, { at: size, for: 'edge' },
    { at: size / 3, for: 'centre' }, { at: (2 * size) / 3, for: 'centre' },
    { at: size * inset, for: 'edge' }, { at: size * (1 - inset), for: 'edge' },
  ];
  const out: Targets = { x: own(W), y: own(H) };
  for (const b of others.map((o) => boundsOf([o]))) {
    out.x.push({ at: b.x0, for: 'edge' }, { at: b.x1, for: 'edge' }, { at: (b.x0 + b.x1) / 2, for: 'centre' });
    out.y.push({ at: b.y0, for: 'edge' }, { at: b.y1, for: 'edge' }, { at: (b.y0 + b.y1) / 2, for: 'centre' });
  }
  return out;
}

/** Shift along one axis that brings an edge or the middle onto the nearest target; 0 when none is near. */
function shift(lo: number, hi: number, targets: Target[], tolerance: number): number {
  let best = Infinity;
  for (const t of targets) {
    for (const v of t.for === 'centre' ? [(lo + hi) / 2] : [lo, hi]) if (Math.abs(t.at - v) < Math.min(tolerance, Math.abs(best) - 1e-6)) best = t.at - v;
  }
  return best === Infinity ? 0 : best;
}

const reached = (axis: 'x' | 'y', lo: number, hi: number, targets: Target[]): Guide[] => {
  const at = targets.filter((t) => (t.for === 'centre' ? [(lo + hi) / 2] : [lo, hi]).some((v) => Math.abs(v - t.at) < 0.01)).map((t) => t.at);
  return [...new Set(at)].map((v) => ({ axis, at: v }));
};
/** Lines for every target that `b` lies on. */
export const guidesOf = (b: Bounds, t: Targets): Guide[] => [...reached('x', b.x0, b.x1, t.x), ...reached('y', b.y0, b.y1, t.y)];

export function snapMove(b: Bounds, t: Targets, tolerance: number): { dx: number; dy: number } {
  return { dx: shift(b.x0, b.x1, t.x, tolerance), dy: shift(b.y0, b.y1, t.y, tolerance) };
}

/** An edge that moves with a factor: it lies at `from + factor * by`. */
export interface MovingEdge { axis: 'x' | 'y'; from: number; by: number }

/** The factor near `factor` that puts one of the edges onto a target. */
export function snapFactor(factor: number, edges: MovingEdge[], t: Targets, tolerance: number): number {
  let best = factor, near = tolerance;
  for (const e of edges) {
    if (Math.abs(e.by) < 1e-6) continue;
    for (const target of t[e.axis]) {
      if (target.for !== 'edge') continue;
      const f = (target.at - e.from) / e.by, off = Math.abs(f - factor) * Math.abs(e.by);
      if (f > 0 && off < near) { near = off; best = f; }
    }
  }
  return best;
}

/** The nearest of some values, if one is near enough. */
export function snapValue(v: number, to: readonly number[], tolerance: number): number {
  let best = v, near = tolerance;
  for (const x of to) if (Math.abs(x - v) < near) { near = Math.abs(x - v); best = x; }
  return best;
}
export const edgeValues = (t: Target[]): number[] => t.filter((x) => x.for === 'edge').map((x) => x.at);
