// Draws everything that lies over the picture on the stage: outlines, grips, guide lines, the path of a moving item,
// the cut, the mask and the text cursor.
import { player } from '../engine/player';
import { getProject, useEditor } from '../state/store';
import type { Overlay, Title } from '@shared/types';
import { isSticker } from '../edit/titles';
import { areaBox } from './crop';
import { colors } from './colors';
import { FEATHER_REACH } from './drags';
import { boundsOf, boxOf, cornersOf, fromLocal, turn, type Box, type Point } from './geometry';
import { ALL_SIDES, handlesOf, isCorner, isSide, type HandleSet, type Side } from './handles';
import { paintGuides } from './guides';
import { live } from './live';
import { pathOf } from './path';
import { isSized, primaryNow, seenNow, selectedNow, timeNow, type Seen } from './seen';
import { caretBox, textMarks } from './text';
import { boxOnStage, maskBox, pictureRect, toStage, viewer, type CropState, type PictureRect } from './view';

type C2D = CanvasRenderingContext2D;
const THIN = 1, FIRM = 1.5, HALO = 1;

/** Light line on a dark one, so it shows on any picture. */
function line(c: C2D, width: number, trace: () => void, color = colors().ink, alpha = 1): void {
  c.beginPath();
  trace();
  c.globalAlpha = alpha;
  c.strokeStyle = colors().shade;
  c.lineWidth = width + 2 * HALO;
  c.stroke();
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
  c.globalAlpha = 1;
}
const outline = (c: C2D, b: Box): void => { cornersOf(b).forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath(); };

const GRIP = 9, PILL = { long: 14, short: 5 };
function at(c: C2D, p: Point, rotation: number, draw: () => void): void {
  c.save();
  c.translate(p.x, p.y);
  c.rotate((rotation * Math.PI) / 180);
  c.beginPath();
  draw();
  c.fillStyle = colors().ink;
  c.strokeStyle = colors().shade;
  c.lineWidth = 2 * HALO;
  c.stroke();
  c.fill();
  c.restore();
}

function paintHandles(c: C2D, set: HandleSet): void {
  const { frame } = set, turnGrip = set.handles.find((h) => h.id === 'rotate'), feather = set.handles.find((h) => h.id === 'feather');
  for (const h of [turnGrip, feather]) {
    if (!h) continue;
    // A short line ties the grip to its box.
    const local = turn({ x: h.at.x - frame.cx, y: h.at.y - frame.cy }, -frame.rotation), side = fromLocal(frame, { x: local.x, y: (Math.sign(local.y) * frame.h) / 2 });
    if (Math.abs(local.y) > frame.h / 2) line(c, THIN, () => { c.moveTo(side.x, side.y); c.lineTo(h.at.x, h.at.y); });
    if (h === turnGrip) at(c, h.at, 0, () => c.arc(0, 0, 5, 0, 2 * Math.PI));
    else at(c, h.at, frame.rotation + 45, () => c.rect(-4, -4, 8, 8));
  }
  for (const h of set.handles) if (isSide(h.id)) { const up = h.id === 'e' || h.id === 'w', w = up ? PILL.short : PILL.long, l = up ? PILL.long : PILL.short; at(c, h.at, frame.rotation, () => c.roundRect(-w / 2, -l / 2, w, l, 2.5)); }
  for (const h of set.handles) if (isCorner(h.id)) at(c, h.at, frame.rotation, () => c.rect(-GRIP / 2, -GRIP / 2, GRIP, GRIP));
}

// ---------------------------------------------------------------- which grips there are

/** The sides of a title say where its lines wrap. A sticker has nothing to wrap. */
const sidesOf = (x: Seen): Side[] => (x.kind === 'title' ? (isSticker(x.item as Title) ? [] : ['e', 'w']) : isSized(x) ? ALL_SIDES : []);

