// Editing operations and shared timeline maths.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ops from '../web/src/ops.ts';
import { projectDuration, transitionWindows } from '../shared/timeline.ts';
import { validateProject } from '../shared/validate.ts';
import type { ProjectData } from '../shared/types.ts';

const clip = (id: string, start: number, length: number) => ({ id, mediaId: 'm', start, in: 0, out: length, volume: 1, fadeIn: 0, fadeOut: 0 });
const make = (): ProjectData => ({
  name: 't', width: 640, height: 360, fps: 30,
  clips: [clip('a', 0, 4), clip('b', 4, 4)],
  audio: [{ ...clip('music', 0, 8), duck: 0.5 }],
  titles: [{ id: 't', text: 'x', start: 5, end: 6, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }],
});
const media = () => ({ id: 'm', name: 'm', type: 'video' as const, duration: 20, width: 640, height: 360, hasAudio: true });

test('splitting keeps the same picture and sound', () => {
  const p = make();
  ops.splitItem(p, 'clip:a', 1.5);
  assert.deepEqual(p.clips.map((c) => [c.start, c.in, c.out]).sort((a, b) => a[0] - b[0]), [[0, 0, 1.5], [1.5, 1.5, 4], [4, 0, 4]]);
  assert.equal(validateProject(p, media), null);
});

test('deleting on the magnetic track closes the gap and moves titles with their clip', () => {
  const p = make();
  ops.remove(p, ['clip:a'], true);
  assert.equal(p.clips[0].start, 0);
  assert.equal(p.titles[0].start, 1);
  assert.equal(p.audio[0].start, 0);
});

test('removing a range cuts video but leaves music whole', () => {
  const p = make();
  ops.removeRanges(p, [[1, 2], [4.5, 5]]);
  assert.ok(Math.abs(p.clips.reduce((n, c) => n + c.out - c.in, 0) - 6.5) < 1e-9);
  assert.equal(p.audio.length, 1);
  assert.equal(p.titles[0].start, 3.5);
  assert.equal(validateProject(p, media), null);
});

test('finds silence', () => {
  const peaks = new Uint8Array(400).fill(100);
  peaks.fill(0, 100, 250);
  const [r] = ops.silentRanges(clip('a', 10, 4), peaks, { threshold: 0.05, minSilence: 0.5, padding: 0.1 });
  assert.ok(Math.abs(r[0] - 11.1) < 0.011 && Math.abs(r[1] - 12.4) < 0.011, String(r));
});

test('subtitles survive a round trip', () => {
  const list = ops.parseSrt(ops.toSrt([{ id: '1', start: 1.5, end: 3.25, text: 'Hallo Welt' }]));
  assert.deepEqual(list.map((c) => [c.start, c.end, c.text]), [[1.5, 3.25, 'Hallo Welt']]);
});

test('transitions sit on the cut and the length counts everything', () => {
  const p = make();
  p.clips[1].transition = { type: 'crossfade', duration: 1 };
  assert.deepEqual(transitionWindows(p).map((w) => [w.start, w.end]), [[3.5, 4.5]]);
  assert.equal(projectDuration(p), 8);
});

test('a cut that ends just past an edit point leaves no overlapping clips', () => {
  const p = make();
  p.clips = [clip('a', 0, 5), clip('b', 5, 5), clip('c', 10, 2)];
  ops.removeRanges(p, [[4, 5.01]]);
  assert.equal(validateProject(p, media), null);
});
