import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clipDuration, clipEnd, keyframeValue, projectDuration } from '../../shared/timeline.ts';
import type { AudioClip, Clip, MediaItem, ProjectData } from '../../shared/types.ts';
import {
  addMarker, addMedia, addShape, addTitle, clipFromSound, closeGaps, copyItems, deleteItems, detachAudio, duplicateItems, findItem,
  freeStart, insertStill, liftRange, mainEnd, maxTransition, moveItem, moveItems, moveMain, nearestFree, pasteItems,
  healMain, replaceMedia, rippleDeleteRanges, rollEdit, setSpeed, setTrackFlag, silentRanges, slipItem, snapFrame, splitItem,
  trimItem,
} from '../../web/src/state/ops.ts';
import type { MediaById } from '../../web/src/state/ops.ts';
import { swallowSlivers } from '../../web/src/ui/cut.ts';

const item = (id: string, type: MediaItem['type'], duration: number | null, hasAudio = true): MediaItem => ({
  id, name: id, type, duration, width: type === 'audio' ? null : 1920, height: type === 'audio' ? null : 1080,
  hasAudio: type !== 'image' && hasAudio, status: 'ready', progress: 1, createdAt: '', size: 1, fps: type === 'video' ? 30 : null,
});
const media: MediaById = {
  v: item('v', 'video', 60),
  w: item('w', 'video', 3),
  s: item('s', 'video', 60, false),
  img: item('img', 'image', null),
  song: item('song', 'audio', 180),
  pop: item('pop', 'audio', 0.5),
};

const clip = (id: string, start: number, dur: number, extra: Partial<Clip> = {}): Clip => ({
  id, mediaId: 'v', start, in: 0, out: dur, volume: 1, fadeIn: 0, fadeOut: 0, ...extra,
});
const sound = (id: string, start: number, dur: number, extra: Partial<AudioClip> = {}): AudioClip => ({
  id, mediaId: 'song', start, in: 0, out: dur, volume: 1, fadeIn: 0, fadeOut: 0, track: 0, ...extra,
});
const project = (extra: Partial<ProjectData> = {}): ProjectData => ({
  name: 't', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...extra,
});
const title = (id: string, start: number, end: number) => ({ id, text: id, start, end, x: 0.5, y: 0.5, size: 0.1, color: '#fff' });
const starts = (p: ProjectData) => p.clips.map((c) => [c.id, c.start, +clipEnd(c).toFixed(4)]);
const get = (p: ProjectData, id: string) => findItem(p, id)!.item as any;

/** invariants no operation may ever break */
function check(p: ProjectData, label = '') {
  const ids = new Set<string>();
  const all = [...p.clips, ...(p.overlays ?? []), ...p.audio, ...p.titles, ...(p.captions ?? []), ...(p.shapes ?? [])] as any[];
  for (const x of all) {
    assert.ok(!ids.has(x.id), `${label} duplicate id ${x.id}`);
    ids.add(x.id);
    assert.ok(Number.isFinite(x.start) && x.start >= 0, `${label} bad start ${x.id} ${x.start}`);
    if ('out' in x) {
      assert.ok(x.in >= 0 && x.out > x.in, `${label} bad in/out ${x.id} ${x.in} ${x.out}`);
      const m = media[x.mediaId]!;
      if (m.type === 'image') assert.equal(x.in, 0, `${label} image in ${x.id}`);
      else assert.ok(x.out <= m.duration! + 0.05, `${label} out beyond file ${x.id} ${x.out}`);
      assert.ok(x.fadeIn >= 0 && x.fadeOut >= 0, `${label} fades`);
    } else assert.ok(x.end > x.start, `${label} empty item ${x.id} ${x.start} ${x.end}`);
  }
  const main = [...p.clips].sort((a, b) => a.start - b.start);
  for (let i = 1; i < main.length; i++) assert.ok(main[i].start >= clipEnd(main[i - 1]) - 1e-3, `${label} main overlap ${main[i - 1].id}/${main[i].id} ${clipEnd(main[i - 1])} ${main[i].start}`);
  const lanes = new Map<string, any[]>();
  for (const o of p.overlays ?? []) {
    assert.ok(Number.isInteger(o.track) && o.track >= 1, `${label} overlay track`);
    lanes.set('o' + o.track, [...(lanes.get('o' + o.track) ?? []), o]);
  }
  for (const a of p.audio) lanes.set('a' + (a.track ?? 0), [...(lanes.get('a' + (a.track ?? 0)) ?? []), a]);
  for (const [lane, list] of lanes) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) assert.ok(list[i].start >= clipEnd(list[i - 1]) - 1e-3, `${label} lane ${lane} overlap ${list[i - 1].id}/${list[i].id}`);
  }
}

test('freeStart and nearestFree find room', () => {
  const others = [clip('a', 2, 2), clip('b', 5, 3)];
  assert.equal(freeStart(others, 3, 1), 4);
  assert.equal(freeStart(others, 3, 2), 8);
  assert.equal(nearestFree(others, 2.2, 1), 1, 'goes before when that is nearer');
  assert.equal(nearestFree(others, 3.8, 1), 4);
  assert.equal(nearestFree(others, 6, 2), 8);
  assert.equal(nearestFree(others, -5, 2), 0);
  assert.equal(nearestFree([], 7, 2), 7);
});

