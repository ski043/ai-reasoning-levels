// Boxes in the picture and what can be done with them. Pure maths; every function works in any unit of length.
export interface Point { x: number; y: number }
/** A box around its centre, turned clockwise by `rotation` degrees. */
export interface Box { cx: number; cy: number; w: number; h: number; rotation: number }
export interface Bounds { x0: number; y0: number; x1: number; y1: number }

/** Turns a point around 0, 0, clockwise on screen. */
export function turn(p: Point, degrees: number): Point {
  if (!degrees) return p;
  const a = (degrees * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}
/** From the surroundings into the box's own axes, measured from its centre, and back. */
export const toLocal = (b: Box, p: Point): Point => turn({ x: p.x - b.cx, y: p.y - b.cy }, -b.rotation);
export const fromLocal = (b: Box, p: Point): Point => { const q = turn(p, b.rotation); return { x: q.x + b.cx, y: q.y + b.cy }; };

export function contains(b: Box, p: Point, pad = 0): boolean {
  const q = toLocal(b, p);
  return Math.abs(q.x) <= b.w / 2 + pad && Math.abs(q.y) <= b.h / 2 + pad;
}
export const growBox = (b: Box, x: number, y = x): Box => ({ ...b, w: b.w + 2 * x, h: b.h + 2 * y });

export const cornersOf = (b: Box): Point[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => fromLocal(b, { x: (x * b.w) / 2, y: (y * b.h) / 2 }));

/** Upright box around boxes. */
export function boundsOf(boxes: Box[]): Bounds {
  const points = boxes.flatMap(cornersOf), xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
export const boxOf = (b: Bounds): Box => ({ cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, w: b.x1 - b.x0, h: b.y1 - b.y0, rotation: 0 });

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
/** Direction from `a` to `b` in degrees, clockwise from the right. */
export const angleTo = (a: Point, b: Point): number => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
/** The same direction as an angle above -180 and up to 180. */
export const wrapAngle = (degrees: number): number => { const a = ((degrees % 360) + 360) % 360; return a > 180 ? a - 360 : a; };
/** Few decimals keep the project readable; one part in a million is far less than a pixel, also after many small steps. */
export const tidy = (v: number): number => Math.round(v * 1e6) / 1e6;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** A box pulled at a grip: `d` is the grip's direction, `by` the pull in the box's own axes. Each side moves on its own. */
export function stretched(b: Box, d: Point, by: Point, centred: boolean, least: number): Box {
  const k = centred ? 2 : 1, w = d.x ? Math.max(least, b.w + d.x * by.x * k) : b.w, h = d.y ? Math.max(least, b.h + d.y * by.y * k) : b.h;
  const at = fromLocal(b, centred ? { x: 0, y: 0 } : { x: (d.x * (w - b.w)) / 2, y: (d.y * (h - b.h)) / 2 });
  return { cx: at.x, cy: at.y, w, h, rotation: b.rotation };
}
/** How much larger a box gets when a corner is pulled and the shape is kept. */
export function pulledFactor(b: Box, d: Point, by: Point, centred: boolean): number {
  const k = centred ? 0.5 : 1, x = d.x * b.w * k, y = d.y * b.h * k, long = x * x + y * y;
  return long ? ((x + by.x) * x + (y + by.y) * y) / long : 1;
}
