/** Editing operations. Each takes a project and returns a changed copy. */
import type { AnimProp, AudioItem, Caption, Clip, Keyframe, Media, MediaItem, Overlay, ProjectData, Shape, Title } from '../../../shared/types.ts';
import { EPS, assignLanes, endOf, keyValue, lengthOf, sortedClips, speedOf } from '../../../shared/timeline.ts';

export type Kind = 'clip' | 'overlay' | 'audio' | 'title' | 'shape' | 'caption';
export interface Ref { kind: Kind; id: string }
export type Item = Clip | Overlay | AudioItem | Title | Shape | Caption;

export const uid = (prefix = '') => prefix + Math.random().toString(36).slice(2, 10);

export const LIST: Record<Kind, keyof ProjectData> = {
  clip: 'clips', overlay: 'overlays', audio: 'audio', title: 'titles', shape: 'shapes', caption: 'captions',
};
export const KINDS = Object.keys(LIST) as Kind[];
export const isMediaKind = (k: Kind) => k === 'clip' || k === 'overlay' || k === 'audio';

export const listOf = (p: ProjectData, kind: Kind) => ((p[LIST[kind]] as Item[] | undefined) ?? []);
export const find = (p: ProjectData, ref: Ref) => listOf(p, ref.kind).find((i) => i.id === ref.id);
export const has = (refs: Ref[], kind: Kind, id: string) => refs.some((r) => r.kind === kind && r.id === id);

export const startOf = (i: Item) => i.start;
export const stopOf = (i: Item): number => ('mediaId' in i ? endOf(i) : i.end);

const withList = (p: ProjectData, kind: Kind, items: Item[]): ProjectData => ({ ...p, [LIST[kind]]: items });

export function patch(p: ProjectData, ref: Ref, change: Partial<any> | ((item: any) => any)): ProjectData {
  return withList(p, ref.kind, listOf(p, ref.kind).map((i) => (i.id === ref.id ? (typeof change === 'function' ? change(i) : { ...i, ...change }) : i)));
}

export const mainEnd = (p: ProjectData) => p.clips.reduce((m, c) => Math.max(m, endOf(c)), 0);
const round = (t: number) => Math.round(t * 1e6) / 1e6;
export const snapFrame = (t: number, fps: number) => Math.round(t * fps) / fps;

const moved = (i: Item, delta: number): Item => {
  const start = Math.max(0, round(i.start + delta));
  const real = start - i.start;
  if ('mediaId' in i) return { ...i, start };
  const out: any = { ...i, start, end: round(i.end + real) };
  if ('words' in i && i.words) out.words = i.words.map((w) => ({ ...w, start: round(w.start + real), end: round(w.end + real) }));
  return out;
};

/** Move everything that begins at or after `from` by `delta` seconds ("ripple"). */
export function shiftAfter(p: ProjectData, from: number, delta: number, skip: Set<string> = new Set()): ProjectData {
  if (Math.abs(delta) < EPS) return p;
  let out = p;
  for (const kind of KINDS) {
    const items = listOf(out, kind);
    if (!items.length) continue;
    out = withList(out, kind, items.map((i) => (i.start >= from - 1e-4 && !skip.has(i.id) ? moved(i, delta) : i)));
  }
  if (out.markers) out = { ...out, markers: out.markers.map((m) => (m.t >= from - 1e-4 ? { ...m, t: Math.max(0, m.t + delta) } : m)) };
  return out;
}

/** The main track never overlaps; push clips later where needed. */
export function separateMain(p: ProjectData): ProjectData {
  let end = 0;
  const fixed = new Map<string, number>();
  for (const c of sortedClips(p)) {
    const start = c.start < end - 1e-4 ? round(end) : c.start;
    if (start !== c.start) fixed.set(c.id, start);
    end = start + lengthOf(c);
  }
  if (!fixed.size) return p;
  return { ...p, clips: p.clips.map((c) => (fixed.has(c.id) ? { ...c, start: fixed.get(c.id)! } : c)) };
}

export function newMediaItem(media: Media, start: number, range?: [number, number], imageSeconds = 4): MediaItem {
  const [a, b] = range ?? [0, media.type === 'image' ? imageSeconds : media.duration ?? imageSeconds];
  return { id: uid('m'), mediaId: media.id, start: round(start), in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0 };
}