test('addMedia appends on the main track, on whole frames', () => {
  const p = project();
  const a = addMedia(p, item('v', 'video', 4.4833), { track: 'main', magnetic: true });
  const b = addMedia(p, media.img!, { track: 'main', magnetic: true });
  assert.equal(get(p, a).out, 4.466667);
  assert.equal(get(p, b).start, 4.466667);
  assert.equal(get(p, b).out, 4);
  check(p);
});

test('addMedia inserts at a cut when magnetic and moves the rest along', () => {
  const p = project({ clips: [clip('a', 0, 5), clip('b', 5, 5)], titles: [title('t', 6, 7)], audio: [sound('m', 0, 30, { role: 'music' })] });
  const id = addMedia(p, media.w!, { track: 'main', time: 4.6, magnetic: true });
  assert.deepEqual(starts(p), [['a', 0, 5], [id, 5, 8], ['b', 8, 13]]);
  assert.equal(get(p, 't').start, 9);
  assert.equal(get(p, 'm').start, 0, 'music stays');
  check(p);
});

test('inserting at the very start keeps beds in place and extends a full-length graphic', () => {
  const p = project({
    clips: [clip('a', 0, 5), clip('b', 5, 5)],
    audio: [sound('m', 0, 10, { role: 'music' }), sound('fx', 0, 0.5, { role: 'sfx', track: 1, mediaId: 'pop' })],
    titles: [title('wm', 0, 10), title('hello', 0, 2)],
  });
  addMedia(p, media.w!, { track: 'main', time: 0, magnetic: true });
  assert.equal(get(p, 'm').start, 0);
  assert.equal(get(p, 'fx').start, 3, 'a sound effect stays with its clip');
  assert.deepEqual([get(p, 'wm').start, get(p, 'wm').end], [0, 13]);
  assert.deepEqual([get(p, 'hello').start, get(p, 'hello').end], [3, 5]);
  check(p);
});

test('addMedia picks free lanes for overlays and sound', () => {
  const p = project();
  const o1 = addMedia(p, media.w!, { track: 'overlay', time: 0, magnetic: true });
  const o2 = addMedia(p, media.w!, { track: 'overlay', time: 1, lane: 1, magnetic: true });
  assert.equal(get(p, o1).track, 1);
  assert.equal(get(p, o2).track, 2);
  const a1 = addMedia(p, media.song!, { track: 'main', time: 0, magnetic: true });
  const a2 = addMedia(p, media.pop!, { track: 'audio', time: 0, magnetic: true });
  assert.equal(findItem(p, a1)!.kind, 'audio');
  assert.equal(get(p, a1).role, 'music');
  assert.equal(get(p, a2).track, 1);
  check(p);
});

test('locked tracks are never touched', () => {
  const p = project({ clips: [clip('a', 0, 5), clip('b', 5, 5)], titles: [title('t', 6, 7)], audio: [sound('s', 6, 2)] });
  setTrackFlag(p, 'titles', 'locked', true);
  setTrackFlag(p, 'audio-0', 'locked', true);
  deleteItems(p, ['a', 't'], { magnetic: true, media });
  assert.equal(get(p, 'b').start, 0);
  assert.equal(get(p, 't').start, 6, 'locked title neither deleted nor rippled');
  assert.equal(get(p, 's').start, 6);
  assert.equal(splitItem(p, media, 't', 6.5), null);
  moveItem(p, 's', 0, { magnetic: true });
  trimItem(p, media, 's', 'end', 6.5, { magnetic: true });
  assert.deepEqual([get(p, 's').start, get(p, 's').out], [6, 2]);
  setTrackFlag(p, 'main', 'locked', true);
  deleteItems(p, ['b'], { magnetic: true });
  splitItem(p, media, 'b', 2);
  setSpeed(p, 'b', 2, { magnetic: true });
  moveMain(p, ['b'], 0);
  rippleDeleteRanges(p, media, [{ start: 0, end: 2 }]);
  assert.deepEqual(starts(p), [['b', 0, 5]]);
  const id = addMedia(p, media.w!, { track: 'main', magnetic: true });
  assert.equal(findItem(p, id)!.kind, 'overlay', 'a locked main track sends new footage above');
  setTrackFlag(p, 'titles', 'locked', false);
  setTrackFlag(p, 'audio-0', 'locked', false);
  setTrackFlag(p, 'main', 'locked', false);
  assert.equal(p.tracks, undefined, 'no empty flag objects are left behind');
});

test('deleting nothing changes nothing (no empty lists appear)', () => {
  const p = project({ clips: [clip('a', 0, 5)] });
  const before = JSON.stringify(p);
  deleteItems(p, ['nope'], { magnetic: true });
  assert.equal(JSON.stringify(p), before);
});

test('ripple delete removes connected items, keeps music, shifts the rest', () => {
  const p = project({
    clips: [clip('a', 0, 4), clip('b', 4, 4), clip('c', 8, 4)],
    titles: [title('tb', 5, 6), title('tc', 9, 10), title('span', 3, 5)],
    audio: [sound('m', 0, 30), sound('fx', 6, 0.5, { track: 1, role: 'sfx', mediaId: 'pop' })],
    markers: [{ id: 'm1', t: 10 }, { id: 'm2', t: 5 }],
  });
  deleteItems(p, ['b'], { magnetic: true, media });
  assert.deepEqual(starts(p), [['a', 0, 4], ['c', 4, 8]]);
  assert.equal(findItem(p, 'tb'), null);
  assert.equal(findItem(p, 'fx'), null);
  assert.equal(get(p, 'tc').start, 5);
  assert.deepEqual([get(p, 'span').start, get(p, 'span').end], [3, 4]);
  assert.equal(get(p, 'm').start, 0);
  assert.deepEqual(p.markers!.map((m) => m.t), [6, 4]);
  check(p);
});

