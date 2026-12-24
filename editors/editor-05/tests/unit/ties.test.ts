import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Adjustment, Clip, EffectInstance, Mask, MediaItem, Project, Shape, Thing, Title } from '../../shared/model/types.ts';
import { Finder, maskAt, thingAt, type Corrections } from '../../shared/render/follow.ts';
import { shotAt } from '../../shared/render/plan.ts';
import { compileProject } from '../../shared/timeline/compile.ts';
import { entryOf } from '../../web/src/edit/model.ts';
import { copyItems, pasteItems, pasteStyle, type Mode } from '../../web/src/edit/ops.ts';
import * as ties from '../../web/src/edit/ties.ts';

/** Tying things to each other must never move anything at the moment it happens. */

const file = (id: string, more: Partial<MediaItem> = {}): MediaItem => ({ id, name: id, type: 'video', duration: 20, width: 1280, height: 720, hasAudio: false, details: { size: 1, createdAt: 0, fpsNum: 30, fpsDen: 1, frames: 600 }, ...more });
const files = new Map([file('v'), file('w'), file('still', { type: 'image', duration: null, details: undefined })].map((m) => [m.id, m]));
const wave = (shift: number) => Array.from({ length: 61 }, (_, i) => [i * 10, 0.5 + 0.2 * Math.sin(i / 3 + shift), 0.5 + 0.15 * Math.cos(i / 4 + shift), 0.2 + 0.05 * Math.sin(i / 5), i * 2 * Math.cos(shift)]).flat();
const face: Thing = { id: 'face', mediaId: 'v', name: 'Face', path: wave(0), marks: [30], ratio: 0.8 };
const car: Thing = { id: 'car', mediaId: 'v', name: 'Car', path: wave(1.3), marks: [30], ratio: 2.4 };

const clip = (more: Partial<Clip> = {}): Clip => ({ id: 'c', mediaId: 'v', start: 0, in: 2, out: 12, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const title = (more: Partial<Title> = {}): Title => ({ id: 'n', text: 'Hi', start: 1, end: 9, x: 0.4, y: 0.3, size: 0.1, color: '#ffffff', lane: 1, ...more });
const shape = (more: Partial<Shape> = {}): Shape => ({ id: 's', kind: 'arrow', start: 1, end: 9, x: 0.6, y: 0.7, w: 0.2, h: 0.1, fill: '#ffffff', stroke: null, lane: 2, ...more } as Shape);
const adjustment = (more: Partial<Adjustment> = {}): Adjustment => ({ id: 'j', start: 1, end: 9, lane: 3, color: { exposure: 0.5 }, ...more } as Adjustment);
const project = (more: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'P', width: 1080, height: 1920, fps: 30, clips: [clip()], audio: [], titles: [title()], shapes: [shape()], adjustments: [adjustment()], things: [face, car], ...more });

const shaken: Corrections = (c, f) => (c.item.steady ? { warp: [0.9, 0.02, -0.01, 0.92], drift: [0.01 * Math.sin(f), 0.02], zoom: 1.1 } : null);
const finderOf = (p: Project): Finder => new Finder(compileProject(p, (id) => files.get(id)), p.width, p.height, shaken);

// ---- what is seen ----------------------------------------------------------------------------------------

type Any = Title & Clip & { region?: Mask; effects?: EffectInstance[] };
const itemIn = (p: Project, id: string): Any => entryOf(p, id)!.item as unknown as Any;
const near = (a: number[], b: number[], within: number, what: string): void => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= within, `${what}: ${a.map((v) => v.toFixed(4))} is not ${b.map((v) => v.toFixed(4))}`));

