// Timeline editing. Every function changes a mutable project draft in place
// (the editor runs them through immer, tests call them directly). Times are
// kept on project frames so that what you see is exactly what exports.
import type { AnimatableProp, AudioClip, Clip, Easing, Keyframe, ProjectData, Title } from './model.ts';
import { areAdjacent } from './layers.ts';
import { clamp, clipDuration, clipEnd, itemEnd, keyframeValue, sortByStart, speedOf } from './time.ts';

export type Kind = 'clip' | 'overlay' | 'audio' | 'title';
export type Item = Clip | AudioClip | Title;

export interface ItemRef {
  kind: Kind;
  item: Item;
}

export interface MediaLength {
  type: 'video' | 'audio' | 'image';
  duration: number | null;
  hasAudio?: boolean;
}
export type MediaLookup = (id: string) => MediaLength | undefined;

const EPS = 1e-4;
/** Longest still image or gap that makes sense. */
const MAX_LENGTH = 6 * 3600;

export function newId(prefix: string): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;

/** Nearest project frame. */
export const snapFrame = (t: number, fps: number): number => round6(Math.round(t * fps) / fps);

export function overlaysOf(p: ProjectData): Clip[] {
  return (p.overlays ??= []);
}

export function allRefs(p: ProjectData): ItemRef[] {
  return [
    ...p.clips.map((item) => ({ kind: 'clip' as const, item })),
    ...(p.overlays ?? []).map((item) => ({ kind: 'overlay' as const, item })),
    ...p.audio.map((item) => ({ kind: 'audio' as const, item })),
    ...p.titles.map((item) => ({ kind: 'title' as const, item })),
  ];
}

export function findRef(p: ProjectData, id: string): ItemRef | null {
  for (const item of p.clips) if (item.id === id) return { kind: 'clip', item };
  for (const item of p.overlays ?? []) if (item.id === id) return { kind: 'overlay', item };
  for (const item of p.audio) if (item.id === id) return { kind: 'audio', item };
  for (const item of p.titles) if (item.id === id) return { kind: 'title', item };
  return null;
}

export const isTitle = (item: Item): item is Title => 'end' in item && 'text' in item;

export const trackOf = (ref: ItemRef): number => (ref.kind === 'overlay' ? ((ref.item as Clip).track ?? 1) : ((ref.item as Title).track ?? 0));

export function trackKey(kind: Kind, track: number): string {
  return kind === 'clip' ? 'main' : kind === 'overlay' ? `v${track}` : kind === 'audio' ? `a${track}` : `t${track}`;
}

export function isLocked(p: ProjectData, ref: ItemRef): boolean {
  return !!p.tracks?.[trackKey(ref.kind, trackOf(ref))]?.locked;
}

/** End of the last main-track clip. */
export function mainEnd(p: ProjectData): number {
  let end = 0;
  for (const c of p.clips) end = Math.max(end, clipEnd(c));
  return end;
}

/**
 * Items that belong to a main-track clip and travel with it: they start within
 * it and are not much longer than it (background music stays where it is).
 */
export function attachedTo(p: ProjectData, clip: Clip, exclude: Set<string> = new Set()): ItemRef[] {
  const s = clip.start;
  const e = clipEnd(clip);
  return allRefs(p).filter(
    (r) =>
      r.kind !== 'clip' &&
      !exclude.has(r.item.id) &&
      !isLocked(p, r) &&
      r.item.start >= s - EPS &&
      r.item.start < e - EPS &&
      itemEnd(r.item) - r.item.start <= e - s + 1,
  );
}

function setStart(item: Item, start: number): void {
  start = round6(Math.max(0, start));
  if (isTitle(item)) {
    const d = item.end - item.start;
    item.start = start;
    item.end = round6(start + d);
  } else item.start = start;
}

const shiftItem = (item: Item, delta: number): void => setStart(item, item.start + delta);

/** Moves everything that starts at or after `from` by `delta` seconds. */
export function shiftAfter(p: ProjectData, from: number, delta: number, exclude: Set<string> = new Set()): void {
  if (Math.abs(delta) < EPS) return;
  for (const ref of allRefs(p)) {
    if (exclude.has(ref.item.id) || isLocked(p, ref)) continue;
    if (ref.item.start >= from - EPS) shiftItem(ref.item, delta);
  }
  for (const m of p.markers ?? []) if (m.time >= from - EPS) m.time = round6(Math.max(0, m.time + delta));
}

