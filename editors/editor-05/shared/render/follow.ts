import { LARGEST_ZOOM } from '../model/schema.ts';
import type { Clip, Follow, Hold, Keyframes, Mask, MediaItem, Thing, Zoom } from '../model/types.ts';
import type { CompiledProject, PlacedClip, PlacedZoom } from '../timeline/compile.ts';
import { animated } from '../timeline/ease.ts';
import { clamp } from '../timeline/time.ts';
import { motionAt, REST, type Motion } from './animate.ts';
import { clipSize, poseAt, type Box, type Pose } from './geometry.ts';
import { gridFps, shotAt, type Shot } from './plan.ts';
import type { Correction } from './steady.ts';

/**
 * Things that were followed through a file: where they are in the finished picture, and how something
 * that is tied to them goes along. The way of a thing belongs to the file. So it still fits when the
 * clip is cut, moved, played faster, made larger or stabilised later on.
 *
 * Zooms are part of this. They move everything beneath them in the same way as a thing moves what is
 * tied to it. So handles, areas and followers fit to a picture that is zoomed in, too.
 */

/** Numbers in one row of `Thing.path`. */
export const ROW = 5;

/** Middle of a thing in parts of a picture, its size as a part of the picture's height, and its turn in degrees. */
export interface Seat { x: number; y: number; size: number; turn: number }

/** Where a thing is in one picture of its file. Before the first row and after the last one it stays. */
export function thingAt(path: readonly number[], frame: number): Seat {
  let lo = 0;
  let hi = path.length / ROW - 1;
  if (frame <= path[0]) hi = 0;
  else if (frame >= path[hi * ROW]) lo = hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (path[mid * ROW] <= frame) lo = mid;
    else hi = mid;
  }
  const [a, b] = [lo * ROW, hi * ROW];
  const k = lo === hi ? 0 : (frame - path[a]) / (path[b] - path[a]);
  const v = (i: number) => path[a + i] + (path[b + i] - path[a + i]) * k;
  return { x: v(1), y: v(2), size: v(3), turn: v(4) };
}

// ---- what is tied to a thing --------------------------------------------------------------

/** What happened to a thing since something was tied to it: it went from one place to another, grew and turned. */
export interface Tie { from: [number, number]; to: [number, number]; scale: number; turn: number }

const turned = (x: number, y: number, degrees: number): [number, number] => {
  const a = (degrees * Math.PI) / 180;
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
};

/** Where something tied to a thing is now. `aspect` is the width of the picture compared to its height. */
export function tied(tie: Tie | null, x: number, y: number, aspect: number): [number, number] {
  if (!tie) return [x, y];
  const [dx, dy] = turned((x - tie.from[0]) * aspect, y - tie.from[1], tie.turn);
  return [tie.to[0] + (dx * tie.scale) / aspect, tie.to[1] + dy * tie.scale];
}

/** The other way around: the own place of something that is seen at x, y. */
export function untied(tie: Tie | null, x: number, y: number, aspect: number): [number, number] {
  if (!tie) return [x, y];
  const [dx, dy] = turned(((x - tie.to[0]) * aspect) / tie.scale, (y - tie.to[1]) / tie.scale, -tie.turn);
  return [tie.from[0] + dx / aspect, tie.from[1] + dy];
}

/** Two movements as one: what `first` moves is moved again by `then`. */
export const joined = (then: Tie | null, first: Tie | null, aspect: number): Tie | null =>
  (then && first ? { from: first.from, to: tied(then, first.to[0], first.to[1], aspect), scale: first.scale * then.scale, turn: first.turn + then.turn } : then ?? first);

/** A mask after the thing it follows has moved it, and its own values for one that is seen like that. */
export function tiedMask(tie: Tie | null, mask: Mask, aspect: number): Mask {
  if (!tie) return mask;
  const [x, y] = tied(tie, mask.x, mask.y, aspect);
  const k = tie.scale;
  return { ...mask, x, y, w: mask.w * k, h: mask.h * k, rotation: (mask.rotation ?? 0) + tie.turn, feather: (mask.feather ?? 0) * k, radius: (mask.radius ?? 0) * k };
}
export function untiedMask(tie: Tie | null, mask: Mask, aspect: number): Mask {
  if (!tie) return mask;
  const [x, y] = untied(tie, mask.x, mask.y, aspect);
  const k = 1 / tie.scale;
  return { ...mask, x, y, w: mask.w * k, h: mask.h * k, rotation: (mask.rotation ?? 0) - tie.turn, feather: (mask.feather ?? 0) * k, radius: (mask.radius ?? 0) * k };
}

