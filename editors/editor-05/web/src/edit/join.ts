import type { AudioItem, Clip, Project } from '../../../shared/model/types.ts';
import { clipLength, hasRamp } from '../../../shared/timeline/clip.ts';
import { entries, entryOf, frame, isMediaList, listItems, tidy, withList, type Entry } from './model.ts';
import { neighbour } from './ops.ts';

/** Puts parts together that were cut, but go on without any change. */

/** The same values, whatever order they were written in. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

const hasKeys = (c: Clip | AudioItem): boolean => Object.values(c.keys ?? {}).some((list) => list.length > 0);

/** Whether nothing would look or sound different if these were one clip. */
export function goesOn(p: Project, a: Entry, b: Entry): boolean {
  if (a.list !== b.list || !isMediaList(a.list) || a.row !== b.row || Math.abs(a.end - b.start) > frame(p) / 2) return false;
  const { id: _i1, start: _s1, in: in1, out: out1, fadeIn: _f1, fadeOut: last, transition: _t1, anim: anim1, lane: _l1, ...one } = a.item as Clip;
  const { id: _i2, start: _s2, in: in2, out: out2, fadeIn: first, fadeOut: _f2, transition, anim: anim2, lane: _l2, ...two } = b.item as Clip;
  if (last || first || transition || anim1?.out || anim2?.in || anim1?.loop || anim2?.loop || hasRamp(a.item as Clip) || hasRamp(b.item as Clip) || hasKeys(a.item as Clip) || hasKeys(b.item as Clip)) return false;
  return Math.abs(one.reverse ? in1 - out2 : out1 - in2) < 2e-3 && same(one, two);
}

/** The part before or after a clip that it can be joined with. */
export function joinable(p: Project, id: string, side: 'before' | 'after'): Entry | undefined {
  const e = entryOf(p, id);
  const other = e && isMediaList(e.list) ? neighbour(p, id, side) : undefined;
  return other && (side === 'before' ? goesOn(p, other, e!) : goesOn(p, e!, other)) ? other : undefined;
}

/** Joins the parts of a clip that meet at these cuts, named by the part on their right. The part on the left keeps its name. */
export function joinAt(p: Project, rights: Iterable<string>): Project {
  let next = p;
  for (const id of rights) {
    const left = joinable(next, id, 'before');
    const right = entryOf(next, id);
    if (!left || !right) continue;
    const [a, b] = [left.item as Clip, right.item as Clip];
    const anim = { ...a.anim, ...(b.anim?.out ? { out: b.anim.out } : {}) };
    const whole = tidy({ ...a, in: Math.min(a.in, b.in), out: Math.max(a.out, b.out), fadeOut: b.fadeOut, anim: Object.keys(anim).length > 0 ? anim : undefined });
    // The length in pictures stays the sum of both.
    if (Math.abs(clipLength(whole) - (right.end - left.start)) > frame(p) / 2) continue;
    next = withList(next, left.list, listItems(next, left.list).filter((x) => x.id !== b.id).map((x) => (x.id === a.id ? whole : x)));
  }
  return next;
}

/** All cuts between these clips that are not needed. */
export const looseCuts = (p: Project, ids: ReadonlySet<string>): string[] =>
  entries(p).filter((e) => ids.has(e.id)).filter((e) => { const before = joinable(p, e.id, 'before'); return !!before && ids.has(before.id); }).map((e) => e.id);
