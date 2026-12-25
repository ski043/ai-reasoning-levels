// The editing rules added on top of the timeline operations: no slivers, captions that stay
// with their footage, music that fits the picture, copied settings, punch-in, synced sound.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addMedia, alternatePunch, applySettings, clearSoundFrom, closeGaps, copyItems, coverSpan, deleteItems, detachAudio, findItem, fitCaptions,
  insertStill, liftRange, mainEnd, nudgeSoundFrom, pasteItems, putMusicUnder, replaceMedia, restoreLength, rippleDeleteRanges,
  setMuted, setPunch, setSoundFrom, setSpeed, settingTargets, settleMusic, silentRanges, soundTime, takeAddedSounds, trimItem,
} from '../../web/src/state/ops.ts';
import { cutRanges } from '../../web/src/ui/cut.ts';
import { clipDuration, clipEnd } from '../../shared/timeline.ts';
import type { AudioClip, Caption, Clip, MediaItem, ProjectData } from '../../shared/types.ts';

const item = (id: string, type: MediaItem['type'], duration: number | null, extra: Partial<MediaItem> = {}): MediaItem => ({
  id, name: id, type, duration, width: 1920, height: 1080, hasAudio: type !== 'image', status: 'ready', progress: 1,
  createdAt: '', size: 1, fps: 30, ...extra,
});
const media: Record<string, MediaItem> = {
  v: item('v', 'video', 60), w: item('w', 'video', 60), mute: item('mute', 'video', 60, { hasAudio: false }),
  song: item('song', 'audio', 180), mic: item('mic', 'audio', 90), img: item('img', 'image', null),
};

const clip = (id: string, start: number, dur: number, extra: Partial<Clip> = {}): Clip => ({
  id, mediaId: 'v', start, in: 0, out: dur, volume: 1, fadeIn: 0, fadeOut: 0, ...extra,
});
const project = (extra: Partial<ProjectData> = {}): ProjectData => ({
  name: 't', width: 1920, height: 1080, fps: 30, clips: [], overlays: [], audio: [], titles: [], captions: [], ...extra,
});
const spoken = (id: string, words: [string, number, number][]): Caption => ({
  id, start: words[0][1], end: words[words.length - 1][2], text: words.map((w) => w[0]).join(' '),
  words: words.map(([text, start, end]) => ({ text, start, end })),
});
const get = <T = Clip>(p: ProjectData, id: string) => findItem(p, id)!.item as T;
const close = (a: number, b: number, message?: string) => assert.ok(Math.abs(a - b) < 1e-3, message ?? `${a} is not ${b}`);
const durations = (p: ProjectData) => p.clips.map((c) => Math.round(clipDuration(c) * 1000) / 1000);

test('two cuts close together take the blink between them', () => {
  const p = project({ clips: [clip('a', 0, 10)] });
  rippleDeleteRanges(p, media, [{ start: 2, end: 3 }, { start: 3.1, end: 4 }]);
  assert.deepEqual(durations(p), [2, 6]);
});

test('a short piece with a whole word in it stays', () => {
  const p = project({ clips: [clip('a', 0, 10)], captions: [spoken('c', [['I', 3.02, 3.12]])] });
  cutRanges(p, media, [{ start: 2, end: 3 }, { start: 3.15, end: 4 }]);
  assert.equal(p.clips.length, 3);
  assert.equal(p.captions!.length, 1);
});

test('a cut close to the start or to another file leaves no fragment there', () => {
  const p = project({ clips: [clip('a', 0, 4), clip('b', 4, 4, { mediaId: 'w' })] });
  rippleDeleteRanges(p, media, [{ start: 0.1, end: 1 }, { start: 3, end: 3.9 }, { start: 4.1, end: 5 }]);
  assert.deepEqual(durations(p), [2, 3]);
  for (const c of p.clips) assert.ok(clipDuration(c) >= 0.2);
  close(p.clips[1].start, clipEnd(p.clips[0]));
});

test('a crumb next to a split that only goes on from its neighbour is joined to it', () => {
  // the piece before the cut is 0.1 s of a clip that was split there before
  const p = project({ clips: [clip('a', 0, 5), clip('b', 5, 5, { in: 5, out: 10 })] });
  rippleDeleteRanges(p, media, [{ start: 5.1, end: 7 }]);
  assert.equal(p.clips.length, 2);
  for (const c of p.clips) assert.ok(clipDuration(c) >= 0.2, `piece of ${clipDuration(c)} s`);
  close(mainEnd(p), 8.1);
});

