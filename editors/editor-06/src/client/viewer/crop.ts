// Cutting a picture. While it is open the whole picture is shown at the place it has, and the part that stays is chosen
// on it. The project changes only when the person is done.
import type { Clip, Overlay, Project } from '@shared/types';
import { findItem, fixedValue, isTrackLocked, mapItems, setProps, valueAt } from '../edit/ops';
import { player } from '../engine/player';
import { begin, cancel, commit, getMedia, getProject, select, update, useEditor } from '../state/store';
import { boundsOf, clamp, fromLocal, tidy, turn, type Box, type Point } from './geometry';
import { DIRECTION, cursorFor, type HandleId } from './handles';
import { pull } from './pull';
import { isMediaItem, seenNow, timeNow, type Seen } from './seen';
import { SELECT, pictureRect, setViewer, viewer, type CropState } from './view';

export type Area = CropState['area'];
export const WHOLE: Area = { x0: 0, y0: 0, x1: 1, y1: 1 };
const cropMode = (): CropState | null => { const { mode } = viewer(); return mode.type === 'crop' ? mode : null; };

type Pictured = Clip | Overlay;
/** Between the sides of the file and the picture as it is seen, which may be mirrored. */
const seenArea = (it: Pictured): Area => {
  const c = it.crop ?? { l: 0, t: 0, r: 0, b: 0 }, [l, r] = it.flipX ? [c.r, c.l] : [c.l, c.r], [t, b] = it.flipY ? [c.b, c.t] : [c.t, c.b];
  return { x0: l, y0: t, x1: 1 - r, y1: 1 - b };
};
const cropFor = (it: Pictured, a: Area): Pictured['crop'] => {
  if (a.x0 < 1e-4 && a.y0 < 1e-4 && a.x1 > 1 - 1e-4 && a.y1 > 1 - 1e-4) return undefined;
  const side = (v: number) => tidy(clamp(v, 0, 0.95)), [l, r] = it.flipX ? [1 - a.x1, a.x0] : [a.x0, 1 - a.x1], [t, b] = it.flipY ? [1 - a.y1, a.y0] : [a.y0, 1 - a.y1];
  return { l: side(l), t: side(t), r: side(r), b: side(b) };
};

/** The whole picture around the part that is seen now. */
function wholeBox(x: Seen): Box {
  const it = x.item as Pictured, a = seenArea(it), w = a.x1 - a.x0, h = a.y1 - a.y0;
  if (it.fit === 'stretch') return x.box;
  const full = { ...x.box, w: x.box.w / w, h: x.box.h / h };
  const c = fromLocal(x.box, { x: (0.5 - (a.x0 + a.x1) / 2) * full.w, y: (0.5 - (a.y0 + a.y1) / 2) * full.h });
  return { ...full, cx: c.x, cy: c.y };
}
/** Width that a picture has at scale 1. */
function fittedWidth(p: Project, it: Pictured, a: Area): number {
  const m = getMedia(it.mediaId ?? '');
  if (!m?.width || !m.height || it.fit === 'stretch') return p.width;
  const w = m.width * (a.x1 - a.x0), h = m.height * (a.y1 - a.y0);
  return w * (it.fit === 'cover' ? Math.max(p.width / w, p.height / h) : Math.min(p.width / w, p.height / h));
}

/** A picture that reaches beyond the frame is made smaller while it is cut, so all of it can be seen. */
export function insideFrame(b: Box, p: Pick<Project, 'width' | 'height'>): Box {
  const o = boundsOf([b]);
  if (o.x0 > -1 && o.y0 > -1 && o.x1 < p.width + 1 && o.y1 < p.height + 1) return b;
  const k = Math.min(1, p.width / (o.x1 - o.x0), p.height / (o.y1 - o.y0));
  return { cx: p.width / 2, cy: p.height / 2, w: b.w * k, h: b.h * k, rotation: b.rotation };
}

const MOVES = ['x', 'y', 'scale', 'rotation'] as const;
/** Nobody has moved or resized it: after the cut it fills the frame again. */
const isUntouched = (it: Pictured): boolean => MOVES.every((k) => !it.keyframes?.[k]?.length && Math.abs(fixedValue(it, k) - (k === 'scale' ? 1 : k === 'rotation' ? 0 : 0.5)) < 1e-6);

/** What can be cut right now: the selected picture, or the one below the playhead. */
export function croppable(): Seen | null {
  const seen = seenNow().filter((x) => isMediaItem(x) && !x.locked), { ids, primary } = useEditor.getState().selection;
  return seen.find((x) => x.id === primary) ?? seen.find((x) => ids.includes(x.id)) ?? (ids.length ? null : seen.find((x) => x.kind === 'clip') ?? null);
}

