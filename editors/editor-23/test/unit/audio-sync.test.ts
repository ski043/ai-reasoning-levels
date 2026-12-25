// Sync by sound: two synthetic recordings of the same take through different "microphones".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findOffset } from '../../web/src/engine/audio/sync-core.ts';
import type { SoundReader } from '../../web/src/engine/audio/sync-core.ts';
import { soundsLikeSpeech } from '../../shared/audio/analysis.ts';
import { RMS_WINDOW } from '../../shared/types.ts';

const SR = 48000;

function random(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** somebody talking: syllables of changing pitch and colour, pauses of any length */
function talk(seconds: number, seed: number): Float32Array {
  const rnd = random(seed);
  const x = new Float32Array(Math.round(seconds * SR));
  for (let at = Math.round(rnd() * SR * 0.3); at < x.length;) {
    const length = Math.round((0.05 + rnd() * 0.25) * SR);
    const hz = 90 + rnd() * 160;
    const loud = 0.1 + rnd() * 0.4;
    const hiss = rnd() < 0.3;
    const bright = 0.3 + rnd();
    for (let i = 0; i < length && at + i < x.length; i++) {
      let v = 0;
      if (hiss) v = (rnd() - 0.5) * 1.2;
      else for (let h = 1; h <= 10; h++) v += Math.sin((2 * Math.PI * hz * h * i) / SR) / h ** bright;
      x[at + i] = loud * v * 0.4 * Math.sin((Math.PI * i) / length) ** 0.6;
    }
    at += length + Math.round(rnd() ** 2 * 0.5 * SR);
  }
  return x;
}

/** a camera microphone across the room: dull, echoing, quiet and noisy */
function camera(x: Float32Array, seed: number, noise = 0.01, invert = false): Float32Array {
  const rnd = random(seed);
  const out = new Float32Array(x.length);
  let low = 0, rumble = 0;
  for (let i = 0; i < x.length; i++) {
    const room = x[i] + 0.45 * (x[i - 620] ?? 0) + 0.3 * (x[i - 1490] ?? 0) + 0.18 * (x[i - 3900] ?? 0);
    low += 0.35 * (room - low);
    rumble += 0.002 * (rnd() - 0.5 - rumble * 0.05);
    out[i] = (invert ? -1 : 1) * 0.25 * low + noise * (rnd() - 0.5) + rumble;
  }
  return out;
}

const reader = (x: Float32Array): SoundReader => ({
  length: x.length,
  async read(start, count) {
    const out = new Float32Array(count);
    const a = Math.max(0, start), b = Math.min(x.length, start + count);
    if (b > a) out.set(x.subarray(a, b), a - start);
    return out;
  },
});

/** the piece of `x` from `from` seconds, `seconds` long (silence outside), with a hiss of its own */
function piece(x: Float32Array, from: number, seconds: number, hiss = 0.001, seed = 77): Float32Array {
  const rnd = random(seed);
  const at = Math.round(from * SR);
  return Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => (x[at + i] ?? 0) + hiss * (rnd() - 0.5));
}

async function check(name: string, video: Float32Array, mic: Float32Array, expected: number, slack = 0.001) {
  const found = await findOffset(reader(video), reader(mic));
  assert.ok(Math.abs(found.offset - expected) <= slack, `${name}: offset ${found.offset} instead of ${expected} (confidence ${found.confidence})`);
  assert.ok(found.confidence > 0.7, `${name}: confidence ${found.confidence}`);
  return found;
}

const take = talk(100, 5);

test('the offset is found to the sample through a very different microphone', async () => {
  // the recorder was started 7.3 s before the camera
  await check('recorder first', camera(piece(take, 12, 40), 1), piece(take, 4.7, 60), 7.3);
  // the camera was started first: the offset is negative
  await check('camera first', camera(piece(take, 10, 50), 2), piece(take, 23.4567, 45), -13.4567);
  // the recorder only caught the middle of the video, upside down
  await check('short recording', camera(piece(take, 5, 80), 3, 0.01, true), piece(take, 30.01234, 12), -25.01234);
  // a very noisy camera
  await check('noisy', camera(piece(take, 20, 40), 4, 0.08), piece(take, 18, 45), 2);
  // exactly in step
  await check('in step', camera(piece(take, 0, 20), 6), piece(take, 0, 20), 0);
});

