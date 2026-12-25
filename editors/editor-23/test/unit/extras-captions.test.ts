// The parts of speech to text that need no model: finding speech, cutting windows,
// cleaning up words, job handling, and a whole run with a stand-in model.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { ROOT } from '../../server/config.ts';
import { MAX_WINDOW, analyzePcm, findSpeech, planWindows, readWindow, toSource } from '../../server/captions/audio.ts';
import type { Region } from '../../server/captions/audio.ts';
import type { RawWord, SpeechModel } from '../../server/captions/model.ts';
import { looksStuck, place, recognize } from '../../server/captions/recognize.ts';
import { createTranscriber, languageCode } from '../../server/captions/transcriber.ts';
import { fixTokenTimes } from '../../server/captions/model.ts';
import { collapseRepeats, dropPhantoms, groupCharacters, snapToSound, stripTags, tidy } from '../../server/captions/words.ts';
import type { Clip, MediaItem, TimedSound } from '../../shared/types.ts';
import { captionsForNew, groupWords, mapSpeech, mapWords, spokenClips, withoutDismissed } from '../../web/src/ui/library/captionText.ts';
import { deleteItems, dismissCaptions } from '../../web/src/state/ops.ts';
import type { ProjectData } from '../../shared/types.ts';
import { cutSpan, findFillers, findPhrase, retype, runRanges, speechTokens, tokenRanges } from '../../web/src/ui/library/transcript.ts';

// a folder of its own, so that two runs at the same time do not take each other's files
mkdirSync(path.join(ROOT, '.work', 'extras'), { recursive: true });
const dir = mkdtempSync(path.join(ROOT, '.work', 'extras', 'test-captions-'));
after(() => rmSync(dir, { recursive: true, force: true }));

/** s16le 48 kHz stereo; `bursts` are stretches of syllable-like sound */
function pcm(name: string, seconds: number, bursts: [number, number][], opts: { level?: number; right?: number; noise?: number } = {}): string {
  const { level = 0.4, right = 1, noise = 0 } = opts;
  const frames = Math.round(seconds * 48000);
  const data = Buffer.alloc(frames * 4);
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 48271) >>> 0) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < frames; i++) {
    const t = i / 48000;
    let v = noise * rnd();
    if (bursts.some(([a, b]) => t >= a && t < b)) {
      const syllable = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * t);
      v += level * syllable * syllable * Math.sin(2 * Math.PI * 220 * t);
    }
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 4);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * right)) * 32767), i * 4 + 2);
  }
  const file = path.join(dir, name);
  writeFileSync(file, data);
  return file;
}

const word = (text: string, start: number, end: number) => ({ text, start, end });
const near = (actual: number, expected: number, tolerance = 0.03) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);

describe('speech detection', () => {
  test('finds the stretches with sound, to 30 ms', async () => {
    const env = await analyzePcm(pcm('two.pcm', 8, [[1, 2.5], [5, 6]]));
    const regions = findSpeech(env);
    assert.equal(regions.length, 2);
    near(regions[0].start, 1);
    near(regions[0].end, 2.5);
    near(regions[1].start, 5);
    near(regions[1].end, 6);
  });

  test('silence, steady tones, hum and noise are not speech', async () => {
    for (const file of [
      pcm('silent.pcm', 5, []),
      pcm('noise.pcm', 10, [], { noise: 0.1 }),
      pcm('empty.pcm', 0, []),
    ]) {
      assert.deepEqual(findSpeech(await analyzePcm(file)), [], file);
    }
    const tone = Buffer.alloc(48000 * 5 * 4);
    for (let i = 0; i < 48000 * 5; i++) {
      const v = Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / 48000));
      tone.writeInt16LE(v, i * 4);
      tone.writeInt16LE(v, i * 4 + 2);
    }
    writeFileSync(path.join(dir, 'tone.pcm'), tone);
    assert.deepEqual(findSpeech(await analyzePcm(path.join(dir, 'tone.pcm'))), []);
  });

  test('very quiet recordings, one-sided microphones and inverted channels still count', async () => {
    for (const opts of [{ level: 0.008 }, { right: 0 }, { right: -1 }]) {
      const env = await analyzePcm(pcm('odd.pcm', 4, [[1, 2]], opts));
      const regions = findSpeech(env);
      assert.equal(regions.length, 1, JSON.stringify(opts));
      near(regions[0].start, 1);
      near(regions[0].end, 2);
    }
    assert.equal((await analyzePcm(pcm('left.pcm', 2, [[0.5, 1]], { right: 0 }))).channel, 'left');
    assert.equal((await analyzePcm(pcm('inverted.pcm', 2, [[0.5, 1]], { right: -1 }))).channel, 'left');
  });
});

