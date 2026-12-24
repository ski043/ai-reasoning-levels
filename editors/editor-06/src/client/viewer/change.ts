// Changes of the project that come from the handles. Distances are project pixels.
import type { AnimProp, Clip, Keyframe, Overlay, Project, Title } from '@shared/types';
import { fixedValue, mapItems, setProps, setValue, valueAt } from '../edit/ops';
import { clamp, fromLocal, tidy, wrapAngle, type Box, type Point } from './geometry';
import { isMediaItem, isSized, layoutOf, type Seen } from './seen';

/** Limits of the project format. */
const place = (v: number) => tidy(clamp(v, -2, 3));
const MAX_SCALE = 20;
const MIN_PIXELS = 4;

export const isAnimated = (item: Seen['item'], ...props: AnimProp[]): boolean => props.some((k) => !!(item as Clip).keyframes?.[k]?.length);

/** Moves items; those with a path get a keyframe at `time`. */
export function moveBy(p: Project, ids: Iterable<string>, d: Point, time: number): Project {
  const list = [...ids], moved = d.x ? setValue(p, list, 'x', (now) => place(now + d.x / p.width), time) : p;
  return d.y ? setValue(moved, list, 'y', (now) => place(now + d.y / p.height), time) : moved;
}

/** Moves an item with its whole path, for changes of its shape after which it has to stay in place. */
function shiftItem(p: Project, id: string, d: Point): Project {
  if (Math.abs(d.x) < 1e-3 && Math.abs(d.y) < 1e-3) return p;
  const by: [AnimProp, number][] = [['x', d.x / p.width], ['y', d.y / p.height]];
  return mapItems(p, [id], (item) => {
    const keyframes = { ...(item as Clip).keyframes };
    for (const [prop, v] of by) if (keyframes[prop]?.length) keyframes[prop] = keyframes[prop].map((k: Keyframe) => ({ ...k, v: place(k.v + v) }));
    const at = Object.fromEntries(by.map(([prop, v]) => [prop, place(fixedValue(item, prop) + v)]));
    return { ...item, ...at, ...(Object.keys(keyframes).length ? { keyframes } : {}) };
  });
}

const linesOf = (t: Title, p: Project) => layoutOf(t, p).lines.map((l) => l.text).join('\n');

/** The same title in another size. Its lines stay as they are, so the wrap width grows along when it has to. */
export function resizedTitle(t: Title, p: Project, factor: number): Title {
  const size = tidy(clamp(t.size * factor, 0.004, 2)), next = { ...t, size };
  return linesOf(next, p) === linesOf(t, p) ? next : { ...next, width: tidy(clamp((t.width ?? 0.92) * (size / t.size), 0.01, 10)) };
}

/** Makes one item larger or smaller and moves it by `d`. */
export function scaleItem(p: Project, s: Seen, factor: number, d: Point, time: number): Project {
  const ids = [s.id], out = moveBy(p, ids, d, time);
  if (isMediaItem(s) || isAnimated(s.item, 'scale')) return setValue(out, ids, 'scale', (now) => tidy(clamp(now * factor, 0.01, MAX_SCALE)), time);
  if (isSized(s)) return setBox(out, s, { ...s.box, w: s.box.w * factor, h: s.box.h * factor }, time, false);
  if (isAnimated(s.item, 'size')) return setValue(out, ids, 'size', (now) => tidy(clamp(now * factor, 0.004, 2)), time);
  const { size, width } = resizedTitle(s.item as Title, p, factor);
  return setProps(out, ids, { size, ...(width === undefined ? {} : { width }) });
}

/** Gives a shape or a hidden area the size of `box`, and its place too unless `placed` is false. */
export function setBox(p: Project, s: Seen, box: Box, time: number, placed = true): Project {
  const o = s.item as Overlay, k = valueAt(o, 'scale', time) || 1, full = { w: o.kind === 'shape' ? p.height : p.width, h: p.height };
  let out = placed ? moveBy(p, [s.id], { x: box.cx - s.box.cx, y: box.cy - s.box.cy }, time) : p;
  for (const side of ['w', 'h'] as const) if (Math.abs(box[side] - s.box[side]) > 1e-6) out = setValue(out, [s.id], side, tidy(clamp(Math.max(MIN_PIXELS, box[side]) / k / full[side], 1e-4, 20)), time);
  return out;
}

/** Turns one item; `d` is what turning around a common middle moves it by. */
export function turnItem(p: Project, s: Seen, degrees: number, d: Point, time: number): Project {
  const free = isAnimated(s.item, 'rotation');
  return setValue(moveBy(p, [s.id], d, time), [s.id], 'rotation', (now) => tidy(free ? now + degrees : wrapAngle(now + degrees)), time);
}

/** Scripts that are written without spaces can go to the next line anywhere. */
const ANYWHERE = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;
/** Narrower than this, words would break in the middle. */
const widestWord = (t: Title, p: Project): number => (ANYWHERE.test(t.text) ? 0 : layoutOf({ ...t, text: t.text.trim().replace(/\s+/g, '\n'), width: 10 }, p).text.w);

export interface Wrapped { project: Project; /** The width the lines may have, in the picture. */ wrap: Box }
/** Pulls the left or right side of a title. Aligned titles keep the edge that was not pulled, centred ones their middle. */
export function wrapTitle(p: Project, s: Seen, side: 'e' | 'w', by: number): Wrapped {
  const t = s.item as Title, layout = layoutOf(t, p), k = s.box.w / layout.box.w || 1, align = t.align ?? 'center', out = side === 'e' ? by : -by;
  const pad = (layout.box.w - layout.text.w) * k, least = Math.max(layout.em * k, Math.min(s.box.w, widestWord(t, p) * k + pad));
  const wide = Math.max(least, s.box.w + out * (align === 'center' ? 2 : 1));
  // Rounded up: the longest line has to fit into the width it has.
  const width = clamp(Math.ceil(((wide - pad) / k / p.width) * 1e5 + 1) / 1e5, 0.01, 10), next = { ...t, width }, w = layoutOf(next, p).box.w * k;
  const middle = align === 'center' ? 0 : ((side === 'e' ? 1 : -1) * (wide - s.box.w)) / 2;
  const x = align === 'center' ? 0 : align === 'left' ? middle - wide / 2 + w / 2 : middle + wide / 2 - w / 2;
  const at = fromLocal(s.box, { x, y: 0 }), centre = fromLocal(s.box, { x: middle, y: 0 });
  const height = layoutOf(next, p).box.h * k;
  return {
    project: shiftItem(setProps(p, [s.id], { width }), s.id, { x: at.x - s.box.cx, y: at.y - s.box.cy }),
    wrap: { cx: centre.x, cy: centre.y, w: wide, h: height, rotation: s.box.rotation },
  };
}

/** Changes how a title looks. Aligned text keeps its edge. */
export function restyle(p: Project, id: string, change: (t: Title) => Partial<Title>): Project {
  const before = p.titles.find((t) => t.id === id);
  if (!before) return p;
  const patch = change(before), out = setProps(p, [id], patch), after = out.titles.find((t) => t.id === id);
  if (out === p || !after || 'x' in patch) return out;
  const align = after.align ?? 'center', k = after.scale ?? 1;
  if (align === 'center' || before.align !== after.align) return out;
  const grown = ((layoutOf(after, p).box.w - layoutOf(before, p).box.w) * k) / 2, end = fromLocal({ cx: 0, cy: 0, w: 0, h: 0, rotation: after.rotation ?? 0 }, { x: align === 'left' ? grown : -grown, y: 0 });
  return shiftItem(out, id, end);
}
