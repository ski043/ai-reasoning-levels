// What the items and their grips do when they are dragged.
import type { AnimProp, Mask, Overlay, Title } from '@shared/types';
import { findItem, setProps, setValue, updateKeyframe, valueAt } from '../edit/ops';
import { player } from '../engine/player';
import { getProject, update } from '../state/store';
import { nounOf } from '../timeline/facts';
import { isAnimated, moveBy, scaleItem, setBox, turnItem, wrapTitle } from './change';
import { angleTo, boundsOf, boxOf, clamp, fromLocal, pulledFactor, stretched, tidy, toLocal, turn, wrapAngle, type Bounds, type Box, type Point } from './geometry';
import { DIRECTION, TURN_CURSOR, cursorFor, isCorner, type Corner, type HandleId, type Side } from './handles';
import { show } from './live';
import { pull, type Pull, type Step } from './pull';
import { isMediaItem, isSized, seenNow, timeNow, type Seen } from './seen';
import { edgeValues, guidesOf, snapFactor, snapMove, snapTargets, snapValue, type Guide, type Targets } from './snap';
import { maskBox, pictureRect } from './view';

const SNAP_PIXELS = 6;
/** In project pixels, so it feels the same at every zoom. */
const tolerance = (): number => SNAP_PIXELS / pictureRect().k;

const nameOf = (list: Seen[]): string => (list.length > 1 ? `${list.length} items` : list[0].kind === 'clip' ? 'picture' : nounOf(list[0].item, list[0].kind));

const around = (list: Seen[]): Box => (list.length === 1 ? list[0].box : boxOf(boundsOf(list.map((x) => x.box))));
/** Everything else that is seen attracts what is dragged. */
const targetsFor = (list: Seen[]): Targets => {
  const p = getProject()!, own = new Set(list.map((x) => x.id));
  return snapTargets(p.width, p.height, seenNow().filter((x) => !own.has(x.id) && !(x.kind === 'overlay' && (x.item as Overlay).kind === 'adjust')).map((x) => x.box));
};
const edgesOnly = (t: Targets): Targets => ({ x: t.x.filter((v) => v.for === 'edge'), y: t.y.filter((v) => v.for === 'edge') });
const nowOf = (list: Seen[]): Seen[] => { const ids = new Set(list.map((x) => x.id)); return seenNow().filter((x) => ids.has(x.id)); };

const upright = (b: Box): boolean => Math.abs(b.rotation % 90) < 1e-6;
/** Minus sign of the same width as the plus sign. */
const number = (v: number): string => `${Math.round(v)}`.replace('-', '\u2212');
const fromMiddle = (b: { cx: number; cy: number }): string => { const p = getProject()!; return `X ${number(b.cx - p.width / 2)}   Y ${number(b.cy - p.height / 2)}`; };

/**
 * Takes hold of items. From the first movement on they are shown as they are after their entrance, so what is measured
 * is the place they really have.
 */
function pullItems(down: PointerEvent, list: Seen[], o: Pick<Pull, 'label' | 'cursor' | 'onClick'>, begin: (list: Seen[]) => (s: Step) => void): void {
  let move: ((s: Step) => void) | null = null;
  pull(down, { ...o, onMove(s) { if (!move) { player.showWhole(list.map((x) => x.id)); move = begin(nowOf(list)); } move(s); } });
}

function say(s: Step, text: string, guides: Guide[] = []): void {
  show({ readout: { text, at: s.stage }, guides });
}

// ---------------------------------------------------------------- moving

