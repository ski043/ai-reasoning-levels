// What comes out of an export for the kinds of recordings people bring: jittery webcam and
// screen recordings, slow motion footage, mono and surround sound, several sound tracks.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { ffmpeg, projectBody, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';
import { decodeCodes, makeCodedVideo } from '../helpers/framecode.ts';

const RATE = 48000;
const work = scratch('media-import');
const file = (name: string) => path.join(work.dir, name);
let server: Server;

before(async () => {
  server = await startServer(file('data'));
});

after(async () => {
  await server?.stop();
  work.remove();
});

async function add(name: string): Promise<any> {
  const item = await server.ready((await server.add(file(name))).id);
  assert.equal(item.status, 'ready', item.error);
  return item;
}

const clip = (id: string, mediaId: string, out: number, over: object = {}) =>
  ({ id, mediaId, start: 0, in: 0, out, volume: 1, fadeIn: 0, fadeOut: 0, ...over });

async function exported(data: Record<string, unknown>): Promise<string> {
  const made = await server.request('POST', '/api/projects', { body: projectBody({ width: 320, height: 240, ...data }) });
  assert.equal(made.status, 201, made.body.toString());
  let info = (await server.request('POST', `/api/projects/${made.json.id}/exports`)).json;
  for (let i = 0; info.status === 'queued' || info.status === 'running'; i++) {
    assert.ok(i < 1200, 'the export did not end');
    await sleep(100);
    info = (await server.request('GET', `/api/exports/${info.id}`)).json;
  }
  assert.equal(info.status, 'done', info.error);
  const out = file(`${info.id}.mp4`);
  writeFileSync(out, (await server.request('GET', `/api/exports/${info.id}/file`)).body);
  return out;
}

/** left channel of a file as floats */
function samples(input: string, channel = 0): Float32Array {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', input, '-vn', '-af', `pan=mono|c0=c${channel}`, '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 26 });
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
}

const rms = (x: Float32Array) => Math.sqrt(x.reduce((n, v) => n + v * v, 0) / x.length);

for (const [fps, jitter] of [[30, 16], [60, 7]] as const) {
  test(`a jittery ${fps} fps recording keeps its rate and every frame`, async () => {
    const frames = fps * 6;
    await makeCodedVideo(file(`steady${fps}.mp4`), { frames, rate: String(fps) });
    // as a browser's recorder writes it: whole milliseconds, early or late
    await ffmpeg(['-i', file(`steady${fps}.mp4`), '-vf', `settb=1/1000,setpts='N*1000/${fps}+(random(0)-0.5)*${jitter}'`, '-fps_mode', 'passthrough',
      '-enc_time_base', '1/1000', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '2M', file(`jittery${fps}.webm`)]);
    const item = await add(`jittery${fps}.webm`);
    assert.equal(item.fps, fps);
    const length = 5.5;
    const codes = decodeCodes(await exported({ fps, clips: [clip('a', item.id, length)] }));
    assert.deepEqual(codes, Array.from({ length: length * fps }, (_, i) => i));
  });
}

test('240 fps footage gives 30 different pictures a second at a quarter of the speed', async () => {
  await makeCodedVideo(file('fast.mp4'), { frames: 480, rate: '240' });
  const item = await add('fast.mp4');
  assert.equal(item.fps, 240);
  const codes = decodeCodes(await exported({ clips: [clip('a', item.id, 1, { speed: 0.25 })] }));
  assert.equal(codes.length, 120);
  assert.equal(new Set(codes).size, 120);
});

test('every frame of an export lasts one step, whatever its length', async () => {
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', file('plain.mp4')]);
  const item = await add('plain.mp4');
  // lengths that leave a last segment of one frame, where the join used to stretch a frame
  for (const [fps, frames] of [[30, 91], [25, 78], [15, 47], [30000 / 1001, 181], [30, 1]]) {
    const out = await exported({ fps, clips: [clip('a', item.id, frames / fps)] });
    const packets = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', out])
      .toString().trim().split('\n').map((line) => line.split(',').map(Number));
    assert.equal(packets.length, frames, `${fps}`);
    const times = packets.map((p) => p[0]).sort((a, b) => a - b);
    times.forEach((t, i) => assert.ok(Math.abs(t - i / fps) < 1e-4, `${fps} fps: frame ${i} at ${t}`));
    for (const [, d] of packets) assert.ok(Math.abs(d - 1 / fps) < 1e-4, `${fps} fps, ${frames} frames: a frame lasts ${d}`);
  }
});

