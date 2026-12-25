// Music that runs on: copies never end up on top of each other, and "fill the video" follows
// the length of the video through later edits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addMedia, copyItems, deleteItems, duplicateItems, fadeTargets, fillGroup, fillWithMusic, findItem, healMain, keepingMusic, mainEnd,
  moveItem, moveItems, pasteItems, replaceMedia, rippleDeleteRanges, setSpeed, settleMusic, takeAddedSounds, trimItem,
} from '../../web/src/state/ops.ts';
import { clipDuration, clipEnd } from '../../shared/timeline.ts';
import type { AudioClip, Clip, MediaItem, ProjectData } from '../../shared/types.ts';

const item = (id: string, type: MediaItem['type'], duration: number | null, extra: Partial<MediaItem> = {}): MediaItem => ({
  id, name: id, type, duration, width: 1920, height: 1080, hasAudio: type !== 'image', status: 'ready', progress: 1,
  createdAt: '', size: 1, fps: 30, ...extra,
});
const media: Record<string, MediaItem> = {
  v: item('v', 'video', 300), song: item('song', 'audio', 45.010045), other: item('other', 'audio', 200),
};

const clip = (id: string, start: number, dur: number): Clip => ({ id, mediaId: 'v', start, in: 0, out: dur, volume: 1, fadeIn: 0, fadeOut: 0 });
const sound = (id: string, start: number, extra: Partial<AudioClip> = {}): AudioClip => ({
  id, mediaId: 'song', start, in: 0, out: 45.010045, volume: 0.6, fadeIn: 0, fadeOut: 0, role: 'music', track: 0, ...extra,
});
const project = (extra: Partial<ProjectData> = {}): ProjectData => ({
  name: 't', width: 1920, height: 1080, fps: 30, clips: [], overlays: [], audio: [], titles: [], captions: [], ...extra,
});
const footage = (seconds: number) => project({ clips: [clip('a', 0, seconds / 2), clip('b', seconds / 2, seconds / 2)] });

/** what the store does around every edit */
const edit = (p: ProjectData, change: () => void) => {
  takeAddedSounds();
  change();
  const added = takeAddedSounds();
  if (added.length) settleMusic(p, media, added);
  healMain(p);
};
const close = (a: number, b: number, message?: string) => assert.ok(Math.abs(a - b) < 2e-3, message ?? `${a} is not ${b}`);
const sounds = (p: ProjectData) => [...p.audio].sort((a, b) => a.start - b.start);
/** no two sounds of the file play at the same moment, wherever they are */
function never_twice(p: ProjectData) {
  const list = sounds(p).filter((a) => a.mediaId === 'song');
  for (let i = 1; i < list.length; i++) {
    assert.ok(list[i].start >= clipEnd(list[i - 1]) - 1e-4, `two copies at once: ${list[i - 1].start}-${clipEnd(list[i - 1])} and ${list[i].start}`);
  }
}
const pictureCovered = (p: ProjectData) => {
  const list = sounds(p);
  close(list[0].start, 0);
  for (let i = 1; i < list.length; i++) close(list[i].start, clipEnd(list[i - 1]), `gap or overlap at ${list[i].start}`);
  close(clipEnd(list.at(-1)!), mainEnd(p));
};

test('a duplicate of music follows on the same track, to the sample', () => {
  const p = project({ clips: [clip('a', 0, 120)], audio: [sound('m', 0)] });
  edit(p, () => duplicateItems(p, ['m'], { magnetic: true, media }));
  assert.equal(p.audio.length, 2);
  const [first, second] = sounds(p);
  assert.equal(second.track, first.track, 'on the same track');
  close(second.start, 45.010045);
  never_twice(p);
});

test('pasting music at the end of the other copy stays on its track', () => {
  // the playhead sits on a frame, a fraction of one before the music ends
  const p = project({ clips: [clip('a', 0, 120)], audio: [sound('m', 0)] });
  edit(p, () => pasteItems(p, copyItems(p, ['m']), 45, { magnetic: true, media }));
  const [first, second] = sounds(p);
  assert.equal(second.track, first.track);
  close(second.start, clipEnd(first));
});

test('a copy that runs past the picture ends with it', () => {
  const p = project({ clips: [clip('a', 0, 60)], audio: [sound('m', 0)] });
  edit(p, () => duplicateItems(p, ['m'], { magnetic: true, media }));
  close(clipEnd(sounds(p)[1]), 60);
  never_twice(p);
});

