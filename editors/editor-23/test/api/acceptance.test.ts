// A strict grader that only has SPEC.md: everything goes through the API with the base fields,
// and only the downloaded MP4 is judged. Size, rate, frame count and codecs must be exact, and
// every cut, title and sound at most one frame from its place on the timeline.
//
// The pictures carry their own frame number (16 black or white columns) and the sounds are pure
// tones of different pitch, so the finished file says what was put where.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { ffmpeg, probe, projectBody, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const exec = promisify(execFile);
const work = scratch('acceptance');
const file = (name: string) => path.join(work.dir, name);
let server: Server;

const W = 320, H = 240;
const SOURCE_FPS = 30;
const RATE = 48000;
/** amplitude of ffmpeg's sine source */
const LOUD = 0.125;
/** pitches far enough apart to be told from each other in 10 ms */
const TONES = { a: 500, b: 1100, c: 1900, d: 2900, e: 4100 } as const;

// ---------------------------------------------------------------- media made for the test

const code = (i: number) => (x: number, width: number) => ((i >> Math.floor((x * 16) / width)) & 1 ? 235 : 16);

/** frame n shows the number n in 16 columns */
async function codedVideo(out: string, frames: number, o: { width?: number; height?: number; extra?: string[]; sound?: string[] } = {}): Promise<void> {
  const w = o.width ?? W, h = o.height ?? H;
  const child = spawn('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${w}x${h}`, '-r', String(SOURCE_FPS), '-i', '-',
    ...(o.sound ?? []), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', ...(o.extra ?? []), out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const row = Buffer.alloc(w);
  for (let i = 0; i < frames; i++) {
    for (let x = 0; x < w; x++) row[x] = code(i)(x, w);
    const picture = Buffer.concat(Array.from({ length: h }, () => row));
    if (!child.stdin.write(picture)) await new Promise((r) => child.stdin.once('drain', r));
  }
  child.stdin.end();
  await new Promise<void>((resolve, reject) => child.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg ${c}`)))));
}

const tone = (hz: number, seconds: number) => ['-f', 'lavfi', '-i', `sine=frequency=${hz}:sample_rate=48000:duration=${seconds}`];
const colour = (rgb: string, size: string, seconds: number) => ['-f', 'lavfi', '-i', `color=c=0x${rgb}:s=${size}:r=${SOURCE_FPS}:d=${seconds}`];
const H264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p'];

const media: Record<string, any> = {};

async function upload(name: string): Promise<any> {
  const item = await server.add(file(name));
  media[name] = item;
  return item;
}

before(async () => {
  server = await startServer(file('data'));
  await codedVideo(file('coded.mp4'), 1500);
  await ffmpeg([...colour('20a040', '640x480', 1), '-frames:v', '1', file('green.png')]);
  await ffmpeg([...colour('c8c8c8', `${W}x${H}`, 5), ...tone(TONES.b, 5), ...H264, '-c:a', 'aac', '-b:a', '192k', '-shortest', file('grey.mp4')]);
  for (const [name, hz] of Object.entries(TONES)) await ffmpeg([...tone(hz, 8), file(`${name}.wav`)]);
  for (const name of ['coded.mp4', 'green.png', 'grey.mp4', ...Object.keys(TONES).map((n) => `${n}.wav`)]) await upload(name);
});
after(async () => {
  await server?.stop();
  work.remove();
});

// ---------------------------------------------------------------- the API, as SPEC.md has it

const item = (id: string, name: string, start: number, from: number, to: number, over: Record<string, unknown> = {}) =>
  ({ id, mediaId: media[name].id, start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...over });
const title = (id: string, start: number, end: number, over: Record<string, unknown> = {}) =>
  ({ id, text: 'HELLO', start, end, x: 0.5, y: 0.5, size: 0.2, color: '#ffffff', ...over });

async function exported(body: Record<string, unknown>, label: string): Promise<string> {
  const made = await server.request('POST', '/api/projects', { body: projectBody({ width: W, height: H, ...body }) });
  assert.equal(made.status, 201, made.body.toString());
  const started = await server.request('POST', `/api/projects/${made.json.id}/exports`);
  assert.equal(started.status, 202, started.body.toString());
  let last = 0;
  for (let i = 0; i < 3000; i++) {
    const { json } = await server.request('GET', `/api/exports/${started.json.id}`);
    assert.ok(json.progress >= last && json.progress >= 0 && json.progress <= 1, `progress went from ${last} to ${json.progress}`);
    last = json.progress;
    assert.ok(['queued', 'running', 'done'].includes(json.status), `${json.status}: ${json.error}`);
    if (json.status === 'done') break;
    await sleep(60);
  }
  assert.equal(last, 1);
  const download = await server.request('GET', `/api/exports/${started.json.id}/file`);
  assert.equal(download.status, 200);
  const out = file(`${label}.mp4`);
  writeFileSync(out, download.body);
  return out;
}

// ---------------------------------------------------------------- reading the finished film

async function raw(out: string, args: string[]): Promise<Buffer> {
  const { stdout } = await exec('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-i', out, ...args, '-'], { encoding: 'buffer', maxBuffer: 1 << 30 });
  return stdout;
}

/** every frame as rgb24 */
async function pictures(out: string, width = W, height = H): Promise<Buffer[]> {
  const all = await raw(out, ['-map', '0:v:0', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24']);
  const size = width * height * 3;
  assert.equal(all.length % size, 0);
  return Array.from({ length: all.length / size }, (_, n) => all.subarray(n * size, (n + 1) * size));
}

const pixel = (p: Buffer, x: number, y: number, width = W) => [p[(y * width + x) * 3], p[(y * width + x) * 3 + 1], p[(y * width + x) * 3 + 2]];

/** the number a coded picture shows, or null when it is not one (black, a picture, a mix) */
function readCode(p: Buffer): number | null {
  let value = 0;
  for (let c = 0; c < 16; c++) {
    const [r, g, b] = pixel(p, Math.floor(((c + 0.5) * W) / 16), H - 30);
    if (Math.abs(r - g) > 30 || Math.abs(g - b) > 30 || (g > 60 && g < 190)) return null;
    if (g >= 190) value |= 1 << c;
  }
  return value;
}

const isBlack = (p: Buffer) => [[5, 5], [160, 120], [300, 220], [40, 200], [250, 30]].every(([x, y]) => pixel(p, x, y).every((v) => v < 12));
const isGreen = (p: Buffer) => {
  const [r, g, b] = pixel(p, 12, 12);
  return Math.abs(r - 32) < 25 && Math.abs(g - 160) < 25 && Math.abs(b - 64) < 25;
};
/** bright, colourless pixels in the middle: the white letters of a title */
function hasTitle(p: Buffer): boolean {
  let white = 0;
  for (let y = 80; y < 160; y += 2) {
    for (let x = 40; x < 280; x += 2) {
      const [r, g, b] = pixel(p, x, y);
      if (r > 200 && g > 200 && b > 200) white++;
    }
  }
  return white > 40;
}

async function sound(out: string): Promise<Float32Array> {
  // the two channels averaged: a mono source is on both at its own level (-ac 1 would add them up)
  const bytes = await raw(out, ['-map', '0:a:0', '-af', 'pan=mono|c0=0.5*c0+0.5*c1', '-ar', String(RATE), '-f', 'f32le']);
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
}

/** amplitude of one pitch in the 10 ms around sample `at` (Goertzel) */
function level(samples: Float32Array, hz: number, at: number, size = 480): number {
  const from = Math.max(0, at - size / 2), to = Math.min(samples.length, at + size / 2);
  const w = (2 * Math.PI * hz) / RATE, k = 2 * Math.cos(w);
  let a = 0, b = 0;
  for (let i = from; i < to; i++) [a, b] = [samples[i] + k * a - b, a];
  return (2 * Math.sqrt(Math.max(0, a * a + b * b - k * a * b))) / size;
}

/** the stretches, in seconds, during which a pitch can be heard */
function heard(samples: Float32Array, hz: number, atLeast = LOUD / 2): [number, number][] {
  const out: [number, number][] = [];
  let since: number | null = null;
  const step = 48;
  for (let at = 0; at <= samples.length; at += step) {
    const on = at < samples.length && level(samples, hz, at) > atLeast;
    if (on && since === null) since = at;
    if (!on && since !== null) {
      if (at - since >= 480) out.push([since / RATE, at / RATE]);
      since = null;
    }
  }
  return out;
}

const near = (actual: number, expected: number, within: number, what: string) =>
  assert.ok(Math.abs(actual - expected) <= within + 1e-6, `${what}: ${actual.toFixed(4)} s instead of ${expected.toFixed(4)} s (off by ${((actual - expected) * 1000).toFixed(1)} ms)`);

function heardAt(samples: Float32Array, hz: number, expected: [number, number][], frame: number, atLeast?: number): void {
  const found = heard(samples, hz, atLeast);
  assert.equal(found.length, expected.length, `${hz} Hz: heard ${JSON.stringify(found)}, expected ${JSON.stringify(expected)}`);
  found.forEach(([from, to], i) => {
    near(from, expected[i][0], frame, `${hz} Hz starts`);
    near(to, expected[i][1], frame, `${hz} Hz ends`);
  });
}

/** size, rate, frame count, codecs and length exactly as promised */
async function format(out: string, width: number, height: number, fps: number, seconds: number): Promise<number> {
  const info = await probe(out);
  const v = info.streams.find((s: any) => s.codec_type === 'video');
  const a = info.streams.find((s: any) => s.codec_type === 'audio');
  assert.equal(info.streams.length, 2);
  assert.match(info.format.format_name, /mp4/);
  assert.equal(v.codec_name, 'h264');
  assert.equal(a.codec_name, 'aac');
  assert.equal(v.width, width);
  assert.equal(v.height, height);
  assert.ok(v.sample_aspect_ratio === undefined || v.sample_aspect_ratio === '1:1' || v.sample_aspect_ratio === '0:1');
  const [num, den] = v.r_frame_rate.split('/').map(Number);
  assert.ok(Math.abs(num / den - fps) < 0.001, `frame rate ${v.r_frame_rate} instead of ${fps}`);
  assert.equal(v.avg_frame_rate, v.r_frame_rate, 'a constant frame rate');
  const frames = Math.ceil(seconds * fps - 1e-4);
  assert.equal(Number(v.nb_read_frames), frames, 'frame count');
  assert.ok(Math.abs(Number(v.start_time)) < 1e-3, `video starts at ${v.start_time}`);
  assert.ok(Math.abs(Number(a.start_time)) < 1e-3, `sound starts at ${a.start_time}`);
  near(Number(a.duration), frames / fps, 1 / fps, 'length of the sound');
  near(Number(info.format.duration), frames / fps, 1 / fps, 'length of the file');
  return frames;
}

interface Placed { id: string; start: number; in: number; out: number }

/** each clip of the coded source is where the timeline says, showing the right part of it */
function checkCoded(frames: Buffer[], clips: Placed[], fps: number, offset = 0): void {
  const codes = frames.map(readCode);
  for (const c of clips) {
    const end = c.start + (c.out - c.in);
    const first = Math.floor(c.in * SOURCE_FPS), last = Math.ceil(c.out * SOURCE_FPS);
    const mine: number[] = [];
    codes.forEach((v, n) => {
      if (v !== null && v >= first && v <= last) mine.push(n);
    });
    assert.ok(mine.length, `clip ${c.id} is not in the film`);
    assert.equal(mine.at(-1)! - mine[0] + 1, mine.length, `clip ${c.id} is interrupted`);
    near(mine[0] / fps, c.start, 1 / fps, `clip ${c.id} starts`);
    near((mine.at(-1)! + 1) / fps, end, 1 / fps, `clip ${c.id} ends`);
    for (const n of mine) {
      // the source frame on screen at that moment, give or take one
      const wanted = Math.floor((c.in + n / fps - c.start) * SOURCE_FPS + 1e-3) + offset;
      assert.ok(Math.abs(codes[n]! - wanted) <= 1, `clip ${c.id}, frame ${n}: shows source frame ${codes[n]}, not ${wanted}`);
    }
  }
}

/** the first and last frame of one stretch for which `is` holds, checked against the timeline */
function checkShown(frames: Buffer[], fps: number, start: number, end: number, is: (p: Buffer) => boolean, what: string): void {
  const from = Math.max(0, Math.floor(start * fps) - 3), to = Math.min(frames.length, Math.ceil(end * fps) + 3);
  const on: number[] = [];
  for (let n = from; n < to; n++) if (is(frames[n])) on.push(n);
  assert.ok(on.length, `${what} never appears`);
  assert.equal(on.at(-1)! - on[0] + 1, on.length, `${what} flickers`);
  near(on[0] / fps, start, 1 / fps, `${what} appears`);
  near((on.at(-1)! + 1) / fps, end, 1 / fps, `${what} disappears`);
}

// ---------------------------------------------------------------- the tests

for (const fps of [24, 25, 29.97, 30, 50, 60]) {
  test(`cuts, titles and sounds are within one frame at ${fps} fps`, { timeout: 240_000 }, async () => {
    // none of these times falls on a frame of any rate
    const clips = [
      item('c1', 'coded.mp4', 0, 1.0167, 2.4837),
      item('c2', 'coded.mp4', 1.7831, 10.0113, 11.2462), // after a gap
      item('c3', 'coded.mp4', 3.018, 20.5071, 21.6242), // cut straight on
      item('c4', 'green.png', 4.5077, 0, 0.9013),
    ];
    const titles = [title('t1', 4.6219, 5.2137), title('t2', 5.7513, 6.3613)];
    const audio = [
      item('a1', 'a.wav', 0.4321, 0, 0.8123),
      item('a2', 'c.wav', 2.2222, 0.3111, 2.0333),
      item('a3', 'd.wav', 2.9047, 1.5, 2.5219), // over a2
      item('a4', 'a.wav', 5.9999, 2.25, 2.7503), // the video ends with this sound
    ];
    const seconds = 5.9999 + 0.5003;
    const out = await exported({ fps, clips, titles, audio }, `rate-${fps}`);
    const count = await format(out, W, H, fps, seconds);
    const frames = await pictures(out);
    assert.equal(frames.length, count);

    checkCoded(frames, clips.slice(0, 3), fps);
    checkShown(frames, fps, 4.5077, 4.5077 + 0.9013, isGreen, 'the picture');
    checkShown(frames, fps, 4.6219, 5.2137, hasTitle, 'the title over the picture');
    checkShown(frames, fps, 5.7513, 6.3613, hasTitle, 'the title over black');
    // gaps are black, apart from the frame at each edge
    for (const [from, to] of [[1.467, 1.7831], [4.1351, 4.5077], [5.409, 5.7513], [6.3613, seconds]]) {
      for (let n = Math.ceil(from * fps + 1); n < to * fps - 1 && n < count; n++) assert.ok(isBlack(frames[n]), `frame ${n} should be black`);
    }
    const samples = await sound(out);
    heardAt(samples, TONES.a, [[0.4321, 1.2444], [5.9999, seconds]], 1 / fps);
    heardAt(samples, TONES.c, [[2.2222, 3.9444]], 1 / fps);
    heardAt(samples, TONES.d, [[2.9047, 3.9266]], 1 / fps);
    // and nothing else is audible in between
    for (let at = Math.round(1.3 * RATE); at < 2.15 * RATE; at += 480) {
      for (let i = at; i < at + 480; i++) assert.ok(Math.abs(samples[i]) < 0.004, `noise at ${(i / RATE).toFixed(3)} s`);
    }
  });
}

test('sixty clips in a row and with gaps, with sounds on top of each other', { timeout: 300_000 }, async () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const round = (n: number) => Math.round(n * 1e4) / 1e4;
  const clips: ReturnType<typeof item>[] = [];
  let at = 0;
  let source = 1;
  for (let i = 0; i < 60; i++) {
    const length = round(0.14 + random() * 0.4);
    if (random() < 0.3) at = round(at + 0.1 + random() * 0.3);
    clips.push(item(`c${i}`, 'coded.mp4', at, round(source), round(source + length)));
    at = at + (round(source + length) - round(source)); // the exact end, so that cuts touch
    source += length + 0.2;
  }
  assert.ok(source < 49, 'the source is long enough');
  const names = ['a.wav', 'b.wav', 'c.wav', 'd.wav', 'e.wav'] as const;
  const audio = Array.from({ length: 15 }, (_, i) => item(`a${i}`, names[i % 5], round(i * 0.93 + 0.0137), 0, round(1.1 + (i % 3) * 0.37)));
  const seconds = Math.max(at, ...audio.map((a) => a.start + a.out));
  for (const fps of [30, 29.97]) {
    const out = await exported({ fps, clips, audio }, `sixty-${fps}`);
    await format(out, W, H, fps, seconds);
    checkCoded(await pictures(out), clips, fps);
    const samples = await sound(out);
    for (const [k, name] of ['a', 'b', 'c', 'd', 'e'].entries()) {
      const expected = audio.filter((_, i) => i % 5 === k).map((a): [number, number] => [a.start, a.start + a.out]);
      heardAt(samples, TONES[name as keyof typeof TONES], expected, 1 / fps);
    }
  }
});

test('fades and volume, in picture brightness and in sample level', { timeout: 240_000 }, async () => {
  for (const fps of [25, 60]) {
    const clips = [item('c1', 'grey.mp4', 0.2, 0.5, 4.5, { volume: 0.8, fadeIn: 1.2, fadeOut: 1.5 })];
    const audio = [item('a1', 'd.wav', 1.0, 0, 2.5, { volume: 1.6, fadeIn: 0.5, fadeOut: 0.75 })];
    const out = await exported({ fps, clips, audio }, `fades-${fps}`);
    await format(out, W, H, fps, 4.2);
    const gain = (t: number, start: number, end: number, fadeIn: number, fadeOut: number) =>
      t < start || t >= end ? 0 : Math.max(0, Math.min(1, (t - start) / fadeIn, (end - t) / fadeOut));
    const frames = await pictures(out);
    frames.forEach((p, n) => {
      const t = n / fps;
      const shown = pixel(p, 160, 120)[1] / 200;
      const around = [t - 1 / fps, t, t + 1 / fps].map((x) => gain(x, 0.2, 4.2, 1.2, 1.5));
      assert.ok(shown >= Math.min(...around) - 0.04 && shown <= Math.max(...around) + 0.04, `frame ${n}: brightness ${shown.toFixed(3)}, expected about ${around[1].toFixed(3)}`);
    });
    assert.ok(Math.abs(pixel(frames[Math.round(2 * fps)], 160, 120)[1] - 200) <= 3, 'full brightness in the middle');
    const samples = await sound(out);
    for (let t = 0.05; t < 4.19; t += 0.05) {
      const at = Math.round(t * RATE);
      for (const [hz, full, start, end, fadeIn, fadeOut] of [[TONES.b, LOUD * 0.8, 0.2, 4.2, 1.2, 1.5], [TONES.d, LOUD * 1.6, 1.0, 3.5, 0.5, 0.75]]) {
        // (at the very edges the 10 ms window straddles the start or end of the tone)
        if (Math.abs(t - start) < 0.03 || Math.abs(t - end) < 0.03) continue;
        const expected = gain(t, start, end, fadeIn, fadeOut) * full;
        const actual = level(samples, hz, at);
        assert.ok(Math.abs(actual - expected) <= full * 0.06 + 0.002, `${fps} fps, ${hz} Hz at ${t.toFixed(2)} s: level ${actual.toFixed(4)}, expected ${expected.toFixed(4)}`);
      }
    }
  }
});

test('project sizes are exact, and a clip that does not fill them is centred on black', { timeout: 240_000 }, async () => {
  for (const [width, height] of [[1920, 1080], [1080, 1920], [854, 480], [641, 361]]) {
    const out = await exported({ width, height, fps: 30, clips: [item('c1', 'green.png', 0, 0, 0.4)] }, `size-${width}`);
    await format(out, width, height, 30, 0.4);
    const [p] = await pictures(out, width, height);
    // the 4:3 picture, as large as it fits
    const scale = Math.min(width / 640, height / 480);
    const w = 640 * scale, h = 480 * scale;
    const at = (x: number, y: number) => pixel(p, Math.round(x), Math.round(y), width);
    assert.ok(at(width / 2, height / 2)[1] > 130);
    for (const [x, y] of [[(width - w) / 2 + 3, (height - h) / 2 + 3], [(width + w) / 2 - 4, (height + h) / 2 - 4]]) assert.ok(at(x, y)[1] > 130, `${width}x${height}: picture at ${x},${y}`);
    if (width - w > 8) for (const x of [2, width - 3]) assert.ok(at(x, height / 2).every((v) => v < 12), `${width}x${height}: black beside the picture`);
    if (height - h > 8) for (const y of [2, height - 3]) assert.ok(at(width / 2, y).every((v) => v < 12), `${width}x${height}: black above and below`);
  }
});

test('a phone video stored sideways comes out upright', { timeout: 240_000 }, async () => {
  // four colours, so that every wrong turn or mirror shows
  await ffmpeg(['-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=30:d=1', '-f', 'lavfi', '-i', 'color=c=lime:s=160x90:r=30:d=1',
    '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=1', '-f', 'lavfi', '-i', 'color=c=white:s=160x90:r=30:d=1',
    '-filter_complex', '[0][1]hstack[top];[2][3]hstack[bottom];[top][bottom]vstack', ...H264, file('quads.mp4')]);
  for (const turn of [90, -90, 180]) {
    await ffmpeg(['-display_rotation:v:0', String(turn), '-i', file('quads.mp4'), '-c', 'copy', file(`turned${turn}.mov`)]);
    const phone = await upload(`turned${turn}.mov`);
    const upright = Math.abs(turn) === 90;
    assert.deepEqual([phone.width, phone.height], upright ? [180, 320] : [320, 180]);
    const out = await exported({ fps: 30, width: phone.width, height: phone.height, clips: [item('c1', `turned${turn}.mov`, 0, 0, 0.5)] }, `turned${turn}`);
    await format(out, phone.width, phone.height, 30, 0.5);
    // what a player shows for the upload is the measure
    const want = await raw(file(`turned${turn}.mov`), ['-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24']);
    const [got] = await pictures(out, phone.width, phone.height);
    for (const [fx, fy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const x = Math.floor(fx * phone.width), y = Math.floor(fy * phone.height);
      pixel(got, x, y, phone.width).forEach((v, i) => assert.ok(Math.abs(v - pixel(want, x, y, phone.width)[i]) < 30, `turn ${turn} at ${fx},${fy}: ${pixel(got, x, y, phone.width)} instead of ${pixel(want, x, y, phone.width)}`));
    }
  }
});

test('variable frame rate keeps picture and sound together; silent sources are silent', { timeout: 240_000 }, async () => {
  // like a phone or screen recording: 30 pictures a second for a while, then 10, then 30
  const times = (n: number) => (n < 60 ? n / 30 : n < 90 ? 2 + (n - 60) / 10 : 5 + (n - 90) / 30);
  await codedVideo(file('vfr.mp4'), 180, {
    sound: ['-f', 'lavfi', '-i', 'aevalsrc=0.125*sin(2*PI*2900*t)*(between(t\\,1\\,1.3)+between(t\\,4\\,4.3)+between(t\\,6.5\\,6.8)):s=48000:d=8', '-c:a', 'aac', '-b:a', '192k'],
    extra: ['-vf', "setpts='if(lt(N,60),N/30,if(lt(N,90),2+(N-60)/10,5+(N-90)/30))/TB'", '-fps_mode', 'vfr', '-bf', '0'],
  });
  await codedVideo(file('silent.mp4'), 120);
  const vfr = await upload('vfr.mp4');
  const quiet = await upload('silent.mp4');
  assert.equal(vfr.hasAudio, true);
  assert.equal(quiet.hasAudio, false);
  assert.ok(Math.abs(vfr.duration - 8) < 0.1, `${vfr.duration}`);
  const fps = 30;
  const out = await exported({ fps, clips: [item('c1', 'vfr.mp4', 0.5, 0.75, 7.25), item('c2', 'silent.mp4', 7.0, 0.5, 2.5)] }, 'vfr');
  await format(out, W, H, fps, 9);
  const frames = await pictures(out);
  // the picture on screen at source time s is the last one whose time has come
  const shownAt = (s: number) => {
    let n = 0;
    while (n < 179 && times(n + 1) <= s + 1e-6) n++;
    return n;
  };
  for (let n = 16; n < 209; n++) {
    const s = 0.75 + n / fps - 0.5;
    const value = readCode(frames[n]);
    assert.ok(value !== null && value >= shownAt(s - 1 / fps) && value <= shownAt(s + 1 / fps), `frame ${n}: source frame ${value}, expected ${shownAt(s)}`);
  }
  for (let n = 212; n < 268; n++) assert.ok(Math.abs(readCode(frames[n])! - Math.floor((0.5 + n / fps - 7) * 30 + 1e-3)) <= 1, `silent clip, frame ${n}`);
  const samples = await sound(out);
  // source second s is heard at 0.5 + (s - 0.75)
  heardAt(samples, TONES.d, [[0.75, 1.05], [3.75, 4.05], [6.25, 6.55]], 1 / fps);
  for (let i = Math.round(7.05 * RATE); i < 9 * RATE - 1000; i++) assert.ok(Math.abs(samples[i]) < 1e-3, `the silent clip makes a sound at ${(i / RATE).toFixed(3)} s`);

  const mute = await exported({ fps: 24, clips: [item('c1', 'silent.mp4', 0, 0, 1)] }, 'mute');
  await format(mute, W, H, 24, 1);
  assert.ok((await sound(mute)).every((v) => Math.abs(v) < 1e-4));
});

test('the video ends with whatever ends last, and a title alone is a video', { timeout: 120_000 }, async () => {
  const out = await exported({ fps: 30, titles: [title('t1', 0.51, 1.49)] }, 'title-only');
  await format(out, W, H, 30, 1.49);
  const frames = await pictures(out);
  checkShown(frames, 30, 0.51, 1.49, hasTitle, 'the title');
  for (let n = 0; n < 15; n++) assert.ok(isBlack(frames[n]));
});