/** Place, size and turn of an item in the finished picture. */
function pose(p: Project, id: string, time: number): number[] {
  const e = entryOf(p, id)!;
  const { x, y, scale, rotation } = finderOf(p).pose(itemIn(p, id), time - e.start, time).pose;
  return [x, y, scale, rotation / 100];
}
const flat = ({ x, y, w, h, rotation = 0, feather = 0 }: Mask): number[] => [x, y, w, h, rotation / 100, feather];
function region(p: Project, id: string, time: number): number[] {
  const { region: mask, keys, follow, start } = itemIn(p, id);
  return flat(maskAt(mask!, keys, time - start, finderOf(p).tie(follow, time), p.width / p.height));
}
/** The area of the first effect of a clip, in the part of the file that is shown. */
function area(p: Project, id: string, time: number): number[] {
  const finder = finderOf(p);
  const c = finder.clip(id)!;
  const [effect] = c.item.effects!;
  return flat(maskAt(effect.area!, undefined, 0, finder.tieIn(effect.follow, c, shotAt(c, time).frame), ties.partAspect(c)));
}
const crop = (p: Project, id: string, time: number): number[] => { const finder = finderOf(p); const c = finder.clip(id)!; const { l, t, r, b } = finder.crop(c, shotAt(c, time).frame); return [l, t, r, b]; };
const seat = (p: Project, thing: string, time: number): number[] => { const { x, y, size, turn } = finderOf(p).seat(thing, time)!; return [x, y, size, turn / 100]; };

// ---- items ------------------------------------------------------------------------------------------------

describe('titles, shapes and clips', () => {
  const keyed = { x: [{ t: 0, v: 0.2 }, { t: 6, v: 0.7 }], scale: [{ t: 0, v: 1 }, { t: 4, v: 2 }] };
  const over = clip({ id: 'o', start: 1, in: 0, out: 8, mediaId: 'w', scale: 0.4, x: 0.7, y: 0.2, rotation: 12, lane: 4 } as Partial<Clip>);
  const items: [string, Partial<Project>][] = [
    ['n', {}], ['s', {}], ['o', { overlays: [over] }],
    ['n', { titles: [title({ keys: keyed, rotation: -20 })] }], ['s', { shapes: [shape({ keys: keyed } as Partial<Shape>)] }],
  ];

  test('stay where they are when they are tied and when they are let go', () => {
    for (const [id, more] of items) for (const time of [1.2, 3, 7.7]) for (const ways of [{}, { grow: true, turn: true }, { grow: false, turn: false }]) {
      const p = project({ clips: [clip({ steady: 0.4, rotation: 8 })], ...more });
      const what = `${id} at ${time} ${JSON.stringify(ways)}`;
      const before = pose(p, id, time);
      const q = ties.tieItem(p, finderOf(p), id, 'face', time, ways);
      near(pose(q, id, time), before, 2e-4, `tied: ${what}`);
      // Later on it has gone the same way as the thing.
      const [a, b] = [seat(q, 'face', time), seat(q, 'face', time + 1)];
      const moved = pose(q, id, time + 1);
      if (ways.grow === false && !itemIn(p, id).keys) near(moved, [before[0] + b[0] - a[0], before[1] + b[1] - a[1], before[2], before[3]], 2e-4, `goes along: ${what}`);
      if (ways.grow && !itemIn(p, id).keys) near([moved[2], moved[3]], [(before[2] * b[2]) / a[2], before[3] + b[3] - a[3]], 2e-3, `grows and turns: ${what}`);
      const free = ties.freeItem(q, finderOf(q), id, time + 1);
      assert.ok(!itemIn(free, id).follow);
      near(pose(free, id, time + 1), moved, 2e-4, `let go: ${what}`);
    }
  });

  test('can be given to another thing, and start to turn, without a jump', () => {
    const p = project();
    const first = ties.tieItem(p, finderOf(p), 'n', 'face', 2);
    const seen = pose(first, 'n', 5);
    const other = ties.tieItem(first, finderOf(first), 'n', 'car', 5);
    assert.equal(itemIn(other, 'n').follow!.thing, 'car');
    near(pose(other, 'n', 5), seen, 2e-4, 'given to the car');
    const turning = ties.tieItem(other, finderOf(other), 'n', 'car', 5, { turn: true });
    assert.deepEqual([itemIn(turning, 'n').follow!.turn, itemIn(turning, 'n').follow!.grow], [true, undefined]);
    near(pose(turning, 'n', 5), seen, 2e-4, 'turning');
    assert.ok(Math.abs(pose(turning, 'n', 7)[3] - seen[3]) > 0.01);
    const calm = ties.tieItem(turning, finderOf(turning), 'n', 'car', 7, { turn: false });
    near(pose(calm, 'n', 7), pose(turning, 'n', 7), 2e-4, 'not turning any more');
  });

  test('cannot follow what is not there', () => {
    const p = project({ things: [{ ...face, mediaId: 'w' }] });
    assert.equal(ties.tieItem(p, finderOf(p), 'n', 'face', 2), p);
    assert.equal(ties.tieItem(p, finderOf(p), 'n', 'nothing', 2), p);
  });
});

