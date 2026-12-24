// Timeline editing rules.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  cutRanges, deleteItems, detachAudio, duplicateItems, insertMain, layoutRows, moveItems, rollEdit, setSpeed, splitAt,
  splitItem, trimItem, type MediaLookup,
} from '../../src/shared/ops.ts';
import { clipDuration, clipEnd } from '../../src/shared/time.ts';
import { validateProject } from '../../src/shared/validate.ts';
import type { Clip, ProjectData } from '../../src/shared/model.ts';

const media: MediaLookup = (id) =>
  id === 'img' ? { type: 'image', duration: null } : id === 'mus' ? { type: 'audio', duration: 300, hasAudio: true } : { type: 'video', duration: 60, hasAudio: true };

const clip = (id: string, start: number, inPoint: number, out: number, extra: Partial<Clip> = {}): Clip => ({
  id, mediaId: 'vid', start, in: inPoint, out, volume: 1, fadeIn: 0, fadeOut: 0, ...extra,
});

function project(data: Partial<ProjectData> = {}): ProjectData {
  return { name: 'x', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...data };
}

const layout = (p: ProjectData) => [...p.clips].sort((a, b) => a.start - b.start).map((c) => `${c.id}@${c.start}+${+clipDuration(c).toFixed(3)}`);

function valid(p: ProjectData) {
  validateProject(JSON.parse(JSON.stringify(p)), (id) => ({ name: id, ...media(id)!, hasAudio: media(id)!.hasAudio ?? false }));
}

describe('split', () => {
  test('cuts a clip into two parts that play the same source', () => {
    const p = project({ clips: [clip('a', 0, 2, 8, { fadeIn: 0.5, fadeOut: 0.5 })] });
    const id = splitItem(p, 'a', 2, media)!;
    assert.deepEqual(layout(p), ['a@0+2', `${id}@2+4`]);
    assert.deepEqual([p.clips[0].in, p.clips[0].out, p.clips[1].in, p.clips[1].out], [2, 4, 4, 8]);
    assert.deepEqual([p.clips[0].fadeOut, p.clips[1].fadeIn, p.clips[1].fadeOut], [0, 0, 0.5]);
    valid(p);
  });

  test('keeps motion continuous and splits caption words', () => {
    const p = project({
      clips: [clip('a', 0, 0, 4, { keyframes: { scale: [{ t: 0, v: 1, e: 'linear' }, { t: 4, v: 2 }] } })],
      titles: [{ id: 't', text: 'one two', start: 0, end: 2, x: 0.5, y: 0.5, size: 0.1, color: '#fff', words: [{ t: 0, d: 0.5, text: 'one' }, { t: 1, d: 0.5, text: 'two' }] }],
    });
    splitAt(p, 1, ['a', 't'], media);
    assert.equal(p.clips[0].keyframes!.scale!.at(-1)!.v, 1.25);
    assert.equal(p.clips[1].keyframes!.scale![0].v, 1.25);
    assert.deepEqual(p.titles.map((t) => t.text), ['one', 'two']);
    assert.equal(p.titles[1].words![0].t, 0);
  });

  test('refuses cuts at the very edges', () => {
    const p = project({ clips: [clip('a', 0, 0, 2)] });
    assert.equal(splitItem(p, 'a', 0, media), null);
    assert.equal(splitItem(p, 'a', 1.99, media), null);
    assert.equal(p.clips.length, 1);
  });
});