/** Drops transitions whose two clips no longer touch, and shortens long ones. */
export function cleanTransitions(p: ProjectData): void {
  const clips = sortByStart(p.clips);
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    if (!c.transition) continue;
    const prev = clips[i - 1];
    if (!prev || !areAdjacent(prev, c, p.fps)) delete c.transition;
    else {
      const max = Math.min(clipDuration(prev), clipDuration(c));
      if (c.transition.duration > max) c.transition.duration = round6(max);
    }
  }
}

function sortMain(p: ProjectData): void {
  p.clips.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1));
}

/** Finishes a structural change: keeps the data tidy. */
export function tidy(p: ProjectData): void {
  sortMain(p);
  cleanTransitions(p);
}

// ---------------------------------------------------------------- keyframes

export function setKeyframe(item: Clip | AudioClip | Title, prop: AnimatableProp, t: number, v: number, fps: number, e?: Easing): void {
  const frames = ((item.keyframes ??= {})[prop] ??= []);
  const at = round6(Math.max(0, t));
  const i = frames.findIndex((k) => Math.abs(k.t - at) < 0.5 / fps);
  if (i >= 0) {
    frames[i].v = v;
    if (e) frames[i].e = e;
  } else {
    frames.push({ t: at, v, e: e ?? 'inout' });
    frames.sort((a, b) => a.t - b.t);
  }
}

export function removeKeyframe(item: Clip | AudioClip | Title, prop: AnimatableProp, t: number, fps: number): boolean {
  const frames = item.keyframes?.[prop];
  if (!frames) return false;
  const i = frames.findIndex((k) => Math.abs(k.t - t) < 0.5 / fps);
  if (i < 0) return false;
  frames.splice(i, 1);
  if (!frames.length) delete item.keyframes![prop];
  if (item.keyframes && !Object.keys(item.keyframes).length) delete item.keyframes;
  return true;
}

/** Splits every keyframe track at `at` seconds into two, keeping the motion. */
function splitKeyframes(item: Clip | AudioClip | Title, at: number): [Keyframe[] | undefined, Keyframe[] | undefined][] {
  return Object.entries(item.keyframes ?? {}).map(([, frames]) => {
    const list = frames as Keyframe[];
    const v = keyframeValue(list, at, list[0]?.v ?? 0);
    const left = [...list.filter((k) => k.t < at - EPS), { t: round6(at), v }];
    const right = [{ t: 0, v, e: list.filter((k) => k.t <= at).pop()?.e }, ...list.filter((k) => k.t > at + EPS).map((k) => ({ ...k, t: round6(k.t - at) }))];
    return [left, right];
  });
}

