import type { Clip, EffectInstance, Follow, Keyframes, Mask, MediaItem, Project, Thing, Zoom } from '../../../shared/model/types.ts';
import { maskAt, ROW, tied, tiedMask, type Finder, type Seat, type Tie } from '../../../shared/render/follow.ts';
import { clipSize, poseAt } from '../../../shared/render/geometry.ts';
import { animated } from '../../../shared/timeline/ease.ts';
import { gridFps, shotAt } from '../../../shared/render/plan.ts';
import { defaultParams } from '../../../shared/render/shaders/effects.ts';
import type { PlacedClip } from '../../../shared/timeline/compile.ts';
import { clamp, round } from '../lib/util.ts';
import { entries, isMediaList, mapItems, tidy, type Entry, type Item } from './model.ts';
import type { Mark } from './things.ts';

/** What can be tied to a followed thing: titles, shapes, clips, areas, zooms, and the part of the picture a clip shows. */

type Loose = { follow?: Follow; hold?: Clip['hold']; effects?: EffectInstance[]; region?: Mask; zoom?: Zoom; keys?: Keyframes; mediaId?: string };
const loose = (item: Item): Loose => item as unknown as Loose;

/** Everything in an item that goes along with something. */
export const followsIn = (item: Item): Follow[] => [loose(item).follow, ...(loose(item).effects ?? []).map((f) => f.follow)].filter((f) => f !== undefined);
export const refersTo = (item: Item, thing: string): boolean => loose(item).hold?.thing === thing || followsIn(item).some((f) => f.thing === thing);

export const thingsOf = (p: Project, mediaId: string | undefined): Thing[] => p.things?.filter((t) => t.mediaId === mediaId) ?? [];
export const thingIn = (p: Project, id: string | undefined): Thing | undefined => p.things?.find((t) => t.id === id);
export const nameOf = (thing: Thing | undefined): string => thing?.name || 'Object';
export const withThing = (p: Project, thing: Thing): Project => ({ ...p, things: [...(p.things ?? []).filter((t) => t.id !== thing.id), thing] });

const seatOf = ({ x, y, size, turn }: Seat): Follow['at'] => [round(x, 5), round(y, 5), Math.max(1e-5, round(size, 5)), round(turn, 2)];

/** An area that covers a thing with some room around it. */
function around(seat: Seat, ratio = 1, [wide, tall]: readonly [number, number] = [1.3, 1.35], feather = 0.35, shape: Mask['shape'] = 'ellipse'): Mask {
  return { shape, x: round(seat.x, 4), y: round(seat.y, 4), w: round(seat.size * Math.sqrt(ratio) * wide, 4), h: round((seat.size / Math.sqrt(ratio)) * tall, 4), feather: round(clamp(seat.size * feather, 0, 0.12), 4) };
}

// ---- tying and untying --------------------------------------------------------------------------

/** Applies a change to a value and to all of its keyframes. */
function changed<T extends Loose>(item: T, props: Record<string, { rest: number; to: (v: number) => number }>, write: (item: T, prop: string, value: number) => T): T {
  let next = item;
  const keys = { ...item.keys };
  for (const [prop, { rest, to }] of Object.entries(props)) {
    next = write(next, prop, round(to(rest), 5));
    if (keys[prop]) keys[prop] = keys[prop].map((k) => ({ ...k, v: round(to(k.v), 5) }));
  }
  return Object.keys(keys).length > 0 ? { ...next, keys } : next;
}