test('cuts and trims of the picture never leave two copies of the music at once', () => {
  const p = project({ clips: [clip('a', 0, 4), clip('b', 4, 40), clip('c', 44, 46)], audio: [sound('m', 0), sound('n', 45.010045, { out: 44.989955 })] });
  edit(p, () => rippleDeleteRanges(p, media, [{ start: 10, end: 32 }]));
  never_twice(p);
  assert.ok(p.audio.every((a) => a.track === 0), 'both stay on one track');
  close(clipEnd(sounds(p).at(-1)!), mainEnd(p));
  edit(p, () => keepingMusic(p, () => trimItem(p, media, 'a', 'end', 1, { magnetic: true })));
  never_twice(p);
  edit(p, () => deleteItems(p, ['a'], { magnetic: true, media }));
  never_twice(p);
  close(clipEnd(sounds(p).at(-1)!), mainEnd(p));
});

test('a copy with nothing left to play under goes, and the music before it fades out', () => {
  const p = project({ clips: [clip('a', 0, 40), clip('b', 40, 50)], audio: [sound('m', 0), sound('n', 45.010045, { out: 44.989955 })] });
  edit(p, () => deleteItems(p, ['b'], { magnetic: true, media }));
  assert.equal(p.audio.length, 1);
  close(clipEnd(p.audio[0]), 40);
  assert.ok(p.audio[0].fadeOut > 0);
});

test('two songs back to back: the second moves with a cut and the first fades out before it', () => {
  const p = project({
    clips: [clip('a', 0, 20), clip('b', 20, 100)],
    audio: [sound('x', 0, { mediaId: 'other', out: 30 }), sound('y', 30, { mediaId: 'other', out: 90 })],
  });
  p.audio[1].mediaId = 'song';
  p.audio[1].out = 40;
  edit(p, () => rippleDeleteRanges(p, media, [{ start: 5, end: 10 }]));
  const [x, y] = sounds(p);
  close(y.start, 25);
  close(clipEnd(x), 25);
  assert.ok(x.fadeOut > 0);
  assert.equal(y.track, x.track);
});

test('fill lays the music back to back to the end of the picture, on one track, with a fade', () => {
  const p = footage(120);
  p.audio.push(sound('m', 0));
  edit(p, () => assert.ok(Array.isArray(fillWithMusic(p, media, 'm'))));
  assert.equal(p.audio.length, 3);
  assert.equal(new Set(p.audio.map((a) => a.track)).size, 1);
  pictureCovered(p);
  never_twice(p);
  assert.deepEqual(sounds(p).map((a) => a.fadeOut), [0, 0, 1.5]);
});

test('fill reaches the end of a video that runs a little past a whole repeat', () => {
  const p = footage(90.8);
  p.audio.push(sound('m', 0));
  edit(p, () => fillWithMusic(p, media, 'm'));
  assert.equal(p.audio.length, 3);
  pictureCovered(p);
  assert.deepEqual(sounds(p).slice(0, 2).map((a) => a.fadeOut), [0, 0]);
  close(sounds(p)[2].fadeOut, clipDuration(sounds(p)[2]));
  // a tenth of a second is not worth starting over for: the song fades out just before
  const q = footage(90.1);
  q.audio.push(sound('m', 0));
  edit(q, () => fillWithMusic(q, media, 'm'));
  assert.equal(q.audio.length, 2);
  assert.ok(sounds(q)[1].fadeOut > 0);
});

test('fill replaces copies that would have played at the same time', () => {
  const p = footage(120);
  p.audio.push(sound('m', 0), sound('n', 20, { track: 1 }));
  edit(p, () => fillWithMusic(p, media, 'm'));
  never_twice(p);
  pictureCovered(p);
});

test('a filled bed grows and shrinks with the video', () => {
  const p = footage(120);
  p.audio.push(sound('m', 0));
  edit(p, () => fillWithMusic(p, media, 'm'));
  edit(p, () => rippleDeleteRanges(p, media, [{ start: 10, end: 90 }]));
  pictureCovered(p);
  never_twice(p);
  assert.equal(p.audio.length, 1, 'one copy is enough for 40 s');
  assert.equal(p.audio[0].fadeOut, 1.5);
  edit(p, () => void addMedia(p, media.v, { track: 'main', magnetic: true, media, part: { from: 0, to: 100 } }));
  pictureCovered(p);
  never_twice(p);
  assert.equal(p.audio.length, 4, '140 s need four');
  assert.deepEqual(sounds(p).map((a) => a.fadeOut), [0, 0, 0, 1.5]);
});

test('a filled bed follows trims, keeps its volumes and moves as a whole', () => {
  const p = footage(120);
  p.audio.push(sound('m', 0, { fadeIn: 2 }));
  edit(p, () => fillWithMusic(p, media, 'm'));
  for (const a of p.audio) a.volume = 0.3;
  edit(p, () => keepingMusic(p, () => trimItem(p, media, 'b', 'end', 100, { magnetic: true })));
  pictureCovered(p);
  assert.ok(p.audio.every((a) => a.volume === 0.3));
  assert.deepEqual(sounds(p).map((a) => a.fadeIn), [2, 0, 0]);
  const ids = fillGroup(p, p.audio[0].id);
  assert.equal(ids.length, 3);
  edit(p, () => moveItems(p, ids, 5, { magnetic: true }));
  close(sounds(p)[0].start, 5);
  assert.equal(sounds(p).length, 3, 'still a filled bed');
  close(clipEnd(sounds(p).at(-1)!), mainEnd(p));
});