test('a clock that runs a little fast is split down the middle', async () => {
  const long = talk(200, 9);
  // the recorder's clock is 60 parts per million fast: 10 ms over the take
  const drift = 1 + 60e-6;
  const mic = Float32Array.from({ length: 180 * SR }, (_, i) => {
    const t = i / drift;
    const k = Math.floor(t);
    return (long[k] ?? 0) * (1 - (t - k)) + (long[k + 1] ?? 0) * (t - k);
  });
  // video time s is take time s + 3; the recorder plays take time u at u * drift
  const video = camera(piece(long, 3, 170), 8);
  const middle = (170 / 2 + 3) * drift - 170 / 2;
  await check('drift', video, mic, middle, 0.004);
});

test('unrelated recordings are not passed off as a match', async () => {
  for (const [a, b] of [[11, 12], [13, 14], [15, 16]]) {
    const found = await findOffset(reader(camera(talk(40, a), a)), reader(piece(talk(60, b), 0, 60)));
    assert.ok(found.confidence < 0.35, `${a}/${b}: ${found.confidence}`);
  }
  // nothing but noise, silence, a file too short to judge
  const noise = camera(new Float32Array(20 * SR), 3);
  assert.ok((await findOffset(reader(noise), reader(piece(take, 0, 30)))).confidence < 0.35);
  assert.equal((await findOffset(reader(new Float32Array(10 * SR)), reader(new Float32Array(10 * SR)))).confidence, 0);
  assert.equal((await findOffset(reader(new Float32Array(10)), reader(take))).confidence, 0);
});

test('a ten minute take is lined up in seconds, and can be cancelled', async () => {
  // a take of ten minutes made of different stretches
  const long = new Float32Array(600 * SR);
  for (let k = 0; k < 6; k++) long.set(talk(100, 100 + k), k * 100 * SR);
  const video = camera(long.subarray(2 * SR), 21);
  const mic = piece(long, 0, 600);
  const started = process.cpuUsage();
  await check('ten minutes', video, mic, 2);
  const used = process.cpuUsage(started);
  const seconds = (used.user + used.system) / 1e6;
  console.log(`# sync of two 10 min files: ${seconds.toFixed(2)} s of processor time`);
  assert.ok(seconds < 20);
  const cancel = new AbortController();
  cancel.abort();
  await assert.rejects(findOffset(reader(video), reader(mic), cancel.signal), { name: 'AbortError' });
});

test('talking is told apart from music by its pauses', () => {
  const levels = (seconds: number, at: (t: number) => number) => Array.from({ length: Math.round(seconds / RMS_WINDOW) }, (_, i) => at(i * RMS_WINDOW));
  // a sentence, a breath, again and again
  assert.equal(soundsLikeSpeech(levels(30, (t) => (t % 2 < 1.6 ? 0.2 : 0.002))), true);
  // music: never quiet for long, or only silent at its two ends
  assert.equal(soundsLikeSpeech(levels(30, (t) => (t % 0.5 < 0.4 ? 0.2 : 0.06))), false);
  assert.equal(soundsLikeSpeech(levels(30, (t) => (t < 4 || t > 26 ? 0 : 0.2))), false);
  assert.equal(soundsLikeSpeech(levels(30, () => 0)), false);
  // a guest on a second microphone who only answers now and then, syllable by syllable
  const answers = (t: number) => (t > 3 && t < 5) || (t > 21 && t < 22.5);
  assert.equal(soundsLikeSpeech(levels(30, (t) => (answers(t) && t % 0.25 < 0.18 ? 0.2 : 0.001))), true);
  assert.equal(soundsLikeSpeech(levels(600, (t) => (t > 100 && t < 120 && t % 0.25 < 0.18 ? 0.2 : 0.001))), true);
  // long silences alone do not make speech: a held sound now and then
  assert.equal(soundsLikeSpeech(levels(30, (t) => (answers(t) ? 0.2 : 0))), false);
  // nor do blips however regular the stops between them: claps, a metronome, drums alone, typing
  assert.equal(soundsLikeSpeech(levels(20, (t) => (t % 0.42 < 0.08 ? 0.3 : 0.001))), false, 'claps');
  assert.equal(soundsLikeSpeech(levels(20, (t) => (t % 0.25 < 0.1 ? 0.3 : 0))), false, 'hi-hat');
  assert.equal(soundsLikeSpeech(levels(20, (t) => (t % 0.7 < 0.22 ? 0.3 : 0))), false, 'hits');
  assert.equal(soundsLikeSpeech(levels(20, (t) => (t % 3 < 1.4 && t % 0.2 < 0.04 ? 0.3 : 0))), false, 'typing in bursts');
});
