// Where items lie in the picture, from their properties and keyframes. Project pixels.
import { isTitle, propAt, type CompiledProject, type MediaLookup } from '../timing';
import type { Clip, Overlay, Title } from '../types';
import { loopZoom } from './anims';
import { clamp, texture } from './draw';
import type { Ctx2D, RenderEnv } from './env';
import { layoutTitle } from './text-layout';
import { titlePlacement } from './titles';

export interface Placement {
  /** Centre. */
  x: number; y: number;
  /** Size after fitting and scaling. */
  w: number; h: number;
  rotation: number;
  /** Visible part of the source, as fractions. */
  crop: { x: number; y: number; w: number; h: number };
}

function cropOf(item: Clip | Overlay) {
  const c = item.crop, side = (v: number | undefined) => clamp(v ?? 0, 0, 0.95);
  if (!c) return { x: 0, y: 0, w: 1, h: 1 };
  const l = side(c.l), t = side(c.t);
  return { x: l, y: t, w: Math.max(0.01, 1 - l - side(c.r)), h: Math.max(0.01, 1 - t - side(c.b)) };
}

/** `natural` is the size of the media; items without media bring their own. */
export function placeItem(item: Clip | Overlay, local: number, natural: { width: number; height: number } | null, W: number, H: number): Placement {
  const scale = Math.max(0, propAt(item, 'scale', local, 1));
  const at = { x: propAt(item, 'x', local, 0.5) * W, y: propAt(item, 'y', local, 0.5) * H, rotation: propAt(item, 'rotation', local, 0) };
  const kind = 'kind' in item ? item.kind : 'media';
  let w = W, h = H, crop = { x: 0, y: 0, w: 1, h: 1 };
  if (kind === 'shape' && 'shape' in item && item.shape) {
    w = propAt(item, 'w', local, item.shape.w) * H; h = propAt(item, 'h', local, item.shape.h) * H;
  } else if (kind === 'blur' && 'blur' in item && item.blur) {
    w = propAt(item, 'w', local, item.blur.w) * W; h = propAt(item, 'h', local, item.blur.h) * H;
  } else {
    crop = cropOf(item);
    if (natural && item.fit !== 'stretch') {
      const cw = natural.width * crop.w, ch = natural.height * crop.h;
      const k = item.fit === 'cover' ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch);
      w = cw * k; h = ch * k;
    }
  }
  return { ...at, w: Math.max(0, w * scale), h: Math.max(0, h * scale), crop };
}

export function naturalSize(item: Clip | Overlay, media: MediaLookup): { width: number; height: number } | null {
  const m = item.mediaId ? media(item.mediaId) : undefined;
  return m?.width && m.height ? { width: m.width, height: m.height } : null;
}

/** Length in target pixels. A picture that misses the edge of the frame by less than a pixel fills it. */
export const snapLength = (length: number, full: number) => (Math.abs(length - full) < 1 ? full : Math.max(1, Math.round(length)));

const MOVES = ['x', 'y', 'scale', 'rotation'] as const;
/** Position and size never change, so the item can lie on whole pixels. */
export const standsStill = (item: Clip | Overlay) => !item.animLoop && !MOVES.some((p) => item.keyframes?.[p]?.length);

/** A context for measuring text. */
export const measureContext = (env: RenderEnv): Ctx2D => texture(env, 'measure', 8, 8, () => {}).ctx;

/**
 * Box for handles and hit testing at `local` seconds after the item's start. It follows properties and keyframes, not
 * entrance, exit or loop animations. null when the media is unknown.
 */
export function itemBox(cp: CompiledProject, item: Clip | Overlay | Title, local: number, env: RenderEnv): { cx: number; cy: number; w: number; h: number; rotation: number } | null {
  const { width: W, height: H } = cp.project;
  if (isTitle(item)) {
    const p = titlePlacement(item, local, W, H), { box } = layoutTitle(item, cp.project, measureContext(env));
    return { cx: p.x, cy: p.y, w: box.w * p.scale, h: box.h * p.scale, rotation: p.rotation };
  }
  const natural = naturalSize(item, env.media);
  if (!natural && (!('kind' in item) || item.kind === 'media')) return null;
  const p = placeItem(item, local, natural, W, H);
  return { cx: p.x, cy: p.y, w: p.w, h: p.h, rotation: p.rotation };
}

/**
 * The best size to decode an item's media at for a target of `size`: then the compositor can copy pixels instead of
 * scaling them in every frame. Never larger than useful. null for items without a picture.
 */
export function pictureSize(cp: CompiledProject, item: Clip | Overlay, size: { width: number; height: number }, media: MediaLookup): { width: number; height: number } | null {
  const natural = naturalSize(item, media);
  if (!natural) return null;
  const { width: W, height: H } = cp.project, p = placeItem({ ...item, scale: 1, keyframes: undefined }, 0, natural, W, H);
  const zooms = item.keyframes?.scale?.length ? item.keyframes.scale.map((k) => k.v) : [item.scale ?? 1];
  const type = item.animLoop?.type ?? '', at = { x: p.x / W, y: p.y / H, w: p.w / W, h: p.h / H };
  const loop = /^(slow-zoom|pan)/.test(type) ? 1.14 : loopZoom(type, at, { rotation: p.rotation, aspect: W / H }), zoom = Math.max(...zooms.map(Math.abs)) * loop;
  const w = (p.w * zoom * size.width) / W, h = (p.h * zoom * size.height) / H;
  const still = standsStill(item) && !item.crop;
  const full = { width: still ? snapLength(w, size.width) : Math.round(w / p.crop.w), height: still ? snapLength(h, size.height) : Math.round(h / p.crop.h) };
  // Enlarging pays off once, for pictures that lie still in the frame; otherwise the file's own size is enough.
  const larger = full.width > natural.width || full.height > natural.height;
  if (larger && !(still && full.width <= size.width && full.height <= size.height)) return natural;
  return { width: Math.max(2, full.width), height: Math.max(2, full.height) };
}
