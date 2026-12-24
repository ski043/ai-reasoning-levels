import type { Adjustment, Clip, Follow, Keyframes, Mask, Project, Shape, Title } from '../../../shared/model/types.ts';
import { clipBox, clipSize, poseAt } from '../../../shared/render/geometry.ts';
import { roughText } from '../../../shared/text/rough.ts';
import { clipLength } from '../../../shared/timeline/clip.ts';
import { clamp, round } from '../lib/util.ts';
import { entries, mapItems, type Entry, type Item, type MediaOf } from './model.ts';

/**
 * Another shape of the picture. Texts and shapes are measured by its height, so
 * what fits into a wide picture is far too large for an upright one.
 */

export type Size = Pick<Project, 'width' | 'height'>;

const ratioOf = (p: Size): number => p.width / p.height;
export const isUpright = (p: Size): boolean => p.height > p.width;

/** How large texts are in a picture of this shape, compared to a wide one. */
export const designScale = (p: Size): number => Math.min(1, Math.max(0.42, ratioOf(p) / 1.12));

/** Texts leave a little room at the sides. */
export const WIDEST = 0.94;

/** What apps for upright videos lay over the picture: their bars, and the buttons on the right. In parts of the picture. */
export const COVERED = { top: 0.1, bottom: 0.2, right: 0.13 };

/** Where captions lie. In upright videos they are higher up, where apps do not cover them. */
export const captionHeight = (p: Size): number => (isUpright(p) ? 0.72 : 0.86);

const isPicture = (e: Entry): boolean => e.list === 'titles' || e.list === 'shapes' || e.list === 'overlays';

// ---- taking something along ------------------------------------------------------------------------

interface Spot { x: number; y: number }
/** The place `from` becomes `to`. Ways become `far` times as long, and sizes `size` times as large. */
interface Carry { from: Spot; to: Spot; far: Spot; size: number }

const there = ({ from, to, far }: Carry, axis: 'x' | 'y', v: number): number => round(to[axis] + (v - from[axis]) * far[axis], 5);
const mapKeys = (keys: Keyframes | undefined, prop: string, change: (v: number) => number): Keyframes | undefined =>
  (keys?.[prop] ? { ...keys, [prop]: keys[prop].map((k) => ({ ...k, v: change(k.v) })) } : keys);

/** Takes an item to another place, with the whole way it moves there. */
function carried(item: Item, carry: Carry): Item {
  const made = { ...item } as Clip;
  for (const axis of ['x', 'y'] as const) {
    const old = made[axis] ?? 0.5;
    const now = there(carry, axis, old);
    if (Math.abs(now - old) > 1.5e-5) made[axis] = now;
    if (made.keys) made.keys = mapKeys(made.keys, axis, (v) => there(carry, axis, v));
  }
  return made;
}

/** The same for a part of the picture. */
const carriedMask = (mask: Mask, carry: Carry): Mask => {
  const sized = (v: number | undefined) => (v === undefined ? undefined : round(v * carry.size, 5));
  return { ...mask, x: there(carry, 'x', mask.x), y: there(carry, 'y', mask.y), w: sized(mask.w)!, h: sized(mask.h)!, ...(mask.feather ? { feather: sized(mask.feather) } : {}), ...(mask.radius ? { radius: sized(mask.radius) } : {}) };
};
const carriedMaskKeys = (keys: Keyframes | undefined, carry: Carry): Keyframes | undefined => {
  let made = keys;
  for (const axis of ['x', 'y'] as const) made = mapKeys(made, `mask:${axis}`, (v) => there(carry, axis, v));
  for (const prop of ['w', 'h', 'feather']) made = mapKeys(made, `mask:${prop}`, (v) => round(v * carry.size, 5));
  return made;
};

/**
 * `q` is `p` with clips that are shown in another place or size. What marks something in
 * their pictures goes along: free regions, the part a zoom shows, and what is tied to a
 * thing at a distance.
 */