function applySplitKeyframes(left: Item, right: Item, at: number): void {
  const keys = Object.keys(left.keyframes ?? {}) as AnimatableProp[];
  if (!keys.length) return;
  const parts = splitKeyframes(left, at);
  left.keyframes = {};
  right.keyframes = {};
  keys.forEach((k, i) => {
    left.keyframes![k] = parts[i][0];
    right.keyframes![k] = parts[i][1];
  });
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

// ---------------------------------------------------------------- split

/** Cuts one item in two at `time`. Returns the id of the second part. */
export function splitItem(p: ProjectData, id: string, time: number, media?: MediaLookup): string | null {
  const ref = findRef(p, id);
  if (!ref || isLocked(p, ref)) return null;
  const t = snapFrame(time, p.fps);
  const start = ref.item.start;
  const end = itemEnd(ref.item);
  if (t - start < 1 / p.fps - EPS || end - t < 1 / p.fps - EPS) return null;
  const at = t - start;
  const newItemId = newId(ref.item.id.split('_')[0] || 'i');

  if (ref.kind === 'title') {
    const left = ref.item as Title;
    const right = clone(left);
    right.id = newItemId;
    right.start = t;
    right.end = left.end;
    left.end = t;
    delete right.animIn;
    delete left.animOut;
    left.fadeOut = 0;
    right.fadeIn = 0;
    if (left.words?.length) {
      const first = left.words.filter((w) => w.t + w.d / 2 < at);
      const rest = left.words.filter((w) => w.t + w.d / 2 >= at).map((w) => ({ ...w, t: round6(Math.max(0, w.t - at)) }));
      if (first.length && rest.length) {
        left.words = first;
        left.text = first.map((w) => w.text).join(' ');
        right.words = rest;
        right.text = rest.map((w) => w.text).join(' ');
      }
    }
    applySplitKeyframes(left, right, at);
    p.titles.push(right);
    return newItemId;
  }

  const left = ref.item as Clip;
  const right = clone(left);
  right.id = newItemId;
  const speed = speedOf(left);
  const isImage = media?.(left.mediaId)?.type === 'image';
  if (isImage) {
    left.out = round6(at);
    right.in = 0;
    right.out = round6(end - t);
  } else if (left.reversed) {
    const source = round6(left.out - at * speed);
    right.out = source;
    left.in = source;
  } else {
    const source = round6(left.in + at * speed);
    left.out = source;
    right.in = source;
  }
  right.start = t;
  left.fadeOut = 0;
  right.fadeIn = 0;
  delete left.animOut;
  delete right.animIn;
  delete (right as Clip).transition;
  applySplitKeyframes(left, right, at);
  if (ref.kind === 'audio') p.audio.push(right as AudioClip);
  else if (ref.kind === 'overlay') overlaysOf(p).push(right);
  else {
    p.clips.push(right);
    sortMain(p);
  }
  return newItemId;
}

/**
 * The blade: splits the given items at `time`, or, when none of them are under
 * the playhead, the main clip there (and attached sound).
 */
export function splitAt(p: ProjectData, time: number, ids: string[], media?: MediaLookup): string[] {
  const t = snapFrame(time, p.fps);
  const under = (r: ItemRef) => t > r.item.start + EPS && t < itemEnd(r.item) - EPS;
  let targets = allRefs(p).filter((r) => ids.includes(r.item.id) && under(r));
  if (!targets.length) targets = allRefs(p).filter((r) => r.kind === 'clip' && under(r));
  if (!targets.length) targets = allRefs(p).filter((r) => under(r));
  const created: string[] = [];
  for (const r of targets) {
    const id = splitItem(p, r.item.id, t, media);
    if (id) created.push(id);
  }
  cleanTransitions(p);
  return created;
}

// ---------------------------------------------------------------- delete

function removeByIds(p: ProjectData, ids: Set<string>): void {
  p.clips = p.clips.filter((c) => !ids.has(c.id));
  if (p.overlays) p.overlays = p.overlays.filter((c) => !ids.has(c.id));
  p.audio = p.audio.filter((c) => !ids.has(c.id));
  p.titles = p.titles.filter((c) => !ids.has(c.id));
}

/**
 * Deletes items. With `ripple`, main-track gaps left behind are closed; titles
 * and clips that sat entirely over a deleted clip go with it.
 */
export function deleteItems(p: ProjectData, ids: string[], ripple: boolean): void {
  const doomed = new Set(ids.filter((id) => {
    const r = findRef(p, id);
    return r && !isLocked(p, r);
  }));
  if (!doomed.size) return;
  const mains = sortByStart(p.clips.filter((c) => doomed.has(c.id)));
  if (ripple) {
    for (const c of mains) {
      for (const r of attachedTo(p, c)) if (itemEnd(r.item) <= clipEnd(c) + EPS) doomed.add(r.item.id);
    }
  }
  const ranges = mains.map((c) => [c.start, clipEnd(c)] as const);
  removeByIds(p, doomed);
  if (ripple) {
    for (let i = ranges.length - 1; i >= 0; i--) {
      const [s, e] = ranges[i];
      shiftAfter(p, e, -(e - s));
    }
  }
  tidy(p);
}

// ---------------------------------------------------------------- move

/** A free spot for a clip of `duration` near `wanted` on the main track. */
export function freeMainStart(p: ProjectData, wanted: number, duration: number, ignore: Set<string> = new Set()): number {
  const others = sortByStart(p.clips.filter((c) => !ignore.has(c.id)));
  wanted = Math.max(0, wanted);
  const overlaps = (s: number) => others.some((c) => s < clipEnd(c) - EPS && s + duration > c.start + EPS);
  // Free positions are frame aligned; places next to a clip are exact, because
  // rounding them to a frame could push the two clips into each other.
  const snapped = snapFrame(wanted, p.fps);
  if (!overlaps(snapped)) return snapped;
  if (!overlaps(wanted)) return round6(wanted);
  const candidates = [0, ...others.map(clipEnd), ...others.map((c) => c.start - duration)].filter((s) => s >= -EPS && !overlaps(Math.max(0, s)));
  if (!candidates.length) return round6(mainEnd(p));
  candidates.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted));
  return round6(Math.max(0, candidates[0]));
}

/**
 * Where a magnetic insert at `time` lands: before the first clip whose middle
 * is after it, directly behind the clip before.
 */
export function insertionPoint(p: ProjectData, time: number, ignore: Set<string> = new Set()): number {
  const others = sortByStart(p.clips.filter((c) => !ignore.has(c.id)));
  let at = 0;
  for (const c of others) {
    if (c.start + clipDuration(c) / 2 > time) return round6(Math.min(at, c.start));
    at = clipEnd(c);
  }
  // Past the last clip: a magnetic timeline has no room for a gap.
  return round6(at);
}

