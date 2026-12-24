import type { Adjustment, AudioItem, Clip, Cue, Keyframes, MediaItem, Project, Shape, SpeedPoint, Take, Thing, Title, TrackState, Zoom } from '../../../shared/model/types.ts';
import { clipLength, hasRamp, heardOf, localTimeOf, sourceTime, sourceTravel, speedAt, timelineTravel } from '../../../shared/timeline/clip.ts';
import { withFile } from '../../../shared/timeline/takes.ts';
import { joinWords } from '../../../shared/text/languages.ts';
import { exactFps, roundTime } from '../../../shared/timeline/time.ts';
import { newId } from '../lib/id.ts';
import { separateCues } from './captions.ts';
import { cutMarks, relinkMarks } from './marks.ts';
import {
  entries, entryOf, frame, isLocked, isMediaList, isSound, isUpper, laneOf, listItems, mainEnd, mapItems, moment, onGrid, tidy, wholeFrames, withList,
  type Entry, type Item, type ListName, type MediaOf, type Row,
} from './model.ts';
import { refersTo, thingIn, withoutStrangers } from './ties.ts';

/**
 * Every change of the timeline is a function from one project to the next.
 * Nothing in here knows about the screen, so all of it can be tested alone.
 */

export interface Mode {
  /** The main track closes gaps and makes room by itself. */
  magnet: boolean;
  /** Titles, sounds and overlays follow the clip they lie on. */
  link: boolean;
}

const EPS = 1e-4;
const byStart = <T extends { start: number }>(a: T, b: T): number => a.start - b.start;

// ---- order on the timeline ----------------------------------------------------

/** Moves items to other lanes until nothing in a lane overlaps, then removes empty lanes. */
export function settle(p: Project, moved: ReadonlySet<string> = new Set()): Project {
  let next: Project = { ...p, clips: [...p.clips].sort(byStart) };
  for (const kind of ['v', 'a'] as const) {
    const mine = entries(next).filter((e) => (kind === 'v' ? isUpper(e.row) : isSound(e.row)));
    if (mine.length === 0) continue;
    const shut = (lane: number): boolean => isLocked(next, `${kind}${lane}`);
    // What was just moved gives way to what was there before, and a locked track takes in nothing.
    const order = [...mine].sort((a, b) => Number(moved.has(a.id)) - Number(moved.has(b.id)) || Number(shut(b.lane)) - Number(shut(a.lane)) || a.lane - b.lane || a.start - b.start);
    const lanes = new Map<number, Entry[]>();
    const place = new Map<string, number>();
    for (const e of order) {
      let lane = Math.max(1, e.lane);
      while ((shut(lane) && (lane !== e.lane || moved.has(e.id))) || lanes.get(lane)?.some((o) => o.start < e.end - EPS && e.start < o.end - EPS)) lane++;
      place.set(e.id, lane);
      const list = lanes.get(lane);
      if (list) list.push(e);
      else lanes.set(lane, [e]);
    }
    const used = [...lanes.keys()].sort((a, b) => a - b);
    const renumber = new Map(used.map((lane, i) => [lane, i + 1]));
    const changed = new Set(mine.filter((e) => renumber.get(place.get(e.id)!) !== e.lane || (e.item as Clip).lane === undefined).map((e) => e.id));
    if (changed.size > 0) next = mapItems(next, changed, (e) => ({ ...e.item, lane: renumber.get(place.get(e.id)!)! }) as Item);
    if (next.tracks && used.some((lane, i) => lane !== i + 1)) {
      const tracks: Record<string, TrackState> = {};
      for (const [key, state] of Object.entries(next.tracks)) {
        if (!key.startsWith(kind) || !/^[va]\d+$/.test(key)) tracks[key] = state;
        else if (renumber.has(Number(key.slice(1)))) tracks[`${kind}${renumber.get(Number(key.slice(1)))}`] = state;
      }
      next = { ...next, tracks };
    }
  }
  return separateCues(next);
}

/** Last step of every edit: stills always start at 0, and nothing uses a part outside its file. */
export function normalize(p: Project, media: MediaOf): Project {
  let next = p;
  for (const list of ['clips', 'overlays', 'audio'] as const) {
    const wrong = new Set<string>();
    for (const item of p[list] ?? []) {
      const m = media(item.mediaId);
      if (!m) continue;
      if (m.type === 'image' ? item.in !== 0 || item.reverse : item.in < 0 || (m.duration !== null && item.out > m.duration + 0.045)) wrong.add(item.id);
    }
    if (wrong.size === 0) continue;
    next = mapItems(next, wrong, (e) => {
      const item = e.item as Clip;
      const m = media(item.mediaId)!;
      if (m.type === 'image') return tidy({ ...item, in: 0, out: roundTime(item.out - item.in), reverse: undefined });
      const from = Math.max(0, item.in);
      return { ...item, in: from, out: Math.max(from + 0.01, Math.min(item.out, m.duration!)) };
    });
  }
  return next;
}

/** First lane that is free during a time. New pictures lie above everything they meet. */
export function freeLane(p: Project, kind: 'v' | 'a', start: number, end: number, above = kind === 'v'): number {
  const mine = entries(p).filter((e) => (kind === 'v' ? isUpper(e.row) : isSound(e.row)) && e.start < end - EPS && start < e.end - EPS);
  let lane = above ? mine.reduce((top, e) => Math.max(top, e.lane), 0) + 1 : 1;
  while (isLocked(p, `${kind}${lane}`) || mine.some((e) => e.lane === lane)) lane++;
  return lane;
}

/** Makes room for a track of its own: everything from this lane on moves up by one. */
export function insertLane(p: Project, lane: number): Project {
  const up = new Set(entries(p).filter((e) => isUpper(e.row) && e.lane >= lane).map((e) => e.id));
  const next = mapItems(p, up, (e) => ({ ...e.item, lane: e.lane + 1 }) as Item);
  if (!p.tracks) return next;
  return { ...next, tracks: Object.fromEntries(Object.entries(p.tracks).map(([key, state]) => [/^v\d+$/.test(key) && laneOf(key as Row) >= lane ? `v${laneOf(key as Row) + 1}` : key, state])) };
}

/** Long music does not belong to a single clip. */
function isFree(e: Entry, anchor: Clip): boolean {
  if (e.list !== 'audio') return false;
  const item = e.item as AudioItem;
  return item.audio?.role === 'music' || (e.end - e.start > 15 && e.end - e.start > clipLength(anchor));
}

const anchorOf = (clips: readonly Clip[], time: number): Clip | undefined => clips.find((c) => time < c.start + clipLength(c) - EPS);

/**
 * Zooms and other adjustments have no content of their own. They keep covering the same pictures, so they
 * get shorter and longer with them. Null if none of these pictures is left.
 */