/** A mask at a moment: with its keyframes, and where the thing it follows has taken it. */
export function maskAt(mask: Mask, keys: Keyframes | undefined, local: number, tie: Tie | null = null, aspect = 1): Mask {
  const v = (prop: 'x' | 'y' | 'w' | 'h' | 'rotation' | 'feather', fallback: number) => animated(keys, `mask:${prop}`, local, mask[prop] ?? fallback);
  return tiedMask(tie, { ...mask, x: v('x', 0.5), y: v('y', 0.5), w: v('w', 0.5), h: v('h', 0.5), rotation: v('rotation', 0), feather: v('feather', 0) }, aspect);
}

// ---- a part of the picture that moves with a thing ----------------------------------------------

export type Crop = NonNullable<Clip['crop']>;
const WHOLE: Crop = { l: 0, t: 0, r: 0, b: 0 };

/** Seconds over which a way is averaged, as a standard deviation: for a calm camera, and for one that only lacks the smallest jitter. */
const calmFor = (calm = 0.5): [number, number] => [0.07 + 1.2 * calm ** 1.5, 0.06];
/** The same in pictures of a clip. */
function softness(hold: Hold, clip: Pick<Clip, 'speed'>, media: MediaItem): [number, number] {
  const perSecond = gridFps(media) * clamp(clip.speed ?? 1, 0.5, 4);
  const [calm, close] = calmFor(hold.calm);
  return [Math.max(0.5, calm * perSecond), Math.max(0.5, close * perSecond)];
}
const FAR = 2.6;
/** The camera stays calm as long as the thing does not come too far away from its place. */
const lead = (calm: number, close: number, room: number): number => close - room * Math.tanh((close - calm) / room);

/** Where the thing is held in the part of the file that is shown, before that is mirrored. */
const placeOf = ({ hold, flipX, flipY }: Clip): [number, number] => [flipX ? 1 - (hold?.x ?? 0.5) : hold?.x ?? 0.5, flipY ? 1 - (hold?.y ?? 0.5) : hold?.y ?? 0.5];

/** So many pictures before and after one decide which part of it is shown. */
export const holdReach = (clip: Clip, media: MediaItem): number => (clip.hold ? Math.ceil(softness(clip.hold, clip, media)[0] * FAR) : 0);

// ---- the camera --------------------------------------------------------------------------------------

/** What the camera shows: the part of the picture around a point that is seen `by` times as large. */
export interface View { x: number; y: number; by: number }
const ALL: View = { x: 0.5, y: 0.5, by: 1 };

const soft = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const MOVES: Record<NonNullable<Zoom['move']>, (t: number) => number> = { soft, quick: (t) => soft(1 - (1 - t) ** 2), even: (t) => t };

/** On the way from one view to another. The camera moves on a straight line, and comes closer at an even pace. */
export function between(a: View, b: View, k: number): View {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const smaller = a.by / b.by;
  const far = Math.abs(smaller - 1) < 1e-4 ? k : (smaller ** k - 1) / (smaller - 1);
  return { x: a.x + (b.x - a.x) * far, y: a.y + (b.y - a.y) * far, by: a.by * (b.by / a.by) ** k };
}

/** The view never leaves the picture. */
export function inside({ x, y, by }: View): View {
  const half = 0.5 / Math.max(1, by);
  return { x: clamp(x, half, 1 - half), y: clamp(y, half, 1 - half), by: Math.max(1, by) };
}

// ---- finding things --------------------------------------------------------------------------------

export type Corrections = (clip: PlacedClip, frame: number) => Correction | null;