/** The item where it is at this moment, without following anything. */
export function loosened(e: Entry, tie: Tie | null, aspect: number, time: number): Item {
  const { follow: _follow, ...item } = loose(e.item);
  if (!tie) return item as Item;
  const local = clamp(time - e.start, 0, e.end - e.start);
  const by = (from: number, to: number) => (v: number) => v + to - from;
  const times = (v: number) => v * tie.scale;
  if (item.zoom) {
    const { x, y, by: closer } = item.zoom;
    const own = { x: animated(item.keys, 'zoom:x', local, x), y: animated(item.keys, 'zoom:y', local, y) };
    const now = tied(tie, own.x, own.y, aspect);
    return changed(item, { 'zoom:x': { rest: x, to: by(own.x, now[0]) }, 'zoom:y': { rest: y, to: by(own.y, now[1]) }, 'zoom:by': { rest: closer, to: (v) => v / tie.scale } },
      (it, prop, value) => ({ ...it, zoom: { ...it.zoom!, [prop.slice(5)]: prop === 'zoom:by' ? Math.max(1, value) : clamp(value, 0, 1) } })) as Item;
  }
  if (e.list === 'adjustments') {
    if (!item.region) return item as Item;
    const own = maskAt(item.region, item.keys, local);
    const now = tiedMask(tie, own, aspect);
    const { x, y, w, h, rotation = 0, feather = 0, radius = 0 } = item.region;
    return changed({ ...item, region: { ...item.region, radius: radius * tie.scale } }, {
      'mask:x': { rest: x, to: by(own.x, now.x) }, 'mask:y': { rest: y, to: by(own.y, now.y) }, 'mask:w': { rest: w, to: times }, 'mask:h': { rest: h, to: times },
      'mask:rotation': { rest: rotation, to: by(0, tie.turn) }, 'mask:feather': { rest: feather, to: times },
    }, (it, prop, value) => ({ ...it, region: { ...it.region!, [prop.slice(5)]: value } })) as Item;
  }
  const all = item as unknown as Clip;
  const own = poseAt(all, local);
  const [x, y] = tied(tie, own.x, own.y, aspect);
  return changed(all, { x: { rest: all.x ?? 0.5, to: by(own.x, x) }, y: { rest: all.y ?? 0.5, to: by(own.y, y) }, scale: { rest: all.scale ?? 1, to: times }, rotation: { rest: all.rotation ?? 0, to: by(0, tie.turn) } }, (it, prop, value) => ({ ...it, [prop]: value })) as Item;
}

export function withoutKeys(item: Item, props: readonly string[]): Item {
  const { keys, ...rest } = loose(item);
  const left = Object.entries(keys ?? {}).filter(([prop]) => !props.includes(prop));
  return { ...rest, ...(left.length > 0 ? { keys: Object.fromEntries(left) } : {}) } as Item;
}

const GROWS = { titles: [false, false], shapes: [true, false], overlays: [true, false], clips: [true, false], adjustments: [true, true] } as Record<Entry['list'], [boolean, boolean]>;

export interface Ways { grow?: boolean; turn?: boolean }

/** Ties an item to a thing. It stays where it is at this moment, and goes along from there. */
export function tieItem(p: Project, finder: Finder, id: string, thing: string, time: number, ways: Ways = {}): Project {
  const seat = finder.seatFor(id, thing, time);
  if (!seat) return p;
  return mapItems(p, new Set([id]), (e) => {
    const { follow: old, zoom } = loose(e.item);
    const item = old ? loosened(e, finder.tieOf(id, old, time), p.width / p.height, time) : e.item;
    const [grow, turn] = old ? [old.grow, old.turn] : zoom ? [false, false] : GROWS[e.list];
    const follow: Follow = tidy({ thing, at: seatOf(seat), grow: (ways.grow ?? grow) || undefined, turn: (ways.turn ?? turn) || undefined });
    // A camera looks straight at what it follows.
    if (zoom && old?.thing !== thing) return { ...withoutKeys(item, ['zoom:x', 'zoom:y']), zoom: { ...loose(item).zoom!, x: clamp(follow.at[0], 0, 1), y: clamp(follow.at[1], 0, 1) }, follow } as Item;
    // An adjustment that changes the whole picture gets an area, or nobody would see that it follows something.
    const region = e.list === 'adjustments' && !loose(e.item).region ? { region: around(seat, thingIn(p, thing)?.ratio) } : {};
    return { ...item, ...region, follow } as Item;
  });
}