// ---- areas ------------------------------------------------------------------------------------------------

describe('areas', () => {
  test('of adjustments: a new one covers the thing, one that was there stays', () => {
    const p = project();
    const q = ties.tieItem(p, finderOf(p), 'j', 'face', 3);
    for (const time of [1, 3, 8]) {
      const [x, y, w, h] = region(q, 'j', time);
      const [sx, sy, size] = seat(q, 'face', time);
      near([x, y], [sx, sy], 1e-3, `covers the face at ${time}`);
      // Widths of areas are parts of the picture's height, like the size of the thing.
      assert.ok(w > size * Math.sqrt(0.8) * 1.2 && h > (size / Math.sqrt(0.8)) * 1.2, `large enough at ${time}`);
    }
    const own = project({ adjustments: [adjustment({ region: { shape: 'rect', x: 0.3, y: 0.2, w: 0.5, h: 0.2, rotation: 10, feather: 0.05, radius: 0.1 }, keys: { 'mask:x': [{ t: 0, v: 0.3 }, { t: 8, v: 0.6 }] } })] });
    const before = region(own, 'j', 4);
    const tied = ties.tieItem(own, finderOf(own), 'j', 'face', 4);
    near(region(tied, 'j', 4), before, 2e-4, 'tied');
    const freed = ties.freeItem(tied, finderOf(tied), 'j', 7);
    near(region(freed, 'j', 7), region(tied, 'j', 7), 2e-4, 'let go');
  });

  const effect = (more: Partial<EffectInstance> = {}): EffectInstance => ({ id: 'f', type: 'blur', p: { amount: 0.5 }, ...more });
  test('of effects stay in their place on a clip that is cropped, turned over and stabilised', () => {
    for (const more of [{}, { crop: { l: 0.2, t: 0.1, r: 0.1, b: 0.1 } }, { flipX: true, steady: 0.5 }, { flipY: true, speed: 1.5, reverse: true }] as Partial<Clip>[]) {
      const what = JSON.stringify(more);
      const p = project({ clips: [clip({ ...more, effects: [effect({ area: { shape: 'ellipse', x: 0.4, y: 0.6, w: 0.3, h: 0.2, rotation: 15, feather: 0.03 } })] })] });
      const before = area(p, 'c', 2);
      const q = ties.tieArea(p, finderOf(p), 'c', 'f', 'face', 2);
      near(area(q, 'c', 2), before, 2e-4, `tied: ${what}`);
      const seen = area(q, 'c', 4);
      const free = ties.freeArea(q, finderOf(q), 'c', 'f', 4);
      assert.ok(!free.clips[0].effects![0].follow);
      near(area(free, 'c', 4), seen, 2e-4, `let go: ${what}`);
      const steady = ties.tieArea(q, finderOf(q), 'c', 'f', 'face', 4, { grow: false });
      near(area(steady, 'c', 4), seen, 2e-4, `not growing: ${what}`);
      assert.deepEqual([steady.clips[0].effects![0].follow!.grow, steady.clips[0].effects![0].follow!.turn], [undefined, true]);
    }
    // An effect for the whole picture gets an area around the thing.
    const p = project({ clips: [clip({ effects: [effect()] })] });
    const q = ties.tieArea(p, finderOf(p), 'c', 'f', 'car', 2);
    const { x, y } = finderOf(q).seatIn(finderOf(q).clip('c')!, 'car', shotAt(finderOf(q).clip('c')!, 5).frame)!;
    near(area(q, 'c', 5).slice(0, 2), [x, y], 1e-3, 'around the car');
  });

  test('that hide something cover all of it, all the time', () => {
    for (const thing of [face, car]) {
      const p = project({ clips: [clip({ steady: 0.3, flipX: true })] });
      const q = ties.hide(p, finderOf(p), 'c', thing, 100, 'f');
      const [made] = q.clips[0].effects!;
      assert.equal(made.type, 'pixelate');
      assert.equal(made.area!.shape, thing === car ? 'rect' : 'ellipse');
      const finder = finderOf(q);
      const c = finder.clip('c')!;
      for (let time = 0; time < 10; time += 0.7) {
        const [x, y, w, h] = area(q, 'c', time);
        const own = finder.seatIn(c, thing.id, shotAt(c, time).frame)!;
        near([x, y], [own.x, own.y], 1e-3, `on it at ${time}`);
        assert.ok(w >= own.size * Math.sqrt(thing.ratio!) * 1.1 && h >= (own.size / Math.sqrt(thing.ratio!)) * 1.1);
      }
      // The boxes are so large that only a few of them cover a face.
      assert.ok((made.p.amount as number) > 0.2);
    }
  });
});

