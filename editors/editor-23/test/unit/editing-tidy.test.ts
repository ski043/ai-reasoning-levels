// Tidying up never leaves a flash of silent footage behind.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutRanges, normalizeRanges, swallowQuiet, voicesOf, withoutRanges } from '../../web/src/ui/cut.ts';
import { clipDuration } from '../../shared/timeline.ts';
import type { Clip, MediaItem, ProjectData } from '../../shared/types.ts';

const media: Record<string, MediaItem> = {
  v: { id: 'v', name: 'v', type: 'video', duration: 30, width: 1920, height: 1080, hasAudio: true, status: 'ready', progress: 1, createdAt: '', size: 1, fps: 30 },
};
const clip = (id: string, start: number, dur: number, extra: Partial<Clip> = {}): Clip => ({
  id, mediaId: 'v', start, in: 0, out: dur, volume: 1, fadeIn: 0, fadeOut: 0, ...extra,
});
const project = (clips: Clip[]): ProjectData => ({ name: 't', width: 1920, height: 1080, fps: 30, clips, overlays: [], audio: [], titles: [], captions: [] });
const durations = (p: ProjectData) => p.clips.map((c) => Math.round(clipDuration(c) * 100) / 100);
const silent = () => true;

test('silent slivers between cuts and at the end of the video go with them', () => {
  const p = project([clip('a', 0, 20)]);
  const words = [{ start: 1, end: 4 }, { start: 9, end: 14 }];
  // a 0.2 s piece before the second cut, and 0.267 s after the last one
  const cuts = normalizeRanges(p, [{ start: 4.3, end: 5.9 }, { start: 6.1, end: 8.8 }, { start: 14.3, end: 19.733 }], words);
  assert.equal(cuts.length, 3);
  cutRanges(p, media, swallowQuiet(p, cuts, words, silent), words);
  assert.equal(p.clips.length, 2);
  assert.ok(durations(p).every((d) => d >= 0.5), String(durations(p)));
});

test('a short piece that can be heard, or has a word in it, stays', () => {
  const p = project([clip('a', 0, 20)]);
  const cuts = [{ start: 4, end: 6 }, { start: 6.3, end: 8 }];
  assert.equal(swallowQuiet(p, cuts, [{ start: 6.05, end: 6.2 }], silent).length, 2, 'a word');
  assert.equal(swallowQuiet(p, cuts, [], () => false).length, 2, 'something to hear');
  assert.equal(swallowQuiet(p, cuts, [], silent).length, 3);
});

test('a short quiet clip that no cut touches is left alone, and a split is not a flash', () => {
  const p = project([clip('a', 0, 10), clip('b', 10, 0.3, { in: 20, out: 20.3 }), clip('c', 10.3, 5, { in: 10, out: 15 })]);
  assert.equal(swallowQuiet(p, [{ start: 2, end: 3 }], [], silent).length, 1);
  // 0.2 s before a split that goes on: not a flash, the picture runs on
  const q = project([clip('a', 0, 5), clip('b', 5, 5, { in: 5, out: 10 })]);
  assert.equal(swallowQuiet(q, [{ start: 2, end: 4.8 }], [], silent).length, 1);
});

test('where a voice-over or another picture talks there is no pause, however quiet the clip is', () => {
  const sounds: Record<string, MediaItem> = {
    ...media,
    mic: { ...media.v, id: 'mic', type: 'audio', speech: true },
    cam: { ...media.v, id: 'cam', speech: true },
    broll: { ...media.v, id: 'broll' },
  };
  const p = project([clip('a', 0, 20)]);
  p.audio = [
    { id: 'vo', mediaId: 'mic', start: 2, in: 0, out: 5, volume: 1, fadeIn: 0, fadeOut: 0, role: 'voice', track: 0 },
    { id: 'm', mediaId: 'mic', start: 0, in: 0, out: 20, volume: 1, fadeIn: 0, fadeOut: 0, role: 'music', track: 1 },
  ];
  p.overlays = [
    { ...clip('face', 10, 4, { mediaId: 'cam' }), track: 0 },
    { ...clip('street', 15, 4, { mediaId: 'broll' }), track: 0 },
  ] as ProjectData['overlays'];
  assert.deepEqual(voicesOf(p, sounds).map((v) => v.id).sort(), ['face', 'vo']);
  p.tracks = { 'overlay-0': { muted: true }, 'audio-0': { muted: true } };
  assert.deepEqual(voicesOf(p, sounds), []);
  assert.deepEqual(withoutRanges([{ start: 0, end: 20 }], [{ start: 2, end: 7 }, { start: 10, end: 14 }, { start: 19.98, end: 25 }]),
    [{ start: 0, end: 2 }, { start: 7, end: 10 }, { start: 14, end: 19.98 }]);
});
