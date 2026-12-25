// Pictures as the CPU compositor sees them (premultiplied RGBA bytes) and the source blur.
import { blurPlan } from '../../../web/src/engine/gl/geometry.ts';
import type { BlurPlan } from '../../../web/src/engine/gl/geometry.ts';

export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Picture {
  /** premultiplied RGBA, row by row */
  data: Uint8Array;
  width: number;
  height: number;
  /** the part of the source picture these pixels show, as fractions of it */
  region: Region;
  /** every pixel counts as fully opaque (the alpha bytes are ignored) */
  opaque: boolean;
  /** the colour grade was already applied by the decoder */
  graded: boolean;
  /** changes whenever the pixels change; used to reuse blurred versions */
  id: number;
}

export const FULL: Region = { x: 0, y: 0, w: 1, h: 1 };

let serial = 0;
export function nextPictureId(): number {
  return ++serial;
}

/** straight RGBA to premultiplied, in place */
export function premultiply(data: Uint8Array): void {
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 255) continue;
    let t = data[i] * a + 128;
    data[i] = (t + (t >> 8)) >> 8;
    t = data[i + 1] * a + 128;
    data[i + 1] = (t + (t >> 8)) >> 8;
    t = data[i + 2] * a + 128;
    data[i + 2] = (t + (t >> 8)) >> 8;
  }
}

/**
 * Halves a picture (rounding the size up). Past the edge the last row or column is
 * repeated, or counts as transparent when `zero`.
 */
function halve(src: Uint8Array, w: number, h: number, zero: boolean): { data: Uint8Array; w: number; h: number } {
  const nw = (w + 1) >> 1;
  const nh = (h + 1) >> 1;
  const out = new Uint8Array(nw * nh * 4);
  const inner = w >> 1;
  for (let y = 0; y < nh; y++) {
    const r0 = 2 * y * w * 4;
    const odd = 2 * y + 1 >= h;
    const r1 = odd ? r0 : r0 + w * 4;
    const k1 = odd && zero ? 0 : 1;
    let o = y * nw * 4;
    let x = 0;
    for (; x < inner; x++) {
      const i = x * 8;
      out[o++] = (src[r0 + i] + src[r0 + i + 4] + k1 * (src[r1 + i] + src[r1 + i + 4]) + 2) >> 2;
      out[o++] = (src[r0 + i + 1] + src[r0 + i + 5] + k1 * (src[r1 + i + 1] + src[r1 + i + 5]) + 2) >> 2;
      out[o++] = (src[r0 + i + 2] + src[r0 + i + 6] + k1 * (src[r1 + i + 2] + src[r1 + i + 6]) + 2) >> 2;
      out[o++] = (src[r0 + i + 3] + src[r0 + i + 7] + k1 * (src[r1 + i + 3] + src[r1 + i + 7]) + 2) >> 2;
    }
    if (x < nw) {
      const i = x * 8;
      const kx = zero ? 1 : 2;
      for (let c = 0; c < 4; c++) out[o++] = (kx * (src[r0 + i + c] + k1 * src[r1 + i + c]) + 2) >> 2;
    }
  }
  return { data: out, w: nw, h: nh };
}

/** one direction of the gaussian: `len` pixels per line, `step` bytes between them */
function pass(src: Uint8Array, out: Uint8Array, lines: number, len: number, step: number, lineStep: number, plan: BlurPlan, zero: boolean): void {
  const radius = plan.radius;
  const w = Float64Array.from(plan.weights);
  const pad = new Uint8Array((len + 2 * radius) * 4);
  for (let line = 0; line < lines; line++) {
    const base = line * lineStep;
    for (let i = -radius; i < len + radius; i++) {
      const o = (i + radius) * 4;
      if (zero && (i < 0 || i >= len)) {
        pad[o] = pad[o + 1] = pad[o + 2] = pad[o + 3] = 0;
        continue;
      }
      const s = base + (i < 0 ? 0 : i >= len ? len - 1 : i) * step;
      pad[o] = src[s];
      pad[o + 1] = src[s + 1];
      pad[o + 2] = src[s + 2];
      pad[o + 3] = src[s + 3];
    }
    for (let i = 0; i < len; i++) {
      const c = (i + radius) * 4;
      const d = base + i * step;
      let r = w[0] * pad[c], g = w[0] * pad[c + 1], b = w[0] * pad[c + 2], a = w[0] * pad[c + 3];
      for (let k = 1, lo = c - 4, hi = c + 4; k <= radius; k++, lo -= 4, hi += 4) {
        const f = w[k];
        r += f * (pad[lo] + pad[hi]);
        g += f * (pad[lo + 1] + pad[hi + 1]);
        b += f * (pad[lo + 2] + pad[hi + 2]);
        a += f * (pad[lo + 3] + pad[hi + 3]);
      }
      out[d] = r + 0.5;
      out[d + 1] = g + 0.5;
      out[d + 2] = b + 0.5;
      out[d + 3] = a + 0.5;
    }
  }
}

/**
 * The picture blurred with `sigma` of its own pixels, possibly at a lower resolution
 * (`region` grows accordingly, so sampling it needs no special case). With `zero` the
 * surroundings count as transparent, otherwise the edges are clamped.
 */
export function blurPicture(pic: Picture, sigma: number, zero: boolean): Picture {
  const plan = blurPlan(sigma, pic.width, pic.height);
  if (!plan) return pic;
  let data = pic.data;
  let w = pic.width;
  let h = pic.height;
  if (pic.opaque && w * h * 4 === data.length) {
    // alpha bytes of opaque pictures are not guaranteed: make them solid once
    data = Uint8Array.from(data);
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
  }
  for (let i = 0; i < plan.levels; i++) ({ data, w, h } = halve(data, w, h, zero));
  const mid = new Uint8Array(w * h * 4);
  pass(data, mid, h, w, 4, w * 4, plan, zero);
  const out = new Uint8Array(w * h * 4);
  pass(mid, out, w, h, w * 4, 4, plan, zero);
  const f = 2 ** plan.levels;
  return {
    data: out,
    width: w,
    height: h,
    region: {
      x: pic.region.x,
      y: pic.region.y,
      w: (pic.region.w * w * f) / pic.width,
      h: (pic.region.h * h * f) / pic.height,
    },
    opaque: pic.opaque,
    graded: pic.graded,
    id: nextPictureId(),
  };
}
