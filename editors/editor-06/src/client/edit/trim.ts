// Changing the edges of items: trim, roll, slip, slide, split, silence removal.
import { averageSpeed, frameToTime, localOf, timeToFrame } from '@shared/timing';
import type { Clip, Project, Title } from '@shared/types';
import { clipUnder, ridersOf, splitWithPartners, type Ripple } from './place';
import { edgeTime, type EdgeRef } from './select';
import { endOf, isCaption, mapKeyframes, mergeRanges, Work, type Ctx, type Edit, type Node } from './work';
import { withTimes } from './word-times';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface TrimOptions extends Ripple {
  /**
   * What happens to the other half of a clip whose sound was detached, if it has an edge at the same place. true: it
   * stays as it is. Default: a sound moves alone, because that is what it was detached for, and a picture takes its sound along.
   */
  solo?: boolean;
  /** The opposite of the default: Alt while dragging. */
  swap?: boolean;
}
const isSolo = (n: Node, o: TrimOptions): boolean => o.solo ?? (n.kind === 'audio') !== !!o.swap;

type Side = 'start' | 'end';
const edgeOf = (n: Node, side: Side) => (side === 'start' ? n.a : endOf(n));

/** The clip first: it decides whether the timeline ripples, also when its detached sound was grabbed. */
const clipFirst = (set: Node[]): Node[] => [...set].sort((a, b) => Number(b.kind === 'clip') - Number(a.kind === 'clip'));

const sharing = (w: Work, n: Node, side: Side): Node[] => w.partners(n).filter((x) => edgeOf(x, side) === edgeOf(n, side));
/** The item and what moves with this edge of it. */
const withEdge = (w: Work, n: Node, side: Side, o: TrimOptions): Node[] => clipFirst([n, ...(isSolo(n, o) ? [] : sharing(w, n, side))]);

/** Ids of the detached sound, or the picture it was detached from, that has an edge at the same place: only then `swap` makes a difference. */
export function edgePartners(p: Project, ctx: Ctx, { id, edge }: EdgeRef): string[] {
  const w = new Work(p, ctx), n = w.get(id), before = n && edge === 'cut' && touchingBefore(w, n);
  return n ? [...sharing(w, n, edge === 'end' ? 'end' : 'start'), ...(before ? sharing(w, before, 'end') : [])].map((x) => x.it.id) : [];
}

/** How far an edge may move: at least one frame stays, the file must reach, and without ripple neighbours are in the way. */
function edgeLimits(w: Work, n: Node, side: Side, ripple: boolean): [number, number] {
  const room = w.room(n);
  if (side === 'end') {
    const after = ripple ? null : w.neighbours(n).after;
    return [1 - n.n, Math.min(room.tail, after ? after.a - endOf(n) : Infinity)];
  }
  const before = w.neighbours(n).before;
  const space = ripple ? Infinity : n.a - (before ? endOf(before) : 0);
  return [-Math.min(room.head, space), n.n - 1];
}

function within(w: Work, set: Node[], side: Side, ripple: boolean, d: number): number {
  let lo = -Infinity, hi = Infinity;
  for (const n of set) { const [a, b] = edgeLimits(w, n, side, ripple); lo = Math.max(lo, a); hi = Math.min(hi, b); }
  return clamp(d, lo, Math.max(lo, hi));
}

/**
 * Moves the start or end of an item towards `time`. On the main track with the magnet on, later clips follow
 * (`ripple`): the start then stays where it is on the timeline and the rest closes up.
 */
export function trim(p: Project, ctx: Ctx, id: string, side: Side, time: number, o: TrimOptions = {}): Project {
  const w = new Work(p, ctx), n = w.pick([id])[0];
  if (!n) return p;
  const set = withEdge(w, n, side, o);
  const ripple = o.ripple ?? (set[0].kind === 'clip' && ctx.magnet);
  trimSet(w, set, side, ripple, w.frame(time) - edgeOf(n, side));
  return w.finish();
}
export const trimStart = (p: Project, ctx: Ctx, id: string, time: number, o?: TrimOptions) => trim(p, ctx, id, 'start', time, o);
export const trimEnd = (p: Project, ctx: Ctx, id: string, time: number, o?: TrimOptions) => trim(p, ctx, id, 'end', time, o);

