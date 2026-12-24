// Fine cutting without the mouse: choosing an edge or a cut, and moving it by frames or to the playhead.
import { frameToTime, timeToFrame } from '@shared/timing';
import type { Project } from '@shared/types';
import { player } from '../engine/player';
import { commit, getPrimaryItem, getProject, getSelectedItems, notify, selectEdge, setUi, useEditor } from '../state/store';
import * as ops from './ops';
import type { EdgeRef } from './ops';

const state = useEditor.getState;
const NAMES: Record<EdgeRef['edge'], string> = { start: 'Trim start', end: 'Trim end', cut: 'Move cut' };

/** The frame that shows an edge best: the last picture before an end, the first one after a start or cut. */
function frameOf(p: Project, e: EdgeRef): number {
  const at = timeToFrame(ops.edgeTime(p, e) ?? 0, p.fps);
  return e.edge === 'end' ? Math.max(0, at - 1) : at;
}

/** The track whose edges the keys go through: that of the chosen edge or item, else the main one. */
function trackHere(p: Project): string {
  const e = state().selection.edge, x = e ? ops.findItem(p, e.id) : getPrimaryItem();
  return x && !ops.isTrackLocked(p, x.track) ? x.track : 'main';
}
/** The edge nearest to the playhead, a cut rather than the edges of the two items that meet there. */
function nearest(p: Project, track: string): EdgeRef | undefined {
  if (ops.isTrackLocked(p, track)) return undefined;
  const far = (e: EdgeRef) => Math.abs(timeToFrame(ops.edgeTime(p, e)!, p.fps) - player.state.frame) - (e.edge === 'cut' ? 0.5 : 0);
  return ops.edgesOn(p, track).reduce<EdgeRef | undefined>((best, e) => (!best || far(e) < far(best) ? e : best), undefined);
}
export const hasEdges = (): boolean => { const p = getProject(); return !!p && !!nearest(p, trackHere(p)); };

/** Chooses the next (1) or previous (-1) edge on the track and goes there; without a chosen one, the nearest to the playhead. */
export function stepEdge(dir: 1 | -1): void {
  const p = getProject(), chosen = state().selection.edge;
  if (!p) return;
  const track = trackHere(p), all = ops.edgesOn(p, track), at = chosen ? all.findIndex((e) => e.id === chosen.id && e.edge === chosen.edge) : -1;
  const next = at < 0 ? nearest(p, track) : all[at + dir];
  if (!next) return;
  selectEdge(next.id, next.edge);
  player.seek(frameOf(p, next));
}

/** Moves the chosen edge with `change`. The playhead stays on the edge if it was there. */
function moveChosen(e: EdgeRef, label: string, coalesce: string | undefined, change: (p: Project, ctx: ops.Ctx) => Project): boolean {
  const before = getProject()!, there = player.state.frame === frameOf(before, e);
  if (!commit(label, change, coalesce ? { coalesce } : {})) return false;
  if (there) player.seek(frameOf(getProject()!, e));
  return true;
}

/** Moves the chosen edge or cut, or else the selected items, by whole frames. */
export function nudgeSelection(frames: number): void {
  const { selection: s, ui } = state(), e = s.edge;
  if (e) {
    if (!moveChosen(e, NAMES[e.edge], `nudge-edge:${e.id}:${e.edge}`, (p, ctx) => ops.nudgeEdge(p, ctx, e, frames))) {
      notify({ kind: 'info', key: 'nudge', text: 'This edge cannot go further: the file has no more here, or something else is in the way.' });
    }
    return;
  }
  if (ui.magnet && getSelectedItems().some((x) => x.kind === 'clip')) {
    notify({
      kind: 'info', key: 'nudge', text: 'The magnet keeps clips together. Click the edge of a clip to move just that by frames, or turn the magnet off to move the clip.',
      action: { label: 'Turn magnet off', run: () => setUi({ magnet: false }) },
    });
    return;
  }
  commit('Nudge', (p, ctx) => ops.nudge(p, ctx, s.ids, frames), { coalesce: `nudge:${s.ids.join()}` });
}

/** Brings the chosen edge or cut to the playhead, or else the nearest one on the track. */
export function extendEdgeHere(): void {
  const p = getProject(), e = p && (state().selection.edge ?? nearest(p, trackHere(p)));
  if (!p || !e) return;
  const { frame } = player.state, time = frameToTime(frame, p.fps), before = ops.edgeTime(p, e)!;
  selectEdge(e.id, e.edge);
  if (timeToFrame(before, p.fps) === frame) return;
  const done = commit(NAMES[e.edge], (q, ctx) => ops.moveEdge(q, ctx, e, time));
  const after = getProject()!, at = ops.edgeTime(after, e)!, moved = done && e.edge === 'start' && at === before;
  // With the magnet the beginning of a clip keeps its place: what the playhead was on is there now.
  if (moved) player.seek(frameOf(after, e));
  else if (timeToFrame(at, p.fps) !== frame) notify({ kind: 'info', key: 'nudge', text: `This edge ${done ? 'went as far as it could' : 'cannot go there'}: the file has no more, or something else is in the way.` });
}
