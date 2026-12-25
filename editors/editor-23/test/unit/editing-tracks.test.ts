// Further sound tracks of a video file are part of its clips: whatever is done to the clip
// is done to them, and preview and export hear them through the same list.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeAudio } from '../../shared/audio/analysis.ts';
import { filesOf, soundItems } from '../../shared/audio/items.ts';
import { createMixer } from '../../shared/audio/mixer.ts';
import type { PcmSource } from '../../shared/audio/types.ts';
import { park, unpark } from '../../web/src/state/journal.ts';
import { addMedia, applySettings, deleteItems, detachAudio, replaceMedia, rippleDeleteRanges, setSpeed, splitItem, trimItem } from '../../web/src/state/ops.ts';
import { mapSpeech, spokenClips } from '../../web/src/ui/library/captionText.ts';
import type { Clip, MediaItem, ProjectData } from '../../shared/types.ts';

const SR = 48000;
const item = (id: string, type: 'video' | 'audio', speech?: boolean): MediaItem =>
  ({ id, name: id, type, duration: 12, width: 1280, height: 720, hasAudio: true, status: 'ready', progress: 1, createdAt: '', size: 1, fps: 30, ...(speech ? { speech } : {}) });
const media: Record<string, MediaItem> = { v: item('v', 'video'), mic: item('mic', 'audio', true), game: item('game', 'audio') };

const clip = (extra: Partial<Clip> = {}): Clip => ({
  id: 'c', mediaId: 'v', start: 0, in: 0, out: 12, volume: 1, fadeIn: 0, fadeOut: 0,
  extraSound: [{ mediaId: 'mic', volume: 0.5, voice: true }, { mediaId: 'game', volume: 1 }], ...extra,
});
const project = (clips: Clip[]): ProjectData => ({ name: 't', width: 1280, height: 720, fps: 30, clips, overlays: [], audio: [], titles: [], captions: [] });

/** a file whose level says which second of it is being heard */
const ramp = (scale: number): PcmSource => ({
  length: 12 * SR,
  read(start, count, l, r) {
    for (let i = 0; i < count; i++) l[i] = r[i] = start + i >= 0 && start + i < 12 * SR ? scale * (1 + Math.floor((start + i) / SR)) : 0;
  },
});
const sources: Record<string, PcmSource> = { v: ramp(0.001), mic: ramp(0.004), game: ramp(0.02) };
const mix = (p: ProjectData) => {
  const m = createMixer(p, media, { pcm: (id) => sources[id] ?? null, analysis: (id) => analyzeAudio(sources[id]) });
  const l = new Float32Array(m.length), r = new Float32Array(m.length);
  m.render(0, m.length, l, r);
  return (seconds: number) => l[Math.round(seconds * SR)];
};
/** what is heard when second `n` (from 1) of the video plays with every track */
const all = (n: number) => n * (0.001 + 0.004 * 0.5 + 0.02);

test('every track sounds with its clip at its own level', () => {
  const p = project([clip()]);
  assert.deepEqual(soundItems(p, media).map((s) => [s.sourceId, s.item.volume, s.role ?? '']), [['v', 1, ''], ['mic', 0.5, 'voice'], ['game', 1, 'sfx']]);
  assert.ok(Math.abs(mix(p)(2.5) - all(3)) < 1e-6);
  assert.deepEqual(filesOf(p.clips[0]), ['v', 'mic', 'game']);
  p.clips[0].muted = true;
  assert.equal(soundItems(p, media).length, 0);
});

test('cuts, splits, trims and speed changes keep the tracks with the picture', () => {
  const cut = project([clip()]);
  rippleDeleteRanges(cut, media, [{ start: 2, end: 5 }, { start: 7, end: 8 }]);
  assert.equal(cut.clips.length, 3);
  assert.ok(cut.clips.every((c) => c.extraSound?.length === 2));
  const heard = mix(cut);
  // after the cuts: seconds 1, 2, then 6 and 7, then 9 onwards
  for (const [at, second] of [[1.5, 2], [2.5, 6], [3.5, 7], [4.5, 9]] as const) assert.ok(Math.abs(heard(at) - all(second)) < 1e-6, `${at}: ${heard(at)}`);

  const edited = project([clip()]);
  const rest = splitItem(edited, media, 'c', 4)!;
  trimItem(edited, media, rest, 'start', 6, { magnetic: true });
  setSpeed(edited, 'c', 2, { magnetic: true });
  assert.ok(edited.clips.every((c) => c.extraSound?.length === 2));
  const items = soundItems(edited, media);
  for (const s of items) {
    const own = items.find((o) => !o.clip && o.item.id === (s.clip ?? s.item).id)!.item;
    assert.deepEqual([s.item.start, s.item.in, s.item.out, s.item.speed], [own.start, own.in, own.out, own.speed]);
  }
});