test('ripple delete trims the head of B-roll that reaches into the next clip', () => {
  const p = project({ clips: [clip('a', 0, 4), clip('b', 4, 4)], overlays: [{ ...clip('o', 3, 3), track: 1 }] });
  deleteItems(p, ['a'], { magnetic: true, media });
  assert.equal(get(p, 'o').start, 0);
  assert.equal(get(p, 'o').in, 1, 'the second of footage over the removed clip is gone');
  assert.equal(clipEnd(get(p, 'o')), 2);
  check(p);
});

test('plain delete leaves a gap and closeGaps removes it, carrying titles', () => {
  const p = project({ clips: [clip('a', 0, 4), clip('b', 4, 4), clip('c', 8, 4)], titles: [title('tc', 9, 10)] });
  deleteItems(p, ['b'], { magnetic: false });
  assert.deepEqual(starts(p), [['a', 0, 4], ['c', 8, 12]]);
  closeGaps(p);
  assert.deepEqual(starts(p), [['a', 0, 4], ['c', 4, 8]]);
  assert.equal(get(p, 'tc').start, 5);
});

test('split keeps the picture continuous, keyframes included', () => {
  const p = project({
    clips: [clip('a', 1, 6, { in: 2, out: 14, speed: 2, fadeIn: 1, fadeOut: 1, transition: { type: 'dissolve', duration: 1 }, keyframes: { scale: [{ t: 0, v: 1 }, { t: 6, v: 2 }] } })],
  });
  const id = splitItem(p, media, 'a', 3)!;
  const a = get(p, 'a'), b = get(p, id);
  assert.deepEqual([a.start, a.in, a.out, a.fadeIn, a.fadeOut], [1, 2, 6, 1, 0]);
  assert.deepEqual([b.start, b.in, b.out, b.fadeIn, b.fadeOut], [3, 6, 14, 0, 1]);
  assert.equal(clipEnd(a), b.start);
  assert.equal(b.transition, null);
  assert.ok(Math.abs(keyframeValue(a.keyframes.scale, 2, 0) - 4 / 3) < 1e-6);
  assert.ok(Math.abs(keyframeValue(b.keyframes.scale, 0, 0) - 4 / 3) < 1e-6);
  assert.equal(keyframeValue(b.keyframes.scale, 4, 0), 2);
  assert.equal(splitItem(p, media, 'a', 1), null);
  assert.equal(splitItem(p, media, 'a', 1.001), null, 'less than a frame is no split');
  check(p);
});

test('splitting a still and a caption', () => {
  const p = project({
    clips: [clip('i', 0, 6, { mediaId: 'img', speed: 2, out: 12 })],
    captions: [{ id: 'k', start: 0, end: 4, text: 'one two three four', words: ['one', 'two', 'three', 'four'].map((text, i) => ({ text, start: i, end: i + 1 })) }, { id: 'n', start: 4, end: 6, text: 'no word times' }],
  });
  const id = splitItem(p, media, 'i', 2)!;
  assert.equal(clipDuration(get(p, 'i')), 2);
  assert.equal(clipDuration(get(p, id)), 4);
  const k = splitItem(p, media, 'k', 2)!;
  assert.equal(get(p, 'k').text, 'one two');
  assert.equal(get(p, k).text, 'three four');
  const n = splitItem(p, media, 'n', 5)!;
  assert.equal(`${get(p, 'n').text}|${get(p, n).text}`, 'no word|times');
  check(p);
});

test('ripple trim of the end moves what follows and stops at the source', () => {
  const p = project({ clips: [clip('a', 0, 2, { mediaId: 'w' }), clip('b', 2, 4)], titles: [title('tb', 3, 4)] });
  trimItem(p, media, 'a', 'end', 9, { magnetic: true });
  assert.deepEqual(starts(p), [['a', 0, 3], ['b', 3, 7]]);
  assert.equal(get(p, 'tb').start, 4);
  trimItem(p, media, 'a', 'end', 1, { magnetic: true });
  assert.deepEqual(starts(p), [['a', 0, 1], ['b', 1, 5]]);
  assert.equal(get(p, 'tb').start, 2);
  check(p);
});