export const freeItem = (p: Project, finder: Finder, id: string, time: number): Project =>
  mapItems(p, new Set([id]), (e) => loosened(e, finder.tieOf(id, loose(e.item).follow, time), p.width / p.height, time));

// ---- the area of an effect ----------------------------------------------------------------------------

/** The picture of a file that is seen at a time, or the nearest one the clip has. */
const pictureAt = (clip: PlacedClip, time: number): number => shotAt(clip, clamp(time, clip.start, clip.end - 1e-4)).frame;
/** Width compared to height of the part a clip shows. */
export const partAspect = ({ item: { crop }, media }: PlacedClip): number => ((media.width ?? 16) * (crop ? 1 - crop.l - crop.r : 1)) / ((media.height ?? 9) * (crop ? 1 - crop.t - crop.b : 1));

/** What moved the area of an effect at a time, and the shape of what it lies in. */
function areaTie(p: Project, finder: Finder, e: Entry, follow: Follow | undefined, time: number): { tie: Tie | null; aspect: number } {
  const clip = isMediaList(e.list) ? finder.clip(e.id) : undefined;
  return clip ? { tie: finder.tieIn(follow, clip, pictureAt(clip, time)), aspect: partAspect(clip) } : { tie: finder.tie(follow, time, finder.levelOf(e.id)), aspect: p.width / p.height };
}
const patchEffect = (p: Project, id: string, effect: string, change: (f: EffectInstance, e: Entry) => EffectInstance): Project =>
  mapItems(p, new Set([id]), (e) => ({ ...e.item, effects: loose(e.item).effects?.map((f) => (f.id === effect ? change(f, e) : f)) }) as Item);

/** The effect only works in its area as it is now. */
const freed = (p: Project, finder: Finder, f: EffectInstance, e: Entry, time: number): EffectInstance => {
  const { follow, ...rest } = f;
  if (!follow || !f.area) return rest;
  const { tie, aspect } = areaTie(p, finder, e, follow, time);
  return { ...rest, area: tiedMask(tie, f.area, aspect) };
};
export const freeArea = (p: Project, finder: Finder, id: string, effect: string, time: number): Project => patchEffect(p, id, effect, (f, e) => freed(p, finder, f, e, time));

export function tieArea(p: Project, finder: Finder, id: string, effect: string, thing: string, time: number, ways: Ways = {}): Project {
  const clip = finder.clip(id);
  const seat = clip ? finder.seatIn(clip, thing, pictureAt(clip, time)) : finder.seat(thing, time, finder.levelOf(id));
  if (!seat) return p;
  const way = (name: 'grow' | 'turn', f: EffectInstance) => (ways[name] ?? (f.follow ? f.follow[name] : true)) || undefined;
  return patchEffect(p, id, effect, (f, e) => ({ area: around(seat, thingIn(p, thing)?.ratio), ...freed(p, finder, f, e, time), follow: tidy({ thing, at: seatOf(seat), grow: way('grow', f), turn: way('turn', f) }) }));
}

// ---- hiding ---------------------------------------------------------------------------------------------------

/** Hides something in a clip, for example a face. The boxes are so large that nobody can be recognised. */
export function hide(p: Project, finder: Finder, id: string, thing: Thing, picture: number, effect: string): Project {
  const clip = finder.clip(id);
  const seat = clip && finder.seatIn(clip, thing.id, picture);
  if (!clip || !seat) return p;
  const shape = thing.ratio ?? 1;
  const long = shape > 1.8 || shape < 0.5;
  const area = around(seat, shape, long ? [1.12, 1.25] : [1.25, 1.3], Math.min(0.06, 0.02 / seat.size), long ? 'rect' : 'ellipse');
  const amount = round(clamp(((Math.max(0.01, seat.size / 6.5) - 0.004) / 0.16) ** (1 / 1.7), 0.05, 1), 2);
  const made: EffectInstance = { id: effect, type: 'pixelate', p: { ...defaultParams('pixelate'), amount }, area, follow: { thing: thing.id, at: seatOf(seat), grow: true, turn: true } };
  return mapItems(p, new Set([id]), (e) => ({ ...e.item, effects: [...(loose(e.item).effects ?? []), made] }) as Item);
}

