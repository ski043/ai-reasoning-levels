// Every timeline edit, as a plain function that changes a project (usually an immer draft).
// No UI in here, so it can be tested on its own.

import {
  type AudioClip,
  type Caption,
  type Clip,
  type Marker,
  type OverlayClip,
  type Project,
  type Shape,
  type Title,
  EPS,
  clamp,
  durationOf,
  endOf,
  keyframeValue,
  speedOf,
} from './model.ts';
import type { MediaMap } from './evaluate.ts';

export type ItemKind = 'clip' | 'overlay' | 'audio' | 'title' | 'shape' | 'caption';
export interface Ref {
  kind: ItemKind;
  id: string;
}
export type Item = Clip | OverlayClip | AudioClip | Title | Shape | Caption;

export interface EditOptions {
  /** Main track closes gaps and pushes later clips. */
  magnetic: boolean;
}

export const newId = (prefix = 'i'): string => `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;

export const snapFrame = (t: number, fps: number): number => Math.round(t * fps) / fps;
/** Keeps stored times tidy without moving them off their frame. */
export const tidy = (t: number): number => Math.round(t * 1e6) / 1e6;

export const isTimed = (kind: ItemKind): kind is 'title' | 'shape' | 'caption' => kind === 'title' || kind === 'shape' || kind === 'caption';
export const isMediaKind = (kind: ItemKind): kind is 'clip' | 'overlay' | 'audio' => !isTimed(kind);

export function listOf(p: Project, kind: ItemKind): Item[] {
  switch (kind) {
    case 'clip':
      return p.clips;
    case 'overlay':
      return (p.overlays ??= []);
    case 'audio':
      return p.audio;
    case 'title':
      return p.titles;
    case 'shape':
      return (p.shapes ??= []);
    case 'caption':
      return p.captions?.items ?? [];
  }
}

/** Like listOf, but never changes the project. */
export function itemsOf(p: Project, kind: ItemKind): readonly Item[] {
  switch (kind) {
    case 'clip':
      return p.clips;
    case 'overlay':
      return p.overlays ?? [];
    case 'audio':
      return p.audio;
    case 'title':
      return p.titles;
    case 'shape':
      return p.shapes ?? [];
    case 'caption':
      return p.captions?.items ?? [];
  }
}

export function findItem(p: Project, ref: Ref): Item | undefined {
  return itemsOf(p, ref.kind).find((i) => i.id === ref.id);
}

export function allRefs(p: Project): Ref[] {
  const kinds: ItemKind[] = ['clip', 'overlay', 'audio', 'title', 'shape', 'caption'];
  return kinds.flatMap((kind) => itemsOf(p, kind).map((i) => ({ kind, id: i.id })));
}

export function startOf(item: Item): number {
  return item.start;
}

export function finishOf(item: Item): number {
  return 'end' in item ? item.end : endOf(item);
}

export function spanOf(item: Item): number {
  return finishOf(item) - item.start;
}

function moveTo(item: Item, start: number): void {
  const t = tidy(Math.max(0, start));
  const delta = t - item.start;
  if ('end' in item) item.end = tidy(item.end + delta);
  item.start = t;
  if ('words' in item && item.words) for (const w of item.words) (w.start += delta), (w.end += delta);
}

export function sortClips(p: Project): void {
  p.clips.sort((a, b) => a.start - b.start);
}

export function sortedClips(p: Project): Clip[] {
  return [...p.clips].sort((a, b) => a.start - b.start);
}

export function mainEnd(p: Project): number {
  return p.clips.reduce((m, c) => Math.max(m, endOf(c)), 0);
}

export function clipAt(p: Project, t: number): Clip | undefined {
  return p.clips.find((c) => t >= c.start - EPS && t < endOf(c) - EPS);
}

// ---------------------------------------------------------------------------
// Things attached to the main track move with the clip they sit on.

interface Anchor {
  ref: Ref;
  anchorId: string;
  offset: number;
  anchorStart: number;
  anchorIn: number;
  anchorIndex: number;
}

function follows(kind: ItemKind, item: Item): boolean {
  if (kind === 'overlay' || kind === 'title' || kind === 'shape' || kind === 'caption') return true;
  // Sound effects and voice belong to the moment; music runs on its own.
  if (kind === 'audio') return (item as AudioClip).role === 'sfx' || (item as AudioClip).role === 'voice';
  return false;
}

function capture(p: Project, skip?: ItemKind): { anchors: Anchor[]; order: string[]; markers: { id: string; anchorId: string; offset: number; anchorIn: number }[] } {
  const clips = sortedClips(p);
  const under = (t: number) => clips.findIndex((c) => t >= c.start - EPS && t < endOf(c) - EPS);
  const anchors: Anchor[] = [];
  for (const kind of ['overlay', 'audio', 'title', 'shape', 'caption'] as const) {
    if (kind === skip) continue;
    for (const item of itemsOf(p, kind)) {
      if (!follows(kind, item)) continue;
      const i = under(item.start);
      if (i < 0) continue;
      const c = clips[i]!;
      anchors.push({ ref: { kind, id: item.id }, anchorId: c.id, offset: item.start - c.start, anchorStart: c.start, anchorIn: c.in, anchorIndex: i });
    }
  }
  const markers = (p.markers ?? []).flatMap((m) => {
    const i = under(m.t);
    return i < 0 ? [] : [{ id: m.id, anchorId: clips[i]!.id, offset: m.t - clips[i]!.start, anchorIn: clips[i]!.in }];
  });
  return { anchors, order: clips.map((c) => c.id), markers };
}

function restore(p: Project, snap: ReturnType<typeof capture>): void {
  const byId = new Map(p.clips.map((c) => [c.id, c]));
  const place = (anchorId: string, offset: number, anchorIn: number): number => {
    const c = byId.get(anchorId);
    if (c) {
      // Stay with the same moment of the footage when the head of the clip was trimmed.
      const trimmed = (c.in - anchorIn) / speedOf(c);
      return c.start + clamp(offset - trimmed, 0, Math.max(0, durationOf(c) - 1 / p.fps));
    }
    // The clip is gone: settle at the point where the gap closed.
    const index = snap.order.indexOf(anchorId);
    for (let i = index - 1; i >= 0; i--) {
      const before = byId.get(snap.order[i]!);
      if (before) return endOf(before);
    }
    return 0;
  };
  for (const a of snap.anchors) {
    const item = findItem(p, a.ref);
    if (item) moveTo(item, place(a.anchorId, a.offset, a.anchorIn));
  }
  for (const m of snap.markers) {
    const marker = p.markers?.find((x) => x.id === m.id);
    if (marker) marker.t = tidy(place(m.anchorId, m.offset, m.anchorIn));
  }
  // Followers that moved may now collide on their lane: give the later one another lane.
  if (p.overlays) resolveLanes(p.overlays);
  resolveLanes(p.audio);
  tidyCaptions(p);
}

/** Only one line of captions can be on screen, and each long enough to be read if there is room. */
function tidyCaptions(p: Project): void {
  if (!p.captions) return;
  const items = p.captions.items.sort((a, b) => a.start - b.start);
  for (let i = 0; i < items.length; i++) {
    const c = items[i]!;
    const next = items[i + 1]?.start ?? Infinity;
    if (c.end - c.start < 0.6) c.end = tidy(Math.min(c.start + 0.6, Math.max(c.end, next)));
    if (c.end > next) c.end = next;
  }
  p.captions.items = items.filter((c) => c.end - c.start > 0.5 / p.fps);
}

/**
 * Captions are the words of the footage, so they are cut along with it: what was said in a
 * removed stretch goes, and a line reaching into one gets shorter.
 */
function cutCaptions(p: Project, removed: [number, number][], closeGaps: boolean): void {
  if (!p.captions) return;
  const spans = [...removed].sort((a, b) => b[0] - a[0]);
  for (const [r0, r1] of spans) {
    p.captions.items = p.captions.items.filter((c) => {
      // Gone if it lies within the cut, or began inside it with next to nothing left over.
      const within = c.start >= r0 - 0.15 && c.end <= r1 + 0.15;
      const begunInside = c.start >= r0 - 1e-4 && c.start < r1 && c.end - r1 < 0.25;
      if (within || begunInside) return false;
      if (closeGaps) {
        const map = (t: number) => (t <= r0 ? t : t >= r1 ? t - (r1 - r0) : r0);
        c.start = tidy(map(c.start));
        c.end = tidy(map(c.end));
      }
      return true;
    });
  }
  tidyCaptions(p);
}

function resolveLanes(list: (OverlayClip | AudioClip)[]): void {
  const placed: (OverlayClip | AudioClip)[] = [];
  for (const item of [...list].sort((a, b) => (a.track ?? 1) - (b.track ?? 1) || a.start - b.start)) {
    const track = freeTrack(placed, item.start, endOf(item), item.track ?? 1);
    if (track !== (item.track ?? 1)) item.track = track;
    placed.push(item);
  }
}

/** Run an edit of the main track and let attached items follow it. */
export function withFollowers(p: Project, opts: EditOptions, edit: () => void, skip?: ItemKind): void {
  if (!opts.magnetic) return edit();
  const snap = capture(p, skip);
  edit();
  restore(p, snap);
}

// ---------------------------------------------------------------------------
// Lanes. Items on one lane never overlap on screen.

function overlaps(a0: number, a1: number, b0: number, b1: number): boolean {
  return a0 < b1 - 1e-4 && b0 < a1 - 1e-4;
}

/** The first track at or above `from` with room for [start, end). */
export function freeTrack(items: { id: string; track?: number; start: number }[], start: number, end: number, from = 1, ignore = new Set<string>()): number {
  for (let track = from; ; track++) {
    const busy = items.some((i) => !ignore.has(i.id) && (i.track ?? 1) === track && overlaps(start, end, i.start, finishOf(i as Item)));
    if (!busy) return track;
  }
}

/** Lane numbers for items without a fixed track (titles, shapes). */
export function packLanes(items: { id: string; start: number; end: number; track?: number }[]): Map<string, number> {
  const lanes: { start: number; end: number }[][] = [];
  const out = new Map<string, number>();
  const sorted = [...items].sort((a, b) => (a.track ?? 0) - (b.track ?? 0) || a.start - b.start);
  for (const item of sorted) {
    let lane = 0;
    while (lanes[lane]?.some((o) => overlaps(item.start, item.end, o.start, o.end))) lane++;
    (lanes[lane] ??= []).push(item);
    out.set(item.id, lane);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Adding

/** Where a clip dropped at time t would go on the main track. */
export function insertPoint(p: Project, t: number, ignore = new Set<string>()): number {
  const clips = sortedClips(p).filter((c) => !ignore.has(c.id));
  for (const c of clips) {
    const end = endOf(c);
    if (t < c.start) return Math.max(0, t);
    if (t < end) return t - c.start < end - t ? c.start : end;
  }
  return Math.max(0, t);
}

/** Put clips on the main track at (about) time t. Returns where the first one landed. */
export function insertClips(p: Project, clips: Clip[], t: number, opts: EditOptions): number {
  const length = clips.reduce((n, c) => n + durationOf(c), 0);
  let at: number;
  if (opts.magnetic) {
    at = insertPoint(p, Math.min(t, mainEnd(p)));
    withFollowers(p, opts, () => {
      for (const c of p.clips) if (c.start >= at - EPS) c.start = tidy(c.start + length);
      let cursor = at;
      for (const c of clips) {
        c.start = tidy(cursor);
        cursor += durationOf(c);
        p.clips.push(c);
      }
      sortClips(p);
    });
  } else {
    at = firstGap(p, t, length);
    let cursor = at;
    for (const c of clips) {
      c.start = tidy(cursor);
      cursor += durationOf(c);
      p.clips.push(c);
    }
    sortClips(p);
  }
  return at;
}

/** The first start at or after t where `length` seconds of the main track are free. */
export function firstGap(p: Project, t: number, length: number, ignore = new Set<string>()): number {
  let at = Math.max(0, t);
  for (const c of sortedClips(p)) {
    if (ignore.has(c.id)) continue;
    if (overlaps(at, at + length, c.start, endOf(c))) at = endOf(c);
  }
  return at;
}

export function addOverlay(p: Project, clip: OverlayClip): void {
  const list = (p.overlays ??= []);
  clip.track = freeTrack(list, clip.start, endOf(clip), Math.max(1, clip.track || 1));
  list.push(clip);
}

export function addAudio(p: Project, clip: AudioClip): void {
  clip.track = freeTrack(p.audio, clip.start, endOf(clip), Math.max(1, clip.track || 1));
  p.audio.push(clip);
}

// ---------------------------------------------------------------------------
// Removing

/** Delete items. With ripple, later main-track clips close the gaps left behind. */
export function deleteItems(p: Project, refs: Ref[], opts: EditOptions): void {
  const ids = new Set(refs.map((r) => `${r.kind}:${r.id}`));
  const gone = (kind: ItemKind) => (i: { id: string }) => !ids.has(`${kind}:${i.id}`);
  // Attached items that are being deleted anyway must not be moved first.
  if (p.overlays) p.overlays = p.overlays.filter(gone('overlay'));
  p.audio = p.audio.filter(gone('audio'));
  p.titles = p.titles.filter(gone('title'));
  if (p.shapes) p.shapes = p.shapes.filter(gone('shape'));
  if (p.captions) p.captions.items = p.captions.items.filter(gone('caption'));

  const removed = sortedClips(p).filter((c) => ids.has(`clip:${c.id}`));
  if (!removed.length) return;
  cutCaptions(
    p,
    removed.map((c) => [c.start, endOf(c)]),
    opts.magnetic,
  );
  withFollowers(
    p,
    opts,
    () => {
      if (opts.magnetic) {
        for (const c of p.clips) {
          const shift = removed.reduce((n, r) => (r.start < c.start - EPS ? n + durationOf(r) : n), 0);
          if (shift) c.start = tidy(Math.max(0, c.start - shift));
        }
      }
      p.clips = p.clips.filter(gone('clip'));
      sortClips(p);
    },
    'caption',
  );
}

// ---------------------------------------------------------------------------
// Splitting

function cutKeyframes(item: { keyframes?: Clip['keyframes'] }, at: number): [Clip['keyframes'], Clip['keyframes']] {
  const kf = item.keyframes;
  if (!kf) return [undefined, undefined];
  const left: NonNullable<Clip['keyframes']> = {};
  const right: NonNullable<Clip['keyframes']> = {};
  for (const [prop, frames] of Object.entries(kf) as [keyof typeof kf, NonNullable<(typeof kf)['x']>][]) {
    if (!frames?.length) continue;
    const here = keyframeValue(frames, at, frames[0]!.v);
    left[prop] = [...frames.filter((f) => f.t < at - 1e-4).map((f) => ({ ...f })), { t: tidy(at), v: here }];
    right[prop] = [{ t: 0, v: here }, ...frames.filter((f) => f.t > at + 1e-4).map((f) => ({ ...f, t: tidy(f.t - at) }))];
  }
  return [left, right];
}

/** Cut one item in two at time t. Returns the new right-hand part, or null if t is not inside. */
export function splitItem(p: Project, ref: Ref, t: number): Ref | null {
  const list = listOf(p, ref.kind);
  const index = list.findIndex((i) => i.id === ref.id);
  const item = list[index];
  if (!item) return null;
  const min = 0.5 / p.fps;
  if (t <= item.start + min || t >= finishOf(item) - min) return null;
  const at = t - item.start;
  const id = newId(ref.kind[0]);
  const right = structuredClone(plain(item)) as Item;
  right.id = id;
  if ('end' in item) {
    const r = right as Title | Shape | Caption;
    r.start = tidy(t);
    item.end = tidy(t);
    if (ref.kind === 'caption') {
      const c = item as Caption;
      const rc = r as Caption;
      const words = c.text.split(/\s+/).filter(Boolean);
      const spanBefore = at / (at + (rc.end - rc.start));
      const n = c.words?.length === words.length ? c.words.filter((w) => w.start < t).length : Math.round(words.length * spanBefore);
      const k = clamp(n, 1, Math.max(1, words.length - 1));
      if (c.words?.length === words.length) {
        rc.words = c.words.slice(k).map((w) => ({ ...w }));
        c.words = c.words.slice(0, k);
      }
      rc.text = words.slice(k).join(' ') || c.text;
      c.text = words.slice(0, k).join(' ');
    } else {
      (item as Title).animOut = null;
      (r as Title).animIn = null;
    }
  } else {
    const a = item as Clip;
    const b = right as Clip;
    const source = at * speedOf(a);
    const dur = durationOf(a);
    if (a.reversed) {
      // Reversed: the left part shows the end of the source range.
      b.out = tidy(a.out - source);
      a.in = tidy(a.out - source);
    } else {
      b.in = tidy(a.in + source);
      a.out = tidy(a.in + source);
    }
    if (isImageSpan(ref, a)) {
      a.in = 0;
      a.out = tidy(at);
      b.in = 0;
      b.out = tidy(dur - at);
    }
    b.start = tidy(t);
    b.fadeIn = 0;
    b.fadeOut = a.fadeOut;
    a.fadeOut = 0;
    a.fadeIn = Math.min(a.fadeIn, at);
    b.fadeOut = Math.min(b.fadeOut, dur - at);
    b.transition = null;
    a.animOut = null;
    b.animIn = null;
    const [lk, rk] = cutKeyframes(a, at);
    if (lk) (a.keyframes = lk), (b.keyframes = rk);
  }
  list.splice(index + 1, 0, right);
  return { kind: ref.kind, id };
}

/** Images have no source time: in is always 0 and out is the length shown. */
const images = new Set<string>();
export function rememberImages(media: MediaMap): void {
  images.clear();
  for (const m of media.values()) if (m.type === 'image') images.add(m.id);
}
function isImageSpan(ref: Ref, c: Clip): boolean {
  return ref.kind !== 'audio' && images.has(c.mediaId);
}

/** A copy without immer proxies. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Split the given items, or everything under t. Returns the new right-hand parts. */
export function splitAt(p: Project, t: number, refs?: Ref[]): Ref[] {
  const under = (ref: Ref) => {
    const i = findItem(p, ref);
    return i !== undefined && t > i.start + EPS && t < finishOf(i) - EPS;
  };
  let targets = (refs ?? []).filter(under);
  if (!targets.length) {
    const main = p.clips.find((c) => t > c.start && t < endOf(c));
    targets = main ? [{ kind: 'clip', id: main.id }] : allRefs(p).filter((r) => r.kind !== 'audio' && under(r));
    if (!main && !targets.length) targets = allRefs(p).filter(under);
  }
  return targets.map((r) => splitItem(p, r, t)).filter((r): r is Ref => r !== null);
}

// ---------------------------------------------------------------------------
// Trimming

export function sourceLimit(media: MediaMap, mediaId: string): number {
  const m = media.get(mediaId);
  return !m || m.type === 'image' || m.duration === null ? Infinity : m.duration;
}

/** The times an edge may be dragged to. */
export function trimRange(p: Project, ref: Ref, edge: 'start' | 'end', media: MediaMap, opts: EditOptions): [number, number] {
  const item = findItem(p, ref);
  if (!item) return [0, 0];
  const min = 1 / p.fps;
  const end = finishOf(item);
  if ('end' in item) return edge === 'start' ? [0, end - min] : [item.start + min, Infinity];
  const c = item as Clip;
  const speed = speedOf(c);
  const limit = sourceLimit(media, c.mediaId);
  const image = media.get(c.mediaId)?.type === 'image';
  // How much material is left beyond each edge, in timeline seconds.
  const head = image ? Infinity : (c.reversed ? limit - c.out : c.in) / speed;
  const tail = image ? Infinity : (c.reversed ? c.in : limit - c.out) / speed;
  // Video on one lane never overlaps; sound may, but keeping lanes clean is up to the move.
  const neighbours =
    ref.kind === 'clip'
      ? sortedClips(p).filter((x) => x.id !== ref.id)
      : ref.kind === 'overlay'
        ? (p.overlays ?? []).filter((x) => x.id !== ref.id && x.track === (c as OverlayClip).track)
        : [];
  if (edge === 'start') {
    let lo = Math.max(0, c.start - head);
    if (ref.kind === 'clip' && opts.magnetic) lo = c.start - head;
    else for (const n of neighbours) if (endOf(n) <= c.start + EPS) lo = Math.max(lo, endOf(n));
    return [lo, end - min];
  }
  let hi = end + tail;
  if (!(ref.kind === 'clip' && opts.magnetic)) for (const n of neighbours) if (n.start >= end - EPS) hi = Math.min(hi, n.start);
  return [c.start + min, hi];
}

/** Move one edge of an item to time t. In magnetic mode later main clips follow. */
export function trimItem(p: Project, ref: Ref, edge: 'start' | 'end', t: number, media: MediaMap, opts: EditOptions): void {
  const item = findItem(p, ref);
  if (!item) return;
  const [lo, hi] = trimRange(p, ref, edge, media, opts);
  t = tidy(clamp(t, lo, hi));
  if ('end' in item) {
    if (edge === 'start') item.start = t;
    else item.end = t;
    return;
  }
  const c = item as Clip;
  const speed = speedOf(c);
  const image = media.get(c.mediaId)?.type === 'image';
  const limit = sourceLimit(media, c.mediaId);
  const oldStart = c.start;
  const oldEnd = endOf(c);
  const apply = () => {
    if (edge === 'start') {
      const delta = (t - oldStart) * speed;
      if (image) c.out = tidy(Math.max(1 / p.fps, c.out - (t - oldStart)));
      else if (c.reversed) c.out = tidy(clamp(c.out - delta, c.in, limit));
      else c.in = tidy(clamp(c.in + delta, 0, c.out));
      // In magnetic mode the clip stays put and everything after it moves instead.
      if (!(ref.kind === 'clip' && opts.magnetic)) c.start = tidy(Math.max(0, t));
    } else {
      const delta = (t - oldEnd) * speed;
      if (image) c.out = tidy(t - oldStart);
      else if (c.reversed) c.in = tidy(clamp(c.in - delta, 0, c.out));
      else c.out = tidy(clamp(c.out + delta, c.in, limit));
    }
    const dur = durationOf(c);
    c.fadeIn = Math.min(c.fadeIn, dur);
    c.fadeOut = Math.min(c.fadeOut, dur);
  };
  if (ref.kind !== 'clip') return apply();
  withFollowers(p, opts, () => {
    apply();
    if (opts.magnetic) {
      const change = c.start + durationOf(c) - oldEnd;
      for (const other of p.clips) if (other.id !== c.id && other.start >= oldEnd - 1e-4) other.start = tidy(other.start + change);
    }
    sortClips(p);
  });
}

/** Q and W: throw away everything before (or after) the playhead in the clip under it. */
export function trimToPlayhead(p: Project, side: 'start' | 'end', t: number, media: MediaMap, opts: EditOptions, selected?: Ref): number | null {
  const ref = selected ?? (clipAt(p, t) ? { kind: 'clip' as const, id: clipAt(p, t)!.id } : undefined);
  const item = ref && findItem(p, ref);
  if (!ref || !item || t <= item.start || t >= finishOf(item)) return null;
  const at = item.start;
  trimItem(p, ref, side, t, media, opts);
  // After rippling away the head, the playhead belongs at the new cut.
  return side === 'start' && ref.kind === 'clip' && opts.magnetic ? at : t;
}

/** Slide the source under a clip without moving the clip. */
export function slipItem(p: Project, ref: Ref, delta: number, media: MediaMap): void {
  const c = findItem(p, ref) as Clip | undefined;
  if (!c || isTimed(ref.kind) || media.get(c.mediaId)?.type === 'image') return;
  const d = clamp(delta * speedOf(c) * (c.reversed ? -1 : 1), -c.in, sourceLimit(media, c.mediaId) - c.out);
  c.in = tidy(c.in + d);
  c.out = tidy(c.out + d);
}

// ---------------------------------------------------------------------------
// Moving

/** Drop main-track clips at time t: magnetic mode reorders, free mode finds room. */
export function moveClips(p: Project, ids: string[], delta: number, opts: EditOptions): void {
  const moving = sortedClips(p).filter((c) => ids.includes(c.id));
  if (!moving.length || Math.abs(delta) < EPS) return;
  const first = moving[0]!;
  const target = Math.max(0, first.start + delta);
  if (!opts.magnetic) {
    const ignore = new Set(ids);
    const length = endOf(moving[moving.length - 1]!) - first.start;
    const at = firstGap(p, target, length, ignore);
    const shift = at - first.start;
    for (const c of moving) c.start = tidy(c.start + shift);
    sortClips(p);
    return;
  }
  withFollowers(p, opts, () => {
    const rest = sortedClips(p).filter((c) => !ids.includes(c.id));
    // The dragged block passes a neighbour once its leading edge crosses that neighbour's middle,
    // judged by where the neighbours were when the drag began. Its own length does not matter.
    const edge = delta < 0 ? target : target + moving.reduce((n, c) => n + durationOf(c), 0);
    const passed = rest.findIndex((c) => edge < c.start + durationOf(c) / 2);
    // Close the holes the clips leave.
    for (const c of rest) {
      const shift = moving.reduce((n, m) => (m.start < c.start - EPS ? n + durationOf(m) : n), 0);
      c.start = tidy(Math.max(0, c.start - shift));
    }
    const index = passed < 0 ? rest.length : passed;
    const at = index === 0 ? Math.min(rest[0]?.start ?? 0, target) : endOf(rest[index - 1]!);
    const length = moving.reduce((n, c) => n + durationOf(c), 0);
    for (let i = index; i < rest.length; i++) rest[i]!.start = tidy(rest[i]!.start + length);
    let cursor = at;
    for (const c of moving) {
      c.start = tidy(cursor);
      cursor += durationOf(c);
      if (c.transition && index === 0) c.transition = null;
    }
    p.clips = [...rest, ...moving];
    sortClips(p);
  });
}

/** Move anything that is not on the main track. trackDelta applies to overlays and audio. */
export function moveItems(p: Project, refs: Ref[], delta: number, trackDelta = 0): void {
  const items = refs.map((r) => ({ ref: r, item: findItem(p, r)! })).filter((x) => x.item && x.ref.kind !== 'clip');
  if (!items.length) return;
  const earliest = Math.min(...items.map((x) => x.item.start));
  const d = Math.max(delta, -earliest);
  const ids = new Set(items.map((x) => x.item.id));
  for (const { ref, item } of items) {
    moveTo(item, item.start + d);
    if (ref.kind === 'overlay' || ref.kind === 'audio') {
      const t = item as OverlayClip;
      const list = (ref.kind === 'overlay' ? p.overlays! : p.audio) as { id: string; track?: number; start: number }[];
      const wanted = Math.max(1, (t.track ?? 1) + trackDelta);
      ids.delete(item.id);
      t.track = freeTrack(list, item.start, finishOf(item), wanted, new Set([...ids, item.id]));
    }
  }
}

/** Move a main clip up onto an overlay track, or an overlay down into the main track. */
export function liftToOverlay(p: Project, id: string, start: number, track: number, opts: EditOptions): Ref | null {
  const clip = p.clips.find((c) => c.id === id);
  if (!clip) return null;
  const copy = plain(clip) as OverlayClip;
  deleteItems(p, [{ kind: 'clip', id }], opts);
  copy.start = tidy(Math.max(0, start));
  copy.track = track;
  delete copy.transition;
  delete copy.backdrop;
  addOverlay(p, copy);
  return { kind: 'overlay', id };
}

export function dropToMain(p: Project, id: string, start: number, opts: EditOptions): Ref | null {
  const clip = p.overlays?.find((c) => c.id === id);
  if (!clip) return null;
  const { track: _track, ...copy } = plain(clip);
  p.overlays = p.overlays!.filter((c) => c.id !== id);
  insertClips(p, [copy as Clip], start, opts);
  return { kind: 'clip', id };
}

// ---------------------------------------------------------------------------
// Speed, copies, audio

export function setSpeed(p: Project, ref: Ref, speed: number, opts: EditOptions): void {
  const c = findItem(p, ref) as Clip | undefined;
  if (!c || isTimed(ref.kind)) return;
  const oldEnd = endOf(c);
  const apply = () => {
    const ratio = speedOf(c) / clamp(speed, 0.1, 16);
    c.speed = clamp(speed, 0.1, 16);
    c.fadeIn = tidy(c.fadeIn * ratio);
    c.fadeOut = tidy(c.fadeOut * ratio);
    if (ref.kind === 'clip') {
      if (opts.magnetic) {
        const change = endOf(c) - oldEnd;
        for (const o of p.clips) if (o.id !== c.id && o.start >= oldEnd - 1e-4) o.start = tidy(o.start + change);
      } else {
        // Never run into the next clip.
        const next = sortedClips(p).find((o) => o.id !== c.id && o.start >= c.start);
        if (next && endOf(c) > next.start) {
          if (c.reversed) c.in = tidy(c.out - (next.start - c.start) * speedOf(c));
          else c.out = tidy(c.in + (next.start - c.start) * speedOf(c));
        }
      }
    }
  };
  if (ref.kind !== 'clip') {
    apply();
    if (ref.kind === 'overlay') resolveLanes(p.overlays!);
    return;
  }
  withFollowers(p, opts, apply);
}

export interface Clipboard {
  items: { kind: ItemKind; item: Item }[];
}

export function copyItems(p: Project, refs: Ref[]): Clipboard {
  return { items: refs.flatMap((r) => (findItem(p, r) ? [{ kind: r.kind, item: plain(findItem(p, r)!) }] : [])) };
}

/** Paste at time t, keeping the items' spacing. */
export function pasteItems(p: Project, clipboard: Clipboard, t: number, opts: EditOptions): Ref[] {
  if (!clipboard.items.length) return [];
  const base = Math.min(...clipboard.items.map((i) => i.item.start));
  const out: Ref[] = [];
  const clips: Clip[] = [];
  for (const { kind, item } of clipboard.items) {
    const copy = plain(item);
    copy.id = newId(kind[0]);
    const start = tidy(t + copy.start - base);
    if (kind === 'clip') clips.push(copy as Clip);
    else {
      moveTo(copy, start);
      if (kind === 'overlay') addOverlay(p, copy as OverlayClip);
      else if (kind === 'audio') addAudio(p, copy as AudioClip);
      else if (kind === 'caption') {
        if (!p.captions) continue;
        p.captions.items.push(copy as Caption);
        p.captions.items.sort((a, b) => a.start - b.start);
      } else listOf(p, kind).push(copy);
    }
    out.push({ kind, id: copy.id });
  }
  if (clips.length) {
    clips.sort((a, b) => a.start - b.start);
    insertClips(p, clips, t, opts);
  }
  return out;
}

export function duplicateItems(p: Project, refs: Ref[], opts: EditOptions): Ref[] {
  const board = copyItems(p, refs);
  if (!board.items.length) return [];
  const after = Math.max(...board.items.map((i) => finishOf(i.item)));
  return pasteItems(p, board, after, opts);
}

/** Put a video clip's sound on an audio track of its own and silence the clip. */
export function detachAudio(p: Project, ref: Ref): Ref | null {
  const c = findItem(p, ref) as Clip | undefined;
  if (!c || (ref.kind !== 'clip' && ref.kind !== 'overlay') || c.muted) return null;
  const id = newId('a');
  addAudio(p, {
    id,
    mediaId: c.mediaId,
    start: c.start,
    in: c.in,
    out: c.out,
    volume: c.volume,
    fadeIn: c.fadeIn,
    fadeOut: c.fadeOut,
    speed: c.speed,
    reversed: c.reversed,
    preservePitch: c.preservePitch,
    fx: c.fx ? { ...c.fx } : undefined,
    keyframes: c.keyframes?.volume ? { volume: c.keyframes.volume.map((k) => ({ ...k })) } : undefined,
    role: 'voice',
    track: 1,
  });
  c.muted = true;
  return { kind: 'audio', id };
}

/**
 * Cut the given source ranges (seconds in the file) out of a clip, closing up after each.
 * Used by silence removal and by deleting words in the transcript.
 */
export function removeSourceRanges(p: Project, ref: Ref, ranges: [number, number][], opts: EditOptions): number {
  const c = findItem(p, ref) as Clip | undefined;
  if (!c || isTimed(ref.kind) || c.reversed) return 0;
  const speed = speedOf(c);
  const inside = ranges
    .map(([a, b]) => [Math.max(a, c.in), Math.min(b, c.out)] as [number, number])
    .filter(([a, b]) => b - a > 1 / p.fps)
    .sort((a, b) => b[0] - a[0]);
  let removed = 0;
  // Work from the back, so earlier positions stay where they are.
  for (const [a, b] of inside) {
    const start = findItem(p, ref)!.start;
    const origin = (findItem(p, ref) as Clip).in;
    const t0 = snapFrame(start + (a - origin) / speed, p.fps);
    const t1 = snapFrame(start + (b - origin) / speed, p.fps);
    if (t1 - t0 < 1 / p.fps) continue;
    const item = findItem(p, ref)!;
    const end = finishOf(item);
    let victim: Ref | null = null;
    if (t1 < end - 0.5 / p.fps) splitItem(p, ref, t1);
    if (t0 > start + 0.5 / p.fps) victim = splitItem(p, ref, t0);
    else victim = ref;
    if (!victim) continue;
    deleteItems(p, [victim], opts);
    removed += t1 - t0;
    if (victim === ref) break;
  }
  return removed;
}

// ---------------------------------------------------------------------------
// Markers

export function addMarker(p: Project, t: number, label = ''): Marker {
  const marker = { id: newId('m'), t: tidy(t), label };
  (p.markers ??= []).push(marker);
  p.markers.sort((a, b) => a.t - b.t);
  return marker;
}

/** Every cut and edge, for jumping and snapping. */
export function editPoints(p: Project, ignore = new Set<string>()): number[] {
  const set = new Set<number>([0]);
  for (const ref of allRefs(p)) {
    if (ignore.has(ref.id)) continue;
    const i = findItem(p, ref)!;
    set.add(tidy(i.start));
    set.add(tidy(finishOf(i)));
  }
  for (const m of p.markers ?? []) if (!ignore.has(m.id)) set.add(m.t);
  return [...set].sort((a, b) => a - b);
}

/** Snap t (or one of its companions) to the nearest point within `within` seconds. */
export function snapDelta(points: number[], edges: number[], delta: number, within: number): { delta: number; at: number | null } {
  let best: { delta: number; at: number | null } = { delta, at: null };
  let distance = within;
  for (const edge of edges) {
    for (const point of points) {
      const d = Math.abs(edge + delta - point);
      if (d < distance) {
        distance = d;
        best = { delta: point - edge, at: point };
      }
    }
  }
  return best;
}