test('ripple trim of the start keeps titles on the same footage', () => {
  const p = project({
    clips: [clip('a', 0, 10), clip('b', 10, 4)],
    titles: [title('in', 4, 5), title('gone', 0.5, 1.5), title('next', 11, 12)],
    audio: [sound('m', 0, 30)],
    overlays: [{ ...clip('o', 6, 1), track: 1 }],
  });
  trimItem(p, media, 'a', 'start', 2, { magnetic: true });
  assert.deepEqual(starts(p), [['a', 0, 8], ['b', 8, 12]]);
  assert.equal(get(p, 'a').in, 2);
  assert.equal(get(p, 'in').start, 2);
  assert.equal(findItem(p, 'gone'), null);
  assert.equal(get(p, 'next').start, 9);
  assert.equal(get(p, 'o').start, 4);
  assert.equal(get(p, 'm').start, 0);
  // and back out again: dragging left restores footage and pushes things along
  trimItem(p, media, 'a', 'start', -2, { magnetic: true });
  assert.equal(get(p, 'a').in, 0);
  assert.deepEqual(starts(p), [['a', 0, 10], ['b', 10, 14]]);
  assert.equal(get(p, 'in').start, 4);
  assert.equal(get(p, 'o').start, 6);
  assert.equal(get(p, 'm').start, 0);
  check(p);
});

test('trim without ripple stops at the neighbours', () => {
  const p = project({ clips: [clip('a', 0, 3), clip('b', 5, 3, { in: 10, out: 13 })] });
  trimItem(p, media, 'b', 'start', 1, { magnetic: false });
  assert.deepEqual([get(p, 'b').start, get(p, 'b').in], [3, 8]);
  trimItem(p, media, 'a', 'end', 9, { magnetic: false });
  assert.equal(clipEnd(get(p, 'a')), 3);
  trimItem(p, media, 'b', 'start', 100, { magnetic: false });
  assert.ok(Math.abs(clipDuration(get(p, 'b')) - 1 / 30) < 1e-5, 'never shorter than a frame');
  check(p);
});

test('trim of overlay and sound stays inside its lane; titles are free', () => {
  const p = project({
    audio: [sound('a', 0, 2), sound('b', 4, 2, { in: 10, out: 12 })],
    titles: [title('t', 2, 3)],
  });
  trimItem(p, media, 'a', 'end', 20, { magnetic: true });
  assert.equal(clipEnd(get(p, 'a')), 4);
  trimItem(p, media, 'b', 'start', 0, { magnetic: true });
  assert.equal(get(p, 'b').start, 4);
  trimItem(p, media, 't', 'start', -3, { magnetic: true });
  assert.equal(get(p, 't').start, 0);
  trimItem(p, media, 't', 'end', 50, { magnetic: true });
  assert.equal(get(p, 't').end, 50);
  check(p);
});

test('captions never overlap when trimmed and their text follows their words', () => {
  const words = ['a', 'b', 'c'].map((text, i) => ({ text, start: 2 + i, end: 3 + i }));
  const p = project({ captions: [{ id: 'x', start: 0, end: 2, text: 'x' }, { id: 'y', start: 2, end: 5, text: 'a b c', words }] });
  trimItem(p, media, 'x', 'end', 4, { magnetic: true });
  assert.equal(get(p, 'x').end, 2);
  trimItem(p, media, 'y', 'end', 3.5, { magnetic: true });
  assert.equal(get(p, 'y').text, 'a b');
});

test('magnetic reorder keeps the order logic and the connections', () => {
  const p = project({
    clips: [clip('a', 0, 4), clip('b', 4, 2), clip('c', 6, 3)],
    titles: [title('ta', 1, 2)],
    audio: [sound('m', 0, 20, { role: 'music' })],
    overlays: [{ ...clip('logo', 0, 9), track: 1 }],
  });
  moveItem(p, 'a', 3.5, { magnetic: true });
  assert.deepEqual(starts(p), [['b', 0, 2], ['a', 2, 6], ['c', 6, 9]]);
  assert.equal(get(p, 'ta').start, 3);
  assert.equal(get(p, 'm').start, 0, 'music does not travel with the first clip');
  assert.equal(get(p, 'logo').start, 0, 'nor does a full-length overlay');
  moveMain(p, ['b', 'c'], 1);
  assert.deepEqual(p.clips.map((c) => c.id), ['a', 'b', 'c']);
  assert.equal(get(p, 'ta').start, 1);
  check(p);
});

test('free placement on the main track takes the nearest free spot', () => {
  const p = project({ clips: [clip('a', 0, 4), clip('b', 10, 2)] });
  moveItem(p, 'b', 3, { magnetic: false });
  assert.equal(get(p, 'b').start, 4);
  moveItem(p, 'b', 20, { magnetic: false });
  assert.equal(get(p, 'b').start, 20);
  check(p);
});

test('main to overlay and back keeps what sits on the clip', () => {
  const p = project({ clips: [clip('a', 0, 4), clip('b', 4, 3), clip('c', 7, 5)], titles: [title('tb', 5, 6), title('tc', 8, 9)] });
  moveItem(p, 'b', 6, { magnetic: true, track: 'overlay' });
  assert.deepEqual(starts(p), [['a', 0, 4], ['c', 4, 9]]);
  assert.equal(findItem(p, 'b')!.kind, 'overlay');
  assert.equal(get(p, 'b').start, 6);
  assert.equal(get(p, 'tb').start, 7, 'its title came along');
  assert.equal(get(p, 'tc').start, 5);
  check(p);
  moveItem(p, 'b', 4.1, { magnetic: true, track: 'main' });
  assert.deepEqual(starts(p), [['a', 0, 4], ['b', 4, 7], ['c', 7, 12]]);
  assert.equal(findItem(p, 'b')!.kind, 'clip');
  check(p);
});