describe('windows', () => {
  test('long silences are cut out and times map back', async () => {
    const file = pcm('gaps.pcm', 60, [[2, 4], [20, 22], [50, 52]]);
    const env = await analyzePcm(file);
    const windows = planWindows(env, findSpeech(env));
    assert.equal(windows.length, 1);
    assert.equal(windows[0].pieces.length, 3);
    assert.ok(windows[0].length < 9);
    near(windows[0].speech, 6, 0.1);
    const first = windows[0].pieces[0].end - windows[0].pieces[0].start;
    near(toSource(windows[0], 0.25), 2);
    near(toSource(windows[0], first + 0.25), 20);
    // on a seam a word ends in the earlier piece and starts in the later one
    near(toSource(windows[0], first, true), windows[0].pieces[0].end, 0.001);
    near(toSource(windows[0], first), windows[0].pieces[1].start, 0.001);
    const audio = await readWindow(file, env, windows[0]);
    assert.equal(audio.length, Math.round(windows[0].length * 16000));
  });

  test('talk without pauses is cut at its quietest moments, nothing lost or doubled', async () => {
    // 100 s of sound with a short dip every 10.7 s
    const bursts: [number, number][] = [];
    for (let t = 0; t < 100; t += 10.7) bursts.push([t, Math.min(100, t + 10.55)]);
    const env = await analyzePcm(pcm('long.pcm', 100, bursts));
    const windows = planWindows(env, findSpeech(env));
    const pieces = windows.flatMap((w) => w.pieces);
    for (const w of windows) assert.ok(w.length <= MAX_WINDOW + 0.001, `window of ${w.length} s`);
    for (let i = 1; i < pieces.length; i++) assert.ok(pieces[i].start >= pieces[i - 1].end - 1e-9);
    near(pieces.reduce((a, p) => a + p.end - p.start, 0), 100, 0.5);
    // every cut falls into one of the dips
    for (const w of windows.slice(1)) {
      const cut = w.pieces[0].start;
      const phase = cut % 10.7; // the dips run from 10.55 to 10.7
      assert.ok(phase > 10.5 || phase < 0.05, `cut at ${cut}`);
    }
  });
});