/** Puts new main-track clips (already sized) at `time`. */
export function insertMain(p: ProjectData, clips: Clip[], time: number, magnetic: boolean): void {
  const ids = new Set(clips.map((c) => c.id));
  const total = clips.reduce((n, c) => n + clipDuration(c), 0);
  let at: number;
  if (magnetic) {
    at = insertionPoint(p, time, ids);
    // Keep a gap that already sits before the next clip.
    const next = sortByStart(p.clips).find((c) => c.start >= at - EPS && !ids.has(c.id));
    if (next) shiftAfter(p, next.start, Math.max(0, at + total - next.start), ids);
  } else at = freeMainStart(p, time, total, ids);
  for (const c of clips) {
    c.start = round6(at);
    at = c.start + clipDuration(c);
    delete c.track;
    p.clips.push(c);
  }
  tidy(p);
}

export interface MoveOptions {
  magnetic: boolean;
  /** Change of track for overlays, audio and titles. */
  trackDelta?: number;
  /** Turn dragged clips into overlays on this track, or back into main clips. */
  toTrack?: { kind: 'clip' | 'overlay'; track: number };
}

/** Drags items by `delta` seconds. */
export function moveItems(p: ProjectData, ids: string[], delta: number, opts: MoveOptions): void {
  const moving = ids.map((id) => findRef(p, id)).filter((r): r is ItemRef => !!r && !isLocked(p, r));
  if (!moving.length) return;
  const movingIds = new Set(moving.map((r) => r.item.id));
  const mains = sortByStart(moving.filter((r) => r.kind === 'clip').map((r) => r.item as Clip));
  const others = moving.filter((r) => r.kind !== 'clip');
  const overlayClips = others.filter((r) => r.kind === 'overlay').map((r) => r.item as Clip);
  const targetKind = opts.toTrack?.kind;

  // Clips that change between the main track and an overlay track.
  if (targetKind === 'overlay' && mains.length) {
    const ranges = mains.map((c) => [c.start, clipEnd(c)] as const);
    removeByIds(p, new Set(mains.map((c) => c.id)));
    if (opts.magnetic) for (let i = ranges.length - 1; i >= 0; i--) shiftAfter(p, ranges[i][1], -(ranges[i][1] - ranges[i][0]), movingIds);
    for (const c of mains) {
      c.track = opts.toTrack!.track;
      delete c.transition;
      c.start = snapFrame(Math.max(0, c.start + delta), p.fps);
      overlaysOf(p).push(c);
    }
  } else if (targetKind === 'clip' && overlayClips.length) {
    const set = new Set(overlayClips.map((c) => c.id));
    p.overlays = overlaysOf(p).filter((c) => !set.has(c.id));
    const first = Math.min(...overlayClips.map((c) => c.start)) + delta;
    insertMain(p, sortByStart(overlayClips), first, opts.magnetic);
  }

  if (mains.length && targetKind !== 'overlay') {
    const first = Math.max(0, mains[0].start + delta);
    const attached = mains.map((c) => ({ start: c.start, items: attachedTo(p, c, movingIds) }));
    if (opts.magnetic) {
      // Take the clips out (closing their gaps), then put them back in at the drop point.
      const carried = attached.flatMap((a) => a.items.map((r) => r.item.id));
      const offsets = attached.map((a) => a.items.map((r) => r.item.start - a.start));
      const keep = new Set([...movingIds, ...carried]);
      const ranges = mains.map((c) => [c.start, clipEnd(c)] as const);
      p.clips = p.clips.filter((c) => !movingIds.has(c.id));
      for (let i = ranges.length - 1; i >= 0; i--) shiftAfter(p, ranges[i][1], -(ranges[i][1] - ranges[i][0]), keep);
      // The drop point is judged by the middle of the first dragged clip.
      const total = mains.reduce((n, c) => n + clipDuration(c), 0);
      const at = insertionPoint(p, first + clipDuration(mains[0]) / 2, movingIds);
      const next = sortByStart(p.clips).find((c) => c.start >= at - EPS);
      if (next) shiftAfter(p, next.start, Math.max(0, at + total - next.start), keep);
      let t = at;
      mains.forEach((c, i) => {
        c.start = round6(t);
        attached[i].items.forEach((r, j) => setStart(r.item, c.start + offsets[i][j]));
        t = c.start + clipDuration(c);
        p.clips.push(c);
      });
    } else {
      const span = clipEnd(mains[mains.length - 1]) - mains[0].start;
      const at = freeMainStart(p, first, span, movingIds);
      const d = at - mains[0].start;
      mains.forEach((c, i) => {
        c.start = round6(Math.max(0, c.start + d));
        for (const r of attached[i].items) shiftItem(r.item, d);
      });
    }
  }

  // Overlays, sound and titles move freely.
  const lowest = Math.min(...others.filter((r) => !(targetKind === 'clip' && r.kind === 'overlay')).map((r) => r.item.start));
  const d = Math.max(delta, -lowest);
  for (const r of others) {
    if (targetKind === 'clip' && r.kind === 'overlay') continue;
    setStart(r.item, snapFrame(r.item.start + d, p.fps));
    const min = r.kind === 'overlay' ? 1 : 0;
    if (opts.toTrack?.kind === 'overlay' && r.kind === 'overlay') (r.item as Clip).track = opts.toTrack.track;
    else if (opts.trackDelta) (r.item as Title).track = Math.max(min, trackOf(r) + opts.trackDelta);
  }
  tidy(p);
}