test('overlays and sounds move to a free lane instead of overlapping', () => {
  const p = project({ overlays: [{ ...clip('a', 0, 3), track: 1 }, { ...clip('b', 5, 3), track: 1 }], audio: [sound('x', 0, 3), sound('y', 5, 3)] });
  moveItem(p, 'b', 1, { magnetic: true });
  assert.equal(get(p, 'b').track, 2);
  moveItem(p, 'y', 1, { magnetic: true });
  assert.equal(get(p, 'y').track, 1);
  check(p);
});

test('moveItems moves a group together and never before zero', () => {
  const p = project({ titles: [title('t', 2, 3)], audio: [sound('s', 3, 1), sound('k', 6, 1)], clips: [clip('a', 0, 4)] });
  assert.equal(moveItems(p, ['t', 's', 'a'], -10, { magnetic: true }), -2);
  assert.deepEqual([get(p, 't').start, get(p, 's').start, get(p, 'a').start], [0, 1, 0]);
  moveItems(p, ['t', 's'], 5, { magnetic: true });
  assert.equal(get(p, 's').start, 6);
  assert.equal(get(p, 's').track, 1, 'dropped onto k, so it takes the next lane');
  moveItems(p, ['a'], 2, { magnetic: false });
  assert.equal(get(p, 'a').start, 2);
  check(p);
});

test('speed keeps cuts on the grid and carries titles and markers', () => {
  const p = project({
    clips: [clip('a', 0, 10, { keyframes: { x: [{ t: 8, v: 1 }] } }), clip('b', 10, 4)],
    titles: [title('t', 4, 6), title('after', 11, 12)],
    markers: [{ id: 'm', t: 5 }],
    captions: [{ id: 'k', start: 2, end: 4, text: 'hi yo', words: [{ text: 'hi', start: 2, end: 3 }, { text: 'yo', start: 3, end: 4 }] }],
  });
  setSpeed(p, 'a', 2, { magnetic: true });
  assert.deepEqual(starts(p), [['a', 0, 5], ['b', 5, 9]]);
  assert.deepEqual([get(p, 't').start, get(p, 't').end], [2, 3]);
  assert.equal(get(p, 'after').start, 6);
  assert.equal(p.markers![0].t, 2.5);
  assert.deepEqual(get(p, 'k').words.map((w: any) => w.start), [1, 1.5]);
  assert.equal(get(p, 'a').keyframes.x[0].t, 4);
  setSpeed(p, 'a', 3, { magnetic: true });
  const end = clipEnd(get(p, 'a'));
  assert.ok(Math.abs(end * 30 - Math.round(end * 30)) < 1e-4, 'cut on a frame');
  assert.ok(Math.abs(get(p, 'b').start - end) < 1e-6);
  setSpeed(p, 'a', 99, { magnetic: true });
  assert.equal(get(p, 'a').speed, 8);
  check(p);
});

test('slowing a sound down moves it to a free lane', () => {
  const p = project({ audio: [sound('a', 0, 3), sound('b', 3, 3)] });
  setSpeed(p, 'a', 0.5, { magnetic: true });
  assert.equal(get(p, 'a').track, 1);
  check(p);
});

test('rippleDeleteRanges cuts pictures, captions and detached speech together', () => {
  const p = project({
    clips: [clip('a', 0, 20)],
    audio: [sound('voice', 0, 20, { role: 'voice', mediaId: 'v', track: 1 }), sound('music', 0, 20, { role: 'music' })],
    captions: [{ id: 'k', start: 4, end: 8, text: 'a b c d', words: ['a', 'b', 'c', 'd'].map((text, i) => ({ text, start: 4 + i, end: 5 + i })) }],
  });
  rippleDeleteRanges(p, media, [{ start: 5, end: 7 }, { start: 12, end: 13 }, { start: 12.5, end: 14 }]);
  assert.equal(mainEnd(p), 16);
  assert.equal(p.clips.length, 3);
  const voice = p.audio.filter((a) => a.role === 'voice');
  assert.equal(voice.length, 3);
  assert.deepEqual(voice.map((a) => [a.start, a.in]), p.clips.map((c) => [c.start, c.in]), 'speech stays in sync');
  // the music is not cut up under the speech; it still ends where the picture does
  assert.deepEqual([get(p, 'music').start, get(p, 'music').in, get(p, 'music').out], [0, 0, 16]);
  assert.equal(p.captions!.map((c) => c.text).join(' | '), 'a | d');
  assert.equal(p.captions!.at(-1)!.words![0].start, 5);
  check(p);
});

test('liftRange removes content and leaves the gap', () => {
  const p = project({ clips: [clip('a', 0, 10)], audio: [sound('m', 0, 10)], titles: [title('t', 4, 5)] });
  liftRange(p, media, 3, 6);
  assert.deepEqual(starts(p).map((s) => s.slice(1)), [[0, 3], [6, 10]]);
  assert.equal(p.titles.length, 0);
  assert.equal(p.audio.length, 1);
  check(p);
});