describe('cleaning up words', () => {
  const texts = (words: { text: string }[]) => words.map((w) => w.text);
  const everywhere: Region[] = [{ start: 0, end: 100 }];
  const line = (text: string, step = 0.4) => text.split(' ').map((t, i) => word(t, i * step, i * step + step * 0.9));

  test('noise tags and bare punctuation go, real words stay', () => {
    const input = line('[BLANK_AUDIO] Hello (upbeat music) there ♪ *sighs* - [ Music ] f***ing great um, uh');
    assert.deepEqual(texts(stripTags(input)), ['Hello', 'there', 'f***ing', 'great', 'um,', 'uh']);
    assert.deepEqual(stripTags(line('♪♪ [Music] ...')), []);
  });

  test('a model stuck in a loop is shortened', () => {
    const stuck = line(Array(12).fill('thank you so much.').join(' '));
    assert.deepEqual(texts(collapseRepeats(stuck, everywhere)), ['thank', 'you', 'so', 'much.']);
    const single = line('I I I I I I I I I went home');
    assert.deepEqual(texts(collapseRepeats(single, everywhere)), ['I', 'I', 'I', 'went', 'home']);
  });

  test('people repeating themselves are left alone', () => {
    for (const said of ['no no no that is very very very good', "let's go let's go let's go", 'the more the better the more the better']) {
      assert.deepEqual(texts(collapseRepeats(line(said), everywhere)), said.split(' '));
    }
  });

  test('words with no sound under them and stock phrases from noise are dropped', () => {
    const speech: Region[] = [{ start: 0, end: 2 }, { start: 10, end: 10.1 }];
    const words = [word('Real', 0.1, 0.5), word('words.', 0.6, 1.2), word('Ghost', 6, 6.5), word('Thank', 10, 10.6), word('you.', 10.6, 11.4)];
    assert.deepEqual(texts(dropPhantoms(words, speech)), ['Real', 'words.']);
    // the same phrase actually spoken stays
    const said = [word('Thank', 0.1, 0.5), word('you.', 0.5, 0.9)];
    assert.deepEqual(texts(dropPhantoms(said, speech)), ['Thank', 'you.']);
    assert.deepEqual(dropPhantoms([word('Subtitles', 0, 0.5), word('by', 0.5, 0.7), word('Amara.org', 0.7, 1.9)], speech), []);
  });

  /** a level for every 10 ms: `sounds` are loud, the rest is silent */
  const levels = (seconds: number, sounds: [number, number][], loud = -16) => {
    const db = new Float32Array(Math.round(seconds * 100)).fill(-90);
    for (const [a, b] of sounds) db.fill(loud, Math.round(a * 100), Math.round(b * 100));
    return db;
  };
  const snapped = (words: ReturnType<typeof word>[], db: Float32Array, bright?: Float32Array) =>
    snapToSound(words, db, 0.01, -50, bright).map((w) => [w.text, Math.round(w.start * 100) / 100, Math.round(w.end * 100) / 100]);

  test('word times move onto the sound', () => {
    const db = levels(10, [[1, 3.4], [6, 8]]);
    const words = [word('Hello', 1.3, 1.9), word('there.', 2, 4.8), word('Again', 6.35, 6.8), word('now.', 6.8, 9.5)];
    const out = snapped(words, db);
    assert.deepEqual([out[0][1], out[1][2], out[2][1], out[3][2]], [1, 3.4, 6, 8]);
  });

  test('a word with a short pause inside keeps both halves', () => {
    assert.deepEqual(snapped([word('internationally', 1.0, 1.87)], levels(3, [[0.5, 1.2], [1.25, 1.93]])), [['internationally', 0.5, 1.93]]);
  });

  test('sound the model left between two words is not left outside both', () => {
    // "salt" really ends at 1.6, the model says 1.35; the pause after it is long
    const out = snapped([word('salt', 1.0, 1.35), word('water', 2.6, 3.0)], levels(4, [[1, 1.6], [2.5, 3.1]]));
    assert.deepEqual(out, [['salt', 1, 1.6], ['water', 2.5, 3.1]]);
  });

  test('a drawn-out hum before a word that starts sharply belongs to the hum', () => {
    // "um" runs straight into "the": its "m" lasts until the dip at 1.31, then comes the hiss of "th"
    const db = levels(3, [[1, 1.9]]);
    db.fill(-36, 130, 132);
    const bright = new Float32Array(db.length).fill(0.001);
    bright.fill(0.2, 132, 134);
    const out = snapped([word('um', 1.0, 1.12), word('the', 1.12, 1.28), word('dough', 1.28, 1.6)], db, bright);
    assert.ok((out[0][2] as number) >= 1.3 && (out[0][2] as number) <= 1.33, JSON.stringify(out));
    assert.ok((out[1][1] as number) >= (out[0][2] as number));
    // "the" keeps a length of its own and "dough" moves along
    assert.ok((out[1][2] as number) - (out[1][1] as number) >= 0.08 && (out[2][1] as number) >= 1.4, JSON.stringify(out));
  });

  test('between words that run into each other, a hiss says where one ends', () => {
    // "we should": the model is early, and there is a dip just before its time
    const db = levels(3, [[1, 2]]);
    db.fill(-30, 137, 139);
    const bright = new Float32Array(db.length).fill(0.001);
    bright.fill(0.3, 145, 156);
    const starts = snapped([word('we', 1.0, 1.36), word('should', 1.36, 2.0)], db, bright);
    assert.deepEqual([starts[0][2], starts[1][1]], [1.45, 1.45]);
    // "this and": the next word begins when the hiss is over
    const ends = snapped([word('this', 1.0, 1.34), word('and', 1.34, 2.0)], levels(3, [[1, 2]]), bright.map((_, i) => (i >= 130 && i < 144 ? 0.3 : 0.001)));
    assert.deepEqual([ends[0][2], ends[1][1]], [1.44, 1.44]);
  });

  test('with nothing else to go by, the boundary leans later than the model puts it', () => {
    const db = levels(3, [[1, 2]]);
    db.fill(-30, 140, 141);
    db.fill(-30, 152, 153);
    const out = snapped([word('I', 1.0, 1.46), word('am', 1.46, 2.0)], db);
    assert.equal(out[1][1], 1.52);
  });

  test('each token gets its own time back, not that of the token after it', () => {
    const model = { _extract_token_timestamps: () => ({ data: new Float32Array([1, 2, 3, 4, 5, 6]), dims: [2, 3] }) };
    fixTokenTimes(model);
    assert.deepEqual([...model._extract_token_timestamps().data], [1, 1, 2, 4, 4, 5]);
  });

  test('words come out in order, apart and inside the file', () => {
    const out = tidy([word('a', 1, 2), word('b', 1.5, 1.4), word('c', 1.2, 99)], 10);
    for (let i = 0; i < out.length; i++) {
      assert.ok(out[i].end > out[i].start && out[i].end <= 10);
      if (i) assert.ok(out[i].start >= out[i - 1].end - 1e-9, JSON.stringify(out));
    }
  });

  test('continuations join, characters group into phrases', () => {
    const window = { pieces: [{ start: 0, end: 20 }], length: 20, speech: 20 };
    const raw: RawWord[] = [{ text: ' aujourd', start: 1, end: 1.3 }, { text: "'hui", start: 1.3, end: 1.8 }, { text: ' oui', start: 2, end: 2.4 }, { text: ' late', start: 25, end: 26 }];
    assert.deepEqual(texts(place(raw, window, 'fr')), ["aujourd'hui", 'oui']);
    const chars = [...'今日は本棚。作る'].map((c, i) => word(c, i * 0.2, i * 0.2 + 0.2));
    assert.deepEqual(texts(groupCharacters(chars)), ['今日は本', '棚。', '作る']);
  });

  test('loops are recognised by how well they compress', () => {
    assert.equal(looksStuck(Array(40).fill({ text: ' and then', start: 0, end: 0 })), true);
    const normal = 'Today we are going to build a wooden bookshelf from scratch so first you need to measure the wall very carefully and then cut the boards to length';
    assert.equal(looksStuck(normal.split(' ').map((t) => ({ text: ' ' + t, start: 0, end: 0 }))), false);
  });
});

