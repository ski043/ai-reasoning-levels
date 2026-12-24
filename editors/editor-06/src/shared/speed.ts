// How fast an item runs at every moment, and all that follows from it: how long it takes, what it shows when, and when
// it shows something. Everything that needs one of these asks here.
//
// Without a curve an item runs at `speed` from beginning to end. With one, its points give the speed at places of the
// used part, and between two points the speed changes evenly in time, like a car that accelerates steadily. So for a leg
// that covers d seconds of the file and goes from speed p to speed q:
//
//   it takes           T    = 2d / (p + q)
//   t seconds into it  x(t) = p t + (q - p) t² / 2T   seconds of the file have been played, at the speed p + (q - p) t / T
//   and x is reached   t(x) = 2x / (p + r)            where r = √(p² + (q² - p²) x / d) is the speed there
//
// A leg that is cut anywhere is two legs of the same kind, so cutting a clip never changes how the rest of it moves.
// Before its start and after its end (transitions play on there) an item keeps the speed of that edge.
import type { SoundProps } from './types';

type Pace = Pick<SoundProps, 'speed' | 'speedCurve'>;
/** The part of an item that says what it plays. */
export type Played = Pace & { in: number; out: number; reverse?: boolean };
export type CurvePoint = NonNullable<SoundProps['speedCurve']>[number];

const SLOWEST = 0.05, FASTEST = 100;
const clamp = (v: number) => Math.min(FASTEST, Math.max(SLOWEST, v));

/** The speed of an item without a curve; with one, what its values are multiplied with. */
export const speedOf = (it: { speed?: number }) => {
  const s = it.speed;
  return typeof s === 'number' && Number.isFinite(s) && s > 0 ? clamp(s) : 1;
};

/** A curve worked out for one second of the file. `t`: when each point is reached. */
interface Legs { speed: number; at: number[]; v: number[]; t: number[] }
const known = new WeakMap<CurvePoint[], Legs>();

function legsOf(it: Pace): Legs | null {
  const curve = it.speedCurve;
  if (!curve || curve.length < 2) return null;
  const speed = speedOf(it), hit = known.get(curve);
  if (hit?.speed === speed) return hit;
  const at = curve.map((p) => p.at), v = curve.map((p) => clamp(p.v * speed)), t = [0];
  for (let i = 1; i < at.length; i++) t.push(t[i - 1] + (2 * (at[i] - at[i - 1])) / (v[i - 1] + v[i]));
  const legs = { speed, at, v, t };
  known.set(curve, legs);
  return legs;
}

/** The last leg that begins at or before `x`. */
function legAt(begins: number[], x: number): number {
  let lo = 0, hi = begins.length - 2;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (begins[m] <= x) lo = m; else hi = m - 1; }
  return lo;
}

export const hasCurve = (it: Pace): boolean => !!legsOf(it);

/** Seconds the item takes on the timeline. */
export function itemLength(it: Played): number {
  const legs = legsOf(it);
  return legs ? (it.out - it.in) * legs.t[legs.t.length - 1] : (it.out - it.in) / speedOf(it);
}

/** Seconds of the file that have been played `local` seconds after the start. Below 0 before it. */
export function playedAt(it: Played, local: number): number {
  const legs = legsOf(it), used = it.out - it.in;
  if (!legs || !(used > 0)) return local * speedOf(it);
  const { at, v, t } = legs, end = t.length - 1, x = local / used;
  if (x <= 0) return local * v[0];
  if (x >= t[end]) return used + (local - used * t[end]) * v[end];
  const i = legAt(t, x), into = x - t[i];
  return used * (at[i] + into * (v[i] + ((v[i + 1] - v[i]) * into) / (2 * (t[i + 1] - t[i]))));
}