function recover(p: Project, e: Entry, old: readonly Clip[], now: ReadonlyMap<string, Clip>, order: readonly Clip[]): Item | null {
  const under = old.filter((c) => c.start < e.end - EPS && c.start + clipLength(c) > e.start + EPS);
  const left = new Set(under.filter((c) => now.has(c.id)).map((c) => c.id));
  if (left.size === 0) return under.length > 0 && e.start >= under[0].start - EPS && e.end <= under.at(-1)!.start + clipLength(under.at(-1)!) + EPS ? null : e.item;
  // Clips that come between them are covered as well. But the camera shows a place in one scene, and not in another.
  const known = new Set(old.map((c) => c.id));
  const goesOver = (c: Clip) => left.has(c.id) || (!(e.item as Adjustment).zoom && !known.has(c.id));
  let first = order.findIndex((c) => c.id === under.find((u) => left.has(u.id))!.id);
  let last = first;
  for (let i = first; i >= 0 && goesOver(order[i]); i--) if (left.has(order[i].id)) first = i;
  for (let i = last; i < order.length && goesOver(order[i]); i++) if (left.has(order[i].id)) last = i;
  const [a, b] = [order[first], order[last]];
  const start = Math.max(0, onGrid(p, a.id === under[0].id ? moment(under[0], a, e.start) : a.start));
  const end = onGrid(p, b.id === under.at(-1)!.id ? moment(under.at(-1)!, b, e.end) : b.start + clipLength(b));
  if (end - start < frame(p) / 2) return null;
  if (Math.abs(start - e.start) < EPS && Math.abs(end - e.end) < EPS) return e.item;
  const item = { ...e.item, start, end } as Adjustment;
  // What was cut off at the beginning is missing in its movements, too.
  if (item.keys && a.id === under[0].id && start <= a.start + EPS) item.keys = shiftKeys(item.keys, e.start - under[0].start - localTimeOf(under[0], Math.min(Math.max(a.reverse ? a.out : a.in, under[0].in), under[0].out)), end - start);
  return item;
}

/** Lets everything above and below the main track follow the clips it lies on, and markers as well. */
export function relink(before: Project, changed: Project, except: ReadonlySet<string> = new Set()): Project {
  const old = [...before.clips].sort(byStart);
  const now = new Map(changed.clips.map((c) => [c.id, c]));
  if (old.every((c) => { const n = now.get(c.id); return n && n.start === c.start && n.in === c.in && n.out === c.out && n.speed === c.speed && n.ramp === c.ramp; })) return changed;
  const after = relinkMarks(before, changed, old, now);
  const removed = old.filter((c) => !now.has(c.id));
  const order = [...after.clips].sort(byStart);
  const change = new Map<string, number>();
  const covers = new Map<string, Item | null>();
  const drop = new Set<string>();
  for (const e of entries(before)) {
    if (e.list === 'clips' || except.has(e.id) || isLocked(before, e.row)) continue;
    if (e.list === 'adjustments' && old.some((c) => c.start < e.end - EPS && c.start + clipLength(c) > e.start + EPS)) {
      const item = recover(after, e, old, now, order);
      if (item !== e.item) covers.set(e.id, item);
      continue;
    }
    const anchor = anchorOf(old, e.start);
    if (!anchor) continue;
    const target = now.get(anchor.id);
    if (!target) {
      // The words of a removed clip are not spoken any more.
      if (e.list === 'cues' && removed.includes(anchor) && e.start >= anchor.start - EPS) drop.add(e.id);
      continue;
    }
    if (isFree(e, anchor)) continue;
    let start = target.start + (e.start - anchor.start);
    if (e.start >= anchor.start && (target.in !== anchor.in || target.out !== anchor.out || target.speed !== anchor.speed || target.ramp !== anchor.ramp)) {
      // It stays on the same moment of the clip, also when the clip got shorter.
      const source = sourceTime(anchor, e.start - anchor.start);
      const inside = Math.min(Math.max(source, target.in), target.out);
      start = target.start + Math.min(Math.max(0, localTimeOf(target, inside)), Math.max(0, clipLength(target) - frame(after)));
    }
    start = Math.max(0, onGrid(after, start));
    if (Math.abs(start - e.start) > EPS) change.set(e.id, start);
  }
  if (change.size + covers.size + drop.size === 0) return after;
  return mapItems(after, new Set([...change.keys(), ...covers.keys(), ...drop]), (e) => (drop.has(e.id) ? null : covers.has(e.id) ? covers.get(e.id)! : moveTo(e, change.get(e.id)!)));
}

/** The same item at another time. */
export function moveTo(e: Entry, start: number): Item {
  const at = roundTime(start);
  if (isMediaList(e.list)) return { ...e.item, start: at } as Item;
  const length = e.end - e.start;
  const moved = { ...e.item, start: at, end: roundTime(at + length) } as Item;
  if (e.list === 'cues') {
    const cue = e.item as Cue;
    if (cue.words) (moved as Cue).words = cue.words.map((w) => ({ ...w, s: roundTime(w.s + at - cue.start), e: roundTime(w.e + at - cue.start) }));
  }
  return moved;
}

const finish = (before: Project, after: Project, mode: Mode, moved?: ReadonlySet<string>): Project => settle(mode.link ? relink(before, after, moved) : after, moved);

/** Shifts all main clips from a position on. */
function shiftMain(clips: readonly Clip[], from: number, by: number): Clip[] {
  return clips.map((c) => (c.start >= from - EPS ? { ...c, start: roundTime(Math.max(0, c.start + by)) } : c));
}

// ---- adding ---------------------------------------------------------------------

export const STILL_LENGTH = 5;

export function clipFrom(p: Project, media: MediaItem, start: number, part?: { in: number; out: number }): Clip {
  const from = part?.in ?? 0;
  const length = media.type === 'image' ? part ? part.out - part.in : STILL_LENGTH : (part?.out ?? media.duration ?? 0) - from;
  return { id: newId('c'), mediaId: media.id, start: roundTime(start), in: media.type === 'image' ? 0 : roundTime(from), out: roundTime((media.type === 'image' ? 0 : from) + wholeFrames(p, length)), volume: 1, fadeIn: 0, fadeOut: 0 };
}

export function soundFrom(media: MediaItem, start: number, part?: { in: number; out: number }, role?: 'voice' | 'music' | 'effect'): AudioItem {
  return tidy({
    id: newId('a'), mediaId: media.id, start: roundTime(start), in: roundTime(part?.in ?? 0), out: roundTime(part?.out ?? media.duration ?? 0), volume: 1, fadeIn: 0, fadeOut: 0,
    audio: role ? { role } : undefined,
  });
}

export interface Added {
  project: Project;
  ids: string[];
}

/** The nearest border of a main clip, or else the nearest picture. */
function borderNear(p: Project, time: number): number {
  const slack = frame(p) * 0.75;
  let best: number | null = null;
  for (const c of p.clips) for (const t of [c.start, c.start + clipLength(c)]) if (Math.abs(t - time) < slack && (best === null || Math.abs(t - time) < Math.abs(best - time))) best = t;
  return best === null ? Math.max(0, onGrid(p, time)) : roundTime(best);
}

/** Puts clips into the main track. A clip under this position is cut in two. */
export function insertMain(p: Project, clips: Clip[], at: number, mode: Mode): Added {
  const length = clips.reduce((sum, c) => sum + clipLength(c), 0);
  const ids = clips.map((c) => c.id);
  let base = p;
  let time = borderNear(p, at);
  const end = mainEnd(p);
  if (mode.magnet && time > end) time = roundTime(end);
  const hit = p.clips.find((c) => time > c.start + frame(p) / 2 && time < c.start + clipLength(c) - frame(p) / 2);
  if (mode.magnet) {
    if (hit) base = splitItems(p, time, new Set([hit.id])).project;
    let t = time;
    const placed = clips.map((c) => { const q = { ...c, start: roundTime(t) }; t += clipLength(c); return q; });
    const after = { ...base, clips: [...shiftMain(base.clips, time, length), ...placed] };
    return { project: finish(base, after, mode, new Set(ids)), ids };
  }
  // Without the magnet new clips replace what lies under them.
  let t = time;
  const placed = clips.map((c) => { const q = { ...c, start: roundTime(t) }; t += clipLength(c); return q; });
  base = clearMain(p, time, time + length);
  return { project: settle({ ...base, clips: [...base.clips, ...placed] }), ids };
}