// ---- the part of the picture that is shown -------------------------------------------------------------------

describe('the camera', () => {
  test('takes as large a part as fits and keeps the picture filled', () => {
    const p = project();
    const q = ties.hold(p, 'c', 'face', files.get('v')!);
    const c = q.clips[0];
    // A wide file in a tall video: all of its height.
    near([c.crop!.t, c.crop!.b, 1 - c.crop!.l - c.crop!.r], [0, 0, (1080 / 1920) * (720 / 1280)], 1e-4, 'part');
    const wide = { ...p, width: 1920, height: 1080 };
    const near1 = ties.hold(wide, 'c', 'face', files.get('v')!).clips[0].crop!;
    assert.ok(near1.l > 0.1 && Math.abs(near1.l - near1.t) < 1e-6, 'a part of the same shape needs room to move');
    // A part that was chosen before stays.
    const own = { ...p, clips: [clip({ crop: { l: 0.1, t: 0.2, r: 0.3, b: 0.2 } })] };
    assert.deepEqual(ties.hold(own, 'c', 'face', files.get('v')!).clips[0].crop, own.clips[0].crop);
  });

  test('stops where it is', () => {
    const p = project();
    const q = ties.hold(p, 'c', 'face', files.get('v')!);
    const seen = crop(q, 'c', 5);
    assert.ok(Math.abs(seen[0] - q.clips[0].crop!.l) > 0.01, 'it has moved');
    const free = ties.unhold(q, finderOf(q), 'c', 5);
    assert.ok(!free.clips[0].hold);
    near(crop(free, 'c', 5), seen, 2e-5, 'the same part');
    near(crop(free, 'c', 9), seen, 2e-5, 'and it stays there');
  });

  test('comes closer and goes back without leaving the file', () => {
    const held = ties.hold(project(), 'c', 'face', files.get('v')!).clips[0];
    assert.ok(Math.abs(ties.closeness(held) - 1) < 1e-3);
    for (const start of [held, clip({ crop: { l: 0, t: 0.1, r: 0.5, b: 0.4 } })]) {
      const shapeOf = ({ crop: c }: Clip) => (1 - c!.l - c!.r) / (1 - c!.t - c!.b);
      let c = start;
      for (const k of [1.5, 3, 1.2, 1]) {
        c = ties.withCloseness(c, k);
        assert.ok(Math.abs(ties.closeness(c) - k) < 2e-3, `${ties.closeness(c)} instead of ${k}`);
        assert.ok(Math.abs(shapeOf(c) / shapeOf(start) - 1) < 1e-3, 'the shape stays');
        assert.ok(Object.values(c.crop!).every((v) => v >= 0 && v <= 1));
      }
    }
  });
});

// ---- copies, frozen pictures, removing --------------------------------------------------------------------------

