// Changing how fast videos and sounds play: at one speed, along a curve, backwards.
import { averageSpeed, hasCurve, itemLength, localOf, partOf, playedAt, rateValue, reachedAt, sourceAt, speedOf, speedRange, timeToFrame, type CurvePoint } from '@shared/timing';
import type { Clip, PlaceBeforeSpeed, Project, Title } from '@shared/types';
import { markTidy } from './normalise';
import { endOf, isCaption, lagOf, mapKeyframes, Work, type Ctx, type Node } from './work';
import { withTimes } from './word-times';

export const MIN_SPEED = 0.1;
export const MAX_SPEED = 16;

type Pace = Pick<Clip, 'speed' | 'speedCurve'>;
/** Where a moment of an item ends up. In frames after its start, before and after the change. */
type Move = (frames: number) => number;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const within = (v: number) => clamp(v, MIN_SPEED, MAX_SPEED);

/**
 * Changes the speed of videos and sounds. The part of the file that is used stays the same, the length changes. An item
 * lasts whole frames, so the edge may move by less than one; what that takes away comes back with the next change.
 */
export const setSpeed = (p: Project, ctx: Ctx, ids: string[], speed: number): Project => repace(p, ctx, ids, () => ({ speed: within(speed) }));

/** Like setSpeed, but a speed curve keeps its shape: all of it gets faster or slower, as far as its limits allow. */
export const setAverageSpeed = (p: Project, ctx: Ctx, ids: string[], speed: number): Project => repace(p, ctx, ids, (it) => {
  if (!hasCurve(it)) return { speed: within(speed) };
  const [slowest, fastest] = speedRange(it), factor = clamp(speed / averageSpeed(it), MIN_SPEED / slowest, MAX_SPEED / fastest);
  return curved(speedOf(it) * factor, it.speedCurve!);
});

/** Lets the speed change along these points, whose values are factors on the speed of the item. null: one speed again. */
export const setSpeedCurve = (p: Project, ctx: Ctx, ids: string[], points: readonly CurvePoint[] | null): Project =>
  repace(p, ctx, ids, (it) => (points ? curved(speedOf(it), points) : { speed: speedOf(it) }));

/** Two points at the same speed are no curve. A base speed or factor that a project cannot hold becomes part of the other. */
function curved(speed: number, points: readonly CurvePoint[]): Pace {
  const real = points.map((c) => ({ at: c.at, v: within(c.v * speed) }));
  if (real.length === 2 && real[0].v === real[1].v) return { speed: real[0].v };
  const factors = real.map((c) => ({ at: c.at, v: c.v / speed }));
  return speed === within(speed) && factors.every((c) => c.v >= 0.05 && c.v <= 100) ? { speed, speedCurve: factors } : { speed: 1, speedCurve: real };
}

function repace(p: Project, ctx: Ctx, ids: string[], pace: (it: Clip) => Pace): Project {
  const w = new Work(p, ctx), done = new Set<Node>(), changes: Change[] = [];
  for (const n of w.pick(ids)) {
    if (done.has(n) || w.isStill(n)) continue;
    const set = w.ensemble(n).filter((x) => !done.has(x)), clip = set[0], next = pace(clip.it as Clip);
    set.forEach((x) => done.add(x));
    const a = clip.a, end = endOf(clip), before = clip.n;
    const placeMarks = clip.kind === 'clip' ? w.holdMarks(a, end) : null;
    const others = set.slice(1).map((x) => ({ x, ahead: isAligned(x, clip) ? null : aheadOf(w, x, clip) }));
    const change = stretch(w, clip, next);
    for (const { x, ahead } of others) {
      if (ahead === null) { stretch(w, x, next, clip.n); continue; }
      const was = x.it as Clip;
      follow(w, x, clip, ahead);
      if (was.keyframes) x.it = { ...x.it, keyframes: mapKeyframes(was.keyframes, (t) => w.time(w.frame(localOf(x.it as Clip, sourceAt(was, t))))) } as Clip;
    }
    if (clip.kind !== 'clip') continue;
    changes.push(change);
    const grow = clip.n - before;
    const settled = new Set([...set, ...stretchRiders(w, set, a, end, change)]);
    // Clips behind always make room; they only move up when the magnet is on.
    if (grow < 0 && ctx.magnet) w.closeRanges([[end + grow, end]], { whole: true, skip: settled });
    if (grow > 0) {
      const after = w.main().find((m) => m !== clip && m.a >= end);
      w.openAt(end, ctx.magnet ? grow : after ? grow - (after.a - end) : 0, settled);
      if (after) w.tellMoved(after);
    }
    placeMarks?.((f, id) => clamp(a + ride(w, change, id, [f - a]).next[0], a, endOf(clip) - 1));
  }
  const made = w.finish();
  return made === p ? p : withPlaces(made, changes);
}

