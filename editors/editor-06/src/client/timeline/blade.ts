// The blade tool: a line under the pointer shows the frame where a click cuts, the viewer its picture and a bubble its time.
import { timeToFrame } from '@shared/timing';
import { findItem, isTrackLocked, itemsOn, splitAt, type Placed } from '../edit/ops';
import { commit, getProject, useEditor } from '../state/store';
import { currentLayout } from './layout';
import { showBlade, showBubble, showSnap } from './marks';
import type { Point } from './session';
import { skimTo } from './skim';
import { makeSnapper } from './snapping';
import { clock } from './text';

/** The frame under the blade, and the item that a click would cut there. Shift cuts every track. */
function aim(at: Point, id: string | null): { x: Placed | null; cuts: boolean; time: number } | null {
  const p = getProject();
  if (!p) return null;
  const time = makeSnapper(p).at(Math.max(0, at.t), at.mod), f = timeToFrame(time, p.fps);
  const inside = (x: Placed) => timeToFrame(x.start, p.fps) < f && timeToFrame(x.end, p.fps) > f;
  if (at.shift) return { x: null, cuts: true, time };
  const under = id ? findItem(p, id) : undefined;
  if (!under || isTrackLocked(p, under.track)) return { x: null, cuts: false, time };
  // Close to a cut the line may have stuck to the edge itself, where there is nothing to cut.
  const x = inside(under) ? under : itemsOn(p, under.track).find(inside);
  return { x: x ?? null, cuts: !!x, time };
}

export function hoverBlade(at: Point, id: string | null): void {
  const hit = aim(at, id);
  if (!hit) return;
  skimTo(hit.time, true);
  if (!hit.cuts) { hideBlade(); return; }
  showBlade(hit.time, hit.x ? currentLayout()!.rows.find((r) => r.key === hit.x!.track) : undefined);
  showBubble(at, { main: clock(hit.time), more: hit.x ? undefined : 'all tracks' });
}
export function hideBlade(): void { showBlade(null); showSnap(null); showBubble(null); }

export function cutWithBlade(at: Point, id: string | null): void {
  const hit = aim(at, id);
  hideBlade();
  if (!hit?.cuts) return;
  const { ids } = useEditor.getState().selection;
  commit('Split', (p, ctx) => splitAt(p, ctx, hit.time, hit.x ? [hit.x.id] : 'all'), { select: ids });
}
