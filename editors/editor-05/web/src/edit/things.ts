import type { Thing } from '../../../shared/model/types.ts';
import { ROW, thingAt } from '../../../shared/render/follow.ts';
import { clamp, round } from '../lib/util.ts';

/** From what the server found to the way of a thing, see `Thing.path`. */

/** What was marked in a picture of a file: its middle and size in parts of that picture. */
export interface Mark { frame: number; x: number; y: number; w: number; h: number }
/** The picture's shape, and how many of them there are. */
export interface Film { width: number; height: number; frames: number; fps: number }

/** Numbers in one row of the server's answer: middle, size compared to the mark, turn in radians, how sure it is. */
export const FOUND = 5;

/** Values for one picture after the other: middle, logarithm of the size, turn in degrees. */
interface Way { first: number; at: Float64Array[] }
const [X, Y, SIZE, TURN] = [0, 1, 2, 3];
const lengthOf = (w: Way): number => w.at[X].length;
const lastOf = (w: Way): number => w.first + lengthOf(w) - 1;

const longwise = ({ width, height }: Film): number => width / height;
/** Root of the marked area, as a part of the picture's height. */
export const sizeOf = (m: Mark, film: Film): number => Math.sqrt(m.w * m.h * longwise(film));
export const ratioOf = (m: Mark, film: Film): number => (m.w / m.h) * longwise(film);

// ---- one answer --------------------------------------------------------------------------------

/** Joins both directions. Pictures in which it was hidden are filled in, those after it was lost are left out. */
function join(mark: Mark, film: Film, before: Float32Array, after: Float32Array): Way {
  const rows: { frame: number; at: number[] }[] = [];
  const root = Math.log(sizeOf(mark, film));
  const add = (data: Float32Array, step: 1 | -1) => {
    for (let i = 1; i * FOUND + FOUND <= data.length; i++) {
      const [x, y, size, turn, sure] = data.subarray(i * FOUND, i * FOUND + FOUND);
      if (sure > 0 && size > 0) rows.push({ frame: mark.frame + i * step, at: [x, y, root + Math.log(size), (turn * 180) / Math.PI] });
    }
  };
  add(before, -1);
  rows.reverse();
  rows.push({ frame: mark.frame, at: [mark.x, mark.y, root, 0] });
  add(after, 1);
  const first = rows[0].frame;
  const way: Way = { first, at: [X, Y, SIZE, TURN].map(() => new Float64Array(rows[rows.length - 1].frame - first + 1)) };
  let next = 0;
  for (let f = 0; f < lengthOf(way); f++) {
    if (rows[next].frame < first + f) next++;
    const [a, b] = [rows[Math.max(0, next - 1)], rows[next]];
    const k = b.frame === a.frame ? 1 : (first + f - a.frame) / (b.frame - a.frame);
    way.at.forEach((list, v) => { list[f] = a.at[v] + (b.at[v] - a.at[v]) * k; });
  }
  return way;
}

/** Weights that follow a curve of the second degree and leave out what trembles around it. */
const CURVE: Record<number, readonly number[]> = {
  5: [-3, 12, 17, 12, -3].map((v) => v / 35),
  7: [-2, 3, 6, 7, 6, 3, -2].map((v) => v / 21),
  9: [-21, 14, 39, 54, 59, 54, 39, 14, -21].map((v) => v / 231),
};
/** The same over many pictures. */
const wide = (soft: number): number[] => {
  const reach = Math.ceil(soft * 3);
  const far = Array.from({ length: reach * 2 + 1 }, (_, i) => ((i - reach) / soft) ** 2);
  const total = (of: (u: number) => number) => far.reduce((sum, u) => sum + of(u) * Math.exp(-0.5 * u), 0);
  // Chosen so that a curve comes out exactly as it went in, although the weights end somewhere.
  const most = total((u) => u * u) / total((u) => u);
  const sum = total((u) => most - u);
  return far.map((u) => ((most - u) * Math.exp(-0.5 * u)) / sum);
};
function filtered(list: Float64Array, weights: readonly number[]): Float64Array {
  const n = list.length;
  const half = weights.length >> 1;
  // Beyond its ends the way goes on like it came.
  const at = (i: number): number => (i < 0 ? 2 * list[0] - list[Math.min(n - 1, -i)] : i >= n ? 2 * list[n - 1] - list[Math.max(0, 2 * (n - 1) - i)] : list[i]);
  return Float64Array.from(list, (_, i) => weights.reduce((sum, w, k) => sum + w * at(i + k - half), 0));
}
/** Movements smaller than `least` are taken for errors of the measurement and fade away, larger ones stay as they are. */
function calmed(list: Float64Array, curve: number, soft: number, least: number): Float64Array {
  const close = filtered(list, CURVE[curve]);
  const calm = filtered(list, wide(soft));
  return calm.map((v, i) => { const e = close[i] - v; return v + e - least * Math.tanh(e / least); });
}

