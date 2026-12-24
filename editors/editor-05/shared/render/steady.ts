import type { Clip, MediaItem } from '../model/types.ts';
import type { PlacedClip } from '../timeline/compile.ts';
import { clamp } from '../timeline/time.ts';
import { holdReach } from './follow.ts';
import { gridFps, shotAt } from './plan.ts';

/**
 * Takes the shake out of a shot. The server measures how the camera moved from
 * picture to picture. Here this path is smoothed, and every picture is moved,
 * turned and enlarged a little, so that it lies on the smooth path and no empty
 * border shows. What happens to a picture depends only on the few seconds of
 * the file around it, never on how the clip is cut.
 */

/** So many pictures are measured at once. */
export const MOTION_FRAMES = 240;
/** Values for each of them: movement to the right and down in picture heights, turn, zoom. */
export const MOTION_VALUES = 4;

export type MotionSource = (mediaId: string, piece: number) => Float32Array | null;

export interface Correction {
  /** Where in the source a place of the shown picture comes from: turned and sized around the middle, then moved. */
  warp: [number, number, number, number];
  drift: [number, number];
  zoom: number;
}

interface Way {
  key: string;
  frames: number;
  aspect: number;
  /** Half width of one smoothing step, in pictures. Three steps make a soft curve. */
  soft: number;
  /** The zoom changes no quicker than this. */
  calm: number;
  /** Zoom that is not exceeded. Where it is not enough, some of the movement stays. */
  most: number;
}

export function isSteady(clip: Pick<Clip, 'steady'>, media: MediaItem): boolean {
  return !!clip.steady && clip.steady > 0 && media.type === 'video' && (media.details?.frames ?? 0) > 2;
}

function wayOf(clip: Pick<Clip, 'steady' | 'speed'>, media: MediaItem): Way {
  const amount = clamp(clip.steady ?? 0, 0, 1);
  // What counts is how long something takes on the screen, not in the file.
  const perSecond = gridFps(media) * clamp(clip.speed ?? 1, 0.5, 4);
  const soft = Math.max(1, Math.round((0.15 + 1.6 * amount ** 1.5) * perSecond));
  const calm = Math.max(3, Math.round(1.2 * perSecond));
  const most = steadyLimit(clip);
  return { key: `${media.id}|${soft}|${calm}|${most.toFixed(4)}`, frames: media.details!.frames!, aspect: (media.width ?? 16) / (media.height ?? 9), soft, calm, most };
}

/** The most a stabilised shot is enlarged. */
export const steadyLimit = (clip: Pick<Clip, 'steady'>): number => 1.04 + 0.26 * clamp(clip.steady ?? 0, 0, 1);

const reachOf = (w: Way): number => w.calm * 4 + w.soft * 3 + 2;

/** Before its start and after its end, a file goes on as if it was turned around there. */
function folded(i: number, frames: number): number {
  const last = frames - 1;
  if (i >= 1 && i <= last) return i;
  const k = (((i - 1) % (2 * last)) + 2 * last) % (2 * last);
  return k < last ? k + 1 : 2 * last - k;
}

/** Parts of the measurement that are needed to correct the pictures from..to. */
export function piecesFor(clip: Pick<Clip, 'steady' | 'speed'>, media: MediaItem, from: number, to: number): number[] {
  const way = wayOf(clip, media);
  const reach = reachOf(way);
  const block = (f: number) => Math.floor(clamp(f, 0, way.frames - 1) / MOTION_FRAMES);
  const found = new Set<number>();
  const [a, b] = [block(from) * MOTION_FRAMES - reach, (block(to) + 1) * MOTION_FRAMES + reach];
  for (let i = a; i < b + 60; i += 60) found.add(Math.floor(folded(Math.min(i, b), way.frames) / MOTION_FRAMES));
  return [...found].sort((x, y) => x - y);
}

/** Parts that are needed to show a clip between two moments of the project, transitions included. */
export function measurementsOf(clip: PlacedClip, from = -Infinity, to = Infinity): number[] {
  if (!isSteady(clip.item, clip.media)) return [];
  const t0 = Math.max(from, Math.min(clip.start, clip.enter?.t0 ?? clip.start));
  const t1 = Math.min(to, Math.max(clip.end, clip.leave?.t1 ?? clip.end));
  if (t1 < t0) return [];
  const [a, b] = [shotAt(clip, t0).frame, shotAt(clip, t1).frame];
  // A part of the picture that moves with something looks a little ahead.
  const reach = holdReach(clip.item, clip.media);
  return piecesFor(clip.item, clip.media, Math.min(a, b) - reach, Math.max(a, b) + reach);
}