test('a lifted range does not leave a flash of footage beside the gap', () => {
  const p = project({ clips: [clip('a', 0, 10)] });
  liftRange(p, media, 0.1, 5);
  assert.deepEqual(durations(p), [5]);
});

test('overlay crumbs go with the cut, short overlays put there on purpose stay', () => {
  const p = project({ clips: [clip('a', 0, 10)], overlays: [{ ...clip('o', 2.9, 2), track: 1 }, { ...clip('s', 8, 0.1), track: 1 }] });
  rippleDeleteRanges(p, media, [{ start: 3, end: 6 }]);
  assert.ok(!findItem(p, 'o'), '0.1 s left of an overlay is removed');
  assert.ok(findItem(p, 's'), 'an overlay that was short before stays');
});

test('deleting footage without closing up takes the words spoken in it', () => {
  const p = project({ clips: [clip('a', 0, 4), clip('b', 4, 4, { mediaId: 'w' })], captions: [spoken('c1', [['one', 0.5, 1]]), spoken('c2', [['two', 4.5, 5], ['three', 5, 5.5]])] });
  deleteItems(p, ['b'], { magnetic: false, media });
  assert.deepEqual(p.captions!.map((c) => c.id), ['c1']);
});

test('trimming an end shortens the captions with it', () => {
  const p = project({ clips: [clip('a', 0, 8)], captions: [spoken('c', [['one', 4, 4.5], ['two', 5.5, 6]])] });
  trimItem(p, media, 'a', 'end', 5, { magnetic: false });
  assert.equal(p.captions![0].text, 'one');
  assert.ok(p.captions![0].end <= 5 + 1e-6);
});

test('a caption placed after the end survives a trim that moves it up', () => {
  const p = project({
    clips: [clip('a', 0, 10)],
    captions: [spoken('c', [['one', 7, 7.6], ['two', 7.7, 8.3]]), { id: 'late', start: 11, end: 12, text: 'by hand' }],
  });
  trimItem(p, media, 'a', 'end', 8, { magnetic: true });
  assert.deepEqual(p.captions!.map((c) => c.id), ['c', 'late']);
  assert.ok(p.captions![0].end <= 8 + 1e-6);
});

test('captions never reach past the end of picture and sound', () => {
  const p = project({ clips: [clip('a', 0, 3)], captions: [spoken('c', [['one', 2, 2.5], ['two', 3.2, 3.6]]), spoken('d', [['x', 3.8, 4]])] });
  fitCaptions(p);
  assert.equal(p.captions!.length, 1);
  assert.equal(p.captions![0].end, 3);
  assert.equal(p.captions![0].text, 'one');
});

test('a caption typed beyond the end by hand is left alone by later edits', () => {
  const p = project({ clips: [clip('a', 0, 5)], captions: [{ id: 'c', start: 6, end: 7, text: 'see you' }] });
  trimItem(p, media, 'a', 'end', 4, { magnetic: true });
  assert.equal(p.captions!.length, 1);
});

test('changing the speed keeps the words on their picture', () => {
  const p = project({ clips: [clip('a', 0, 8), clip('b', 8, 4, { mediaId: 'w' })], captions: [spoken('c', [['one', 2, 3]]), spoken('d', [['two', 9, 10]])] });
  setSpeed(p, 'a', 2, { magnetic: true });
  close(p.captions![0].words![0].start, 1);
  close(p.captions![0].end, 1.5);
  close(p.captions![1].words![0].start, 5);
  const q = project({ clips: [clip('a', 0, 8)], captions: [spoken('c', [['one', 2, 3], ['two', 6, 7]])] });
  setSpeed(q, 'a', 2, { magnetic: false });
  close(q.captions![0].words![1].start, 3);
  assert.ok(q.captions![0].end <= 4 + 1e-6);
});

test('music added past the end of the picture ends with it, faded, and is ducked over speech', () => {
  const p = project({ clips: [clip('a', 0, 20)] });
  takeAddedSounds();
  const id = addMedia(p, media.song!, { track: 'audio', magnetic: true, time: 0 });
  assert.deepEqual(takeAddedSounds(), [id]);
  const done = settleMusic(p, media, [id]);
  close(clipEnd(get<AudioClip>(p, id)), 20);
  assert.equal(get<AudioClip>(p, id).fadeOut, 1.5);
  assert.deepEqual(done.trimmed, [{ id, out: 180, fadeOut: 0 }]);
  assert.equal(done.ducked, true);
  assert.deepEqual(p.ducking, { enabled: true, amount: 0.7 });
  restoreLength(p, done.trimmed);
  close(clipEnd(get<AudioClip>(p, id)), 180);
});