test('mono and surround sound keep their level', async () => {
  await ffmpeg(['-f', 'lavfi', '-i', `aevalsrc='0.4*sin(2*PI*330*t)':s=${RATE}:d=3`, file('mono.wav')]);
  await ffmpeg(['-i', file('mono.wav'), '-af', 'pan=5.1|FC=c0', '-c:a', 'flac', file('centre.flac')]);
  const level = rms(samples(file('mono.wav')));
  for (const [name, expected] of [['mono.wav', level], ['centre.flac', level * Math.SQRT1_2]] as const) {
    const item = await add(name);
    const out = await exported({ audio: [clip('a', item.id, 3)] });
    for (const channel of [0, 1]) {
      const got = rms(samples(out, channel));
      assert.ok(Math.abs(got / expected - 1) < 0.03, `${name}, channel ${channel}: ${got} instead of ${expected}`);
    }
  }
});

test('the further sound tracks of a recording can be had, in step with the first', async () => {
  const beeps = (hz: number, at: number[]) => ['-f', 'lavfi', '-i', `aevalsrc='0.5*sin(2*PI*${hz}*t)*(${at.map((a) => `between(t,${a},${a + 0.1})`).join('+')})':s=${RATE}:d=4`];
  // the microphone's track starts 0.7 s into the file
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=5', ...beeps(1000, [1, 3]), '-itsoffset', '0.7', ...beeps(3000, [1.3, 2.3]),
    '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-ac:a:1', '1',
    '-metadata:s:a:1', 'title=Microphone', file('obs.mkv')]);
  const video = await add('obs.mkv');
  assert.equal(video.audioTracks, 2);
  const ask = (track: unknown, id = video.id) => server.request('POST', `/api/media/${id}/audio-track`, { body: { track } });
  const [first, again] = await Promise.all([ask(2), ask(2)]);
  assert.equal(first.status + again.status, 401, `${first.body} ${again.body}`);
  assert.equal(first.json.id, again.json.id, 'one item for one track');
  const sound = await server.ready(first.json.id);
  assert.equal(sound.status, 'ready', sound.error);
  assert.equal(sound.type, 'audio');
  assert.equal(sound.name, 'obs - Microphone.flac');
  assert.ok(Math.abs(sound.duration - video.duration) < 0.001, `${sound.duration} / ${video.duration}`);
  assert.equal((await ask(2)).status, 200);

  for (const bad of [0, 3, 1.5, '2', undefined]) assert.equal((await ask(bad)).status, 400, String(bad));
  assert.equal((await ask(1, 'm_nothing')).status, 404);
  assert.equal((await ask(1, sound.id)).status, 201, 'a sound has its own first track');

  /** where each burst of sound begins in the audio the preview and the export use */
  const onsets = async (id: string) => {
    const { body } = await server.request('GET', `/api/media/${id}/audio`);
    const at: number[] = [];
    let quiet = RATE;
    for (let i = 0; i * 4 < body.length; i++) {
      if (Math.abs(body.readInt16LE(i * 4)) > 3000) {
        if (quiet > RATE / 5) at.push(Math.round((i / RATE) * 100) / 100);
        quiet = 0;
      } else quiet++;
    }
    return at;
  };
  assert.deepEqual(await onsets(video.id), [1, 3]);
  assert.deepEqual(await onsets(sound.id), [2, 3]);
});

test('a background can be made in any colour a browser knows', async () => {
  for (const color of ['rebeccapurple', 'hsl(200 50% 40%)', 'oklch(0.7 0.1 30)', '#abc']) {
    const made = await server.request('POST', '/api/media/generate', { body: { kind: 'color', color, width: 64, height: 64 } });
    assert.equal(made.status, 201, `${color}: ${made.body}`);
  }
  const bad = await server.request('POST', '/api/media/generate', { body: { kind: 'color', color: 'zzz', width: 64, height: 64 } });
  assert.equal(bad.status, 400);
});