// ---------------------------------------------------------------- trim

export interface TrimLimits {
  /** Earliest and latest timeline time the dragged edge may reach. */
  min: number;
  max: number;
}

export function trimLimits(p: ProjectData, id: string, edge: 'start' | 'end', magnetic: boolean, media: MediaLookup): TrimLimits {
  const ref = findRef(p, id);
  const frame = 1 / p.fps;
  if (!ref) return { min: 0, max: 0 };
  const start = ref.item.start;
  const end = itemEnd(ref.item);
  let min = edge === 'start' ? 0 : start + frame;
  let max = edge === 'start' ? end - frame : start + MAX_LENGTH;
  if (ref.kind !== 'title') {
    const c = ref.item as Clip;
    const m = media(c.mediaId);
    const speed = speedOf(c);
    const length = m?.type === 'image' ? Infinity : (m?.duration ?? c.out);
    if (m?.type !== 'image') {
      // Extra source available before / after the part in use (on the timeline).
      const head = (c.reversed ? length - c.out : c.in) / speed;
      const tail = (c.reversed ? c.in : length - c.out) / speed;
      if (edge === 'start') min = Math.max(min, magnetic && ref.kind === 'clip' ? start - head : start - head);
      else max = Math.min(max, end + tail);
    } else if (edge === 'start') min = 0;
  }
  if (ref.kind === 'clip' && !magnetic) {
    const sorted = sortByStart(p.clips);
    const i = sorted.findIndex((c) => c.id === id);
    if (edge === 'start' && i > 0) min = Math.max(min, clipEnd(sorted[i - 1]));
    if (edge === 'end' && i < sorted.length - 1) max = Math.min(max, sorted[i + 1].start);
  }
  if (ref.kind === 'clip' && magnetic && edge === 'start') {
    // The start edge can be pulled left past the clip before: later clips ripple.
    const c = ref.item as Clip;
    const m = media(c.mediaId);
    if (m?.type === 'image') min = -MAX_LENGTH;
    else min = start - (c.reversed ? (m?.duration ?? c.out) - c.out : c.in) / speedOf(c);
  }
  return { min, max };
}

/**
 * Drags the start or end edge of an item to timeline time `to`. In magnetic
 * mode a main clip keeps its start and the following clips move instead.
 */
export function trimItem(p: ProjectData, id: string, edge: 'start' | 'end', to: number, opts: { magnetic: boolean; media: MediaLookup }): void {
  const ref = findRef(p, id);
  if (!ref || isLocked(p, ref)) return;
  const limits = trimLimits(p, id, edge, opts.magnetic, opts.media);
  // Clamped again after snapping: a limit need not lie on a frame.
  to = clamp(snapFrame(clamp(to, limits.min, limits.max), p.fps), limits.min, limits.max);
  const start = ref.item.start;
  const end = itemEnd(ref.item);
  const delta = edge === 'start' ? to - start : to - end;
  if (Math.abs(delta) < EPS) return;

  if (ref.kind === 'title') {
    const t = ref.item as Title;
    if (edge === 'start') {
      t.start = round6(Math.max(0, to));
      if (t.words) t.words = t.words.map((w) => ({ ...w, t: round6(Math.max(0, w.t - delta)) }));
    } else t.end = round6(to);
    return;
  }

  const c = ref.item as Clip;
  const speed = speedOf(c);
  const isImage = opts.media(c.mediaId)?.type === 'image';
  const ripple = ref.kind === 'clip' && opts.magnetic;
  const attached = ripple ? attachedTo(p, c) : [];
  if (edge === 'start') {
    if (isImage) c.out = round6(end - to);
    else if (c.reversed) c.out = round6(c.out - delta * speed);
    else c.in = round6(Math.max(0, c.in + delta * speed));
    if (c.keyframes) {
      for (const list of Object.values(c.keyframes)) for (const k of list ?? []) k.t = round6(Math.max(0, k.t - delta));
    }
    if (ripple) {
      // The clip stays put; its content and everything after moves.
      for (const r of attached) setStart(r.item, Math.max(c.start, r.item.start - delta));
      shiftAfter(p, end, clipEnd(c) - end, new Set([c.id, ...attached.map((r) => r.item.id)]));
    } else c.start = round6(to);
  } else {
    if (isImage) c.out = round6(to - start);
    else if (c.reversed) c.in = round6(Math.max(0, c.in - delta * speed));
    else c.out = round6(c.out + delta * speed);
    const length = opts.media(c.mediaId)?.duration;
    if (!isImage && length != null) c.out = Math.min(c.out, round6(length));
    // The following clips move by what the length really changed.
    if (ripple) shiftAfter(p, end, clipEnd(c) - end, new Set([c.id, ...attached.map((r) => r.item.id)]));
  }
  tidy(p);
}