describe('delete', () => {
  const base = () =>
    project({
      clips: [clip('a', 0, 0, 2), clip('b', 2, 0, 3, { transition: { type: 'crossfade', duration: 0.5 } }), clip('c', 5, 0, 2)],
      titles: [{ id: 't', text: 'on b', start: 2.5, end: 4, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }, { id: 'u', text: 'on c', start: 5.5, end: 6, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }],
      audio: [{ id: 'm', mediaId: 'mus', start: 0, in: 0, out: 7, volume: 1, fadeIn: 0, fadeOut: 0 }],
    });

  test('ripple closes the gap and takes titles on the clip with it', () => {
    const p = base();
    deleteItems(p, ['b'], true);
    assert.deepEqual(layout(p), ['a@0+2', 'c@2+2']);
    assert.deepEqual(p.titles.map((t) => [t.id, t.start]), [['u', 2.5]]);
    assert.equal(p.audio.length, 1, 'music stays');
    valid(p);
  });

  test('without ripple a gap remains', () => {
    const p = base();
    deleteItems(p, ['b'], false);
    assert.deepEqual(layout(p), ['a@0+2', 'c@5+2']);
    assert.equal(p.titles.length, 2);
  });
});

describe('move and insert', () => {
  test('magnetic reorder keeps the track packed and carries attached titles', () => {
    const p = project({
      clips: [clip('a', 0, 0, 2), clip('b', 2, 0, 3), clip('c', 5, 0, 1)],
      titles: [{ id: 't', text: 'c title', start: 5.2, end: 5.8, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }],
    });
    moveItems(p, ['c'], -5, { magnetic: true });
    assert.deepEqual(layout(p), ['c@0+1', 'a@1+2', 'b@3+3']);
    assert.equal(p.titles[0].start, 0.2);
    valid(p);
  });

  test('free move never overlaps', () => {
    const p = project({ clips: [clip('a', 0, 0, 2), clip('b', 4, 0, 2)] });
    moveItems(p, ['b'], -3, { magnetic: false });
    assert.deepEqual(layout(p), ['a@0+2', 'b@2+2']);
    valid(p);
  });

  test('insert pushes later clips', () => {
    const p = project({ clips: [clip('a', 0, 0, 2), clip('b', 2, 0, 2)] });
    insertMain(p, [clip('n', 0, 0, 1)], 2.2, true);
    assert.deepEqual(layout(p), ['a@0+2', 'n@2+1', 'b@3+2']);
    valid(p);
  });

  test('a main clip can become an overlay and back', () => {
    const p = project({ clips: [clip('a', 0, 0, 2), clip('b', 2, 0, 2)] });
    moveItems(p, ['b'], -1, { magnetic: true, toTrack: { kind: 'overlay', track: 1 } });
    assert.deepEqual(layout(p), ['a@0+2']);
    assert.equal(p.overlays![0].start, 1);
    moveItems(p, ['b'], 5, { magnetic: true, toTrack: { kind: 'clip', track: 0 } });
    assert.deepEqual(layout(p), ['a@0+2', 'b@2+2']);
    valid(p);
  });
});

describe('trim', () => {
  test('magnetic trim of the start ripples what follows', () => {
    const p = project({ clips: [clip('a', 0, 1, 5), clip('b', 4, 0, 2)] });
    trimItem(p, 'a', 'start', 1, { magnetic: true, media });
    assert.deepEqual(layout(p), ['a@0+3', 'b@3+2']);
    assert.equal(p.clips[0].in, 2);
    valid(p);
  });

  test('cannot go past the source or into neighbours', () => {
    const p = project({ clips: [clip('a', 0, 58, 60), clip('b', 3, 0, 2)] });
    trimItem(p, 'a', 'end', 10, { magnetic: false, media });
    assert.equal(clipEnd(p.clips[0]), 2);
    trimItem(p, 'b', 'start', 0, { magnetic: false, media });
    assert.equal(p.clips[1].start, 3);
    valid(p);
  });

  test('images stretch freely', () => {
    const p = project({ clips: [clip('i', 0, 0, 3, { mediaId: 'img' })] });
    trimItem(p, 'i', 'end', 10, { magnetic: true, media });
    assert.deepEqual([p.clips[0].in, p.clips[0].out], [0, 10]);
    valid(p);
  });

  test('roll keeps the total length', () => {
    const p = project({ clips: [clip('a', 0, 0, 2), clip('b', 2, 5, 9)] });
    rollEdit(p, 'a', 'b', 3, media);
    assert.deepEqual(layout(p), ['a@0+3', 'b@3+3']);
    assert.equal(p.clips[1].in, 6);
  });
});

