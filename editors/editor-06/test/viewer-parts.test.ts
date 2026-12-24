// The calculations of the viewer, without a browser.
import { beforeEach, describe, expect, it } from 'vitest';
import * as s from '../src/client/state/store';
import { setProps } from '../src/client/edit/ops';
import { moveBy, setBox, turnItem } from '../src/client/viewer/change';
import { insideFrame, moveArea, pullArea, WHOLE } from '../src/client/viewer/crop';
import { boundsOf, contains, pulledFactor, stretched, wrapAngle, type Box } from '../src/client/viewer/geometry';
import { parseRatio } from '../src/client/viewer/guides';
import { cursorFor, DIRECTION, handleAt, handlesOf } from '../src/client/viewer/handles';
import { placeBar } from '../src/client/viewer/place-bar';
import { forPicking, withoutLook } from '../src/client/viewer/plain';
import type { Seen } from '../src/client/viewer/seen';
import { edgeValues, guidesOf, snapFactor, snapMove, snapTargets } from '../src/client/viewer/snap';
import { maskBox, panBy, pictureRect, setViewer, toPicture, viewer, zoomBy, zoomTo } from '../src/client/viewer/view';
import { emptyProject, mediaItem } from './state-fake';
import type { Clip, Overlay, Project } from '../src/shared/types';

const box = (o: Partial<Box> = {}): Box => ({ cx: 100, cy: 100, w: 80, h: 40, rotation: 0, ...o });
const near = (a: object, b: object) => { for (const [k, v] of Object.entries(b)) expect((a as Record<string, number>)[k], k).toBeCloseTo(v as number, 6); };

describe('boxes', () => {
  it('knows what lies inside a turned box', () => {
    expect(contains(box(), { x: 135, y: 100 })).toBe(true);
    expect(contains(box({ rotation: 90 }), { x: 135, y: 100 })).toBe(false);
    expect(contains(box({ rotation: 90 }), { x: 100, y: 135 })).toBe(true);
    near(boundsOf([box({ rotation: 90 })]), { x0: 80, y0: 60, x1: 120, y1: 140 });
  });
  it('keeps the opposite side in place when a side of a turned box is pulled', () => {
    const b = box({ rotation: 90 }), next = stretched(b, DIRECTION.e, { x: 20, y: 0 }, false, 1);
    // Its right side points down.
    near(boundsOf([next]), { x0: 80, x1: 120, y0: 60, y1: 160 });
    near(stretched(b, DIRECTION.e, { x: 20, y: 0 }, true, 1), { cx: 100, cy: 100, w: 120, h: 40 });
    expect(stretched(b, DIRECTION.e, { x: -500, y: 0 }, false, 4).w).toBe(4);
  });
  it('makes a box larger from its middle by twice the way', () => {
    expect(pulledFactor(box(), DIRECTION.se, { x: 40, y: 20 }, true)).toBeCloseTo(2);
    expect(pulledFactor(box(), DIRECTION.se, { x: 40, y: 20 }, false)).toBeCloseTo(1.5);
  });
  it('writes angles between -180 and 180', () => expect([190, -190, 360, 540, 180].map(wrapAngle)).toEqual([-170, 170, 0, 180, 180]));
});

describe('snapping', () => {
  const targets = snapTargets(1920, 1080, [box({ cx: 300, cy: 300, w: 200, h: 100 })]);
  it('finds the middle, thirds, edges, the safe area and other items', () => {
    const at = (cx: number, cy: number) => snapMove(boundsOf([box({ cx, cy, w: 100, h: 60 })]), targets, 8);
    expect(at(955, 545)).toEqual({ dx: 5, dy: -5 });
    expect(at(637, 355).dx).toBeCloseTo(3);
    expect(at(143, 800).dx).toBeCloseTo(3);
    expect(at(1777, 800).dx).toBeCloseTo(-3);
    expect(at(453, 700).dx).toBeCloseTo(-3);
    expect(at(500, 700)).toEqual({ dx: 0, dy: 0 });
  });
  it('shows a line for everything that is reached', () => {
    expect(guidesOf(boundsOf([box({ cx: 960, cy: 700, w: 100, h: 60 })]), targets)).toEqual([{ axis: 'x', at: 960 }]);
  });
  it('sizes until an edge meets something', () => {
    // The right edge is at 960 + 480 * factor.
    expect(snapFactor(1.99, [{ axis: 'x', from: 960, by: 480 }], targets, 8)).toBeCloseTo(2);
    expect(snapFactor(1.5, [{ axis: 'x', from: 960, by: 480 }], targets, 8)).toBe(1.5);
    expect(edgeValues(targets.x).some((v) => Math.abs(v - 96) < 1e-6)).toBe(true);
  });
});