export function startCrop(id: string): void {
  const p = getProject(), found = p && findItem(p, id);
  if (!p || !found || isTrackLocked(p, found.track)) return;
  player.pause();
  if (viewer().mode.type !== 'select') leaveCrop();
  const x = seenNow().find((s) => s.id === id);
  if (!x || !isMediaItem(x)) return;
  const it = x.item as Pictured, placed = wholeBox(x), full = insideFrame(placed, p), area = seenArea(it), time = timeNow();
  if (!it.disabled) select([id], { linked: false });
  const { crop: _, mask, radius, border, shadow, animIn, animOut, animLoop, keyframes, blend, transition, ...plain } = it as Clip;
  // The same picture, uncut and without anything that would hide parts of it.
  const shown = { ...plain, opacity: 1, fadeIn: 0, fadeOut: 0, rotation: full.rotation, x: full.cx / p.width, y: full.cy / p.height, scale: it.fit === 'stretch' ? (valueAt(it, 'scale', time) * full.w) / placed.w : full.w / fittedWidth(p, it, WHOLE) };
  begin('Crop', { temporary: true });
  update((q) => mapItems(q, [id], () => shown));
  setViewer({ mode: { type: 'crop', id, full, placed, area, before: area, ratio: null }, maskOf: null });
}

/** Closes without a change. */
export function leaveCrop(): void {
  if (!cropMode()) return;
  setViewer({ mode: SELECT });
  if (useEditor.getState().gesture?.temporary) cancel();
}

export function applyCrop(): void {
  const mode = cropMode();
  if (!mode) return;
  leaveCrop();
  const p = getProject(), it = p && (findItem(p, mode.id)?.item as Pictured | undefined), { area, before, placed, id } = mode;
  if (!p || !it || (['x0', 'y0', 'x1', 'y1'] as const).every((k) => Math.abs(area[k] - before[k]) < 1e-5)) return;
  commit('Crop', (q) => {
    const cut = setProps(q, [id], { crop: cropFor(it, area) });
    if (isUntouched(it) || it.fit === 'stretch') return cut;
    // It stays where it is seen: new middle, and a new scale because the fitted size follows from the cut.
    const middle = (a: Area) => turn({ x: ((a.x0 + a.x1) / 2 - 0.5) * placed.w, y: ((a.y0 + a.y1) / 2 - 0.5) * placed.h }, placed.rotation);
    const from = middle(before), to = middle(area), dx = (to.x - from.x) / q.width, dy = (to.y - from.y) / q.height;
    const factor = ((area.x1 - area.x0) * fittedWidth(q, it, before)) / ((before.x1 - before.x0) * fittedWidth(q, it, area));
    const change = { x: (v: number) => tidy(v + dx), y: (v: number) => tidy(v + dy), scale: (v: number) => tidy(v * factor) };
    return mapItems(cut, [id], (item) => {
      const old = item as Clip, keyframes = { ...old.keyframes };
      for (const [k, fn] of Object.entries(change) as [keyof typeof change, (v: number) => number][]) if (keyframes[k]) keyframes[k] = keyframes[k].map((key) => ({ ...key, v: fn(key.v) }));
      const next = { ...old, x: change.x(fixedValue(old, 'x')), y: change.y(fixedValue(old, 'y')), scale: change.scale(fixedValue(old, 'scale')) };
      return Object.keys(keyframes).length ? { ...next, keyframes } : next;
    });
  });
}

/** Something else changed the project, chose another item or moved the playhead away: the cut is finished. */
export function watchCrop(): void {
  const mode = cropMode(), { gesture, selection } = useEditor.getState();
  if (!mode) return;
  if (!gesture?.temporary) setViewer({ mode: SELECT });
  else if (selection.primary !== mode.id || !seenNow().some((x) => x.id === mode.id)) queueMicrotask(applyCrop);
}

const setArea = (area: Area): void => { const mode = cropMode(); if (mode) setViewer({ mode: { ...mode, area } }); };
export const resetCrop = (): void => { const mode = cropMode(); if (mode) setViewer({ mode: { ...mode, area: WHOLE, ratio: null } }); };

/** Largest cut with these proportions around the middle of the present one. */
export function setCropRatio(ratio: number | null): void {
  const mode = cropMode();
  if (!mode) return;
  if (!ratio) { setViewer({ mode: { ...mode, ratio } }); return; }
  const { full, area } = mode, r = (ratio * full.h) / full.w, w = Math.min(1, r), h = w / r;
  const cx = clamp((area.x0 + area.x1) / 2, w / 2, 1 - w / 2), cy = clamp((area.y0 + area.y1) / 2, h / 2, 1 - h / 2);
  setViewer({ mode: { ...mode, ratio, area: { x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 } } });
}