/** says one word per piece of the window it is given */
function standIn(log: { windows: number[]; detected: number }): SpeechModel {
  return {
    languages: ['en', 'de'],
    async detect() {
      log.detected++;
      return [{ language: 'de', probability: 0.99 }, { language: 'en', probability: 0.01 }];
    },
    async transcribe(audio, language, opts) {
      log.windows.push(audio.length / 16000);
      opts?.onPosition?.(audio.length / 32000);
      return [{ text: ` ${language}`, start: 0.25, end: 1 }];
    },
    async dispose() {},
  };
}

describe('a whole run', () => {
  test('detects the language once, reads window by window, reports rising progress', async () => {
    const bursts: [number, number][] = [];
    for (let t = 1; t < 89; t += 6) bursts.push([t, t + 5]);
    const file = pcm('run.pcm', 90, bursts);
    const log = { windows: [] as number[], detected: 0 };
    const progress: number[] = [];
    const result = await recognize(async () => standIn(log), file, null, { onProgress: (p) => progress.push(p) });
    assert.equal(result.language, 'de');
    assert.equal(log.detected, 1);
    assert.ok(log.windows.length >= 3 && log.windows.every((s) => s <= MAX_WINDOW));
    assert.equal(result.words.length, log.windows.length);
    near(result.words[0].start, 1);
    assert.ok(progress.length > log.windows.length);
    for (let i = 1; i < progress.length; i++) assert.ok(progress[i] >= progress[i - 1] - 1e-9 && progress[i] <= 1);
  });

  test('silence needs no model at all', async () => {
    const result = await recognize(() => Promise.reject(new Error('must not load')), pcm('quiet.pcm', 3, []), 'en');
    assert.deepEqual(result, { words: [], language: 'en' });
  });

  test('stops when asked', async () => {
    let asked = false;
    await assert.rejects(recognize(async () => standIn({ windows: [], detected: 0 }), pcm('stop.pcm', 3, [[1, 2]]), 'en', { shouldStop: () => asked, onProgress: () => (asked = true) }), /stopped/);
  });
});