// ---- keeping something in its place ----------------------------------------------------------------------------

/** The part of a file that moves with a thing: as large as possible, but smaller than the picture in at least one direction. */
export function heldPart(clip: Clip, media: MediaItem, p: Project): NonNullable<Clip['crop']> {
  const { crop } = clip;
  if (crop && Math.min(1 - crop.l - crop.r, 1 - crop.t - crop.b) < 0.9) return crop;
  const size = clipSize(clip, media, p.width, p.height);
  const scale = clip.scale ?? 1;
  const [w, h] = [Math.min(p.width, size.w * scale), Math.min(p.height, size.h * scale)];
  // A clip that fills the picture in one direction is meant to fill all of it.
  const shape = w > p.width * 0.98 || h > p.height * 0.98 ? p.width / p.height : w / h;
  const k = shape / ((media.width ?? 16) / (media.height ?? 9));
  let [pw, ph] = k < 1 ? [k, 1] : [1, 1 / k];
  if (Math.min(pw, ph) > 0.9) [pw, ph] = [pw / 1.35, ph / 1.35];
  const [x, y] = [round((1 - pw) / 2, 5), round((1 - ph) / 2, 5)];
  return { l: x, t: y, r: x, b: y };
}

export function hold(p: Project, id: string, thing: string, media: MediaItem): Project {
  return mapItems(p, new Set([id]), (e) => {
    const c = e.item as Clip;
    const crop = heldPart(c, media, p);
    const before = clipSize(c, media, p.width, p.height);
    const full = before.w * (c.scale ?? 1) > p.width * 0.98 || before.h * (c.scale ?? 1) > p.height * 0.98;
    // What was zoomed in or moved to show the right part does not need that any more.
    const { x: _x, y: _y, scale: _scale, fit: _fit, ...rest } = c;
    return { ...(full && crop !== c.crop && !c.keys?.x && !c.keys?.y && !c.keys?.scale ? rest : c), crop, hold: { ...c.hold, thing } } as Clip;
  });
}

/** How close the camera is to what it holds: 1 shows as much of the file as the shape of the part allows. */
export const closeness = ({ crop }: Clip): number => (crop ? 1 / Math.max(1 - crop.l - crop.r, 1 - crop.t - crop.b) : 1);
export function withCloseness(clip: Clip, k: number): Clip {
  const { l, t, r, b } = clip.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const by = closeness(clip) / Math.max(1, k);
  const [w, h] = [Math.min(1, (1 - l - r) * by), Math.min(1, (1 - t - b) * by)];
  const x = clamp((l + 1 - r - w) / 2, 0, 1 - w);
  const y = clamp((t + 1 - b - h) / 2, 0, 1 - h);
  return { ...clip, crop: { l: round(x, 5), t: round(y, 5), r: round(Math.max(0, 1 - x - w), 5), b: round(Math.max(0, 1 - y - h), 5) } };
}

/** The clip shows the part that it shows now, without moving it any more. */
export const unhold = (p: Project, finder: Finder, id: string, time: number): Project => {
  const clip = finder.clip(id);
  return mapItems(p, new Set([id]), (e) => { const { hold: _hold, ...rest } = e.item as Clip; const c = clip && finder.crop(clip, pictureAt(clip, time)); return c ? { ...rest, crop: { l: round(c.l, 5), t: round(c.t, 5), r: round(c.r, 5), b: round(c.b, 5) } } : rest; });
};

// ---- all of them ---------------------------------------------------------------------------------------------------

/** Forgets a thing. What was tied to it stays where it is. */
export function removeThing(p: Project, finder: Finder, id: string, time: number): Project {
  let next = p;
  for (const e of entries(p)) {
    if (!refersTo(e.item, id)) continue;
    const at = clamp(time, e.start, e.end - 1e-3);
    if (loose(e.item).follow?.thing === id) next = freeItem(next, finder, e.id, at);
    for (const f of loose(e.item).effects ?? []) if (f.follow?.thing === id) next = freeArea(next, finder, e.id, f.id, at);
    if (loose(e.item).hold?.thing === id) next = unhold(next, finder, e.id, at);
  }
  return { ...next, things: next.things?.filter((t) => t.id !== id) };
}

