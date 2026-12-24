// The parts of the speech recognition that need no model: windows, words, times, and fetching the model.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { placesOf, wordsOf } from '../src/server/speech/align';
import { hear, type Heard, type Writer } from '../src/server/speech/hear';
import { BANDS, COLUMNS, melPicture, RATE } from '../src/server/speech/mel';
import { fineLevels, settle } from '../src/server/speech/times';
import { Tokens } from '../src/server/speech/tokens';
import { STEP } from '../src/server/speech/voice';
import { Planner, voiceSpans, type Window } from '../src/server/speech/windows';
import list from '../src/server/speech/models.json';
import { newDataDir } from './helpers/server';
import { problemsIn } from './speech-server/speech';

const assets = resolve('assets/speech');
const steps = (seconds: number) => Math.round((seconds * RATE) / STEP);
const seconds = (samples: number) => samples / RATE;

describe('windows', () => {
  /** Runs a planner over a file in which somebody speaks from .. to (seconds), read 8 seconds at a time. */
  function plan(duration: number, speech: [number, number][], from = 0): Window[] {
    const voice = Array.from({ length: steps(duration) }, (_, i) => (speech.some(([a, b]) => i >= steps(a) && i < steps(b)) ? 0.95 : 0.02));
    const loud = voice.map((v, i) => (i % 97 === 0 ? v / 4 : v));
    const start = Math.round((from * RATE) / STEP), planner = new Planner(start * STEP), out: Window[] = [];
    for (let at = start; at < voice.length; at += 250) {
      planner.push(voice.slice(at, at + 250), loud.slice(at, at + 250));
      for (let w = planner.next(at + 250 >= voice.length); w; w = planner.next(at + 250 >= voice.length)) out.push(w);
    }
    return out;
  }
  const length = (w: Window) => w.pieces.reduce((sum, p) => sum + seconds(p.to - p.from), 0);

  it('hears every voice once, in windows that fit, and never cuts inside a phrase', () => {
    const speech: [number, number][] = [];
    for (let at = 1, i = 0; at < 600; i++) { const long = 1 + ((i * 7) % 11) / 2; speech.push([at, at + long]); at += long + 0.4 + ((i * 5) % 7) / 4; }
    const windows = plan(610, speech);
    for (const w of windows) expect(length(w)).toBeLessThanOrEqual(28.1);
    const voices = windows.flatMap((w) => w.voice);
    expect(voices.length).toBe(speech.length);
    voices.forEach((v, i) => { expect(seconds(v.from)).toBeCloseTo(speech[i][0], 1); expect(seconds(v.to)).toBeCloseTo(speech[i][1], 1); });
    windows.forEach((w, i) => { if (w.pieces.length) expect(w.pieces[0].from).toBeGreaterThanOrEqual(windows[i - 1]?.until ?? 0); });
    expect(seconds(windows.at(-1)!.until)).toBeCloseTo(610, 1);
  });
  it('goes on in the same way after a restart between two windows', () => {
    const speech = Array.from({ length: 40 }, (_, i): [number, number] => [i * 5 + 1, i * 5 + 4.2]);
    const all = plan(200, speech), from = seconds(all[1].until);
    expect(plan(200, speech, from).map((w) => w.until)).toEqual(all.slice(2).map((w) => w.until));
  });
  it('leaves out long pauses and reports progress when nobody speaks', () => {
    const silent = plan(300, []);
    expect(silent.length).toBeGreaterThan(3);
    expect(silent.every((w) => !w.pieces.length)).toBe(true);
    const [w] = plan(50, [[2, 4], [40, 42]]);
    expect(length(w)).toBeLessThan(6);
    expect(w.voice.length).toBe(2);
  });
  it('finds a quiet place when somebody speaks without a pause', () => {
    const windows = plan(100, [[0, 100]]);
    for (const w of windows.slice(0, -1)) {
      expect(length(w)).toBeGreaterThan(13);
      expect(((w.until / STEP) + 1) % 97).toBeLessThanOrEqual(2);
    }
    for (const [i, w] of windows.entries()) if (i) expect(w.pieces[0].from).toBe(windows[i - 1].until);
  });
  it('ignores clicks and closes short gaps', () => {
    const voice = new Array(steps(4)).fill(0);
    voice[10] = 0.9;
    for (let i = 40; i < 60; i++) voice[i] = 0.9;
    for (let i = 64; i < 90; i++) voice[i] = 0.9;
    expect(voiceSpans(voice)).toEqual([{ from: 40, to: 90 }]);
  });
});