test('copy, paste and duplicate keep relative positions without double shifts', () => {
  const p = project({ clips: [clip('a', 0, 4), clip('b', 4, 4)], titles: [title('t', 1, 2)], audio: [sound('s', 0.5, 1)] });
  const copied = copyItems(p, ['t', 'a', 's']);
  const ids = pasteItems(p, copied, 4, { magnetic: true });
  assert.equal(ids.length, 3);
  assert.deepEqual(p.clips.map((c) => c.start), [0, 4, 8]);
  const pastedTitle = p.titles.find((t) => t.id !== 't')!;
  assert.equal(pastedTitle.start, 5);
  assert.equal(p.audio.find((a) => a.id !== 's')!.start, 4.5);
  check(p);
  const dup = duplicateItems(p, ['s'], { magnetic: true });
  assert.equal(get(p, dup[0]).start, 1.5);
  const o = project({ overlays: [{ ...clip('o', 0, 3), track: 1 }] });
  const [x] = pasteItems(o, copyItems(o, ['o']), 1, { magnetic: true });
  assert.equal(get(o, x).track, 2);
  check(o);
});

test('detach audio mutes the clip and copies speed and volume keyframes', () => {
  const p = project({ clips: [clip('a', 0, 4, { speed: 2, out: 8, volume: 0.5, keyframes: { volume: [{ t: 0, v: 0 }], x: [{ t: 0, v: 1 }] } })], audio: [sound('s', 0, 9)] });
  const id = detachAudio(p, 'a')!;
  const a = get(p, id);
  assert.equal(get(p, 'a').muted, true);
  assert.deepEqual([a.speed, a.volume, a.role, a.track], [2, 0.5, 'voice', 1]);
  assert.deepEqual(Object.keys(a.keyframes), ['volume']);
  assert.equal(detachAudio(p, 'a'), null, 'nothing left to detach');
  check(p);
});

test('sound dragged back to a picture track becomes a clip again', () => {
  const p = project({ clips: [clip('a', 0, 4)], audio: [sound('v', 6, 2, { mediaId: 'v', role: 'voice' }), sound('m', 0, 2)] });
  assert.equal(clipFromSound(p, media, 'm', { track: 'overlay', time: 1, magnetic: true }), null, 'music has no picture');
  const id = clipFromSound(p, media, 'v', { track: 'overlay', lane: 1, time: 1, magnetic: true })!;
  assert.equal(findItem(p, id)!.kind, 'overlay');
  assert.equal(findItem(p, 'v'), null);
  assert.equal(get(p, id).role, undefined);
  check(p);
});

test('freeze frame goes between the halves, on main and on overlays', () => {
  const still = item('img', 'image', null);
  const p = project({ clips: [clip('a', 0, 4, { look: { id: 'x', strength: 1 } })] });
  const id = insertStill(p, media, still, 'a', 2, 1.5, true);
  assert.deepEqual(p.clips.map((c) => [c.start, clipDuration(c)]), [[0, 2], [2, 1.5], [3.5, 2]]);
  assert.equal(get(p, id).look.id, 'x');
  check(p);
  const o = project({ overlays: [{ ...clip('o', 1, 4), track: 1 }] });
  const sid = insertStill(o, media, still, 'o', 3, 1, true);
  assert.equal(findItem(o, sid)!.kind, 'overlay');
  assert.equal(o.clips.length, 0);
  check(o);
});

test('slip changes the footage, not the place', () => {
  const p = project({ clips: [clip('a', 2, 4, { in: 10, out: 14 })] });
  slipItem(p, media, 'a', 3);
  assert.deepEqual([get(p, 'a').start, get(p, 'a').in, get(p, 'a').out], [2, 13, 17]);
  slipItem(p, media, 'a', -100);
  assert.deepEqual([get(p, 'a').in, get(p, 'a').out], [0, 4]);
  slipItem(p, media, 'a', 100);
  assert.deepEqual([get(p, 'a').in, get(p, 'a').out], [56, 60]);
  check(p);
});

test('roll moves the cut and keeps the total', () => {
  const p = project({ clips: [clip('a', 0, 4), clip('b', 4, 4, { in: 2, out: 6 }), clip('c', 8, 1)] });
  rollEdit(p, media, 'a', 'b', 5);
  assert.deepEqual(starts(p), [['a', 0, 5], ['b', 5, 8], ['c', 8, 9]]);
  assert.equal(get(p, 'b').in, 3);
  rollEdit(p, media, 'a', 'b', 0);
  assert.deepEqual(starts(p), [['a', 0, 2], ['b', 2, 8], ['c', 8, 9]], 'stops where b has no more head');
  assert.equal(get(p, 'b').in, 0);
  check(p);
});

test('replaceMedia keeps the place and ripples when the new file is shorter', () => {
  const p = project({ clips: [clip('a', 0, 6, { in: 10, out: 16 }), clip('b', 6, 2)] });
  assert.equal(replaceMedia(p, media, 'a', media.song!, true), false);
  assert.equal(replaceMedia(p, media, 'a', media.w!, true), true);
  assert.deepEqual(starts(p), [['a', 0, 3], ['b', 3, 5]]);
  check(p);
});

test('titles, shapes and markers', () => {
  const p = project();
  const t = addTitle(p, { text: 'Hi' }, 1.01);
  assert.deepEqual([get(p, t).start, get(p, t).end, get(p, t).text], [1, 4, 'Hi']);
  const s = addShape(p, { type: 'star', start: 0, end: 2 }, 5);
  assert.deepEqual([get(p, s).start, get(p, s).end], [5, 7]);
  const m = addMarker(p, 2);
  assert.equal(addMarker(p, 2.001), m);
  assert.equal(p.markers!.length, 1);
});