export function alongWithClips(p: Project, q: Project, media: MediaOf): Project {
  const all = [...p.clips, ...(p.overlays ?? [])];
  const after = new Map([...q.clips, ...(q.overlays ?? [])].map((c) => [c.id, c]));
  const turn = ratioOf(p) / ratioOf(q);
  /** From where a clip was seen to where it is seen now. */
  const between = (clip: Clip | undefined): Carry | null => {
    const file = clip && media(clip.mediaId);
    const now = clip && after.get(clip.id);
    if (!file || !now) return null;
    const [a, b] = [clipBox(clip, file, p.width, p.height, 0), clipBox(now, file, q.width, q.height, 0)];
    if (a.w <= 0 || a.h <= 0) return null;
    const size = b.h / q.height / (a.h / p.height);
    return { from: { x: a.cx / p.width, y: a.cy / p.height }, to: { x: b.cx / q.width, y: b.cy / q.height }, far: { x: b.w / q.width / (a.w / p.width), y: size }, size };
  };
  const seenAt = (clip: Clip, t: number): boolean => clip.start <= t && t < clip.start + clipLength(clip);
  const under = (t: number): Carry | null => between(p.clips.find((c) => seenAt(c, t)));
  const withThing = ({ thing, at, grow }: Follow, t: number): Carry => {
    const file = p.things?.find((o) => o.id === thing)?.mediaId;
    const mine = all.filter((c) => c.mediaId === file);
    // What grows with the thing is larger or smaller already.
    const size = grow ? 1 : between(mine.find((c) => seenAt(c, t)) ?? mine[0])?.size ?? 1;
    const place = { x: at[0], y: at[1] };
    return { from: place, to: place, far: { x: turn * size, y: size }, size };
  };

  const changed = new Map<string, Item>();
  for (const e of entries(q)) {
    const middle = (e.start + e.end) / 2;
    const { follow } = e.item as Clip;
    if (isPicture(e) && follow) changed.set(e.id, carried(e.item, withThing(follow, middle)));
    if (e.list !== 'adjustments') continue;
    const item = e.item as Adjustment;
    if (!item.region && !item.zoom && !item.effects?.some((f) => f.area)) continue;
    const place = follow ? withThing(follow, middle) : under(middle);
    let { keys } = item;
    if (place && item.region) keys = carriedMaskKeys(keys, place);
    if (place && item.zoom) for (const axis of ['x', 'y'] as const) keys = mapKeys(keys, `zoom:${axis}`, (v) => there(place, axis, v));
    changed.set(e.id, {
      ...item,
      ...(keys ? { keys } : {}),
      ...(item.region && place ? { region: carriedMask(item.region, place) } : {}),
      // As close as before: what was large enough to read still is.
      ...(item.zoom && place ? { zoom: { ...item.zoom, x: there(place, 'x', item.zoom.x), y: there(place, 'y', item.zoom.y) } } : {}),
      ...(item.effects ? {
        effects: item.effects.map((f) => {
          const to = f.area && (f.follow ? withThing(f.follow, middle) : under(middle));
          return to ? { ...f, area: carriedMask(f.area!, to) } : f;
        }),
      } : {}),
    });
  }
  return mapItems(q, new Set(changed.keys()), (e) => changed.get(e.id)!);
}

// ---- where things are -------------------------------------------------------------------------------

/** From where to where something reaches, in parts of the picture. */
interface Reach { low: number; high: number }
interface Part {
  e: Entry;
  x: Reach;
  y: Reach;
  /** What reaches from edge to edge still does so afterwards. */
  full: { x: boolean; y: boolean };
  /** Room around the letters of a text, in parts of the picture's height. */
  pad: Spot;
  /** The widest word of a text in parts of the picture's width. */
  word: number;
}
const NEARLY = 0.98;
const lengthOf = ({ low, high }: Reach): number => high - low;

/** Size of an overlay in parts of the picture's height, before its own scale. */
function pictureSize(item: Clip, p: Size, media: MediaOf): { w: number; h: number } | null {
  const file = media(item.mediaId);
  if (!file) return null;
  const { w, h } = clipSize(item, file, p.width, p.height);
  return { w: w / p.height, h: h / p.height };
}

