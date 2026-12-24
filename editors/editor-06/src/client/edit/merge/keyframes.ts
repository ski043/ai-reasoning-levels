// Animations of two people as one. Keyframes are compared by the moment of the file they belong to: trimming the
// start of a clip or changing its speed gives all of them other times without changing one.
import { evalKeyframes, itemLength, localOf, rateValue, sourceAt, speedAt } from '@shared/timing';
import type { AnimProp, AnyItem, Clip, Keyframe, Keyframes } from '@shared/types';
import { alike } from './values';

export interface Version { item: AnyItem; /** Has no moments of a file: pictures, shapes, titles. */ still: boolean; fps: number }
type Key = Keyframe & { /** Its moment in the file, or the time in a still. */ at: number };

const listOf = (v: Version, prop: AnimProp): Keyframe[] => (v.item as { keyframes?: Keyframes }).keyframes?.[prop] ?? [];
const momentOf = (v: Version, t: number) => (v.still ? t : sourceAt(v.item as Clip, t));
const timeOf = (v: Version, at: number) => { const r = rateValue(v.fps); return Math.round((v.still ? at : localOf(v.item as Clip, at)) * r) / r; };
const lengthOf = (v: Version) => ('end' in v.item ? v.item.end - v.item.start : itemLength(v.item as Clip));

/** The list as it would be in another version of the item: the same moments, at other times. */
const carryOver = (list: Keyframe[], from: Version, to: Version): Keyframe[] => (from.still || to.still ? list : tidy(list.map((k) => ({ ...k, t: timeOf(to, momentOf(from, k.t)) }))));
const tidy = (list: Keyframe[]) => list.sort((a, b) => a.t - b.t).filter((k, i, all) => i === all.length - 1 || all[i + 1].t - k.t > 1e-6);

const sameTiming = (a: Version, b: Version) => (['in', 'out', 'speed', 'speedCurve', 'reverse'] as const).every((k) => alike((a.item as Clip)[k], (b.item as Clip)[k])) && Math.abs(lengthOf(a) - lengthOf(b)) < 1e-6;

/** The keyframes of one property for `into`, the merged item without them. */
export function mergeKeyframes(prop: AnimProp, base: Version, mine: Version, theirs: Version, into: Version, clash: () => void): Keyframe[] {
  const b = listOf(base, prop), m = listOf(mine, prop), t = listOf(theirs, prop);
  if (alike(m, t) && sameTiming(mine, theirs)) return m;
  // Whoever changed the timing of the item has the right times; only the lists themselves can be in the way of each other.
  const own = (v: Version, list: Keyframe[]) => !alike(list, b) && !sameMoments(base, b, v, list);
  const changedA = own(mine, m), changedB = own(theirs, t);
  if (!changedA || !changedB) {
    const from = changedA ? mine : changedB ? theirs : sameTiming(base, theirs) ? mine : theirs, list = listOf(from, prop);
    return sameTiming(from, into) ? list : carryOver(list, from, into);
  }
  if ([base, mine, theirs].some((v) => v.still) && !(sameTiming(base, mine) && sameTiming(base, theirs))) { clash(); return m; }
  const keys = (v: Version, list: Keyframe[]): Key[] => list.map((k) => ({ ...k, at: momentOf(v, k.t) }));
  const near = (at: number) => { const v = into.still ? 1 : speedAt(into.item as Clip, localOf(into.item as Clip, at)); return (1.2 / rateValue(into.fps)) * v; };
  const find = (list: Key[], at: number) => list.find((k) => Math.abs(k.at - at) <= near(at));
  const A = keys(mine, m), B = keys(theirs, t), out: Key[] = [];
  for (const k of keys(base, b)) {
    const x = find(A, k.at), y = find(B, k.at), same = (z: Key | undefined) => !!z && alike([z.v, z.ease], [k.v, k.ease]);
    // Gone because its part of the item is gone, not because somebody removed it.
    const cut = (v: Version, z: Key | undefined) => !z && !inside(v, k.at);
    if (x && y) { if (!same(x) && !same(y) && !alike([x.v, x.ease], [y.v, y.ease])) clash(); out.push(same(x) ? y : x); } else if (x) { if (cut(theirs, y) || !same(x)) out.push(x); } else if (y && (cut(mine, x) || !same(y))) out.push(y);
  }
  const old = keys(base, b), fresh = (list: Key[]) => list.filter((k) => !find(old, k.at));
  for (const k of fresh(A)) { const y = find(fresh(B), k.at); if (y && !alike([k.v, k.ease], [y.v, y.ease])) clash(); out.push(k); }
  for (const k of fresh(B)) if (!find(fresh(A), k.at)) out.push(k);
  return tidy(out.map(({ at, ...k }) => ({ ...k, t: timeOf(into, at) })));
}

function inside(v: Version, at: number): boolean {
  const it = v.item as Clip;
  return v.still || (at > Math.min(it.in, it.out) + 1e-3 && at < Math.max(it.in, it.out) - 1e-3);
}

/** Only the timing of the item changed, not the curve that is seen in it. */
function sameMoments(from: Version, before: Keyframe[], to: Version, after: Keyframe[]): boolean {
  if (!before.length || !after.length || from.still || to.still) return false;
  const moved = carryOver(before, from, to), len = lengthOf(to), frame = 1.2 / rateValue(to.fps);
  // What was cut off with a part of the item is no change; its neighbour on either side is kept.
  return after.every((k) => moved.some((x) => Math.abs(x.t - k.t) <= frame && alike([x.v, x.ease], [k.v, k.ease])))
    && moved.every((x) => x.t < 0 || x.t > len || after.some((k) => Math.abs(x.t - k.t) <= frame))
    && Math.abs(evalKeyframes(after, 0) - evalKeyframes(moved, 0)) < 0.05;
}