const isAligned = (x: Node, clip: Node): boolean => x.a === clip.a && x.n === clip.n;
/** How many seconds `x` runs ahead of its picture: up to about a frame, if it was moved by hand. */
function aheadOf(w: Work, x: Node, clip: Node): number {
  const it = x.it as Clip, lead = clip.it as Clip, d = localOf(lead, (it.reverse ? it.out : it.in) - lagOf(it, lead)) - w.time(x.a - clip.a);
  return Math.abs(d) < 1e-6 ? 0 : d;
}

/** An item and its length in frames. */
type Length = Pick<Node, 'it' | 'n'> & { it: Clip; /** What lay over it, if that is known. */ over?: Record<string, PlaceBeforeSpeed> };
/** What happened to an item: how it was before the first change of its speed, before this one, and how it is now. */
interface Change { first: Length; was: Length; next: Length; rides: Ride[] }

/** `frames`: it plays together with a picture that lasts so long. */
function stretch(w: Work, n: Node, pace: Pace, frames?: number): Change {
  const was: Length = { it: n.it as Clip, n: n.n }, before = beforeSpeed(w, n), next = paced(w, n, before, pace, frames), exact = moveFrom(w, before, next);
  const rounded = next !== before && Object.values(before.it.keyframes ?? {}).some((list) => list.some((k) => { const f = exact(k.t * w.r); return !near(f, Math.round(f)); }));
  n.n = next.n;
  n.it = remember(next.it, before.it, rounded);
  return { first: before, was, next, rides: [] };
}

/** The item at another speed. */
function paced(w: Work, n: Node, was: Length, pace: Pace, frames?: number): Length {
  const { it } = was, speed = averageSpeed(pace), max = w.mediaOf(n)?.duration;
  if (alike(written(pace), written(it)) && (frames ?? was.n) === was.n) return was;
  const { speed: _s, speedCurve: _c, ...rest } = it;
  const next = { ...rest, ...written(pace) } as Clip, fits = w.framesIn(it.reverse ? it.out : (max ?? it.out) - it.in, speed);
  const made = { ...n, it: next, n: Math.max(1, Math.min(frames ?? Math.round(((it.out - it.in) / speed) * w.r), fits)) }, len = w.source(made, made.n);
  if (it.reverse) next.in = Math.max(0, it.out - len); else next.out = Math.min(max ?? Infinity, it.in + len);
  const move = moveFrom(w, was, made as Length);
  if (it.keyframes) next.keyframes = mapKeyframes(it.keyframes, (t) => Math.round(move(t * w.r)) / w.r);
  w.clampTimes(made);
  return { it: made.it as Clip, n: made.n };
}
const moveFrom = (w: Work, was: Length, next: Length): Move => (hasCurve(was.it) || hasCurve(next.it)
  ? (f) => reachedAt(next.it, playedAt(was.it, w.time(f))) * w.r
  : (f) => (f * next.n) / was.n);

const written = ({ speed, speedCurve }: Pace): Pace => ({ ...(speed && speed !== 1 ? { speed } : {}), ...(speedCurve ? { speedCurve } : {}) });

// ---------------------------------------------------------------- trying a speed and going back

const alike = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
const FITTED = ['fadeIn', 'fadeOut', 'animIn', 'animOut'] as const;

/** Writes down how the item was before, unless all of that can be worked out. `rounded`: keyframes had to move to a whole frame. */
function remember(it: Clip, before: Clip, rounded: boolean): Clip {
  const { beforeSpeed: _, ...next } = it, lost = FITTED.filter((k) => !alike(next[k], before[k]));
  if (near(next.in, before.in) && near(next.out, before.out) && !lost.length && !rounded) return next;
  const fitted = Object.fromEntries(lost.map((k) => [k, before[k]])), keyframes = before.keyframes ? { keyframes: before.keyframes } : {};
  return { ...next, beforeSpeed: { ...usedBy(next, before), ...fitted, ...keyframes } };
}
const usedBy = (it: Clip, before: Clip): NonNullable<Clip['beforeSpeed']> => ({ in: before.in, out: before.out, ...written(before), now: [it.in, it.out] });

