// Where things are on the picture, taken from the frame the player drew.
import { DEFAULT_CAPTION_STYLE, titleMetrics } from '../../../../shared/plan.ts';
import type { FramePlan, Layer } from '../../../../shared/plan.ts';
import { textPadding } from '../../../../shared/raster.ts';
import type { ProjectData } from '../../../../shared/types.ts';
import { findItem } from '../../state/ops.ts';
import type { ItemKind } from '../../state/ops.ts';

/** a rotated rectangle in plan pixels */
export interface Box {
  id: string;
  kind: ItemKind;
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
  /** size factor from keyframes and animation */
  scale: number;
  locked: boolean;
}

function boxOf(p: ProjectData, plan: FramePlan, layer: Layer): Box | null {
  const found = findItem(p, layer.itemId);
  if (!found) return null;
  const flags = p.tracks ?? {};
  const track =
    found.kind === 'clip' ? 'main' : found.kind === 'overlay' ? `overlay-${found.item.track}` : found.kind === 'title' ? 'titles' : found.kind === 'caption' ? 'captions' : 'shapes';
  const k = plan.height / p.height;
  let { w, h } = layer;
  let scale = 1;
  if (layer.kind === 'raster') {
    scale = layer.w / Math.max(1, layer.raster.width);
    if (found.kind === 'title') {
      const { style, px } = titleMetrics(found.item, p);
      const pad = 2 * textPadding(style, px) * k - px * k * 0.3;
      w = Math.max(8, layer.w - pad * scale);
      h = Math.max(8, layer.h - pad * scale);
    } else if (found.kind === 'caption') {
      const style = { ...DEFAULT_CAPTION_STYLE, ...p.captionStyle };
      const px = style.size * p.height * (style.mode === 'word' ? 1.5 : 1);
      const pad = 2 * textPadding(style, px) * k - px * k * 0.3;
      w = Math.max(8, layer.w - pad * scale);
      h = Math.max(8, layer.h - pad * scale);
    } else if (found.kind === 'shape') {
      w = found.item.w * plan.width * scale;
      h = found.item.h * plan.height * scale;
    }
  }
  return { id: layer.itemId, kind: found.kind, cx: layer.cx, cy: layer.cy, w, h, rotation: layer.rotation, scale, locked: !!flags[track]?.locked };
}

/** every item visible in the frame, bottom first */
export function boxesOf(p: ProjectData, plan: FramePlan): Box[] {
  const main = plan.transition
    ? plan.transition.progress < 0.5
      ? [...plan.transition.to.layers, ...plan.transition.from.layers]
      : [...plan.transition.from.layers, ...plan.transition.to.layers]
    : plan.base.layers;
  const out: Box[] = [];
  for (const layer of [...main, ...plan.layers]) {
    if (layer.role === 'backdrop') continue;
    const box = boxOf(p, plan, layer);
    if (box) out.push(box);
  }
  return out;
}

/** a point relative to the box's centre, with the rotation undone */
export function toLocal(box: { cx: number; cy: number; rotation: number }, x: number, y: number) {
  const a = (-box.rotation * Math.PI) / 180;
  const dx = x - box.cx, dy = y - box.cy;
  return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
}

export function contains(box: Box, x: number, y: number, slack = 0): boolean {
  const q = toLocal(box, x, y);
  // thin things such as lines stay easy to grab
  return Math.abs(q.x) <= Math.max(box.w / 2, slack) && Math.abs(q.y) <= Math.max(box.h / 2, slack);
}

/** the topmost item under a point */
export function hitTest(boxes: Box[], x: number, y: number, slack = 0): Box | null {
  for (let i = boxes.length - 1; i >= 0; i--) if (!boxes[i].locked && contains(boxes[i], x, y, slack)) return boxes[i];
  return null;
}

/** width and height of the upright rectangle around a rotated box */
export function bounds(box: Box) {
  const a = (box.rotation * Math.PI) / 180;
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  return { w: box.w * c + box.h * s, h: box.w * s + box.h * c };
}

export interface Snap {
  value: number;
  guide: number | null;
}

/**
 * Snap the centre of something `size` wide (fractions of the picture) to the centre, the
 * thirds, the safe margins and the edges.
 */
export function snapAxis(centre: number, size: number, threshold: number): Snap {
  const half = size / 2;
  const candidates: [number, number][] = [
    [0.5, 0.5],
    [1 / 3, 1 / 3],
    [2 / 3, 2 / 3],
    [half, 0],
    [1 - half, 1],
    [0.05 + half, 0.05],
    [0.95 - half, 0.95],
    [0, 0],
    [1, 1],
  ];
  let best: Snap = { value: centre, guide: null };
  let distance = threshold;
  for (const [at, guide] of candidates) {
    const d = Math.abs(centre - at);
    if (d < distance) {
      distance = d;
      best = { value: at, guide };
    }
  }
  return best;
}
