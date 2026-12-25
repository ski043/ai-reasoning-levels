// Export ranges and names, punch-in, watermark, soundFrom, the new project fields,
// transparent video and freeze frames, all through a real server and read back from the
// finished files. Coded videos carry their frame number in the picture (helpers/framecode.ts).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodeCodes, makeCodedVideo } from '../helpers/framecode.ts';
import { sourceFrameIndex } from '../../shared/timeline.ts';
import { ffmpeg, make, probe, projectBody, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('features');
const file = (name: string) => path.join(work.dir, name);
let server: Server;
let coded: any, silent: any, tone: any, logo: any;

before(async () => {
  server = await startServer(path.join(work.dir, 'data'));
  await makeCodedVideo(file('coded.mp4'), { frames: 90 });
  await ffmpeg(['-f', 'lavfi', '-i', 'color=c=blue:s=200x100', '-frames:v', '1', file('logo.png')]);
  [coded, silent, tone, logo] = await Promise.all([
    server.add(file('coded.mp4')), server.add(await make(work.dir, 'silent.mp4')), server.add(await make(work.dir, 'sound.wav')), server.add(file('logo.png')),
  ]);
  for (const m of [coded, silent, tone, logo]) assert.equal((await server.ready(m.id)).status, 'ready');
});
after(async () => {
  await server?.stop();
  work.remove();
});

const part = (id: string, mediaId: string, start: number, seconds: number, over: Record<string, unknown> = {}) =>
  ({ id, mediaId, start, in: 0, out: seconds, volume: 1, fadeIn: 0, fadeOut: 0, ...over });
const body = (over: Record<string, unknown>) => projectBody({ width: 320, height: 240, clips: [part('c', coded.id, 0, 3)], ...over });

async function create(over: Record<string, unknown>): Promise<any> {
  const reply = await server.request('POST', '/api/projects', { body: body(over) });
  assert.equal(reply.status, 201, reply.body.toString());
  return reply.json;
}

async function finish(id: string): Promise<any> {
  let last = 0;
  for (let i = 0; i < 1800; i++) {
    const { json } = await server.request('GET', `/api/exports/${id}`);
    assert.ok(json.progress >= last && json.progress <= 1, `progress went from ${last} to ${json.progress}`);
    last = json.progress;
    if (!['queued', 'running'].includes(json.status)) return json;
    await sleep(50);
  }
  throw new Error(`Export ${id} did not finish.\n${server.log()}`);
}

/** export a project and download the file */
async function render(projectId: string, options: Record<string, unknown> | undefined, name: string): Promise<{ job: any; out: string }> {
  const started = await server.request('POST', `/api/projects/${projectId}/exports`, options ? { body: options } : {});
  assert.equal(started.status, 202, started.body.toString());
  const job = await finish(started.json.id);
  assert.equal(job.status, 'done', `${job.error}\n${server.log()}`);
  const download = await server.request('GET', `/api/exports/${job.id}/file`);
  writeFileSync(file(name), download.body);
  return { job, out: file(name) };
}

const frameCount = async (out: string) => Number((await probe(out)).streams.find((s: any) => s.codec_type === 'video').nb_read_frames);

/** one decoded frame as rgba, at the video's own size */
function frameAt(input: string, n: number, extra: string[] = []): Buffer {
  return execFileSync('ffmpeg', ['-v', 'error', ...extra, '-i', input, '-vf', `select=eq(n\\,${n}),scale=in_color_matrix=bt709:out_range=pc,format=rgba`,
    '-fps_mode', 'passthrough', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'], { maxBuffer: 1 << 28 });
}
const pixel = (raw: Buffer, width: number, x: number, y: number) => [...raw.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
const near = (actual: number[], wanted: number[], by = 24) =>
  assert.ok(wanted.every((v, i) => Math.abs(actual[i] - v) <= by), `pixel ${actual.join(',')} is not ${wanted.join(',')}`);

/** the decoded sound, left channel */
function samples(input: string): Int16Array {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', input, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 's16le', 'pipe:1'], { maxBuffer: 1 << 28 });
  return new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
}
const loudness = (a: Int16Array) => Math.sqrt(a.reduce((n, v) => n + (v / 32768) ** 2, 0) / Math.max(1, a.length));
/** the pitch of a steady tone, from its zero crossings in the middle half */
function pitch(a: Int16Array): number {
  const from = a.length >> 2, to = from + (a.length >> 1);
  let up = 0;
  for (let i = from + 1; i < to; i++) if (a[i - 1] < 0 && a[i] >= 0) up++;
  return (up * 48000) / (to - from);
}

test('an export of a range has exactly those frames and that sound', async () => {
  await ffmpeg(['-f', 'lavfi', '-i', 'sine=f=1500:r=48000:d=1', file('high.wav')]);
  const high = await server.add(file('high.wav'));
  // the first second sounds at 440 Hz, the second at 1500 Hz
  const p = await create({ name: 'Range', audio: [part('a1', tone.id, 0, 1), part('a2', high.id, 1, 1)] });

  const second = await render(p.id, { range: { start: 1, end: 2 } }, 'range.mp4');
  assert.equal(second.job.duration, 1);
  assert.deepEqual(decodeCodes(second.out), Array.from({ length: 30 }, (_, i) => 30 + i));
  const sound = samples(second.out);
  assert.ok(Math.abs(sound.length / 48000 - 1) < 0.08, `${sound.length / 48000} s of sound`);
  assert.ok(Math.abs(pitch(sound) - 1500) < 40, `${pitch(sound)} Hz`);

  // frames n with start <= n / fps < end; the end of the video bounds the range
  const between = await render(p.id, { range: { start: 0.99, end: 1.51 } }, 'between.mp4');
  assert.deepEqual(decodeCodes(between.out), Array.from({ length: 16 }, (_, i) => 30 + i));
  const tail = await render(p.id, { range: { start: 2.5, end: 99 } }, 'tail.mp4');
  assert.deepEqual(decodeCodes(tail.out), Array.from({ length: 15 }, (_, i) => 75 + i));
  assert.equal(tail.job.duration, 0.5);

  // without options everything is as before
  const whole = await render(p.id, undefined, 'whole.mp4');
  assert.equal(await frameCount(whole.out), 90);
  assert.equal(whole.job.duration, 3);
  assert.equal(whole.job.name, 'Range');
});

test('a range or a name that makes no sense is refused', async () => {
  const p = await create({});
  const bad: unknown[] = [
    { range: { start: 1, end: 1 } }, { range: { start: 2, end: 1 } }, { range: { start: -1, end: 1 } }, { range: { start: 0 } }, { range: 5 },
    { range: { start: '0', end: 1 } }, { range: { start: 3, end: 9 } }, { range: { start: 0.01, end: 0.02 } }, { name: 7 }, { name: ['x'] },
  ];
  for (const options of bad) {
    const reply = await server.request('POST', `/api/projects/${p.id}/exports`, { body: options });
    assert.equal(reply.status, 400, `${JSON.stringify(options)} -> ${reply.status} ${reply.body}`);
    assert.ok(reply.json.error);
  }
  const huge = await server.request('POST', `/api/projects/${p.id}/exports`, { raw: '{"range":{"start":0,"end":1e999}}', headers: { 'content-type': 'application/json' } });
  assert.equal(huge.status, 400);
});

test('the file name of a download can be chosen and cannot smuggle anything into the headers', async () => {
  const p = await create({ name: 'Project', clips: [part('c', coded.id, 0, 0.2)] });
  const { job } = await render(p.id, { name: 'My: "best"/cut\r\nSet-Cookie: a=1 ü.mp4' }, 'named.mp4');
  assert.ok(!/[\r\n"/\\:]/.test(job.name), job.name);
  const disposition = async (query: string) => {
    const reply = await server.request('GET', `/api/exports/${job.id}/file${query}`);
    assert.equal(reply.status, 200);
    assert.equal(reply.headers.get('set-cookie'), null);
    return reply.headers.get('content-disposition') ?? '';
  };
  assert.match(await disposition(''), /^inline; filename="My best cut Set-Cookie a=1 _\.mp4"; filename\*=UTF-8''My%20best%20cut%20Set-Cookie%20a%3D1%20%C3%BC\.mp4$/);
  assert.match(await disposition(`?download&name=${encodeURIComponent('Teaser 2')}`), /^attachment; filename="Teaser 2\.mp4"/);
  const nasty = await disposition(`?name=${encodeURIComponent('..\\..\\evil\r\nX-Evil: 1"; filename="x.exe\u202e')}`);
  assert.match(nasty, /^inline; filename="evil X-Evil 1 ; filename= x\.exe\.mp4"; filename\*=/);
  // nothing usable left: the export's own name
  assert.match(await disposition(`?name=${encodeURIComponent('///..')}`), /My%20best%20cut/);
  assert.match(await disposition(`?name=${'n'.repeat(500)}`), /filename="n{120}\.mp4"/);
});

test('the new project fields are checked', async () => {
  const status = async (over: Record<string, unknown>) => (await server.request('POST', '/api/projects', { body: body(over) })).status;
  const clip = (extra: Record<string, unknown>) => ({ clips: [part('c', coded.id, 0, 1, extra)] });
  const mark = { mediaId: logo.id, x: 0.9, y: 0.1, scale: 0.2, opacity: 1 };

  assert.equal(await status(clip({ punch: { zoom: 1, x: 0.5, y: 0.5 }, soundFrom: { mediaId: tone.id, offset: -0.25 } })), 201);
  assert.equal(await status(clip({ punch: null, soundFrom: null })), 201);
  assert.equal(await status({ watermark: mark, loudness: { target: -14, gain: 32 }, library: ['gone', coded.id] }), 201);
  assert.equal(await status({ watermark: null, loudness: null }), 201);

  for (const punch of [{ zoom: 9, x: 0.5, y: 0.5 }, { zoom: 0.5, x: 0.5, y: 0.5 }, { zoom: 2 }, { zoom: '2', x: 0, y: 0 }, 2]) {
    assert.equal(await status(clip({ punch })), 400, JSON.stringify(punch));
  }
  for (const soundFrom of [{ mediaId: 'nope', offset: 0 }, { mediaId: silent.id, offset: 0 }, { mediaId: logo.id, offset: 0 }, { mediaId: tone.id }, { mediaId: tone.id, offset: null }, 'x']) {
    assert.equal(await status(clip({ soundFrom })), 400, JSON.stringify(soundFrom));
  }
  for (const watermark of [{ ...mark, mediaId: coded.id }, { ...mark, mediaId: 'nope' }, { ...mark, scale: 0 }, { ...mark, opacity: 2 }, { ...mark, x: null }, {}]) {
    assert.equal(await status({ watermark }), 400, JSON.stringify(watermark));
  }
  for (const loud of [{ target: -14, gain: 33 }, { target: -14, gain: -1 }, { gain: 1 }, { target: -14 }]) {
    assert.equal(await status({ loudness: loud }), 400, JSON.stringify(loud));
  }
  for (const library of [[1], 'x', [null], {}]) assert.equal(await status({ library }), 400, JSON.stringify(library));
});

test('the library list is not a use of a file, the watermark and soundFrom are', async () => {
  const extra = await server.add(await make(work.dir, 'photo.jpg'));
  const mic = await server.add(await make(work.dir, 'music.mp3'));
  await server.ready(mic.id);
  await create({ library: [extra.id] });
  assert.equal((await server.request('DELETE', `/api/media/${extra.id}`)).status, 204);
  await create({ name: 'Uses the logo', watermark: { mediaId: logo.id, x: 0.5, y: 0.5, scale: 0.2, opacity: 1 } });
  await create({ name: 'Uses the microphone', clips: [part('c', coded.id, 0, 1, { soundFrom: { mediaId: mic.id, offset: 0 } })] });
  for (const m of [logo, mic]) assert.equal((await server.request('DELETE', `/api/media/${m.id}`)).status, 409);
});

test('the watermark is on top of every frame and never makes the video longer', async () => {
  const p = await create({
    clips: [part('c', coded.id, 0, 1)],
    watermark: { mediaId: logo.id, x: 0.8, y: 0.8, scale: 0.25, opacity: 1 },
    titles: [{ id: 't', text: 'XXXXXX', start: 0, end: 1, x: 0.8, y: 0.8, size: 0.2, color: '#ff0000' }],
  });
  const { job, out } = await render(p.id, undefined, 'mark.mp4');
  assert.equal(job.duration, 1);
  assert.equal(await frameCount(out), 30);
  // 80 x 40 pixels around (256, 192): blue, over the title
  for (const n of [0, 29]) {
    const raw = frameAt(out, n);
    for (const [x, y] of [[256, 192], [220, 176], [292, 208]]) near(pixel(raw, 320, x, y), [0, 0, 255]);
  }
});

test('a punch-in shows the chosen part of the picture, in the export too', async () => {
  // zoom 2 around (0.25, 0.5): the left eight of the sixteen code columns fill the picture
  const p = await create({ clips: [part('c', coded.id, 0, 2, { punch: { zoom: 2, x: 0.25, y: 0.5 } })] });
  const { out } = await render(p.id, undefined, 'punch.mp4');
  const doubled = (n: number) => Array.from({ length: 16 }, (_, c) => ((n >> (c >> 1)) & 1) << c).reduce((a, b) => a | b, 0);
  assert.deepEqual(decodeCodes(out), Array.from({ length: 60 }, (_, n) => doubled(n)));
});

test('the export hears the recording a clip takes its sound from', async () => {
  const p = await create({ clips: [part('c', silent.id, 0, 1.5, { soundFrom: { mediaId: tone.id, offset: 0.5 } })] });
  const { out } = await render(p.id, undefined, 'soundfrom.mp4');
  const sound = samples(out);
  assert.ok(loudness(sound.subarray(0, 48000)) > 0.05, `rms ${loudness(sound)}`);
  assert.ok(Math.abs(pitch(sound) - 440) < 15, `${pitch(sound)} Hz`);
  const without = await create({ clips: [part('c', silent.id, 0, 1.5)] });
  assert.ok(loudness(samples((await render(without.id, undefined, 'mute.mp4')).out)) < 0.001);
});

test('ProRes 4444 and QuickTime Animation stay transparent', async () => {
  // a red box on nothing
  const source = ['-f', 'lavfi', '-i', 'color=c=black@0.0:s=320x240:r=30:d=1,format=rgba,drawbox=x=80:y=60:w=160:h=120:color=red@1.0:t=fill:replace=1'];
  await ffmpeg([...source, '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', file('prores.mov')]);
  await ffmpeg([...source, '-c:v', 'qtrle', file('animation.mov')]);
  for (const name of ['prores.mov', 'animation.mov']) {
    const item = await server.add(file(name));
    assert.equal(item.hasAlpha, true, name);
    assert.equal((await server.ready(item.id)).status, 'ready', server.log());

    // the preview's copy is transparent
    const copy = await server.request('GET', `/api/media/${item.id}/alpha`);
    assert.equal(copy.status, 200);
    assert.equal(copy.headers.get('content-type'), 'video/webm');
    writeFileSync(file('copy.webm'), copy.body);
    const shown = frameAt(file('copy.webm'), 10, ['-c:v', 'libvpx-vp9']);
    assert.equal(pixel(shown, 320, 10, 10)[3], 0);
    near(pixel(shown, 320, 160, 120), [255, 0, 0, 255]);

    // the export lets the background through
    const p = await create({ background: '#00ff00', clips: [part('c', item.id, 0, 1)] });
    const { out } = await render(p.id, undefined, `${name}.mp4`);
    const raw = frameAt(out, 15);
    near(pixel(raw, 320, 10, 10), [0, 255, 0]);
    near(pixel(raw, 320, 160, 120), [255, 0, 0]);

    // and so does a freeze frame
    const still = await server.request('POST', `/api/media/${item.id}/frame`, { body: { time: 0.5 } });
    assert.equal(still.status, 201, still.body.toString());
    const png = await server.request('GET', `/api/media/${still.json.id}/file`);
    writeFileSync(file('still.png'), png.body);
    const picture = execFileSync('ffmpeg', ['-v', 'error', '-i', file('still.png'), '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'], { maxBuffer: 1 << 26 });
    assert.equal(pixel(picture, 320, 10, 10)[3], 0);
    near(pixel(picture, 320, 160, 120), [255, 0, 0, 255]);
  }
  // a transparent WebM needs no copy, and its freeze frame keeps the transparency too
  const webm = await server.add(file('copy.webm'), 'overlay.webm');
  assert.ok(!webm.hasAlpha);
  assert.equal((await server.ready(webm.id)).status, 'ready', server.log());
  const still = await server.request('POST', `/api/media/${webm.id}/frame`, { body: { time: 0.5 } });
  assert.equal(still.status, 201, still.body.toString());
  writeFileSync(file('still.png'), (await server.request('GET', `/api/media/${still.json.id}/file`)).body);
  const picture = execFileSync('ffmpeg', ['-v', 'error', '-i', file('still.png'), '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'], { maxBuffer: 1 << 26 });
  assert.equal(pixel(picture, 320, 10, 10)[3], 0);
  near(pixel(picture, 320, 160, 120), [255, 0, 0, 255]);

  // an ordinary video has no such copy
  assert.equal((await server.request('GET', `/api/media/${coded.id}/alpha`)).status, 404);
});

/** freeze frames at `times` show what the preview copy shows there */
async function freezes(name: string, times: number[]): Promise<void> {
  const item = await server.add(file(name));
  const ready = await server.ready(item.id);
  assert.equal(ready.status, 'ready', server.log());
  writeFileSync(file('proxy.mp4'), (await server.request('GET', `/api/media/${item.id}/proxy`)).body);
  const preview = decodeCodes(file('proxy.mp4'));
  for (const time of times) {
    const still = await server.request('POST', `/api/media/${item.id}/frame`, { body: { time } });
    assert.equal(still.status, 201, still.body.toString());
    writeFileSync(file('still.png'), (await server.request('GET', `/api/media/${still.json.id}/file`)).body);
    const n = sourceFrameIndex(ready, time);
    assert.deepEqual(decodeCodes(file('still.png')), [preview[n]], `${name} at ${time} s (frame ${n})`);
  }
}

test('a freeze frame after a gap in a variable frame rate video is the right one', async () => {
  await makeCodedVideo(file('steady.mp4'), { frames: 90 });
  // one second, then nothing for four, then two more
  await ffmpeg(['-i', file('steady.mp4'), '-vf', "setpts='if(lt(N,30),N/30,5+(N-30)/30)/TB'", '-fps_mode', 'vfr', '-c:v', 'libx264', '-g', '300', '-crf', '12', file('gap.mp4')]);
  await freezes('gap.mp4', [0.5, 3, 4.9, 5.5, 6.5]);
});

test('a freeze frame of a transport stream with few key frames is the right one', async () => {
  await makeCodedVideo(file('long.mp4'), { frames: 240, extra: ['-g', '120', '-keyint_min', '120', '-sc_threshold', '0'] });
  await ffmpeg(['-i', file('long.mp4'), '-c', 'copy', '-f', 'mpegts', file('camera.ts')]);
  await freezes('camera.ts', [1, 3.9, 4.5, 6, 7.5]);
});
