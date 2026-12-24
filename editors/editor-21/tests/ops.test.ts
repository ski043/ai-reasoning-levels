// Timeline editing rules.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MediaMap } from '../shared/evaluate.ts';
import { type Project, endOf, emptyProject } from '../shared/model.ts';
import * as ops from '../shared/ops.ts';
import { validateProject } from '../shared/validate.ts';

const media: MediaMap = new Map([
  ['v', { id: 'v', type: 'video', width: 1920, height: 1080, duration: 60, hasAudio: true, fps: [30, 1], frames: 1800 }],
  ['i', { id: 'i', type: 'image', width: 800, height: 600, duration: null, hasAudio: false }],
  ['m', { id: 'm', type: 'audio', width: null, height: null, duration: 120, hasAudio: true }],
]);
ops.rememberImages(media);
const magnetic = { magnetic: true };
const free = { magnetic: false };

const clip = (id: string, start: number, inn: number, out: number, mediaId = 'v') => ({ id, mediaId, start, in: inn, out, volume: 1, fadeIn: 0, fadeOut: 0 });

function make(): Project {
  return {
    ...emptyProject('t', 1920, 1080, 30),
    id: 'p',
    version: 1,
    clips: [clip('a', 0, 0, 4), clip('b', 4, 10, 16), clip('c', 10, 20, 22)],
    titles: [{ id: 't', text: 'x', start: 5, end: 7, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }],
    audio: [{ ...clip('song', 0, 0, 12, 'm'), role: 'music' as const, track: 1 }],
  };
}

const spans = (p: Project) => ops.sortedClips(p).map((c) => [c.id, c.start, endOf(c)]);
const valid = (p: Project) => assert.equal(validateProject(p, media), null);