/** Makes a part of the main track empty. Clips at its borders are shortened. */
function clearMain(p: Project, from: number, to: number): Project {
  const clips: Clip[] = [];
  for (const c of p.clips) {
    const end = c.start + clipLength(c);
    if (end <= from + EPS || c.start >= to - EPS) { clips.push(c); continue; }
    if (c.start < from - EPS) clips.push(cutClip(c, 0, from - c.start));
    if (end > to + EPS) clips.push({ ...cutClip(c, to - c.start, end - c.start), id: c.start < from - EPS ? newId('c') : c.id });
  }
  return { ...p, clips };
}

/** Adds pictures or sounds above or below the main track. */
export function addItem(p: Project, list: ListName, item: Item, lane?: number): Added {
  const kind = list === 'audio' ? 'a' : 'v';
  const start = (item as Title).start;
  const end = isMediaList(list) ? start + clipLength(item as Clip) : (item as Title).end;
  const placed = list === 'cues' ? item : ({ ...item, lane: lane ?? freeLane(p, kind, start, end) } as Item);
  return { project: settle(withList(p, list, [...listItems(p, list), placed]), new Set([item.id])), ids: [item.id] };
}

interface Placed { list: ListName; item: Item; lane: number }

/** Adds several things at once, so that what lay above something else still does. */
function addTogether(p: Project, all: readonly Placed[]): Project {
  if (all.length === 0) return p;
  let next = p;
  for (const { list, item, lane } of all) next = withList(next, list, [...listItems(next, list), list === 'cues' ? item : ({ ...item, lane } as Item)]);
  return settle(next, new Set(all.map((a) => a.item.id)));
}

// ---- cutting ---------------------------------------------------------------------

function cutRamp(ramp: SpeedPoint[], p0: number, p1: number, speed: (p: number) => number): SpeedPoint[] {
  const span = p1 - p0;
  const inner = ramp.filter((q) => q.p > p0 + 1e-6 && q.p < p1 - 1e-6).map((q) => ({ p: (q.p - p0) / span, v: q.v }));
  return [{ p: 0, v: speed(p0) }, ...inner, { p: 1, v: speed(p1) }];
}

export function shiftKeys(keys: Keyframes | undefined, by: number, length: number): Keyframes | undefined {
  if (!keys) return undefined;
  const all: Keyframes = {};
  for (const [name, list] of Object.entries(keys)) {
    const moved = list.map((k) => ({ ...k, t: roundTime(k.t + by) }));
    // One key beyond each end is kept, because it still shapes the movement.
    const first = Math.max(0, moved.findLastIndex((k) => k.t <= 0));
    const last = moved.findIndex((k) => k.t >= length);
    all[name] = moved.slice(first, last < 0 ? undefined : last + 1);
  }
  return all;
}

/** The part of a clip between two moments, counted from its start. */
export function cutClip<T extends Clip | AudioItem>(c: T, from: number, to: number): T {
  const length = clipLength(c);
  const a = Math.max(0, from);
  const b = Math.min(length, to);
  const s0 = sourceTime(c, a);
  const s1 = sourceTime(c, b);
  const span = c.out - c.in;
  const cut: T = { ...c, start: roundTime(c.start + a), in: roundTime(Math.min(s0, s1)), out: roundTime(Math.max(s0, s1)) };
  if (hasRamp(c)) {
    const base = c.speed ?? 1;
    const place = (t: number) => sourceTravel(c, t) / span;
    cut.ramp = cutRamp(c.ramp, place(a), place(b), (p) => speedAt(c, timelineTravel(c, p * span)) / base);
  }
  if (c.keys) cut.keys = shiftKeys(c.keys, -a, b - a);
  if (a > EPS) {
    cut.fadeIn = 0;
    const clip = cut as Clip;
    if (clip.transition) delete clip.transition;
    if (clip.anim?.in) clip.anim = tidy({ ...clip.anim, in: undefined });
  }
  if (b < length - EPS) {
    cut.fadeOut = 0;
    const clip = cut as Clip;
    if (clip.anim?.out) clip.anim = tidy({ ...clip.anim, out: undefined });
  }
  return cut;
}

function cutPlain(e: Entry, from: number, to: number): Item {
  const item = e.item as Title | Shape | Adjustment | Cue;
  const start = roundTime(e.start + Math.max(0, from));
  const end = roundTime(Math.min(e.end, e.start + to));
  const cut = { ...item, start, end } as Title;
  if (e.list === 'cues') {
    const cue = item as Cue;
    if (cue.words) {
      const words = cue.words.filter((w) => (w.s + w.e) / 2 >= start && (w.s + w.e) / 2 < end);
      return tidy({ ...cue, start, end, words, text: joinWords(words.map((w) => w.w)) || cue.text });
    }
    return { ...cue, start, end };
  }
  if (cut.keys) cut.keys = shiftKeys(cut.keys, e.start - start, end - start);
  if (from > EPS) { cut.fadeIn = undefined; if (cut.anim?.in) cut.anim = tidy({ ...cut.anim, in: undefined }); }
  if (to < e.end - e.start - EPS) { cut.fadeOut = undefined; if (cut.anim?.out) cut.anim = tidy({ ...cut.anim, out: undefined }); }
  return tidy(cut);
}

/** Cuts items in two. Returns the names of the new right halves. */
export function splitItems(p: Project, time: number, ids: ReadonlySet<string>): Added {
  const at = onGrid(p, time);
  const half = frame(p) / 2;
  const hit = entries(p).filter((e) => ids.has(e.id) && at > e.start + half && at < e.end - half);
  if (hit.length === 0) return { project: p, ids: [] };
  const made: string[] = [];
  let next = p;
  for (const list of new Set(hit.map((e) => e.list))) {
    const items: Item[] = [];
    for (const item of listItems(p, list)) {
      const e = hit.find((h) => h.id === item.id);
      if (!e) { items.push(item); continue; }
      const offset = at - e.start;
      const id = newId(e.id[0]);
      made.push(id);
      if (isMediaList(e.list)) items.push(cutClip(item as Clip, 0, offset), { ...cutClip(item as Clip, offset, e.end - e.start), id, start: at });
      else items.push(cutPlain(e, 0, offset), { ...cutPlain(e, offset, e.end - e.start), id });
    }
    next = withList(next, list, items);
  }
  return { project: next, ids: made };
}

/** An adjustment gets as much shorter as the pictures beneath it. */
function withoutPart(e: Entry, a: number, b: number): Item | null {
  if (e.start >= a - EPS && e.end <= b + EPS) return null;
  const item = e.item as Adjustment;
  const [start, end] = [Math.min(e.start, a), roundTime(Math.max(a, e.end - (b - a)))];
  const [from, to] = [a - e.start, b - e.start];
  const keys = item.keys && Object.fromEntries(Object.entries(item.keys).map(([prop, list]) => {
    const rest = list.filter((k) => k.t <= from || k.t >= to).map((k) => (k.t >= to ? { ...k, t: roundTime(k.t - (to - Math.max(0, from))) } : k));
    return [prop, rest.length > 0 ? rest : [{ ...list.findLast((k) => k.t < to)!, t: 0 }]];
  }));
  return tidy({ ...item, start: roundTime(start), end, keys });
}

/**
 * Removes parts of the timeline and closes the gaps, on all tracks together.
 * Items in `through` lie on other tracks but are cut like the main track.
 */