interface Posed { x?: number; y?: number; scale?: number; rotation?: number; opacity?: number; keys?: Keyframes; follow?: Follow }

export interface Placed {
  /** Where the clip is at rest, and with its movement. Both in pixels. */
  rest: Box;
  box: Box;
  pose: Pose;
  motion: Readonly<Motion>;
  /** What the thing it follows and the camera did to it. */
  tie: Tie | null;
  /** How much larger the camera makes it. */
  zoom: number;
}

interface Known { things: Map<string, Thing>; clips: Map<string, PlacedClip[]> }
const known = new WeakMap<CompiledProject, Known>();

/** The followed things of a project, and the clips of each file. After a clip was cut in two, both parts show the same things. */
function knownIn(compiled: CompiledProject): Known {
  let found = known.get(compiled);
  if (!found) {
    found = { things: new Map(compiled.project.things?.map((t) => [t.id, t])), clips: new Map() };
    for (const clip of [...compiled.main, ...compiled.overlays]) {
      const list = found.clips.get(clip.media.id);
      if (list) list.push(clip);
      else found.clips.set(clip.media.id, [clip]);
    }
    known.set(compiled, found);
  }
  return found;
}

/** Things can be tied to clips that are tied to things themselves. */
const DEEPEST = 3;
/** Above everything. */
const TOP = Infinity;

export class Finder {
  /** Number of the picture that is really shown for a clip. While a jump is on its way, that may be another one. */
  readonly shown = new Map<string, number>();
  /** This zoom and all above it do nothing for the moment, because its part of the picture is being chosen. All of them, if it is `*`. */
  flat: string | null = null;
  private readonly compiled: CompiledProject;
  private readonly width: number;
  private readonly height: number;
  private readonly correction: Corrections;

  /** `width` and `height` of the picture in pixels. */
  constructor(compiled: CompiledProject, width: number, height: number, correction: Corrections) {
    this.compiled = compiled;
    this.width = width;
    this.height = height;
    this.correction = correction;
  }

  /** The clip with this id, on whichever track, and all clips of a file. */
  clip = (id: string): PlacedClip | undefined => this.compiled.main.find((c) => c.item.id === id) ?? this.compiled.overlays.find((c) => c.item.id === id);
  clipsOf = (mediaId: string): readonly PlacedClip[] => knownIn(this.compiled).clips.get(mediaId) ?? [];

  /** How high an item lies. Only zooms above it move it. */
  levelOf(id: string): number {
    if (this.compiled.main.some((c) => c.item.id === id)) return -1;
    const at = this.compiled.upper.findIndex((l) => (l.kind === 'clips' ? l.clips.some((c) => c.item.id === id) : l.placed.item.id === id));
    return at < 0 ? TOP : at;
  }

  /** The part of the file that a clip shows at one of its pictures, as the parts that are cut away. */
  crop(clip: PlacedClip, frame: number): Crop {
    const { item } = clip;
    const crop = item.crop ?? WHOLE;
    const [w, h] = [1 - crop.l - crop.r, 1 - crop.t - crop.b];
    const at = this.gaze(clip, frame, w, h);
    if (!at) return crop;
    const [px, py] = placeOf(item);
    const l = clamp(at[0] - px * w, 0, 1 - w);
    const t = clamp(at[1] - py * h, 0, 1 - h);
    return { l, t, r: Math.max(0, 1 - w - l), b: Math.max(0, 1 - h - t) };
  }

  /** What the part a clip shows is turned towards, while it moves with a thing. The part has the size w × h. */
  gaze(clip: PlacedClip, frame: number, w: number, h: number): [number, number] | null {
    const { item, media } = clip;
    const { hold } = item;
    const path = hold && this.path(clip, hold.thing);
    if (!path) return null;
    const last = Math.max(0, (media.details?.frames ?? 1) - 1);
    const average = (soft: number): [number, number] => {
      const reach = Math.ceil(soft * FAR);
      const step = Math.max(1, Math.ceil(reach / 48));
      let [sum, x, y] = [0, 0, 0];
      for (let k = -reach; k <= reach; k += step) {
        const f = clamp(frame + k, 0, last);
        const seat = this.steadied(clip, thingAt(path, f), f);
        const weight = Math.exp(-0.5 * (k / soft) ** 2);
        sum += weight;
        x += seat.x * weight;
        y += seat.y * weight;
      }
      return [x / sum, y / sum];
    };
    const [calm, close] = softness(hold, item, media).map(average);
    return [lead(calm[0], close[0], w * 0.12), lead(calm[1], close[1], h * 0.12)];
  }