/** The opposite of playedAt: seconds after the start when `played` seconds of the file are over. */
export function reachedAt(it: Played, played: number): number {
  const legs = legsOf(it), used = it.out - it.in;
  if (!legs || !(used > 0)) return played / speedOf(it);
  const { at, v, t } = legs, end = t.length - 1, x = played / used;
  if (x <= 0) return played / v[0];
  if (x >= 1) return used * t[end] + (played - used) / v[end];
  const i = legAt(at, x), into = x - at[i], p = v[i], q = v[i + 1];
  return used * (t[i] + (2 * into) / (p + Math.sqrt(p * p + ((q * q - p * p) * into) / (at[i + 1] - at[i]))));
}

/** Second of the file shown `local` seconds after the start, which may lie outside of the file. */
export const sourceAt = (it: Played, local: number): number => (it.reverse ? it.out - playedAt(it, local) : it.in + playedAt(it, local));
/** The opposite: seconds after the start when second `source` of the file is shown. */
export const localOf = (it: Played, source: number): number => reachedAt(it, it.reverse ? it.out - source : source - it.in);

/** How fast it runs `local` seconds after the start. */
export function speedAt(it: Played, local: number): number {
  const legs = legsOf(it), used = it.out - it.in;
  if (!legs || !(used > 0)) return speedOf(it);
  const { v, t } = legs, end = t.length - 1, x = local / used;
  if (x <= 0) return v[0];
  if (x >= t[end]) return v[end];
  const i = legAt(t, x);
  return v[i] + ((v[i + 1] - v[i]) * (x - t[i])) / (t[i + 1] - t[i]);
}

/** The speed at which it would take as long without a curve. */
export function averageSpeed(it: Pace): number {
  const legs = legsOf(it);
  return legs ? 1 / legs.t[legs.t.length - 1] : speedOf(it);
}

export function speedRange(it: Pace): [slowest: number, fastest: number] {
  const legs = legsOf(it);
  return legs ? [Math.min(...legs.v), Math.max(...legs.v)] : [speedOf(it), speedOf(it)];
}

/** The legs of a curve in seconds after the start: when each begins, what has been played by then, and the speed there. */
export function legsIn(it: Played): { local: number; played: number; speed: number }[] {
  const legs = legsOf(it), used = it.out - it.in;
  if (!legs) return [{ local: 0, played: 0, speed: speedOf(it) }, { local: itemLength(it), played: used, speed: speedOf(it) }];
  return legs.t.map((t, i) => ({ local: used * t, played: used * legs.at[i], speed: legs.v[i] }));
}

/** Points closer together than this part of the item are one. */
const APART = 1e-9;
const alike = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(a, b);

/**
 * What an item plays between two moments, in seconds after its start: the same motion with other edges. They may lie
 * outside of the item, where it goes on at the speed of the edge.
 */
export function partOf(it: Played, from: number, to: number): Pick<Played, 'in' | 'out' | 'speed' | 'speedCurve'> {
  const legs = legsOf(it), a = playedAt(it, from), b = playedAt(it, to);
  const cut = it.reverse ? { in: it.out - b, out: it.out - a } : { in: it.in + a, out: it.in + b };
  if (!legs) return { ...cut, speed: it.speed };
  const { speed, at, v } = legs, end = at.length - 1, used = it.out - it.in;
  // An edge that moves outwards at a steady speed leaves no point behind where it used to be.
  const isOver = (i: number) => (i === 0 && alike(v[0], v[1])) || (i === end && alike(v[end], v[end - 1]));
  const points = [{ at: 0, v: speedAt(it, from) }];
  at.forEach((place, i) => { const x = (place * used - a) / (b - a); if (x > APART && x < 1 - APART && !isOver(i)) points.push({ at: x, v: v[i] }); });
  points.push({ at: 1, v: speedAt(it, to) });
  return { ...cut, ...paceOf(points, speed) };
}

/** `speed` and `speedCurve` for an item that runs through these speeds. Without any change of speed there is no curve. */
export function paceOf(points: readonly CurvePoint[], speed: number): Required<Pick<Pace, 'speed'>> & Pick<Pace, 'speedCurve'> {
  if (points.every((p) => alike(p.v, points[0].v))) return { speed: points[0].v, speedCurve: undefined };
  return { speed, speedCurve: points.map((p) => ({ at: p.at, v: p.v / speed })) };
}