test('speed changes the length and ripples', () => {
  const p = project({ clips: [clip('a', 0, 0, 4), clip('b', 4, 0, 2)] });
  setSpeed(p, 'a', 2, true);
  assert.deepEqual(layout(p), ['a@0+2', 'b@2+2']);
  setSpeed(p, 'a', 0.5, false);
  assert.deepEqual(layout(p), ['a@0+8', 'b@8+2']);
  valid(p);
});

test('cutting ranges removes silence but lets music play through', () => {
  const p = project({
    clips: [clip('a', 0, 0, 10)],
    audio: [{ id: 'm', mediaId: 'mus', start: 0, in: 0, out: 40, volume: 0.3, fadeIn: 0, fadeOut: 2 }],
    titles: [{ id: 't', text: 'later', start: 8, end: 9, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }],
  });
  p.audio[0].out = 35;
  p.clips[0].out = 35;
  const removed = cutRanges(p, [[2, 3], [5, 6.5]], media);
  assert.equal(removed, 2.5);
  assert.equal(p.audio.length, 1, 'music is not chopped up');
  assert.equal(p.audio[0].out, 32.5);
  assert.equal(p.titles[0].start, 5.5);
  assert.equal(p.clips.length, 3);
  assert.equal(clipEnd(p.clips.at(-1)!), 32.5);
  valid(p);
});

test('cutting words shortens their caption instead of splitting it', () => {
  const words = ['hello', 'and', 'welcome', 'back'].map((text, i) => ({ t: i * 0.5, d: 0.4, text }));
  const p = project({
    clips: [clip('a', 0, 0, 6)],
    titles: [
      { id: 'c', text: 'hello and welcome back', start: 1, end: 3, x: 0.5, y: 0.8, size: 0.05, color: '#fff', words, caption: true },
      { id: 'name', text: 'Alex', start: 0, end: 5, x: 0.5, y: 0.2, size: 0.05, color: '#fff' },
    ],
  });
  cutRanges(p, [[2, 2.5]], media); // the word "welcome"
  assert.equal(p.titles.length, 2);
  const caption = p.titles.find((t) => t.id === 'c')!;
  assert.equal(caption.text, 'hello and back');
  assert.deepEqual([caption.start, caption.end], [1, 2.5]);
  assert.deepEqual(caption.words!.map((w) => [w.text, +w.t.toFixed(3)]), [['hello', 0], ['and', 0.5], ['back', 1]]);
  assert.deepEqual([p.titles.find((t) => t.id === 'name')!.start, p.titles.find((t) => t.id === 'name')!.end], [0, 4.5]);
  // Removing a pause inside a stretched last word keeps the word.
  caption.words![2].d = 1.5;
  caption.end = 4;
  cutRanges(p, [[2.4, 3.5]], media);
  assert.equal(p.titles.find((t) => t.id === 'c')!.text, 'hello and back');
  valid(p);
});

test('duplicate and detach audio', () => {
  const p = project({ clips: [clip('a', 0, 0, 2)] });
  duplicateItems(p, ['a'], true);
  assert.equal(p.clips.length, 2);
  assert.equal(p.clips[1].start, 2);
  const audio = detachAudio(p, 'a', media);
  assert.ok(audio);
  assert.equal(p.clips[0].muted, true);
  assert.equal(p.audio[0].start, 0);
  valid(p);
});

test('overlapping items are shown in separate rows', () => {
  const titles = [
    { id: 'a', start: 0, track: 0 },
    { id: 'b', start: 0.5, track: 0 },
    { id: 'c', start: 3, track: 0 },
  ];
  const { rows, count } = layoutRows(titles, (t) => t.start + 1, 0);
  assert.equal(count, 2);
  assert.notEqual(rows.get('a'), rows.get('b'));
  assert.equal(rows.get('c'), 0);
});