/** Moves the cut between two touching main clips without changing the total length. */
export function rollEdit(p: ProjectData, leftId: string, rightId: string, to: number, media: MediaLookup): void {
  const a = p.clips.find((c) => c.id === leftId);
  const b = p.clips.find((c) => c.id === rightId);
  if (!a || !b) return;
  const cut = b.start;
  const lim = (c: Clip, edge: 'start' | 'end') => {
    const m = media(c.mediaId);
    if (m?.type === 'image') return Infinity;
    const speed = speedOf(c);
    const length = m?.duration ?? c.out;
    return edge === 'end' ? (c.reversed ? c.in : length - c.out) / speed : (c.reversed ? length - c.out : c.in) / speed;
  };
  const frame = 1 / p.fps;
  const min = Math.max(cut - (clipDuration(a) - frame), cut - lim(b, 'start'));
  const max = Math.min(cut + (clipDuration(b) - frame), cut + lim(a, 'end'));
  const t = clamp(snapFrame(clamp(to, min, max), p.fps), min, max);
  const delta = t - cut;
  if (Math.abs(delta) < EPS) return;
  if (media(a.mediaId)?.type === 'image') a.out = round6(t - a.start);
  else if (a.reversed) a.in = round6(a.in - delta * speedOf(a));
  else a.out = round6(a.out + delta * speedOf(a));
  if (media(b.mediaId)?.type === 'image') b.out = round6(clipEnd(b) - t);
  else if (b.reversed) b.out = round6(b.out - delta * speedOf(b));
  else b.in = round6(b.in + delta * speedOf(b));
  b.start = t;
  tidy(p);
}

/** Shifts which part of the source a clip shows, keeping it in place. */
export function slipItem(p: ProjectData, id: string, seconds: number, media: MediaLookup): void {
  const ref = findRef(p, id);
  if (!ref || ref.kind === 'title') return;
  const c = ref.item as Clip;
  const m = media(c.mediaId);
  if (!m || m.type === 'image' || m.duration == null) return;
  const d = clamp(seconds, -c.in, m.duration - c.out);
  c.in = round6(c.in + d);
  c.out = round6(c.out + d);
}

export function setSpeed(p: ProjectData, id: string, speed: number, magnetic: boolean): void {
  const ref = findRef(p, id);
  if (!ref || ref.kind === 'title' || isLocked(p, ref)) return;
  const c = ref.item as Clip;
  const before = clipDuration(c);
  const end = clipEnd(c);
  speed = clamp(speed, 0.05, 20);
  // At least one frame must remain.
  const maxSpeed = (c.out - c.in) * p.fps;
  c.speed = round6(Math.min(speed, maxSpeed));
  if (Math.abs(c.speed - 1) < 1e-4) delete c.speed;
  const after = clipDuration(c);
  const k = after / before;
  for (const list of Object.values(c.keyframes ?? {})) for (const f of list ?? []) f.t = round6(f.t * k);
  if (ref.kind === 'clip') {
    const delta = after - before;
    if (magnetic) shiftAfter(p, end, delta, new Set([c.id]));
    else {
      const next = sortByStart(p.clips).find((o) => o.id !== c.id && o.start >= end - EPS);
      if (next && clipEnd(c) > next.start) shiftAfter(p, next.start, clipEnd(c) - next.start, new Set([c.id]));
    }
  }
  tidy(p);
}

// ---------------------------------------------------------------- cut ranges

