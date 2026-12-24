// What happens to things in the picture when the picture gets another shape. What filled it is left to the caller;
// everything else keeps its look and its distance to the nearest edges, and what belongs together stays together.
import { naturalSize, placeItem } from '@shared/render/placement';
import { itemLength, propAt, type MediaLookup } from '@shared/timing';
import type { AnimProp, Clip, Keyframe, Overlay, Project, Shape, Title } from '@shared/types';

type Size = Pick<Project, 'width' | 'height'>;
type Axis = 'x' | 'y';
/** Along one axis, in project pixels. */
type Span = [number, number];

interface Thing {
  item: Overlay | Title;
  start: number; end: number;
  /** What it takes up in the old picture, wherever its keyframes put it. */
  x: Span; y: Span;
  /** Reaches from edge to edge, like a bar at the bottom: it still does in the new picture. */
  wide: boolean; tall: boolean;
}
/** Where the pixels of the old picture go: a change of size, and a new place along each axis. `alone`: a title may break its lines anew. */
interface Move { factor: number; alone: boolean; x(v: number): number; y(v: number): number }

const shortSide = (s: Size) => Math.min(s.width, s.height);
const lengthOf = ([a, b]: Span) => b - a;
const middleOf = ([a, b]: Span) => (a + b) / 2;
const isTitle = (item: Overlay | Title): item is Title => 'text' in item;
const endOfItem = (item: Overlay | Title) => (isTitle(item) ? item.end : item.start + itemLength(item));
const scaleList = (list: Keyframe[], f: number, most = Infinity) => list.map((k) => ({ ...k, v: Math.min(most, k.v * f) }));
/** The largest value a property reaches. */
const peak = (item: Overlay | Title, prop: AnimProp, fallback: number) => {
  const list = item.keyframes?.[prop];
  return list?.length ? Math.max(...list.map((k) => k.v)) : propAt(item, prop, 0, fallback);
};

// ---------------------------------------------------------------- what is there

/** Covering this part of the picture counts as filling it. */
const MOST = 0.7;

/** Videos and pictures on top that fill the picture: they cover most of it, or are as large as they come and see-through nowhere. */
export function fillingOverlays(p: Project, media: MediaLookup): Set<string> {
  const { width: W, height: H } = p, out = new Set<string>();
  for (const o of p.overlays ?? []) {
    if (o.kind !== 'media') continue;
    const natural = naturalSize(o, media), at = placeItem(o, itemLength(o) / 2, natural, W, H);
    const seen = (c: number, len: number, full: number) => Math.max(0, Math.min(full, c + len / 2) - Math.max(0, c - len / 2)) / full;
    const untouched = Math.abs(at.x / W - 0.5) < 0.02 && Math.abs(at.y / H - 0.5) < 0.02 && propAt(o, 'scale', 0, 1) >= 0.98;
    if (!natural || seen(at.x, at.w, W) * seen(at.y, at.h, H) >= MOST || (untouched && !media(o.mediaId!)?.alpha)) out.add(o.id);
  }
  return out;
}

