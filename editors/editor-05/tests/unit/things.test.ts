import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cleanProject } from '../../shared/model/schema.ts';
import type { Clip, MediaItem, Project, Thing, Title } from '../../shared/model/types.ts';
import { Finder, holdReach, ROW, thingAt, tied, tiedMask, untied, untiedMask, type Corrections, type Tie } from '../../shared/render/follow.ts';
import { shotAt } from '../../shared/render/plan.ts';
import { compileProject } from '../../shared/timeline/compile.ts';
import { amended, FOUND, pathOf, sizeOf, type Film, type Mark } from '../../web/src/edit/things.ts';

/** Following things: from the measurements to their way, and what is tied to them. */

const film: Film = { width: 1920, height: 1080, frames: 400, fps: 30 };
const mark: Mark = { frame: 100, x: 0.4, y: 0.5, w: 0.1, h: 0.2 };
let seed = 7;
const noise = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed / 0x7fffffff - 0.5) * 2; };

interface At { x: number; y: number; size: number; turn: number; seen?: boolean }
/** An answer of the server for a way that is known. */
const answer = (way: (frame: number) => At, step: 1 | -1, count: number, jitter = 0): Float32Array => {
  const zero = way(mark.frame);
  const rows = new Float32Array(count * FOUND);
  for (let i = 0; i < count; i++) {
    const { x, y, size, turn, seen = true } = way(mark.frame + i * step);
    const j = () => (i === 0 ? 0 : noise() * jitter);
    rows.set([x + j() / (16 / 9), y + j(), (size / zero.size) * (1 + j()), turn - zero.turn, seen ? 0.8 : 0], i * FOUND);
  }
  return rows;
};
const root = sizeOf(mark, film);
const worst = (path: number[], way: (f: number) => At, from: number, to: number): { place: number; size: number; turn: number } => {
  const most = { place: 0, size: 0, turn: 0 };
  for (let f = from; f <= to; f++) {
    const [is, should] = [thingAt(path, f), way(f)];
    most.place = Math.max(most.place, Math.hypot((is.x - should.x) * (16 / 9), is.y - should.y));
    most.size = Math.max(most.size, Math.abs(Math.log(is.size / root / should.size)));
    most.turn = Math.max(most.turn, Math.abs(is.turn - (should.turn * 180) / Math.PI));
  }
  return most;
};

describe('the way of a thing', () => {
  const curve = (f: number): At => { const t = (f - mark.frame) / 30; return { x: 0.4 + 0.12 * Math.sin(t * 1.3), y: 0.5 + 0.1 * (1 - Math.cos(t * 0.9)), size: Math.exp(0.08 * t), turn: 0.1 * Math.sin(t) }; };

  test('goes through what was found, without its trembling, in few rows', () => {
    const path = pathOf(mark, film, answer(curve, -1, 61, 0.0006), answer(curve, 1, 121, 0.0006));
    assert.equal(path[0], 40);
    assert.equal(path[path.length - ROW], 220);
    const off = worst(path, curve, 42, 218);
    assert.ok(off.place < 0.0014 && off.size < 0.008 && off.turn < 0.5, JSON.stringify(off));
    assert.ok(path.length / ROW < 90, `${path.length / ROW} rows for 181 pictures`);
    // The trembling is what one sees most in a title that is tied to it.
    const jumps = (at: (f: number) => number) => { let sum = 0; for (let f = 60; f < 200; f++) sum += Math.abs(at(f + 1) - 2 * at(f) + at(f - 1)); return sum / 140; };
    const still = pathOf(mark, film, answer(() => curve(100), -1, 61, 0.0006), answer(() => curve(100), 1, 121, 0.0006));
    assert.ok(jumps((f) => thingAt(still, f).y) < 0.00012, `trembles by ${jumps((f) => thingAt(still, f).y)}`);
  });

  test('fills in where it was hidden, and ends where it was lost', () => {
    const line = (f: number): At => ({ x: 0.4 + (f - 100) * 0.002, y: 0.5, size: 1, turn: 0, seen: !(f > 120 && f < 140) && f < 200 });
    const path = pathOf(mark, film, answer(line, -1, 1), answer(line, 1, 150));
    assert.equal(path[0], 100);
    assert.equal(path[path.length - ROW], 199);
    assert.ok(worst(path, line, 100, 199).place < 0.0006);
    assert.ok(path.length / ROW <= 4);
  });

  test('goes on out of the picture when it leaves', () => {
    // Its middle crosses the border at picture 160. From there on the server cannot see enough of it.
    const out = (f: number): At => ({ x: 0.4 + (f - 100) * 0.01, y: 0.5, size: 1, turn: 0, seen: f <= 160 });
    const path = pathOf(mark, film, answer(out, -1, 1), answer(out, 1, 90));
    const last = thingAt(path, 1000);
    assert.ok(last.x - mark.w / 2 >= 1 && last.x - mark.w / 2 < 1.02, `ends at ${last.x}`);
    assert.ok(worst(path, out, 100, 164).place < 0.002);
    // What ends in the middle of the picture just stays.
    const stays = (f: number): At => ({ ...out(f), x: 0.4 + (f - 100) * 0.005, seen: f <= 160 });
    assert.equal(pathOf(mark, film, answer(stays, -1, 1), answer(stays, 1, 90)).at(-ROW), 160);
  });
});