/** Where a new clip would go on the main track when dropped at time t. */
export function insertionPoint(p: ProjectData, t: number, magnetic: boolean, skip?: string): number {
  const clips = sortedClips(p).filter((c) => c.id !== skip);
  if (!magnetic) return Math.max(0, t);
  for (const c of clips) {
    const mid = c.start + lengthOf(c) / 2;
    if (t < mid) return c.start;
  }
  const end = clips.length ? endOf(clips[clips.length - 1]!) : 0;
  return end;
}

export function insertClip(p: ProjectData, clip: Clip, at: number, magnetic: boolean): ProjectData {
  const len = lengthOf(clip);
  if (magnetic) {
    const point = insertionPoint(p, at, true);
    const shifted = shiftAfter(p, point, len);
    return separateMain({ ...shifted, clips: [...shifted.clips, { ...clip, start: point }] });
  }
  return separateMain({ ...p, clips: [...p.clips, { ...clip, start: round(Math.max(0, at)) }] });
}

export function freeTrack(p: ProjectData, kind: 'overlay' | 'audio' | 'title' | 'shape', start: number, end: number, preferred = 0): number {
  const items = listOf(p, kind) as Array<Item & { track?: number }>;
  const lanes = assignLanes(items, startOf, stopOf, (i) => i.track);
  let lane = preferred;
  while (items.some((i) => (lanes.get(i) ?? 0) === lane && i.start < end - 1e-4 && stopOf(i) > start + 1e-4)) lane++;
  return lane;
}

export function addOverlay(p: ProjectData, item: Overlay): ProjectData {
  const track = freeTrack(p, 'overlay', item.start, endOf(item), item.track ?? 0);
  return { ...p, overlays: [...(p.overlays ?? []), { ...item, track }] };
}

export function addAudio(p: ProjectData, item: AudioItem): ProjectData {
  const track = freeTrack(p, 'audio', item.start, endOf(item), item.track ?? 0);
  return { ...p, audio: [...p.audio, { ...item, track }] };
}

export function addTitle(p: ProjectData, title: Title): ProjectData {
  return { ...p, titles: [...p.titles, { ...title, track: freeTrack(p, 'title', title.start, title.end, title.track ?? 0) }] };
}

export function addShape(p: ProjectData, shape: Shape): ProjectData {
  return { ...p, shapes: [...(p.shapes ?? []), { ...shape, track: freeTrack(p, 'shape', shape.start, shape.end, shape.track ?? 0) }] };
}

export function remove(p: ProjectData, refs: Ref[], ripple: boolean): ProjectData {
  let out = p;
  const clips = sortedClips(p).filter((c) => has(refs, 'clip', c.id)).reverse();
  for (const ref of refs) {
    if (ref.kind !== 'clip') out = withList(out, ref.kind, listOf(out, ref.kind).filter((i) => i.id !== ref.id));
  }
  for (const clip of clips) {
    const from = clip.start;
    const to = endOf(clip);
    out = { ...out, clips: out.clips.filter((c) => c.id !== clip.id) };
    if (!ripple) continue;
    const len = to - from;
    // Captions belong to what is said, so they go with the clip. Other things stay and move to the cut.
    if (out.captions) out = { ...out, captions: out.captions.filter((c) => !(c.start >= from - 1e-3 && c.start < to - 1e-3)) };
    for (const kind of ['overlay', 'audio', 'title', 'shape'] as const) {
      const items = listOf(out, kind);
      if (items.length) out = withList(out, kind, items.map((i) => (i.start > from + 1e-4 && i.start < to - 1e-4 ? moved(i, from - i.start) : i)));
    }
    out = shiftAfter(out, to, -len);
  }
  return out;
}

function splitKeyframes(item: MediaItem, at: number): [MediaItem['keyframes'], MediaItem['keyframes']] {
  if (!item.keyframes) return [undefined, undefined];
  const a: Record<string, Keyframe[]> = {};
  const b: Record<string, Keyframe[]> = {};
  for (const [prop, frames] of Object.entries(item.keyframes)) {
    if (!frames?.length) continue;
    const v = keyValue(frames, at, 0);
    a[prop] = [...frames.filter((k) => k.t < at), { t: at, v }];
    b[prop] = [{ t: 0, v }, ...frames.filter((k) => k.t > at).map((k) => ({ ...k, t: k.t - at }))];
  }
  return [a, b];
}