describe('jobs', () => {
  test('language names and codes are understood', () => {
    const known = ['en', 'de', 'fr', 'no', 'jw', 'zh'];
    assert.equal(languageCode('de', known), 'de');
    assert.equal(languageCode('de-AT', known), 'de');
    assert.equal(languageCode('German', known), 'de');
    assert.equal(languageCode('nb', known), 'no');
    assert.equal(languageCode(undefined, known), null);
    assert.equal(languageCode('auto', known), null);
    assert.equal(languageCode('xx', known), undefined);
    assert.equal(languageCode('klingon', known), undefined);
  });

  test('without the model nothing is available', async () => {
    const t = createTranscriber({ modelDir: path.join(dir, 'no-model') });
    assert.equal(t.available(), false);
    const job = t.start('m', path.join(dir, 'x.pcm'));
    assert.equal(job.status, 'failed');
    assert.match(job.error!, /not installed/);
    assert.equal(t.get(job.id)?.status, 'failed');
    assert.equal(t.get('nothing'), null);
    await t.stop();
  });
});

// ---------------------------------------------------------------- captions on the timeline (editor)

describe('captions stay within what they were transcribed from', () => {
  const clip = (mediaId: string, start: number, from: number, to: number, extra: Partial<TimedSound> = {}): TimedSound => ({
    id: `c-${mediaId}-${start}`, mediaId, start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...extra,
  });

  test('word times are clamped to the trimmed clip', () => {
    const words = mapWords([clip('a', 0, 1, 3)], { a: [word('before', 0.2, 0.8), word('into', 0.8, 1.4), word('end', 2.7, 3.2), word('after', 3.4, 3.9)] });
    assert.deepEqual(words.map((w) => w.text), ['into', 'end']);
    assert.equal(words[0].start, 0);
    assert.equal(words.at(-1)!.end, 2);
  });

  test('the line does not stay on past the end of the clip', () => {
    const sources = [clip('a', 0, 0, 5)];
    const captions = groupWords(mapWords(sources, { a: [word('the', 4.3, 4.6), word('end.', 4.6, 4.98)] }), 16 / 9, sources);
    assert.equal(captions.length, 1);
    assert.equal(captions[0].end, 5);
    // with room left, it stays a moment longer
    const roomy = [clip('a', 0, 0, 8)];
    assert.equal(groupWords(mapWords(roomy, { a: [word('end.', 4.6, 4.98)] }), 16 / 9, roomy)[0].end, 5.18);
  });

  test('a short last word that begins before a cut stays with its sentence', () => {
    const spoken = { a: [word('basically', 4.6, 4.94), word('it.', 4.94, 5.06), word('Thanks', 7, 7.5)] };
    const cut = [clip('a', 0, 0, 5), clip('a', 5, 7, 9)];
    assert.deepEqual(mapWords(cut, spoken).map((w) => w.text), ['basically', 'it.', 'Thanks']);
    assert.equal(mapWords(cut, spoken)[1].end, 5);
    // where the file simply goes on, the next piece has the word, once
    const split = [clip('a', 0, 0, 5), clip('a', 5, 5, 9)];
    assert.deepEqual(mapWords(split, spoken).map((w) => w.text), ['basically', 'it.', 'Thanks']);
  });

  test('a filler that was cut out does not come back in the captions', () => {
    // the cut starts exactly where "um" did
    const spoken = { a: [word('and', 0.7, 1.0), word('um,', 1.0, 1.2), word('then', 1.3, 1.6)] };
    const cut = [clip('a', 0, 0, 1), clip('a', 1, 1.3, 3)];
    assert.deepEqual(mapWords(cut, spoken).map((w) => w.text), ['and', 'then']);
    const late = { a: [word('and', 0.7, 1.0), word('um,', 1.01, 1.2), word('then', 1.3, 1.6)] };
    assert.deepEqual(mapWords(cut, late).map((w) => w.text), ['and', 'then']);
  });

  test('a rounded end does not reach past an end that is not on a millisecond', () => {
    const sources = [clip('a', 0, 0, 10, { speed: 1.5 })];
    const captions = groupWords(mapWords(sources, { a: [word('end.', 9.5, 10.4)] }), 16 / 9, sources);
    assert.ok(captions[0].end <= 10 / 1.5);
    assert.ok(captions[0].words![0].end <= 10 / 1.5);
  });

  test('two pieces that carry straight on count as one, a cut does not', () => {
    const split = [clip('a', 0, 0, 2), clip('a', 2, 2, 6)];
    const words = { a: [word('one.', 1.5, 1.95), word('two', 3, 3.4)] };
    assert.equal(groupWords(mapWords(split, words), 16 / 9, split)[0].end, 2.15);
    const cut = [clip('a', 0, 0, 2), clip('a', 2, 2.5, 6)];
    assert.equal(groupWords(mapWords(cut, words), 16 / 9, cut)[0].end, 2);
  });

  test('speech from a separate microphone is read at its offset', () => {
    const sources = [clip('camera', 10, 2, 6, { soundFrom: { mediaId: 'mic', offset: 1.5 } })];
    const words = mapWords(sources, { mic: [word('hello', 4, 4.4)], camera: [word('wrong', 3, 3.5)] });
    assert.deepEqual(words.map((w) => [w.text, w.start, w.end]), [['hello', 10.5, 10.9]]);
    // an item already rewritten to play the microphone file is not shifted a second time
    const asPlayed = [{ ...sources[0], mediaId: 'mic', in: 3.5, out: 7.5 }];
    assert.deepEqual(mapWords(asPlayed, { mic: [word('hello', 4, 4.4)] }).map((w) => [w.text, w.start, w.end]), [['hello', 10.5, 10.9]]);
  });
});