describe('marking something again', () => {
  const truth = (f: number): At => ({ x: 0.3 + f * 0.001, y: 0.5 + 0.05 * Math.sin(f / 30), size: 1, turn: 0 });
  /** From this picture on it took something else for the thing. */
  const lost = (from: number) => (f: number): At => (f < from ? truth(f) : { ...truth(from), x: truth(from).x - (f - from) * 0.003 });
  const pathFrom = (way: (f: number) => At, from: number, to: number, size = root): number[] => {
    const path: number[] = [];
    for (let f = from; f <= to; f++) { const { x, y, turn } = way(f); path.push(f, x, y, size, turn); }
    return path;
  };
  const smoothly = (path: number[]): void => {
    for (let f = path[0] + 1; f <= path[path.length - ROW]; f++) {
      const [a, b] = [thingAt(path, f - 1), thingAt(path, f)];
      assert.ok(Math.hypot((b.x - a.x) * 1.78, b.y - a.y) < 0.05 && Math.abs(Math.log(b.size / a.size)) < 0.05, `jumps at ${f}`);
    }
  };

  test('repairs the way from there, and up to the picture that was marked before', () => {
    const thing: Thing = { id: 't', mediaId: 'v', path: pathFrom(lost(150), 0, 300), marks: [100] };
    const fixed = amended(thing, 200, pathFrom(truth, 0, 300), film);
    assert.deepEqual(fixed.marks, [100, 200]);
    assert.ok(worst(fixed.path, truth, 0, 300).place < 0.001);
    smoothly(fixed.path);
  });

  test('changes over in between when the new way does not reach the old mark', () => {
    // Going back from 200 it is lost at 140. Going on from 100 it went wrong at 150.
    const thing: Thing = { id: 't', mediaId: 'v', path: pathFrom(lost(150), 0, 300), marks: [100] };
    const fixed = amended(thing, 200, pathFrom(truth, 140, 300), film);
    assert.ok(worst(fixed.path, truth, 0, 300).place < 0.006, JSON.stringify(worst(fixed.path, truth, 0, 300)));
    smoothly(fixed.path);
  });

  test('leaves what is right between two other marks alone', () => {
    const wrong = (f: number): At => (f > 120 && f < 180 ? { ...truth(f), y: 0.2 } : truth(f));
    const thing: Thing = { id: 't', mediaId: 'v', path: pathFrom(wrong, 0, 300), marks: [100, 200] };
    const other = (f: number): At => (f < 90 || f > 210 ? { ...truth(f), y: 0.9 } : truth(f));
    const fixed = amended(thing, 150, pathFrom(other, 50, 260), film);
    assert.deepEqual(fixed.marks, [100, 150, 200]);
    assert.ok(worst(fixed.path, truth, 0, 300).place < 0.001);
    smoothly(fixed.path);
  });

  test('spreads the difference when it is drawn larger, and keeps the turn', () => {
    const turning = (f: number): At => ({ ...truth(f), turn: f });
    const thing: Thing = { id: 't', mediaId: 'v', path: pathFrom(turning, 0, 300), marks: [100] };
    const fixed = amended(thing, 200, pathFrom((f) => ({ ...turning(f), turn: f - 200 }), 0, 300, root * 1.3), film);
    assert.ok(Math.abs(thingAt(fixed.path, 100).size / root - 1) < 0.002 && Math.abs(thingAt(fixed.path, 200).size / root - 1.3) < 0.002);
    assert.ok(Math.abs(thingAt(fixed.path, 150).size / root - Math.sqrt(1.3)) < 0.01);
    for (const f of [0, 100, 150, 200, 300]) assert.ok(Math.abs(thingAt(fixed.path, f).turn - f) < 0.5, `${f}: ${thingAt(fixed.path, f).turn}`);
    smoothly(fixed.path);
  });

  test('a new part is added where nothing was known', () => {
    const thing: Thing = { id: 't', mediaId: 'v', path: pathFrom(truth, 50, 150), marks: [100] };
    const fixed = amended(thing, 150, pathFrom(truth, 150, 280), film);
    assert.deepEqual([fixed.path[0], fixed.path.at(-ROW)], [50, 280]);
    assert.ok(worst(fixed.path, truth, 50, 280).place < 0.001);
  });
});

