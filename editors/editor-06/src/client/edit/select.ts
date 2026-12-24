// Questions about a project: what lies where, what to snap to, where the next cut is. The answers for one project
// object are worked out once and kept, so components can ask as often as they like.
import { anyEnd, isTitle, itemLength, localOf, projectDuration, timeToFrame } from '@shared/timing';
import type { AnyItem, Clip, MediaItem, Overlay, Project, Title, TrackMeta } from '@shared/types';
import type { Kind } from './work';

export interface Placed { id: string; kind: Kind; item: AnyItem; /** 'main', 'v1', 'a1', .. */ track: string; start: number; end: number }

interface Index { byId: Map<string, Placed>; tracks: Map<string, Placed[]> }
const cache = new WeakMap<Project, Index>();

function indexOf(p: Project): Index {
  const hit = cache.get(p);
  if (hit) return hit;
  const out: Index = { byId: new Map(), tracks: new Map() };
  const add = (kind: Kind, item: AnyItem, track: string) => {
    const placed: Placed = { id: item.id, kind, item, track, start: item.start, end: anyEnd(item) };
    out.byId.set(item.id, placed);
    const list = out.tracks.get(track);
    if (list) list.push(placed); else out.tracks.set(track, [placed]);
  };
  for (const c of p.clips) add('clip', c, 'main');
  for (const o of p.overlays ?? []) add('overlay', o, `v${o.track}`);
  for (const t of p.titles) add('title', t, `v${t.track ?? 1}`);
  for (const a of p.audio) add('audio', a, `a${a.track ?? 1}`);
  for (const list of out.tracks.values()) list.sort((a, b) => a.start - b.start);
  cache.set(p, out);
  return out;
}

export const findItem = (p: Project, id: string): Placed | undefined => indexOf(p).byId.get(id);
export const findItems = (p: Project, ids: Iterable<string>): Placed[] => [...ids].map((id) => indexOf(p).byId.get(id)).filter((x) => x !== undefined);
export const allItems = (p: Project): Placed[] => [...indexOf(p).byId.values()];
/** Items on one track from left to right. */
export const itemsOn = (p: Project, track: string): Placed[] => indexOf(p).tracks.get(track) ?? [];

export interface TrackRow { key: string; lane: 'v' | 'main' | 'a'; /** Place counted from the main track, as people see it. The key can hold a higher one. */ number: number; meta: TrackMeta; items: Placed[] }
const rowCache = new WeakMap<Project, TrackRow[]>();
const NO_META: TrackMeta = {};

/** The tracks as they are shown, from top (in front) to bottom. Empty ones only if they have been added on purpose. */
export function trackRows(p: Project): TrackRow[] {
  const hit = rowCache.get(p);
  if (hit) return hit;
  const { tracks } = indexOf(p);
  const keys = new Set([...tracks.keys(), ...Object.keys(p.tracks ?? {})]);
  const row = (key: string, l: TrackRow['lane'], number: number): TrackRow => ({ key, lane: l, number, meta: p.tracks?.[key] ?? NO_META, items: tracks.get(key) ?? [] });
  const lane = (l: 'v' | 'a') => [...keys].filter((k) => k[0] === l && Number(k.slice(1)) > 0).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).map((key, i) => row(key, l, i + 1));
  const rows = [...lane('v').reverse(), row('main', 'main', 0), ...lane('a')];
  rowCache.set(p, rows);
  return rows;
}

export const isTrackLocked = (p: Project, track: string): boolean => !!p.tracks?.[track]?.locked;

/** An edge of an item, or the cut where item `id` begins and the one before it on the same track ends. */
export interface EdgeRef { id: string; edge: 'start' | 'end' | 'cut' }

/** The item that ends exactly where this one starts, on the same track. */
export function itemBefore(p: Project, id: string): Placed | undefined {
  const x = findItem(p, id), row = x ? itemsOn(p, x.track) : [], before = x && row[row.indexOf(x) - 1];
  return before && meet(p, before, x) ? before : undefined;
}
const meet = (p: Project, a: Placed, b: Placed) => timeToFrame(a.end, p.fps) === timeToFrame(b.start, p.fps);
export const hasEdge = (p: Project, e: EdgeRef): boolean => (e.edge === 'cut' ? !!itemBefore(p, e.id) : !!findItem(p, e.id));
/** Where an edge lies, in seconds. */
export function edgeTime(p: Project, e: EdgeRef): number | undefined {
  const x = findItem(p, e.id);
  return x && (e.edge === 'end' ? x.end : x.start);
}
/** The edges of a track from left to right. Where two items touch: the end of the first, the cut, the start of the second. */
export const edgesOn = (p: Project, track: string): EdgeRef[] => itemsOn(p, track).flatMap((x, i, row): EdgeRef[] =>
  [...(i && meet(p, row[i - 1], x) ? [{ id: x.id, edge: 'cut' as const }] : []), { id: x.id, edge: 'start' }, { id: x.id, edge: 'end' }]);