describe('editing by text', () => {
  const words = [word('Hello,', 1.2, 1.6), word('you', 1.7, 1.9), word('know', 1.9, 2.2), word('this.', 4, 4.5)];

  test('long pauses stand between the words, also before and after them', () => {
    const tokens = speechTokens(words, 7);
    assert.deepEqual(tokens.map((t) => (t.word === undefined ? Math.round((t.end - t.start) * 10) / 10 : t.text)), [1.2, 'Hello,', 'you', 'know', 1.8, 'this.', 2.5]);
  });

  test('a chosen pause leaves a breath on both sides, words take the pause between them along', () => {
    const tokens = speechTokens(words, 7);
    const ranges = tokenRanges(tokens, words, new Set([4]));
    near(ranges[0].start, 2.3, 1e-6);
    near(ranges[0].end, 3.9, 1e-6);
    const run = tokenRanges(tokens, words, new Set([3, 4, 5]));
    assert.equal(run.length, 1);
    near(run[0].start, 1.9, 1e-6);
    near(run[0].end, 4.6, 1e-6);
    // the silence before the first word and after the last goes to the very edge
    assert.equal(tokenRanges(tokens, words, new Set([0]))[0].start, 0);
    assert.equal(tokenRanges(tokens, words, new Set([6]))[0].end, 7);
  });

  test('find ignores case and punctuation and finds phrases', () => {
    const tokens = speechTokens(words, 7);
    assert.deepEqual(findPhrase(tokens, 'you KNOW'), [[2, 3]]);
    assert.deepEqual(findPhrase(tokens, 'hello'), [[1, 1]]);
    assert.deepEqual(findPhrase(tokens, 'know this'), [[3, 5]]);
    assert.deepEqual(findPhrase(tokens, 'nothing'), []);
    assert.deepEqual(findPhrase(tokens, '  '), []);
  });
});