  private path(clip: PlacedClip, thing: string): readonly number[] | null {
    const found = knownIn(this.compiled).things.get(thing);
    return found?.mediaId === clip.media.id ? found.path : null;
  }

  /** From the picture of the file to the stabilised one. */
  private steadied(clip: PlacedClip, seat: Seat, frame: number): Seat {
    const moved = this.correction(clip, frame);
    if (!moved) return seat;
    const { warp: [a, b, c, d], drift } = moved;
    const aspect = (clip.media.width ?? 16) / (clip.media.height ?? 9);
    const det = a * d - b * c;
    const [x, y] = [seat.x - 0.5 - drift[0], seat.y - 0.5 - drift[1]];
    return { x: 0.5 + (d * x - b * y) / det, y: 0.5 + (a * y - c * x) / det, size: seat.size / Math.sqrt(det), turn: seat.turn - (Math.atan2(c / aspect, a) * 180) / Math.PI };
  }

  /** A place in the finished picture, as a place in the picture of the file that a clip shows there. */
  lookup(shot: Shot, time: number, x: number, y: number): [number, number] {
    const { clip } = shot;
    const { box } = this.place(shot, time);
    const frame = this.shown.get(clip.item.id) ?? shot.frame;
    const { l, t, r, b } = this.crop(clip, frame);
    const [dx, dy] = turned(x * this.width - box.cx, y * this.height - box.cy, -box.rotation);
    let [u, v] = [dx / box.w + 0.5, dy / box.h + 0.5];
    if (clip.item.flipX) u = 1 - u;
    if (clip.item.flipY) v = 1 - v;
    [u, v] = [l + u * (1 - l - r), t + v * (1 - t - b)];
    const moved = this.correction(clip, frame);
    if (!moved) return [u, v];
    const { warp, drift } = moved;
    [u, v] = [u - 0.5, v - 0.5];
    return [0.5 + drift[0] + warp[0] * u + warp[1] * v, 0.5 + drift[1] + warp[2] * u + warp[3] * v];
  }

  /** Where a thing is in the whole picture of the file, after that was stabilised. */
  whole(clip: PlacedClip, thing: string, frame: number): Seat | null {
    const path = this.path(clip, thing);
    return path && this.steadied(clip, thingAt(path, frame), frame);
  }

  /** Where a thing is in the part of the file that a clip shows. */
  seatIn(clip: PlacedClip, thing: string, frame: number): Seat | null {
    const { item } = clip;
    const seat = this.whole(clip, thing, frame);
    if (!seat) return null;
    let { x, y, size, turn } = seat;
    const { l, t, r, b } = this.crop(clip, frame);
    [x, y, size] = [(x - l) / (1 - l - r), (y - t) / (1 - t - b), size / (1 - t - b)];
    if (item.flipX) [x, turn] = [1 - x, -turn];
    if (item.flipY) [y, turn] = [1 - y, -turn];
    return { x, y, size, turn };
  }

  /** The clip in which a thing is seen at a time, or is seen next to it. */
  private nearest(thing: string, time: number): { clip: PlacedClip; at: number } | null {
    let best: { clip: PlacedClip; at: number; away: number } | null = null;
    const { things, clips } = knownIn(this.compiled);
    for (const clip of clips.get(things.get(thing)?.mediaId ?? '') ?? []) {
      const at = clamp(time, Math.min(clip.start, clip.enter?.t0 ?? clip.start), Math.max(clip.end, clip.leave?.t1 ?? clip.end) - 1e-4);
      const away = Math.abs(at - time);
      if (!best || away < best.away) best = { clip, at, away };
    }
    return best;
  }