test('ducking that was switched off stays off, and silent footage needs none', () => {
  const off = project({ clips: [clip('a', 0, 20)], ducking: { enabled: false, amount: 0.5 } });
  const id = addMedia(off, media.song!, { track: 'audio', magnetic: true, time: 0 });
  assert.equal(settleMusic(off, media, [id]).ducked, false);
  assert.equal(off.ducking!.enabled, false);
  const quiet = project({ clips: [clip('a', 0, 20, { mediaId: 'mute' })] });
  const other = addMedia(quiet, media.song!, { track: 'audio', magnetic: true, time: 0 });
  assert.equal(settleMusic(quiet, media, [other]).ducked, false);
});

test('music before there is any picture, and voice recordings, are left as they are', () => {
  const p = project();
  const id = addMedia(p, media.song!, { track: 'audio', magnetic: true, time: 0 });
  assert.deepEqual(settleMusic(p, media, [id]), { trimmed: [], ducked: false, late: [] });
  const q = project({ clips: [clip('a', 0, 10)] });
  const voice = addMedia(q, media.mic!, { track: 'audio', magnetic: true, time: 0 });
  get<AudioClip>(q, voice).role = 'voice';
  assert.deepEqual(settleMusic(q, media, [voice]), { trimmed: [], ducked: false, late: [] });
});

test('settings go to all clips or to those from the same file', () => {
  const p = project({
    clips: [clip('a', 0, 4, { look: { id: 'warm', strength: 0.5 }, volume: 0.4, transform: { scale: 1.2 } }), clip('b', 4, 4), clip('c', 8, 4, { mediaId: 'w' })],
    overlays: [{ ...clip('o', 0, 2), track: 1, transform: { scale: 0.3 } }],
    audio: [{ ...clip('m', 0, 5, { mediaId: 'song' }), role: 'music' }],
  });
  assert.deepEqual(settingTargets(p, media, 'a', 'all', ['look']).sort(), ['b', 'c', 'o']);
  assert.deepEqual(settingTargets(p, media, 'a', 'file', ['look']).sort(), ['b', 'o']);
  // a B-roll layout is not overwritten by the main track's
  assert.deepEqual(settingTargets(p, media, 'a', 'all', ['size']).sort(), ['b', 'c']);
  assert.equal(applySettings(p, media, get(p, 'a'), ['b', 'c', 'o'], ['look', 'sound']), 3);
  assert.deepEqual(get(p, 'c').look, { id: 'warm', strength: 0.5 });
  assert.equal(get(p, 'o').volume, 0.4);
  assert.deepEqual(get(p, 'o').transform, { scale: 0.3 });
  assert.equal(get<AudioClip>(p, 'm').volume, 1);
});

test('keyframed movement is stretched to the length of the clip it is pasted on', () => {
  const p = project({ clips: [clip('a', 0, 4, { keyframes: { scale: [{ t: 0, v: 1 }, { t: 4, v: 1.2 }] } }), clip('b', 4, 2)] });
  applySettings(p, media, get(p, 'a'), ['b'], ['motion']);
  assert.deepEqual(get(p, 'b').keyframes!.scale!.map((k) => k.t), [0, 2]);
});

test('alternating punch-in leaves every other main clip wide', () => {
  const p = project({ clips: [clip('a', 0, 2), clip('b', 2, 2), clip('c', 4, 2), clip('d', 6, 2)] });
  setPunch(p, ['a'], { zoom: 1.3, x: 0.5, y: 0.4 });
  assert.equal(alternatePunch(p), 2);
  assert.deepEqual(p.clips.map((c) => !!c.punch), [false, true, false, true]);
  setPunch(p, ['b', 'd'], null);
  assert.ok(p.clips.every((c) => !c.punch));
});

test('a synced recording replaces the camera sound and follows every cut', () => {
  const p = project({ clips: [clip('a', 0, 10)], audio: [{ ...clip('m', 0, 20, { mediaId: 'mic' }), role: 'sfx' }] });
  assert.deepEqual(setSoundFrom(p, 'v', 'mic', 2.5, 'm'), ['a']);
  assert.equal(p.audio.length, 0);
  assert.deepEqual(get(p, 'a').soundFrom, { mediaId: 'mic', offset: 2.5 });
  rippleDeleteRanges(p, media, [{ start: 3, end: 5 }]);
  assert.ok(p.clips.every((c) => c.soundFrom?.offset === 2.5));
  nudgeSoundFrom(p, 'v', 0.01);
  assert.ok(p.clips.every((c) => c.soundFrom?.offset === 2.51));
  clearSoundFrom(p, 'v');
  assert.ok(p.clips.every((c) => !c.soundFrom));
});

