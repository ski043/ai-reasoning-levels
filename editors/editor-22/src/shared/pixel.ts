// Per-pixel effects that a LUT cannot express. The exporter runs these on raw
// RGBA; src/web/engine/gl.ts implements the same maths in GLSL for the preview.
import type { Chroma } from './model.ts';
import { parseHex } from './color.ts';
import { clamp } from './time.ts';

export function chromaUv(r: number, g: number, b: number): [number, number] {
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [(b - y) / 1.8556, (r - y) / 1.5748];
}

export interface ChromaParams {
  u: number;
  v: number;
  /** Distance below which a pixel is fully removed. */
  near: number;
  /** Distance above which a pixel is kept. */
  far: number;
  spill: number;
  greenKey: boolean;
}

export function chromaParams(c: Chroma): ChromaParams {
  const [r, g, b] = parseHex(c.color);
  const [u, v] = chromaUv(r, g, b);
  const near = clamp(c.similarity, 0, 1) * 0.45;
  return {
    u,
    v,
    near,
    far: near + Math.max(0.004, clamp(c.smoothness, 0, 1) * 0.3),
    spill: clamp(c.spill, 0, 1),
    greenKey: g >= b,
  };
}

export function applyChroma(px: Uint8ClampedArray | Uint8Array, chroma: Chroma): void {
  const p = chromaParams(chroma);
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i] / 255;
    let g = px[i + 1] / 255;
    let b = px[i + 2] / 255;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const du = (b - y) / 1.8556 - p.u;
    const dv = (r - y) / 1.5748 - p.v;
    const d = Math.sqrt(du * du + dv * dv);
    const t = clamp((d - p.near) / (p.far - p.near), 0, 1);
    const alpha = t * t * (3 - 2 * t);
    if (p.spill > 0) {
      // Limit the keyed channel to the average of the other two.
      if (p.greenKey) {
        const limit = (r + b) / 2;
        if (g > limit) g -= (g - limit) * p.spill;
        px[i + 1] = Math.round(g * 255);
      } else {
        const limit = (r + g) / 2;
        if (b > limit) b -= (b - limit) * p.spill;
        px[i + 2] = Math.round(b * 255);
      }
    }
    if (alpha < 1) px[i + 3] = Math.round((px[i + 3] / 255) * alpha * 255);
  }
}

/** 3x3 unsharp mask. `amount` 0..1. */
export function applySharpen(px: Uint8ClampedArray | Uint8Array, w: number, h: number, amount: number): void {
  const k = clamp(amount, 0, 1) * 0.8;
  if (k <= 0) return;
  // A real copy: `slice()` on a Node Buffer would only give a view of `px`.
  const src = new Uint8Array(px);
  const stride = w * 4;
  for (let y = 0; y < h; y++) {
    const up = y > 0 ? -stride : 0;
    const down = y < h - 1 ? stride : 0;
    for (let x = 0; x < w; x++) {
      const i = y * stride + x * 4;
      const left = x > 0 ? -4 : 0;
      const right = x < w - 1 ? 4 : 0;
      for (let c = 0; c < 3; c++) {
        const j = i + c;
        const v = src[j] * (1 + 4 * k) - k * (src[j + up] + src[j + down] + src[j + left] + src[j + right]);
        px[j] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
      }
    }
  }
}
