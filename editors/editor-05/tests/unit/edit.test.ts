import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AudioItem, Clip, Cue, Project, Title } from '../../shared/model/types.ts';
import { clipLength } from '../../shared/timeline/clip.ts';
import { cuesFromWords, joinCues, parseSubtitles, retext, splitCue, tidyCues, toPlain, toSrt, toVtt } from '../../web/src/edit/captions.ts';
import { applyFit, musicParts, videoEnd } from '../../web/src/edit/fit.ts';
import { mergeProjects } from '../../web/src/edit/merge.ts';
import { removeParts } from '../../web/src/edit/ops.ts';
import { findSilence, guessLevel, type Loudness } from '../../web/src/edit/silence.ts';

const clip = (id: string, start: number, from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id, mediaId: 'v', start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const title = (id: string, start: number, end: number, more: Partial<Title> = {}): Title => ({ id, text: id, start, end, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', lane: 1, ...more });
const cue = (id: string, start: number, end: number, text = id, more: Partial<Cue> = {}): Cue => ({ id, start, end, text, ...more });
const project = (more: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'P', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...more });

// ---- music as long as the video ---------------------------------------------------------

const music = (id: string, start: number, from: number, to: number, more: Partial<AudioItem> = {}): AudioItem => ({ id, mediaId: 'm', start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, lane: 1, ...more });
const FIT = { pieces: [{ from: 0, to: 40 }, { from: 16, to: 40 }, { from: 16, to: 60 }], speed: 1.01 };

test('fitted music is one row of pieces that ends where it should', () => {
  const p = project({ clips: [clip('c', 0, 0, 106.93)], audio: [music('a', 0, 0, 60, { volume: 0.4, fadeIn: 1, fadeOut: 3, audio: { role: 'music', duck: true } })] });
  assert.equal(videoEnd(p, p.audio), 106.93);
  const { project: q, ids } = applyFit(p, 'a', FIT, 60);
  assert.equal(q.audio.length, 3);
  assert.deepEqual(q.audio.map((a) => a.id), ids);
  assert.equal(ids[0], 'a');
  const [a, b, c] = q.audio;
  assert.deepEqual([a.in, a.out, b.in, b.out, c.in, c.out], [0, 40, 16, 40, 16, 60]);
  assert.ok(Math.abs(b.start - 40 / 1.01) < 2e-6 && Math.abs(c.start - (b.start + clipLength(b))) < 2e-6);
  assert.ok(Math.abs(c.start + clipLength(c) - 108 / 1.01) < 1e-5);
  assert.deepEqual([a.fadeIn, a.fadeOut, b.fadeIn, b.fadeOut, c.fadeIn, c.fadeOut], [1, 0, 0, 0, 0, 3]);
  assert.ok(q.audio.every((x) => x.volume === 0.4 && x.audio?.duck && x.lane === 1 && x.speed === 1.01 && x.keepPitch === false && x.group === a.group));
  assert.ok(a.group);
});

test('fitting again replaces the pieces of the last time', () => {
  const p = project({ clips: [clip('c', 0, 0, 30)], audio: [music('a', 2, 0, 60, { fadeOut: 3 }), music('x', 0, 0, 5, { mediaId: 'other', lane: 2 })] });
  const once = applyFit(p, 'a', FIT, 60);
  const twice = applyFit(once.project, once.ids[1], { pieces: [{ from: 0, to: 20 }, { from: 52, to: 60 }], speed: 1 }, 60);
  assert.equal(musicParts(twice.project, 'a').length, 2);
  assert.deepEqual(twice.project.audio.filter((a) => a.mediaId === 'm').map((a) => [a.start, a.in, a.out, a.speed, a.keepPitch, a.fadeOut]), [[2, 0, 20, undefined, undefined, 0], [22, 52, 60, undefined, undefined, 3]]);
  // One piece is plain music again, and music that is cut off fades out.
  const plain = applyFit(twice.project, 'a', { pieces: [{ from: 0, to: 8 }], speed: 1 }, 60).project.audio.find((a) => a.id === 'a')!;
  assert.deepEqual([plain.group, plain.fadeOut], [undefined, 3]);
  assert.equal(applyFit(p, 'x', { pieces: [{ from: 0, to: 4 }], speed: 1 }, 60).project.audio.find((a) => a.id === 'x')!.fadeOut, 1);
});

test('longer music gets a free track, and its volume line keeps the ending', () => {
  const volume = [{ t: 0, v: 0 }, { t: 2, v: 1 }, { t: 57, v: 1 }, { t: 60, v: 0 }];
  const p = project({ audio: [music('a', 0, 0, 60, { keys: { volume } }), music('x', 70, 0, 5, { mediaId: 'other' })] });
  const { project: q } = applyFit(p, 'a', { ...FIT, speed: 1 }, 60);
  assert.equal(q.audio.find((a) => a.id === 'x')!.lane, 1);
  const parts = musicParts(q, 'a');
  assert.ok(parts.every((a) => a.lane === 2));
  const last = parts[2];
  assert.deepEqual(last.keys!.volume.slice(-2).map((k) => [k.t, k.v]), [[41, 1], [44, 0]]);
  assert.deepEqual(parts[0].keys!.volume.slice(0, 2).map((k) => [k.t, k.v]), [[0, 0], [2, 1]]);
});

// ---- silence ------------------------------------------------------------------------

/** A recording with a voice at -18 dB in some parts and noise at -58 dB everywhere else. */
function recording(length: number, spoken: [number, number][], voice = -18, noise = -58): Loudness {
  const rate = 200;
  const count = Math.round(length * rate);
  const data = new Uint8Array(count * 2);
  for (let i = 0; i < count; i++) {
    const t = i / rate;
    const amplitude = 10 ** ((spoken.some(([a, b]) => t >= a && t < b) ? voice : noise) / 20);
    data[i * 2] = data[i * 2 + 1] = Math.round(Math.sqrt(amplitude) * 255);
  }
  return { data, count, rate };
}

test('pauses between words are found, with some air left around the words', () => {
  const s = recording(12, [[1, 3], [3.2, 5], [7, 9]]);
  const level = guessLevel(s, 0, 12);
  assert.ok(level > -58 && level < -20, `level ${level}`);
  const found = findSilence(s, 0, 12, { level, shortest: 0.6, keep: 0.1 });
  const wanted = [[0, 0.9], [5.1, 6.9], [9.1, 12]];
  assert.equal(found.length, 3, JSON.stringify(found));
  found.forEach((r, i) => assert.ok(Math.abs(r.from - wanted[i][0]) < 0.05 && Math.abs(r.to - wanted[i][1]) < 0.05, JSON.stringify(r)));
});

test('clicks are not speech, and a part of the file can be searched', () => {
  const s = recording(10, [[1, 2], [4, 4.03], [6, 8]]);
  const found = findSilence(s, 1.5, 7, { level: -40, shortest: 0.5, keep: 0 });
  assert.equal(found.length, 1);
  assert.ok(Math.abs(found[0].from - 2) < 0.05 && Math.abs(found[0].to - 6) < 0.05, JSON.stringify(found));
  assert.equal(findSilence(s, 6.5, 7.5, { level: -40, shortest: 0.5, keep: 0 }).length, 0);
});

test('cutting parts out of one clip keeps the right pictures', () => {
  const p = project({ clips: [clip('a', 0, 0, 2), clip('b', 2, 10, 20, { fadeIn: 0.5, fadeOut: 0.5 }), clip('c', 12, 0, 3)] });
  const q = removeParts(p, 'b', [{ from: 4, to: 5 }, { from: 7, to: 9 }]);
  const pieces = q.clips.filter((c) => c.mediaId === 'v' && c.id !== 'a' && c.id !== 'c');
  assert.deepEqual(pieces.map((c) => [c.start, c.in, c.out]), [[2, 10, 12], [4, 13, 15], [6, 17, 20]]);
  assert.equal(pieces[0].id, 'b');
  assert.equal(new Set(q.clips.map((c) => c.id)).size, 5);
  assert.deepEqual([pieces[0].fadeIn, pieces[0].fadeOut, pieces[2].fadeIn, pieces[2].fadeOut], [0.5, 0, 0, 0.5]);
  assert.equal(q.clips.find((c) => c.id === 'c')!.start, 12, 'everything else stays');
});

// ---- merging ------------------------------------------------------------------------

test('changes to different things are both kept', () => {
  const base = project({ clips: [clip('a', 0, 0, 4), clip('b', 4, 0, 4)], titles: [title('t', 0, 2)] });
  const mine = { ...base, clips: [base.clips[0], { ...base.clips[1], volume: 0.5 }], name: 'Mine' };
  const theirs = { ...base, version: 5, titles: [{ ...base.titles[0], text: 'Hello' }], clips: [{ ...base.clips[0], fadeIn: 1 }, { ...base.clips[1], fadeOut: 1 }] };
  const m = mergeProjects(base, mine, theirs);
  assert.equal(m.version, 5);
  assert.equal(m.name, 'Mine');
  assert.equal(m.titles[0].text, 'Hello');
  assert.equal(m.clips[0].fadeIn, 1);
  assert.deepEqual([m.clips[1].volume, m.clips[1].fadeOut], [0.5, 1]);
});

test('where both changed the same thing, the own change wins', () => {
  const base = project({ titles: [title('t', 0, 2)] });
  const m = mergeProjects(base, { ...base, titles: [title('t', 0, 2, { text: 'mine' })] }, { ...base, titles: [title('t', 0, 2, { text: 'theirs', color: '#ff0000' })] });
  assert.deepEqual([m.titles[0].text, m.titles[0].color], ['mine', '#ff0000']);
});

test('something deleted stays deleted, unless the other side changed it', () => {
  const base = project({ titles: [title('a', 0, 2), title('b', 2, 4), title('c', 4, 6)] });
  const mine = { ...base, titles: [base.titles[2]] };
  const theirs = { ...base, titles: [base.titles[0], { ...base.titles[1], text: 'new words' }] };
  const m = mergeProjects(base, mine, theirs);
  assert.deepEqual(m.titles.map((t) => t.id), ['b']);
});

test('clips added at the same place by both make room for each other', () => {
  const base = project({ clips: [clip('a', 0, 0, 4)] });
  const m = mergeProjects(base, { ...base, clips: [...base.clips, clip('mine', 4, 0, 3)] }, { ...base, clips: [...base.clips, clip('theirs', 4, 0, 2)] });
  const sorted = [...m.clips].sort((x, y) => x.start - y.start);
  assert.equal(sorted.length, 3);
  for (let i = 1; i < 3; i++) assert.ok(sorted[i].start >= sorted[i - 1].start + clipLength(sorted[i - 1]) - 1e-6);
});

test('captions are merged one by one', () => {
  const base = project({ captions: { cues: [cue('a', 0, 1), cue('b', 1, 2)], style: { size: 0.05 } as never } });
  const mine = { ...base, captions: { ...base.captions!, cues: [cue('a', 0, 1, 'first'), cue('b', 1, 2)] } };
  const theirs = { ...base, captions: { ...base.captions!, cues: [cue('a', 0, 1), cue('b', 1, 2, 'second'), cue('c', 2, 3)] } };
  assert.deepEqual(mergeProjects(base, mine, theirs).captions!.cues.map((c) => c.text), ['first', 'second', 'c']);
  const { captions: _gone, ...rest } = base;
  assert.equal(mergeProjects(base, rest as Project, base).captions, undefined);
});

// ---- captions -----------------------------------------------------------------------

test('SRT and WebVTT files are understood, also slightly broken ones', () => {
  const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i> &amp; welcome\r\nto this\r\n\r\n2\r\n00:01:00.25 --> 00:01:02,1\r\nSecond\r\n3\r\n01:00:00,000 --> 01:00:01,000\r\n{\\an8}Late\r\n';
  assert.deepEqual(parseSubtitles(srt), [
    { start: 1, end: 2.5, text: 'Hello & welcome\nto this' },
    { start: 60.25, end: 62.1, text: 'Second' },
    { start: 3600, end: 3601, text: 'Late' },
  ]);
  const vtt = 'WEBVTT - some notes\n\nNOTE a comment\n\nintro\n00:03.000 --> 00:04.000 line:80% align:start\nOne\n\n00:05.000 --> 00:04.000\nBackwards\n';
  assert.deepEqual(parseSubtitles(vtt), [{ start: 3, end: 4, text: 'One' }]);
  assert.deepEqual(parseSubtitles('nothing in here'), []);
});

test('what is written can be read again', () => {
  const cues = [cue('a', 0.5, 2.04, 'One line'), cue('b', 3661.2, 3663, 'Two\nlines')];
  const plain = cues.map(({ start, end, text }) => ({ start, end, text }));
  assert.deepEqual(parseSubtitles(toSrt(cues)), plain);
  assert.deepEqual(parseSubtitles(toVtt(cues)), plain);
  assert.equal(toPlain([cue('a', 0, 1, 'Hi there.'), cue('b', 1, 2, 'How\nare you?')]), 'Hi there.\nHow are you?');
});

test('captions never overlap', () => {
  const tidy = tidyCues({ fps: 25 }, [cue('b', 1.99, 4), cue('a', 0, 3), cue('c', 4, 4)]);
  assert.deepEqual(tidy.map((c) => [c.id, c.start, c.end]), [['a', 0, 2], ['b', 2, 4], ['c', 4, 4.04]]);
  // As in subtitles in two languages.
  assert.deepEqual(tidyCues({ fps: 25 }, [cue('a', 1, 2, 'Hello'), cue('b', 1, 3, 'Hallo')]), [{ id: 'a', start: 1, end: 3, text: 'Hello\nHallo', words: undefined }]);
});

test('splitting and joining keep the times of the words', () => {
  const words = [{ w: 'One', s: 0, e: 0.4 }, { w: 'two', s: 0.5, e: 0.9 }, { w: 'three', s: 1.5, e: 2 }];
  const [left, right] = splitCue(cue('a', 0, 2, 'One two three', { words }), 7)!;
  assert.deepEqual([left.text, left.end, right.text, right.start, right.end], ['One two', 1.2, 'three', 1.2, 2]);
  const joined = joinCues(left, right);
  assert.deepEqual([joined.text, joined.start, joined.end, joined.words], ['One two three', 0, 2, words]);
  assert.equal(splitCue(cue('a', 0, 2, 'One two'), 0), null);
  assert.deepEqual(retext(joined, 'One too three').words!.map((w) => w.w), ['One', 'too', 'three']);
  assert.equal(retext(joined, 'Only two').words, undefined);
});

test('spoken words become captions that can be read', () => {
  const text = 'This is a rather long sentence that needs more than one caption. Then a new one starts. After a pause it goes on.';
  let t = 0;
  const words = text.split(' ').map((w) => {
    if (w === 'After') t += 2;
    const word = { w, s: t, e: t + 0.25 };
    t += 0.3;
    return word;
  });
  const cues = cuesFromWords(words, 32);
  assert.equal(cues.map((c) => c.text).join(' '), text);
  for (const [i, c] of cues.entries()) {
    assert.ok(c.text.length <= 32, c.text);
    assert.ok(c.end > c.start && (i === 0 || c.start >= cues[i - 1].end - 1e-9));
  }
  assert.ok(cues.some((c) => c.text.startsWith('After')), 'a pause starts a new caption');
});