const NARROW = /[iljtfrI.,:;'!|()[\] ]/, WIDE = /[mwMW@%&]/, SIGN = /[\p{Extended_Pictographic}\u2e80-\u9fff\uac00-\ud7af]/u;
/** Rough width of a line of text in ems. There is nothing to measure with here, so rather too wide than too narrow. */
function lineWidth(text: string, t: Title): number {
  let w = 0;
  for (const c of t.uppercase ? text.toUpperCase() : text) w += (SIGN.test(c) ? 1.1 : WIDE.test(c) ? 0.9 : NARROW.test(c) ? 0.32 : /[A-Z]/.test(c) ? 0.7 : 0.56) + (t.letterSpacing ?? 0);
  return w * ((t.weight ?? 400) >= 700 ? 1.06 : 1);
}
/** Part of the picture's width that lines may take without a width of their own. */
const ROOM = 0.92;
/** Size of a title in pixels, with letters measured by `height`, when its lines may be `room` pixels long. `line`: the longest one before the title is scaled. */
function titleSizeIn(t: Title, height: number, room: number): { w: number; h: number; lines: number; line: number } {
  const em = peak(t, 'size', t.size) * height, scale = peak(t, 'scale', 1);
  const lines: string[] = [];
  for (const row of t.text.split('\n')) {
    let line = '';
    for (const word of row.split(/\s+/)) {
      if (line && lineWidth(`${line} ${word}`, t) * em > room) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    lines.push(line);
  }
  const padX = t.box ? t.box.padX : 0.06, padY = t.box ? t.box.padY : 0.24;
  const line = Math.min(room, Math.max(...lines.map((l) => lineWidth(l, t))) * em);
  return { w: (line + 2 * padX * em) * scale, h: ((lines.length - 1) * (t.lineHeight ?? 1.15) + 0.72 + 2 * padY) * em * scale, lines: lines.length, line };
}
const roomOf = (t: Title, s: Size) => (t.width ?? ROOM) * s.width;

/** Width and height of what a turned item takes up. */
function turned(item: Overlay | Title, w: number, h: number): Record<Axis, number> {
  const turn = (propAt(item, 'rotation', 0, 0) * Math.PI) / 180, c = Math.abs(Math.cos(turn)), s = Math.abs(Math.sin(turn));
  return { x: w * c + h * s, y: w * s + h * c };
}

/** What an item takes up. Positions with keyframes count from the first to the last place inside the picture. */
function thingOf(item: Overlay | Title, p: Project, media: MediaLookup): Thing {
  const box = isTitle(item) ? titleSizeIn(item, p.height, roomOf(item, p)) : placeItem({ ...item, keyframes: undefined, scale: peak(item, 'scale', 1), ...largest(item) }, 0, naturalSize(item, media), p.width, p.height);
  const size = turned(item, box.w, box.h), full = { x: p.width, y: p.height };
  const span = (axis: Axis): Span => {
    const list = item.keyframes?.[axis] ?? [], at = (list.length ? list.map((k) => k.v) : [propAt(item, axis, 0, 0.5)]).map((v) => v * full[axis]);
    const from = Math.min(...at) - size[axis] / 2, to = Math.max(...at) + size[axis] / 2;
    return list.length ? [Math.max(from, Math.min(0, to - size[axis])), Math.min(to, Math.max(full[axis], from + size[axis]))] : [from, to];
  };
  const x = span('x'), y = span('y'), bar = !isTitle(item) && item.kind === 'shape' && propAt(item, 'rotation', 0, 0) % 180 === 0;
  const reaches = (s: Span, length: number) => bar && s[0] <= 0.02 * length && s[1] >= 0.98 * length;
  return { item, start: item.start, end: isTitle(item) ? item.end : item.start + itemLength(item), x, y, wide: reaches(x, p.width), tall: reaches(y, p.height) };
}
/** The box of a shape or hidden area at its largest. */
function largest(o: Overlay): Partial<Overlay> {
  if (o.shape) return { shape: { ...o.shape, w: peak(o, 'w', o.shape.w), h: peak(o, 'h', o.shape.h) } };
  return o.blur ? { blur: { ...o.blur, w: peak(o, 'w', o.blur.w), h: peak(o, 'h', o.blur.h) } } : {};
}

// ---------------------------------------------------------------- where it goes

/** Which things move as one. */
class Groups {
  private readonly up: number[];
  constructor(n: number) { this.up = Array.from({ length: n }, (_, i) => i); }
  of(i: number): number { while (this.up[i] !== i) i = this.up[i] = this.up[this.up[i]]; return i; }
  join(a: number, b: number): void { this.up[this.of(a)] = this.of(b); }
  lists(): number[][] {
    const out = new Map<number, number[]>();
    this.up.forEach((_, i) => { const g = this.of(i), list = out.get(g); if (list) list.push(i); else out.set(g, [i]); });
    return [...out.values()];
  }
}

const around = (spans: Span[]): Span => [Math.min(...spans.map((s) => s[0])), Math.max(...spans.map((s) => s[1]))];
/** How far apart two stretches are; negative when they overlap. */
const apart = (a: Span, b: Span) => Math.max(a[0], b[0]) - Math.min(a[1], b[1]);

/** Pairs that are seen at the same time. What covers the whole picture has nothing to do with the rest. */
function pairsOf(things: Thing[]): [number, number][] {
  const order = things.map((_, i) => i).filter((i) => !(things[i].wide && things[i].tall)).sort((a, b) => things[a].start - things[b].start), out: [number, number][] = [];
  order.forEach((a, i) => { for (let j = i + 1; j < order.length && things[order[j]].start < things[a].end - 1e-6; j++) out.push([a, order[j]]); });
  return out;
}

/** New middle of something along one axis: near an edge it keeps its distance to it, in the middle it stays there. */
function newMiddle(span: Span, after: number, from: number, to: number, scale: number, near: number): number {
  const free = (from - lengthOf(span)) / 2, freeAfter = (to - after) / 2;
  if (free <= 0 || freeAfter <= 0) return (middleOf(span) / from) * to;
  const left = span[0], right = from - span[1], gap = Math.min(left, right), knee = Math.min(near, free * 0.6, (freeAfter * 0.6) / scale);
  const moved = gap <= knee ? gap * scale : knee * scale + ((gap - knee) * (freeAfter - knee * scale)) / (free - knee);
  return left <= right ? moved + after / 2 : to - moved - after / 2;
}

const EDGES = { x: 'wide', y: 'tall' } as const;
const lengths = (from: Size, to: Size) => ({ x: [from.width, to.width], y: [from.height, to.height] }) as const;

/** Something that has its place already: a caption, in the old picture and in the new one. */
interface Fixed { before: Thing; after: Thing }

/** Moves what was clear of a caption up or down until it is again. */
function clearOf(meets: [number, Fixed][], things: Thing[], moves: Move[], rows: Groups, from: Size, to: Size): void {
  const scale = shortSide(to) / shortSide(from), needs = new Map<number, number>();
  for (const [i, { before, after }] of meets) {
    const now = newSpans(things[i], moves[i], from, to), gap = Math.min(Math.max(0, apart(things[i].y, before.y)) * scale, 0.03 * shortSide(to));
    if (things[i].tall || apart(now.x, after.x) >= 0 || apart(now.y, after.y) >= gap) continue;
    const by = middleOf(things[i].y) <= middleOf(before.y) ? after.y[0] - gap - now.y[1] : after.y[1] + gap - now.y[0], row = rows.of(i);
    if (Math.abs(by) > Math.abs(needs.get(row) ?? 0)) needs.set(row, by);
  }
  for (const [row, by] of needs) {
    const own = things.map((_, i) => i).filter((i) => rows.of(i) === row && !things[i].tall), [top, bottom] = around(own.map((i) => newSpans(things[i], moves[i], from, to).y));
    // Never out of the picture.
    const go = by < 0 ? Math.max(by, Math.min(0, -top)) : Math.min(by, Math.max(0, to.height - bottom));
    for (const i of own) { const { y } = moves[i]; moves[i].y = (v) => y(v) + go; }
  }
}

/** Finds the place of every thing in the new picture. */
function arrange(things: Thing[], fixed: Fixed[], from: Size, to: Size): Move[] {
  const short = shortSide(from), touch = 0.03 * short, all = new Groups(things.length), lanes = { x: new Groups(things.length), y: new Groups(things.length) }, pairs = pairsOf(things);
  const join = ([a, b]: [number, number]) => {
    all.join(a, b);
    // A bar from edge to edge says nothing about where things on it stand along it.
    for (const axis of ['x', 'y'] as const) if (!things[a][EDGES[axis]] && !things[b][EDGES[axis]]) lanes[axis].join(a, b);
  };
  for (const pair of pairs) if (apart(things[pair[0]].x, things[pair[1]].x) <= touch && apart(things[pair[0]].y, things[pair[1]].y) <= touch) join(pair);
  const meets = things.flatMap((t, i) => fixed.filter(({ before: c }) => c.start < t.end - 1e-6 && t.start < c.end - 1e-6 && (apart(t.x, c.x) >= 0 || apart(t.y, c.y) >= 0)).map((c): [number, Fixed] => [i, c]));
  for (let round = 0; ; round++) {
    const moves = place(things, all, lanes, from, to);
    clearOf(meets, things, moves, lanes.y, from, to);
    const spans = things.map((t, i) => newSpans(t, moves[i], from, to));
    // Things that would only now lie on each other belong together from here on.
    const clash = round < 8 ? pairs.filter(([a, b]) => all.of(a) !== all.of(b) && apart(spans[a].x, spans[b].x) < -1 && apart(spans[a].y, spans[b].y) < -1) : [];
    if (!clash.length) return moves;
    clash.forEach(join);
  }
}

function place(things: Thing[], all: Groups, lanes: Record<Axis, Groups>, from: Size, to: Size): Move[] {
  const scale = shortSide(to) / shortSide(from), near = 0.12 * shortSide(from), full = lengths(from, to);
  const moves = things.map((): Move => ({ factor: scale, alone: false, x: (v) => (v / from.width) * to.width, y: (v) => (v / from.height) * to.height }));
  for (const list of all.lists()) {
    if (list.length === 1 && isTitle(things[list[0]].item)) { moves[list[0]].alone = true; continue; }
    const parts = (['x', 'y'] as const).flatMap((axis) => {
      const own = list.filter((i) => !things[i][EDGES[axis]]), [before, after] = full[axis], length = own.length ? lengthOf(around(own.map((i) => things[i][axis]))) : 0;
      return length ? [{ length, after, share: length / before }] : [];
    });
    // As large as before, unless the new picture has no room for that. Only what reached an edge before may do so again.
    const most = Math.min(1, Math.max(ROOM, ...parts.map((x) => x.share)));
    const factor = Math.min(scale, ...parts.map((x) => (Math.max(most, x.share) * x.after) / x.length));
    for (const i of list) moves[i].factor = factor;
  }
  for (const axis of ['x', 'y'] as const) for (const list of lanes[axis].lists()) {
    const first = things[list[0]], { factor, alone } = moves[list[0]], [before, after] = full[axis];
    if (first[EDGES[axis]]) continue;
    const span = around(list.map((i) => things[i][axis]));
    const middle = newMiddle(span, alone ? lengthOf(newSpans(first, moves[list[0]], from, to)[axis]) : lengthOf(span) * factor, before, after, scale, near);
    for (const i of list) moves[i][axis] = (v) => middle + (v - middleOf(span)) * factor;
  }
  return moves;
}

/** What a thing takes up after its move. */
function newSpans(t: Thing, m: Move, from: Size, to: Size): Record<Axis, Span> {
  const full = lengths(from, to), size = m.alone ? sizeAlone(t.item as Title, m, from, to) : null;
  const span = (axis: Axis): Span => {
    if (t[EDGES[axis]]) return [0, full[axis][1]];
    const c = m[axis](middleOf(t[axis])), length = lengthOf(t[axis]) * m.factor + (size ? size.after[axis] - size.before[axis] * m.factor : 0);
    return [c - length / 2, c + length / 2];
  };
  return { x: span('x'), y: span('y') };
}

/** Lines of a title on its own may get as long as the new picture allows, unless they were kept short. */
const widthAlone = (t: Title, factor: number, from: Size, to: Size) => (t.width === undefined || t.width >= 0.85 ? t.width : Math.min(ROOM, (t.width * from.width * factor) / to.width));
function sizeAlone(t: Title, { factor }: Move, from: Size, to: Size): { before: Record<Axis, number>; after: Record<Axis, number> } {
  const before = titleSizeIn(t, from.height, roomOf(t, from)), after = titleSizeIn(t, from.height * factor, (widthAlone(t, factor, from, to) ?? ROOM) * to.width);
  return { before: turned(t, before.w, before.h), after: turned(t, after.w, after.h) };
}

// ---------------------------------------------------------------- writing it down

export function scaleTitle(t: Title, f: number): Title {
  const next = { ...t, size: Math.min(2, t.size * f) };
  if (t.keyframes?.size) next.keyframes = { ...t.keyframes, size: scaleList(t.keyframes.size, f) };
  return next;
}

/** What is measured by the height of the picture: border, shadow and the box of a shape. */
export function scaleBox<T extends Clip | Overlay>(o: T, f: number): T {
  const patch: Partial<Overlay> = {};
  if (o.border) patch.border = { ...o.border, width: Math.min(1, o.border.width * f) };
  if (o.shadow) patch.shadow = { ...o.shadow, blur: Math.min(1, o.shadow.blur * f), x: o.shadow.x * f, y: o.shadow.y * f };
  if ('shape' in o && o.shape) return { ...o, ...patch, ...boxOf(o, o.shape, f, f) };
  return Object.keys(patch).length ? { ...o, ...patch } : o;
}
function boxOf(o: Overlay, s: Shape, w: number, h: number): Partial<Overlay> {
  const k = o.keyframes, shape = { ...s, w: s.w * w, h: s.h * h, ...(s.strokeWidth !== undefined ? { strokeWidth: Math.min(1, s.strokeWidth * Math.min(w, h)) } : {}) };
  return k?.w || k?.h ? { shape, keyframes: { ...k, ...(k.w ? { w: scaleList(k.w, w) } : {}), ...(k.h ? { h: scaleList(k.h, h) } : {}) } } : { shape };
}

/** `item` with every place it takes in the picture changed. `at`: seconds after its start, undefined for the fixed value. */
function withPlaces<T extends Overlay | Title>(item: T, x: (v: number, at?: number) => number, y: (v: number, at?: number) => number): T {
  const next = { ...item, x: x(item.x ?? 0.5), y: y(item.y ?? 0.5) }, k = item.keyframes;
  if (k?.x || k?.y) next.keyframes = { ...k, ...(k.x ? { x: k.x.map((f) => ({ ...f, v: x(f.v, f.t) })) } : {}), ...(k.y ? { y: k.y.map((f) => ({ ...f, v: y(f.v, f.t) })) } : {}) };
  return next;
}

function movedTitle(t: Title, m: Move, from: Size, to: Size): Title {
  const next = scaleTitle(t, (from.height * m.factor) / to.height), size = titleSizeIn(t, from.height, roomOf(t, from));
  // One line that has room anyway needs no width; otherwise the lines break where they did.
  const free = t.width === undefined && size.lines === 1 && size.line * m.factor * 1.1 <= ROOM * to.width;
  const width = m.alone ? widthAlone(t, m.factor, from, to) : free ? undefined : Math.min(10, (roomOf(t, from) * m.factor) / to.width);
  return width === undefined ? next : { ...next, width };
}

function movedOverlay(o: Overlay, t: Thing, m: Move, from: Size, to: Size, media: MediaLookup): Overlay {
  const f = (from.height * m.factor) / to.height;
  if (o.shape) return { ...scaleBox(o, f), ...boxOf(o, o.shape, t.wide ? (from.height * to.width) / (from.width * to.height) : f, t.tall ? 1 : f) };
  if (o.blur) return withArea(o, () => (from.width * m.factor) / to.width, () => f);
  const natural = naturalSize(o, media), plain = { ...o, scale: 1, keyframes: undefined };
  const a = placeItem(plain, 0, natural, from.width, from.height), b = placeItem(plain, 0, natural, to.width, to.height), by = Math.min((a.w * m.factor) / b.w, (a.h * m.factor) / b.h);
  const next = { ...scaleBox(o, f), scale: Math.min(100, (o.scale ?? 1) * by) };
  return o.keyframes?.scale ? { ...next, keyframes: { ...o.keyframes, scale: scaleList(o.keyframes.scale, by, 100) } } : next;
}

/** Changes the size of a hidden area by factors that may depend on the time. */
function withArea(o: Overlay, w: (at?: number) => number, h: (at?: number) => number): Overlay {
  const k = o.keyframes, next: Overlay = { ...o, blur: { ...o.blur!, w: Math.min(100, o.blur!.w * w()), h: Math.min(100, o.blur!.h * h()) } };
  if (k?.w || k?.h) next.keyframes = { ...k, ...(k.w ? { w: k.w.map((f) => ({ ...f, v: f.v * w(f.t) })) } : {}), ...(k.h ? { h: k.h.map((f) => ({ ...f, v: f.v * h(f.t) })) } : {}) };
  return next;
}

/** The picture that a hidden area lies on: the front one below its middle. */
function pictureUnder(p: Project, area: Overlay, media: MediaLookup): Clip | Overlay | undefined {
  const local = itemLength(area) / 2, time = area.start + local, x = propAt(area, 'x', local, 0.5) * p.width, y = propAt(area, 'y', local, 0.5) * p.height;
  const isThere = (o: Clip | Overlay) => o.start <= time && o.start + itemLength(o) > time && !o.disabled && !!naturalSize(o, media);
  const holds = (o: Overlay) => { const b = placeItem(o, time - o.start, naturalSize(o, media), p.width, p.height); return Math.abs(b.x - x) <= b.w / 2 && Math.abs(b.y - y) <= b.h / 2; };
  const above = (p.overlays ?? []).filter((o) => o.kind === 'media' && o.track < area.track && isThere(o) && holds(o)).sort((a, b) => b.track - a.track);
  return above[0] ?? p.clips.find(isThere);
}

/** Hidden areas stay on what they hide when the picture below them is fitted in another way. */
export function followPictures(before: Project, after: Project, media: MediaLookup): Project {
  if (!before.overlays?.some((o) => o.kind === 'blur')) return after;
  const now = new Map([...after.clips, ...(after.overlays ?? [])].map((x) => [x.id, x]));
  const moved = new Map(before.overlays.filter((o) => o.kind === 'blur').map((area) => {
    const was = pictureUnder(before, area, media), is = was && now.get(was.id);
    if (!is) return [area.id, null] as const;
    const natural = naturalSize(was, media), length = itemLength(was);
    const boxes = (at = itemLength(area) / 2) => {
      const local = Math.min(length, Math.max(0, area.start + at - was.start));
      return [placeItem(was, local, natural, before.width, before.height), placeItem(is, local, natural, after.width, after.height)];
    };
    const next = withArea(area, (at) => { const [a, b] = boxes(at); return (b.w * before.width) / (a.w * after.width) || 1; }, (at) => { const [a, b] = boxes(at); return (b.h * before.height) / (a.h * after.height) || 1; });
    return [area.id, withPlaces(next, (v, at) => { const [a, b] = boxes(at); return (b.x + (v * before.width - a.x) * (b.w / a.w || 1)) / after.width; }, (v, at) => { const [a, b] = boxes(at); return (b.y + (v * before.height - a.y) * (b.h / a.h || 1)) / after.height; })] as const;
  }));
  return { ...after, overlays: after.overlays!.map((o) => moved.get(o.id) ?? o) };
}

/**
 * The project in a picture of another shape. Clips, captions and what fills the picture keep their place in relation to
 * it; the caller decides how they are fitted. Everything else stays as large as it is for the eye, inside the picture.
 */
export function relayout(p: Project, to: Size, media: MediaLookup): Project {
  const full = fillingOverlays(p, media), f = (p.height * shortSide(to)) / (shortSide(p) * to.height);
  const free = (p.overlays ?? []).filter((o) => o.kind === 'shape' || (o.kind === 'media' && !full.has(o.id)) || (o.kind === 'blur' && !pictureUnder(p, o, media)));
  const things = [...free, ...p.titles.filter((t) => !t.caption)].map((item) => thingOf(item, p, media));
  const captions = p.titles.filter((t) => t.caption).map((t) => ({ before: thingOf(t, p, media), after: thingOf(scaleTitle(t, f), { ...p, ...to }, media) })), moves = arrange(things, captions, p, to);
  const at = new Map(things.map((t, i) => [t.item.id, i]));
  const placed = <T extends Overlay | Title>(item: T, m: Move) => withPlaces(item, (v) => m.x(v * p.width) / to.width, (v) => m.y(v * p.height) / to.height);
  const out: Project = {
    ...p, ...to, clips: p.clips.map((c) => scaleBox(c, f)),
    titles: p.titles.map((t) => { const i = at.get(t.id); return i === undefined ? scaleTitle(t, f) : placed(movedTitle(t, moves[i], p, to), moves[i]); }),
  };
  if (p.overlays) out.overlays = p.overlays.map((o) => { const i = at.get(o.id); return i === undefined ? scaleBox(o, f) : placed(movedOverlay(o, things[i], moves[i], p, to, media), moves[i]); });
  return followPictures(p, out, media);
}