export function dragMove(down: PointerEvent, held: Seen[], onClick: (e: PointerEvent) => void): void {
  pullItems(down, held, { label: `Move ${nameOf(held)}`, cursor: 'move', onClick }, (list) => {
    const time = timeNow(), start: Bounds = boundsOf(list.map((x) => x.box)), targets = targetsFor(list), ids = list.map((x) => x.id);
    return (s) => {
      let dx = Math.round(s.dx), dy = Math.round(s.dy);
      const sideways = Math.abs(dx) >= Math.abs(dy);
      if (s.shift) { if (sideways) dy = 0; else dx = 0; }
      if (!s.loose) {
        const stick = snapMove({ x0: start.x0 + dx, x1: start.x1 + dx, y0: start.y0 + dy, y1: start.y1 + dy }, targets, tolerance());
        if (!s.shift || sideways) dx += stick.dx;
        if (!s.shift || !sideways) dy += stick.dy;
      }
      update((p) => moveBy(p, ids, { x: dx, y: dy }, time));
      const now = { x0: start.x0 + dx, x1: start.x1 + dx, y0: start.y0 + dy, y1: start.y1 + dy };
      say(s, fromMiddle(boxOf(now)), s.loose ? [] : guidesOf(now, targets));
    };
  });
}

// ---------------------------------------------------------------- size

function sizeText(list: Seen[]): string {
  const [x] = nowOf(list), p = getProject()!;
  if (!x) return '';
  if (list.length === 1 && x.kind === 'title') return `Size ${number((x.item as Title).size * p.height * overall(x))}`;
  const b = around(nowOf(list)), size = `${number(b.w)} \u00d7 ${number(b.h)}`;
  return list.length === 1 && isMediaItem(x) ? `${size}   ${number(valueAt(x.item, 'scale', timeNow()) * 100)} %` : size;
}
/** Scale and size keyframes of a title on top of its own size. */
function overall(x: Seen): number {
  const t = x.item as Title;
  return valueAt(t, 'scale', timeNow()) * (isAnimated(t, 'size') ? valueAt(t, 'size', timeNow()) / t.size : 1);
}

/** The pull that puts the dragged sides of an upright box onto something. */
function stick(b: Box, d: Point, by: Point, t: Targets): Point {
  const one = (at: number, v: number, to: number[]) => snapValue(at + v, to, tolerance()) - at;
  return { x: d.x ? one(b.cx + (d.x * b.w) / 2, by.x, edgeValues(t.x)) : 0, y: d.y ? one(b.cy + (d.y * b.h) / 2, by.y, edgeValues(t.y)) : 0 };
}

export function dragCorner(down: PointerEvent, held: Seen[], corner: Corner): void {
  pullItems(down, held, { label: `Resize ${nameOf(held)}`, cursor: cursorFor(corner, around(held).rotation) }, (list) => {
    const time = timeNow(), box = around(list), targets = targetsFor(list), d = DIRECTION[corner];
    return (s) => {
      const by = turn({ x: s.dx, y: s.dy }, -box.rotation), centred = !s.alt;
      if (s.shift && list.length === 1 && isSized(list[0])) {
        const pulled = s.loose || box.rotation ? by : stick(box, d, by, targets);
        update((p) => setBox(p, list[0], stretched(box, d, pulled, centred, 1), time));
      } else {
        const anchor = centred ? { x: box.cx, y: box.cy } : fromLocal(box, { x: (-d.x * box.w) / 2, y: (-d.y * box.h) / 2 }), b = boundsOf([box]);
        let factor = Math.max(0.01, pulledFactor(box, d, by, centred));
        if (!s.loose && upright(box)) factor = snapFactor(factor, [{ axis: 'x', from: anchor.x, by: b.x0 - anchor.x }, { axis: 'x', from: anchor.x, by: b.x1 - anchor.x }, { axis: 'y', from: anchor.y, by: b.y0 - anchor.y }, { axis: 'y', from: anchor.y, by: b.y1 - anchor.y }], targets, tolerance());
        update((p) => list.reduce((q, x) => scaleItem(q, x, factor, { x: (x.box.cx - anchor.x) * (factor - 1), y: (x.box.cy - anchor.y) * (factor - 1) }, time), p));
      }
      say(s, sizeText(list), s.loose || !upright(box) ? [] : guidesOf(boundsOf([around(nowOf(list))]), edgesOnly(targets)));
    };
  });
}

