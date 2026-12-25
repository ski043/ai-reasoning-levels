// Taking one part of the video for a Short, and putting footage in exactly at the playhead.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addMedia, extractRange, healMain, mainEnd } from '../../web/src/state/ops.ts';
import { clipDuration, clipEnd } from '../../shared/timeline.ts';
import type { AudioClip, Clip, MediaItem, ProjectData } from '../../shared/types.ts';

const item = (id: string, type: MediaItem['type'], duration: number | null): MediaItem => ({
  id, name: id, type, duration, width: 1920, height: 1080, hasAudio: type !== 'image', status: 'ready', progress: 1,
  createdAt: '', size: 1, fps: 30,
});
const media: Record<string, MediaItem> = { v: item('v', 'video', 60), img: item('img', 'image', null), song: item('song', 'audio', 90) };
const clip = (id: string, start: number, dur: number, extra: Partial<Clip> = {}): Clip => ({
  id, mediaId: 'v', start, in: 0, out: dur, volume: 1, fadeIn: 0, fadeOut: 0, ...extra,
});
const project = (extra: Partial<ProjectData> = {}): ProjectData => ({
  name: 't', width: 1920, height: 1080, fps: 30, clips: [], overlays: [], audio: [], titles: [], captions: [], ...extra,
});
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is not ${b}`);

test('a part of the video becomes a video of its own, with everything that plays in it', () => {
  const p = project({
    clips: [clip('a', 0, 10), clip('b', 10, 10, { transition: { type: 'dissolve', duration: 0.5 } }), clip('c', 20, 10, { mediaId: 'img' })],
    overlays: [{ ...clip('o', 8, 4), track: 1 }, { ...clip('gone', 25, 2), track: 1 }],
    audio: [{ ...clip('m', 0, 30), mediaId: 'song', role: 'music', track: 0, fadeOut: 3 } as AudioClip],
    titles: [{ id: 't', text: 'Hi', start: 4, end: 7, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }],
    captions: [{
      id: 'w', start: 4, end: 8, text: 'one two three',
      words: [{ text: 'one', start: 4, end: 4.8 }, { text: 'two', start: 6, end: 6.5 }, { text: 'three', start: 7, end: 8 }],
    }],
    markers: [{ id: 'k', t: 3 }, { id: 'l', t: 12 }],
  });
  const before = JSON.stringify(p);
  const part = extractRange(p, media, 5, 25);
  assert.equal(JSON.stringify(p), before, 'the original is not touched');
  close(mainEnd(part), 20);
  assert.deepEqual(part.clips.map((c) => [c.start, c.in, c.out]), [[0, 5, 10], [5, 0, 10], [15, 0, 5]]);
  assert.equal(part.overlays!.length, 1);
  close(part.overlays![0].start, 3);
  close(clipEnd(part.audio[0]), 20);
  close(part.audio[0].in, 5);
  assert.ok(part.audio[0].fadeOut > 0, 'the music fades out where the part ends');
  assert.deepEqual([part.titles[0].start, part.titles[0].end], [0, 2]);
  assert.equal(part.captions![0].text, 'two three');
  close(part.captions![0].words![0].start, 1);
  assert.deepEqual(part.markers, [{ id: 'l', t: 7 }]);
});

test('a few frames of the clip next door do not come along', () => {
  const p = project({ clips: [clip('a', 0, 10), clip('b', 10, 10), clip('c', 20, 10)] });
  const part = extractRange(p, media, 9.95, 20.05);
  assert.equal(part.clips.length, 1);
  assert.equal(part.clips[0].id, 'b');
  close(clipDuration(part.clips[0]), 10);
});

test('insert at the playhead splits the clip there instead of jumping to a cut', () => {
  for (const magnetic of [true, false]) {
    const p = project({ clips: [clip('a', 0, 10)] });
    addMedia(p, media.img, { track: 'main', time: 4, split: true, magnetic, media });
    healMain(p);
    const [first, inserted, rest] = p.clips;
    close(clipEnd(first), 4);
    assert.equal(inserted.mediaId, 'img');
    close(inserted.start, 4);
    close(rest.start, clipEnd(inserted));
    close(rest.in, 4);
    close(mainEnd(p), 10 + clipDuration(inserted));
  }
});

test('inserted at a cut or past the end, nothing is split; dropping still goes to a cut', () => {
  const at = (time: number, split: boolean) => {
    const p = project({ clips: [clip('a', 0, 10), clip('b', 10, 10)] });
    addMedia(p, media.img, { track: 'main', time, split, magnetic: true, media });
    return p.clips.map((c) => c.mediaId + ':' + c.start);
  };
  assert.deepEqual(at(10, true), ['v:0', 'img:10', 'v:14']);
  assert.deepEqual(at(99, true), ['v:0', 'v:10', 'img:20']);
  assert.deepEqual(at(4, false), ['img:0', 'v:4', 'v:14']);
});

test('inserted into a gap on a free main track, later footage stays where it is', () => {
  const p = project({ clips: [clip('a', 0, 4), clip('b', 20, 10)] });
  addMedia(p, media.img, { track: 'main', time: 6, split: true, magnetic: false, media });
  assert.deepEqual(p.clips.map((c) => c.start), [0, 6, 20]);
});