function trimSet(w: Work, set: Node[], side: Side, ripple: boolean, wanted: number): void {
  const n = set[0], d = within(w, set, side, ripple, wanted), edge = edgeOf(n, side);
  if (!d) return;
  const move = () => { for (const x of set) if (side === 'start') w.moveHead(x, d); else w.moveTail(x, d); };
  if (!ripple) return move();
  // Longer: first make room, then grow into it. Shorter: first cut, then close up.
  const grow = side === 'start' ? -d : d;
  if (n.kind === 'clip') {
    if (grow > 0) { w.openAt(edge, grow); move(); }
    else { move(); w.closeRanges([side === 'start' ? [edge, edge - grow] : [edge + grow, edge]]); }
    return;
  }
  if (side === 'end') w.shiftTrack(n, edge, grow); else w.shiftTrack(n, edge + 1, grow);
  move();
  if (side === 'start') for (const x of set) x.a = edge;
}

/** Cuts off everything before ('start') or after ('end') `time`, for those of `ids` that are there. Without `ids` the clip there is meant. */
export function trimToTime(p: Project, ctx: Ctx, time: number, side: Side, ids: string[] = [], o: TrimOptions = {}): Project {
  const w = new Work(p, ctx), f = w.frame(time);
  const targets = ids.length ? w.pick(ids).filter((n) => n.a < f && endOf(n) > f) : [clipUnder(w, f)].filter((n) => n && !w.isLocked(n)) as Node[];
  const set = new Set(targets.flatMap((n) => withEdge(w, n, side, o)));
  const clip = [...set].find((n) => n.kind === 'clip');
  const hole: [number, number] | null = clip ? (side === 'start' ? [clip.a, Math.min(f, endOf(clip))] : [Math.max(f, clip.a), endOf(clip)]) : null;
  for (const n of set) {
    // Detached sound that is shorter than the clip may lie entirely in the part that goes.
    if (n.a >= f || endOf(n) <= f) w.remove(n);
    else if (side === 'start') w.moveHead(n, f - n.a);
    else w.moveTail(n, f - endOf(n));
  }
  if (hole && (o.ripple ?? ctx.magnet)) w.closeRanges([hole]);
  return w.finish();
}

/** Why chosen items cannot be trimmed: locked, several of which none is at `time`, a clip elsewhere, on the other side of `time`, there already, no more in the file, no room. */
export type NoTrim = 'locked' | 'several' | 'clip' | 'beyond' | 'there' | 'file' | 'blocked';

/** Like trimToTime for chosen items. A single one that does not reach `time` yet gets longer, all the way or not at all. */
export function trimChosen(p: Project, ctx: Ctx, time: number, side: Side, ids: string[]): Project | NoTrim {
  const w = new Work(p, ctx), f = w.frame(time), chosen = w.pick(ids);
  if (!chosen.length) return 'locked';
  if (chosen.some((n) => n.a < f && endOf(n) > f)) return trimToTime(p, ctx, time, side, ids);
  // A picture and its detached sound are one thing here.
  const n = chosen.find((x) => x.kind !== 'audio') ?? chosen[0], own = [n, ...w.partners(n)];
  if (!chosen.every((x) => own.includes(x))) return 'several';
  if (n.kind === 'clip') return 'clip';
  if (edgeOf(n, side) === f) return 'there';
  if (side === 'end' ? n.a >= f : endOf(n) <= f) return 'beyond';
  const grown = trim(p, ctx, n.it.id, side, time, { ripple: false }), after = new Work(grown, ctx).get(n.it.id);
  if (after && edgeOf(after, side) === f) return grown;
  const { head, tail } = w.room(n);
  return (side === 'end' ? tail : head) < Math.abs(f - edgeOf(n, side)) ? 'file' : 'blocked';
}

/** Item that ends exactly where `n` starts, on the same track. */
const touchingBefore = (w: Work, n: Node) => { const b = w.neighbours(n).before; return b && endOf(b) === n.a ? b : null; };
const touchingAfter = (w: Work, n: Node) => { const a = w.neighbours(n).after; return a && a.a === endOf(n) ? a : null; };

/** The cut at frame `cut` moves by `d`: the captions of what one of the two clips loses go. What begins before a cut only loses the words said behind it. */
function loseCaptions(w: Work, cut: number, d: number): void {
  const [from, to] = d < 0 ? [cut + d, cut] : [cut, cut + d];
  for (const n of [...w.nodes]) {
    if (n.gone || !isCaption(n) || n.pinned || w.isLocked(n) || n.a >= to || endOf(n) <= from) continue;
    if (d > 0 && n.a < cut && (w.wordsHeard(n, (f) => f < from || f >= to)?.every(Boolean) ?? true)) continue;
    w.punch(n, from, to);
  }
}