/** Sorts and joins overlapping ranges. */
export function mergeRanges(ranges: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    if (b - a < EPS) continue;
    const last = out[out.length - 1];
    if (last && a <= last[1] + EPS) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * Takes [a, b) out of the middle or an end of a title. Caption words spoken in
 * that time go with it. Returns false if nothing is left to show.
 */
function squeezeTitle(t: Title, a: number, b: number, fps: number): boolean {
  const map = (x: number) => (x <= a ? x : x >= b ? x - (b - a) : a);
  const start = t.start;
  const newStart = round6(map(start));
  const newEnd = round6(map(t.end));
  if (newEnd - newStart < 1 / fps - EPS) return false;
  const local = (x: number) => round6(Math.max(0, map(start + x) - newStart));
  if (t.words?.length) {
    // Only words that lie wholly in the cut are gone. Speech recognition often
    // stretches a word over the pause after it, which must not lose the word.
    const slack = 1 / fps;
    const kept = t.words.filter((w) => start + w.t < a - slack || start + w.t + w.d > b + slack);
    if (!kept.length) return false;
    const fewer = kept.length < t.words.length;
    t.words = kept.map((w) => ({ ...w, t: local(w.t), d: round6(local(w.t + w.d) - local(w.t)) }));
    if (fewer) t.text = t.words.map((w) => w.text).join(' ');
  }
  for (const frames of Object.values(t.keyframes ?? {})) for (const k of frames ?? []) k.t = local(k.t);
  t.start = newStart;
  t.end = newEnd;
  return true;
}

/**
 * Removes stretches of the timeline and closes them up (silence removal and
 * editing by transcript). Long music beds keep playing through the cuts.
 */
export function cutRanges(p: ProjectData, ranges: [number, number][], media?: MediaLookup): number {
  // Range ends next to a cut use the cut itself, so that no slivers remain.
  const edges = p.clips.flatMap((c) => [c.start, clipEnd(c)]);
  const align = (t: number) => edges.find((e) => Math.abs(e - t) <= 0.5 / p.fps) ?? snapFrame(t, p.fps);
  const frames = mergeRanges(ranges.map(([a, b]) => [align(a), align(b)] as [number, number]));
  let removed = 0;
  const oldEnd = mainEnd(p);
  const beds = new Set(
    p.audio.filter((a) => clipDuration(a) > 30 || (a.tag === 'music' && clipDuration(a) > 5)).map((a) => a.id),
  );
  for (let i = frames.length - 1; i >= 0; i--) {
    const [a, b] = frames[i];
    for (const t of [b, a]) {
      for (const r of allRefs(p)) {
        if (beds.has(r.item.id) || r.kind === 'title') continue;
        if (t > r.item.start + EPS && t < itemEnd(r.item) - EPS) splitItem(p, r.item.id, t, media);
      }
    }
    // Titles and captions have no footage to skip: they get shorter in one piece.
    const emptied = new Set<string>();
    for (const t of p.titles) {
      const overlaps = t.start < b - EPS && t.end > a + EPS;
      const inside = t.start >= a - EPS && t.end <= b + EPS;
      if (overlaps && !inside && !isLocked(p, { kind: 'title', item: t }) && !squeezeTitle(t, a, b, p.fps)) emptied.add(t.id);
    }
    removeByIds(p, emptied);
    const inside = allRefs(p)
      .filter((r) => !beds.has(r.item.id) && !isLocked(p, r) && r.item.start >= a - EPS && itemEnd(r.item) <= b + EPS)
      .map((r) => r.item.id);
    removeByIds(p, new Set(inside));
    for (const m of p.markers ?? []) if (m.time > a && m.time < b) m.time = a;
    shiftAfter(p, b, -(b - a), beds);
    removed += b - a;
  }
  // Music that ended with the video still ends with it.
  if (removed > 0) {
    for (const a of p.audio) {
      if (!beds.has(a.id) || clipEnd(a) > oldEnd + 0.5) continue;
      const end = Math.min(clipEnd(a), mainEnd(p));
      if (end > a.start + 1 / p.fps) a.out = round6(a.in + (end - a.start) * speedOf(a));
    }
  }
  tidy(p);
  return removed;
}

// ---------------------------------------------------------------- copy, paste, detach

export interface Clipboard {
  items: { kind: Kind; item: Item }[];
}

export function copyItems(p: ProjectData, ids: string[]): Clipboard {
  return { items: ids.map((id) => findRef(p, id)).filter((r): r is ItemRef => !!r).map((r) => ({ kind: r.kind, item: clone(r.item) })) };
}

/** Pastes copied items so that the earliest starts at `time`. Returns their ids. */
export function pasteItems(p: ProjectData, clip: Clipboard, time: number, magnetic: boolean): string[] {
  if (!clip.items.length) return [];
  const first = Math.min(...clip.items.map((c) => c.item.start));
  const ids: string[] = [];
  const mains: Clip[] = [];
  for (const { kind, item } of clip.items) {
    const copy = clone(item);
    copy.id = newId(kind === 'title' ? 't' : kind === 'audio' ? 'a' : 'c');
    ids.push(copy.id);
    const start = snapFrame(Math.max(0, time + item.start - first), p.fps);
    if (kind === 'clip') {
      delete (copy as Clip).transition;
      copy.start = start;
      mains.push(copy as Clip);
    } else {
      setStart(copy, start);
      if (kind === 'overlay') overlaysOf(p).push(copy as Clip);
      else if (kind === 'audio') p.audio.push(copy as AudioClip);
      else p.titles.push(copy as Title);
    }
  }
  if (mains.length) insertMain(p, sortByStart(mains), Math.max(0, time), magnetic);
  tidy(p);
  return ids;
}

/** Copies directly after the originals. */
export function duplicateItems(p: ProjectData, ids: string[], magnetic: boolean): string[] {
  const copy = copyItems(p, ids);
  if (!copy.items.length) return [];
  const end = Math.max(...copy.items.map((c) => itemEnd(c.item)));
  return pasteItems(p, copy, end, magnetic);
}

/** Puts a video clip's sound on its own audio lane. */
export function detachAudio(p: ProjectData, id: string, media: MediaLookup): string | null {
  const ref = findRef(p, id);
  if (!ref || (ref.kind !== 'clip' && ref.kind !== 'overlay')) return null;
  const c = ref.item as Clip;
  if (!media(c.mediaId)?.hasAudio || c.muted) return null;
  const a: AudioClip = {
    id: newId('a'),
    mediaId: c.mediaId,
    start: c.start,
    in: c.in,
    out: c.out,
    volume: c.volume,
    fadeIn: c.fadeIn,
    fadeOut: c.fadeOut,
    track: 0,
  };
  for (const k of ['speed', 'reversed', 'preservePitch', 'pan', 'normalize', 'denoise', 'voice'] as const) {
    if (c[k] !== undefined) (a as unknown as Record<string, unknown>)[k] = c[k];
  }
  if (c.keyframes?.volume) a.keyframes = { volume: clone(c.keyframes.volume) };
  a.track = freeTrack(p.audio, a.start, clipEnd(a), 0);
  c.muted = true;
  p.audio.push(a);
  return a.id;
}

// ---------------------------------------------------------------- tracks

/** The first track at or above `from` where nothing overlaps [start, end). */
export function freeTrack(items: { start: number; track?: number; id?: string; in?: number; out?: number; end?: number; speed?: number }[], start: number, end: number, from: number, ignore?: Set<string>): number {
  for (let track = from; ; track++) {
    const busy = items.some((i) => {
      if (ignore?.has(i.id ?? '')) return false;
      if ((i.track ?? from) !== track) return false;
      const e = i.end ?? i.start + (i.out! - i.in!) / (i.speed ?? 1);
      return start < e - EPS && end > i.start + EPS;
    });
    if (!busy) return track;
  }
}

/**
 * Assigns display rows: items keep their track, and ones that overlap within a
 * track are stacked into the next free row.
 */
export function layoutRows<T extends { id: string; start: number; track?: number }>(items: T[], end: (i: T) => number, base: number): { rows: Map<string, number>; count: number } {
  const rows = new Map<string, number>();
  const used: [number, number][][] = [];
  const sorted = [...items].sort((a, b) => (a.track ?? base) - (b.track ?? base) || a.start - b.start);
  for (const item of sorted) {
    let row = Math.max(0, (item.track ?? base) - base);
    const e = end(item);
    while (used[row]?.some(([s, f]) => item.start < f - EPS && e > s + EPS)) row++;
    (used[row] ??= []).push([item.start, e]);
    rows.set(item.id, row);
  }
  return { rows, count: used.length };
}

/** Removes a main-track gap: moves everything after it left. */
export function closeGap(p: ProjectData, at: number): void {
  const sorted = sortByStart(p.clips);
  const next = sorted.find((c) => c.start > at);
  if (!next) return;
  const prevEnd = Math.max(0, ...sorted.filter((c) => c.start < next.start).map(clipEnd));
  const gap = next.start - prevEnd;
  if (gap > EPS) shiftAfter(p, next.start, -gap);
  tidy(p);
}

/** Removes every gap of the main track. */
export function closeAllGaps(p: ProjectData): void {
  let at = 0;
  for (const c of sortByStart(p.clips)) {
    if (c.start - at > EPS) shiftAfter(p, c.start, at - c.start);
    at = clipEnd(c);
  }
  tidy(p);
}
