// 2D transforms as canvas uses them: [a, b, c, d, e, f].
export type Matrix = readonly [number, number, number, number, number, number];
export interface Rect { x: number; y: number; w: number; h: number }

/** First `n`, then `m`. */
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Moves to x, y, then turns clockwise, then stretches. */
export function place(x: number, y: number, degrees = 0, sx = 1, sy = 1): Matrix {
  const a = (degrees * Math.PI) / 180, c = degrees ? Math.cos(a) : 1, s = degrees ? Math.sin(a) : 0;
  return [c * sx, s * sx, -s * sy, c * sy, x, y];
}

/** Neither turned nor mirrored. A half turn has no slant either, but a negative size. */
export const isUpright = (m: Matrix) => Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && m[0] > 0 && m[3] > 0;

/** Upright box around a transformed rectangle. */
export function boundsOf(m: Matrix, r: Rect): Rect {
  const xs: number[] = [], ys: number[] = [];
  for (const [x, y] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) {
    xs.push(m[0] * x + m[2] * y + m[4]); ys.push(m[1] * x + m[3] * y + m[5]);
  }
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by });

/** Whole pixels that cover `r`, cut off at `limit`. null when nothing is left. */
export function pixelRect(r: Rect, limit: Rect): Rect | null {
  const x = Math.floor(Math.max(r.x, limit.x) + 1e-6), y = Math.floor(Math.max(r.y, limit.y) + 1e-6);
  const x1 = Math.ceil(Math.min(r.x + r.w, limit.x + limit.w) - 1e-6), y1 = Math.ceil(Math.min(r.y + r.h, limit.y + limit.h) - 1e-6);
  return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
}