/** The grips on the stage right now, for drawing and for the pointer. */
export function handlesNow(): { set: HandleSet; items: Seen[]; mask: Seen | null } | null {
  const { mode, area, maskOf } = viewer(), rect = pictureRect();
  if (mode.type !== 'select' || player.state.playing) return null;
  const selected = selectedNow();
  if (!selected.length) return null;
  const masked = selected.length === 1 && maskOf === selected[0].id && (selected[0].item as Overlay).mask ? selected[0] : null;
  if (masked) {
    const m = (masked.item as Overlay).mask!, box = boxOnStage(rect, maskBox(masked.box, m)), feather = m.feather * FEATHER_REACH;
    if (m.type !== 'linear') return { items: selected, mask: masked, set: handlesOf(box, area, { sides: ALL_SIDES, turns: true, feather }) };
    // Only a line: it can be moved, turned and softened.
    const set = handlesOf({ ...box, w: LINE, h: 0 }, area, { sides: [], turns: true, feather });
    return { items: selected, mask: masked, set: { ...set, turns: false, handles: set.handles.filter((h) => !isCorner(h.id)) } };
  }
  const one = selected.length === 1 ? selected[0] : null, box = one ? one.box : boxOf(boundsOf(selected.map((x) => x.box)));
  return { items: selected, mask: null, set: handlesOf(boxOnStage(rect, box), area, { sides: one ? sidesOf(one) : [], turns: true }) };
}
const LINE = 80;

// ---------------------------------------------------------------- parts

function paintSelection(c: C2D, r: PictureRect): void {
  const hovered = live.hover && !viewer().dragging ? seenNow().find((x) => x.id === live.hover) : undefined, now = handlesNow();
  if (hovered && !now?.items.some((x) => x.id === hovered.id)) line(c, THIN, () => outline(c, boxOnStage(r, hovered.box)), undefined, 0.75);
  if (!now) return;
  if (now.mask) { paintMask(c, r, now.mask, now.set); return; }
  if (now.items.length > 1) for (const x of now.items) line(c, THIN, () => outline(c, boxOnStage(r, x.box)), undefined, 0.7);
  const primary = primaryNow(), path = primary && pathOf(primary);
  line(c, FIRM, () => outline(c, now.items.length === 1 ? boxOnStage(r, now.items[0].box) : now.set.frame));
  if (path && primary) paintPath(c, r, path, primary);
  if (!viewer().dragging) paintHandles(c, now.set);
}

function paintPath(c: C2D, r: PictureRect, path: NonNullable<ReturnType<typeof pathOf>>, x: Seen): void {
  if (path.points.length > 1) line(c, THIN, () => path.way.forEach((q, i) => { const s = toStage(r, q); if (i) c.lineTo(s.x, s.y); else c.moveTo(s.x, s.y); }), undefined, 0.9);
  const now = timeNow() - x.item.start;
  for (const q of path.points) {
    const here = Math.abs(q.t - now) < 1e-3;
    c.save();
    at(c, toStage(r, q.at), 45, () => c.rect(-4, -4, 8, 8));
    if (here) { const s = toStage(r, q.at); c.translate(s.x, s.y); c.rotate(Math.PI / 4); c.fillStyle = colors().signal; c.fillRect(-3.5, -3.5, 7, 7); }
    c.restore();
  }
}

function paintMask(c: C2D, r: PictureRect, x: Seen, set: HandleSet): void {
  const mask = (x.item as Overlay).mask!, item = boxOnStage(r, x.box), box = boxOnStage(r, maskBox(x.box, mask));
  line(c, THIN, () => outline(c, item), undefined, 0.45);
  if (mask.type === 'linear') {
    const far = item.w + item.h, half = (mask.feather * Math.max(item.w, item.h)) / 2;
    const along = (y: number) => { const a = fromLocal(box, { x: -far, y }), b = fromLocal(box, { x: far, y }); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); };
    line(c, FIRM, () => along(0));
    if (half > 1) { c.setLineDash([4, 4]); line(c, THIN, () => { along(-half); along(half); }, undefined, 0.7); c.setLineDash([]); }
    if (!viewer().dragging) { paintHandles(c, set); at(c, { x: box.cx, y: box.cy }, box.rotation, () => c.rect(-GRIP / 2, -GRIP / 2, GRIP, GRIP)); }
    return;
  }
  // The straight box carries the grips, the round line inside it is what is really cut.
  line(c, mask.type === 'rect' ? FIRM : THIN, () => outline(c, box), undefined, mask.type === 'rect' ? 1 : 0.6);
  if (mask.type === 'ellipse') line(c, FIRM, () => c.ellipse(box.cx, box.cy, box.w / 2, box.h / 2, (box.rotation * Math.PI) / 180, 0, 2 * Math.PI));
  if (!viewer().dragging) paintHandles(c, set);
}

