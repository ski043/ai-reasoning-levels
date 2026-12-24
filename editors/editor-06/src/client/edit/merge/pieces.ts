// Items that one of two people divided. What the other one did to the whole item is meant for every piece of it, so each
// piece is compared with the same part of the item as it was before, and of the item as the other one has it.
import { averageSpeed, hasCurve, itemLength, legsIn, localOf, partOf, rateValue } from '@shared/timing';
import type { AnyItem, Clip, Keyframes, Title } from '@shared/types';
import { mapKeyframes, type Kind } from '../work';
import { alike } from './values';

export interface Entry { kind: Kind; item: AnyItem }
export type Items = Map<string, Entry>;

/** Seconds that may be lost by rounding to frames. */
const NEAR = 1e-3;
export const near = (a: number, b: number): boolean => Math.abs(a - b) < NEAR;
/** Seconds of the file, or for a still seconds after its start. */
export type Range = [from: number, to: number];

export const lengthOf = (x: AnyItem): number => ('end' in x ? x.end - x.start : itemLength(x as Clip));
/** The part of the file an item was given, before a change of speed rounded it to whole frames. */
export const usedPart = (x: AnyItem): Range => { const it = x as Clip, b = it.beforeSpeed; return b && near(b.now[0], it.in) && near(b.now[1], it.out) ? [b.in, b.out] : [it.in, it.out]; };
/** Whether an edge at `a` in `x` is the one at `b` in `y`: rounding to whole frames moves it by half of one at most, somebody's hand by a whole one. */
export const isSameEdge = (a: number, b: number, x: AnyItem, y: AnyItem, fps: number): boolean => Math.abs(a - b) < NEAR + (0.55 * Math.max(averageSpeed(x as Clip), averageSpeed(y as Clip))) / rateValue(fps);

// ---------------------------------------------------------------- finding them

/** New items that play a part of the same file which the rest of an item that was there does not play any more, and that item. */
export function piecesOf(base: Items, now: Items, fps: number): Map<string, string> {
  const out = new Map<string, string>(), byFile = new Map<string, Entry[]>();
  for (const x of base.values()) { const id = (x.item as Clip).mediaId; if (id) byFile.set(id, [...(byFile.get(id) ?? []), x]); }
  for (const [id, x] of now) {
    const it = x.item as Clip;
    if (base.has(id) || !it.mediaId) continue;
    const [from, to] = usedPart(it), rest = (e: Entry) => { const left = now.get(e.item.id); return left && usedPart(left.item); };
    const all = (byFile.get(it.mediaId) ?? []).filter((e) => {
      const old = e.item as Clip, [first, last] = usedPart(old), left = rest(e);
      const isInside = (from >= Math.min(first, old.in) || isSameEdge(from, first, it, old, fps)) && (to <= Math.max(last, old.out) || isSameEdge(to, last, it, old, fps));
      return e.kind === x.kind && isInside && (!left || left[1] <= from + NEAR || left[0] >= to - NEAR);
    });
    const origin = all.find((e) => { const left = rest(e); return left && (near(left[1], from) || near(left[0], to)); }) ?? all[0];
    if (origin) out.set(id, origin.item.id);
  }
  return out;
}

/** What a cut leaves different in the halves of a picture or title, or what a file has moments for. */
const CUT = new Set(['id', 'start', 'end', 'in', 'out', 'fadeIn', 'fadeOut', 'animIn', 'animOut', 'transition', 'keyframes', 'group', 'wordTimes']);
const looks = (x: AnyItem) => Object.fromEntries(Object.entries(x).filter(([k]) => !CUT.has(k) && !(k === 'text' && (x as Title).caption)));

export interface StillPiece { origin: string; /** Seconds after the start of the whole. */ from: number; /** The piece before it. */ after: string }
/** Pictures, titles and shapes have no moments of a file. Their pieces lie one right behind the other, look the same and are not longer than the whole. */
export function stillPiecesOf(base: Items, now: Items, isStill: (x: AnyItem) => boolean): Map<string, StillPiece> {
  const out = new Map<string, StillPiece>(), fresh = [...now.values()].filter((x) => !base.has(x.item.id) && isStill(x.item));
  if (!fresh.length) return out;
  const track = (x: Entry) => (x.item as Title).track ?? 0;
  for (const [origin, was] of base) {
    const left = now.get(origin), whole = lengthOf(was.item);
    if (!left || left.kind !== was.kind || !isStill(was.item)) continue;
    let last = left, from = lengthOf(left.item);
    while (whole - from > NEAR) {
      const next = fresh.find((x) => x.kind === left.kind && track(x) === track(left) && !out.has(x.item.id) && near(x.item.start, last.item.start + lengthOf(last.item))
        && lengthOf(x.item) <= whole - from + NEAR && (alike(looks(x.item), looks(left.item)) || alike(looks(x.item), looks(was.item))));
      if (!next) break;
      out.set(next.item.id, { origin, from, after: last.item.id });
      from += lengthOf(next.item);
      last = next;
    }
  }
  return out;
}

// ---------------------------------------------------------------- comparing them

/** A piece and what it has of the whole: seconds of the file, or for a still seconds after its start. */
export interface Part extends Entry { from: number; to: number }
export const rangeOf = (x: Part): Range => [x.from, x.to];