describe('words', () => {
  /** Tokens that are given as text. */
  const source = (texts: string[]) => ({ bytes: (t: number) => Buffer.from(texts[t]) });
  const words = (texts: string[], language = 'en') => wordsOf(texts.map((_, i) => i), language, source(texts)).map((w) => [w.text, w.first, w.end]);

  it('are separated by spaces and keep their punctuation', () => {
    expect(words([' Hel', 'lo', ',', ' it', "'s", ' me', '.'])).toEqual([['Hello,', 0, 3], ["it's", 3, 5], ['me.', 5, 7]]);
    expect(words([' He', ' said', ' "', 'no', '"', ' –', ' twice', ' ...'])).toEqual([['He', 0, 1], ['said', 1, 2], ['"no"', 2, 5].with(2, 6), ['twice...', 6, 8]]);
    expect(words([' „', 'Ja', '“', '.'], 'de')).toEqual([['„Ja“.', 0, 4]]);
    expect(words([])).toEqual([]);
    expect(words([' ...'])).toEqual([]);
  });
  it('come from a dictionary where people write no spaces', () => {
    const found = words(['今日', 'は', 'いい', '天', '気', 'です', '。'], 'ja').map(([text]) => text as string);
    expect(found.join('')).toBe('今日はいい天気です。');
    expect(found.length).toBeGreaterThan(2);
    expect(found.at(-1)).toMatch(/。$/);
  });
  it('survive characters that are spread over several tokens', () => {
    const bytes = Buffer.from(' für dich'), parts = [bytes.subarray(0, 3), bytes.subarray(3, 5), bytes.subarray(5)];
    expect(wordsOf([0, 1, 2], 'de', { bytes: (t) => parts[t] })).toEqual([{ text: 'für', first: 0, end: 2 }, { text: 'dich', first: 2, end: 3 }]);
  });
  it('tokens turn into the same text again', () => {
    const tokens = new Tokens(join(assets, 'whisper-base'));
    for (const text of [' Um, today I, uh, want to show you.', ' Ähm, größer – 3 €!', ' 今日は、いい天気です。']) expect(tokens.decode(tokens.encode(text))).toBe(text);
    expect(tokens.encode(' hello world')).toEqual([7751, 1002]);
  });
});

describe('times', () => {
  it('follow the way the decoder looks through the sound', () => {
    // Three tokens and the end, each looking at its own part.
    const parts = [[0, 10], [10, 14], [14, 40], [40, 50]];
    const rows = parts.map(([a, b]) => Float32Array.from({ length: 50 }, (_, c) => (c >= a && c < b ? 1 : -0.3)));
    expect(placesOf(rows)).toEqual([0, 10, 14, 40]);
  });

  /** Sound that is loud from .. to (seconds). */
  const levels = (duration: number, loud: [number, number][], quiet = 0.001) => fineLevels(Float32Array.from({ length: duration * RATE }, (_, i) => (loud.some(([a, b]) => i >= a * RATE && i < b * RATE) ? 0.3 : quiet) * Math.sin(i / 3)));
  const word = (text: string, start: number, end: number) => ({ text, start, end });

  it('end where the voice ends, and begin where it begins', () => {
    const found = settle([word('one', 0, 1.12), word('two', 1.12, 2.6), word('three', 2.6, 4)], [{ start: 0.5, end: 1.55 }, { start: 2.5, end: 3.5 }], levels(4, [[0.5, 1], [1.1, 1.5], [2.5, 2.95], [3.05, 3.5]]));
    const edges = found.flatMap((w) => [w.start, w.end]);
    [0.5, 1, 1.1, 1.5, 2.5, 3.5].forEach((want, i) => expect(Math.abs(edges[i] - want), `${edges[i]} should be ${want}`).toBeLessThan(0.021));
  });
  it('stay in order and have a length, whatever comes in', () => {
    const wild = [word('a', 3, 3), word('b', 3, 2.9), word('c', 0, 9), word('d', 9, 9.4), word('e', 1.2, 1.2)];
    const found = settle(wild, [{ start: 0.5, end: 1.5 }, { start: 2.8, end: 3.6 }], levels(4, [[0.5, 1.5], [2.8, 3.6]]));
    expect(found.length).toBeGreaterThan(2);
    found.forEach((w, i) => { expect(w.end - w.start).toBeGreaterThan(0.05); if (i) expect(w.start).toBeGreaterThanOrEqual(found[i - 1].end); });
  });
  it('drops words where nobody speaks', () => {
    expect(settle([word('ghost', 2, 2.5), word('real', 5, 5.5)], [{ start: 5, end: 5.6 }], levels(7, [[5, 5.6]])).map((w) => w.text)).toEqual(['real']);
  });
  it('do not run into the music next to a word', () => {
    const [w] = settle([word('loud', 1, 2)], [{ start: 1, end: 2 }], levels(4, [[1, 2]], 0.2));
    expect([w.start, w.end]).toEqual([1, 2]);
  });
});