/** Items at a moment, front to back, sounds last. An item covers its first frame but not the one after its last. */
export function itemsAt(p: Project, time: number): Placed[] {
  const f = timeToFrame(time, p.fps);
  return trackRows(p).flatMap((row) => { const hit = atFrame(row.items, f, p.fps); return hit ? [hit] : []; });
}

function atFrame(items: Placed[], f: number, fps: number): Placed | undefined {
  let lo = 0, hi = items.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (timeToFrame(items[m].start, fps) <= f) lo = m + 1; else hi = m; }
  const hit = items[lo - 1];
  return hit && timeToFrame(hit.end, fps) > f ? hit : undefined;
}

/** The clip of the main track at a moment. */
export const clipAt = (p: Project, time: number): Placed | undefined => atFrame(itemsOn(p, 'main'), timeToFrame(time, p.fps), p.fps);

/** Main clip an item belongs to: the one under its start. */
export function anchorOf(p: Project, id: string): Placed | undefined {
  const it = findItem(p, id);
  return it && it.kind !== 'clip' ? clipAt(p, it.start) : undefined;
}
/** Items on other tracks that travel with a main clip. */
export const attachedTo = (p: Project, clipId: string): Placed[] =>
  allItems(p).filter((x) => x.kind !== 'clip' && clipAt(p, x.start)?.id === clipId);

/** Sounds, titles and what lies over the clips can stay in place, unless they are linked to a clip and belong to it. */
export function canPin(p: Project, id: string): boolean {
  const x = findItem(p, id);
  return !!x && x.kind !== 'clip' && !(x.item.group && p.clips.some((c) => c.group === x.item.group));
}

/**
 * Where second `source` of a file is seen: in item `id`, or if that was divided or replaced in the meantime, in the piece
 * nearest to `near` that shows it now. null when it is seen nowhere any more.
 */
export function findPicture(p: Project, o: { id: string; mediaId: string; source: number; near: number }): { id: string; time: number } | null {
  let best: { id: string; time: number } | null = null;
  for (const x of allItems(p)) {
    const it = x.item as Clip;
    if ((x.kind !== 'clip' && x.kind !== 'overlay') || it.mediaId !== o.mediaId || o.source < it.in - 1e-6 || o.source > it.out + 1e-6 || isTrackLocked(p, x.track)) continue;
    const time = x.start + localOf(it, o.source);
    if (x.id === o.id) return { id: x.id, time };
    if (!best || Math.abs(time - o.near) < Math.abs(best.time - o.near)) best = { id: x.id, time };
  }
  return best;
}

/** The items plus everything linked to them. */
export function withLinked(p: Project, ids: Iterable<string>): string[] {
  const out = new Set(ids), groups = new Set<string>();
  for (const x of findItems(p, out)) if (x.item.group) groups.add(x.item.group);
  if (groups.size) for (const x of allItems(p)) if (x.item.group && groups.has(x.item.group)) out.add(x.id);
  return [...out];
}

/** Ids of all items between two moments on the given tracks (all if left out): for selecting with a box. */
export const itemsBetween = (p: Project, from: number, to: number, tracks?: Iterable<string>): string[] => {
  const only = tracks && new Set(tracks);
  return allItems(p).filter((x) => x.start < to && x.end > from && (!only || only.has(x.track))).map((x) => x.id);
};

/** Files used by the project. */
export const usedMedia = (p: Project): Set<string> => {
  const out = new Set<string>();
  for (const list of [p.clips, p.overlays ?? [], p.audio] as { mediaId?: string }[][]) for (const x of list) if (x.mediaId) out.add(x.mediaId);
  return out;
};

/** Name to show on an item. */
export function itemName(item: AnyItem, media: (id: string) => Pick<MediaItem, 'name'> | undefined): string {
  if (item.name) return item.name;
  if (isTitle(item)) return item.text.trim().replace(/\s+/g, ' ') || 'Title';
  const o = item as Overlay;
  if (o.kind === 'shape') return 'Shape';
  if (o.kind === 'adjust') return 'Adjustment';
  if (o.kind === 'blur') return 'Hidden area';
  return media((item as Clip).mediaId)?.name ?? 'Missing file';
}

export const itemDuration = (item: AnyItem): number => (isTitle(item) ? (item as Title).end - item.start : itemLength(item as Clip));

/** Beats found in an item's file that can be heard in it, in seconds on the timeline. */
export function beatTimes(item: AnyItem): number[] {
  const it = item as Clip;
  if (!it.beats?.length) return [];
  const times = it.beats.filter((b) => b >= it.in && b <= it.out).map((b) => it.start + localOf(it, b));
  return it.reverse ? times.reverse() : times;
}

// ---------------------------------------------------------------- snapping

export interface SnapPoint { t: number; kind: 'edge' | 'playhead' | 'marker' | 'beat' | 'start' | 'end' | 'keyframe'; id?: string }

