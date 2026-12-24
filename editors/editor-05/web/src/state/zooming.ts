import type { Thing } from '../../../shared/model/types.ts';
import { untied, type Seat } from '../../../shared/render/follow.ts';
import { exactFps } from '../../../shared/timeline/time.ts';
import { finderOf } from '../engine/finder.ts';
import { cursor, player, seek } from '../engine/index.ts';
import { entryOf, frame, isLocked } from '../edit/model.ts';
import { tieItem } from '../edit/ties.ts';
import { zoomIn, zoomOn, type Seen, type Target } from '../edit/zoom.ts';
import { clamp } from '../lib/util.ts';
import { doc, edit, select, store, toast } from './editor.ts';
import { startMarking, stopMarking } from './following.ts';

/** The camera comes closer to a part of the picture: choosing that part, and changing it afterwards. */

/** Lets somebody draw a box around what should be large. */
export const startZoom = (): void => (store.get().marking?.kind === 'zoom' ? stopMarking() : startMarking({ kind: 'zoom' }));

/** What is seen now, and where it is without any zoom. */
function seen(time: number): Seen[] {
  const p = doc();
  const finder = finderOf(p);
  return player.shown.value.boxes.map((b) => {
    const camera = finder.camera(finder.levelOf(b.id), time);
    const [cx, cy] = untied(camera, b.cx, b.cy, p.width / p.height);
    const k = 1 / (camera?.scale ?? 1);
    return { id: b.id, cx, cy, w: b.w * k, h: b.h * k };
  });
}

/** Makes something large at the playhead. If that is a thing that is known, the camera goes along with it. */
export function zoomTo(target: Target, thing?: Thing): void {
  const time = player.shown.value.frame / exactFps(doc().fps);
  const boxes = seen(time);
  store.set({ marking: null, handles: 'box' });
  const { project, ids } = zoomOn(doc(), boxes, time, target);
  const made = entryOf(project, ids[0] ?? '');
  if (!made) return;
  if (isLocked(project, made.row)) { toast('This track is locked.'); return; }
  edit('Zoom in', () => (thing ? tieItem(project, finderOf(project), made.id, thing.id, time) : project), { select: ids });
}

/** The same for a place of the picture as it is seen now, for example under the pointer. */
export function zoomHere(x: number, y: number): void {
  const p = doc();
  const [fx, fy] = untied(finderOf(p).camera(-1, player.shown.value.frame / exactFps(p.fps)), x, y, p.width / p.height);
  zoomTo({ x: fx, y: fy });
}

/** So much is shown around a thing. */
export function zoomToThing(thing: Thing, seat: Seat): void {
  const part = clamp(seat.size * 2.6, 1 / 6, 0.77);
  zoomTo({ x: seat.x, y: seat.y, w: part, h: part }, thing);
}

/** Shows the whole picture with a frame around the part that a zoom leads to, or what it looks like in the end. */
export function showFrame(id: string, on = true): void {
  if (!on) { store.set({ handles: 'box' }); return; }
  const p = doc();
  const e = entryOf(p, id);
  const { fadeIn = 0 } = (e?.item ?? {}) as { fadeIn?: number };
  if (!e || !zoomIn(e)) return;
  if (isLocked(p, e.row)) { toast('This track is locked.'); return; }
  player.pause();
  if (cursor.value < e.start - 1e-4 || cursor.value >= e.end - 1e-4) seek(Math.min(e.start + fadeIn, e.end - frame(p)) + 1e-4);
  if (store.get().selection.size !== 1 || !store.get().selection.has(id)) select([id]);
  store.set({ handles: 'zoom', typing: null, marking: null });
}