const MODE: Mode = { magnet: true, link: true };
const everything = (): Project => {
  let p = project({ clips: [clip({ steady: 0.3 })] });
  p = ties.tieItem(p, finderOf(p), 'n', 'face', 3);
  p = ties.tieItem(p, finderOf(p), 'j', 'car', 3);
  p = ties.hide(p, finderOf(p), 'c', car, 120, 'f');
  return ties.hold(p, 'c', 'face', files.get('v')!);
};

test('copies bring what they follow into another project', () => {
  const p = everything();
  const copied = copyItems(p, new Set(['c', 'n', 'j']));
  const empty = project({ clips: [], titles: [], shapes: [], adjustments: [], things: undefined });
  const { project: q, ids } = pasteItems(empty, copied, 0, MODE);
  assert.deepEqual(q.things!.map((t) => t.id).sort(), ['car', 'face']);
  const [c, n, j] = [q.clips[0].id, q.titles[0].id, q.adjustments![0].id];
  assert.ok(ids.includes(c) && ids.includes(n) && ids.includes(j));
  for (const time of [2, 6]) {
    near(pose(q, n, time), pose(p, 'n', time), 1e-9, 'title');
    near(region(q, j, time), region(p, 'j', time), 1e-9, 'adjustment');
    near(area(q, c, time), area(p, 'c', time), 1e-9, 'hidden');
    near(crop(q, c, time), crop(p, 'c', time), 1e-9, 'camera');
  }
  // A thing that is known already is not brought twice, and stays as it is here.
  const again = pasteItems({ ...q, things: q.things!.map((t) => ({ ...t, name: 'Mine' })) }, copied, 20, MODE).project;
  assert.deepEqual(again.things!.map((t) => t.name), ['Mine', 'Mine']);
  assert.ok(!('things' in copyItems(p, new Set(['s']))[0]));
});

test('a copied look only follows things in clips of the same file', () => {
  const p = { ...everything(), overlays: [clip({ id: 'same', start: 0, in: 3, out: 8, lane: 5 } as Partial<Clip>), clip({ id: 'other', start: 0, in: 3, out: 8, mediaId: 'w', lane: 6 } as Partial<Clip>)] };
  const [from] = copyItems(p, new Set(['c']));
  const q = pasteStyle(p, from, new Set(['same', 'other']));
  const [same, other] = q.overlays!;
  assert.equal(same.hold!.thing, 'face');
  assert.equal(same.effects![0].follow!.thing, 'car');
  assert.ok(!other.hold && !other.effects![0].follow && other.effects![0].area, 'the area stays, but follows nothing');
  assert.ok(!('hold' in other));
});

test('a frozen picture looks like the moment it was made of', () => {
  const p = everything();
  const finder = finderOf(p);
  const c = finder.clip('c')!;
  const time = 4.2;
  const { frame } = shotAt(c, time);
  let n = 0;
  const { project: q, item } = ties.stilled(p, finder, { ...p.clips[0], steady: undefined }, frame, 'still', (first) => `${first}${++n}`);
  assert.ok(!item.hold);
  near(Object.values(item.crop!), Object.values(finder.crop(c, frame)), 1e-9, 'the same part');
  const thing = ties.thingIn(q, item.effects![0].follow!.thing)!;
  assert.equal(thing.mediaId, 'still');
  assert.equal(thing.path.length, 5);
  // The still picture was stabilised before it was saved, so the thing is where it was seen, not where it is in the file.
  const whole = finder.whole(c, 'car', frame)!;
  near([thing.path[1], thing.path[2]], [whole.x, whole.y], 1e-4, 'the place');
  assert.ok(Math.hypot(whole.x - thingAt(car.path, frame).x, whole.y - thingAt(car.path, frame).y) > 1e-3);
  const frozen: Project = { ...q, clips: [{ ...item, id: 'z', mediaId: 'still', start: 0, in: 0, out: 3 }] };
  near(area(frozen, 'z', 1), area(p, 'c', time), 2e-4, 'the hidden place');
  // Without anything that follows there is nothing to do.
  const plain = clip({ id: 'c' });
  assert.equal(ties.stilled(p, finder, plain, frame, 'still', String).item, plain);
});

