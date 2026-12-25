// Numbers that both compositors must compute in exactly the same way: the WebGL one in
// the browser and the CPU one on the server (server/render imports this file too).
// No DOM and no Node APIs here.
import type { MediaLayer } from '../../../../shared/plan.ts';

export interface Basis {
  cos: number;
  sin: number;
  /** edges are not axis aligned: they are antialiased */
  skew: boolean;
}

export function rotationBasis(degrees: number): Basis {
  const a = (degrees * Math.PI) / 180;
  let cos = Math.cos(a);
  let sin = Math.sin(a);
  if (Math.abs(cos) < 1e-6) { cos = 0; sin = sin < 0 ? -1 : 1; }
  if (Math.abs(sin) < 1e-6) { sin = 0; cos = cos < 0 ? -1 : 1; }
  return { cos, sin, skew: cos !== 0 && sin !== 0 };
}

export function isMasked(l: Pick<MediaLayer, 'cornerRadius' | 'ellipse' | 'feather'>): boolean {
  return l.cornerRadius > 0 || l.ellipse || l.feather > 0;
}

/** integer pixel range [x0, x1) x [y0, y1) */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** pixels of a W x H frame that a rotated rectangle (grown by `grow`) can touch */
export function layerBox(cx: number, cy: number, w: number, h: number, basis: Basis, W: number, H: number, grow: number): Box {
  const ex = Math.abs((w / 2) * basis.cos) + Math.abs((h / 2) * basis.sin) + grow;
  const ey = Math.abs((w / 2) * basis.sin) + Math.abs((h / 2) * basis.cos) + grow;
  return {
    x0: Math.max(0, Math.floor(cx - ex)),
    y0: Math.max(0, Math.floor(cy - ey)),
    x1: Math.min(W, Math.ceil(cx + ex)),
    y1: Math.min(H, Math.ceil(cy + ey)),
  };
}

/**
 * Mapping from the layer's lu/lv (0..1) to texel coordinates of a picture:
 * tx = lu * ax + bx, clamped to [minX, maxX] (the crop), and the same for y.
 */
export interface SourceMap {
  ax: number; bx: number; ay: number; by: number;
  minX: number; maxX: number; minY: number; maxY: number;
}

export function sourceMap(
  src: { x: number; y: number; w: number; h: number },
  region: { x: number; y: number; w: number; h: number },
  width: number,
  height: number,
): SourceMap {
  const fullW = width / region.w;
  const fullH = height / region.h;
  const axis = (s: number, len: number, r: number, full: number, size: number) => {
    const a = len * full;
    const b = (s - r) * full - 0.5;
    let min = Math.max(0, (s - r) * full);
    let max = Math.min(size - 1, (s + len - r) * full - 1);
    if (min > max) min = max = Math.min(size - 1, Math.max(0, (min + max) / 2));
    return [a, b, min, max];
  };
  const [ax, bx, minX, maxX] = axis(src.x, src.w, region.x, fullW, width);
  const [ay, by, minY, maxY] = axis(src.y, src.h, region.y, fullH, height);
  return { ax, bx, ay, by, minX, maxX, minY, maxY };
}

export interface BlurPlan {
  /** number of 2x2 box reductions before the gaussian */
  levels: number;
  /** sigma of the gaussian on the reduced picture */
  sigma: number;
  radius: number;
  /** weights[i] is the weight of offset +-i; the two sided sum is 1 */
  weights: number[];
}

export const MAX_BLUR_RADIUS = 16;

/** how a gaussian of `sigma` source pixels is computed; null when it would not show */
export function blurPlan(sigma: number, width: number, height: number): BlurPlan | null {
  if (!(sigma >= 0.25)) return null;
  const short = Math.max(1, Math.min(width, height));
  let levels = 0;
  while (sigma / 2 ** levels > 3 && 2 ** (levels + 1) <= short) levels++;
  if (levels === 0 && sigma > 1.5 && short >= 2) levels = 1;
  const f = 2 ** levels;
  // the box reductions and the bilinear enlargement blur a little themselves
  const own = levels ? (f * f - 1) / 12 + (f * f) / 6 : 0;
  const reduced = Math.min(6, Math.max(0.3, Math.sqrt(Math.max(0, sigma * sigma - own)) / f));
  const radius = Math.min(MAX_BLUR_RADIUS, Math.max(1, Math.ceil(reduced * 2.6)));
  const weights: number[] = [];
  let sum = 0;
  for (let i = 0; i <= radius; i++) {
    const w = Math.exp(-(i * i) / (2 * reduced * reduced));
    weights.push(w);
    sum += i ? 2 * w : w;
  }
  return { levels, sigma: reduced, radius, weights: weights.map((w) => w / sum) };
}

/** size after `levels` halvings */
export function reducedSize(size: number, levels: number): number {
  let n = size;
  for (let i = 0; i < levels; i++) n = (n + 1) >> 1;
  return n;
}

/**
 * The horizontal box blur of the whip transition as two passes (k taps, then m taps k
 * apart), which together are one box of k * m pixels.
 */
export function whipBox(p: number, width: number): { k: number; m: number } | null {
  const n = Math.round((1 - Math.abs(2 * p - 1)) * 0.12 * width);
  if (n <= 1) return null;
  const k = Math.max(1, Math.round(Math.sqrt(n)));
  const m = Math.max(1, Math.round(n / k));
  return { k, m };
}

export function easeInOutCubic(p: number): number {
  return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
}

/** shadow softness in pixels: a hard shadow still gets one pixel of antialiasing */
export function shadowSoftness(blur: number): number {
  return Math.max(0.5, blur);
}

export const BLEND_INDEX: Record<string, number> = {
  normal: 0, multiply: 1, screen: 2, overlay: 3, add: 4, darken: 5, lighten: 6, difference: 7, softlight: 8,
};

export const TRANSITION_INDEX: Record<string, number> = {
  dissolve: 0, fadeBlack: 1, fadeWhite: 2, wipeLeft: 3, wipeRight: 4, wipeUp: 5, wipeDown: 6,
  slideLeft: 7, slideRight: 8, slideUp: 9, slideDown: 10, zoom: 11, circle: 12, blur: 13, spin: 14,
  whip: 15, glitch: 16,
};