test('detaching a synced clip puts the recording on the audio track, at the right place', () => {
  const p = project({ clips: [clip('a', 0, 10, { soundFrom: { mediaId: 'mic', offset: -1 } })] });
  const id = detachAudio(p, 'a', 0, media)!;
  const a = get<AudioClip>(p, id);
  assert.equal(a.mediaId, 'mic');
  close(a.start, 1);
  close(a.in, 0);
  close(a.out, 9);
  assert.equal(a.soundFrom, undefined);
});

test('replacing the file of a clip drops the recording that belonged to the old one', () => {
  const p = project({ clips: [clip('a', 0, 5, { soundFrom: { mediaId: 'mic', offset: 0 } })] });
  replaceMedia(p, media, 'a', media.w!, true);
  assert.equal(get(p, 'a').soundFrom, undefined);
});

// ------------------------------------------------------------------ silences of synced clips

test('silences are found in the recording a clip plays, not in the camera file', () => {
  // 10 s of recording: quiet from 4 s to 6 s
  const rms = Array.from({ length: 500 }, (_, i) => (i >= 200 && i < 300 ? 0.001 : 0.3));
  // the recorder started 1 s before the camera: that quiet part is at 3..5 s of the video
  const synced = clip('a', 0, 8, { soundFrom: { mediaId: 'mic', offset: 1 } });
  assert.deepEqual(silentRanges(synced, rms, 0.02, 0.5, 0).map((r) => [r.start, r.end]), [[3, 5]]);
  // where the recording has not begun or has ended, the clip is silent
  const outside = silentRanges(clip('b', 0, 14, { soundFrom: { mediaId: 'mic', offset: -2 } }), rms, 0.02, 0.5, 0);
  assert.deepEqual(outside.map((r) => [r.start, r.end]), [[0, 2], [6, 8], [12, 14]]);
  // no analysis says nothing about silence
  assert.deepEqual(silentRanges(synced, [], 0.02, 0.5, 0), []);
});

// ------------------------------------------------------------------ detached sound stays single

const detachedPair = () => {
  const p = project({ clips: [clip('a', 0, 6), clip('b', 6, 6, { in: 6, out: 12 })] });
  const copy = detachAudio(p, 'a', 0, media)!;
  return { p, copy };
};

test('"all clips" sound settings go to a detached clip\'s copy and never unmute the clip', () => {
  const { p, copy } = detachedPair();
  get(p, 'b').volume = 0.5;
  get(p, 'b').audioFx = { voice: true };
  const targets = settingTargets(p, media, 'b', 'all', ['sound']);
  assert.equal(applySettings(p, media, get(p, 'b'), targets, ['sound']), 1);
  assert.equal(get(p, 'a').muted, true, 'the sound would play twice');
  assert.deepEqual([get<AudioClip>(p, copy).volume, get<AudioClip>(p, copy).audioFx, !!get<AudioClip>(p, copy).muted], [0.5, { voice: true }, false]);
  // spread from the detached clip itself: it is muted only because it was detached
  applySettings(p, media, get(p, 'a'), ['b'], ['sound']);
  assert.ok(!get(p, 'b').muted, 'that mutes nobody else');
  // once the copy is gone the clip is a muted clip like any other
  deleteItems(p, [copy], { magnetic: false });
  applySettings(p, media, get(p, 'b'), ['a'], ['sound']);
  assert.ok(!get(p, 'a').muted);
});

test('a detached copy that was moved or split still keeps its clip muted', () => {
  const { p, copy } = detachedPair();
  get<AudioClip>(p, copy).start = 30;
  applySettings(p, media, get(p, 'b'), ['a'], ['sound']);
  assert.equal(get(p, 'a').muted, true);
  // the neighbour from the same file is not taken for detached
  get(p, 'b').muted = true;
  applySettings(p, media, clip('x', 0, 1), ['b'], ['sound']);
  assert.ok(!get(p, 'b').muted);
});