/** Effects and parts of a clip that belong to another file do not follow anything here. */
export function withoutStrangers(p: Project, item: Item): Item {
  const { mediaId, effects, hold: held } = loose(item);
  const known = (thing: string) => mediaId === undefined || thingIn(p, thing)?.mediaId === mediaId;
  const next = { ...item } as unknown as Loose;
  if (effects?.some((f) => f.follow && !known(f.follow.thing))) next.effects = effects.map((f) => { if (!f.follow || known(f.follow.thing)) return f; const { follow: _follow, ...rest } = f; return rest; });
  if (held && !known(held.thing)) delete next.hold;
  return next as unknown as Item;
}

/** A clip that shows only one of its pictures, as a file of its own: what was seen there stays exactly as it is. */
export function stilled(p: Project, finder: Finder, item: Clip, frame: number, still: string, name: (first: string) => string): { project: Project; item: Clip } {
  const clip = finder.clip(item.id);
  const { hold: held, ...rest } = item;
  if (!clip || (!held && !item.effects?.some((f) => f.follow))) return { project: p, item };
  let project = p;
  const known = new Map<string, string>();
  const again = (id: string): string | null => {
    const thing = thingIn(p, id);
    const seat = finder.whole(clip, id, frame);
    if (!thing || !seat) return null;
    if (!known.has(id)) {
      known.set(id, name('o'));
      project = withThing(project, { ...thing, id: known.get(id)!, mediaId: still, path: [0, ...seatOf(seat)], marks: [0] });
    }
    return known.get(id)!;
  };
  const effects = item.effects?.map((f) => {
    if (!f.follow) return f;
    const { follow, ...plain } = f;
    const thing = again(follow.thing);
    return thing ? { ...plain, follow: { ...follow, thing } } : plain;
  });
  return { project, item: tidy({ ...rest, effects, crop: held ? finder.crop(clip, frame) : item.crop }) };
}

/** What a box that was drawn in the finished picture encloses in the file of a clip. */
export function markIn(finder: Finder, clip: PlacedClip, time: number, box: { x: number; y: number; w: number; h: number }): Mark {
  const shot = shotAt(clip, time);
  const [W, H] = [clip.media.width ?? 16, clip.media.height ?? 9];
  const at = finder.lookup(shot, time, box.x, box.y);
  const side = (dx: number, dy: number): [number, number] => { const [x, y] = finder.lookup(shot, time, box.x + dx, box.y + dy); return [(x - at[0]) * W, (y - at[1]) * H]; };
  const [a, b] = [side(box.w / 2, 0), side(0, box.h / 2)];
  // A turned clip gives a turned box. An upright one of the same size takes its place.
  const [wide, tall] = [Math.abs(a[0]) + Math.abs(b[0]), Math.abs(a[1]) + Math.abs(b[1])];
  const k = Math.sqrt(Math.abs(a[0] * b[1] - a[1] * b[0]) / (wide * tall));
  return { frame: shot.frame, x: clamp(at[0], 0, 1), y: clamp(at[1], 0, 1), w: clamp((2 * wide * k) / W, 0.004, 1), h: clamp((2 * tall * k) / H, 0.004, 1) };
}

// ---- which pictures are needed ----------------------------------------------------------------------------------------

export type Span = [from: number, to: number];

/** Pictures a clip shows between two times, with some more around them for transitions and later changes. */
export function picturesOf(clip: PlacedClip, from = clip.start, to = clip.end, around = 1): Span {
  const a = Math.max(from - around, Math.min(clip.start - around, clip.enter?.t0 ?? Infinity));
  const b = Math.min(to + around, Math.max(clip.end + around, clip.leave?.t1 ?? -Infinity));
  const [x, y] = [shotAt(clip, a).frame, shotAt(clip, b).frame];
  return [Math.min(x, y), Math.max(x, y)];
}