  /** Where a thing is in the finished picture, or in what lies below a level. */
  seat(thing: string, time: number, below = TOP, depth = 0): Seat | null {
    const best = depth > DEEPEST ? null : this.nearest(thing, time);
    return best && this.seatOn(best.clip, thing, best.at, below, depth);
  }

  private seatOn(clip: PlacedClip, thing: string, at: number, below: number, depth: number, exact = true): Seat | null {
    const shot = shotAt(clip, at);
    const own = this.seatIn(clip, thing, (exact ? this.shown.get(clip.item.id) : undefined) ?? shot.frame);
    if (!own) return null;
    const { box } = this.place(shot, at, below, depth + 1);
    const { crop } = clip.item;
    const part = ((clip.media.width ?? 16) * (crop ? 1 - crop.l - crop.r : 1)) / ((clip.media.height ?? 9) * (crop ? 1 - crop.t - crop.b : 1));
    const [dx, dy] = turned((own.x - 0.5) * box.w, (own.y - 0.5) * box.h, box.rotation);
    return { x: (box.cx + dx) / this.width, y: (box.cy + dy) / this.height, size: (own.size * Math.sqrt((box.w * box.h) / part)) / this.height, turn: own.turn + box.rotation };
  }

  private since({ at: [x, y, size, turn], ...follow }: Follow, now: Seat | null): Tie | null {
    return now && { from: [x, y], to: [now.x, now.y], scale: follow.grow ? Math.max(1e-3, now.size / size) : 1, turn: follow.turn ? now.turn - turn : 0 };
  }

  /** What the thing did that something in the picture follows. `level` tells how high that lies. */
  tie(follow: Follow | undefined, time: number, level = TOP, depth = 0): Tie | null {
    return follow ? this.since(follow, this.seat(follow.thing, time, level, depth)) : null;
  }

  /** The same for one of the items, before the camera moves it. */
  tieOf(id: string, follow: Follow | undefined, time: number): Tie | null {
    const zoom = this.zoomOf(id);
    return zoom ? this.led(zoom, follow, time, 0) : this.tie(follow, time, this.levelOf(id));
  }

  /** Where a thing is for one of the items that is going to follow it. */
  seatFor(id: string, thing: string, time: number): Seat | null {
    const zoom = this.zoomOf(id);
    return zoom ? this.followed(zoom, thing, time, 0) : this.seat(thing, time, this.levelOf(id));
  }

  /** The same for something that belongs to the part a clip shows, like the area of an effect. */
  tieIn(follow: Follow | undefined, clip: PlacedClip, frame: number): Tie | null {
    return follow ? this.since(follow, this.seatIn(clip, follow.thing, frame)) : null;
  }

  // ---- the camera ----

  private zoomOf = (id: string): PlacedZoom | undefined => this.compiled.zooms.find((z) => z.placed.item.id === id);
  /** Whether the camera comes straight from another zoom, and goes straight on to one. */
  chain(id: string): { before: boolean; next: boolean } {
    const zoom = this.zoomOf(id);
    return { before: !!zoom?.before, next: !!zoom?.goesOn };
  }
  zoomsOver = (clip: PlacedClip, from: number, to: number): PlacedZoom[] => this.compiled.zooms.filter(({ placed: z }) => z.level > clip.level && z.start < to && z.end > from);

  /** Where a camera sees the thing that it follows, as calm as it moves. */
  private followed({ placed: { item, level } }: PlacedZoom, thing: string, time: number, depth: number): Seat | null {
    const best = depth > DEEPEST ? null : this.nearest(thing, time);
    if (!best) return null;
    const { clip, at } = best;
    const { by, calm } = item.zoom!;
    const average = (sigma: number): Seat | null => {
      const steps = clamp(Math.ceil(sigma * FAR * this.compiled.fps), 1, 24);
      const sum = { x: 0, y: 0, size: 0, all: 0 };
      for (let k = -steps; k <= steps; k++) {
        // The shot that is seen now counts, not what comes after the cut.
        const seat = this.seatOn(clip, thing, clamp(at + (k / steps) * sigma * FAR, clip.start, clip.end - 1e-4), level, depth, false);
        if (!seat) return null;
        const weight = Math.exp(-0.5 * ((k / steps) * FAR) ** 2);
        sum.x += seat.x * weight; sum.y += seat.y * weight; sum.size += seat.size * weight; sum.all += weight;
      }
      return { x: sum.x / sum.all, y: sum.y / sum.all, size: sum.size / sum.all, turn: 0 };
    };
    const [slow, close] = calmFor(calm).map(average);
    return slow && close && { x: lead(slow.x, close.x, 0.12 / by), y: lead(slow.y, close.y, 0.12 / by), size: slow.size, turn: 0 };
  }

