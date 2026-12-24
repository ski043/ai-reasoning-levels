import type { Clip, Keyframes, MediaItem } from '../model/types.ts';
import { animated } from '../timeline/ease.ts';
import type { Point, Quad } from '../gpu/types.ts';

/** Where things are in the picture. The renderer and the on-canvas handles share this. */

export interface Box {
  /** Centre and size in pixels of the picture that is being drawn. */
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Degrees, clockwise. */
  rotation: number;
}

/** Size of a clip in the picture before its own scale is applied. */
export function clipSize(clip: Pick<Clip, 'fit' | 'crop'>, media: Pick<MediaItem, 'width' | 'height'>, width: number, height: number): { w: number; h: number } {
  const crop = clip.crop;
  const mw = Math.max(1, (media.width ?? width) * (crop ? Math.max(0.01, 1 - crop.l - crop.r) : 1));
  const mh = Math.max(1, (media.height ?? height) * (crop ? Math.max(0.01, 1 - crop.t - crop.b) : 1));
  if (clip.fit === 'stretch') return { w: width, h: height };
  const k = clip.fit === 'fill' ? Math.max(width / mw, height / mh) : Math.min(width / mw, height / mh);
  return { w: mw * k, h: mh * k };
}

export interface Pose {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

interface Posed {
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  keys?: Keyframes;
}

/** Position and size at a moment, with keyframes but without animations. */
export function poseAt(item: Posed, local: number): Pose {
  return {
    x: animated(item.keys, 'x', local, item.x ?? 0.5),
    y: animated(item.keys, 'y', local, item.y ?? 0.5),
    scale: Math.max(0, animated(item.keys, 'scale', local, item.scale ?? 1)),
    rotation: animated(item.keys, 'rotation', local, item.rotation ?? 0),
    opacity: Math.min(1, Math.max(0, animated(item.keys, 'opacity', local, item.opacity ?? 1))),
  };
}

export function clipBox(clip: Clip, media: MediaItem, width: number, height: number, local: number): Box {
  const size = clipSize(clip, media, width, height);
  const pose = poseAt(clip, local);
  return { cx: pose.x * width, cy: pose.y * height, w: size.w * pose.scale, h: size.h * pose.scale, rotation: pose.rotation };
}

/** Corners of a turned box, grown by `pad` pixels so edges can be smoothed. */
export function quadOf(box: Box, pad: number, width: number, height: number): Quad {
  const a = (box.rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const hw = box.w / 2 + pad;
  const hh = box.h / 2 + pad;
  const corner = (sx: number, sy: number): Point => {
    const x = sx * hw;
    const y = sy * hh;
    return [(box.cx + x * cos - y * sin) / width, (box.cy + x * sin + y * cos) / height];
  };
  const u = pad / Math.max(1e-3, box.w);
  const v = pad / Math.max(1e-3, box.h);
  return {
    corners: [corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)],
    uv: [[-u, -v], [1 + u, -v], [-u, 1 + v], [1 + u, 1 + v]],
  };
}

/** True when an unturned box hides the whole picture. */
export function coversPicture(box: Box, width: number, height: number): boolean {
  if (Math.abs(box.rotation % 180) > 1e-3) return false;
  const slack = 0.01;
  return box.cx - box.w / 2 <= slack && box.cx + box.w / 2 >= width - slack && box.cy - box.h / 2 <= slack && box.cy + box.h / 2 >= height - slack;
}

export function fadeGain(local: number, length: number, fadeIn: number | undefined, fadeOut: number | undefined): number {
  let gain = 1;
  if (fadeIn && fadeIn > 0 && local < fadeIn) gain *= Math.max(0, local / fadeIn);
  const left = length - local;
  if (fadeOut && fadeOut > 0 && left < fadeOut) gain *= Math.max(0, left / fadeOut);
  return gain;
}