export function removeRanges(p: Project, ranges: { from: number; to: number }[], mode: Mode, through: ReadonlySet<string> = new Set()): Project {
  let next = p;
  const cuts: [number, number][] = [];
  for (const { from, to } of [...ranges].sort((a, b) => b.from - a.from)) {
    const a = onGrid(p, from);
    const b = onGrid(p, to);
    if (b - a < frame(p) / 2) continue;
    cuts.push([a, b]);
    const base = next;
    const clips: Clip[] = [];
    for (const c of base.clips) {
      const end = c.start + clipLength(c);
      if (end <= a + EPS) { clips.push(c); continue; }
      if (c.start >= b - EPS) { clips.push({ ...c, start: roundTime(c.start - (b - a)) }); continue; }
      const left = c.start < a - EPS;
      if (left) clips.push(cutClip(c, 0, a - c.start));
      if (end > b + EPS) clips.push({ ...cutClip(c, b - c.start, end - c.start), id: left ? newId('c') : c.id, start: a });
    }
    next = { ...base, clips };
    const cut = entries(base).filter((e) => through.has(e.id) && !isLocked(base, e.row) && e.list !== 'clips' && isMediaList(e.list) && e.start < b - EPS && e.end > a + EPS);
    for (const e of cut) {
      const item = e.item as Clip;
      const left = e.start < a - EPS;
      const pieces = [
        ...(left ? [cutClip(item, 0, a - e.start)] : []),
        ...(e.end > b + EPS ? [{ ...cutClip(item, b - e.start, e.end - e.start), id: left ? newId(e.id[0]) : e.id, start: a }] : []),
      ];
      next = withList(next, e.list, listItems(next, e.list).flatMap((x) => (x.id === e.id ? pieces : [x])) as Item[]);
    }
    const done = new Set(cut.map((e) => e.id));
    const others = new Set(entries(base).filter((e) => e.list !== 'clips' && !done.has(e.id) && !isLocked(base, e.row)).map((e) => e.id));
    next = mapItems(next, others, (e) => {
      if (e.end <= a + EPS) return e.item;
      const music = e.list === 'audio' && ((e.item as AudioItem).audio?.role === 'music' || e.end - e.start > 15);
      if (e.start >= b - EPS) return moveTo(e, e.start - (b - a));
      if (music || !mode.link) return e.item;
      if (e.list === 'cues') {
        if (e.start >= a - EPS && e.end <= b + EPS) return null;
        const cue = e.item as Cue;
        const words = cue.words?.filter((w) => (w.s + w.e) / 2 < a || (w.s + w.e) / 2 >= b).map((w) => ((w.s + w.e) / 2 >= b ? { ...w, s: roundTime(w.s - (b - a)), e: roundTime(w.e - (b - a)) } : w));
        const start = Math.min(e.start, a);
        const end = Math.max(start + frame(p), e.end - Math.max(0, Math.min(b, e.end) - Math.max(a, e.start)));
        return tidy({ ...cue, start: roundTime(start), end: roundTime(end), words, text: words ? joinWords(words.map((w) => w.w)) : cue.text });
      }
      if (e.list === 'adjustments') return withoutPart(e, a, b);
      // What lies over the cut keeps its length as far as possible.
      return e.start >= a - EPS ? moveTo(e, a) : e.item;
    });
  }
  return settle(cutMarks(next, cuts));
}

/** Cuts parts out of one item and moves the rest of it together. Everything else stays where it is. */
export function removeParts(p: Project, id: string, ranges: { from: number; to: number }[]): Project {
  const e = entryOf(p, id);
  if (!e || !isMediaList(e.list)) return p;
  const clip = e.item as Clip;
  const half = frame(p) / 2;
  const kept: [number, number][] = [];
  let t = e.start;
  for (const r of [...ranges].sort((a, b) => a.from - b.from)) {
    const a = Math.max(t, onGrid(p, r.from));
    const b = Math.min(e.end, onGrid(p, r.to));
    if (b - a < half) continue;
    if (a - t > half) kept.push([t, a]);
    t = b;
  }
  if (e.end - t > half) kept.push([t, e.end]);
  let at = e.start;
  const pieces = kept.map(([a, b], i) => {
    const piece = { ...cutClip(clip, a - e.start, b - e.start), start: roundTime(at), ...(i > 0 ? { id: newId(e.id[0]) } : {}) };
    at += clipLength(piece);
    return piece;
  });
  return settle(withList(p, e.list, listItems(p, e.list).flatMap((item) => (item.id === id ? pieces : [item])) as Item[]));
}

// ---- removing ----------------------------------------------------------------------

/** Deletes items. With the magnet, the main track closes the gaps. */
export function removeItems(p: Project, ids: ReadonlySet<string>, mode: Mode, lift = false): Project {
  const others = new Set([...ids].filter((id) => entryOf(p, id)?.list !== 'clips'));
  let next = others.size ? mapItems(p, others, () => null) : p;
  const gone = p.clips.filter((c) => ids.has(c.id));
  if (gone.length > 0) {
    const before = next;
    let clips = next.clips.filter((c) => !ids.has(c.id));
    if (mode.magnet && !lift) for (const c of [...gone].sort((a, b) => b.start - a.start)) clips = shiftMain(clips, c.start, -clipLength(c));
    const after = { ...next, clips };
    next = mode.magnet && !lift && mode.link ? relink(before, after) : after;
  }
  return settle(next);
}

/** Fits all clips to the pictures of another frame rate. */
export function changeFps(p: Project, fps: number): Project {
  const q = { ...p, fps };
  let shift = 0;
  let last = 0;
  const clips = [...p.clips].sort(byStart).map((c) => {
    const start = Math.max(last, onGrid(q, c.start + shift));
    const length = clipLength(c);
    const next = { ...c, start: roundTime(start) };
    if (!hasRamp(c)) {
      const cut = (length - wholeFrames(q, length)) * (c.speed ?? 1);
      if (cut > EPS) { if (c.reverse) next.in = roundTime(c.in + cut); else next.out = roundTime(c.out - cut); }
    }
    last = next.start + clipLength(next);
    shift = last - (c.start + length);
    return next;
  });
  return settle(relink(p, { ...q, clips }));
}

/** Removes every gap in the main track. */
export function closeGaps(p: Project, mode: Mode): Project {
  let t = 0;
  const clips = [...p.clips].sort(byStart).map((c) => { const q = c.start === t ? c : { ...c, start: roundTime(t) }; t = q.start + clipLength(c); return q; });
  return finish(p, { ...p, clips }, mode);
}

export function gaps(p: Project): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = [];
  let t = 0;
  for (const c of [...p.clips].sort(byStart)) {
    if (c.start > t + frame(p) / 2) found.push({ from: t, to: c.start });
    t = c.start + clipLength(c);
  }
  return found;
}

// ---- moving -------------------------------------------------------------------------

/**
 * Puts main clips at another place of the order. `time` is where the pointer is;
 * it is compared with the other clips as if the moved ones were already taken out.
 */