/** Moves the cut between an item and the one before it; the total length stays. `id` is the later item. */
export function rollCut(p: Project, ctx: Ctx, id: string, time: number, o: TrimOptions = {}): Project {
  const w = new Work(p, ctx), right = w.pick([id])[0], left = right && touchingBefore(w, right);
  if (!right || !left) return p;
  const lefts = [left], rights = [right];
  if (!isSolo(right, o)) {
    const ends = sharing(w, left, 'end'), starts = sharing(w, right, 'start');
    // A sound follows also where the other clip still has its own. A picture only together with its neighbour, or a hole would open.
    lefts.push(...ends.filter((l) => l.kind === 'audio' || starts.includes(touchingAfter(w, l)!)));
    rights.push(...starts.filter((r) => r.kind === 'audio' || ends.includes(touchingBefore(w, r)!)));
  }
  let d = w.frame(time) - right.a;
  for (const l of lefts) { const { after } = w.neighbours(l); d = clamp(d, 1 - l.n, Math.min(w.room(l).tail, !after || rights.includes(after) ? Infinity : after.a - endOf(l))); }
  for (const r of rights) { const { before } = w.neighbours(r); d = clamp(d, -Math.min(w.room(r).head, !before || lefts.includes(before) ? Infinity : r.a - endOf(before)), r.n - 1); }
  if (right.kind === 'clip') loseCaptions(w, right.a, d);
  for (const l of lefts) w.moveTail(l, d);
  for (const r of rights) w.moveHead(r, d);
  return w.finish();
}

/** Moves a selected edge or cut to `time`. */
export const moveEdge = (p: Project, ctx: Ctx, { id, edge }: EdgeRef, time: number, o?: TrimOptions): Project =>
  (edge === 'cut' ? rollCut(p, ctx, id, time, o) : trim(p, ctx, id, edge, time, o));

/** Moves a selected edge or cut by whole frames. */
export function nudgeEdge(p: Project, ctx: Ctx, e: EdgeRef, frames: number, o?: TrimOptions): Project {
  const at = edgeTime(p, e);
  return at === undefined ? p : moveEdge(p, ctx, e, frameToTime(timeToFrame(at, p.fps) + frames, p.fps), o);
}

/** Shows another part of the file at the same place. `by`: seconds on the timeline, positive = later part. */
export function slip(p: Project, ctx: Ctx, id: string, by: number, o: TrimOptions = {}): Project {
  const w = new Work(p, ctx), n = w.pick([id])[0];
  if (!n || w.isStill(n)) return p;
  const set = [n, ...(o.solo ? [] : w.partners(n))];
  let d = w.frame(by) * ((n.it as Clip).reverse ? -1 : 1);
  for (const x of set) {
    const room = w.room(x, averageSpeed(n.it as Clip)), [back, on] = (x.it as Clip).reverse ? [room.tail, room.head] : [room.head, room.tail];
    d = clamp(d, -back, on);
  }
  if (!d) return p;
  const src = w.source(n, d);
  for (const x of set) {
    const it = x.it as Clip;
    x.it = { ...it, in: Math.max(0, it.in + src), out: Math.min(w.mediaOf(x)?.duration ?? Infinity, it.out + src) };
    w.fitSource(x);
  }
  return w.finish();
}

/** Moves an item between its neighbours, which give way: the one before grows while the one after shrinks. */
export function slide(p: Project, ctx: Ctx, id: string, time: number): Project {
  const w = new Work(p, ctx), n = w.pick([id])[0];
  if (!n) return p;
  const left = touchingBefore(w, n), right = touchingAfter(w, n), { before, after } = w.neighbours(n);
  const lo = left ? Math.max(1 - left.n, right ? -w.room(right).head : -Infinity) : Math.max((before ? endOf(before) : 0) - n.a, right ? -w.room(right).head : -Infinity);
  // With the magnet on the first clip has nothing in front of it that could grow.
  const stuck = n.kind === 'clip' && ctx.magnet && !left;
  const hi = stuck ? 0 : Math.min(left ? w.room(left).tail : Infinity, right ? right.n - 1 : after ? after.a - endOf(n) : Infinity);
  const d = clamp(w.frame(time) - n.a, Math.min(0, lo), Math.max(0, hi));
  if (!d) return p;
  if (n.kind === 'clip') { if (d < 0 && left) loseCaptions(w, n.a, d); else if (d > 0 && right) loseCaptions(w, endOf(n), d); }
  // What lies over a clip of the main track belongs to it, like its markers.
  const partners = w.partners(n).filter((x) => x.kind !== 'clip'), riders = n.kind === 'clip' ? [...ridersOf(w, [n]).keys()].filter((x) => !partners.includes(x)) : [];
  const placeMarks = n.kind === 'clip' ? w.holdMarks(n.a, endOf(n)) : null;
  if (left) w.moveTail(left, d);
  if (right) w.moveHead(right, d);
  n.a += d;
  w.touchMain();
  for (const x of partners) { x.a = Math.max(0, x.a + d); x.placed = true; }
  for (const x of riders) x.a += d;
  placeMarks?.((f) => f + d);
  return w.finish();
}

