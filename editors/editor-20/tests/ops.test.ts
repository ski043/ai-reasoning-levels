/** Editing operations of the timeline. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as ops from '../web/src/store/ops.ts';
import { layerGeometry } from '../shared/render.ts';
import { endOf, projectDuration, sourceTime } from '../shared/timeline.ts';
import type { Clip, ProjectData } from '../shared/types.ts';

const clip = (id: string, start: number, a: number, b: number): Clip => ({ id, mediaId: 'm', start, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0 });
const project = (): ProjectData => ({ name: 'p', width: 1280, height: 720, fps: 30, clips: [clip('a', 0, 0, 4), clip('b', 4, 0, 3), clip('c', 7, 0, 2)], audio: [], titles: [] });
const order = (p: ProjectData) => [...p.clips].sort((a, b) => a.start - b.start).map((c) => `${c.id}@${c.start}`);

test('split keeps the material and the length', () => {
  const { project: p, second } = ops.splitItem(project(), { kind: 'clip', id: 'a' }, 1.5);
  const a = p.clips.find((c) => c.id === 'a')!;
  const rest = p.clips.find((c) => c.id === second)!;
  assert.deepEqual([a.out, rest.in, rest.out, rest.start], [1.5, 1.5, 4, 1.5]);
  assert.equal(projectDuration(p), 9);
});

test('ripple delete closes the gap', () => {
  assert.deepEqual(order(ops.remove(project(), [{ kind: 'clip', id: 'b' }], true)), ['a@0', 'c@4']);
  assert.deepEqual(order(ops.remove(project(), [{ kind: 'clip', id: 'b' }], false)), ['a@0', 'c@7']);
});

test('reordering moves a clip and what sits on it', () => {
  const p = project();
  p.titles.push({ id: 't', text: 'on c', start: 7.5, end: 8.5, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' });
  const out = ops.reorderClip(p, 'c', 0);
  assert.deepEqual(order(out), ['c@0', 'a@2', 'b@6']);
  assert.equal(out.titles[0]!.start, 0.5);
});

test('trimming on the magnetic track ripples', () => {
  const limits = { maxOut: 4, isImage: false };
  assert.deepEqual(order(ops.trim(project(), { kind: 'clip', id: 'a' }, 'end', 3, limits, true)), ['a@0', 'b@3', 'c@6']);
  const start = ops.trim(project(), { kind: 'clip', id: 'a' }, 'start', 1, limits, true);
  assert.equal(start.clips[0]!.in, 1);
  assert.deepEqual(order(start), ['a@0', 'b@3', 'c@6']);
  // never past the end of the file
  assert.equal(ops.trim(project(), { kind: 'clip', id: 'a' }, 'end', 99, limits, true).clips[0]!.out, 4);
});

test('cutting a range removes it from every track', () => {
  const p = project();
  p.audio.push({ ...clip('m', 0, 0, 9) });
  const out = ops.cutRange(p, 3, 5);
  assert.equal(projectDuration(out), 7);
  assert.equal(out.audio.reduce((n, a) => n + (a.out - a.in), 0), 7);
});

test('a caption half without words is dropped', () => {
  const p = project();
  p.captions = [{ id: 'k', start: 0, end: 3, text: 'one two', words: [{ start: 0.1, end: 0.5, text: 'one' }, { start: 0.6, end: 1, text: 'two' }] }];
  const { project: out } = ops.splitItem(p, { kind: 'caption', id: 'k' }, 2);
  assert.deepEqual(out.captions!.map((c) => c.text), ['one two']);
});

test('speed and reverse map time to the source', () => {
  const c = { ...clip('a', 2, 1, 5), speed: 2 };
  assert.equal(endOf(c), 4);
  assert.equal(sourceTime(c, 3, 30), 3);
  assert.ok(Math.abs(sourceTime({ ...c, reverse: true }, 2, 30) - (5 - 2 / 30)) < 1e-9);
});

test('split screen layouts fill exactly one half, whatever the shape of the picture', () => {
  for (const [width, height] of [[1280, 720], [720, 1280], [1000, 1000]] as const) {
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const c = ops.applyLayout(project(), { kind: 'clip', id: 'a' }, side, { width, height }).clips[0]!;
      const geo = layerGeometry({ kind: 'media', key: 'c:a', item: c, media: { id: 'm', type: 'video', width, height, duration: 9, hasAudio: true }, local: 0, length: 4, srcTime: 0, fade: 1 } as any, 1280, 720);
      const want = side === 'left' || side === 'right' ? [640, 720] : [1280, 360];
      const centre = { left: [320, 360], right: [960, 360], top: [640, 180], bottom: [640, 540] }[side];
      for (const [got, expected] of [[geo.w, want[0]], [geo.h, want[1]], [geo.cx, centre[0]], [geo.cy, centre[1]]] as const) assert.ok(Math.abs(got - expected!) < 0.5, `${side} ${width}x${height}: ${got} != ${expected}`);
    }
  }
});

test('pasting effects keeps content and timing', () => {
  const p = project();
  p.clips[0] = { ...p.clips[0]!, color: { look: 'noir' }, volume: 0.3 };
  const copied = ops.copyItems(p, [{ kind: 'clip', id: 'a' }])!;
  const out = ops.pasteStyle(p, copied, [{ kind: 'clip', id: 'b' }]);
  const b = out.clips[1]!;
  assert.deepEqual([b.color?.look, b.volume, b.start, b.out, b.id], ['noir', 0.3, 4, 3, 'b']);
});

test('several clips move as one block without leaving gaps', () => {
  const p = project();
  p.clips.push(clip('d', 9, 0, 1));
  assert.deepEqual(order(ops.reorderClips(p, ['c', 'd'], 0)), ['c@0', 'd@2', 'a@3', 'b@7']);
  assert.deepEqual(order(ops.reorderClips(p, ['a', 'b'], 10)), ['c@0', 'd@2', 'a@3', 'b@7']);
  assert.deepEqual(order(ops.reorderClips(p, ['a', 'c'], 10)), ['b@0', 'd@3', 'a@4', 'c@8']);
});
