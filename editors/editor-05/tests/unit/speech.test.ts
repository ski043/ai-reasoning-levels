import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PEAK_BLOCK } from '../../server/media/derive.ts';
import { quietParts } from '../../server/media/speech.ts';
import { envelope, wordsFrom, type Token } from '../../server/media/words.ts';
import type { AudioItem, Clip, MediaItem, Project } from '../../shared/model/types.ts';
import { clipLength } from '../../shared/timeline/clip.ts';
import { joinWords } from '../../shared/text/languages.ts';
import { removeRanges, type Mode } from '../../web/src/edit/ops.ts';
import { fillers, joinParts, paragraphs, partOf, pauses, scriptOf, spokenRanges, type ScriptWord, type SpokenWord } from '../../web/src/edit/script.ts';

/** From sound to words, and from words to cuts. */

const near = (a: number, b: number, by: number, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} expected ${b}, got ${a}`);
const media: MediaItem[] = [
  { id: 'v', name: 'v.mp4', type: 'video', duration: 60, width: 1920, height: 1080, hasAudio: true },
  { id: 'w', name: 'voice.m4a', type: 'audio', duration: 60, width: null, height: null, hasAudio: true },
];
const find = (id: string) => media.find((m) => m.id === id);
const MAGNET: Mode = { magnet: true, link: true };
const clip = (id: string, start: number, from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id, mediaId: 'v', start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const sound = (id: string, start: number, from: number, to: number, more: Partial<AudioItem> = {}): AudioItem => ({ id, mediaId: 'w', start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, lane: 1, ...more }) as AudioItem;
const project = (more: Partial<Project>): Project => ({ id: 'p', version: 1, name: 'P', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...more });
/** Words of a third of a second, with a longer pause wherever the text has a number. */
const say = (text: string, from = 0): SpokenWord[] => {
  let t = from;
  return text.split(' ').flatMap((w) => {
    if (/^\d/.test(w)) { t += Number(w); return []; }
    const word = { w, s: t, e: t + 0.3, p: 0.9 };
    t += 0.35;
    return [word];
  });
};
const script = (text: string): ScriptWord[] => say(text).map((w) => ({ ...w, clip: 'a', at: w.s }));

test('words end where the sound ends, and a quiet consonant is no pause', () => {
  const rate = 16000;
  const pcm = new Int16Array(rate * 4);
  // “Hello” 0.5–1.0, a pause, “happy” 1.6–2.2 with a silent p in it, “people” 2.2–2.8.
  for (const [a, b] of [[0.5, 1], [1.6, 1.85], [1.93, 2.2], [2.2, 2.8]]) for (let i = Math.round(a * rate); i < b * rate; i++) pcm[i] = 9000 * Math.sin(i * 0.2);
  for (let i = 0; i < pcm.length; i++) pcm[i] += ((i * 7919) % 41) - 20;
  const tokens: Token[] = [
    { text: ' Hel', p: 0.9, tDtw: 700 }, { text: 'lo', p: 0.8, tDtw: 900 }, { text: ',', p: 0.9, tDtw: 1500 },
    { text: ' happy', p: 0.9, tDtw: 2120 }, { text: ' people', p: 0.9, tDtw: 2700 }, { text: '.', p: 0.9, tDtw: 3400 },
  ];
  const words = wordsFrom(tokens, envelope(pcm, rate));
  assert.deepEqual(words.map((w) => w.w), ['Hello,', 'happy', 'people.']);
  near(words[0].s, 0.5, 0.03); near(words[0].e, 1, 0.03);
  near(words[1].s, 1.6, 0.03); near(words[1].e, 2.2, 0.07);
  near(words[2].s, words[1].e, 1e-9); near(words[2].e, 2.8, 0.05);
  assert.equal(words[0].p, 0.8);
  assert.deepEqual(wordsFrom([], envelope(pcm)), []);
});

test('a recording is divided at its quietest moments', () => {
  const rate = 48000 / PEAK_BLOCK;
  const buckets = Math.round(100 * rate);
  const peaks = new Uint8Array(buckets * 2);
  // Somebody speaks all the time, with a pause at 25, 47 and 71 seconds.
  for (let i = 0; i < buckets; i++) peaks[i * 2 + 1] = [25, 47, 71].some((t) => Math.abs(i / rate - t) < 0.4) ? 1 : 120;
  const parts = quietParts(peaks, buckets);
  assert.equal(parts[0].from, 0);
  near(parts[parts.length - 1].to, 100, 0.02);
  for (const [i, p] of parts.entries()) { assert.ok(p.to - p.from <= 29.01); if (i) assert.equal(p.from, parts[i - 1].to); }
  [25, 47, 71].forEach((t, i) => near(parts[i].to, t, 0.5));
});

test('only what can be heard as speech is listened to', () => {
  const p = project({
    clips: [clip('a', 0, 0, 5), clip('b', 5, 8, 12), clip('c', 9, 40, 50), clip('d', 19, 55, 58, { muted: true })],
    audio: [sound('m', 0, 0, 30, { audio: { role: 'music' } } as Partial<AudioItem>), sound('n', 2, 3, 9)],
  });
  const ranges = spokenRanges(p, find);
  // Parts that lie close together are read as one, so the context helps the model.
  assert.deepEqual(ranges.get('v'), [[0, 12], [40, 50]]);
  assert.deepEqual(ranges.get('w'), [[3, 9]]);
});

test('the script follows trims, speed and order', () => {
  const words = say('one two three four five six seven eight');
  const p = project({ clips: [clip('late', 0, 1.4, 2.8, { speed: 2 }), clip('early', 0.7, 0, 0.7)] });
  const list = scriptOf(p, find, () => words);
  assert.equal(list.map((w) => w.w).join(' '), 'five six seven eight one two');
  near(list[1].s, (1.75 - 1.4) / 2, 1e-3);
  near(list[4].s, 0.7, 1e-3);
  assert.equal(list[4].clip, 'early');
  assert.deepEqual(paragraphs([]), []);
  const text = script('It starts here. 1 Then it goes on 2 and on');
  assert.deepEqual(paragraphs(text).map((g) => text.slice(g.from, g.to).map((w) => w.w).join(' ')), ['It starts here.', 'Then it goes on', 'and on']);
});

test('cutting words keeps one natural pause and no half words', () => {
  const list = script('We build 0.4 um 0.2 a house');
  // “um” has the longer pause before it, that one stays.
  const um = partOf(list, 2, 2);
  assert.ok(um.from >= list[1].e && um.from <= list[2].s && um.to >= list[2].e && um.to <= list[3].s);
  near(list[3].s - list[1].e - (um.to - um.from), 0.45, 0.13);
  const first = partOf(list, 0, 0);
  assert.ok(first.from <= 0 && first.to > list[0].e && first.to <= list[1].s);
  const last = partOf(list, 4, 4);
  assert.ok(last.from >= list[3].e && last.to >= list[4].e);
});

test('long pauses, sounds like “um” and words said twice are found', () => {
  const list = script('So um we we build 1.5 the the, very very big house. No no. Uhm, 3 3 äh and');
  assert.deepEqual(fillers(list, 'en').map((i) => list[i].w), ['um', 'we', 'the', 'Uhm,']);
  assert.ok(fillers(list, 'de').some((i) => list[i].w === 'äh'));
  const long = pauses(list, 0.8, 0.3);
  assert.equal(long.length, 2);
  near(long[0].to - long[0].from, 1.55 - 0.3, 1e-6);
  assert.deepEqual(joinParts([{ from: 3, to: 4 }, { from: 1, to: 2 }, { from: 2.02, to: 3 }]), [{ from: 1, to: 4 }]);
});

test('a voice recorded over the picture is cut together with it', () => {
  const p = project({ clips: [clip('a', 0, 0, 20)], audio: [sound('voice', 2, 0, 15), { ...sound('song', 0, 0, 18, { audio: { role: 'music' } } as Partial<AudioItem>), lane: 2 }] });
  const q = removeRanges(p, [{ from: 4, to: 5 }, { from: 8, to: 10 }], MAGNET, new Set(['voice']));
  assert.equal(q.clips.reduce((sum, c) => sum + clipLength(c), 0), 17);
  const voice = q.audio.filter((a) => a.lane === 1).sort((a, b) => a.start - b.start);
  assert.deepEqual(voice.map((a) => [a.start, a.in, a.out]), [[2, 0, 2], [4, 3, 6], [7, 8, 15]]);
  // The music plays on.
  assert.deepEqual(q.audio.filter((a) => a.id === 'song').map((a) => [a.start, a.in, a.out]), [[0, 0, 18]]);
});

test('words are put together the way the language does it', () => {
  assert.equal(joinWords(['Hello', 'you.']), 'Hello you.');
  assert.equal(joinWords(['今日', 'は', '晴れ']), '今日は晴れ');
  assert.equal(joinWords(['使う', 'YouTube', 'を']), '使う YouTube を');
});
