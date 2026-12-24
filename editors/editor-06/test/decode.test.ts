// Normalised frame k must be the same picture wherever decoding starts: preview segments and exports rely on it.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeArgs, movingRate, normalRate, probeFile, run, soundArgs, soundFilter } from '../src/server/ffmpeg';
import { choose } from '../src/server/tracks';
import { dir, fixtures } from './fixtures.mjs';
import { newDataDir } from './helpers/server';

fixtures();
const W = 320, H = 180, SIZE = W * H * 4;
/** Frame number from the barcode in the lower half. */
const readCode = (b: Buffer, o: number) => { let n = 0; for (let i = 0; i < 16; i++) { const x = Math.floor(((i + 0.5) * W) / 16), y = Math.floor(H * 0.75); if (b[o + (y * W + x) * 4] > 128) n |= 1 << i; } return n; };
async function codes(file: string, from: number, count: number, rate?: number, step?: number) {
  const info = (await probeFile(dir + file)).video!;
  const r = await run('ffmpeg', [...decodeArgs(dir + file, info, { from, count, rate: rate ?? info.fps, step, width: W, height: H, format: 'rgba', tables: '.tmp/tables' }), '-f', 'rawvideo', 'pipe:1']);
  expect(r.stderr).toBe('');
  return Array.from({ length: r.stdout.length / SIZE }, (_, i) => readCode(r.stdout, i * SIZE));
}

describe('frame rates', () => {
  it('snaps to the nearest common rate', () => {
    expect(normalRate(30, 30)).toBe(30);
    expect(normalRate(29.97, 29.97)).toBeCloseTo(30000 / 1001, 6);
    expect(normalRate(24, 24)).toBe(24);
    expect(normalRate(60.02, 60)).toBe(60);
    expect(normalRate(21, 30)).toBe(30);
    expect(normalRate(28.3, 90000)).toBe(30000 / 1001);
  });
});

describe('frame identity', () => {
  for (const [file, starts] of [['landscape.mp4', [0, 1, 59, 60, 61, 200, 355]], ['small25.mp4', [0, 33, 150]], ['film23976.mov', [0, 47, 100]], ['sixty.mp4', [0, 121, 290]], ['web.webm', [0, 31, 32, 33, 140]], ['surround.mkv', [0, 50, 110]]] as const) {
    it.concurrent(`${file} decodes exact frames from any start`, async () => {
      await Promise.all(starts.map(async (s) => expect(await codes(file, s, 4)).toEqual([s, s + 1, s + 2, s + 3])));
    });
  }
  it.concurrent('holds the covering frame inside a long still stretch', async () => {
    // Frames 60..149 are missing: 59 stays on screen until 150.
    expect(await codes('vfr.mp4', 90, 3)).toEqual([59, 59, 59]);
    expect(await codes('vfr.mp4', 148, 4)).toEqual([59, 59, 150, 151]);
    expect(await codes('vfr.mp4', 58, 3)).toEqual([58, 59, 59]);
  });
  it.concurrent('keeps picture and sound aligned when the picture starts late', async () => {
    // The picture starts 0.5 s in: source frame 0 sits at normalised frame 15.
    expect(await codes('late-video.mp4', 14, 4)).toEqual([0, 0, 1, 2]);
    expect(await codes('late-video.mp4', 45, 2)).toEqual([30, 31]);
  });
  it.concurrent('holds the last picture past the end', async () => {
    expect(await codes('landscape.mp4', 359, 3)).toEqual([359, 359, 359]);
    expect(await codes('landscape.mp4', 400, 2)).toEqual([359, 359]);
    expect(await codes('sixty.mp4', 299, 2)).toEqual([299, 299]);
    // Counted at 30, picture 299 lies right between the frames 149 and 150; at 20 it is nearest to 100.
    for (const [from, rate] of [[150, 30], [151, 30], [170, 30], [100, 20], [75, 15], [130, 25]]) expect(await codes('sixty.mp4', from, 2, rate), `${from} at ${rate}`).toEqual([299, 299]);
    for (const name of ['small25.mp4', 'film23976.mov', 'web.webm', 'surround.mkv', 'late-video.mp4', 'vfr.mp4']) {
      const [a, b] = await codes(name, 1000, 2);
      expect([name, a, b]).toEqual([name, a, a]);
      expect(a, name).toBeGreaterThan(100);
    }
  });
  it.concurrent('steps and converts rates', async () => {
    expect(await codes('landscape.mp4', 10, 12, undefined, 4)).toEqual([10, 14, 18]);
    const at30 = await codes('sixty.mp4', 20, 3, 30);
    at30.forEach((c, i) => expect(Math.abs(c - (40 + 2 * i))).toBeLessThanOrEqual(1));
  });
});