/** The part of a marked box that lies within the picture. */
function inside(way: Way, i: number, ratio: number, aspect: number): number {
  const size = Math.exp(way.at[SIZE][i]);
  const part = (at: number, length: number) => Math.max(0, Math.min(1, at + length / 2) - Math.max(0, at - length / 2)) / length;
  return part(way.at[X][i], (size * Math.sqrt(ratio)) / aspect) * part(way.at[Y][i], size / Math.sqrt(ratio));
}

/** What went out of the picture goes on until nothing of it can be seen any more. */
function leaving(way: Way, mark: Mark, film: Film): Way {
  const [ratio, aspect] = [ratioOf(mark, film), longwise(film)];
  const n = lengthOf(way);
  const back = Math.min(6, n - 1);
  const most = Math.round(film.fps);
  const further = (end: number, step: 1 | -1, room: number): number[][] => {
    const seen = inside(way, end, ratio, aspect);
    if (back < 2 || seen > 0.92 || seen >= inside(way, end - step * back, ratio, aspect)) return [];
    const speed = way.at.map((list) => (list[end] - list[end - step * back]) / back);
    const more: number[][] = [];
    const gone = (at: number[]) => { const one: Way = { first: 0, at: at.map((v) => Float64Array.of(v)) }; return inside(one, 0, ratio, aspect) <= 0; };
    for (let k = 1; k <= Math.min(most, room); k++) {
      const at = way.at.map((list, v) => (v === SIZE || v === TURN ? list[end] : list[end] + speed[v] * k));
      more.push(at);
      if (gone(at)) break;
    }
    return more;
  };
  const head = further(0, -1, way.first).reverse();
  const tail = further(n - 1, 1, film.frames - 1 - lastOf(way));
  if (head.length + tail.length === 0) return way;
  return { first: way.first - head.length, at: way.at.map((list, v) => Float64Array.from([...head.map((r) => r[v]), ...list, ...tail.map((r) => r[v])])) };
}

/** How far a straight line may be away from the true way: place and size as parts of the picture's height, turn in degrees. */
const CLOSE = { place: 0.0003, size: 0.004, turn: 0.2 };

/** Keeps only the pictures between which it moves evenly. */
function rows(way: Way, film: Film, keep: readonly number[] = []): number[] {
  const n = lengthOf(way);
  const scale = [longwise(film) / CLOSE.place, 1 / CLOSE.place, 1 / CLOSE.size, 1 / CLOSE.turn];
  const kept = new Uint8Array(n);
  const fixed = [0, ...keep.map((f) => f - way.first).filter((i) => i > 0 && i < n - 1).sort((a, b) => a - b), n - 1];
  for (const i of fixed) kept[i] = 1;
  const open = fixed.slice(1).map((b, i): [number, number] => [fixed[i], b]);
  while (open.length > 0) {
    const [a, b] = open.pop()!;
    let [worst, off] = [-1, 1];
    for (let i = a + 1; i < b; i++) {
      const k = (i - a) / (b - a);
      for (let v = 0; v < 4; v++) {
        const list = way.at[v];
        const e = Math.abs(list[i] - list[a] - (list[b] - list[a]) * k) * scale[v];
        if (e > off) { off = e; worst = i; }
      }
    }
    if (worst < 0) continue;
    kept[worst] = 1;
    open.push([a, worst], [worst, b]);
  }
  const path: number[] = [];
  for (let i = 0; i < n; i++) if (kept[i]) path.push(way.first + i, round(way.at[X][i], 5), round(way.at[Y][i], 5), Math.max(1e-5, round(Math.exp(way.at[SIZE][i]), 5)), round(way.at[TURN][i], 2));
  return path;
}

/** The way of something that was marked and followed in both directions. Both answers begin with the marked picture. */
export function pathOf(mark: Mark, film: Film, before: Float32Array, after: Float32Array): number[] {
  const way = join(mark, film, before, after);
  const aspect = longwise(film);
  const small = 0.0012;
  way.at = [calmed(way.at[X], 5, 5, small / aspect), calmed(way.at[Y], 5, 5, small), calmed(way.at[SIZE], 9, 8, 0.004), calmed(way.at[TURN], 7, 6, 0.15)];
  return rows(leaving(way, mark, film), film);
}

// ---- marked once more -----------------------------------------------------------------------------

/** The part of a path between two pictures, one row for each of them. */
function dense(path: readonly number[], from: number, to: number): Way {
  const way: Way = { first: from, at: [X, Y, SIZE, TURN].map(() => new Float64Array(to - from + 1)) };
  for (let i = 0; i <= to - from; i++) {
    const { x, y, size, turn } = thingAt(path, from + i);
    [x, y, Math.log(size), turn].forEach((v, k) => { way.at[k][i] = v; });
  }
  return way;
}
const firstOf = (path: readonly number[]): number => path[0];
const finalOf = (path: readonly number[]): number => path[path.length - ROW];
const wrapped = (turn: number): number => turn - 360 * Math.round(turn / 360);