export function reorderMain(p: Project, ids: ReadonlySet<string>, time: number, mode: Mode): Project {
  const moved = p.clips.filter((c) => ids.has(c.id)).sort(byStart);
  if (moved.length === 0) return p;
  let rest = p.clips.filter((c) => !ids.has(c.id)).sort(byStart);
  for (const c of [...moved].reverse()) rest = shiftMain(rest, c.start, -clipLength(c));
  const at = rest.filter((c) => c.start + clipLength(c) / 2 < time).length;
  const start = at < rest.length ? rest[at].start : rest.reduce((end, c) => Math.max(end, c.start + clipLength(c)), 0);
  const length = moved.reduce((sum, c) => sum + clipLength(c), 0);
  let t = start;
  const placed = moved.map((c) => { const q = { ...c, start: roundTime(t) }; t += clipLength(c); return q; });
  const after = { ...p, clips: [...rest.slice(0, at), ...placed, ...rest.slice(at).map((c) => ({ ...c, start: roundTime(c.start + length) }))] };
  // Whatever else was taken along keeps its distance to the clips.
  const others = new Set(entries(p).filter((e) => ids.has(e.id) && e.list !== 'clips').map((e) => e.id));
  if (others.size === 0) return finish(p, after, mode);
  const by = placed[0].start - moved[0].start;
  return finish(p, mapItems(after, others, (e) => moveTo(e, Math.max(0, onGrid(p, e.start + by)))), mode, others);
}

/** Moves items by a time and a number of lanes (upwards on the screen), together. Nothing passes the beginning. */
export function moveItems(p: Project, ids: ReadonlySet<string>, by: number, lanes: number): Project {
  const mine = entries(p).filter((e) => ids.has(e.id));
  if (mine.length === 0) return p;
  const delta = Math.max(by, -Math.min(...mine.map((e) => e.start)));
  const next = mapItems(p, ids, (e) => {
    const item = moveTo(e, onGrid(p, e.start + delta)) as Clip;
    return e.row === 'captions' || e.row === 'main' ? item : { ...item, lane: Math.max(1, (e.lane || 1) + (isSound(e.row) ? -lanes : lanes)) };
  });
  return settle(next, ids);
}

/** Puts items at exact times. Clips begin with a frame, so what is left is taken from their content. */
export function placeExactly(p: Project, starts: ReadonlyMap<string, number>): Project {
  const ids = new Set(starts.keys());
  return settle(mapItems(p, ids, (e) => {
    const item = e.item as Clip;
    const wanted = starts.get(e.id)!;
    const start = Math.max(0, roundTime(Math.ceil(wanted * exactFps(p.fps) - 1e-3) / exactFps(p.fps)));
    const skip = Math.max(0, start - wanted);
    return { ...item, start, in: roundTime(item.in + skip) };
  }), ids);
}

/** Main clips on a main track without magnet: they stop at their neighbours. */
export function slideFree(p: Project, ids: ReadonlySet<string>, by: number): Project {
  const moved = p.clips.filter((c) => ids.has(c.id));
  const rest = p.clips.filter((c) => !ids.has(c.id));
  if (moved.length === 0) return p;
  const fits = (d: number) => moved.every((m) => m.start + d >= -EPS && rest.every((r) => m.start + d >= r.start + clipLength(r) - EPS || m.start + d + clipLength(m) <= r.start + EPS));
  const first = Math.min(...moved.map((m) => m.start));
  let delta = Math.max(0, onGrid(p, first + by)) - first;
  if (!fits(delta)) {
    // The nearest place where everything fits. That is exactly beside another clip, even if that one ends between two pictures.
    const places = [0];
    for (const m of moved) for (const r of rest) places.push(r.start + clipLength(r) - m.start, r.start - clipLength(m) - m.start);
    delta = places.filter(fits).sort((a, b) => Math.abs(a - delta) - Math.abs(b - delta))[0] ?? 0;
  }
  return { ...p, clips: p.clips.map((c) => (ids.has(c.id) ? { ...c, start: roundTime(Math.max(0, c.start + delta)) } : c)).sort(byStart) };
}

const PLAIN_LISTS: ListName[] = ['titles', 'shapes', 'adjustments', 'cues'];

/** Brings an item, or a copy of it, to another row, for example a clip from the main track above it. */
export function changeRow(p: Project, id: string, row: Row | 'new-v' | 'new-a', start: number, mode: Mode, copy?: Item): Project {
  const e = entryOf(p, id);
  if (!e || PLAIN_LISTS.includes(e.list)) return p;
  const item = (copy ?? e.item) as Clip;
  const at = Math.max(0, onGrid(p, start));
  const without = copy ? p : removeItems(p, new Set([id]), mode, e.list !== 'clips');
  if (row === 'main') {
    if (e.list === 'audio') return p;
    const { lane: _lane, ...rest } = item;
    return insertMain(without, [{ ...rest, x: undefined, y: undefined, scale: undefined } as Clip].map(tidy), at, mode).project;
  }
  const end = at + (e.end - e.start);
  if (row === 'new-v' || isUpper(row as Row)) {
    if (e.list === 'audio') return p;
    const { transition: _transition, ...rest } = item;
    const top = entries(without).reduce((m, o) => (isUpper(o.row) ? Math.max(m, o.lane) : m), 0);
    return addItem(without, 'overlays', { ...rest, start: at } as Clip, row === 'new-v' ? top + 1 : laneOf(row as Row)).project;
  }
  if (e.list !== 'audio') return p;
  return addItem(without, 'audio', { ...item, start: at } as AudioItem, row === 'new-a' ? freeLane(without, 'a', at, end, true) : laneOf(row as Row)).project;
}

// ---- length -------------------------------------------------------------------------

/** How far the borders of a clip can go, in seconds of the timeline. */
function reach(item: Clip | AudioItem, media: MediaItem | undefined): { before: number; after: number } {
  if (!media || media.type === 'image') return { before: Infinity, after: Infinity };
  const rate = item.speed ?? 1;
  const left = item.in / rate;
  const right = Math.max(0, (media.duration ?? item.out) - item.out) / rate;
  return item.reverse ? { before: right, after: left } : { before: left, after: right };
}

/** Makes a clip begin or end `by` seconds later. Works with speed, reverse and stills. */
function resize(item: Clip | AudioItem, media: MediaItem | undefined, side: 'start' | 'end', by: number): Clip | AudioItem {
  if (hasRamp(item)) {
    // A speed curve is only cut, never extended.
    const length = clipLength(item);
    return side === 'start' ? cutClip(item, Math.max(0, by), length) : cutClip(item, 0, Math.min(length, length + by));
  }
  if (media?.type === 'image') {
    const next = { ...item, start: side === 'start' ? roundTime(item.start + by) : item.start, out: roundTime(item.out + (side === 'start' ? -by : by) * (item.speed ?? 1)) };
    if (side === 'start' && item.keys) next.keys = shiftKeys(item.keys, -by, clipLength(next));
    return next;
  }
  const d = by * (item.speed ?? 1);
  const next = { ...item };
  if (side === 'start') {
    next.start = roundTime(item.start + by);
    if (item.reverse) next.out = roundTime(item.out - d);
    else next.in = roundTime(Math.max(0, item.in + d));
    if (item.keys) next.keys = shiftKeys(item.keys, -by, clipLength(next));
  } else if (item.reverse) next.in = roundTime(Math.max(0, item.in - d));
  else next.out = roundTime(item.out + d);
  return next;
}