/** Cut one item in two at timeline time t. Returns the project and the id of the second part. */
export function splitItem(p: ProjectData, ref: Ref, t: number): { project: ProjectData; second: string | null } {
  const item = find(p, ref);
  if (!item) return { project: p, second: null };
  const local = t - item.start;
  if (local < 1 / p.fps - 1e-4 || stopOf(item) - t < 1 / p.fps - 1e-4) return { project: p, second: null };
  const id = uid(ref.kind[0]);
  let first: any;
  let second: any;
  if ('mediaId' in item) {
    const speed = speedOf(item);
    const [ka, kb] = splitKeyframes(item, local);
    const cut = round(item.reverse ? item.out - local * speed : item.in + local * speed);
    first = { ...item, fadeOut: 0, keyframes: ka, animOut: null };
    second = { ...item, id, start: round(t), fadeIn: 0, keyframes: kb, animIn: null, transition: null };
    if (item.reverse) { first.in = cut; second.out = cut; }
    else { first.out = cut; second.in = cut; }
  } else {
    first = { ...item, end: round(t), animOut: null };
    second = { ...item, id, start: round(t), animIn: null };
    if ('words' in item && item.words) {
      const words = item.text.split(/\s+/).filter(Boolean);
      const n = item.words.filter((w) => w.start < t).length;
      first.words = item.words.slice(0, n); first.text = words.slice(0, n).join(' ');
      second.words = item.words.slice(n); second.text = words.slice(n).join(' ');
    }
  }
  // A caption half with no words left in it is dropped.
  const parts = ref.kind === 'caption' ? [first, second].filter((c) => c.text) : [first, second];
  const items = listOf(p, ref.kind).flatMap((i) => (i.id === ref.id ? parts : [i]));
  return { project: withList(p, ref.kind, items), second: parts.includes(second) ? id : null };
}

/** Pictures always have in = 0; bring split pieces back to that form. */
export function normalizeImages(p: ProjectData, isImage: (mediaId: string) => boolean): ProjectData {
  const fix = <T extends MediaItem>(items: T[]) => items.map((i) => (isImage(i.mediaId) && i.in !== 0 ? { ...i, in: 0, out: round(i.out - i.in) } : i));
  return { ...p, clips: fix(p.clips), overlays: p.overlays && fix(p.overlays) };
}

export interface TrimLimits { maxOut: number; isImage: boolean }

/** Drag the left or right edge of an item to the time t. */
export function trim(p: ProjectData, ref: Ref, edge: 'start' | 'end', t: number, limits: TrimLimits, magnetic: boolean): ProjectData {
  const item = find(p, ref);
  if (!item) return p;
  const frame = 1 / p.fps;
  const oldStart = item.start;
  const oldEnd = stopOf(item);
  const neighbours = ref.kind === 'clip' ? sortedClips(p).filter((c) => c.id !== item.id) : [];
  const prevEnd = Math.max(0, ...neighbours.filter((c) => c.start < oldStart).map(endOf));
  const nextStart = Math.min(Infinity, ...neighbours.filter((c) => c.start > oldStart).map((c) => c.start));

  if (!('mediaId' in item)) {
    const next = edge === 'start'
      ? { start: round(Math.max(0, Math.min(t, oldEnd - frame))) }
      : { end: round(Math.max(t, oldStart + frame)) };
    return patch(p, ref, next);
  }

  const speed = speedOf(item);
  const length = lengthOf(item);
  const ripple = magnetic && ref.kind === 'clip';
  // Room left in the file beyond each edge, in timeline seconds.
  const before = limits.isImage ? Infinity : (item.reverse ? limits.maxOut - item.out : item.in) / speed;
  const after = limits.isImage ? Infinity : (item.reverse ? item.in : limits.maxOut - item.out) / speed;

  if (edge === 'start') {
    let delta = t - oldStart;
    delta = Math.max(-before, Math.min(delta, length - frame));
    if (!ripple) delta = Math.max(delta, prevEnd - oldStart);
    delta = round(delta);
    let next: any;
    if (limits.isImage) next = { out: round(item.out - delta) };
    else if (item.reverse) next = { out: round(item.out - delta * speed) };
    else next = { in: round(Math.max(0, item.in + delta * speed)) };
    if (ripple) {
      // The clip stays where it is and what follows closes up.
      const changed = patch(p, ref, next);
      return shiftAfter(changed, oldEnd, -delta, new Set([item.id]));
    }
    return patch(p, ref, { ...next, start: round(oldStart + delta) });
  }
  let end = Math.max(t, oldStart + frame);
  end = Math.min(end, oldEnd + after);
  if (!ripple) end = Math.min(end, nextStart);
  const newLength = end - oldStart;
  let next: any;
  if (limits.isImage) next = { out: round(newLength) };
  else if (item.reverse) next = { in: round(Math.max(0, item.out - newLength * speed)) };
  else next = { out: round(Math.min(limits.maxOut, item.in + newLength * speed)) };
  const changed = patch(p, ref, next);
  return ripple ? shiftAfter(changed, oldEnd, end - oldEnd, new Set([item.id])) : changed;
}