test('detached, the further tracks stay cut together with the video', () => {
  const p = project([clip()]);
  detachAudio(p, 'c', 0, media);
  assert.equal(p.clips[0].extraSound, undefined);
  assert.deepEqual(p.audio.map((a) => [a.mediaId, a.role, a.volume]), [['v', 'voice', 1], ['mic', 'voice', 0.5], ['game', 'sfx', 1]]);
  assert.equal(new Set(p.audio.map((a) => a.track)).size, 3);
  rippleDeleteRanges(p, media, [{ start: 2, end: 5 }]);
  assert.equal(p.audio.length, 6);
  const heard = mix(p);
  for (const [at, second] of [[1.5, 2], [2.5, 6], [8.5, 12]] as const) assert.ok(Math.abs(heard(at) - all(second)) < 1e-6, `${at}: ${heard(at)}`);
  deleteItems(p, [p.clips[0].id], { magnetic: true, media });
  assert.ok(p.audio.every((a) => a.start >= 0));
});

test('sound settings carried to other clips include the levels of the further tracks', () => {
  const p = project([clip(), { ...clip(), id: 'd', start: 12 }]);
  p.clips[0].extraSound![1].volume = 0.25;
  applySettings(p, media, p.clips[0], ['d'], ['sound']);
  assert.deepEqual(p.clips[1].extraSound!.map((x) => x.volume), [0.5, 0.25]);
});

test('a deleted track file is kept aside and comes back', () => {
  const p = project([clip()]);
  const saved = park(p, (id) => id === 'game');
  assert.deepEqual(saved.clips[0].extraSound!.map((x) => x.mediaId), ['mic']);
  assert.deepEqual(unpark(saved).clips[0].extraSound!.map((x) => x.mediaId), ['mic', 'game']);
});

test('captions and Tidy up listen to the track somebody speaks on', () => {
  // the camera sound is no speech here: the microphone track is listened to instead
  assert.deepEqual(spokenClips([clip()], media).map((c) => c.mediaId), ['mic']);
  // where the video's own sound is speech too, both are: a second person may be on the other one
  assert.deepEqual(spokenClips([clip()], { ...media, v: item('v', 'video', true) }).map((c) => c.mediaId), ['v', 'mic']);
  assert.deepEqual(spokenClips([clip({ muted: true })], media), []);
});

test('further tracks belong to their file: replacing it takes them away, a new use brings them', () => {
  const library: Record<string, MediaItem> = { ...media, w: item('w', 'video'), still: { ...item('still', 'video'), type: 'image' as const, hasAudio: false, duration: null } };
  const p = project([clip({ out: 6 }), { ...clip({ id: 'o', out: 4 }), mediaId: 'w', start: 6, extraSound: [{ mediaId: 'game', volume: 0.3 }] }]);

  replaceMedia(p, library, 'c', library.w, true);
  assert.deepEqual(p.clips[0].extraSound, [{ mediaId: 'game', volume: 0.3 }], 'the tracks of the new file');
  assert.ok(!soundItems(p, library).some((s) => s.sourceId === 'mic'), 'the old file is not heard any more');
  replaceMedia(p, library, 'c', library.still, true);
  assert.equal(p.clips[0].extraSound, undefined);

  // the video added as a sound is its first track only: nothing hidden plays along
  const q = project([clip()]);
  const id = addMedia(q, library.v, { track: 'audio', time: 0, magnetic: true });
  assert.equal((q.audio.find((a) => a.id === id) as Clip).extraSound, undefined);
  assert.equal(addMedia(q, library.v, { track: 'main', magnetic: true }) && q.clips[1].extraSound?.length, 2);
});

test('a mix and the microphone alone are captioned once, two speakers taking turns are not thinned', () => {
  const said = (text: string, start: number, end: number) => ({ text, start, end });
  const sources = spokenClips([clip({ extraSound: [{ mediaId: 'mic', volume: 1, voice: true }] })], { ...media, v: item('v', 'video', true) });
  const words = (first: ReturnType<typeof said>[], second: ReturnType<typeof said>[]) => mapSpeech(sources, { v: first, mic: second }).words.map((w) => w.text);
  // the same speech heard twice, timed a little differently
  assert.deepEqual(words([said('two', 1, 1.3), said('separate', 1.3, 1.9)], [said('two', 1.05, 1.35), said('separate,', 1.3, 2.4)]), ['two', 'separate']);
  assert.deepEqual(words([said('menu', 1, 1.4)], [said('venue', 1.08, 1.45)]), ['menu']);
  // the answer begins while the long last word of the question is still sounding
  assert.deepEqual(words([said('tracks.', 8.64, 9.27)], [said('Could', 9.17, 9.33), said('you', 9.33, 9.46)]), ['tracks.', 'Could', 'you']);
});