describe('grips', () => {
  const stage = { w: 800, h: 450 };
  it('turns the box from just outside of a corner', () => {
    const set = handlesOf(box({ cx: 400, cy: 200 }), stage, { sides: ['e', 'w'], turns: true });
    expect(handleAt(set, { x: 440, y: 220 })).toBe('se');
    expect(handleAt(set, { x: 440, y: 200 })).toBe('e');
    expect(handleAt(set, { x: 454, y: 232 })).toBe('rotate');
    expect(handleAt(set, { x: 400, y: 158 })).toBe('rotate');
    expect(handleAt(set, { x: 400, y: 200 })).toBeNull();
  });
  it('keeps the round grip within reach', () => {
    const grip = (b: Partial<Box>) => handlesOf(box(b), stage, { sides: [], turns: true }).handles.find((h) => h.id === 'rotate')!.at;
    expect(grip({ cx: 400, cy: 20 }).y).toBeGreaterThan(40);
    const inside = grip({ cx: 400, cy: 225, w: 800, h: 450 });
    expect(inside.y).toBeGreaterThan(10);
    expect(inside.y).toBeLessThan(60);
  });
  it('gives tiny items grips that do not lie on each other', () => {
    const { frame } = handlesOf(box({ w: 4, h: 4 }), stage, { sides: [], turns: false });
    expect(frame.w).toBeGreaterThanOrEqual(30);
  });
  it('shows the direction of the pull, also when turned', () => {
    expect([cursorFor('e', 0), cursorFor('se', 0), cursorFor('ne', 0), cursorFor('e', 90), cursorFor('se', 45)]).toEqual(['ew-resize', 'nwse-resize', 'nesw-resize', 'ns-resize', 'ns-resize']);
  });
});

describe('cropping', () => {
  it('stays inside the picture', () => {
    near(moveArea({ x0: 0.2, y0: 0.2, x1: 0.6, y1: 0.6 }, 0.9, -0.9), { x0: 0.6, x1: 1, y0: 0, y1: 0.4 });
    near(pullArea(WHOLE, DIRECTION.w, { x: 5, y: 0 }, null), { x0: 0.97, x1: 1 });
  });
  it('keeps the chosen format from every grip', () => {
    const area = { x0: 0.2, y0: 0.2, x1: 0.6, y1: 0.6 };
    for (const d of Object.values(DIRECTION)) for (const by of [{ x: 0.1, y: 0.05 }, { x: -0.3, y: 0.2 }, { x: 2, y: 2 }]) {
      const a = pullArea(area, d, by, 1.5);
      expect((a.x1 - a.x0) / (a.y1 - a.y0)).toBeCloseTo(1.5, 5);
      expect(Math.min(a.x0, a.y0, 1 - a.x1, 1 - a.y1)).toBeGreaterThan(-1e-9);
    }
  });
  it('shows a picture whole that reaches beyond the frame', () => {
    const size = { width: 1080, height: 1920 }, fits = { cx: 540, cy: 960, w: 1080, h: 600, rotation: 0 };
    expect(insideFrame(fits, size)).toBe(fits);
    const b = boundsOf([insideFrame({ cx: 100, cy: 960, w: 4096, h: 2304, rotation: 20 }, size)]);
    expect(Math.min(b.x0, b.y0)).toBeGreaterThan(-1e-6);
    expect(b.x1).toBeLessThan(1080 + 1e-6);
  });
});

describe('guides and bars', () => {
  it('reads formats the way people write them', () => {
    expect([parseRatio('4:5'), parseRatio('2,39'), parseRatio(' 16 / 9 '), parseRatio('2.39:1')]).toEqual([0.8, 2.39, 16 / 9, 2.39]);
    expect([parseRatio(''), parseRatio('wide'), parseRatio('1:0'), parseRatio('100:1')]).toEqual([null, null, null, null]);
  });
  it('never puts the bar over the text', () => {
    const bar = { w: 300, h: 36 }, stage = { w: 800, h: 450 };
    for (let x = 0; x <= 700; x += 50) for (let y = 0; y <= 400; y += 25) for (const h of [30, 120, 300]) {
      const b = { x0: x, y0: y, x1: x + 200, y1: y + h }, at = placeBar(b, bar, stage, true);
      if (!at) continue;
      const apart = at.x >= b.x1 || at.x + bar.w <= b.x0 || at.y >= b.y1 || at.y + bar.h <= b.y0;
      expect(apart, JSON.stringify({ b, at })).toBe(true);
      expect(at.x >= 0 && at.y >= 0 && at.x + bar.w <= stage.w && at.y + bar.h <= stage.h).toBe(true);
    }
    expect(placeBar({ x0: 0, y0: 0, x1: 800, y1: 450 }, bar, stage, true)).toBeNull();
  });
});