/** Seconds of the file that may be missing between two clips that still count as one shot. */
const APART = 10;
/** The span around a picture, over all spans that follow each other closely. */
export function shotAround(spans: readonly Span[], picture: number, fps: number): Span {
  const far = APART * fps;
  let [lo, hi] = [picture, picture];
  for (let again = true; again;) {
    again = false;
    for (const [a, b] of spans) if (a <= hi + far && b >= lo - far && (a < lo || b > hi)) { [lo, hi] = [Math.min(lo, a), Math.max(hi, b)]; again = true; }
  }
  return [lo, hi];
}

/** Clips that were cut out of the same shot. After the pauses were removed, that can be many. */
export function sameShot(finder: Finder, clip: PlacedClip, picture: number): PlacedClip[] {
  const all = finder.clipsOf(clip.media.id).map((c) => ({ c, span: picturesOf(c, undefined, undefined, 0) }));
  const [lo, hi] = shotAround(all.map((x) => x.span), picture, gridFps(clip.media));
  return all.filter(({ span: [a, b] }) => a >= lo && b <= hi).map(({ c }) => c);
}

/** Around a title and other things that are tied, their way is known for some more seconds, so they can be moved. */
const AROUND = 10;

/** In which pictures of its file a thing has to be found for everything that is tied to it. */
export function neededFor(p: Project, finder: Finder, thing: Pick<Thing, 'id' | 'mediaId'>): Span[] {
  const clips = finder.clipsOf(thing.mediaId);
  const spans: Span[] = [];
  for (const e of entries(p)) {
    if (!refersTo(e.item, thing.id)) continue;
    if (loose(e.item).mediaId === thing.mediaId && (loose(e.item).hold?.thing === thing.id || loose(e.item).effects?.some((f) => f.follow?.thing === thing.id))) {
      const clip = finder.clip(e.id);
      if (clip) spans.push(picturesOf(clip));
    }
    if (loose(e.item).follow?.thing === thing.id || e.list === 'adjustments') {
      for (const clip of clips) if (clip.end > e.start - AROUND && clip.start < e.end + AROUND) spans.push(picturesOf(clip, e.start - AROUND, e.end + AROUND));
    }
  }
  return spans;
}

/** A thing is known in this picture. */
export const covers = (thing: Thing, picture: number): boolean => picture >= thing.path[0] - 1 && picture <= thing.path[thing.path.length - ROW] + 1;
export const spanOf = (thing: Thing): Span => [thing.path[0], thing.path[thing.path.length - ROW]];

/** When a picture of a file is seen, and in which clip. */
export function timeOf(finder: Finder, mediaId: string, picture: number, near: number): number | null {
  let best: number | null = null;
  for (const clip of finder.clipsOf(mediaId)) {
    const [a, b] = picturesOf(clip, undefined, undefined, 0);
    if (picture < a || picture > b) continue;
    let [lo, hi] = [clip.start, clip.end];
    const rising = shotAt(clip, lo).frame <= shotAt(clip, hi).frame;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (shotAt(clip, mid).frame < picture === rising) lo = mid; else hi = mid; }
    if (best === null || Math.abs(hi - near) < Math.abs(best - near)) best = hi;
  }
  return best;
}

/** Things that are seen in the picture at this time, with the place they have there. */
export function seenAt(p: Project, finder: Finder, time: number): { thing: Thing; seat: Seat; clip: PlacedClip }[] {
  const found: { thing: Thing; seat: Seat; clip: PlacedClip }[] = [];
  for (const thing of p.things ?? []) {
    const clip = finder.clipsOf(thing.mediaId).find((c) => c.start <= time + 1e-4 && c.end > time + 1e-4);
    if (!clip || !covers(thing, shotAt(clip, time).frame)) continue;
    const seat = finder.seat(thing.id, time);
    if (seat) found.push({ thing, seat, clip });
  }
  return found;
}
