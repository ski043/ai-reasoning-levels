import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Adjustment, Clip, MediaItem, Project, Thing, Title, Zoom } from '../../shared/model/types.ts';
import { checkProject } from '../../shared/model/schema.ts';
import { between, Finder, inside, tied, untied, type Tie, type View } from '../../shared/render/follow.ts';
import { shotAt } from '../../shared/render/plan.ts';
import { compileProject } from '../../shared/timeline/compile.ts';
import { stretchesOf } from '../../server/exports/pictures.ts';
import { entryOf } from '../../web/src/edit/model.ts';
import { insertLane } from '../../web/src/edit/ops.ts';
import * as ties from '../../web/src/edit/ties.ts';
import { zoomOn, type Seen } from '../../web/src/edit/zoom.ts';

/** The camera, and how zooms are put on the timeline. */

const file = (id: string, more: Partial<MediaItem> = {}): MediaItem => ({ id, name: id, type: 'video', duration: 60, width: 1920, height: 1080, hasAudio: false, details: { size: 1, createdAt: 0, fpsNum: 30, fpsDen: 1, frames: 1800 }, ...more });
const files = new Map([file('v'), file('w'), file('big', { width: 3840, height: 2160 })].map((m) => [m.id, m]));
const clip = (id: string, start: number, length: number, more: Partial<Clip> = {}): Clip => ({ id, mediaId: 'v', start, in: 0, out: length, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const title = (id: string, start: number, end: number, lane: number, more: Partial<Title> = {}): Title => ({ id, text: id, start, end, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', lane, ...more });
const zoom = (id: string, start: number, end: number, view: Zoom, more: Partial<Adjustment> = {}): Adjustment => ({ id, start, end, lane: 1, fadeIn: 1, fadeOut: 1, zoom: view, ...more });
const project = (more: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'P', width: 1920, height: 1080, fps: 30, clips: [clip('c', 0, 30)], audio: [], titles: [], ...more });
const finderOf = (p: Project): Finder => new Finder(compileProject(p, (id) => files.get(id)), p.width, p.height, () => null);
const near = (a: readonly number[], b: readonly number[], within = 1e-6, what = ''): void => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= within, `${what}: ${a.map((v) => v.toFixed(4))} is not ${b.map((v) => v.toFixed(4))}`));
const ASPECT = 16 / 9;

/** What is in the middle of the picture, and how much larger it is. */
function seen(tie: Tie | null): number[] {
  if (!tie) return [0.5, 0.5, 1];
  const [x, y] = untied(tie, 0.5, 0.5, ASPECT);
  return [x, y, tie.scale];
}
const view = (p: Project, time: number, level = -1): number[] => seen(finderOf(p).camera(level, time));

describe('the camera', () => {
  const [a, b]: View[] = [{ x: 0.3, y: 0.4, by: 2 }, { x: 0.7, y: 0.6, by: 5 }];

  test('goes from view to view on a straight line and at an even pace', () => {
    assert.deepEqual([between(a, b, 0), between(a, b, 1)], [a, b]);
    const steps = Array.from({ length: 11 }, (_, i) => between(a, b, i / 10));
    for (let i = 1; i < 11; i++) {
      assert.ok(Math.abs(steps[i].by / steps[i - 1].by - 2.5 ** 0.1) < 1e-9);
      assert.ok(Math.abs((steps[i].y - 0.4) / (steps[i].x - 0.3) - 0.5) < 1e-9);
      assert.ok(steps[i].x > steps[i - 1].x);
    }
    // The point of the first view that lies on the line keeps its way through the picture: it leaves at an even rate.
    const same = between({ ...a, by: 3 }, { ...b, by: 3 }, 0.25);
    near([same.x, same.y, same.by], [0.4, 0.45, 3]);
  });

  test('never shows anything outside the picture', () => {
    near(Object.values(inside({ x: 0, y: 1, by: 4 })), [0.125, 0.875, 4]);
    near(Object.values(inside({ x: 0.1, y: 0.9, by: 0.5 })), [0.5, 0.5, 1]);
    for (let i = 0; i <= 20; i++) {
      const v = between({ x: 0.5, y: 0.5, by: 1 }, inside({ x: 0, y: 1, by: 6 }), i / 20);
      near(Object.values(v), Object.values(inside(v)), 1e-9);
    }
  });

  test('comes closer, stays and goes back', () => {
    const p = project({ adjustments: [zoom('z', 5, 15, a)] });
    for (const t of [0, 4.9, 5, 15, 20]) near(view(p, t), [0.5, 0.5, 1], 1e-6, `at ${t}`);
    for (const t of [6, 10, 14]) near(view(p, t), [0.3, 0.4, 2], 1e-6, `at ${t}`);
    const [x, , by] = view(p, 5.5);
    assert.ok(by > 1.3 && by < 1.5 && x < 0.5 && x > 0.3);
    near(view(p, 5.5), view(p, 14.5), 1e-6, 'the same way back');
    // Nothing jumps from one picture to the next.
    for (let f = 5 * 30; f < 15 * 30; f++) assert.ok(Math.abs(view(p, f / 30)[2] - view(p, (f + 1) / 30)[2]) < 0.09, `picture ${f}`);
    // Without times it is close at once.
    const cut = project({ adjustments: [zoom('z', 5, 15, a, { fadeIn: 0, fadeOut: 0 })] });
    near(view(cut, 5), [0.3, 0.4, 2]);
    near(view(cut, 15 - 1 / 30), [0.3, 0.4, 2]);
    near(view(cut, 15), [0.5, 0.5, 1]);
  });

  test('goes straight on to a zoom that touches', () => {
    const p = project({ adjustments: [zoom('z', 5, 10, a), zoom('y', 10, 15, b)] });
    near(view(p, 9.99), [0.3, 0.4, 2]);
    near(view(p, 10), [0.3, 0.4, 2]);
    near(view(p, 11), [0.7, 0.6, 5]);
    for (let t = 6; t < 14; t += 1 / 30) assert.ok(view(p, t)[2] > 1.99);
    // With a gap, or on another track, each goes its own way.
    near(view(project({ adjustments: [zoom('z', 5, 10, a), zoom('y', 10.1, 15, b)] }), 10.05), [0.5, 0.5, 1]);
    near(view(project({ adjustments: [zoom('z', 5, 10, a), zoom('y', 10, 15, b, { lane: 2 })] }), 10), [0.5, 0.5, 1]);
  });

  test('begins with the whole picture after a change of scene', () => {
    const touching = [zoom('z', 5, 10, a, { fadeOut: 0 }), zoom('y', 10, 15, b)];
    near(view(project({ clips: [clip('c', 0, 10), clip('d', 10, 20, { mediaId: 'w' })], adjustments: touching }), 10), [0.5, 0.5, 1]);
    // But not after a pause was cut out.
    near(view(project({ clips: [clip('c', 0, 10), clip('d', 10, 20, { in: 12, out: 32 })], adjustments: touching }), 10), [0.3, 0.4, 2]);
  });

  test('stays with its clip in a transition', () => {
    const clips = [clip('c', 0, 10), clip('d', 10, 20, { mediaId: 'w', transition: { type: 'dissolve', duration: 2 } })];
    const until = finderOf(project({ clips, adjustments: [zoom('z', 5, 10, a, { fadeOut: 0 })] }));
    const from = finderOf(project({ clips, adjustments: [zoom('z', 10, 15, a, { fadeIn: 0 })] }));
    for (const t of [9.1, 9.9, 10, 10.5, 10.9]) {
      const close = (finder: Finder, id: string) => finder.place(shotAt(finder.clip(id)!, t), t).zoom;
      assert.deepEqual([close(until, 'c'), close(until, 'd')], [2, 1], `until the cut, at ${t}`);
      assert.deepEqual([close(from, 'c'), close(from, 'd')], [1, 2], `from the cut on, at ${t}`);
    }
  });

  test('only moves what lies beneath it', () => {
    const p = project({ titles: [title('below', 0, 20, 1, { x: 0.4, y: 0.4 }), title('above', 0, 20, 3, { x: 0.4, y: 0.4 })], adjustments: [zoom('z', 5, 15, a, { lane: 2 })] });
    const finder = finderOf(p);
    const pose = (id: string) => { const { pose: { x, y, scale }, zoom: by } = finder.pose(entryOf(p, id)!.item as Title, 5, 10, finder.levelOf(id)); return [x, y, scale, by]; };
    near(pose('below'), [0.7, 0.5, 2, 2]);
    near(pose('above'), [0.4, 0.4, 1, 1]);
    assert.equal(finder.levelOf('c'), -1);
    assert.equal(finder.camera(Infinity, 10), null);
    // Zooms on several tracks add up.
    const both = project({ adjustments: [zoom('z', 5, 15, { x: 0.25, y: 0.25, by: 2 }), zoom('y', 5, 15, { x: 0.75, y: 0.75, by: 2 }, { lane: 2 })] });
    near(view(both, 10), [0.375, 0.375, 4]);
  });

  test('can be held flat to choose its part, and the chosen part comes back', () => {
    const p = project({ adjustments: [zoom('z', 5, 15, { x: 0.25, y: 0.3, by: 2 }), zoom('y', 5, 15, { x: 0.6, y: 0.7, by: 3 }, { lane: 2 })] });
    const finder = finderOf(p);
    finder.flat = '*';
    assert.equal(finder.camera(-1, 10), null);
    // What lies beneath one that is chosen stays as it is.
    finder.flat = 'y';
    near(seen(finder.camera(-1, 10)), [0.25, 0.3, 2]);
    finder.flat = 'z';
    assert.equal(finder.camera(-1, 10), null);
    const { x, y, size, tie } = finder.frame('z', 10)!;
    near([x, y, size], [0.25, 0.3, 0.5]);
    assert.equal(tie, null);
    for (const [id, time] of [['c', 10], ['z', 4], ['z', 15]] as const) assert.equal(finder.frame(id, time), null);
  });

  test('moves with keyframes', () => {
    const p = project({ adjustments: [zoom('z', 5, 15, a, { keys: { 'zoom:x': [{ t: 2, v: 0.3 }, { t: 6, v: 0.7 }], 'zoom:by': [{ t: 2, v: 2 }, { t: 6, v: 4 }] } })] });
    near(view(p, 7), [0.3, 0.4, 2]);
    near(view(p, 9), [0.5, 0.4, 3]);
    near(view(p, 13), [0.7, 0.4, 4]);
    assert.equal(checkProject(p, (id) => files.get(id)), null);
  });
});

describe('a camera that follows', () => {
  const path = Array.from({ length: 181 }, (_, i) => [i * 10, 0.5 + 0.3 * Math.sin(i / 9), 0.5 + 0.2 * Math.cos(i / 7), 0.2 + 0.05 * Math.sin(i / 11), 0]).flat();
  const face: Thing = { id: 'face', mediaId: 'v', name: 'Face', path, marks: [30], ratio: 1 };
  const p = project({ things: [face], adjustments: [zoom('z', 5, 25, { x: 0.2, y: 0.2, by: 3 })], titles: [title('n', 5, 25, 2)] });

  test('looks at the thing all the time, and calmly', () => {
    const q = ties.tieItem(p, finderOf(p), 'z', 'face', 10);
    const { follow, zoom: { by } = {} } = q.adjustments![0] as Adjustment;
    assert.deepEqual([follow!.thing, follow!.grow, by], ['face', undefined, 3]);
    let last: number[] | null = null;
    for (let t = 6.5; t < 23; t += 1 / 30) {
      const { x, y } = finderOf(q).seat('face', t)!;
      // It stays near the middle, although the camera is slower.
      assert.ok(Math.abs(x - 0.5) < 0.15 && Math.abs(y - 0.5) < 0.15, `at ${t}: ${x}, ${y}`);
      const now = view(q, t);
      if (last) assert.ok(Math.hypot(now[0] - last[0], now[1] - last[1]) < 0.02);
      last = now;
    }
  });

  test('does not jump when it starts to follow something else, or stops', () => {
    const q = ties.tieItem(p, finderOf(p), 'z', 'face', 10);
    const free = ties.freeItem(q, finderOf(q), 'z', 12);
    assert.equal((free.adjustments![0] as Adjustment).follow, undefined);
    near(view(free, 12), view(q, 12), 2e-4);
    // Growing with the thing starts from what is seen now.
    const grown = ties.tieItem(q, finderOf(q), 'z', 'face', 12, { grow: true });
    near(view(grown, 12), view(q, 12), 2e-4);
    assert.ok(Math.abs(view(grown, 20)[2] - 3) > 0.05);
  });

  test('titles above it go along with what is seen', () => {
    const [, title0] = [0, ties.tieItem(p, finderOf(p), 'n', 'face', 10)];
    const finder = finderOf(title0);
    const item = title0.titles[0];
    for (const t of [7, 12, 18]) {
      const seat = finder.seat('face', t, finder.levelOf('n'))!;
      const { pose } = finder.pose(item, t - 5, t, finder.levelOf('n'));
      near([pose.x - seat.x, pose.y - seat.y], [0.5 - item.follow!.at[0], 0.5 - item.follow!.at[1]], 1e-6);
      near([seat.x, seat.y], tied(finder.camera(-1, t), finder.seat('face', t, 0)!.x, finder.seat('face', t, 0)!.y, ASPECT), 1e-6);
    }
  });
});

describe('zooming in', () => {
  const at = (p: Project, id: string) => { const z = (p.adjustments ?? []).find((j) => j.id === id)!; return [z.start, z.end, z.fadeIn, z.fadeOut, z.lane]; };
  const all = (p: Project) => [...p.adjustments!].sort((a, b) => a.start - b.start).map((z) => [z.start, z.end, z.zoom!.x]);
  const spot = { x: 0.3, y: 0.4 };

  test('is close when the playhead gets there', () => {
    const { project: p, ids: [id] } = zoomOn(project(), [], 10, { x: 0.3, y: 0.4, w: 0.25, h: 0.2 });
    assert.deepEqual(at(p, id), [9.3, 14, 0.7, 0.7, 1]);
    near(view(p, 10), [0.3, 0.4, 4], 1e-4);
    assert.equal(checkProject(p, (m) => files.get(m)), null);
    // A click is enough, also near the border.
    near(view(zoomOn(project(), [], 10, { x: 0.05, y: 1 }).project, 10), [0.25, 0.75, 2], 1e-4);
  });

  test('begins with the clip after a cut, and ends with it', () => {
    const p = project({ clips: [clip('a', 0, 10), clip('b', 10, 6, { mediaId: 'w' })] });
    const first = zoomOn(p, [], 10, spot);
    assert.deepEqual(at(first.project, first.ids[0]).slice(0, 4), [10, 14, 0, 0.7]);
    near(view(first.project, 10), [0.3, 0.4, 2], 1e-4);
    const soon = zoomOn(p, [], 10.4, spot);
    assert.deepEqual(at(soon.project, soon.ids[0]).slice(0, 3), [10, 14.4, 0.4]);
    const late = zoomOn(p, [], 7, spot);
    assert.deepEqual(at(late.project, late.ids[0]).slice(0, 4), [6.3, 10, 0.7, 0]);
  });

  test('goes on from a part that is shown already', () => {
    const one = zoomOn(project(), [], 10, spot).project;
    const two = zoomOn(one, [], 12, { x: 0.7, y: 0.6, w: 0.2, h: 0.2 });
    assert.deepEqual(all(two.project), [[9.3, 11.3, 0.3], [11.3, 16, 0.7]]);
    near(view(two.project, 12), [0.7, 0.6, 5], 1e-4);
    near(view(two.project, 11.3), [0.3, 0.4, 2], 1e-4);
    // Shortly after the first one has ended, or shortly before it begins.
    const three = zoomOn(one, [], 14.5, { x: 0.7, y: 0.6 }).project;
    assert.deepEqual(all(three), [[9.3, 13.8, 0.3], [13.8, 18.5, 0.7]]);
    const four = zoomOn(one, [], 5, { x: 0.7, y: 0.6 }).project;
    assert.deepEqual(all(four), [[4.3, 9.3, 0.7], [9.3, 14, 0.3]]);
    // Long after it, it is a zoom of its own.
    assert.deepEqual(all(zoomOn(one, [], 20, { x: 0.7, y: 0.6 }).project), [[9.3, 14, 0.3], [19.3, 24, 0.7]]);
    // All of them lie on the same track.
    for (const q of [two.project, three, four]) assert.deepEqual(new Set(q.adjustments!.map((z) => z.lane)), new Set([1]));
  });

  test('changes its mind right after it has begun', () => {
    const { project: p, ids } = zoomOn(project(), [], 10, spot);
    const again = zoomOn({ ...p, adjustments: p.adjustments!.map((z) => ({ ...z, keys: { 'zoom:x': [{ t: 0, v: 0.1 }] } })) }, [], 10.1, { x: 0.6, y: 0.6 });
    assert.deepEqual([again.ids, again.project.adjustments!.length, again.project.adjustments![0].keys], [ids, 1, undefined]);
    near(view(again.project, 10.1), [0.6, 0.6, 2], 1e-4);
  });

  test('takes along what belongs to the part, but nothing else', () => {
    const camera = { ...clip('cam', 0, 30, { mediaId: 'w' }), lane: 1 };
    const p = project({ overlays: [camera], titles: [title('arrow', 0, 30, 2), title('line', 0, 30, 3)] });
    const boxes: Seen[] = [{ id: 'cam', cx: 0.85, cy: 0.85, w: 0.2, h: 0.2 }, { id: 'arrow', cx: 0.32, cy: 0.42, w: 0.1, h: 0.05 }, { id: 'line', cx: 0.5, cy: 0.95, w: 0.8, h: 0.06 }];
    const lanes = (q: Project) => ['cam', 'arrow', 'line'].map((id) => entryOf(q, id)!.lane);
    const right = zoomOn(p, boxes, 10, { x: 0.3, y: 0.4, w: 0.3, h: 0.3 });
    assert.deepEqual([...lanes(right.project), at(right.project, right.ids[0])[4]], [1, 2, 4, 3]);
    // A part without the arrow leaves it where it is, and so does the picture of the camera.
    const left = zoomOn(p, boxes, 10, { x: 0.7, y: 0.3, w: 0.2, h: 0.2 });
    assert.deepEqual([...lanes(left.project), at(left.project, left.ids[0])[4]], [2, 3, 4, 1]);
    // Into the picture of the camera.
    const cam = zoomOn(p, boxes, 10, { x: 0.85, y: 0.85, w: 0.2, h: 0.2 });
    assert.deepEqual([...lanes(cam.project), at(cam.project, cam.ids[0])[4]], [1, 3, 4, 2]);
    // What hides something in the picture must not lose it.
    const hidden = { ...p, adjustments: [{ id: 'h', start: 0, end: 30, lane: 4, region: { shape: 'rect', x: 0.2, y: 0.2, w: 0.1, h: 0.1 } } as Adjustment] };
    const over = zoomOn(hidden, boxes, 10, { x: 0.7, y: 0.3, w: 0.2, h: 0.2 });
    assert.ok(at(over.project, over.ids[0])[4]! > entryOf(over.project, 'h')!.lane);
  });

  test('uses the track of other zooms only if it is free and high enough', () => {
    const p = zoomOn(project({ titles: [title('t', 20, 28, 1)] }), [], 10, spot).project;
    assert.deepEqual([entryOf(p, 't')!.lane, p.adjustments![0].lane], [1, 1]);
    const q = zoomOn(p, [{ id: 't', cx: 0.5, cy: 0.5, w: 0.9, h: 0.2 }], 24, spot);
    assert.equal(at(q.project, q.ids[0])[4], 2);
    assert.equal(checkProject(q.project, (m) => files.get(m)), null);
  });

  test('makes room between two tracks', () => {
    const p = insertLane(project({ titles: [title('a', 0, 5, 1), title('b', 0, 5, 2)], tracks: { v1: { locked: true }, v2: { hidden: true }, main: { muted: true } } }), 2);
    assert.deepEqual(p.titles.map((t) => t.lane), [1, 3]);
    assert.deepEqual(p.tracks, { v1: { locked: true }, v3: { hidden: true }, main: { muted: true } });
  });
});

test('the export reads a file at full size only where the camera is close', () => {
  const p = project({ clips: [clip('c', 0, 60, { mediaId: 'big' })], adjustments: [zoom('z', 20, 25, { x: 0.3, y: 0.3, by: 2 }), zoom('y', 40, 45, { x: 0.3, y: 0.3, by: 8 })] });
  const finder = finderOf(p);
  const list = stretchesOf(finder.clip('c')!, finder, 1920, 1080);
  assert.deepEqual(list.map((s) => [s.from, s.to, s.width]), [[0, 20, 1920], [20, 25, 3840], [25, 40, 1920], [40, 45, 3840], [45, 60, 1920]]);
  const [plain] = [finderOf(project())];
  assert.equal(stretchesOf(plain.clip('c')!, plain, 1920, 1080).length, 1);
});