  /** What the thing did that a camera follows. The camera never turns. */
  private led(zoom: PlacedZoom, follow: Follow | undefined, time: number, depth: number): Tie | null {
    return follow ? this.since({ ...follow, turn: false }, this.followed(zoom, follow.thing, time, depth)) : null;
  }

  /** The view a zoom leads to. */
  private aim(zoom: PlacedZoom, time: number, depth: number): View {
    const { item, start, end } = zoom.placed;
    const local = clamp(time - start, 0, end - start);
    const own = { x: animated(item.keys, 'zoom:x', local, item.zoom!.x), y: animated(item.keys, 'zoom:y', local, item.zoom!.y), by: animated(item.keys, 'zoom:by', local, item.zoom!.by) };
    const tie = this.led(zoom, item.follow, time, depth);
    const [x, y] = tied(tie, own.x, own.y, this.width / this.height);
    return inside({ x, y, by: clamp(own.by / (tie?.scale ?? 1), 1, LARGEST_ZOOM) });
  }

  /** What is seen through a zoom at a time. Afterwards it stays as it was at its end. */
  private through(zoom: PlacedZoom, time: number, depth: number, chain = 0): View {
    const { item, start, end } = zoom.placed;
    const { fadeIn = 0, fadeOut = 0 } = item;
    const local = clamp(time - start, 0, end - start);
    const move = MOVES[item.zoom!.move ?? 'soft'];
    let view = this.aim(zoom, time, depth);
    const come = fadeIn > 0 ? move(Math.min(1, local / fadeIn)) : 1;
    // From the last view it goes straight to this one.
    if (come < 1) view = between(zoom.before && chain < 12 ? this.through(zoom.before, time, depth, chain + 1) : ALL, view, come);
    const left = end - start - local;
    if (!zoom.goesOn && fadeOut > 0 && left < fadeOut) view = between(ALL, view, 1 - move(1 - left / fadeOut));
    return view;
  }

  /**
   * The part of the picture a zoom leads to, as it is seen while that zoom is flat: its middle, and its size
   * in parts of the picture. `tie` is what the thing did that it follows.
   */
  frame(id: string, time: number): { x: number; y: number; size: number; tie: Tie | null } | null {
    const zoom = this.zoomOf(id);
    if (!zoom || time < zoom.placed.start - 1e-4 || time >= zoom.placed.end - 1e-4) return null;
    const { x, y, by } = this.aim(zoom, time, 0);
    return { x, y, size: 1 / by, tie: this.led(zoom, zoom.placed.item.follow, time, 0) };
  }

  private cameras = { time: NaN, flat: null as string | null, known: new Map<string, Tie | null>() };

  /**
   * What the zooms above a level do to it. Those above `below` are left out. In a transition, both clips are
   * asked for one by one: a zoom that ends with its clip stays while that leaves, and does not touch the next one.
   */
  camera(level: number, time: number, below = TOP, depth = 0, clip?: PlacedClip): Tie | null {
    if (this.compiled.zooms.length === 0) return null;
    const now = Math.floor(time * this.compiled.fps + 1e-3);
    const passing = clip && (now < clip.f0 || now >= clip.f1) ? clip : undefined;
    // All layers of a picture ask for the same.
    if (depth > 0) return this.zoomed(level, time, below, depth, passing);
    const { cameras, flat } = this;
    if (cameras.time !== time || cameras.flat !== flat) { cameras.time = time; cameras.flat = flat; cameras.known.clear(); }
    const key = `${level}/${below}${passing ? `/${passing.item.id}` : ''}`;
    let found = cameras.known.get(key);
    if (found === undefined) cameras.known.set(key, found = this.zoomed(level, time, below, 0, passing));
    return found;
  }

