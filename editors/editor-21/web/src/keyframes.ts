// Animated properties: a property with keyframes is changed at the playhead, not for the whole item.

import type { Keyframe, KeyframeProp, Keyframes, Transform } from '../../shared/model.ts';
import { keyframeValue } from '../../shared/model.ts';
import { tidy } from '../../shared/ops.ts';

interface Animated {
  keyframes?: Keyframes;
  transform?: Transform;
  x?: number;
  y?: number;
  rotation?: number;
  opacity?: number;
  volume?: number;
}

/** Where the value lives when it is not animated. */
function holder(item: Animated, prop: KeyframeProp): Record<string, number | undefined> {
  if (prop === 'volume') return item as unknown as Record<string, number>;
  // Titles keep their position on themselves, clips in `transform`.
  if ('text' in item) return item as unknown as Record<string, number>;
  return (item.transform ??= {}) as Record<string, number>;
}

export function baseValue(item: Animated, prop: KeyframeProp, fallback: number): number {
  if (prop === 'volume') return item.volume ?? fallback;
  const source = ('text' in item ? item : item.transform) as Record<string, number> | undefined;
  return source?.[prop] ?? fallback;
}

export function valueAt(item: Animated, prop: KeyframeProp, rel: number, fallback: number): number {
  return keyframeValue(item.keyframes?.[prop], rel, baseValue(item, prop, fallback));
}

export function keyframeNear(frames: Keyframe[] | undefined, rel: number, fps: number): number {
  return frames ? frames.findIndex((k) => Math.abs(k.t - rel) < 0.5 / fps) : -1;
}

export function setKeyframe(item: Animated, prop: KeyframeProp, rel: number, value: number, fps: number): void {
  const all = (item.keyframes ??= {});
  const frames = (all[prop] ??= []);
  const at = keyframeNear(frames, rel, fps);
  if (at >= 0) frames[at]!.v = value;
  else {
    frames.push({ t: tidy(rel), v: value });
    frames.sort((a, b) => a.t - b.t);
  }
}

export function removeKeyframe(item: Animated, prop: KeyframeProp, index: number): void {
  const frames = item.keyframes?.[prop];
  if (!frames) return;
  const [gone] = frames.splice(index, 1);
  if (!frames.length) {
    delete item.keyframes![prop];
    // Keep what was on screen.
    holder(item, prop)[prop] = gone!.v;
    if (!Object.keys(item.keyframes!).length) delete item.keyframes;
  }
}

/** Set a property to make(current): as a keyframe when it is animated, plainly otherwise. */
export function setAnimated(item: Animated, prop: KeyframeProp, rel: number, make: (current: number) => number, fallback: number, fps: number): void {
  const current = valueAt(item, prop, rel, fallback);
  const next = make(current);
  if (item.keyframes?.[prop]?.length) setKeyframe(item, prop, rel, next, fps);
  else holder(item, prop)[prop] = next;
}