it('the picture of a tone is bright in its band only', () => {
  const picture = melPicture(Float32Array.from({ length: 2 * RATE }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / RATE)));
  const column = (c: number) => Array.from({ length: BANDS }, (_, b) => picture[b * COLUMNS + c]);
  const bright = column(100), top = bright.indexOf(Math.max(...bright));
  // 1000 Hz is mel 15 of 45.2 on the Slaney scale.
  expect(top).toBeGreaterThanOrEqual(25);
  expect(top).toBeLessThanOrEqual(27);
  expect(bright[60]).toBeLessThan(bright[top] - 1);
  // Silence is as dark as it gets: 8 powers of ten below the brightest point.
  expect(Math.max(...column(1000))).toBeCloseTo(picture.reduce((a, b) => Math.max(a, b)) - 2, 1);
});

describe('fetching the model', () => {
  const target = newDataDir();
  afterAll(() => rmSync(target, { recursive: true, force: true }));
  const fetchModel = (host: string, args: string[] = []) => new Promise<{ code: number | null; out: string }>((done) => {
    const child = spawn(process.execPath, ['scripts/get-speech-model.mjs', ...args], { env: { ...process.env, SPEECH_MODEL_HOST: host, SPEECH_MODELS: target } });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.once('close', (code) => done({ code, out }));
  });

  it('comes through a bad connection, checks what arrives, and does nothing the second time', async () => {
    const asked: string[] = [];
    const server = createServer((req, res) => {
      const [, repository, file] = /^\/(.+)\/resolve\/[0-9a-f]{40}\/(.+)$/.exec(req.url!)!;
      const model = Object.values(list).find((m) => m.repository === repository)!, path = join(assets, model.folder, file);
      asked.push(`${file} ${req.headers.range ?? ''}`);
      const tries = asked.filter((a) => a.startsWith(`${file} `)).length, { size } = statSync(path);
      if (file === 'config.json' && tries === 1) { res.writeHead(503).end(); return; }
      if (file === 'generation_config.json' && tries === 1) { res.end(Buffer.alloc(size)); return; }
      const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
      res.writeHead(from ? 206 : 200, { 'Content-Length': size - from });
      if (file.includes('decoder') && tries === 1) { createReadStream(path, { end: 20_000_000 }).on('data', (d) => res.write(d)).on('end', () => res.destroy()); return; }
      createReadStream(path, { start: from }).pipe(res);
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const first = await fetchModel(host);
      expect(first.out).toContain('Speech recognition is ready');
      expect(first.code).toBe(0);
      for (const model of [list.voice, list.base]) {
        for (const f of model.files) expect(createHash('sha256').update(readFileSync(join(target, model.folder, f.path))).digest('hex')).toBe(f.sha256);
      }
      // The second half of the large file only.
      expect(asked.filter((a) => a.includes('decoder')).at(-1)).toMatch(/bytes=\d{7,}-$/);
      const count = asked.length;
      expect((await fetchModel(host)).code).toBe(0);
      expect(asked.length).toBe(count);
    } finally { server.close(); }
  });
  it('says in one line what is missing when there is no internet', async () => {
    rmSync(target, { recursive: true, force: true });
    const { code, out } = await fetchModel('http://127.0.0.1:9');
    expect(code).toBe(1);
    expect(out.trim().split('\n').length).toBe(1);
    expect(out).toContain('node scripts/get-speech-model.mjs');
    expect(existsSync(join(target, 'silero-vad/onnx/model.onnx'))).toBe(false);
  });
  it('refuses a name it does not know', async () => { expect((await fetchModel('http://127.0.0.1:9', ['huge'])).code).toBe(2); });
});

describe('distrust', () => {
  /** A Whisper that writes what it is told, one answer after the other. Each word is one token of half a second. */
  function writer(answers: { text: string; logprob?: number; noSpeech?: number }[]) {
    const texts: string[] = [], asked: { prompt: boolean; temperature: number }[] = [], heard: number[] = [];
    const whisper: Writer = {
      tokens: { decode: (tokens: number[]) => tokens.map((t) => texts[t]).join(''), bytes: (t: number) => Buffer.from(texts[t]), encode: () => [1] } as unknown as Tokens,
      encode: async (sound) => { heard.push(sound.length / RATE); return {} as never; },
      write: async (_, { prompt, temperature = 0 }) => {
        asked.push({ prompt: !!prompt, temperature });
        const { text, logprob = -0.2, noSpeech = 0.01 } = answers.shift()!;
        return { logprob, noSpeech, tokens: (text.match(/ ?\S+/g) ?? []).map((w) => texts.push(w) - 1) };
      },
      attention: async (_, __, tokens, columns) => Array.from({ length: tokens.length + 1 }, (_, r) => Float32Array.from({ length: columns }, (_, c) => (c >= r * 25 - 7 && c < (r + 1) * 25 - 7 ? 1 : 0))),
    };
    return { whisper, asked, heard };
  }
  /** Somebody speaks from 10 s on for `seconds`. */
  const window = (seconds: number): Heard => {
    const span = { from: 10 * RATE, to: (10 + seconds) * RATE };
    return { pieces: [span], voice: [span], until: span.to, sound: Float32Array.from({ length: seconds * RATE }, (_, i) => Math.sin(i)) };
  };
  const text = (words: { text: string }[]) => words.map((w) => w.text).join(' ');

  it('takes the first good answer', async () => {
    const { whisper, asked } = writer([{ text: ' Um, hello there.' }]);
    const words = await hear(whisper, window(1.5), {} as never, 'en');
    expect(text(words)).toBe('Um, hello there.');
    expect(words[0].start).toBeCloseTo(10, 1);
    expect(words.at(-1)!.end).toBeCloseTo(11.5, 1);
    expect(asked).toEqual([{ prompt: true, temperature: 0 }]);
  });
  it('tries again when Whisper is caught in a loop or repeats the prompt', async () => {
    const { whisper, asked } = writer([{ text: ' to show you, um, how it works.' }, { text: ' and so on and so on'.repeat(20) }, { text: ' This is it.' }]);
    expect(text(await hear(whisper, window(1.5), {} as never, 'en'))).toBe('This is it.');
    expect(asked.map((a) => a.temperature)).toEqual([0, 0, 0.2]);
  });
  it('writes nothing rather than a loop', async () => {
    const { whisper } = writer(Array.from({ length: 6 }, () => ({ text: ' no no no no'.repeat(30) })));
    expect(await hear(whisper, window(1.5), {} as never, 'en')).toEqual([]);
  });
  it('does not believe in the credits of films, but in a farewell that is really said', async () => {
    const hears = async (answer: { text: string; logprob?: number; noSpeech?: number }, language = 'en') => text(await hear(writer([answer]).whisper, window(1.5), {} as never, language));
    expect(await hears({ text: ' Untertitel der Amara.org-Community' }, 'de')).toBe('');
    expect(await hears({ text: ' Untertitelung des ZDF, 2020' }, 'de')).toBe('');
    expect(await hears({ text: ' Thanks for watching!', noSpeech: 0.5 })).toBe('');
    expect(await hears({ text: ' Thanks for watching!' })).toBe('Thanks for watching!');
    expect(await hears({ text: ' Thanks for nothing.', noSpeech: 0.7, logprob: -1.4 })).toBe('');
  });
  it('hears a part again that Whisper has left out', async () => {
    const { whisper, heard } = writer([{ text: ' first two words' }, { text: ' and here is the rest' }]);
    const words = await hear(whisper, window(5), {} as never, 'en');
    expect(text(words)).toBe('first two words and here is the rest');
    expect(heard[0]).toBeCloseTo(3.5, 1);
    expect(problemsIn(words, 15.01)).toEqual([]);
  });
});
