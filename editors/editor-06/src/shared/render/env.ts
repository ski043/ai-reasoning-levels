// What the compositor needs from its surroundings. The browser and the server each provide one RenderEnv.
import type { ChromaKey } from '../types';
import type { FrameRequest, MediaLookup } from '../timing';

export type Ctx2D = CanvasRenderingContext2D;

export interface Surface { ctx: Ctx2D; image: CanvasImageSource; width: number; height: number }

/** A picture of any resolution; it always stands for the whole media frame. */
export interface Picture { image: CanvasImageSource; width: number; height: number }

/** size^3 rgb triples, red fastest, size at most 33. `key` identifies the content for caching. */
export interface Lut { size: number; data: Uint8Array; key: string }

/** 256 bytes for red, then green, then blue. `key` identifies the content for caching. */
export interface Curve { data: Uint8Array; key: string }

/** Per-pixel work canvas cannot do, applied in this order. Offsets are in pixels of the picture. */
export interface PixelFx {
  /** Red is taken from x-dx, y-dy, blue from x+dx, y+dy. */
  split?: { dx: number; dy: number };
  chroma?: ChromaKey;
  lut?: Lut;
  /** Unsharp mask against the four neighbours `radius` pixels away. */
  sharpen?: { amount: number; radius: number };
  curve?: Curve;
}

export interface RenderEnv {
  media: MediaLookup;
  /** While something is dragged in the preview: colours may be a little less exact, so that they are worked out in time. */
  draft?: boolean;
  /** Synchronous; null = not there yet, nothing is drawn for it. */
  picture(req: FrameRequest): Picture | null;
  /** Cleared, with a default context state. Give it back with release(). */
  surface(w: number, h: number): Surface;
  release(s: Surface): void;
  /** The result is only valid until the next call of pixels(). */
  pixels(src: Picture, fx: PixelFx): Picture;
}

/** Numbers the two implementations of pixels() share. Colours are 0..255. */
export interface ChromaParams { ku: number; kv: number; du: number; dv: number; len: number; lo: number; inv: number; spill: number }

/** Chroma below NEUTRAL is a grey; keys weaker than STRONG get a smaller range, or it would take the greys as well. */
const NEUTRAL = 8, STRONG = 60;

export function chromaParams(c: ChromaKey): ChromaParams {
  const [r, g, b] = parseHex(c.color);
  const ku = -0.1146 * r - 0.3854 * g + 0.5 * b, kv = 0.5 * r - 0.4542 * g - 0.0458 * b;
  const len = Math.hypot(ku, kv), range = len < NEUTRAL ? 1 : Math.min(1, len / STRONG);
  return {
    ku, kv, du: ku / (len || 1), dv: kv / (len || 1), len: Math.max(1, len),
    lo: Math.max(0, c.similarity) * 110 * range, inv: 1 / (1 + Math.max(0, c.smoothness) * 90 * range), spill: Math.min(1, Math.max(0, c.spill)),
  };
}

/** How ChromaKey.edge changes the opacity of a pixel: from the average at 16 points on two rings around it. */
export interface MatteParams { points: [number, number][]; reach: number; gain: number; mix: number }

/** The edge moves by at most this part of the shorter side of the picture. */
const EDGE_REACH = 0.006;

export function matteParams(c: ChromaKey | undefined, w: number, h: number): MatteParams | null {
  const r = Math.min(1, Math.max(0, c?.edge ?? 0)) * EDGE_REACH * Math.min(w, h);
  if (!(r > 0)) return null;
  const reach = Math.ceil(r);
  const points = Array.from({ length: 16 }, (_, i): [number, number] => {
    const angle = (Math.floor(i / 2) + (i % 2) / 2) * (Math.PI / 4), radius = i % 2 ? reach / 2 : reach;
    return [Math.round(Math.cos(angle) * radius), Math.round(Math.sin(angle) * radius)];
  });
  return { points, reach, gain: reach / Math.max(1, r) / 8, mix: Math.min(1, r) };
}

/** #rgb, #rrggbb or #rrggbbaa → 0..255 each. */
export function parseHex(hex: string | undefined): [number, number, number] {
  let h = (hex ?? '').replace('#', '');
  if (h.length === 3) h = h.replace(/./g, '$&$&');
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isFinite(n) && h.length >= 6 ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [255, 255, 255];
}

export const rgba = (hex: string | undefined, alpha: number) => {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r},${g},${b},${Math.min(1, Math.max(0, alpha)).toFixed(4)})`;
};