/** One smoothing step. The first and last `half` values of the result are not usable. */
function box(v: Float64Array, half: number): Float64Array {
  const out = new Float64Array(v.length);
  const n = half * 2 + 1;
  let sum = 0;
  for (let i = 0; i < Math.min(n, v.length); i++) sum += v[i];
  for (let i = half; i < v.length - half; i++) {
    out[i] = sum / n;
    sum += (v[i + half + 1] ?? 0) - v[i - half];
  }
  return out;
}
const smooth = (v: Float64Array, half: number): Float64Array => box(box(box(v, half), half), half);

/** The greatest value within `half` pictures. */
function greatest(v: Float64Array, half: number): Float64Array {
  const out = new Float64Array(v.length);
  const queue = new Int32Array(v.length);
  let [head, tail] = [0, 0];
  for (let i = 0; i < v.length + half; i++) {
    if (i < v.length) {
      while (tail > head && v[queue[tail - 1]] <= v[i]) tail--;
      queue[tail++] = i;
    }
    const at = i - half;
    if (at < 0) continue;
    while (queue[head] < at - half) head++;
    out[at] = v[queue[head]];
  }
  return out;
}

/** Smoothing times to choose from, as parts of the one that is wanted. */
const CLOSER = [1, 0.6, 0.36, 0.22, 0.13];

/** Values kept for each picture: source place (4 + 2 numbers) and zoom. */
const KEPT = 7;

export class Steadier {
  private source: MotionSource;
  private blocks = new Map<string, Float64Array | null>();

  constructor(source: MotionSource) { this.source = source; }

  /** Call when more was measured. */
  refresh(): void {
    for (const [key, block] of this.blocks) if (!block) this.blocks.delete(key);
  }

  /** What to do with one picture. Null if the movement around it is not known yet. */
  at(clip: Pick<Clip, 'steady' | 'speed'>, media: MediaItem, frame: number): Correction | null {
    const way = wayOf(clip, media);
    const f = clamp(Math.round(frame), 0, way.frames - 1);
    const n = Math.floor(f / MOTION_FRAMES);
    const key = `${way.key}|${n}`;
    let block = this.blocks.get(key);
    if (block === undefined) {
      block = this.work(way, media.id, n * MOTION_FRAMES);
      if (this.blocks.size > 80) for (const old of [...this.blocks.keys()].slice(0, 30)) this.blocks.delete(old);
      this.blocks.set(key, block);
    }
    if (!block) return null;
    const i = (f - n * MOTION_FRAMES) * KEPT;
    return { warp: [block[i], block[i + 1], block[i + 2], block[i + 3]], drift: [block[i + 4], block[i + 5]], zoom: block[i + 6] };
  }