test('a filled bed taken apart by hand is left alone', () => {
  const p = footage(120);
  p.audio.push(sound('m', 0));
  edit(p, () => fillWithMusic(p, media, 'm'));
  const second = sounds(p)[1];
  edit(p, () => moveItem(p, second.id, 50, { magnetic: true, lane: 1 }));
  assert.ok((p.audio as AudioClip[]).every((a) => !a.fill));
  const before = JSON.stringify(p.audio);
  edit(p, () => void addMedia(p, media.v, { track: 'main', magnetic: true, media, part: { from: 0, to: 100 } }));
  assert.equal(JSON.stringify(p.audio), before);
});

test('music the editor shortened is looped whole, a part the user cut is looped as it is', () => {
  const p = project({ clips: [clip('a', 0, 30)] });
  edit(p, () => void addMedia(p, media.song, { track: 'audio', time: 0, magnetic: true }));
  close(clipDuration(p.audio[0]), 30);
  edit(p, () => void addMedia(p, media.v, { track: 'main', magnetic: true, media, part: { from: 0, to: 90 } }));
  edit(p, () => fillWithMusic(p, media, p.audio[0].id));
  close(clipDuration(sounds(p)[0]), 45.010045);
  pictureCovered(p);

  const q = project({ clips: [clip('a', 0, 60)], audio: [sound('m', 0)] });
  edit(q, () => trimItem(q, media, 'm', 'end', 20, { magnetic: true }));
  edit(q, () => fillWithMusic(q, media, 'm'));
  assert.deepEqual(sounds(q).map((a) => Math.round(clipDuration(a))), [20, 20, 20]);
});

test('fill stops where other music takes over', () => {
  const p = footage(120);
  p.audio.push(sound('m', 0, { out: 20 }), sound('z', 70, { mediaId: 'other', out: 30 }));
  edit(p, () => fillWithMusic(p, media, 'm'));
  const bed = sounds(p).filter((a) => a.mediaId === 'song');
  close(clipEnd(bed.at(-1)!), 70);
  assert.ok(findItem(p, 'z'));
});

test('fill says why it cannot', () => {
  const p = project({ audio: [sound('m', 0)] });
  assert.match(String(fillWithMusic(p, media, 'm')), /footage/);
  const q = project({ clips: [clip('a', 0, 60)], audio: [sound('m', 0)], tracks: { 'audio-0': { locked: true } } });
  assert.match(String(fillWithMusic(q, media, 'm')), /locked/);
});

test('a duplicated effect whose spot is taken by another sound goes above it, at the same moment', () => {
  const p = project({ clips: [clip('a', 0, 60)], audio: [sound('pop', 0, { out: 1, role: 'sfx' }), sound('ding', 1, { mediaId: 'other', out: 1, role: 'sfx' })] });
  edit(p, () => duplicateItems(p, ['pop'], { magnetic: true, media }));
  const copy = p.audio.find((a) => a.id !== 'pop' && a.mediaId === 'song')!;
  close(copy.start, 1);
  assert.equal(copy.track, 1);
});

test('a looped bed changes speed as one piece of music', () => {
  const p = footage(120);
  p.audio.push(sound('m', 0));
  edit(p, () => fillWithMusic(p, media, 'm'));
  const ids = fillGroup(p, p.audio[0].id);
  edit(p, () => ids.slice().reverse().forEach((id) => setSpeed(p, id, 0.5, { magnetic: true })));
  pictureCovered(p);
  assert.equal(p.audio.length, 2);
  assert.ok((p.audio as AudioClip[]).every((a) => a.fill && a.speed === 0.5));
});

test('a fade on looped music is one at its two ends, never at every repeat', () => {
  const p = footage(120);
  p.audio.push(sound('m', 0), sound('z', 0, { mediaId: 'other', track: 1, role: 'sfx', out: 5 }));
  edit(p, () => fillWithMusic(p, media, 'm'));
  const ids = [...fillGroup(p, 'm'), 'z'];
  assert.equal(ids.length, 4);
  assert.deepEqual(fadeTargets(p, ids, 'in'), ['m', 'z']);
  assert.deepEqual(fadeTargets(p, ids, 'out'), [fillGroup(p, 'm').at(-1), 'z']);
  // set on every piece, as a paste of settings does (and projects saved by an earlier build have)
  edit(p, () => p.audio.forEach((a) => Object.assign(a, { fadeIn: 7, fadeOut: 7 })));
  const bed = sounds(p).filter((a) => a.mediaId === 'song');
  assert.deepEqual(bed.map((a) => a.fadeIn), [7, 0, 0]);
  assert.deepEqual(bed.map((a) => a.fadeOut), [0, 0, 7]);
});