export interface SnapSources {
  /** Items that are being moved and must not snap to themselves. */
  exclude?: Iterable<string>;
  playhead?: number;
  /** Other times worth snapping to, besides the beats that items carry. */
  beats?: Iterable<number>;
  /** Only this part of the timeline. */
  from?: number; to?: number;
}

/** Everything an edge can snap to, sorted by time. */
export function snapPoints(p: Project, o: SnapSources = {}): SnapPoint[] {
  const skip = new Set(o.exclude), from = o.from ?? -Infinity, to = o.to ?? Infinity;
  const out: SnapPoint[] = [{ t: 0, kind: 'start' }];
  for (const x of allItems(p)) {
    if (skip.has(x.id)) continue;
    out.push({ t: x.start, kind: 'edge', id: x.id }, { t: x.end, kind: 'edge', id: x.id });
    for (const t of beatTimes(x.item)) out.push({ t, kind: 'beat', id: x.id });
  }
  for (const m of p.markers ?? []) out.push({ t: m.t, kind: 'marker', id: m.id });
  for (const t of o.beats ?? []) out.push({ t, kind: 'beat' });
  if (o.playhead !== undefined) out.push({ t: o.playhead, kind: 'playhead' });
  return out.filter((s) => s.t >= from && s.t <= to).sort((a, b) => a.t - b.t);
}

/** Nearest point within `tolerance` seconds. Between equally near ones the playhead wins, then markers. */
export function snap(time: number, points: SnapPoint[], tolerance: number): { time: number; point: SnapPoint | null } {
  let lo = 0, hi = points.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (points[m].t < time - tolerance) lo = m + 1; else hi = m; }
  const rank = (s: SnapPoint) => (s.kind === 'playhead' ? 0 : s.kind === 'marker' ? 1 : s.kind === 'edge' ? 2 : 3);
  let best: SnapPoint | null = null;
  for (let i = lo; i < points.length && points[i].t <= time + tolerance; i++) {
    const s = points[i], d = Math.abs(s.t - time), b = best ? Math.abs(best.t - time) : Infinity;
    if (d < b - 1e-6 || (Math.abs(d - b) <= 1e-6 && best && rank(s) < rank(best))) best = s;
  }
  return best ? { time: best.t, point: best } : { time, point: null };
}

/** Snaps something that is being moved: whichever of its edges is nearest to a point decides. */
export function snapSpan(start: number, length: number, points: SnapPoint[], tolerance: number): { start: number; point: SnapPoint | null } {
  const a = snap(start, points, tolerance), b = snap(start + length, points, tolerance);
  const da = a.point ? Math.abs(a.time - start) : Infinity, db = b.point ? Math.abs(b.time - start - length) : Infinity;
  if (da === Infinity && db === Infinity) return { start, point: null };
  return da <= db ? { start: a.time, point: a.point } : { start: Math.max(0, b.time - length), point: b.point };
}

/** Where dropped clips would go on the main track with the magnet on: the nearest cut that is left without `moving`, or a place where one of them was. */
export function insertionTime(p: Project, time: number, moving: Iterable<string> = []): number {
  const skip = new Set(moving);
  // `closed` is the cut's place once the moving clips have left, `shown` where it is on screen now.
  let left = 0, closed = 0, shown = 0;
  for (const x of itemsOn(p, 'main')) {
    const moves = skip.has(x.id);
    for (const e of moves ? [x.start] : [x.start, x.end]) if (Math.abs(e - left - time) < Math.abs(closed - time) - 1e-9) { closed = e - left; shown = e; }
    if (moves) left += x.end - x.start;
  }
  return shown;
}

/** Next (1) or previous (-1) cut from a moment: clip edges, and all edges where there are no clips. */
export function editPoint(p: Project, time: number, dir: 1 | -1): number {
  const main = itemsOn(p, 'main'), f = timeToFrame(time, p.fps);
  const edges = (main.length ? main : allItems(p)).flatMap((x) => [x.start, x.end]);
  edges.push(0, projectDuration(p));
  let best: number | null = null;
  for (const t of edges) {
    const e = timeToFrame(t, p.fps);
    if (dir > 0 ? e > f && (best === null || t < best) : e < f && (best === null || t > best)) best = t;
  }
  return best ?? (dir > 0 ? projectDuration(p) : 0);
}

/** Next or previous keyframe of an item, in seconds on the timeline. */
export function keyframeNear(item: AnyItem, time: number, dir: 1 | -1): number | null {
  const len = itemDuration(item), local = time - item.start;
  const times = Object.values((item as Clip).keyframes ?? {}).flatMap((l) => l.map((k) => k.t)).filter((t) => t >= -1e-6 && t <= len + 1e-6);
  const found = times.filter((t) => (dir > 0 ? t > local + 1e-4 : t < local - 1e-4));
  return found.length ? item.start + (dir > 0 ? Math.min(...found) : Math.max(...found)) : null;
}