/** Drags one end of an item to a time. */
export function trim(p: Project, id: string, side: 'start' | 'end', time: number, mode: Mode, media: MediaOf): Project {
  const e = entryOf(p, id);
  if (!e) return p;
  const least = frame(p);
  let by = onGrid(p, time) - (side === 'start' ? e.start : e.end);
  by = side === 'start' ? Math.min(by, e.end - e.start - least) : Math.max(by, -(e.end - e.start - least));
  const ripple = e.list === 'clips' && mode.magnet;
  if (!ripple) {
    // Neighbours in the same row are borders.
    for (const o of entries(p)) {
      if (o.id === id || o.row !== e.row) continue;
      if (side === 'start' && o.end <= e.start + EPS) by = Math.max(by, o.end - e.start);
      if (side === 'end' && o.start >= e.end - EPS) by = Math.min(by, o.start - e.end);
    }
    if (side === 'start') by = Math.max(by, -e.start);
  }
  if (!isMediaList(e.list)) {
    if (Math.abs(by) < EPS) return p;
    return mapItems(p, new Set([id]), () => {
      if ((side === 'start' && by > 0) || (side === 'end' && by < 0)) return keepEnds(e, cutPlain(e, side === 'start' ? by : 0, e.end - e.start + (side === 'end' ? by : 0)));
      const item = e.item as Title;
      const start = roundTime(e.start + (side === 'start' ? by : 0));
      const next = { ...item, start, end: roundTime(e.end + (side === 'end' ? by : 0)) } as Title;
      if (item.keys && side === 'start') next.keys = shiftKeys(item.keys, -by, next.end - next.start);
      return next;
    });
  }
  const item = e.item as Clip;
  const source = media(item.mediaId);
  const { before, after } = reach(item, source);
  by = side === 'start' ? Math.max(by, -before) : Math.min(by, after);
  // The limit of the file may lie between two pictures.
  const whole = Math.trunc(by / least + (by < 0 ? -1e-3 : 1e-3)) * least;
  if (e.list !== 'audio' || Math.abs(whole - by) < EPS) by = whole;
  if (Math.abs(by) < EPS) return p;
  const next = resize(item, source, side, by) as Clip;
  if (!ripple) return mapItems(p, new Set([id]), () => next);
  if (side === 'start') next.start = item.start;
  const shift = side === 'start' ? -by : by;
  const clips = p.clips.map((c) => (c.id === id ? next : c.start > item.start + EPS ? { ...c, start: roundTime(c.start + shift) } : c));
  return finish(p, { ...p, clips }, mode);
}

/** Trimming keeps fades and animations, unlike cutting. */
function keepEnds(e: Entry, cut: Item): Item {
  const item = e.item as Title;
  if (e.list === 'cues') return cut;
  return tidy({ ...cut, fadeIn: item.fadeIn, fadeOut: item.fadeOut, anim: item.anim } as Title);
}

/** Moves the cut between two neighbouring clips; the total length stays the same. */
export function roll(p: Project, leftId: string, rightId: string, by: number, mode: Mode, media: MediaOf): Project {
  const left = entryOf(p, leftId);
  const right = entryOf(p, rightId);
  if (!left || !right || !isMediaList(left.list) || !isMediaList(right.list)) return p;
  const f = frame(p);
  const l = reach(left.item as Clip, media((left.item as Clip).mediaId));
  const r = reach(right.item as Clip, media((right.item as Clip).mediaId));
  let d = Math.min(by, l.after, right.end - right.start - f);
  d = Math.max(d, -r.before, -(left.end - left.start - f));
  d = Math.trunc(d / f + (d < 0 ? -1e-3 : 1e-3)) * f;
  if (Math.abs(d) < EPS) return p;
  const next = mapItems(p, new Set([leftId, rightId]), (e) => resize(e.item as Clip, media((e.item as Clip).mediaId), e.id === leftId ? 'end' : 'start', d));
  // Only what belongs to the pictures of one of them goes along with the cut.
  return mode.link ? settle(relink(p, next, new Set(entries(p).filter((e) => e.list !== 'adjustments').map((e) => e.id)))) : next;
}

/** Shows another part of the file, without moving the clip. */
export function slip(p: Project, id: string, by: number, media: MediaOf): Project {
  const e = entryOf(p, id);
  if (!e || !isMediaList(e.list)) return p;
  const item = e.item as Clip;
  const m = media(item.mediaId);
  if (!m || m.type === 'image') return p;
  const d = Math.min(Math.max(by * (item.speed ?? 1) * (item.reverse ? -1 : 1), -item.in), (m.duration ?? item.out) - item.out);
  if (Math.abs(d) < EPS) return p;
  return mapItems(p, new Set([id]), () => ({ ...item, in: roundTime(item.in + d), out: roundTime(item.out + d) }));
}

/** Moves a clip between its neighbours, which give or take the time. */
export function slide(p: Project, id: string, by: number, mode: Mode, media: MediaOf): Project {
  const sorted = [...p.clips].sort(byStart);
  const i = sorted.findIndex((c) => c.id === id);
  const before = sorted[i - 1];
  const after = sorted[i + 1];
  if (i < 0 || !before || !after) return p;
  const f = frame(p);
  const l = reach(before, media(before.mediaId));
  const r = reach(after, media(after.mediaId));
  let d = Math.min(by, l.after, clipLength(after) - f);
  d = Math.max(d, -r.before, -(clipLength(before) - f));
  d = Math.trunc(d / f + (d < 0 ? -1e-3 : 1e-3)) * f;
  if (Math.abs(d) < EPS) return p;
  return finish(p, mapItems(p, new Set([before.id, id, after.id]), (e) => {
    const c = e.item as Clip;
    if (e.id === id) return { ...c, start: roundTime(c.start + d) };
    return resize(c, media(c.mediaId), e.id === before.id ? 'end' : 'start', d);
  }), mode);
}

/** Sets how long an item lasts, for a typed number. */
export function setLength(p: Project, id: string, length: number, mode: Mode, media: MediaOf): Project {
  const e = entryOf(p, id);
  return e ? trim(p, id, 'end', e.start + Math.max(frame(p), length), mode, media) : p;
}

/** Changes the speed. The main track moves up or makes room. */
export function setSpeed(p: Project, id: string, change: { speed?: number; ramp?: SpeedPoint[] | undefined; reverse?: boolean }, mode: Mode): Project {
  const e = entryOf(p, id);
  if (!e || !isMediaList(e.list)) return p;
  const item = e.item as Clip;
  const next = tidy({ ...item, ...change }) as Clip;
  if (next.speed === 1) delete next.speed;
  if (!next.reverse) delete next.reverse;
  if (!next.ramp?.length) delete next.ramp;
  // At least one picture has to stay, and the length is a number of whole pictures.
  const most = (next.out - next.in) / frame(p);
  if ((next.speed ?? 1) > most + 1e-3) next.speed = most;
  const length = clipLength(next);
  const whole = wholeFrames(p, length);
  if (!hasRamp(next) && length - whole > EPS) {
    const cut = (length - whole) * (next.speed ?? 1);
    if (next.reverse) next.in = roundTime(next.in + cut);
    else next.out = roundTime(next.out - cut);
  }
  const by = clipLength(next) - (e.end - e.start);
  if (e.list !== 'clips') return settle(mapItems(p, new Set([id]), () => next), new Set([id]));
  const later = p.clips.filter((c) => c.start > item.start + EPS).sort(byStart)[0];
  const room = later ? later.start - (item.start + clipLength(next)) : 0;
  const push = mode.magnet ? by : room < 0 ? -room : 0;
  const clips = p.clips.map((c) => (c.id === id ? next : c.start > item.start + EPS ? { ...c, start: roundTime(c.start + push) } : c));
  return finish(p, { ...p, clips }, mode);
}

// ---- copies --------------------------------------------------------------------------

export interface Copied {
  list: ListName;
  item: Item;
  /** Seconds after the first copied item. */
  offset: number;
  lane: number;
  /** What it goes along with, for the case that it is pasted into another project. */
  things?: Thing[];
}