function paintCrop(c: C2D, r: PictureRect, mode: CropState, size: { w: number; h: number }): void {
  const full = boxOnStage(r, mode.full), area = boxOnStage(r, areaBox(mode));
  c.beginPath();
  outline(c, full);
  outline(c, area);
  c.fillStyle = colors().scrim;
  c.fill('evenodd');
  line(c, THIN, () => outline(c, full), undefined, 0.5);
  if (viewer().dragging) {
    const third = (t: number, up: boolean) => { const a = fromLocal(area, up ? { x: t * area.w, y: -area.h / 2 } : { x: -area.w / 2, y: t * area.h }), b = fromLocal(area, up ? { x: t * area.w, y: area.h / 2 } : { x: area.w / 2, y: t * area.h }); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); };
    line(c, THIN, () => { for (const t of [-1 / 6, 1 / 6]) { third(t, true); third(t, false); } }, undefined, 0.6);
  }
  line(c, FIRM, () => outline(c, area));
  paintHandles(c, cropHandles(mode, size));
}
export const cropHandles = (mode: CropState, size: { w: number; h: number }): HandleSet => handlesOf(boxOnStage(pictureRect(), areaBox(mode)), size, { sides: ALL_SIDES, turns: false });

function paintText(c: C2D, r: PictureRect): void {
  const marks = textMarks();
  if (!marks) return;
  const { box, scale } = marks, frame = boxOnStage(r, box);
  if (!marks.empty) line(c, THIN, () => outline(c, frame), undefined, 0.8);
  c.save();
  c.translate(frame.cx, frame.cy);
  c.rotate((box.rotation * Math.PI) / 180);
  c.scale(scale * r.k, scale * r.k);
  c.fillStyle = colors().signal;
  c.globalAlpha = 0.4;
  for (const b of marks.selected) c.fillRect(b.x, b.y, b.w, b.h);
  c.globalAlpha = 1;
  // Words that an input method is still working on.
  for (const b of marks.composing) c.fillRect(b.x, b.y + b.h - 2 / (scale * r.k), b.w, 2 / (scale * r.k));
  const caret = caretBox();
  if (caret) {
    const hair = 1 / (scale * r.k), w = 2 * hair;
    c.fillStyle = colors().shade;
    c.fillRect(caret.x - w / 2 - hair / 2, caret.top - hair / 2, w + hair, caret.bottom - caret.top + hair);
    c.fillStyle = colors().signal;
    c.fillRect(caret.x - w / 2, caret.top, w, caret.bottom - caret.top);
  }
  c.restore();
}

function paintSnapping(c: C2D, r: PictureRect, hair: number): void {
  const crisp = (v: number) => (Math.round(v / hair) + 0.5) * hair;
  c.strokeStyle = colors().signal;
  c.lineWidth = hair < 1 ? 2 * hair : 1;
  for (const g of live.guides) {
    const s = toStage(r, { x: g.at, y: g.at });
    c.beginPath();
    if (g.axis === 'x') { const x = Math.min(crisp(s.x), r.x + r.w - hair / 2); c.moveTo(x, r.y); c.lineTo(x, r.y + r.h); }
    else { const y = Math.min(crisp(s.y), r.y + r.h - hair / 2); c.moveTo(r.x, y); c.lineTo(r.x + r.w, y); }
    c.stroke();
  }
}

/** Where something dragged from the library would go. */
function paintDrop(c: C2D, r: PictureRect): void {
  const { drop } = live;
  if (!drop) return;
  c.strokeStyle = colors().signal;
  c.lineWidth = 2;
  c.beginPath();
  if (drop.box) outline(c, boxOnStage(r, drop.box));
  else if (drop.at) { const s = toStage(r, drop.at); c.moveTo(s.x - 9, s.y); c.lineTo(s.x + 9, s.y); c.moveTo(s.x, s.y - 9); c.lineTo(s.x, s.y + 9); }
  c.stroke();
}

/** Everything over the picture. `c` is ready for drawing in stage pixels and empty. */
export function paintStage(c: C2D): void {
  const p = getProject(), { mode, area, dpr, full } = viewer();
  // The whole screen is for looking, not for editing.
  if (!p || full || useEditor.getState().status === 'error') return;
  const r = pictureRect(p), hair = 1 / dpr;
  if (mode.type !== 'crop' && mode.type !== 'pick') paintGuides(c, r, p, hair);
  if (mode.type === 'crop') paintCrop(c, r, mode, area);
  if (mode.type === 'text') paintText(c, r);
  if (mode.type === 'select') paintSelection(c, r);
  if (live.wrap) { c.setLineDash([4, 4]); line(c, THIN, () => outline(c, boxOnStage(r, live.wrap!)), undefined, 0.9); c.setLineDash([]); }
  paintSnapping(c, r, hair);
  paintDrop(c, r);
}