/** The part that stays, as a box in the picture. */
export function areaBox({ full, area }: CropState): Box {
  const c = fromLocal(full, { x: ((area.x0 + area.x1) / 2 - 0.5) * full.w, y: ((area.y0 + area.y1) / 2 - 0.5) * full.h });
  return { cx: c.x, cy: c.y, w: (area.x1 - area.x0) * full.w, h: (area.y1 - area.y0) * full.h, rotation: full.rotation };
}

const LEAST = 0.03;
export const moveArea = (a: Area, dx: number, dy: number): Area => {
  const x = clamp(dx, -a.x0, 1 - a.x1), y = clamp(dy, -a.y0, 1 - a.y1);
  return { x0: a.x0 + x, x1: a.x1 + x, y0: a.y0 + y, y1: a.y1 + y };
};

/** Pulls a side or a corner. `ratio` is width by height in parts of the picture; the point across from the grip stays. */
export function pullArea(a: Area, d: Point, by: Point, ratio: number | null): Area {
  const next = { ...a };
  if (d.x < 0) next.x0 = clamp(a.x0 + by.x, 0, a.x1 - LEAST);
  if (d.x > 0) next.x1 = clamp(a.x1 + by.x, a.x0 + LEAST, 1);
  if (d.y < 0) next.y0 = clamp(a.y0 + by.y, 0, a.y1 - LEAST);
  if (d.y > 0) next.y1 = clamp(a.y1 + by.y, a.y0 + LEAST, 1);
  if (!ratio) return next;
  const w = next.x1 - next.x0, h = next.y1 - next.y0;
  // Room there is on each axis from the fixed point, or around the middle for the axis that is not pulled.
  const cx = (a.x0 + a.x1) / 2, cy = (a.y0 + a.y1) / 2;
  const roomX = d.x < 0 ? a.x1 : d.x > 0 ? 1 - a.x0 : 2 * Math.min(cx, 1 - cx), roomY = d.y < 0 ? a.y1 : d.y > 0 ? 1 - a.y0 : 2 * Math.min(cy, 1 - cy);
  const wanted = !d.x ? h * ratio : !d.y ? w : Math.max(w, h * ratio), width = clamp(wanted, LEAST, Math.min(roomX, roomY * ratio)), height = width / ratio;
  return {
    x0: d.x < 0 ? a.x1 - width : d.x > 0 ? a.x0 : cx - width / 2, x1: d.x < 0 ? a.x1 : d.x > 0 ? a.x0 + width : cx + width / 2,
    y0: d.y < 0 ? a.y1 - height : d.y > 0 ? a.y0 : cy - height / 2, y1: d.y < 0 ? a.y1 : d.y > 0 ? a.y0 + height : cy + height / 2,
  };
}

const SNAP = 6;
export function dragCrop(down: PointerEvent, handle: HandleId | null): void {
  const mode = cropMode();
  if (!mode) return;
  const { full, area } = mode, d = handle && handle !== 'rotate' && handle !== 'feather' ? DIRECTION[handle] : null;
  const near = { x: SNAP / pictureRect().k / full.w, y: SNAP / pictureRect().k / full.h };
  pull(down, {
    cursor: handle ? cursorFor(handle, full.rotation) : 'move',
    onMove(s) {
      const moved = turn({ x: s.dx, y: s.dy }, -full.rotation), by = { x: moved.x / full.w, y: moved.y / full.h };
      if (!d) { setArea(moveArea(area, by.x, by.y)); return; }
      const ratio = mode.ratio ?? (s.shift ? (area.x1 - area.x0) / (area.y1 - area.y0) : null), next = pullArea(area, d, by, mode.ratio ? (mode.ratio * full.h) / full.w : ratio);
      // The edges of the picture are easy to reach again.
      if (!ratio && !s.loose) {
        if (next.x0 < near.x) next.x0 = 0;
        if (next.y0 < near.y) next.y0 = 0;
        if (next.x1 > 1 - near.x) next.x1 = 1;
        if (next.y1 > 1 - near.y) next.y1 = 1;
      }
      setArea(next);
    },
  });
}

/** Arrow keys move the cut by pixels of the project. */
export function nudgeCrop(d: Point): void {
  const mode = cropMode();
  if (!mode) return;
  const by = turn(d, -mode.full.rotation);
  setArea(moveArea(mode.area, by.x / mode.full.w, by.y / mode.full.h));
}