describe('removing words leaves their neighbours whole', () => {
  test('a cut between words that run together stays off both, on the frame grid', () => {
    const words = [word('salt', 1.0, 1.21), word('um', 1.21, 1.52), word('the', 1.52, 2)];
    const span = cutSpan(words, 1, 1, 30);
    assert.ok(span.start >= 1.21 - 1e-6 && span.end <= 1.52 + 1e-6, JSON.stringify(span));
    near(span.start, 37 / 30, 1e-6);
    near(span.end, 45 / 30, 1e-6);
  });

  test('where there is a pause, some of it stays on both sides', () => {
    const words = [word('salt', 1.0, 1.5), word('um', 2, 2.3), word('the', 2.6, 3)];
    const [span] = runRanges(words, new Set([1]), 30);
    assert.ok(span.start >= 1.5 + 0.04 && span.start <= 2, JSON.stringify(span));
    assert.ok(span.end >= 2.3 && span.end <= 2.6 - 0.04, JSON.stringify(span));
  });

  test('hesitations are found however long, ordinary words of other languages are not', () => {
    const list = (text: string) => text.split(' ').map((t) => ({ text: t }));
    const found = (text: string) => [...findFillers(list(text), new Set(['um', 'aeh']))].map((i) => list(text)[i].text);
    assert.deepEqual(found('Umum, so ummm I uhh think errr uh-huh that hmm works'), ['Umum,', 'ummm', 'uhh', 'errr', 'hmm']);
    assert.deepEqual(found('und er ist nicht da und das ist, ähm, die Frage die er hat'), ['ähm,']);
  });

  test('a corrected caption keeps the times of the words that stayed', () => {
    const c = {
      id: 'c', start: 1, end: 3, text: 'we bake bred today',
      words: [word('we', 1, 1.2), word('bake', 1.2, 1.6), word('bred', 1.6, 2.4), word('today', 2.4, 3)],
    };
    retype(c, 'we bake our bread today');
    assert.equal(c.text, 'we bake our bread today');
    assert.deepEqual(c.words.map((w) => w.text), ['we', 'bake', 'our', 'bread', 'today']);
    // only the words around the new one give up time
    assert.deepEqual([c.words[0].start, c.words[3].end, c.words[4].start, c.words[4].end], [1, 2.4, 2.4, 3]);
  });
});