test('music that ended with the picture still does after an edge is dragged, a speed change or a shorter file', () => {
  const under = () => {
    const p = project({ clips: [clip('a', 0, 12), clip('b', 12, 14)] });
    edit(p, () => void addMedia(p, media.song, { track: 'audio', time: 0, magnetic: true }));
    close(clipEnd(p.audio[0]), 26);
    return p;
  };
  const ends = (change: (p: ProjectData) => void, length: number, what: string) => {
    const p = under();
    edit(p, () => change(p));
    close(mainEnd(p), length, what);
    close(clipEnd(p.audio[0]), length, `${what}: the music ends at ${clipEnd(p.audio[0])}`);
    assert.ok(p.audio[0].fadeOut > 0, what);
  };
  ends((p) => trimItem(p, media, 'b', 'end', 18, { magnetic: true }), 18, 'last edge dragged in');
  ends((p) => trimItem(p, media, 'a', 'end', 8, { magnetic: true }), 22, 'first edge dragged in');
  ends((p) => trimItem(p, media, 'a', 'start', 4, { magnetic: true }), 22, 'start edge dragged in');
  ends((p) => setSpeed(p, 'b', 2, { magnetic: true }), 19, 'twice as fast');
  ends((p) => void replaceMedia(p, media, 'b', item('short', 'video', 5), true), 17, 'replaced by a shorter file');
  // with the main track not magnetic the rest stays where it is, and so does the music
  const loose = under();
  edit(loose, () => trimItem(loose, media, 'a', 'end', 8, { magnetic: false }));
  close(clipEnd(loose.audio[0]), 26);
});

test('a looped bed stays with the video, not with the clip it happens to start under', () => {
  const library: Record<string, MediaItem> = { ...media, tune: item('tune', 'audio', 3) };
  const bed = () => {
    const p = project({ clips: [clip('a', 0, 6), clip('b', 6, 6)], audio: [sound('t', 0, { mediaId: 'tune', out: 3 })] });
    edit(p, () => void fillWithMusic(p, library, 't'));
    edit(p, () => Object.assign(p.audio.find((a) => a.id === 't')!, { fadeIn: 1 }));
    return p;
  };
  const after = (change: (p: ProjectData) => void, what: string) => {
    const p = bed();
    edit(p, () => change(p));
    pictureCovered(p);
    const list = sounds(p);
    assert.deepEqual(list.map((a) => a.fadeIn), [1, ...list.slice(1).map(() => 0)], `${what}: fade in`);
    assert.ok(list.at(-1)!.fadeOut > 0 && list.every((a) => a.fill), what);
  };
  after((p) => moveItem(p, 'a', 6, { magnetic: true, track: 'main' }), 'first clip moved behind the second');
  after((p) => void deleteItems(p, ['a'], { magnetic: true, media: library }), 'first clip deleted');
  after((p) => void addMedia(p, library.v, { track: 'main', time: 0, magnetic: true, media: library }), 'clip put in front');
  after((p) => trimItem(p, library, 'a', 'start', 4, { magnetic: true }), 'first clip trimmed at its start');
  after((p) => rippleDeleteRanges(p, library, [{ start: 0, end: 3.5 }]), 'pause cut at the start');
});

test('the fade at the end of looped music is whole again after the last repeat was short for a while', () => {
  const library: Record<string, MediaItem> = { ...media, tune: item('tune', 'audio', 3) };
  const p = project({ clips: [clip('a', 0, 12)], audio: [sound('t', 0, { mediaId: 'tune', out: 3 })] });
  edit(p, () => void fillWithMusic(p, library, 't'));
  const tail = () => sounds(p).at(-1)!;
  close(tail().fadeOut, 1.5);
  edit(p, () => trimItem(p, library, 'a', 'end', 9.5, { magnetic: true }));
  close(tail().fadeOut, 0.5);
  edit(p, () => trimItem(p, library, 'a', 'end', 12, { magnetic: true }));
  close(tail().fadeOut, 1.5);
  // one set by hand is the one that counts from then on
  edit(p, () => { tail().fadeOut = 0.2; });
  edit(p, () => trimItem(p, library, 'a', 'end', 14, { magnetic: true }));
  close(tail().fadeOut, 0.2);
  assert.deepEqual(sounds(p).slice(0, -1).map((a) => a.fadeOut), [0, 0, 0, 0]);
});