describe('uneven frame rates', () => {
  /** Times of pictures that come every 1/rate s, a little early or late, unless `still` says that nothing moves. */
  const times = (rate: number, seconds: number, still = (_t: number) => false) =>
    Array.from({ length: rate * seconds }, (_, i) => i / rate).filter((t) => !still(t)).map((t, i) => Math.max(0, t + 0.0035 * Math.sin(i * 7.3)));
  it('are measured where something moves', () => {
    expect(movingRate(times(60, 10))).toBeCloseTo(60, 0);
    expect(movingRate(times(60, 60, (t) => t % 10 > 2 && t % 0.5 > 0.01))).toBeCloseTo(60, -0.5);
    expect(movingRate(times(30, 60, (t) => t % 10 > 4))).toBeCloseTo(30, 0);
    expect([movingRate([]), movingRate([0]), movingRate([0, 0, 0])]).toEqual([0, 0, 0]);
    expect(movingRate([0, 2])).toBeCloseTo(0.5, 6);
  });
  it('give the rate of the movement, not the average', () => {
    expect(normalRate(24.95, 600, 60.1)).toBe(60);
    expect(normalRate(18, 90000, 30.05)).toBe(30);
    expect(normalRate(30, 30, 30.1)).toBe(30);
    expect(normalRate(30000 / 1001, 30000 / 1001, 29.98)).toBeCloseTo(30000 / 1001, 6);
    expect(normalRate(10, 1000, 41)).toBe(48);
    expect(normalRate(100, 1000, 900)).toBe(240);
  });
});

describe('several sound tracks', () => {
  /** What compare() would say about these signals. */
  const pick = (...tracks: ((i: number) => number)[]) => {
    const n = 8000, s = tracks.map((f) => Float64Array.from({ length: n }, (_, i) => f(i)));
    return choose(s.map((a) => s.map((b) => a.reduce((sum, v, i) => sum + v * b[i], 0))), n);
  };
  const voice = (i: number) => 0.2 * Math.sin(i * 0.31), game = (i: number) => 0.3 * Math.sin(i * 0.77 + 1), silence = () => 0;
  it('are all used when each has something of its own', () => {
    expect(pick(voice, game)).toEqual([0, 1]);
    expect(pick(voice, silence, game)).toEqual([0, 2]);
  });
  it('are not added to a mix that has them already', () => {
    const mix = (i: number) => voice(i) + game(i);
    expect(pick(mix, voice, game)).toEqual([0]);
    expect(pick(voice, game, mix)).toEqual([2]);
    expect(pick((i) => 0.9 * mix(i), voice)).toEqual([0]);
  });
  it('count once when they are copies', () => {
    expect(pick(voice, voice, voice)).toEqual([0]);
    expect(pick(voice, (i) => 1.01 * voice(i))).toEqual([0]);
    // One side of a stereo recording in each: the same people, not the same sound.
    expect(pick((i) => voice(i) + 0.05 * game(i), (i) => 0.05 * voice(i) + game(i))).toEqual([0, 1]);
  });
  it('never leave nothing', () => { expect(pick(silence, silence)).toEqual([0]); });
});

describe('sound', () => {
  /** The loudest sample of each side after everything a file goes through. */
  const peaks = async (path: string) => {
    const audio = (await probeFile(path)).audio!, r = await run('ffmpeg', [...soundArgs(path, audio, [audio]), '-f', 's16le', 'pipe:1']);
    const s = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length >> 1), top = [0, 0];
    // The first tenth of a second is where codecs and limiters settle.
    for (let i = 9600; i < s.length; i++) top[i % 2] = Math.max(top[i % 2], Math.abs(s[i]) / 32768);
    return top;
  };
  it('keeps the level of surround sound', async () => {
    const folder = newDataDir(), make = async (name: string, pan: string) => {
      await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'aevalsrc=0.5*sin(2*PI*440*t):s=48000:d=2', '-af', `pan=5.1|${pan}`, '-c:a', 'pcm_s16le', join(folder, name)]);
      return peaks(join(folder, name));
    };
    // The voice of a film sits in the centre: 3 dB less on both sides.
    for (const side of await make('centre.wav', 'FC=c0')) expect(side).toBeCloseTo(0.354, 2);
    const [left, right] = await make('left.wav', 'FL=c0');
    expect([left, right].map((v) => +v.toFixed(2))).toEqual([0.5, 0]);
    // Everything at once would be far too loud.
    for (const side of await make('all.wav', 'FL=1.9*c0|FR=1.9*c0|FC=1.9*c0|BL=1.9*c0|BR=1.9*c0')) { expect(side).toBeGreaterThan(0.9); expect(side).toBeLessThan(0.999); }
  });
  it('copies mono to both sides at full level', async () => {
    const info = await probeFile(dir + 'mono.wav');
    const r = await run('ffmpeg', ['-v', 'error', '-i', dir + 'mono.wav', '-af', soundFilter(info.audio!), '-f', 's16le', 'pipe:1']);
    const s = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length / 2);
    expect(s.length).toBe(6 * 48000 * 2);
    let l = 0, rr = 0; for (let i = 0; i < s.length; i += 2) { l = Math.max(l, s[i]); rr = Math.max(rr, s[i + 1]); }
    expect(l / 32768).toBeCloseTo(0.5, 2); expect(rr / 32768).toBeCloseTo(0.5, 2);
  });
});