/** What is left of an item that was cut, from the beginning of its file to the end. Empty when it was not. */
export function partsOf(id: string, whole: AnyItem, now: Items, pieces: Map<string, string>, stills: Map<string, StillPiece>, isStill: boolean, fps: number): Part[] {
  const part = (x: Entry, [from, to]: Range): Part => ({ ...x, from, to }), left = now.get(id);
  if (isStill) {
    const parts = [...stills].filter(([, p]) => p.origin === id).map(([key, p]) => { const x = now.get(key)!; return part(x, [p.from, p.from + lengthOf(x.item)]); });
    return parts.length ? [part(left!, [0, lengthOf(left!.item)]), ...parts] : [];
  }
  const [from, to] = usedPart(whole), { in: first, out: last } = whole as Clip;
  // The outer edge of a piece is that of the whole, whichever of them was rounded.
  const used = ({ item }: Entry): Range => {
    const [a, b] = usedPart(item);
    return [near(a, first) || isSameEdge(a, from, item, whole, fps) ? from : a, near(b, last) || isSameEdge(b, to, item, whole, fps) ? to : b];
  };
  const all = [...pieces].filter(([, origin]) => origin === id).map(([key]) => part(now.get(key)!, used(now.get(key)!)));
  if (left) all.push(part(left, used(left)));
  // The same file put on the timeline once more is no piece: one has an edge of the whole, or goes on where another one ends.
  const parts = all.filter((x) => x.item.id === id || near(x.from, from) !== near(x.to, to) || all.some((y) => near(y.to, x.from) || near(y.from, x.to)));
  return parts.some((x) => x.item.id !== id) ? parts.sort((a, b) => a.from - b.from) : [];
}

/** The part that a piece has of `whole`, which is the item (`base`) or what the other one made of it. Edges that came with the cut, or with a piece that was removed, stay where they are. */
export const outerPart = (base: AnyItem, whole: AnyItem, isStill: boolean, part: Part, parts: Part[]): Range => {
  const [[first, last], [from, to]] = [base, whole].map((x) => (isStill ? [0, lengthOf(x)] : usedPart(x)));
  return [
    part !== parts[0] ? part.from : near(part.from, first) ? from : Math.max(from, part.from),
    part !== parts.at(-1) ? part.to : near(part.to, last) ? to : Math.min(to, part.to),
  ];
};

/** The item as it would be if only this part of it were left, in the place of `piece`. Fades and animations belong to its own edges. */
export function cutTo(whole: AnyItem, piece: AnyItem, [from, to]: Range, isStill: boolean, fps: number): AnyItem {
  const it = whole as Clip, all = isStill ? [0, lengthOf(whole)] : usedPart(whole), back = !!it.reverse && !isStill;
  const { beforeSpeed: _, ...rest } = it, next = { ...rest, id: piece.id, start: piece.start } as Clip & { end?: number };
  let late = from;
  if ('end' in whole) next.end = piece.start + to - from;
  else if (isStill) { next.in = 0; next.out = to - from; } else {
    const exact = { ...it, in: all[0], out: all[1] }, end = localOf(exact, back ? from : to);
    late = localOf(exact, back ? to : from);
    next.in = from; next.out = to;
    if (hasCurve(it)) { const { speed, speedCurve } = partOf(exact, late, end); Object.assign(next, { speed, speedCurve }); }
  }
  const isFirst = back ? near(to, all[1]) : near(from, all[0]), isLast = back ? near(from, all[0]) : near(to, all[1]);
  if (!isFirst) { if (next.fadeIn) next.fadeIn = 0; delete next.animIn; delete next.transition; }
  if (!isLast) { if (next.fadeOut) next.fadeOut = 0; delete next.animOut; }
  if (next.keyframes && Math.abs(late) > 1e-6) { const r = rateValue(fps); next.keyframes = mapKeyframes(next.keyframes, (t) => Math.round((t - late) * r) / r) as Keyframes; }
  return next;
}

type Pace = Pick<Clip, 'speed' | 'speedCurve'>;
/** How pieces that follow each other in the file run as one item that plays `range`. Between two that do not touch the speed changes evenly. null when it jumps where they touch. */
export function joinedPace(parts: Part[], [from, to]: Range): Pace | null {
  const items = parts.map((x) => x.item as Clip), { reverse } = items[0], speed = items.find(hasCurve)?.speed ?? 1, share = (source: number) => (reverse ? to - source : source - from) / (to - from), points: { at: number; v: number }[] = [];
  for (const x of reverse ? [...parts].reverse() : parts) {
    const legs = legsIn(x.item as Clip), [begin, end] = (reverse ? [x.to, x.from] : [x.from, x.to]).map(share), last = points.at(-1), isTouching = !!last && Math.abs(last.at - begin) < 1e-4;
    if (isTouching && Math.abs(last.v / legs[0].speed - 1) > 0.02) return null;
    points.push(...legs.slice(isTouching ? 1 : 0).map((l) => ({ at: begin + (l.played / legs.at(-1)!.played) * (end - begin), v: l.speed })));
  }
  points.unshift({ at: 0, v: points[0].v });
  points.push({ at: 1, v: points.at(-1)!.v });
  // v² is a straight line between two points, so one that lies on it, as at a cut, says nothing.
  const says = (b: { at: number; v: number }, i: number, all: typeof points) => {
    const [a, c] = [all[i - 1], all[i + 1]];
    return !a || !c || (b.at - a.at > 1e-4 && c.at - b.at > 1e-4 && Math.abs(b.v / Math.sqrt(a.v ** 2 + ((c.v ** 2 - a.v ** 2) * (b.at - a.at)) / (c.at - a.at)) - 1) > 1e-3);
  };
  for (let i = points.length - 2; i > 0; i--) if (!says(points[i], i, points)) points.splice(i, 1);
  const isSteady = points.length === 2 && Math.abs(points[0].v / points[1].v - 1) < 1e-3, base = isSteady ? points[0].v : speed;
  return { ...(base === 1 ? {} : { speed: base }), ...(isSteady ? {} : { speedCurve: points.map(({ at, v }) => ({ at, v: v / base })) }) };
}