/** Items that sit on top of a clip and should travel with it. */
export function attachedTo(p: ProjectData, clip: Clip): Ref[] {
  const out: Ref[] = [];
  const end = endOf(clip);
  for (const kind of ['overlay', 'audio', 'title', 'shape', 'caption'] as const) {
    for (const i of listOf(p, kind)) {
      // Long items such as music are not tied to one clip.
      if (i.start >= clip.start - 1e-4 && i.start < end - 1e-4 && stopOf(i) - i.start <= lengthOf(clip) + 0.5) out.push({ kind, id: i.id });
    }
  }
  return out;
}

/** Take a main-track clip out and put it back somewhere else, closing and opening gaps. */
export function reorderClip(p: ProjectData, id: string, at: number): ProjectData {
  const clip = p.clips.find((c) => c.id === id);
  if (!clip) return p;
  const len = lengthOf(clip);
  const attached = attachedTo(p, clip);
  const offsets = attached.map((ref) => ({ ref, item: find(p, ref)! }));
  const skip = new Set(attached.map((r) => r.id));
  let out: ProjectData = { ...p, clips: p.clips.filter((c) => c.id !== id) };
  for (const ref of attached) out = withList(out, ref.kind, listOf(out, ref.kind).filter((i) => i.id !== ref.id));
  out = shiftAfter(out, endOf(clip), -len, skip);
  // `at` is in the old timeline; correct it for the removed clip.
  const target = insertionPoint(out, at > clip.start ? Math.max(clip.start, at - len) : at, true);
  out = shiftAfter(out, target, len);
  out = { ...out, clips: [...out.clips, { ...clip, start: round(target), transition: clip.transition }] };
  for (const { ref, item } of offsets) out = withList(out, ref.kind, [...listOf(out, ref.kind), moved(item, target - clip.start)]);
  return separateMain(out);
}

/** Move several main-track clips as one block, keeping their order. */
export function reorderClips(p: ProjectData, ids: string[], at: number): ProjectData {
  const ordered = sortedClips(p).filter((c) => ids.includes(c.id));
  let out = p;
  let target = at;
  for (const clip of ordered) {
    out = reorderClip(out, clip.id, target);
    target = endOf(out.clips.find((c) => c.id === clip.id)!) + 1e-4;
  }
  return out;
}

export function moveItems(p: ProjectData, refs: Ref[], delta: number): ProjectData {
  const earliest = Math.min(...refs.map((r) => find(p, r)?.start ?? Infinity));
  const d = Math.max(delta, -earliest);
  let out = p;
  for (const ref of refs) out = patch(out, ref, (i: Item) => moved(i, d));
  return separateMain(out);
}

export function setSpeed(p: ProjectData, ref: Ref, speed: number, magnetic: boolean): ProjectData {
  const item = find(p, ref) as MediaItem | undefined;
  if (!item) return p;
  const oldEnd = endOf(item);
  const changed = patch(p, ref, { speed });
  if (ref.kind !== 'clip') return changed;
  const delta = item.start + (item.out - item.in) / speed - oldEnd;
  if (magnetic) return separateMain(shiftAfter(changed, oldEnd, delta, new Set([item.id])));
  return separateMain(changed);
}

export function detachAudio(p: ProjectData, ref: Ref): ProjectData {
  const item = find(p, ref) as Clip | undefined;
  if (!item) return p;
  const audio: AudioItem = {
    id: uid('a'), mediaId: item.mediaId, start: item.start, in: item.in, out: item.out, volume: item.volume,
    fadeIn: item.fadeIn, fadeOut: item.fadeOut, speed: item.speed, reverse: item.reverse, denoise: item.denoise,
    voiceFx: item.voiceFx, pan: item.pan, keyframes: item.keyframes?.volume ? { volume: item.keyframes.volume } : undefined,
  };
  return addAudio(patch(p, ref, { muted: true }), audio);
}