export function dragSide(down: PointerEvent, held: Seen, side: Side): void {
  const title = held.kind === 'title';
  pullItems(down, [held], { label: title ? 'Change width of title' : `Resize ${nameOf([held])}`, cursor: cursorFor(side, held.box.rotation) }, ([x]) => {
    const time = timeNow(), targets = targetsFor([x]), d = DIRECTION[side];
    return (s) => {
      let by = turn({ x: s.dx, y: s.dy }, -x.box.rotation);
      if (!s.loose && !x.box.rotation) by = stick(x.box, d, by, targets);
      if (title) {
        const p = getProject()!;
        const { wrap } = wrapTitle(p, x, side as 'e' | 'w', by.x);
        update((q) => wrapTitle(q, x, side as 'e' | 'w', by.x).project);
        show({ wrap });
        say(s, `Width ${number(wrap.w)}`, s.loose || x.box.rotation ? [] : guidesOf(boundsOf([wrap]), edgesOnly(targets)));
        return;
      }
      // The other side stays where it is, unless the item is on its way: then its middle belongs to the path.
      const next = stretched(x.box, d, by, s.alt || isAnimated(x.item, 'x', 'y'), 1);
      update((p) => setBox(p, x, next, time));
      say(s, sizeText([x]), s.loose || x.box.rotation ? [] : guidesOf(boundsOf([next]), edgesOnly(targets)));
    };
  });
}

// ---------------------------------------------------------------- turning

/** The new angle for a pull around `middle`: whole degrees, 15 degree steps with Shift, and upright is easy to find. */
function turning(middle: Point, start: number): (s: Step) => number {
  let turned = 0, last: number | null = null;
  return (s) => {
    const now = angleTo(middle, s.at);
    turned += wrapAngle(now - (last ?? angleTo(middle, s.from)));
    last = now;
    const free = start + turned;
    if (s.shift) return Math.round(free / 15) * 15;
    if (s.loose) return Math.round(free * 10) / 10;
    return snapValue(Math.round(free), [Math.round(free / 90) * 90], 3);
  };
}
const degrees = (v: number): string => `${`${Math.round(wrapAngle(v) * 10) / 10}`.replace('-', '\u2212')}\u00b0`;

export function dragTurn(down: PointerEvent, held: Seen[]): void {
  pullItems(down, held, { label: `Rotate ${nameOf(held)}`, cursor: TURN_CURSOR }, (list) => {
    const time = timeNow(), box = around(list), middle = { x: box.cx, y: box.cy }, angle = turning(middle, box.rotation);
    return (s) => {
      const next = angle(s), by = next - box.rotation;
      update((p) => list.reduce((q, x) => {
        const from = { x: x.box.cx - middle.x, y: x.box.cy - middle.y }, to = turn(from, by);
        return turnItem(q, x, by, { x: to.x - from.x, y: to.y - from.y }, time);
      }, p));
      say(s, degrees(next));
    };
  });
}

// ---------------------------------------------------------------- the path of a moving item

/** Drags the point of the path at `t` seconds after the item's start. */
export function dragPathPoint(down: PointerEvent, x: Seen, t: number, from: Point, onClick: () => void): void {
  const targets = targetsFor([x]);
  pull(down, {
    label: 'Change path', cursor: 'move', onClick,
    onMove(s) {
      let at = { x: from.x + s.dx, y: from.y + s.dy };
      if (!s.loose) {
        const m = snapMove({ x0: at.x, x1: at.x, y0: at.y, y1: at.y }, { x: targets.x.filter((v) => v.for === 'centre'), y: targets.y.filter((v) => v.for === 'centre') }, tolerance());
        at = { x: at.x + m.dx, y: at.y + m.dy };
      }
      update((p) => ([['x', at.x / p.width], ['y', at.y / p.height]] as [AnimProp, number][]).reduce((q, [prop, value]) => {
        const v = tidy(clamp(value, -2, 3)), list = (x.item as Overlay).keyframes?.[prop];
        if (list?.some((k) => Math.abs(k.t - t) < 1e-4)) return updateKeyframe(q, x.id, prop, t, { v });
        return Math.abs(valueAt(x.item, prop, x.item.start + t) - v) < 1e-6 ? q : setValue(q, [x.id], prop, v, x.item.start + t);
      }, p));
      say(s, fromMiddle({ cx: at.x, cy: at.y }), s.loose ? [] : guidesOf({ x0: at.x, x1: at.x, y0: at.y, y1: at.y }, { x: targets.x.filter((v) => v.for === 'centre'), y: targets.y.filter((v) => v.for === 'centre') }));
    },
  });
}