test('maxTransition needs a clip right before', () => {
  const p = project({ clips: [clip('a', 0, 2), clip('b', 2, 5), clip('c', 8, 5)] });
  assert.equal(maxTransition(p, 'b'), 2);
  assert.equal(maxTransition(p, 'a'), 0);
  assert.equal(maxTransition(p, 'c'), 0);
});

test('silentRanges maps source silence to the timeline, honouring speed and padding', () => {
  const rms = Array.from({ length: 500 }, (_, i) => (i >= 100 && i < 200 ? 0.001 : 0.3));
  const got = silentRanges(clip('a', 10, 5, { in: 0, out: 10, speed: 2 }), rms, 0.02, 0.5, 0.1);
  assert.equal(got.length, 1);
  assert.ok(Math.abs(got[0].start - 11.05) < 1e-6 && Math.abs(got[0].end - 11.95) < 1e-6);
});

// ------------------------------------------------------------------ random editing sessions

function random(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

test('thousands of random edits never break the timeline', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rnd = random(seed);
    const pick = <T>(list: T[]) => list[Math.floor(rnd() * list.length)];
    const p = project();
    for (let i = 0; i < 4; i++) addMedia(p, pick([media.v!, media.w!, media.img!]), { track: 'main', magnetic: true });
    const log: string[] = [];
    for (let step = 0; step < 90; step++) {
      const magnetic = rnd() < 0.7;
      const all = [...p.clips, ...(p.overlays ?? []), ...p.audio, ...p.titles, ...(p.captions ?? [])] as { id: string }[];
      const any = all.length ? pick(all).id : 'none';
      const t = snapFrame(p, rnd() * (projectDuration(p) + 3));
      const op = Math.floor(rnd() * 17);
      log.push(`${op}:${any}:${t}:${magnetic}`);
      const label = `seed ${seed} step ${step} [${log.slice(-4).join(' ')}]`;
      switch (op) {
        case 0: addMedia(p, pick(Object.values(media) as MediaItem[]), { track: pick(['main', 'overlay', 'audio'] as const), time: t, magnetic }); break;
        case 1: splitItem(p, media, any, t); break;
        case 2: trimItem(p, media, any, pick(['start', 'end'] as const), t, { magnetic }); break;
        case 3: moveItem(p, any, t, { magnetic, track: rnd() < 0.3 ? pick(['main', 'overlay'] as const) : undefined, lane: rnd() < 0.3 ? 1 + Math.floor(rnd() * 3) : undefined }); break;
        case 4: deleteItems(p, [any], { magnetic, media }); break;
        case 5: setSpeed(p, any, pick([0.25, 0.5, 1, 1.5, 2, 3, 8]), { magnetic }); break;
        case 6: pasteItems(p, copyItems(p, [any, all.length ? pick(all).id : 'none']), t, { magnetic }); break;
        case 7: duplicateItems(p, [any], { magnetic }); break;
        case 8: detachAudio(p, any); break;
        case 9: closeGaps(p); break;
        case 10: rippleDeleteRanges(p, media, [{ start: t, end: t + rnd() * 3 }]); break;
        case 11: liftRange(p, media, t, t + rnd() * 3); break;
        case 12: moveItems(p, [any, all.length ? pick(all).id : 'none'], rnd() * 8 - 4, { magnetic, laneDelta: Math.floor(rnd() * 3) - 1 }); break;
        case 13: slipItem(p, media, any, rnd() * 10 - 5); break;
        case 14: {
          const i = Math.floor(rnd() * Math.max(1, p.clips.length - 1));
          if (p.clips[i + 1]) rollEdit(p, media, p.clips[i].id, p.clips[i + 1].id, t);
          break;
        }
        case 15: addTitle(p, {}, t); break;
        case 16: moveMain(p, [any], Math.floor(rnd() * (p.clips.length + 1))); break;
      }
      check(p, label);
    }
  }
});

test('trimming and rolling against the end of a file keeps every cut on a frame', () => {
  const media: MediaById = { odd: item('odd', 'video', 8.008) };
  const p = project({ clips: [
    clip('a', 0, 4, { mediaId: 'odd', speed: 2 }),
    clip('b', 2, 5, { mediaId: 'odd', in: 1.0033, out: 4.0033 }),
  ] });
  const onFrame = (t: number) => Math.abs(t * 30 - Math.round(t * 30)) < 1e-4;
  const rolled = structuredClone(p);
  rollEdit(rolled, media, 'a', 'b', 5);
  assert.ok(onFrame(rolled.clips[1].start), `rolled to ${rolled.clips[1].start}`);
  assert.ok(rolled.clips[0].out <= 8.008);
  const trimmed = structuredClone(p);
  trimItem(trimmed, media, 'a', 'end', 20, { magnetic: true });
  assert.ok(onFrame(trimmed.clips[1].start), `rippled to ${trimmed.clips[1].start}`);
  assert.ok(trimmed.clips[0].out <= 8.008);
  trimItem(trimmed, media, 'b', 'start', -20, { magnetic: true });
  const b = trimmed.clips[1];
  assert.ok(b.in >= 0 && b.in < 1 / 30, `in ${b.in}`);
  assert.ok(onFrame(b.start + (b.out - b.in)), `end ${b.start + (b.out - b.in)}`);
});