describe('the stage', () => {
  beforeEach(() => {
    s.resetEditor();
    s.loadProject(emptyProject());
    setViewer({ area: { w: 800, h: 500 }, dpr: 2, zoom: 'fit', pan: { x: 0, y: 0 }, full: false });
  });
  it('fits the picture and starts it on whole screen pixels', () => {
    for (const [w, h, dpr] of [[800, 500, 2], [801.5, 499, 1], [333, 777, 1.5]]) {
      setViewer({ area: { w, h }, dpr });
      const r = pictureRect();
      for (const v of [r.x, r.y, r.w, r.h]) expect(Math.abs(v * dpr - Math.round(v * dpr))).toBeLessThan(1e-9);
      expect(r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h).toBe(true);
      expect(Math.abs(r.w / r.h - 16 / 9)).toBeLessThan(0.02);
    }
  });
  it('keeps the place below the pointer while zooming', () => {
    const at = { x: 300, y: 180 }, before = toPicture(pictureRect(), at);
    for (let i = 0; i < 6; i++) zoomBy(1.3, at);
    const after = toPicture(pictureRect(), at);
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    expect(Math.abs(after.y - before.y)).toBeLessThan(2);
  });
  it('shows one project pixel per screen pixel at 100 %, and does not lose the picture', () => {
    zoomTo(1);
    expect(pictureRect().w).toBe(960);
    panBy(9000, 9000);
    const r = pictureRect();
    expect(r.x).toBeLessThan(viewer().area.w);
    expect(r.y).toBeLessThan(viewer().area.h);
  });
  it('turns a mask with its item', () => near(maskBox(box({ rotation: 90 }), { type: 'rect', x: 1, y: 0.5, w: 0.5, h: 0.5, rotation: 10, feather: 0 }), { cx: 100, cy: 140, w: 40, h: 20, rotation: 100 }));
});

describe('changes', () => {
  const plain: Clip = { id: 'a', mediaId: 'A', start: 0, in: 0, out: 10, volume: 1, fadeIn: 0, fadeOut: 0 };
  const shape: Overlay = { ...plain, id: 's', mediaId: undefined, kind: 'shape', track: 1, x: 0.5, y: 0.5, shape: { type: 'rect', w: 0.5, h: 0.5, fill: '#ffffff' } } as Overlay;
  const project = (o: Partial<Project>): Project => emptyProject({ clips: [plain], ...o });
  const seen = (item: Clip | Overlay, b: Box): Seen => ({ id: item.id, kind: 'kind' in item ? 'overlay' : 'clip', item, box: b, locked: false } as Seen);
  beforeEach(() => { s.resetEditor(); s.setMedia([mediaItem('A')]); });

  it('sets a keyframe only where there are some already', () => {
    const p = project({}), moved = moveBy(p, ['a'], { x: 192, y: 0 }, 3).clips[0];
    expect([moved.x, moved.keyframes]).toEqual([0.6, undefined]);
    const q = setProps(p, ['a'], { keyframes: { x: [{ t: 0, v: 0.5 }, { t: 4, v: 0.9 }] } }), keyed = moveBy(q, ['a'], { x: 192, y: 0 }, 2).clips[0];
    expect(keyed.keyframes!.x!.map((k) => [k.t, k.v])).toEqual([[0, 0.5], [2, 0.8], [4, 0.9]]);
  });
  it('sizes a shape in parts of the picture height', () => {
    const p = project({ overlays: [shape] }), b = { cx: 960, cy: 540, w: 540, h: 540, rotation: 0 };
    const o = setBox(p, seen(shape, b), { ...b, cx: 1000, w: 620 }, 0).overlays![0];
    expect(o.shape!.w).toBeCloseTo(620 / 1080, 5);
    expect(o.shape!.h).toBe(0.5);
    expect(o.x).toBeCloseTo(1000 / 1920, 5);
  });
  it('keeps angles short', () => {
    const p = project({ clips: [{ ...plain, rotation: 170 }] });
    expect(turnItem(p, seen(p.clips[0], box()), 20, { x: 0, y: 0 }, 0).clips[0].rotation).toBe(-170);
  });
  it('compares without colour and effects, and leaves the rest', () => {
    const p = project({ clips: [{ ...plain, scale: 2, look: { id: 'crisp', amount: 1 }, color: { exposure: 20, temperature: 5 }, chroma: { color: '#00ff00', similarity: 0.3, smoothness: 0.1, spill: 0.5 } }] });
    const bare = withoutLook(p, ['a']).clips[0], picked = forPicking(p, 'a', false).clips[0];
    expect([bare.look, bare.color, bare.scale, !!bare.chroma]).toEqual([undefined, undefined, 2, true]);
    expect([picked.chroma, picked.color]).toEqual([undefined, { temperature: 5, tint: undefined }]);
    expect(forPicking(p, 'a', true).clips[0].color).toBeUndefined();
  });
});