test('unmuting everything at once leaves detached clips silent, unmuting one does not', () => {
  const { p, copy } = detachedPair();
  setMuted(p, ['a', 'b', copy], true);
  setMuted(p, ['a', 'b', copy], false);
  assert.deepEqual([!!get(p, 'a').muted, !!get(p, 'b').muted, !!get<AudioClip>(p, copy).muted], [true, false, false]);
  setMuted(p, ['a'], false);
  assert.ok(!get(p, 'a').muted);
});

// ------------------------------------------------------------------ a synced video stays synced

test('footage added after syncing sounds like the recording, also in another try', () => {
  const p = project({ clips: [clip('a', 0, 5)] });
  setSoundFrom(p, 'v', 'mic', 2);
  const mic = { mediaId: 'mic', offset: 2 };
  assert.deepEqual(get(p, addMedia(p, media.v!, { track: 'main', magnetic: true, media })).soundFrom, mic);
  assert.deepEqual(get(p, addMedia(p, media.v!, { track: 'overlay', magnetic: true, media, part: { from: 20, to: 25 } })).soundFrom, mic);
  assert.equal(get(p, addMedia(p, media.w!, { track: 'main', magnetic: true, media })).soundFrom, undefined);
  // every clip of the video deleted: the recording is still noted
  deleteItems(p, p.clips.map((c) => c.id).concat((p.overlays ?? []).map((c) => c.id)), { magnetic: true });
  nudgeSoundFrom(p, 'v', 0.5);
  const again = addMedia(p, media.v!, { track: 'main', magnetic: true, media });
  assert.deepEqual(get(p, again).soundFrom, { mediaId: 'mic', offset: 2.5 });
  // the camera sound again: nothing is noted any more
  clearSoundFrom(p, 'v');
  assert.equal(p.syncedSound, undefined);
  assert.equal(get(p, addMedia(p, media.v!, { track: 'main', magnetic: true, media })).soundFrom, undefined);
});

test('a recording that was deleted is not used, and old copies join the others', () => {
  const p = project({ clips: [clip('a', 0, 5)] });
  const before = copyItems(p, ['a']);
  setSoundFrom(p, 'v', 'mic', 2);
  const [pasted] = pasteItems(p, before, 5, { magnetic: true, media });
  assert.deepEqual(get(p, pasted).soundFrom, { mediaId: 'mic', offset: 2 });
  deleteItems(p, p.clips.map((c) => c.id), { magnetic: true });
  const { mic: _gone, ...rest } = media;
  assert.equal(get(p, addMedia(p, media.v!, { track: 'main', magnetic: true, media: rest })).soundFrom, undefined);
  // replacing a file with the synced video lines it up as well
  const q = project({ clips: [clip('a', 0, 5, { mediaId: 'w' })], syncedSound: { v: { sound: 'mic', offset: 1 } } });
  replaceMedia(q, media, 'a', media.v!, true);
  assert.deepEqual(get(q, 'a').soundFrom, { mediaId: 'mic', offset: 1 });
});

// ------------------------------------------------------------------ freeze frame

test('a freeze frame shows the clip as it looked at that moment', () => {
  const still = item('img', 'image', null);
  const look = {
    punch: { zoom: 1.6, x: 0.3, y: 0.4 }, effects: { vignette: 0.8 }, blend: 'screen' as const,
    mask: { type: 'ellipse' as const }, border: { width: 0.01, color: '#fff' },
    chroma: { color: '#00ff00', similarity: 0.4, smoothness: 0.1, spill: 0.5 },
    shadow: { blur: 0.02, dx: 0, dy: 0.01, color: '#000', opacity: 0.5 }, backdrop: { type: 'blur' as const },
  };
  const p = project({ clips: [clip('a', 0, 4, { ...look, transform: { flipH: true }, keyframes: { scale: [{ t: 0, v: 1 }, { t: 4, v: 2 }], volume: [{ t: 0, v: 1 }] } })] });
  const made = get(p, insertStill(p, media, still, 'a', 1, 2, true));
  for (const [key, value] of Object.entries(look)) assert.deepEqual((made as any)[key], value, key);
  assert.deepEqual(made.transform, { flipH: true, scale: 1.25 });
  assert.equal(made.keyframes, undefined);
});

// ------------------------------------------------------------------ music and cuts

const bed = (seconds: number, extra: Partial<AudioClip> = {}): AudioClip => ({ ...clip('m', 0, seconds, { mediaId: 'song' }), role: 'music', fadeOut: 1.5, ...extra });
const musicEnd = (p: ProjectData) => clipEnd(get<AudioClip>(p, 'm'));

