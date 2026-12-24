// The grips around a selected item: which there are, where they are on the stage, and which one the pointer is on.
import { distance, fromLocal, toLocal, wrapAngle, type Box, type Point } from './geometry';

export type Corner = 'nw' | 'ne' | 'se' | 'sw';
export type Side = 'n' | 'e' | 's' | 'w';
export type HandleId = Corner | Side | 'rotate' | 'feather';
/** Direction of a grip from the middle, in the box's own axes. */
export const DIRECTION: Record<Corner | Side, Point> = {
  nw: { x: -1, y: -1 }, n: { x: 0, y: -1 }, ne: { x: 1, y: -1 }, e: { x: 1, y: 0 }, se: { x: 1, y: 1 }, s: { x: 0, y: 1 }, sw: { x: -1, y: 1 }, w: { x: -1, y: 0 },
};
export const isCorner = (h: HandleId): h is Corner => h.length === 2;
export const isSide = (h: HandleId): h is Side => h.length === 1;

export interface Handle { id: HandleId; at: Point }

const CORNERS: Corner[] = ['nw', 'ne', 'se', 'sw'];
export const ALL_SIDES: Side[] = ['n', 'e', 's', 'w'];

/** Distance of the round grip for turning from the box. */
const STEM = 22;
/** Below this the grips move away from the box, so there is still something to take hold of between them. */
const ROOMY = 30;
const HIT = 9;
/** Just outside the corners an item can be turned, too. */
const TURN_ZONE = 24;

export interface HandleSet {
  /** The box on the stage, a little larger for tiny items. */
  frame: Box;
  handles: Handle[];
  /** The corners also turn the item, from outside. */
  turns: boolean;
}

export interface HandleOptions { sides: Side[]; turns: boolean; /** Width of the feather in stage pixels; missing: no grip for it. */ feather?: number }

/** `stage` is the visible area: a grip for turning that would lie outside of it goes to the other side or into the box. */
export function handlesOf(box: Box, stage: { w: number; h: number }, o: HandleOptions): HandleSet {
  const frame: Box = { ...box, w: Math.max(box.w, ROOMY), h: Math.max(box.h, ROOMY) };
  const at = (x: number, y: number) => fromLocal(frame, { x, y }), hw = frame.w / 2, hh = frame.h / 2;
  const handles: Handle[] = CORNERS.map((id) => ({ id, at: at(DIRECTION[id].x * hw, DIRECTION[id].y * hh) }));
  for (const id of o.sides) handles.push({ id, at: at(DIRECTION[id].x * hw, DIRECTION[id].y * hh) });
  if (o.feather !== undefined) handles.push({ id: 'feather', at: at(0, hh + STEM + o.feather) });
  if (o.turns) {
    const inside = (p: Point) => p.x > 10 && p.y > 10 && p.x < stage.w - 10 && p.y < stage.h - 10;
    const places = [at(0, -hh - STEM), ...(o.feather === undefined ? [at(0, hh + STEM)] : [])];
    const found = places.find(inside) ?? insideTop(frame, stage);
    if (found) handles.push({ id: 'rotate', at: found });
  }
  return { frame, handles, turns: o.turns };
}

/** For items that fill the stage: just inside the visible part of the upper edge. */
function insideTop(frame: Box, stage: { w: number; h: number }): Point | null {
  for (let y = -frame.h / 2 + STEM + 6; y < 0; y += 8) {
    const p = fromLocal(frame, { x: 0, y });
    if (p.x > 14 && p.x < stage.w - 14 && p.y > 14 && p.y < stage.h - 14) return p;
  }
  return null;
}

export function handleAt(set: HandleSet, p: Point): HandleId | null {
  let best: HandleId | null = null, near = HIT + 0.01;
  // Corners win over sides where they are close together.
  for (const h of set.handles) {
    const d = distance(h.at, p) - (isCorner(h.id) ? 2 : 0);
    if (d < near) { near = d; best = h.id; }
  }
  if (best || !set.turns) return best;
  const q = toLocal(set.frame, p), outside = Math.abs(q.x) > set.frame.w / 2 || Math.abs(q.y) > set.frame.h / 2;
  return outside && set.handles.some((h) => isCorner(h.id) && distance(h.at, p) < TURN_ZONE) ? 'rotate' : null;
}

const turnIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g id="a"><path d="M18.5 12a6.5 6.5 0 1 1-2-4.7"/><path d="M17.5 3.8v4h-4"/></g></svg>`;
const drawn = (stroke: string, width: number) => turnIcon.replace('<g id="a">', `<g stroke="${stroke}" stroke-width="${width}">`);
/** Dark with a light rim, like the system's own pointers. */
export const TURN_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(drawn('#fff', 4.5).replace('</svg>', drawn('#000', 1.8).replace(/^<svg[^>]*>/, '')))}") 12 12, grab`;

/** Pointer for a grip, following the turn of the box. */
export function cursorFor(h: HandleId, rotation: number): string {
  if (h === 'rotate') return TURN_CURSOR;
  if (h === 'feather') return 'ns-resize';
  const d = DIRECTION[h], angle = wrapAngle((Math.atan2(d.y, d.x) * 180) / Math.PI + rotation);
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(((angle + 360) % 180) / 45) % 4];
}