/** The item as it was before its last changes of speed. What has been changed in other ways since then stays as it is now. */
function beforeSpeed(w: Work, n: Node): Length {
  const { beforeSpeed: b, ...it } = n.it as Clip, now: Length = { it, n: n.n };
  if (!b || !near(b.now[0], it.in) || !near(b.now[1], it.out) || b.out > (w.mediaOf(n)?.duration ?? Infinity) + 1e-6) return now;
  const { now: _n, over, ...kept } = b, { speed: _s, speedCurve: _c, ...rest } = it;
  const first = { ...rest, ...kept } as Clip, was: Length = { it: first, n: Math.max(1, Math.round(itemLength(first) * w.r)), over };
  const made = paced(w, n, was, it, n.n).it, back = moveFrom(w, now, was);
  for (const k of FITTED) if (!alike(made[k], it[k])) Object.assign(first, { [k]: it[k] });
  if (!alike(made.keyframes, it.keyframes)) first.keyframes = mapKeyframes(it.keyframes, (t) => Math.round(back(t * w.r)) / w.r);
  return was;
}

/** Detached sound that begins or ends elsewhere than its picture: it moves like the picture again, for the part of the file it plays. */
function follow(w: Work, x: Node, clip: Node, ahead: number): void {
  const { speed: _s, speedCurve: _c, reverse: _r, ...it } = x.it as Clip, was = beforeSpeed(w, x).it, lead = clip.it as Clip, max = w.mediaOf(x)?.duration ?? it.out, lag = lagOf(it, lead);
  const frameOf = (source: number) => (localOf(lead, source - lag) - ahead) * w.r;
  const [first, last, begin, end] = (lead.reverse ? [was.out, was.in, max, 0] : [was.in, was.out, 0, max]).map(frameOf);
  const from = Math.max(Math.ceil(begin - 1e-4), Math.round(first)), to = Math.max(from + 1, Math.min(Math.floor(end + 1e-4), Math.round(last)));
  const part = partOf(lead, w.time(from) + ahead, w.time(to) + ahead), used = { in: Math.max(0, part.in + lag), out: Math.min(max, part.out + lag) };
  // A file of a frame or two may have nothing left to play in step: it stays as it is.
  if (used.out - used.in < 1e-6) return;
  x.a = clip.a + from; x.n = to - from; x.placed = true;
  x.it = { ...it, ...written(part), ...used, ...(lead.reverse ? { reverse: true } : {}) } as Clip;
  if (x.a < 0) w.moveHead(x, -x.a);
  w.clampTimes(x);
  x.it = remember(x.it as Clip, was, false);
}

// ---------------------------------------------------------------- what lies over a clip

/** Something over a clip whose speed changes: its start, and for captions its end. In frames after the start of the clip, not rounded. */
interface Ride { id: string; first: number[]; next: number[]; /** Where another moment of it goes. */ move: Move; before?: PlaceBeforeSpeed; /** As it was before the first change. */ it?: Title; track?: number }

/** An item or marker that is at `now` gets its place from the one it had before the first change, unless somebody has moved it since. */
function ride(w: Work, change: Change, id: string, now: number[]): Ride {
  const { first, was, next } = change, before = first.over?.[id], made: Ride = { id, first: [], next: [], move: moveFrom(w, was, next) };
  change.rides.push(made);
  if (before?.now.length === now.length && before.now.every((t, i) => w.frame(t) === now[i])) {
    const on = moveFrom(w, first, next), back = moveFrom(w, was, first);
    made.first = [before.start, before.end!].slice(0, now.length).map((t) => { const f = t * w.r; return Math.abs(f - Math.round(f)) < 1e-3 ? Math.round(f) : f; });
    // What its start lost by rounding, for the words of a caption.
    const exact = moveFrom(w, first, was)(made.first[0]), late = exact - Math.round(exact);
    made.next = made.first.map(on);
    return Object.assign(made, { before, move: (f: number) => on(back(f + late)) });
  }
  made.next = now.map(made.move);
  made.first = made.next.map(moveFrom(w, next, first));
  return made;
}