test('music that ended with the picture still does after cuts', () => {
  const tidy = project({ clips: [clip('a', 0, 16)], audio: [bed(16)] });
  cutRanges(tidy, media, [{ start: 2, end: 5 }, { start: 8, end: 10 }]);
  close(mainEnd(tidy), 11);
  close(musicEnd(tidy), 11);
  assert.equal(get<AudioClip>(tidy, 'm').fadeOut, 1.5);
  const removed = project({ clips: [clip('a', 0, 8), clip('b', 8, 8)], audio: [bed(16, { fadeOut: 0 })] });
  deleteItems(removed, ['a'], { magnetic: true });
  close(musicEnd(removed), 8);
  assert.equal(get<AudioClip>(removed, 'm').fadeOut, 1.5, 'a cut-off end gets a fade');
  const gaps = project({ clips: [clip('a', 0, 4), clip('b', 10, 4)], audio: [bed(14)] });
  closeGaps(gaps);
  close(musicEnd(gaps), 8);
});

test('music left longer than the picture, and music under a kept end, stay', () => {
  const long = project({ clips: [clip('a', 0, 16)], audio: [bed(45)] });
  cutRanges(long, media, [{ start: 2, end: 5 }]);
  close(musicEnd(long), 45);
  const short = project({ clips: [clip('a', 0, 16)], audio: [bed(6)] });
  cutRanges(short, media, [{ start: 9, end: 11 }]);
  close(musicEnd(short), 6);
  // an end card: the video still ends with it, and so does the music
  const card = project({ clips: [clip('a', 0, 16)], audio: [bed(19)], titles: [{ id: 't', text: 'Bye', start: 15, end: 19, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }] });
  cutRanges(card, media, [{ start: 2, end: 5 }]);
  close(musicEnd(card), 16);
  // lifting leaves the gap, and the music with it
  const lifted = project({ clips: [clip('a', 0, 16)], audio: [bed(16)] });
  liftRange(lifted, media, 12, 16);
  close(musicEnd(lifted), 16);
});

test('music added at the end of the video goes under it; elsewhere past the end it is pointed out', () => {
  const p = project({ clips: [clip('a', 0, 16)] });
  assert.equal(soundTime(p, media.song!, 16), 0);
  assert.equal(soundTime(p, media.song!, 15.8), 0);
  assert.equal(soundTime(p, media.song!, 5), 5);
  assert.equal(soundTime(p, item('pop', 'audio', 2), 16), 16, 'a short effect stays where it was put');
  assert.equal(soundTime(project(), media.song!, 0), 0);
  // dropped there on purpose: it stays, and the editor can say so
  takeAddedSounds();
  const id = addMedia(p, media.song!, { track: 'audio', magnetic: true, time: 16 });
  const done = settleMusic(p, media, [id]);
  assert.deepEqual([done.trimmed, done.late], [[], [id]]);
  assert.equal(soundTime(p, media.song!, 16), 16, 'there is music already: the next piece is added where asked');
  putMusicUnder(p, media, [id]);
  close(get<AudioClip>(p, id).start, 0);
  close(clipEnd(get<AudioClip>(p, id)), 16);
});

// ---------------------------------------------------------------- a long take in parts

test('the camera lasts as long as its screen part, although its file ends a frame early', () => {
  // parts of a split screen-and-camera take: the screen is 188 frames, the camera file 6.233 s
  const p = project();
  const screen = item('screen', 'video', 6.267), camera = item('camera', 'video', 6.233);
  for (let part = 0; part < 2; part++) {
    const main = get(p, addMedia(p, screen, { track: 'main', magnetic: true }));
    const span = clipEnd(main) - main.start;
    const over = get(p, addMedia(p, { ...camera, duration: Math.min(camera.duration!, span) }, { track: 'overlay', time: main.start, magnetic: true }));
    coverSpan(over, span, camera.duration);
    close(clipEnd(over), clipEnd(main), 'no gap at the end of the part');
    close(over.start, main.start);
    assert.ok(over.out <= camera.duration! + 0.05, 'the server takes it');
  }
  assert.deepEqual([...new Set(p.overlays!.map((c) => (c as { track?: number }).track))], [1], 'one track');
});

test('a camera file a little short is slowed, one far too short is left as it is', () => {
  const little = clip('a', 0, 5.8), much = clip('b', 0, 3);
  coverSpan(little, 6, 5.8);
  close(clipDuration(little), 6);
  assert.ok(little.out <= 5.8 && little.speed! < 1);
  coverSpan(much, 6, 3);
  assert.equal(much.out, 3);
  assert.equal(much.speed, undefined);
});