// ---- where things are in the finished picture ---------------------------------------------------------

const video: MediaItem = { id: 'v', name: 'v', type: 'video', duration: 20, width: 1280, height: 720, hasAudio: false, details: { size: 1, createdAt: 0, fpsNum: 30, fpsDen: 1, frames: 600 } };
const way = Array.from({ length: 61 }, (_, i) => [i * 10, 0.5 + 0.3 * Math.sin(i / 3), 0.5 + 0.25 * Math.cos(i / 4), 0.2 + 0.05 * Math.sin(i / 5), i * 2]).flat();
const thing: Thing = { id: 't', mediaId: 'v', path: way, ratio: 1 };
const clip = (more: Partial<Clip> = {}): Clip => ({ id: 'c', mediaId: 'v', start: 0, in: 2, out: 12, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const project = (clips: Clip[], more: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'P', width: 1080, height: 1920, fps: 30, clips, audio: [], titles: [], things: [thing], ...more });
const shaken: Corrections = (c, f) => (c.item.steady ? { warp: [0.9, 0.02, -0.01, 0.92], drift: [0.01 * Math.sin(f), 0.02], zoom: 1.1 } : null);
const finderOf = (p: Project): Finder => new Finder(compileProject(p, () => video), p.width, p.height, shaken);

test('what is seen can be led back to its own place', () => {
  const tie: Tie = { from: [0.3, 0.4], to: [0.7, 0.2], scale: 1.7, turn: 33 };
  const [x, y] = tied(tie, 0.45, 0.1, 16 / 9);
  const back = untied(tie, x, y, 16 / 9);
  assert.ok(Math.hypot(back[0] - 0.45, back[1] - 0.1) < 1e-12);
  const area = { shape: 'ellipse' as const, x: 0.2, y: 0.3, w: 0.1, h: 0.2, rotation: 5, feather: 0.1, radius: 0 };
  const own = untiedMask(tie, tiedMask(tie, area, 2), 2);
  for (const key of ['x', 'y', 'w', 'h', 'rotation', 'feather'] as const) assert.ok(Math.abs(own[key]! - area[key]) < 1e-12, key);
  assert.equal(tiedMask(null, area, 2), area);
});

test('a place in the finished picture is found in the file, whatever was done to the clip', () => {
  const kinds: Partial<Clip>[] = [{}, { fit: 'fill' }, { crop: { l: 0.1, t: 0.05, r: 0.3, b: 0.2 }, scale: 1.4, x: 0.3 }, { flipX: true, rotation: 25 }, { flipY: true, fit: 'stretch' }, { steady: 0.5, rotation: -90 }, { speed: 2, reverse: true }, { hold: { thing: 't' }, crop: { l: 0.3, t: 0, r: 0.3, b: 0 }, flipX: true, steady: 0.3 }];
  for (const kind of kinds) {
    const finder = finderOf(project([clip(kind)]));
    for (const time of [0.2, 1.7, 4]) {
      const shot = shotAt(finder.clip('c')!, time);
      const seat = finder.seat('t', time)!;
      const [x, y] = finder.lookup(shot, time, seat.x, seat.y);
      const own = thingAt(way, shot.frame);
      assert.ok(Math.hypot(x - own.x, y - own.y) < 1e-9, `${JSON.stringify(kind)} at ${time}`);
    }
  }
});

test('something tied to a thing goes along with it over a cut, a change of speed and a new size', () => {
  const title = (more: Partial<Title>): Title => ({ id: 'n', text: 'Hi', start: 0, end: 20, x: 0.4, y: 0.3, size: 0.1, color: '#ffffff', ...more });
  const before = finderOf(project([clip()]));
  const at = before.seat('t', 1)!;
  const follow = { thing: 't', at: [at.x, at.y, at.size, at.turn] as [number, number, number, number] };
  // At the moment it was tied, nothing changes.
  const same = before.pose(title({ follow: { ...follow, grow: true, turn: true } }), 1, 1).pose;
  assert.ok(Math.hypot(same.x - 0.4, same.y - 0.3) < 1e-9 && Math.abs(same.scale - 1) < 1e-9 && Math.abs(same.rotation) < 1e-9);
  // Cut into two, the second part twice as fast and enlarged.
  const parts = project([clip({ out: 6 }), clip({ id: 'd', start: 4, in: 6, speed: 2, scale: 2 })]);
  const finder = finderOf(parts);
  for (const [time, zoom] of [[2, 1], [3.9, 1], [4.1, 2], [6, 2]]) {
    const seat = finder.seat('t', time)!;
    const { pose, tie } = finder.pose(title({ follow: { ...follow, grow: true } }), time, time);
    assert.ok(Math.abs(pose.scale - seat.size / at.size) < 1e-9 && Math.abs(pose.x - seat.x - ((0.4 - at.x) * seat.size) / at.size) < 1e-9);
    const own = thingAt(way, shotAt(finder.clip(time < 4 ? 'c' : 'd')!, time).frame);
    assert.ok(Math.abs(seat.size / ((own.size * 720 * (1080 / 1280) * zoom) / 1920) - 1) < 1e-9);
    assert.ok(tie);
  }
  // Where no clip with the thing is, it waits at the nearest place.
  assert.deepEqual(finder.seat('t', 30), finder.seat('t', 7 - 1e-4));
});

test('a held thing stays in its place, calmly, and a cut does not change that', () => {
  const held = clip({ crop: { l: 0.34, t: 0, r: 0.34, b: 0 }, hold: { thing: 't', calm: 0.3 } });
  const whole = finderOf(project([held]));
  const { frames } = compileProject(project([held]), () => video);
  let last: number | null = null;
  for (let f = 0; f < frames; f += 5) {
    const shot = shotAt(whole.clip('c')!, f / 30);
    const crop = whole.crop(whole.clip('c')!, shot.frame);
    assert.ok(crop.l >= 0 && crop.r >= 0 && Math.abs(crop.l + crop.r - 0.68) < 1e-9);
    const seat = whole.seatIn(whole.clip('c')!, 't', shot.frame)!;
    // At the border of the file there is nothing left to move to.
    if (crop.l > 0.001 && crop.r > 0.001) assert.ok(Math.abs(seat.x - 0.5) < 0.2, `${f}: ${seat.x}`);
    if (last !== null) assert.ok(Math.abs(crop.l - last) < 0.05);
    last = crop.l;
  }
  const cut = finderOf(project([{ ...held, out: 6 }, { ...held, id: 'd', start: 4, in: 6 }]));
  for (const time of [3.9, 4, 4.03, 5]) {
    const [a, b] = [whole.crop(whole.clip('c')!, shotAt(whole.clip('c')!, time).frame), cut.crop(cut.clip(time < 4 ? 'c' : 'd')!, shotAt(cut.clip(time < 4 ? 'c' : 'd')!, time).frame)];
    assert.deepEqual(a, b);
  }
  assert.ok(holdReach(held, video) > 10 && holdReach(clip(), video) === 0);
});

test('useless values for things are left out, the rest of the project stays', () => {
  const messy = project(
    [clip({ id: 'a', hold: { thing: 'ok', x: 0.4 } }), clip({ id: 'b', start: 10, hold: { thing: 5 } as never, follow: { thing: 'ok', at: [0, 0, 0, 0] } })],
    { things: [{ id: 'ok', mediaId: 'v', path: [0, 0.5, 0.5, 0.1, 0] }, { id: 'short', mediaId: 'v', path: [1, 2, 3] }, { id: 'order', mediaId: 'v', path: [5, 0, 0, 1, 0, 4, 0, 0, 1, 0] }, { id: 'nan', mediaId: 'v', path: [0, NaN, 0, 1, 0] }, { id: 'where', path: [0, 0.5, 0.5, 0.1, 0] }] as Thing[] },
  );
  const { clips: [a, b], things } = cleanProject(messy);
  assert.deepEqual(things!.map((t) => t.id), ['ok']);
  assert.deepEqual(a.hold, { thing: 'ok', x: 0.4 });
  assert.ok(!('hold' in b) && !('follow' in b));
});