  private zoomed(level: number, time: number, below: number, depth: number, passing?: PlacedClip): Tie | null {
    const { flat } = this;
    const { zooms, fps } = this.compiled;
    const now = Math.floor(time * fps + 1e-3);
    const top = flat === null ? TOP : flat === '*' ? -TOP : this.zoomOf(flat)?.placed.level ?? TOP;
    let all: Tie | null = null;
    for (const zoom of zooms) {
      const { f0, f1, level: own } = zoom.placed;
      if (own <= level || own >= below || own >= top) continue;
      const comes = passing && now < passing.f0;
      const goes = passing && now >= passing.f1;
      if (now < f0 ? !comes || f0 !== passing.f0 : comes && f1 <= passing.f0) continue;
      if (now >= f1 ? !goes || f1 !== passing.f1 : goes && f0 >= passing.f1) continue;
      const { x, y, by } = this.through(zoom, time, depth);
      if (by > 1 + 1e-6) all = joined({ from: [x, y], to: [0.5, 0.5], scale: by, turn: 0 }, all, this.width / this.height);
    }
    return all;
  }

  /** Place, size and turn at a moment, after everything that moves it. */
  pose(item: Posed, local: number, time: number, level = TOP, below = TOP, depth = 0, clip?: PlacedClip): { pose: Pose; tie: Tie | null; zoom: number } {
    const own = poseAt(item, local);
    const camera = this.camera(level, time, below, depth, clip);
    const tie = joined(camera, this.tie(item.follow, time, level, depth), this.width / this.height);
    if (!tie) return { pose: own, tie, zoom: 1 };
    const [x, y] = tied(tie, own.x, own.y, this.width / this.height);
    return { pose: { ...own, x, y, scale: own.scale * tie.scale, rotation: own.rotation + tie.turn }, tie, zoom: camera?.scale ?? 1 };
  }

  /** Where a clip lies in the picture, or in what lies below a level. */
  place(shot: Shot, time: number, below = TOP, depth = 0): Placed {
    const { item, media, length, level } = shot.clip;
    const { width, height } = this;
    const { pose, tie, zoom } = this.pose(item, shot.local, time, level, below, depth, shot.clip);
    const size = clipSize(item, media, width, height);
    const motion = motionAt({ anim: item.anim, local: clamp(shot.local, 0, length), length }) ?? REST;
    const rest: Box = { cx: pose.x * width, cy: pose.y * height, w: size.w * pose.scale, h: size.h * pose.scale, rotation: pose.rotation };
    const box: Box = { cx: rest.cx + motion.dx * width * zoom, cy: rest.cy + motion.dy * height * zoom, w: rest.w * motion.scaleX, h: rest.h * motion.scaleY, rotation: rest.rotation + motion.rotation };
    return { rest, box, pose, motion, tie, zoom };
  }
}

/** Textures are made in steps of this size while something grows, so that not every picture needs a new one. */
export const growthStep = (scale: number): number => 2 ** (Math.ceil(Math.log2(Math.max(1e-3, scale)) * 2 - 1e-6) / 2);

/** How much larger a clip gets at most between two moments, because the thing it follows comes closer, or the camera does. */
export function mostGrowth(finder: Finder, clip: PlacedClip, from: number, to: number): number {
  const zooms = finder.zoomsOver(clip, from, to);
  if (zooms.length === 0 && !clip.item.follow?.grow) return 1;
  const steps = Math.min(2000, Math.max(1, Math.ceil((to - from) * 5)));
  const times = Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
  for (const { placed: { item, start, end } } of zooms) times.push(start + (item.fadeIn ?? 0), end - (item.fadeOut ?? 0), end - 1e-4, ...(item.keys?.['zoom:by'] ?? []).map((k) => start + k.t));
  return times.reduce((most, t) => (t < from || t > to ? most : Math.max(most, finder.pose(clip.item, t - clip.start, t, clip.level).tie?.scale ?? 1)), 0);
}