export function setKeyframe(item: MediaItem, prop: AnimProp, t: number, v: number): MediaItem {
  const frames = [...(item.keyframes?.[prop] ?? [])].filter((k) => Math.abs(k.t - t) > 0.02);
  frames.push({ t: round(t), v });
  frames.sort((a, b) => a.t - b.t);
  return { ...item, keyframes: { ...item.keyframes, [prop]: frames } };
}

export function removeKeyframe(item: MediaItem, prop: AnimProp, t: number): MediaItem {
  const frames = (item.keyframes?.[prop] ?? []).filter((k) => Math.abs(k.t - t) > 0.02);
  const keyframes = { ...item.keyframes, [prop]: frames };
  if (!frames.length) delete keyframes[prop];
  return { ...item, keyframes: Object.keys(keyframes).length ? keyframes : undefined };
}

export function duplicate(p: ProjectData, refs: Ref[], magnetic: boolean): { project: ProjectData; refs: Ref[] } {
  let out = p;
  const made: Ref[] = [];
  for (const ref of refs) {
    const item = find(out, ref) as any;
    if (!item) continue;
    const copy = { ...item, id: uid(ref.kind[0]) };
    const len = stopOf(item) - item.start;
    if (ref.kind === 'clip') {
      const at = endOf(item);
      out = shiftAfter(out, at, len);
      out = { ...out, clips: [...out.clips, { ...copy, start: round(at), transition: null }] };
      out = separateMain(out);
    } else {
      Object.assign(copy, { track: (item.track ?? 0) });
      const start = magnetic ? item.start + len : item.start + len;
      const shifted = moved(copy, start - item.start) as any;
      if (ref.kind !== 'caption') shifted.track = freeTrack(out, ref.kind, shifted.start, stopOf(shifted), item.track ?? 0);
      out = withList(out, ref.kind, [...listOf(out, ref.kind), shifted]);
    }
    made.push({ kind: ref.kind, id: copy.id });
  }
  return { project: out, refs: made };
}

export interface Clipboard { items: Array<{ kind: Kind; item: Item }>; origin: number }

export function copyItems(p: ProjectData, refs: Ref[]): Clipboard | null {
  const items = refs.map((r) => ({ kind: r.kind, item: find(p, r)! })).filter((x) => x.item);
  if (!items.length) return null;
  return { items, origin: Math.min(...items.map((x) => x.item.start)) };
}

export function paste(p: ProjectData, clip: Clipboard, at: number, magnetic: boolean): { project: ProjectData; refs: Ref[] } {
  let out = p;
  const made: Ref[] = [];
  const ordered = [...clip.items].sort((a, b) => a.item.start - b.item.start);
  let mainAt = at;
  for (const { kind, item } of ordered) {
    const id = uid(kind[0]);
    const copy = { ...moved(item, at - clip.origin), id } as any;
    if (kind === 'clip') {
      const point = insertionPoint(out, mainAt, magnetic);
      out = insertClip(out, { ...copy, start: point, transition: null }, point + (magnetic ? 0.0001 : 0), magnetic);
      mainAt = point + lengthOf(copy) + 0.0001;
    } else {
      if (kind !== 'caption') copy.track = freeTrack(out, kind, copy.start, stopOf(copy), copy.track ?? 0);
      out = withList(out, kind, [...listOf(out, kind), copy]);
    }
    made.push({ kind, id });
  }
  return { project: out, refs: made };
}

/** Remove the time span [from, to] from every track and close the hole. */
export function cutRange(p: ProjectData, from: number, to: number): ProjectData {
  let out = p;
  const doomed: Ref[] = [];
  for (const kind of KINDS) {
    for (const item of listOf(out, kind)) {
      if (item.start < from && stopOf(item) > from + 1e-3) out = splitItem(out, { kind, id: item.id }, from).project;
    }
    for (const item of listOf(out, kind)) {
      if (item.start < to - 1e-3 && stopOf(item) > to + 1e-3) out = splitItem(out, { kind, id: item.id }, to).project;
    }
    for (const item of listOf(out, kind)) {
      if (item.start >= from - 1e-3 && stopOf(item) <= to + 1e-3) doomed.push({ kind, id: item.id });
    }
  }
  out = remove(out, doomed, false);
  return separateMain(shiftAfter(out, to - 1e-3, -(to - from)));
}