/**
 * Something was marked again, because it had been lost or mixed up with something else. What was found from
 * there replaces the old way, but only up to the pictures that were marked before: those are right for sure.
 */
export function amended(thing: Thing, mark: number, fresh: readonly number[], film: Film): Thing {
  const old = thing.path;
  const marks = [...new Set([...(thing.marks ?? []).filter((m) => Math.abs(m - mark) > 1), mark])].sort((a, b) => a - b);
  const [a, b] = [marks[marks.indexOf(mark) - 1], marks[marks.indexOf(mark) + 1]];
  const [lo, hi] = [Math.min(firstOf(old), firstOf(fresh)), Math.max(finalOf(old), finalOf(fresh))];
  const [was, now] = [dense(old, lo, hi), dense(fresh, lo, hi)];
  const n = hi - lo + 1;
  const aspect = longwise(film);
  const far = (f: number): number => {
    const i = f - lo;
    return Math.hypot((was.at[X][i] - now.at[X][i]) * aspect, was.at[Y][i] - now.at[Y][i]) / Math.exp(was.at[SIZE][i]);
  };
  const fade = Math.max(2, Math.round(film.fps * 0.35));
  // How much of the new way counts, and how much has to be added to it so that it meets the marks.
  const weight = new Float64Array(n).fill(1);
  const extra = [X, Y, SIZE, TURN].map(() => new Float64Array(n));
  const gap = (f: number, v: number): number => was.at[v][f - lo] - now.at[v][f - lo];
  const turns: [number, number][] = [];
  const side = (other: number | undefined, step: 1 | -1) => {
    // Beyond this picture nothing new was found.
    const end = step < 0 ? firstOf(fresh) : finalOf(fresh);
    const edge = step < 0 ? firstOf(old) : finalOf(old);
    const within = (f: number) => (f - mark) * step >= 0 && f >= lo && f <= hi;
    const old2 = (from: number) => { for (let f = from; within(f); f += step) weight[f - lo] = 0; };
    if (other !== undefined && (end - other) * step >= 0 && far(other) < 0.5) {
      // It arrives where it was marked before. What is left of a difference spreads over the pictures between both.
      for (let f = mark; (other - f) * step >= 0; f += step) for (const v of [X, Y, SIZE]) extra[v][f - lo] = gap(other, v) * ((f - mark) / (other - mark));
      turns.push([other, gap(other, TURN)]);
      old2(other + step);
      return;
    }
    const stop = other !== undefined && (end - other) * step > 0 ? other : end;
    if ((edge - stop) * step <= 0) {
      if ((edge - mark) * step > 0) turns.push([edge, gap(edge, TURN)]);
      return;
    }
    // One of the two went wrong somewhere in between. They take turns where they are closest to each other.
    let best = stop;
    for (let f = stop; (f - mark) * step > 0; f -= step) if (far(f) < far(best)) best = f;
    if ((stop - best) * step < fade / 2) best = stop - Math.round(fade / 2) * step;
    if ((best - mark) * step < 0) best = mark;
    turns.push([best, gap(best, TURN)]);
    for (let f = mark; within(f); f += step) weight[f - lo] = clamp(0.5 - ((f - best) * step) / fade, 0, 1);
    old2(stop + step);
    weight[mark - lo] = 1;
  };
  side(a, -1);
  side(b, 1);
  // Nobody can mark how something is turned, so that goes on from what was known.
  if (turns.length === 0) turns.push([mark, gap(clamp(mark, firstOf(old), finalOf(old)), TURN)]);
  turns.sort((p, q) => p[0] - q[0]);
  const [[f0, t0], [f1, t1]] = [turns[0], turns[turns.length - 1]];
  const later = f1 > f0 ? t0 + wrapped(t1 - t0) : t0;
  for (let i = 0; i < n; i++) extra[TURN][i] = t0 + (later - t0) * (f1 > f0 ? clamp((lo + i - f0) / (f1 - f0), 0, 1) : 0);
  const way: Way = { first: lo, at: [X, Y, SIZE, TURN].map((v) => Float64Array.from({ length: n }, (_, i) => {
    const fresh2 = now.at[v][i] + extra[v][i];
    const kept = was.at[v][i] + (v === TURN && f1 > f0 && lo + i > mark ? later - t1 : 0);
    const k = weight[i] * weight[i] * (3 - 2 * weight[i]);
    return kept + (fresh2 - kept) * k;
  })) };
  return { ...thing, path: rows(way, film, marks), marks };
}