describe('timeline operations', () => {
  test('split keeps the same footage at the same time', () => {
    const p = make();
    const [right] = ops.splitAt(p, 6);
    const b = p.clips.find((c) => c.id === 'b')!;
    const r = p.clips.find((c) => c.id === right!.id)!;
    assert.deepEqual([b.start, b.in, b.out], [4, 10, 12]);
    assert.deepEqual([r.start, r.in, r.out], [6, 12, 16]);
    valid(p);
  });

  test('ripple delete closes the gap and takes attached titles along', () => {
    const p = make();
    ops.deleteItems(p, [{ kind: 'clip', id: 'a' }], magnetic);
    assert.deepEqual(spans(p), [['b', 0, 6], ['c', 6, 8]]);
    assert.equal(p.titles[0]!.start, 1);
    assert.equal(p.titles[0]!.end, 3);
    assert.equal(p.audio[0]!.start, 0, 'music stays');
    valid(p);
  });

  test('captions are cut along with the footage and never overlap', () => {
    const p = make();
    const line = (id: string, start: number, end: number) => ({ id, start, end, text: id });
    p.captions = { style: { size: 0.05, color: '#fff', y: 0.85 }, items: [line('one', 1, 3.5), line('two', 4.2, 5.5), line('three', 7, 9.5), line('four', 10.5, 11.5)] };
    // Take two seconds of silence out of the middle of clip b (source 12–14, timeline 6–8).
    ops.removeSourceRanges(p, { kind: 'clip', id: 'b' }, [[12, 14]], magnetic);
    const got = () => p.captions!.items.map((c) => [c.text, c.start, c.end]);
    assert.deepEqual(got(), [['one', 1, 3.5], ['two', 4.2, 5.5], ['three', 6, 7.5], ['four', 8.5, 9.5]]);
    // Deleting a clip deletes what was said in it.
    ops.deleteItems(p, [{ kind: 'clip', id: 'a' }], magnetic);
    assert.deepEqual(got(), [['two', 0.2, 1.5], ['three', 2, 3.5], ['four', 4.5, 5.5]]);
    for (let i = 1; i < p.captions.items.length; i++) assert.ok(p.captions.items[i]!.start >= p.captions.items[i - 1]!.end);
    valid(p);
  });

  test('a long clip can be dragged to the front of the magnetic track', () => {
    const p = make();
    p.clips = [clip('a', 0, 0, 1), clip('b', 1, 1, 2), clip('c', 2, 0, 8)];
    ops.moveClips(p, ['c'], -1.9, magnetic);
    assert.deepEqual(spans(p).map((c) => c[0]), ['c', 'a', 'b']);
    ops.moveClips(p, ['c'], 2, magnetic);
    assert.deepEqual(spans(p).map((c) => c[0]), ['a', 'b', 'c']);
    ops.moveClips(p, ['a'], 0.6, magnetic);
    assert.deepEqual(spans(p).map((c) => c[0]), ['b', 'a', 'c']);
    valid(p);
  });

  test('lift delete leaves a gap', () => {
    const p = make();
    ops.deleteItems(p, [{ kind: 'clip', id: 'b' }], free);
    assert.deepEqual(spans(p), [['a', 0, 4], ['c', 10, 12]]);
    assert.equal(p.titles[0]!.start, 5);
  });

  test('reorder in magnetic mode', () => {
    const p = make();
    ops.moveClips(p, ['c'], -10, magnetic);
    assert.deepEqual(spans(p), [['c', 0, 2], ['a', 2, 6], ['b', 6, 12]]);
    assert.equal(p.titles[0]!.start, 7, 'title follows clip b');
    valid(p);
    ops.moveClips(p, ['c'], 100, magnetic);
    assert.deepEqual(spans(p), [['a', 0, 4], ['b', 4, 10], ['c', 10, 12]]);
  });

  test('free move never overlaps', () => {
    const p = make();
    ops.moveClips(p, ['c'], -9, free);
    valid(p);
  });

  test('trimming the start ripples and respects the source', () => {
    const p = make();
    ops.trimItem(p, { kind: 'clip', id: 'b' }, 'start', 5, media, magnetic);
    const b = p.clips.find((c) => c.id === 'b')!;
    assert.deepEqual([b.start, b.in, b.out], [4, 11, 16]);
    assert.deepEqual(spans(p), [['a', 0, 4], ['b', 4, 9], ['c', 9, 11]]);
    assert.equal(p.titles[0]!.start, 4, 'the title stays with the footage it was on');
    ops.trimItem(p, { kind: 'clip', id: 'a' }, 'start', -100, media, magnetic);
    assert.equal(p.clips[0]!.in, 0);
    ops.trimItem(p, { kind: 'clip', id: 'c' }, 'end', 1000, media, magnetic);
    assert.equal(p.clips.find((c) => c.id === 'c')!.out, 60);
    valid(p);
  });

  test('images stretch freely and always start at 0', () => {
    const p = make();
    ops.insertClips(p, [clip('img', 0, 0, 3, 'i')], 4, magnetic);
    assert.deepEqual(spans(p)[1], ['img', 4, 7]);
    ops.trimItem(p, { kind: 'clip', id: 'img' }, 'start', 5, media, magnetic);
    ops.trimItem(p, { kind: 'clip', id: 'img' }, 'end', 90, media, magnetic);
    const img = p.clips.find((c) => c.id === 'img')!;
    assert.equal(img.in, 0);
    ops.splitAt(p, 6);
    for (const c of p.clips.filter((c) => c.mediaId === 'i')) assert.equal(c.in, 0);
    valid(p);
  });

  test('speed changes length and ripples', () => {
    const p = make();
    ops.setSpeed(p, { kind: 'clip', id: 'b' }, 2, magnetic);
    assert.deepEqual(spans(p), [['a', 0, 4], ['b', 4, 7], ['c', 7, 9]]);
    valid(p);
    ops.setSpeed(p, { kind: 'clip', id: 'b' }, 0.5, free);
    valid(p);
  });

  test('copy, paste and duplicate', () => {
    const p = make();
    const made = ops.duplicateItems(p, [{ kind: 'clip', id: 'a' }], magnetic);
    assert.equal(made.length, 1);
    assert.equal(p.clips.length, 4);
    valid(p);
    ops.pasteItems(p, ops.copyItems(p, [{ kind: 'title', id: 't' }, { kind: 'audio', id: 'song' }]), 2, magnetic);
    assert.equal(p.audio.length, 2);
    assert.equal(p.audio[1]!.track, 2, 'overlapping sound gets its own lane');
    valid(p);
  });

  test('removing source ranges cuts several pieces out of one clip', () => {
    const p = make();
    const removed = ops.removeSourceRanges(p, { kind: 'clip', id: 'b' }, [[11, 12], [13, 14]], magnetic);
    assert.ok(Math.abs(removed - 2) < 1e-6);
    const parts = ops.sortedClips(p).filter((c) => c.mediaId === 'v' && c.in >= 10 && c.out <= 16);
    assert.deepEqual(parts.map((c) => [c.in, c.out]), [[10, 11], [12, 13], [14, 16]]);
    assert.equal(ops.mainEnd(p), 10);
    valid(p);
  });

  test('detach audio mutes the clip', () => {
    const p = make();
    const ref = ops.detachAudio(p, { kind: 'clip', id: 'b' })!;
    assert.equal(p.clips[1]!.muted, true);
    assert.equal(ops.findItem(p, ref)!.start, 4);
    valid(p);
  });

  test('random edits always leave a project the server accepts', () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let round = 0; round < 60; round++) {
      const p = make();
      for (let step = 0; step < 40; step++) {
        const refs = ops.allRefs(p);
        const ref = refs[Math.floor(random() * refs.length)];
        const opts = random() < 0.7 ? magnetic : free;
        const t = ops.snapFrame(random() * 20, p.fps);
        const what = Math.floor(random() * 10);
        const before = JSON.stringify(p);
        if (!ref) ops.insertClips(p, [clip(ops.newId(), 0, 0, 3)], t, opts);
        else if (what === 0) ops.splitAt(p, t);
        else if (what === 1) ops.deleteItems(p, [ref], opts);
        else if (what === 2) ops.trimItem(p, ref, random() < 0.5 ? 'start' : 'end', t, media, opts);
        else if (what === 3 && ref.kind === 'clip') ops.moveClips(p, [ref.id], t - 8, opts);
        else if (what === 4) ops.moveItems(p, [ref], t - 8, random() < 0.5 ? 1 : 0);
        else if (what === 5) ops.setSpeed(p, ref, 0.25 + random() * 4, opts);
        else if (what === 6) ops.duplicateItems(p, [ref], opts);
        else if (what === 7) ops.insertClips(p, [clip(ops.newId(), 0, 0, ops.snapFrame(0.5 + random() * 4, 30), random() < 0.3 ? 'i' : 'v')], t, opts);
        else if (what === 8 && ref.kind === 'clip') ops.liftToOverlay(p, ref.id, t, 1, opts);
        else if (what === 9 && ref.kind === 'overlay') ops.dropToMain(p, ref.id, t, opts);
        const error = validateProject(p, media);
        assert.equal(error, null, `round ${round} step ${step} op ${what} ${JSON.stringify(ref)} t=${t} ${JSON.stringify(opts)}\nbefore ${before}\nafter ${JSON.stringify(p)}`);
      }
    }
  });
});
