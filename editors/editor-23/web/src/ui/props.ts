// Reading and writing the properties that can be keyframed, for every kind of item.
import { itemEnd, snapFrame } from '../state/ops.ts';
import type { Found } from '../state/ops.ts';
import { keyframeValue } from '../../../shared/timeline.ts';
import type { AudioClip, Clip, ClipKeyProp, Keyframe, ProjectData, Title } from '../../../shared/types.ts';

export const lengthOf = (f: Found) => itemEnd(f) - f.item.start;

/** playhead as seconds from the item's start, kept inside the item */
export function localTime(p: ProjectData, f: Found, playhead: number): number {
  const last = Math.max(0, lengthOf(f) - 1 / p.fps);
  return Math.max(0, Math.min(last, snapFrame(p, Math.max(0, playhead - f.item.start))));
}

export const isInside = (f: Found, playhead: number) => playhead >= f.item.start - 1e-4 && playhead < itemEnd(f) - 1e-4;

export const keysOf = (f: Found, prop: ClipKeyProp): Keyframe[] | undefined => {
  const list = (f.item as Clip).keyframes?.[prop];
  return list?.length ? list : undefined;
};

export function baseValue(f: Found, prop: ClipKeyProp): number {
  if (f.kind === 'clip' || f.kind === 'overlay' || f.kind === 'audio') {
    const c = f.item as Clip;
    if (prop === 'volume') return c.volume;
    const t = c.transform;
    return prop === 'x' ? (t?.x ?? 0.5) : prop === 'y' ? (t?.y ?? 0.5) : prop === 'scale' ? (t?.scale ?? 1) : prop === 'rotation' ? (t?.rotation ?? 0) : (t?.opacity ?? 1);
  }
  const s = f.item as Title;
  return prop === 'x' ? s.x : prop === 'y' ? s.y : prop === 'rotation' ? (s.rotation ?? 0) : prop === 'opacity' ? (s.opacity ?? 1) : 1;
}

export const readProp = (f: Found, prop: ClipKeyProp, t: number) => keyframeValue(keysOf(f, prop), t, baseValue(f, prop));

function writeBase(f: Found, prop: ClipKeyProp, v: number): void {
  if (f.kind === 'clip' || f.kind === 'overlay' || f.kind === 'audio') {
    const c = f.item as Clip;
    if (prop === 'volume') c.volume = v;
    else (c.transform ??= {})[prop] = v;
    return;
  }
  const s = f.item as Title;
  if (prop === 'x') s.x = v;
  else if (prop === 'y') s.y = v;
  else if (prop === 'rotation') s.rotation = v;
  else if (prop === 'opacity') s.opacity = v;
}

function upsert(f: Found, prop: ClipKeyProp, t: number, v: number, fps: number): void {
  const item = f.item as Clip | AudioClip;
  const keys = ((item.keyframes ??= {})[prop] ??= []);
  const near = keys.find((k) => Math.abs(k.t - t) < 0.5 / fps);
  if (near) near.v = v;
  else {
    keys.push({ t: Math.round(t * 1e6) / 1e6, v, ease: 'easeInOut' });
    keys.sort((a, b) => a.t - b.t);
  }
}

/** a keyframed property gets a keyframe at `t`, any other just its new value */
export function writeProp(p: ProjectData, f: Found, prop: ClipKeyProp, v: number, t: number): void {
  if (keysOf(f, prop)) upsert(f, prop, t, v, p.fps);
  else writeBase(f, prop, v);
}

export const keyAt = (f: Found, prop: ClipKeyProp, t: number, fps: number) => keysOf(f, prop)?.find((k) => Math.abs(k.t - t) < 0.5 / fps);

export function removeKeys(f: Found, prop: ClipKeyProp): void {
  const item = f.item as Clip;
  if (!item.keyframes) return;
  delete item.keyframes[prop];
  if (!Object.keys(item.keyframes).length) delete item.keyframes;
}

export function toggleKey(p: ProjectData, f: Found, prop: ClipKeyProp, t: number): void {
  const here = keyAt(f, prop, t, p.fps);
  if (here) {
    const keys = keysOf(f, prop)!;
    keys.splice(keys.indexOf(here), 1);
    if (!keys.length) {
      writeBase(f, prop, here.v);
      removeKeys(f, prop);
    }
  } else upsert(f, prop, t, readProp(f, prop, t), p.fps);
}

/** back to the neutral value, dropping any animation of the property */
export function resetProp(f: Found, prop: ClipKeyProp, value: number): void {
  removeKeys(f, prop);
  writeBase(f, prop, value);
}
