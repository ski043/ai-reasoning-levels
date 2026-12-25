import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { make, probe, projectBody, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('exports');
let server: Server;

before(async () => {
  server = await startServer(path.join(work.dir, 'data'));
});
after(async () => {
  await server?.stop();
  work.remove();
});

const add = async (name: string) => server.add(await make(work.dir, name));

async function project(over: Record<string, unknown>) {
  const reply = await server.request('POST', '/api/projects', { body: projectBody(over) });
  assert.equal(reply.status, 201, reply.body.toString());
  return reply.json;
}

async function finish(id: string, seconds = 180): Promise<any> {
  let last = 0;
  for (let i = 0; i < seconds * 10; i++) {
    const { json } = await server.request('GET', `/api/exports/${id}`);
    assert.ok(json.progress >= last && json.progress <= 1, `progress went from ${last} to ${json.progress}`);
    last = json.progress;
    if (!['queued', 'running'].includes(json.status)) return json;
    await sleep(100);
  }
  throw new Error(`Export ${id} did not finish.\n${server.log()}`);
}

const part = (id: string, mediaId: string, start: number, seconds: number, over: Record<string, unknown> = {}) =>
  ({ id, mediaId, start, in: 0, out: seconds, volume: 1, fadeIn: 0, fadeOut: 0, ...over });

test('export a project and download the MP4', async () => {
  const [video, photo, sound] = await Promise.all(['video.mp4', 'photo.jpg', 'sound.wav'].map(add));
  const p = await project({
    name: 'Trip: day 1/2',
    clips: [part('c1', video.id, 0, 2), part('c2', photo.id, 2.5, 1.5, { fadeOut: 0.5 })],
    audio: [part('a1', sound.id, 2, 2, { volume: 0.5 })],
    titles: [{ id: 't1', text: 'Hello', start: 0.5, end: 3, x: 0.5, y: 0.8, size: 0.1, color: '#ffffff' }],
  });
  // right after the upload: processing may still be running
  const started = await server.request('POST', `/api/projects/${p.id}/exports`);
  assert.equal(started.status, 202, started.body.toString());
  assert.equal(started.json.projectId, p.id);
  assert.equal(started.json.status, 'queued');
  assert.equal(started.json.progress, 0);
  assert.equal(started.json.error, null);

  const done = await finish(started.json.id);
  assert.equal(done.status, 'done', done.error);
  assert.equal(done.progress, 1);

  const file = await server.request('GET', `/api/exports/${done.id}/file`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'video/mp4');
  const out = path.join(work.dir, 'out.mp4');
  writeFileSync(out, file.body);
  const info = await probe(out);
  const v = info.streams.find((s: any) => s.codec_type === 'video');
  const a = info.streams.find((s: any) => s.codec_type === 'audio');
  assert.equal(v.codec_name, 'h264');
  assert.equal(a.codec_name, 'aac');
  assert.equal(v.width, 640);
  assert.equal(v.height, 360);
  assert.equal(v.r_frame_rate, '30/1');
  assert.equal(Number(v.nb_read_frames), 120);
  assert.ok(Math.abs(Number(info.format.duration) - 4) < 0.1, info.format.duration);

  const range = await server.request('GET', `/api/exports/${done.id}/file`, { headers: { range: 'bytes=0-31' } });
  assert.equal(range.status, 206);
  assert.equal(range.body.length, 32);
  const download = await server.request('GET', `/api/exports/${done.id}/file?download`);
  assert.match(download.headers.get('content-disposition') ?? '', /attachment; filename=.*\.mp4/);

  const ended = await server.request('DELETE', `/api/exports/${done.id}`);
  assert.equal(ended.status, 409);
  assert.ok(ended.json.error);

  const list = await server.request('GET', `/api/exports?projectId=${p.id}`);
  assert.deepEqual(list.json.exports.map((e: any) => e.id), [done.id]);
  assert.equal((await server.request('POST', `/api/exports/${done.id}/remove`)).status, 204);
  assert.equal((await server.request('GET', `/api/exports/${done.id}`)).status, 404);
  assert.equal((await server.request('GET', `/api/exports/${done.id}/file`)).status, 404);
});

test('an export keeps the project as it was, whatever is deleted afterwards', async () => {
  const [video, sound] = await Promise.all(['video.mp4', 'sound.wav'].map(add));
  const p = await project({ clips: [part('c1', video.id, 0, 3)], audio: [part('a1', sound.id, 0, 2)] });
  const started = (await server.request('POST', `/api/projects/${p.id}/exports`)).json;
  assert.equal((await server.request('DELETE', `/api/projects/${p.id}`)).status, 204);
  assert.equal((await server.request('DELETE', `/api/media/${video.id}`)).status, 204);
  assert.equal((await server.request('DELETE', `/api/media/${sound.id}`)).status, 204);
  const done = await finish(started.id);
  assert.equal(done.status, 'done', done.error);
  assert.equal((await server.request('GET', `/api/exports/${done.id}/file`)).status, 200);
});

test('cancel', async () => {
  const video = await add('video.mp4');
  const clips = Array.from({ length: 20 }, (_, i) => part(`c${i}`, video.id, i * 3, 3));
  const p = await project({ width: 1920, height: 1080, clips });
  const started = (await server.request('POST', `/api/projects/${p.id}/exports`)).json;
  const early = await server.request('GET', `/api/exports/${started.id}/file`);
  assert.equal(early.status, 409);
  assert.ok(early.json.error);
  assert.equal((await server.request('POST', `/api/exports/${started.id}/remove`)).status, 409);
  await sleep(700);
  const cancelled = await server.request('DELETE', `/api/exports/${started.id}`);
  assert.equal(cancelled.status, 200, cancelled.body.toString());
  assert.equal(cancelled.json.status, 'cancelled');
  assert.equal((await server.request('DELETE', `/api/exports/${started.id}`)).status, 409);
  assert.equal((await server.request('GET', `/api/exports/${started.id}/file`)).status, 409);
  await sleep(500);
  assert.equal((await server.request('GET', `/api/exports/${started.id}`)).json.status, 'cancelled');
});

test('export options and empty projects', async () => {
  const video = await add('video.mp4');
  const p = await project({ clips: [part('c1', video.id, 0, 1)] });
  for (const body of [{ height: 'big' }, { height: 3 }, { quality: 'best' }, [], 'x']) {
    const reply = await server.request('POST', `/api/projects/${p.id}/exports`, { body });
    assert.equal(reply.status, 400, `${JSON.stringify(body)}: ${reply.body.toString()}`);
  }
  assert.equal((await server.request('POST', `/api/projects/${p.id}/exports`, { raw: '{' })).status, 400);
  const small = (await server.request('POST', `/api/projects/${p.id}/exports`, { body: { height: 180, quality: 'small' } })).json;
  const done = await finish(small.id);
  assert.equal(done.status, 'done', done.error);
  assert.equal(done.height, 180);
  assert.equal(done.width, 320);

  const empty = await project({});
  const reply = await server.request('POST', `/api/projects/${empty.id}/exports`);
  assert.equal(reply.status, 202, reply.body.toString());
  const ended = await finish(reply.json.id);
  assert.equal(ended.status, 'failed');
  assert.ok(ended.error);
});
