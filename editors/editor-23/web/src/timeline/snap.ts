// Magnetic snapping of edges to cuts, the playhead, markers and the range points.
import { clipEnd } from '../../../shared/timeline.ts';
import type { ProjectData } from '../../../shared/types.ts';

export interface SnapOptions {
  exclude?: ReadonlySet<string>;
  playhead?: number | null;
  inPoint?: number | null;
  outPoint?: number | null;
}

/** sorted, without duplicates */
export function snapPoints(p: ProjectData, o: SnapOptions = {}): number[] {
  const out: number[] = [0];
  const skip = o.exclude;
  for (const list of [p.clips, p.overlays ?? [], p.audio]) {
    for (const c of list) if (!skip?.has(c.id)) out.push(c.start, clipEnd(c));
  }
  for (const list of [p.titles, p.shapes ?? [], p.captions ?? []]) {
    for (const c of list) if (!skip?.has(c.id)) out.push(c.start, c.end);
  }
  for (const m of p.markers ?? []) if (!skip?.has(m.id)) out.push(m.t);
  for (const t of [o.playhead, o.inPoint, o.outPoint]) if (t !== null && t !== undefined) out.push(t);
  out.sort((a, b) => a - b);
  return out.filter((t, i) => i === 0 || t - out[i - 1] > 1e-6);
}

export interface Snap {
  /** add this to the dragged time(s) */
  delta: number;
  /** where to draw the guide line */
  line: number;
}

/** closest point within `threshold` seconds of any of the `edges` */
export function snap(edges: number[], points: number[], threshold: number): Snap | null {
  let best: Snap | null = null;
  for (const e of edges) {
    // binary search for the first point >= e
    let lo = 0, hi = points.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid] < e) lo = mid + 1;
      else hi = mid;
    }
    for (const i of [lo - 1, lo]) {
      if (i < 0 || i >= points.length) continue;
      const delta = points[i] - e;
      if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, line: points[i] };
    }
  }
  return best;
}