  private work(way: Way, id: string, first: number): Float64Array | null {
    const { frames, aspect, soft, calm, most } = way;
    const reach = reachOf(way);
    const from = first - reach;
    const n = MOTION_FRAMES + reach * 2;
    // The path of the picture's content, counted from the first of these pictures:
    // a place p lies at scale * turned(p) + (x, y).
    const [size, turn, ax, ay, x, y] = Array.from({ length: 6 }, () => new Float64Array(n));
    ax[0] = 1;
    let piece = -1;
    let data: Float32Array | null = null;
    for (let i = 1; i < n; i++) {
      const k = folded(from + i, frames);
      const p = Math.floor(k / MOTION_FRAMES);
      if (p !== piece) { data = this.source(id, p); piece = p; }
      if (!data) return null;
      const at = (k - p * MOTION_FRAMES) * MOTION_VALUES;
      const [dx, dy, da, dz] = [data[at], data[at + 1], data[at + 2], data[at + 3]];
      const s = Math.exp(dz);
      const [c, o] = [s * Math.cos(da), s * Math.sin(da)];
      size[i] = size[i - 1] + dz;
      turn[i] = turn[i - 1] + da;
      ax[i] = c * ax[i - 1] - o * ay[i - 1];
      ay[i] = o * ax[i - 1] + c * ay[i - 1];
      x[i] = c * x[i - 1] - o * y[i - 1] + dx;
      y[i] = o * x[i - 1] + c * y[i - 1] + dy;
    }
    // How each picture would have to change to lie on a path that is more or less smooth.
    const edge = soft * 3;
    const changes = CLOSER.map(() => null as [Float64Array, Float64Array, Float64Array, Float64Array] | null);
    const change = (level: number) => {
      const known = changes[level];
      if (known) return known;
      const half = Math.max(1, Math.round(soft * CLOSER[level]));
      const [size2, turn2, ax2, ay2, x2, y2] = [size, turn, ax, ay, x, y].map((v) => smooth(v, half));
      const [ds, dt, mx, my] = Array.from({ length: 4 }, () => new Float64Array(n));
      for (let i = edge; i < n - edge; i++) {
        const len = ax[i] * ax[i] + ay[i] * ay[i];
        const rx = (ax2[i] * ax[i] + ay2[i] * ay[i]) / len;
        const ry = (ay2[i] * ax[i] - ax2[i] * ay[i]) / len;
        ds[i] = size2[i] - size[i];
        dt[i] = turn2[i] - turn[i];
        mx[i] = x2[i] - (rx * x[i] - ry * y[i]);
        my[i] = y2[i] - (ry * x[i] + rx * y[i]);
      }
      return (changes[level] = [ds, dt, mx, my]);
    };
    /** Source place of the middle, inverse size and turn, and the zoom that hides the border. Level 0 is the smoothest path. */
    const place = (i: number, level: number) => {
      const lower = Math.min(CLOSER.length, Math.floor(level));
      const k = level - lower;
      const a = lower < CLOSER.length ? change(lower) : null;
      const b = k > 0 && lower + 1 < CLOSER.length ? change(lower + 1) : null;
      const value = (v: 0 | 1 | 2 | 3) => (a ? a[v][i] * (1 - k) : 0) + (b ? b[v][i] * k : 0);
      const s = Math.exp(-value(0));
      const [c, o] = [s * Math.cos(value(1)), -s * Math.sin(value(1))];
      const [tx, ty] = [value(2), value(3)];
      const [dx, dy] = [c * tx - o * ty, o * tx + c * ty];
      const [w, h] = [aspect / 2, 0.5];
      const [freeX, freeY] = [w - Math.abs(dx), h - Math.abs(dy)];
      const zoom = freeX < 0.05 * w || freeY < 0.05 * h ? Infinity : Math.max(1, (Math.abs(c) * w + Math.abs(o) * h) / freeX, (Math.abs(o) * w + Math.abs(c) * h) / freeY);
      return { c, o, dx, dy, zoom };
    };

    // Where the picture shakes too much, the path is followed more closely.
    const level = new Float64Array(n);
    let limited = false;
    for (let i = edge; i < n - edge; i++) {
      let fits = 0;
      while (fits < CLOSER.length && place(i, fits).zoom > most) fits++;
      if (fits === 0) continue;
      let [lo, hi] = [fits - 1, fits];
      for (let k = 0; k < 7; k++) { const mid = (lo + hi) / 2; if (place(i, mid).zoom > most) lo = mid; else hi = mid; }
      level[i] = hi;
      limited = true;
    }
    const third = Math.max(1, Math.floor(calm / 3));
    const levels = limited ? smooth(greatest(level, calm), third) : level;
    const zoom = new Float64Array(n).fill(1);
    for (let i = edge + calm * 2; i < n - edge - calm * 2; i++) zoom[i] = Math.min(4, place(i, levels[i]).zoom);
    const zooms = smooth(greatest(zoom, calm), third);

    const out = new Float64Array(MOTION_FRAMES * KEPT);
    for (let i = 0; i < MOTION_FRAMES; i++) {
      const at = reach + i;
      const { c, o, dx, dy } = place(at, levels[at]);
      const z = zooms[at];
      out.set([c / z, -o / z / aspect, (o / z) * aspect, c / z, -dx / aspect, -dy, z], i * KEPT);
    }
    return out;
  }
}