/** The box of an item halfway through its time. For texts it is an estimate. */
function partOf(e: Entry, p: Size, media: MediaOf): Part | null {
  const item = e.item as Clip & Title & Shape;
  const wide = ratioOf(p);
  const pose = poseAt(item, (e.end - e.start) / 2);
  const text = e.list === 'titles' ? roughText(item.text, item, item.size, item.boxWidth && item.boxWidth * wide) : null;
  const size = text ?? (e.list === 'overlays' ? pictureSize(item, p, media) : { w: item.w, h: item.h });
  if (!size) return null;
  const pad = text && item.box?.opacity ? { x: item.box.padX * item.size * pose.scale, y: item.box.padY * item.size * pose.scale } : { x: 0, y: 0 };
  const [w, h] = [size.w * pose.scale + pad.x * 2, size.h * pose.scale + pad.y * 2];
  const a = (pose.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  // An anchored text lies next to its place, not around it.
  const lean = item.anchor === 'left' ? w / 2 - pad.x : item.anchor === 'right' ? pad.x - w / 2 : 0;
  const [x, y] = [pose.x + (lean * cos) / wide, pose.y + lean * sin];
  const [half, tall] = [(Math.abs(cos) * w + Math.abs(sin) * h) / 2 / wide, (Math.abs(sin) * w + Math.abs(cos) * h) / 2];
  const all = item.fit === 'stretch';
  return {
    e, x: { low: x - half, high: x + half }, y: { low: y - tall, high: y + tall }, pad, word: text ? (text.word * pose.scale) / wide : 0,
    full: { x: all || (!text && w >= wide * NEARLY), y: all || (!text && h >= NEARLY) },
  };
}

const around = (parts: readonly Part[], axis: 'x' | 'y'): Reach | null => {
  const mine = parts.filter((o) => !o.full[axis]).map((o) => o[axis]);
  return mine.length > 0 ? { low: Math.min(...mine.map((r) => r.low)), high: Math.max(...mine.map((r) => r.high)) } : null;
};

/** What lies this close to each other, in parts of the picture's height, belongs together. */
const CLOSE = 0.055;

/** Sorts things into arrangements: what is grouped, and what is seen together side by side. */
function arrangements(parts: readonly Part[], wide: number): Part[][] {
  const all = [...parts].sort((a, b) => a.e.start - b.e.start);
  const leader = all.map((_, i) => i);
  const find = (i: number): number => { while (leader[i] !== i) i = leader[i] = leader[leader[i]]; return i; };
  const groups = new Map<string, number>();
  /** What lies behind everything belongs to nothing, and a picture that fills the format one way is no part of a design. */
  const alone = ({ e, full }: Part): boolean => (full.x && full.y) || (e.list === 'overlays' && (full.x || full.y));
  const close = (a: Part, b: Part): boolean => a.x.low - b.x.high < CLOSE / wide && b.x.low - a.x.high < CLOSE / wide && a.y.low - b.y.high < CLOSE && b.y.low - a.y.high < CLOSE;
  all.forEach((a, i) => {
    const { group } = a.e.item as Title;
    if (group) { if (groups.has(group)) leader[find(i)] = find(groups.get(group)!); else groups.set(group, i); }
    if (alone(a)) return;
    for (let j = i + 1; j < all.length && all[j].e.start < a.e.end; j++) {
      const b = all[j];
      const together = Math.min(a.e.end, b.e.end) - b.e.start;
      if (!alone(b) && together > 0.6 * Math.min(a.e.end - a.e.start, b.e.end - b.e.start) && close(a, b)) leader[find(i)] = find(j);
    }
  });
  const sorted = new Map<number, Part[]>();
  all.forEach((part, i) => { const list = sorted.get(find(i)); if (list) list.push(part); else sorted.set(find(i), [part]); });
  return [...sorted.values()];
}

/** Moves everything in the picture together, so that its middle lies on a point. */
export function centredOn(p: Project, spot: Spot, media: MediaOf): Project {
  const parts = entries(p).filter(isPicture).map((e) => partOf(e, p, media)).filter((o) => o !== null);
  const middle = (axis: 'x' | 'y'): number => { const r = around(parts, axis); return r ? (r.low + r.high) / 2 : spot[axis]; };
  const from = { x: middle('x'), y: middle('y') };
  const changed = new Map(parts.map(({ e, full }) => [e.id, carried(e.item, { from, to: { x: full.x ? from.x : spot.x, y: full.y ? from.y : spot.y }, far: { x: 1, y: 1 }, size: 1 })]));
  return mapItems(p, new Set(changed.keys()), (e) => changed.get(e.id)!);
}

// ---- another size ------------------------------------------------------------------------------------

/** Where something goes that is `by` times as long: as close to the edges as before. What sticks out on one side stays on that edge. */
function settled({ low, high }: Reach, by: number): Reach {
  const [was, now] = [high - low, (high - low) * by];
  const start = low < 0 && high > 1 ? 0.5 + (low - 0.5) * by : low < 0 ? low * by : high > 1 ? 1 - (1 - low) * by : was < 1 - 1e-6 ? (low * (1 - now)) / (1 - was) : 0.5 - now / 2;
  return { low: start, high: start + now };
}

/**
 * Gives a project another size. Titles and shapes are scaled so that they still fit,
 * and what belongs together keeps its arrangement. With `together`, that is everything.
 */
export function refit(p: Project, size: Size, media: MediaOf, together = false): Project {
  const next: Project = { ...p, width: size.width, height: size.height };
  /** How much wider the same thing is in the new picture, in parts of its width. */
  const turn = ratioOf(p) / ratioOf(size);
  if (Math.abs(turn - 1) < 1e-3) return next;
  const k = designScale(size) / designScale(p);

  /** An item `f` times as large, compared to the height of the picture. */
  const sized = (e: Entry, item: Item, f: number, full = { x: false, y: false }): Item => {
    const old = item as Clip & Title & Shape;
    const made = { ...old };
    if (e.list === 'titles') {
      made.size = round(old.size * f, 5);
      if (old.boxWidth) made.boxWidth = round(Math.min(1, old.boxWidth * f * turn), 5);
    } else if (e.list === 'shapes') {
      made.w = round(full.x ? old.w / turn : old.w * f, 5);
      made.h = round(full.y ? old.h : old.h * f, 5);
      if (old.stroke) made.stroke = { ...old.stroke, width: round(old.stroke.width * f, 5) };
    } else if (!full.x && !full.y) {
      const [was, now] = [pictureSize(old, p, media), pictureSize(old, size, media)];
      const by = was && now ? (f * was.h) / now.h : 1;
      made.scale = round((old.scale ?? 1) * by, 5);
      if (made.keys) made.keys = mapKeys(made.keys, 'scale', (v) => round(v * by, 5));
    }
    return made as unknown as Item;
  };

  const changed = new Map<string, Item>();
  const free: Part[] = [];
  for (const e of entries(p)) {
    if (!isPicture(e)) continue;
    const { follow } = e.item as Clip;
    const part = follow ? null : partOf(e, p, media);
    if (follow) changed.set(e.id, sized(e, e.item, follow.grow ? 1 : k));
    else if (part) free.push(part);
  }

  for (const parts of together ? [free] : arrangements(free, ratioOf(p))) {
    const [across, down] = [around(parts, 'x'), around(parts, 'y')];
    const title = parts.length === 1 && parts[0].e.list === 'titles' ? parts[0] : null;
    const words = parts.some((o) => o.e.list === 'titles');
    // Everything stays as large as it can be without sticking out. A text of its own rather breaks its lines, but never its words.
    const most = words ? 0.91 : WIDEST;
    const upTo = (long: number, by: number): number => (long * by * k > Math.max(most, long) ? Math.max(most, long) / (long * by) : k);
    const f = title ? upTo(title.word, turn) : Math.min(across ? upTo(lengthOf(across), turn) : k, down ? upTo(lengthOf(down), 1) : k);
    const wrap = !!title && lengthOf(title.x) * f * turn > most + 1e-6;
    let tall = f;
    if (wrap) {
      const { text, ...style } = title.e.item as Title;
      const lines = roughText(text, style, style.size * f, WIDEST * ratioOf(size)).h * poseAt(style, (title.e.end - title.e.start) / 2).scale;
      tall = (lines + title.pad.y * 2 * f) / lengthOf(title.y);
    }
    const x = wrap ? { low: (1 - WIDEST) / 2, high: (1 + WIDEST) / 2 } : across && settled(across, f * turn);
    let y = down && settled(down, tall);
    // Texts in upright videos stay clear of what apps lay over the picture. What was put right at the edge belongs there.
    if (y && words && isUpright(size) && !isUpright(p) && down!.low > 0.01 && down!.high < 0.99 && lengthOf(y) < 1 - COVERED.top - COVERED.bottom) {
      const by = clamp(0, COVERED.top - y.low, 1 - COVERED.bottom - y.high);
      y = { low: y.low + by, high: y.high + by };
    }
    for (const { e, full } of parts) {
      const from = poseAt(e.item as Clip, (e.end - e.start) / 2);
      const to = (axis: 'x' | 'y', old: Reach | null, now: Reach | null): number => (!old || !now || full[axis] ? from[axis] : now.low + ((from[axis] - old.low) / Math.max(1e-6, lengthOf(old))) * lengthOf(now));
      // What comes in from outside still starts there.
      const item = sized(e, carried(e.item, { from, to: { x: to('x', across, x), y: to('y', down, y) }, far: { x: Math.max(1, f * turn), y: 1 }, size: 1 }), f, full);
      changed.set(e.id, title ? { ...item, ...(wrap || (item as Title).boxWidth! > WIDEST ? { boxWidth: WIDEST } : {}) } as Item : item);
    }
  }
  const fitted = alongWithClips(p, mapItems(next, new Set(changed.keys()), (e) => changed.get(e.id)!), media);
  if (!p.captions) return fitted;
  const { style } = p.captions;
  const y = Math.abs(style.y - captionHeight(p)) < 1e-3 ? captionHeight(size) : style.y;
  return { ...fitted, captions: { ...p.captions, style: { ...style, size: round(style.size * k, 5), y } } };
}