/** Close gaps on the main track. */
export function closeGaps(p: ProjectData): ProjectData {
  let out = p;
  let end = 0;
  for (const c of sortedClips(p)) {
    const clip = out.clips.find((x) => x.id === c.id)!;
    const gap = clip.start - end;
    if (gap > 1e-3) out = shiftAfter(out, clip.start, -gap);
    end = endOf(out.clips.find((x) => x.id === c.id)!);
  }
  return out;
}

const MEDIA_STYLE = ['transform', 'fit', 'color', 'chroma', 'animIn', 'animOut', 'motion', 'mask', 'border', 'shadow', 'blend', 'volume', 'fadeIn', 'fadeOut', 'pan', 'denoise', 'voiceFx'];
const TITLE_STYLE = ['x', 'y', 'size', 'color', 'font', 'weight', 'italic', 'uppercase', 'align', 'letterSpacing', 'lineHeight', 'maxWidth', 'stroke', 'shadow', 'box', 'gradient', 'rotation', 'opacity', 'animIn', 'animOut'];
const SHAPE_STYLE = ['color', 'fill', 'strokeWidth', 'radius', 'rotation', 'opacity', 'animIn', 'animOut'];

/** Give the selected items the look and sound settings of the copied one (not its content or timing). */
export function pasteStyle(p: ProjectData, clip: Clipboard, refs: Ref[]): ProjectData {
  let out = p;
  for (const ref of refs) {
    const source = clip.items.find((i) => (isMediaKind(ref.kind) ? isMediaKind(i.kind) : i.kind === ref.kind));
    if (!source) continue;
    const keys = isMediaKind(ref.kind) ? MEDIA_STYLE : ref.kind === 'title' ? TITLE_STYLE : ref.kind === 'shape' ? SHAPE_STYLE : [];
    const from = source.item as unknown as Record<string, unknown>;
    out = patch(out, ref, (item: any) => {
      const next = { ...item };
      for (const k of keys) {
        if (from[k] === undefined) delete next[k];
        else next[k] = structuredClone(from[k]);
      }
      return next;
    });
  }
  return out;
}

export type LayoutName = 'full' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'left' | 'right' | 'top' | 'bottom';

/** Place a picture in a corner or in half of the frame. */
export function applyLayout(p: ProjectData, ref: Ref, name: LayoutName, media: { width: number | null; height: number | null }): ProjectData {
  return patch(p, ref, (item: any) => {
    const W = p.width;
    const H = p.height;
    const mw = media.width || W;
    const mh = media.height || H;
    const { x: _x, y: _y, scale: _s, ...keyframes } = item.keyframes ?? {};
    const { crop: _c, x: _tx, y: _ty, scale: _ts, rotation: _r, ...kept } = item.transform ?? {};
    const base = { ...item, fit: undefined, keyframes: Object.keys(keyframes).length ? keyframes : undefined };
    if (name === 'full') return { ...base, transform: kept };
    if (name === 'left' || name === 'right' || name === 'top' || name === 'bottom') {
      const half = name === 'left' || name === 'right';
      const tw = half ? W / 2 : W;
      const th = half ? H : H / 2;
      // Trim the picture to the shape of its half, then size it to fill the half exactly.
      const want = tw / th;
      const have = mw / mh;
      const side = have > want ? (1 - want / have) / 2 : 0;
      const end = have < want ? (1 - have / want) / 2 : 0;
      const cw = mw * (1 - 2 * side);
      const ch = mh * (1 - 2 * end);
      const scale = tw / (cw * Math.min(W / cw, H / ch));
      const offset = name === 'left' || name === 'top' ? -0.25 : 0.25;
      return { ...base, mask: null, border: null, shadow: undefined, transform: { ...kept, scale, x: half ? offset : 0, y: half ? 0 : offset, crop: { left: side, right: side, top: end, bottom: end } } };
    }
    const fit = Math.min(W / mw, H / mh);
    const scale = Math.min(0.34, (0.42 * H) / (mh * fit));
    const margin = 0.035 * Math.min(W, H);
    const x = 0.5 - (mw * fit * scale) / W / 2 - margin / W;
    const y = 0.5 - (mh * fit * scale) / H / 2 - margin / H;
    return { ...base, transform: { ...kept, scale, x: name.endsWith('left') ? -x : x, y: name.startsWith('top') ? -y : y } };
  });
}