test('removing a thing leaves everything where it is seen', () => {
  const p = everything();
  const time = 6;
  const q = ties.removeThing(ties.removeThing(p, finderOf(p), 'face', time), finderOf(p), 'car', time);
  assert.deepEqual(q.things, []);
  assert.ok(![...q.clips, ...q.titles, ...q.adjustments!].some((x) => JSON.stringify(x).includes('"thing"')));
  near(pose(q, 'n', time), pose(p, 'n', time), 2e-4, 'title');
  near(region(q, 'j', time), region(p, 'j', time), 2e-4, 'adjustment');
  near(crop(q, 'c', time), crop(p, 'c', time), 2e-4, 'camera');
  near(area(q, 'c', time), area(p, 'c', time), 1e-3, 'hidden');
});

// ---- which pictures the server has to look at -----------------------------------------------------------------------

test('only the pictures that are needed are searched', () => {
  // One shot in three parts, and another part of the file far away.
  const parts = [clip({ id: 'a', start: 0, in: 1, out: 3 }), clip({ id: 'b', start: 2, in: 4, out: 6 }), clip({ id: 'c', start: 4, in: 19, out: 20 })];
  const p = project({ clips: parts, titles: [title({ start: 0, end: 1 })], adjustments: [], shapes: [] });
  const finder = finderOf(p);
  assert.deepEqual(ties.sameShot(finder, finder.clip('a')!, 45).map((c) => c.item.id), ['a', 'b']);
  assert.deepEqual(ties.shotAround([[0, 90], [120, 180], [570, 599]], 45, 30), [0, 180]);
  assert.deepEqual(ties.shotAround([[570, 599]], 45, 30), [45, 45]);
  assert.deepEqual(ties.neededFor(p, finder, face), []);
  const tied = ties.tieItem(p, finder, 'n', 'face', 0.5);
  const spans = ties.neededFor(tied, finderOf(tied), face);
  assert.equal(spans.length, 3, 'a title may be moved to another moment later on');
  const hidden = ties.hide(p, finder, 'b', face, 150, 'f');
  const [[from, to], ...rest] = ties.neededFor(hidden, finderOf(hidden), face);
  assert.equal(rest.length, 0);
  assert.ok(from <= 120 && from >= 60 && to >= 179 && to <= 240, `${from} to ${to}`);
  // Where a picture of the file is seen.
  assert.ok(Math.abs(ties.timeOf(finder, 'v', 150, 0)! - 3) < 0.04);
  assert.equal(ties.timeOf(finder, 'v', 100, 0), null);
  const back = finderOf(project({ clips: [clip({ in: 0, out: 10, reverse: true })] }));
  assert.ok(Math.abs(ties.timeOf(back, 'v', 60, 0)! - 8) < 0.04);
});

test('a box drawn in the finished picture is found in the file', () => {
  for (const more of [{}, { crop: { l: 0.2, t: 0.1, r: 0.1, b: 0.1 }, scale: 1.5 }, { flipX: true, rotation: 90 }, { steady: 0.5 }] as Partial<Clip>[]) {
    const p = project({ clips: [clip(more)] });
    const finder = finderOf(p);
    const c = finder.clip('c')!;
    const s = finder.seat('face', 3)!;
    // The box around the face as it is seen, in parts of the picture.
    const [w, h] = [(s.size * Math.sqrt(0.8) * 1920) / 1080, s.size / Math.sqrt(0.8)];
    const turnedOver = more.rotation === 90;
    const mark = ties.markIn(finder, c, 3, { x: s.x, y: s.y, w: turnedOver ? (h * 1920) / 1080 : w, h: turnedOver ? (w * 1080) / 1920 : h });
    const own = thingAt(face.path, mark.frame);
    const size = Math.sqrt(mark.w * 1280 * mark.h * 720) / 720;
    near([mark.x, mark.y], [own.x, own.y], 1e-6, JSON.stringify(more));
    assert.ok(Math.abs(size / own.size - 1) < 0.03, `${JSON.stringify(more)}: ${size} instead of ${own.size}`);
    if (!more.steady) assert.ok(Math.abs((mark.w * 1280) / (mark.h * 720) / 0.8 - 1) < 0.03, 'the shape');
  }
});
