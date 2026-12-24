import type { Level } from '../flow.ts';

/** What the parts that follow something have in common. */

export interface Box { x: number; y: number; w: number; h: number }

/** Where a thing is: the centre in pixels, the size compared to the first picture, and the turn in radians. */
export interface Spot { x: number; y: number; size: number; turn: number }

export interface Picture {
  number: number;
  width: number;
  height: number;
  levels: Level[];
  /** The two colour planes, half as large. */
  u: Uint8Array;
  v: Uint8Array;
}

/** Reads one value between the pixels. Beyond the edge the last ones go on. */
export function read({ w, h, v }: { w: number; h: number; v: Float32Array | Uint8Array }, x: number, y: number): number {
  x = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x;
  y = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y;
  const x0 = x | 0;
  const y0 = y | 0;
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * w + x0;
  return (v[i] * (1 - fx) + v[i + 1] * fx) * (1 - fy) + (v[i + w] * (1 - fx) + v[i + w + 1] * fx) * fy;
}

/** Widely spaced values come from a smaller copy, so nothing between them is missed. `k` is its size. */
export function copyFor(picture: Picture, step: number): { level: Level; k: number } {
  const l = Math.min(picture.levels.length - 1, Math.max(0, Math.round(Math.log2(Math.max(1, step)) - 0.2)));
  return { level: picture.levels[l], k: 1 / (1 << l) };
}

/**
 * Movement in x and y, size and turn of the whole, and how far its middle moves against its edge.
 * The last two are seen when a head or a car turns to the side.
 */
export const WAYS = 6;
/** How far a place lies in front of the edge of something round. */
export const front = (u: number, v: number): number => Math.max(0, 1 - u * u - v * v);

/** Inverse of a square matrix, or null if it has none worth using. */
export function invert(m: Float64Array, n: number): Float64Array | null {
  const a = Float64Array.from(m);
  const out = Float64Array.from({ length: n * n }, (_, i) => (i % (n + 1) === 0 ? 1 : 0));
  for (let c = 0; c < n; c++) {
    let row = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r * n + c]) > Math.abs(a[row * n + c])) row = r;
    if (!(Math.abs(a[row * n + c]) > 1e-6 * m[c * (n + 1)])) return null;
    for (let k = 0; k < n; k++) {
      [a[c * n + k], a[row * n + k]] = [a[row * n + k], a[c * n + k]];
      [out[c * n + k], out[row * n + k]] = [out[row * n + k], out[c * n + k]];
    }
    const d = a[c * n + c];
    for (let k = 0; k < n; k++) { a[c * n + k] /= d; out[c * n + k] /= d; }
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r * n + c];
      for (let k = 0; k < n; k++) { a[r * n + k] -= f * a[c * n + k]; out[r * n + k] -= f * out[c * n + k]; }
    }
  }
  return out;
}