export function copyItems(p: Project, ids: ReadonlySet<string>): Copied[] {
  const mine = entries(p).filter((e) => ids.has(e.id)).sort(byStart);
  const first = mine[0]?.start ?? 0;
  return mine.map((e) => {
    const things = p.things?.filter((t) => refersTo(e.item, t.id));
    return { list: e.list, item: e.item, offset: e.start - first, lane: e.lane, ...(things?.length ? { things } : {}) };
  });
}

/** Brings along the followed things of copied items that are not known here yet. */
function withThings(p: Project, copied: readonly Copied[]): Project {
  const missing = new Map(copied.flatMap((c) => c.things ?? []).filter((t) => !thingIn(p, t.id)).map((t) => [t.id, t]));
  return missing.size > 0 ? { ...p, things: [...(p.things ?? []), ...structuredClone([...missing.values()])] } : p;
}

/** Copies get names of their own, and copied groups stay separate from the first ones. */
function renamer(): (item: Item) => Item {
  const groups = new Map<string, string>();
  return (item) => {
    const copy = { ...structuredClone(item), id: newId(item.id[0] ?? 'x') } as Clip;
    if (copy.group) {
      if (!groups.has(copy.group)) groups.set(copy.group, newId('g'));
      copy.group = groups.get(copy.group);
    }
    return copy;
  };
}

/** Inserts copies at a time. Main clips go into the main track, the rest keeps its distance. */
export function pasteItems(p: Project, copied: readonly Copied[], at: number, mode: Mode): Added {
  if (copied.length === 0) return { project: p, ids: [] };
  const time = Math.max(0, onGrid(p, at));
  const ids: string[] = [];
  const again = renamer();
  let next = withThings(p, copied);
  const main = copied.filter((c) => c.list === 'clips').map((c) => again(c.item) as Clip);
  if (main.length > 0) {
    const added = insertMain(next, main, time, mode);
    next = added.project;
    ids.push(...added.ids);
  }
  const from = main.length > 0 ? next.clips.find((c) => c.id === ids[0])!.start : time;
  const rest: Placed[] = [];
  for (const c of copied) {
    if (c.list === 'clips') continue;
    const item = again(c.item);
    if (c.list === 'cues' && !next.captions) continue;
    const start = roundTime(from + c.offset);
    const length = isMediaList(c.list) ? 0 : (c.item as Title).end - (c.item as Title).start;
    rest.push({ list: c.list, item: (isMediaList(c.list) ? { ...item, start } : { ...item, start, end: roundTime(start + length) }) as Item, lane: c.lane || 1 });
  }
  return { project: addTogether(next, rest), ids: [...ids, ...rest.map((r) => r.item.id)] };
}

/** Copies for dragging with ⌥, by the id of their original. */
export function copiesOf(p: Project, ids: ReadonlySet<string>): Map<string, Item> {
  const again = renamer();
  return new Map(entries(p).filter((e) => ids.has(e.id) && e.list !== 'cues').map((e) => [e.id, again(e.item)]));
}

/** Puts copies where they were dragged to: between main clips at `time`, everything else `by` later. */
export function dropCopies(p: Project, copies: ReadonlyMap<string, Item>, time: number, by: number, lanes: number, mode: Mode): Project {
  const mine = entries(p).filter((e) => copies.has(e.id));
  if (mine.length === 0) return p;
  const main = mine.filter((e) => e.list === 'clips').sort(byStart);
  let away = Math.max(by, -Math.min(...mine.map((e) => e.start)));
  let next = p;
  if (main.length > 0) {
    const clips = main.map((e) => copies.get(e.id) as Clip);
    if (mode.magnet) {
      const behind = [...p.clips].sort(byStart).find((c) => c.start + clipLength(c) / 2 >= time);
      next = insertMain(p, clips, behind?.start ?? mainEnd(p), mode).project;
    } else next = slideFree({ ...p, clips: [...p.clips, ...clips] }, new Set(clips.map((c) => c.id)), away);
    away = next.clips.find((c) => c.id === clips[0].id)!.start - main[0].start;
  }
  return addTogether(next, mine.filter((e) => e.list !== 'clips').map((e) => ({
    list: e.list, item: moveTo({ ...e, item: copies.get(e.id)! }, Math.max(0, onGrid(p, e.start + away))), lane: Math.max(1, e.lane + (isSound(e.row) ? -lanes : lanes)),
  })));
}

/** Copies right behind the originals. */
export function duplicate(p: Project, ids: ReadonlySet<string>, mode: Mode): Added {
  const mine = entries(p).filter((e) => ids.has(e.id));
  if (mine.length === 0) return { project: p, ids: [] };
  const clips = mine.filter((e) => e.list === 'clips');
  if (clips.length === mine.length) return pasteItems(p, copyItems(p, ids), Math.max(...mine.map((e) => e.end)), mode);
  return pasteItems(p, copyItems(p, ids), Math.max(...mine.map((e) => e.end)), { ...mode, magnet: mode.magnet && clips.length > 0 });
}

export const setGroup = (p: Project, ids: ReadonlySet<string>, group: string | undefined): Project =>
  mapItems(p, ids, (e) => (e.list === 'cues' ? e.item : tidy({ ...e.item, group } as Clip)));

/** Takes the sound of a clip out as an item of its own. */
export function detachAudio(p: Project, ids: ReadonlySet<string>, media: MediaOf): Added {
  let next = p;
  const made: string[] = [];
  for (const e of entries(p)) {
    if (!ids.has(e.id) || (e.list !== 'clips' && e.list !== 'overlays')) continue;
    const c = e.item as Clip;
    const heard = heardOf(c);
    if (!media(heard.mediaId)?.hasAudio || c.muted) continue;
    const sound: AudioItem = tidy({
      id: newId('a'), mediaId: heard.mediaId, start: c.start, in: roundTime(Math.max(0, heard.in)), out: roundTime(heard.out), volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut,
      speed: c.speed, ramp: c.ramp, reverse: c.reverse, keepPitch: c.keepPitch, audio: { role: 'voice' as const, ...c.audio }, keys: c.keys?.volume ? { volume: c.keys.volume } : undefined,
    });
    next = mapItems(next, new Set([c.id]), () => ({ ...c, muted: true }));
    const added = addItem(next, 'audio', sound, freeLane(next, 'a', e.start, e.end));
    next = added.project;
    made.push(sound.id);
  }
  return { project: next, ids: made };
}

// ---- another file in the same place ------------------------------------------------------

/** Pictures can take the place of pictures, and everything with sound that of a sound. */
export const canReplace = (e: Entry, media: MediaItem): boolean => isMediaList(e.list) && (e.item as Clip).mediaId !== media.id && (e.list === 'audio' ? media.hasAudio : media.type !== 'audio');

/** The same recording once more, for example with better colours. Its cut and everything that was followed in it still fit. */
function isTwin(a: MediaItem | undefined, b: MediaItem): boolean {
  if (!a || a.type !== b.type || a.duration === null || b.duration === null || Math.abs(a.duration - b.duration) > 0.1) return false;
  return a.type !== 'video' || (Math.abs((a.width! * b.height!) / (a.height! * b.width!) - 1) < 0.02 && Math.abs((a.details?.frames ?? 0) - (b.details?.frames ?? 0)) < 4);
}

/**
 * Puts another file into clips. Their place, length, effects, animations and sound settings stay.
 * It begins at `from`, or where the old one began if it is the same recording.
 */