describe('captioning new footage after lines were deleted', () => {
  const said = { rec: [word('one', 1, 1.4), word('two', 1.5, 1.9), word('three', 4, 4.5), word('four', 6, 6.4)] };
  /** a clip that plays the camera file but sounds like a separate recording 0.5 s ahead */
  const project = (): ProjectData => ({
    name: 'p', width: 1920, height: 1080, fps: 30, audio: [], titles: [],
    clips: [{ id: 'c1', mediaId: 'cam', start: 0, in: 0, out: 8, volume: 1, fadeIn: 0, fadeOut: 0, soundFrom: { mediaId: 'rec', offset: 0.5 } }],
  });
  const captioned = (p: ProjectData) => {
    p.captions = groupWords(mapWords(p.clips, said), 1.78, p.clips);
    return p;
  };
  const again = (p: ProjectData) => captionsForNew(p.captions ?? [], mapWords(p.clips, withoutDismissed(said, p.captionsDismissed)), 1.78, p.clips);

  test('a line deleted on its own stays deleted, also for synced sound', () => {
    const p = captioned(project());
    const line = p.captions!.find((c) => c.text.includes('three'))!;
    deleteItems(p, [line.id], { magnetic: true });
    const spans = p.captionsDismissed!.rec;
    assert.equal(spans.length, 1);
    near(spans[0][0], 4);
    near(spans[0][1], 4.5);
    assert.deepEqual(again(p), []);
  });

  test('other lines still come: only what was deleted is left out', () => {
    const p = captioned(project());
    const [first] = p.captions!;
    dismissCaptions(p, [first.id]);
    p.captions = [];
    const words = again(p).flatMap((c) => c.words!.map((w) => w.text));
    assert.deepEqual(words, ['three', 'four']);
  });

  test('lines that go with their footage leave no trace', () => {
    const p = captioned(project());
    deleteItems(p, ['c1', ...p.captions!.map((c) => c.id)], { magnetic: true });
    assert.equal(p.captionsDismissed, undefined);
  });
});

describe('a second speaker on another sound track', () => {
  const file = (id: string): MediaItem => ({ id, name: id, type: 'video', duration: 30, width: 1920, height: 1080, hasAudio: true, speech: true, status: 'ready', progress: 1, createdAt: '', size: 1, fps: 30 });
  const media = { host: file('host'), guest: file('guest') };
  const take: Clip = { id: 'c', mediaId: 'host', start: 0, in: 0, out: 30, volume: 1, fadeIn: 0, fadeOut: 0, extraSound: [{ mediaId: 'guest', volume: 1, voice: true }] };
  const said = (text: string, start: number, end: number) => ({ text, start, end });

  test('is listened to as well, so what they say is captioned', () => {
    const sources = spokenClips([take], media);
    assert.deepEqual(sources.map((c) => c.mediaId), ['host', 'guest']);
    const { words, over } = mapSpeech(sources, { host: [said('Welcome', 1, 1.4), said('thanks', 22, 22.4)], guest: [said('Hello', 10, 10.5), said('there', 10.5, 11)] });
    assert.deepEqual(words.map((w) => w.text), ['Welcome', 'Hello', 'there', 'thanks']);
    assert.deepEqual(over, []);
  });

  test('a mix and a microphone that hold the same words count them once', () => {
    const sources = spokenClips([take], media);
    const { words, over } = mapSpeech(sources, {
      host: [said('grind', 2, 2.4), said('coarser', 2.5, 3), said('um', 5, 5.3)],
      guest: [said('Grind', 2.08, 2.45), said('Corsa', 2.55, 3.05), said('um,', 5.1, 5.4)],
    });
    assert.deepEqual(words.map((w) => w.text), ['grind', 'coarser', 'um']);
    assert.deepEqual(words.map((w) => w.end - w.start > 0.25), [true, true, true], 'and none is cut short by its double');
    assert.equal(over.length, 1, 'only where the two heard different words');
  });

  test('two people at once: the clip\'s own word stays, and the moment is noted', () => {
    const { words, over } = mapSpeech(spokenClips([take], media), { host: [said('um', 12, 12.4)], guest: [said('yesterday', 12.1, 12.7)] });
    assert.deepEqual(words.map((w) => w.text), ['um']);
    assert.deepEqual(over, [{ start: 12.1, end: 12.7 }]);
  });
});