// ---------------------------------------------------------------- splitting

/**
 * Splits at `time`. With `ids`: those items (and their detached sound). 'clip': the clip of the main track.
 * 'all': everything there that is not locked. The right halves are returned.
 */
export function splitAt(p: Project, ctx: Ctx, time: number, what: string[] | 'clip' | 'all' = 'clip'): Edit {
  const w = new Work(p, ctx), f = w.frame(time);
  const inside = (n: Node) => n.a < f && endOf(n) > f && !w.isLocked(n);
  const targets = what === 'all' ? w.nodes.filter((n) => !n.gone && inside(n)) : what === 'clip' ? w.main().filter(inside) : w.pick(what).filter(inside);
  const select: string[] = [];
  for (const n of [...targets]) if (inside(n)) select.push(...splitWithPartners(w, n, f).map((x) => x.it.id));
  return { project: w.finish(), select };
}

/** Splits one item at many times: scene changes or beats. `source`: the times are seconds in the file, not on the timeline. */
export function splitAtTimes(p: Project, ctx: Ctx, id: string, times: number[], o: { source?: boolean } = {}): Edit {
  const w = new Work(p, ctx), n = w.pick([id])[0];
  if (!n) return { project: p, select: [] };
  const frames = [...new Set(times.map((t) => (o.source ? sourceToFrame(w, n, t) : w.frame(t))))].sort((a, b) => b - a);
  const made: string[] = [];
  for (const f of frames) if (n.a < f && endOf(n) > f) made.push(splitWithPartners(w, n, f)[0].it.id);
  return { project: w.finish(), select: [id, ...made.reverse()] };
}

/** Timeline frame at which an item shows source second `t`. */
function sourceToFrame(w: Work, n: Node, t: number): number {
  return n.a + Math.round(localOf(n.it as Clip, t) * w.r);
}

/**
 * Cuts silent stretches (seconds in the file) out of an item and closes up. Its detached sound is cut the same way.
 * `keep`: seconds of silence that stay on both sides, so words are not clipped.
 */
export function removeSilences(p: Project, ctx: Ctx, id: string, silences: { start: number; end: number }[], o: { keep?: number } = {}): Edit {
  const w = new Work(p, ctx), picked = w.pick([id])[0];
  if (!picked) return { project: p, select: [] };
  const set = w.ensemble(picked), n = set[0];
  const start = n.a, end = endOf(n), keep = o.keep ?? 0;
  const ranges: [number, number][] = [];
  for (const s of silences) {
    const e = [sourceToFrame(w, picked, s.start), sourceToFrame(w, picked, s.end)].sort((a, b) => a - b);
    // At the very edges of the item there is no word to protect.
    const x = e[0] <= start ? start : e[0] + w.frame(keep), y = e[1] >= end ? end : e[1] - w.frame(keep);
    if (y > x) ranges.push([x, y]);
  }
  const merged = mergeRanges(ranges);
  if (!merged.length) return { project: p, select: [id] };
  const pieces = [n];
  // From the right, so the first piece is always the one still to be cut.
  merged.reverse();
  for (const x of set) for (const [a, b] of merged) { const right = x.gone ? undefined : w.punch(x, a, b)[1]; if (x === n && right) pieces.push(right); }
  if (n.kind === 'clip') w.closeRanges(merged);
  else for (const like of set) for (const [a, b] of merged) w.shiftTrack(like, b, a - b);
  return { project: w.finish(), select: pieces.filter((x) => !x.gone).sort((a, b) => a.a - b.a).map((x) => x.it.id) };
}