export function replaceMedia(p: Project, ids: ReadonlySet<string>, media: MediaItem, files: MediaOf, mode: Mode, from?: number): Project {
  const mine = entries(p).filter((e) => ids.has(e.id) && canReplace(e, media));
  if (mine.length === 0) return p;
  const swapped = new Set(mine.map((e) => e.id));
  const first = new Map<string, number>();
  for (const { item } of mine) first.set((item as Clip).mediaId, Math.min((item as Clip).in, first.get((item as Clip).mediaId) ?? Infinity));
  let next = mapItems(p, swapped, (e) => {
    const { beats: _beats, ...c } = e.item as Clip & AudioItem;
    const length = e.end - e.start;
    const scene = !!(c.takes || c.sound);
    if (media.type === 'image') {
      const { speed, ramp, reverse, keepPitch: _keepPitch, steady: _steady, muted, audio, sound: _sound, takes: _takes, ...looks } = c;
      const picture = { ...looks, mediaId: media.id, in: 0, out: roundTime(length) };
      if (!scene || (speed ?? 1) !== 1 || ramp || reverse) return picture;
      // The sound of a scene goes on beneath the picture.
      const { sound, takes } = withFile(c, media.id, -c.in);
      return tidy({ ...picture, muted, audio, sound, takes });
    }
    const whole = media.duration ?? 0;
    const span = Math.min(c.out - c.in, whole);
    // Parts of one shot go on being parts of one shot, as long as the new file has enough of it.
    const further = (from ?? 0) + c.in - first.get(c.mediaId)!;
    const twin = from === undefined && isTwin(files(c.mediaId), media);
    const wanted = twin ? c.in : further + span <= whole + EPS ? further : from ?? 0;
    const start = Math.max(0, Math.min(wanted, whole - span));
    const other = { ...(scene && !twin ? withFile(c, media.id, start - c.in) as Clip & AudioItem : c), mediaId: media.id, in: roundTime(start), out: roundTime(start + span) };
    const left = clipLength(other);
    return left > length - frame(p) / 2 ? other : tidy({ ...cutClip(other, 0, wholeFrames(p, left)), fadeOut: c.fadeOut, anim: c.anim });
  });
  const shown = new Set(entries(next).filter((e) => isMediaList(e.list)).map((e) => (e.item as Clip).mediaId));
  const twins = new Set([...first.keys()].filter((id) => !shown.has(id) && isTwin(files(id), media)));
  if (twins.size > 0 && next.things) next = { ...next, things: next.things.map((t) => (twins.has(t.mediaId) ? { ...t, mediaId: media.id } : t)) };
  // The other parts of a scene can change to the new file instead of the old one.
  const renamed = (t: Take): Take => (twins.has(t.mediaId) ? { ...t, mediaId: media.id } : t);
  const scenes = new Set(twins.size > 0 ? entries(next).filter((e) => (e.item as Clip).takes || (e.item as Clip).sound).map((e) => e.id) : []);
  next = mapItems(next, scenes, ({ item }) => { const c = item as Clip; return tidy({ ...c, takes: c.takes?.map(renamed), sound: c.sound && media.hasAudio ? renamed(c.sound) : c.sound }); });
  const placed = mapItems(next, swapped, (e) => withoutStrangers(next, e.item));
  if (!mode.magnet) return settle(placed);
  // Where a file was too short, the main track closes up.
  const old = new Map(p.clips.map((c) => [c.id, clipLength(c)]));
  let by = 0;
  const clips = [...placed.clips].sort(byStart).map((c) => {
    const moved = by > EPS ? { ...c, start: roundTime(c.start - by) } : c;
    if (swapped.has(c.id)) by += Math.max(0, old.get(c.id)! - clipLength(c));
    return moved;
  });
  return finish(placed, { ...placed, clips }, mode);
}

/** Looks that can be copied from one item to others. */
const STYLE_KEYS = ['color', 'look', 'effects', 'opacity', 'blend', 'anim', 'radius', 'border', 'shadow', 'backdrop', 'chroma', 'mask', 'crop', 'hold', 'fit', 'scale', 'x', 'y', 'rotation', 'flipX', 'flipY', 'volume', 'audio', 'fadeIn', 'fadeOut'] as const;
const TEXT_KEYS = ['font', 'weight', 'italic', 'underline', 'upper', 'align', 'tracking', 'leading', 'gradient', 'stroke', 'shadow', 'glow', 'box', 'size', 'color', 'anim', 'opacity', 'blend', 'fadeIn', 'fadeOut'] as const;

export function pasteStyle(target: Project, from: Copied, ids: ReadonlySet<string>): Project {
  const media = isMediaList(from.list);
  const p = withThings(target, [from]);
  return mapItems(p, ids, (e) => {
    if (isMediaList(e.list) !== media || (!media && e.list !== from.list)) return e.item;
    const source = from.item as unknown as Record<string, unknown>;
    const next = { ...e.item } as unknown as Record<string, unknown>;
    const sound = e.list === 'audio' || from.list === 'audio';
    for (const key of media ? STYLE_KEYS : TEXT_KEYS) {
      if (sound && !['volume', 'audio', 'fadeIn', 'fadeOut'].includes(key)) continue;
      // Without a value the standard applies again. The base fields always need one.
      if (source[key] !== undefined) next[key] = structuredClone(source[key]);
      else if (!['volume', 'fadeIn', 'fadeOut', 'size', 'color'].includes(key) || (media && key === 'color')) delete next[key];
    }
    // A zoom takes over how close another one gets, but not where it looks.
    const [own, other] = [next.zoom, source.zoom] as (Zoom | undefined)[];
    if (own && other) next.zoom = { ...other, x: own.x, y: own.y };
    return withoutStrangers(p, next as unknown as Item);
  });
}

// ---- transitions ------------------------------------------------------------------------

/** Items by their track and the frame they begin or end with, because this is asked for every clip on screen. */
const borders = new WeakMap<Project, { starts: Map<string, Entry[]>; ends: Map<string, Entry[]> }>();
const borderKey = (p: Project, e: Entry, time: number, off = 0): string => `${e.row} ${e.list} ${Math.round(time / frame(p)) + off}`;

function bordersOf(p: Project): { starts: Map<string, Entry[]>; ends: Map<string, Entry[]> } {
  let found = borders.get(p);
  if (!found) {
    found = { starts: new Map(), ends: new Map() };
    const add = (map: Map<string, Entry[]>, key: string, e: Entry) => { const list = map.get(key); if (list) list.push(e); else map.set(key, [e]); };
    for (const e of entries(p)) {
      add(found.starts, borderKey(p, e, e.start), e);
      add(found.ends, borderKey(p, e, e.end), e);
    }
    borders.set(p, found);
  }
  return found;
}

/** The item of the same row that ends where this one starts, or starts where it ends. */
export function neighbour(p: Project, id: string, side: 'before' | 'after'): Entry | undefined {
  const e = entryOf(p, id);
  if (!e) return undefined;
  const time = side === 'before' ? e.start : e.end;
  const map = bordersOf(p)[side === 'before' ? 'ends' : 'starts'];
  for (const off of [0, -1, 1]) {
    const other = map.get(borderKey(p, e, time, off))?.find((o) => o.id !== id && Math.abs((side === 'before' ? o.end : o.start) - time) < frame(p) * 0.75);
    if (other) return other;
  }
  return undefined;
}

export const setTransition = (p: Project, ids: ReadonlySet<string>, transition: Clip['transition']): Project =>
  mapItems(p, ids, (e) => (e.list === 'clips' || e.list === 'overlays' ? tidy({ ...e.item, transition } as Clip) : e.item));