/** Titles and pictures over a clip stay with the same moment in it; captions also keep pace. */
function stretchRiders(w: Work, own: Node[], a: number, end: number, change: Change): Node[] {
  const riders: Node[] = [];
  for (const n of w.nodes) {
    if (n.gone || n.kind === 'clip' || n.pinned || own.includes(n) || w.isLocked(n) || n.a < a || n.a >= end) continue;
    const from = n.a - a, x = ride(w, change, n.it.id, isCaption(n) ? [from, endOf(n) - a] : [from]), [start, stop] = x.next, track = x.before?.track;
    // On the last frame at least, or it would belong to the next clip from now on.
    const to = a + Math.min(Math.round(start), change.next.n - 1);
    if (track && n.track === track[1] && !w.tracks[`${n.kind === 'audio' ? 'a' : 'v'}${track[0]}`]?.locked) n.track = track[0];
    if (stop !== undefined) { n.it = withFades(w, n, x.before); n.n = Math.max(1, a + Math.round(stop) - to); }
    if (n.kind === 'title') n.it = withTimes(n.it as Title, (n.it as Title).wordTimes?.map((t) => (x.move(from + t * w.r) - start) / w.r));
    n.a = to;
    Object.assign(x, { it: n.it, track: n.track });
    w.clampTimes(n);
    riders.push(n);
  }
  return riders;
}
/** A caption with the fades it had before it got too short for them. What has been changed since then stays. */
function withFades(w: Work, n: Node, before: PlaceBeforeSpeed | undefined): Title {
  const lost = FITTED.filter((k) => before?.[k] !== undefined), now = n.it as Title;
  if (!lost.length) return now;
  const made = { ...n, it: { ...now, ...Object.fromEntries(lost.map((k) => [k, before![k]])) } as Title }, first = made.it;
  w.clampTimes(made);
  return { ...first, ...Object.fromEntries(lost.filter((k) => !alike(made.it[k], now[k])).map((k) => [k, now[k]])) };
}

/** Writes down where things over these clips were, unless their new places say it for all of them. */
function withPlaces(p: Project, changes: Change[]): Project {
  const by = new Map(changes.filter((c) => c.next !== c.first && c.rides.length).map((c) => [c.next.it.id, c]));
  if (!by.size) return p;
  const all = new Map<string, Title>([...p.titles, ...(p.overlays ?? []), ...p.audio, ...(p.markers ?? []).map((m) => ({ id: m.id, start: m.t }))].map((x) => [x.id, x as Title]));
  const seconds = (frames: number) => Math.round((frames / rateValue(p.fps)) * 1e6) / 1e6;
  const clips = p.clips.map((clip) => {
    const change = by.get(clip.id), over: Record<string, PlaceBeforeSpeed> = {}, at = timeToFrame(clip.start, p.fps);
    let isLost = !!clip.beforeSpeed;
    for (const { id, first, next, it, track } of change?.rides ?? []) {
      const x = all.get(id);
      if (!x) continue;
      const now = [x.start, x.end].slice(0, next.length).map((t) => timeToFrame(t, p.fps) - at), [start, end] = first.map(seconds);
      const fades = first.length > 1 ? FITTED.filter((k) => !alike(x[k], it![k])) : [], isElsewhere = !!track && x.track !== track;
      isLost ||= fades.length > 0 || isElsewhere || now.some((f, i) => Math.abs(f - next[i]) > 1e-3);
      over[id] = { start, ...(end === undefined ? {} : { end }), ...Object.fromEntries(fades.map((k) => [k, it![k]])), ...(isElsewhere ? { track: [track, x.track ?? 1] } : {}), now: now.map(seconds) };
    }
    return change && isLost && Object.keys(over).length ? { ...clip, beforeSpeed: { ...(clip.beforeSpeed ?? usedBy(clip, change.first.it)), over } } : clip;
  });
  return markTidy({ ...p, clips });
}

/** Plays videos and sounds backwards, or forwards again. A speed curve stays as it is seen: what is slow at first stays so. */
export function toggleReverse(p: Project, ctx: Ctx, ids: string[]): Project {
  const w = new Work(p, ctx), done = new Set<Node>();
  for (const n of w.pick(ids)) {
    if (done.has(n) || w.isStill(n)) continue;
    const set = w.ensemble(n).filter((x) => !done.has(x)), clip = set[0];
    set.forEach((x) => done.add(x));
    const shorter = set.filter((x) => !isAligned(x, clip));
    for (const x of set) if (!shorter.includes(x)) turnAround(w, x);
    for (const x of shorter) follow(w, x, clip, 0);
  }
  return w.finish();
}

function turnAround(w: Work, n: Node): void {
  const { reverse, ...it } = n.it as Clip;
  n.it = (reverse ? it : { ...it, reverse: true }) as Clip;
  w.fitSource(n);
}