test('cutting a range next to an off-frame cut leaves nothing overlapping', () => {
  // two clips of 2.503 s at 30 fps: the cut between them is 3 ms past a frame
  const two = () => project({ clips: [clip('a', 0, 2.503), clip('b', 2.503, 2.503, { in: 2.503, out: 5.006 })] });
  for (const [from, to] of [[2.5, 3.5], [1.5, 2.5], [2.5, 2.5 + 1 / 30], [1, 4]]) {
    const cut = two();
    rippleDeleteRanges(cut, media, [{ start: from, end: to }]);
    check(cut, `ripple ${from}-${to}`);
    assert.ok(Math.abs(mainEnd(cut) - (5.006 - (to - from))) < 0.04, `length ${mainEnd(cut)}`);
    for (let i = 1; i < cut.clips.length; i++) assert.ok(Math.abs(cut.clips[i].start - clipEnd(cut.clips[i - 1])) < 1e-4, 'no gap');
    const lifted = two();
    liftRange(lifted, media, from, to);
    check(lifted, `lift ${from}-${to}`);
    assert.ok(lifted.clips.every((c) => clipDuration(c) >= 1 / 30 - 1e-4), 'no crumbs');
  }
});

test('a replaced or added file never puts a cut between frames', () => {
  const onFrame = (t: number) => Math.abs(t * 30 - Math.round(t * 30)) < 1e-4;
  const p = project({ clips: [clip('a', 0, 4), clip('b', 4, 2)] });
  replaceMedia(p, media, 'a', item('short', 'video', 2.503), true);
  assert.ok(onFrame(p.clips[1].start), `b starts at ${p.clips[1].start}`);
  const q = project({ fps: 29.97 });
  addMedia(q, media.img!, { track: 'main', magnetic: true });
  assert.ok(Math.abs(mainEnd(q) * 29.97 - 120) < 1e-3, `4 s still is 120 frames, not ${mainEnd(q) * 29.97}`);
  const part = project();
  const id = addMedia(part, media.v!, { track: 'main', magnetic: true, part: { from: 1.0012, to: 3.4567 } });
  assert.equal(get(part, id).in, 1.001);
  assert.ok(onFrame(mainEnd(part)), `part ends at ${mainEnd(part)}`);
});

test('a main track that overlaps is healed instead of refused', () => {
  const p = project({ clips: [clip('a', 0, 2.503), clip('b', 2.5, 2), clip('c', 3, 1)] });
  healMain(p);
  check(p);
  assert.equal(clipEnd(p.clips[0]), 2.5, 'a few milliseconds come off the clip before');
});

test('duplicating, pasting and moving captions never stacks them', () => {
  const caption = (id: string, start: number, end: number) => ({ id, start, end, text: id });
  const spans = (p: ProjectData) => [...p.captions!].sort((a, b) => a.start - b.start).map((c) => [c.start, c.end]);
  const free = (p: ProjectData) => spans(p).every((c, i, all) => !i || c[0] >= all[i - 1][1] - 1e-4);
  const p = project({ captions: [caption('a', 1, 2), caption('b', 2, 3), caption('c', 5, 6)] });
  const [copy] = duplicateItems(p, ['a'], { magnetic: true });
  assert.ok(free(p), JSON.stringify(spans(p)));
  assert.deepEqual([get(p, copy).start, get(p, copy).end], [3, 4], 'the next free second');
  pasteItems(p, copyItems(p, ['a']), 4.3, { magnetic: true });
  assert.ok(free(p), JSON.stringify(spans(p)));
  moveItem(p, 'a', 2.5, { magnetic: true });
  assert.ok(free(p), JSON.stringify(spans(p)));
  moveItems(p, ['b'], 3, { magnetic: true });
  assert.ok(free(p), JSON.stringify(spans(p)));
});

test('freeze frame on a free main track opens a gap where the playhead is', () => {
  const still = item('img', 'image', null);
  const p = project({ clips: [clip('a', 0, 4), clip('b', 4, 4)] });
  const id = insertStill(p, media, still, 'a', 2, 2, false);
  assert.equal(get(p, id).start, 2);
  assert.deepEqual(p.clips.map((c) => [c.start, +clipEnd(c).toFixed(4)]), [[0, 2], [2, 4], [4, 6], [6, 10]]);
  check(p);
});

test('rolling between clips shorter than a frame changes nothing', () => {
  const p = project({ clips: [clip('a', 0, 0.01), clip('b', 0.01, 0.01)] });
  const before = structuredClone(p);
  rollEdit(p, media, 'a', 'b', 0.8);
  assert.deepEqual(p, before);
});

test('cleaning up speech leaves no blink of picture between two cuts', () => {
  const p = project({ clips: [clip('a', 0, 4), clip('b', 4, 4)] });
  const words = [{ start: 6, end: 6.3 }];
  // close cuts become one, and a cut ending just before a clip boundary reaches it
  assert.deepEqual(swallowSlivers(p, [{ start: 1, end: 2 }, { start: 2.1, end: 3.9 }], words), [{ start: 1, end: 4 }]);
  // but never over something that is said
  assert.deepEqual(swallowSlivers(p, [{ start: 5, end: 5.9 }, { start: 6.35, end: 7 }], [{ start: 6, end: 6.3 }]), [{ start: 5, end: 5.9 }, { start: 6.35, end: 7 }]);
});