// ---------------------------------------------------------------- masks

/** Stage pixels the grip travels for a completely soft edge. */
export const FEATHER_REACH = 60;

/** Drags the outline of a mask, or one of its grips. */
export function dragMask(down: PointerEvent, x: Seen, handle: HandleId | null): void {
  const mask = (x.item as Overlay).mask;
  if (!mask) return;
  const box = maskBox(x.box, mask), turnTo = turning({ x: box.cx, y: box.cy }, box.rotation), k = pictureRect().k;
  const put = (patch: Partial<Mask>) => update((p) => setProps(p, [x.id], { mask: { ...mask, ...patch } }));
  const putBox = (b: Box) => {
    const c = toLocal(x.box, { x: b.cx, y: b.cy });
    put({ x: tidy(clamp(0.5 + c.x / x.box.w, -2, 3)), y: tidy(clamp(0.5 + c.y / x.box.h, -2, 3)), ...(mask.type === 'linear' ? {} : { w: tidy(clamp(b.w / x.box.w, 0.01, 20)), h: tidy(clamp(b.h / x.box.h, 0.01, 20)) }) });
  };
  pull(down, {
    label: 'Change mask', cursor: handle ? cursorFor(handle, box.rotation) : 'move',
    onMove(s) {
      const by = turn({ x: s.dx, y: s.dy }, -box.rotation);
      if (handle === 'rotate') { const next = turnTo(s); put({ rotation: tidy(wrapAngle(next - x.box.rotation)) }); say(s, degrees(next - x.box.rotation)); return; }
      if (handle === 'feather') { const feather = Math.round(clamp(mask.feather + (by.y * k) / FEATHER_REACH, 0, 1) * 100) / 100; put({ feather }); say(s, `Soft edge ${number(feather * 100)} %`); return; }
      if (!handle) {
        let c = { x: box.cx + s.dx, y: box.cy + s.dy };
        if (!s.loose) {
          // The middle of the item is what a mask is most often lined up with.
          const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < tolerance();
          const middle = { x: x.box.cx, y: x.box.cy };
          if (near(c, middle)) c = middle;
        }
        putBox({ ...box, cx: c.x, cy: c.y });
        say(s, fromMiddle({ cx: c.x, cy: c.y }));
        return;
      }
      const d = DIRECTION[handle], centred = isCorner(handle) ? !s.alt : s.alt;
      const free = s.shift || !isCorner(handle), f = pulledFactor(box, d, by, centred);
      const next = free ? stretched(box, d, by, centred, 4) : stretched(box, d, { x: (d.x * box.w * (Math.max(0.02, f) - 1)) / (centred ? 2 : 1), y: (d.y * box.h * (Math.max(0.02, f) - 1)) / (centred ? 2 : 1) }, centred, 4);
      putBox(next);
      say(s, `${number(next.w)} \u00d7 ${number(next.h)}`);
    },
  });
}

/** Everything that can be moved from the keyboard, too. */
export const nudgeItems = (ids: string[], d: Point) => (p: NonNullable<ReturnType<typeof getProject>>) => moveBy(p, ids.filter((id) => findItem(p, id)), d, timeNow());
