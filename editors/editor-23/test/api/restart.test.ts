// Stopping, killing and starting again.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { make, probe, projectBody, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('restart');
const data = path.join(work.dir, 'data');
let server: Server | null = null;

after(async () => {
  await server?.stop();
  work.remove();
});

const part = (id: string, mediaId: string, start: number, seconds: number) =>
  ({ id, mediaId, start, in: 0, out: seconds, volume: 1, fadeIn: 0, fadeOut: 0 });

async function until(check: () => Promise<boolean>, what: string, seconds = 120): Promise<void> {
  for (let i = 0; i < seconds * 10; i++) {
    if (await check()) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${what}.\n${server?.log()}`);
}

test('everything survives kill -9, and unfinished work is finished', async () => {
  server = await startServer(data);
  const names = ['video.mp4', 'photo.jpg', 'sound.wav', 'rotated.mov', 'vfr.mp4'];
  const items: any[] = [];
  for (const name of names) items.push(await server.add(await make(work.dir, name)));
  const [video, photo] = items;
  const clips = Array.from({ length: 6 }, (_, i) => part(`c${i}`, video.id, i * 3, 3));
  const project = (await server.request('POST', '/api/projects', { body: projectBody({ width: 1280, height: 720, clips, note: { keep: true } }) })).json;
  const saved = (await server.request('PUT', `/api/projects/${project.id}`, { body: { ...project, name: 'Saved' } })).json;
  const started = (await server.request('POST', `/api/projects/${project.id}/exports`)).json;
  // killed while the export runs and files are still being processed
  await sleep(150);
  await server.stop('SIGKILL');

  server = await startServer(data);
  const media = (await server.request('GET', '/api/media')).json.media;
  assert.deepEqual(media.map((m: any) => m.id), items.map((m) => m.id), 'same files, same order');
  const projects = (await server.request('GET', '/api/projects')).json.projects;
  assert.equal(projects.length, 1);
  const read = (await server.request('GET', `/api/projects/${project.id}`)).json;
  assert.deepEqual(read, saved);
  assert.equal((await server.request('GET', `/api/media/${photo.id}/file`)).status, 200);

  for (const item of items) {
    const done = await server.ready(item.id);
    assert.equal(done.status, 'ready', `${item.name}: ${done.error}`);
  }
  await until(async () => {
    const { json } = await server!.request('GET', `/api/exports/${started.id}`);
    assert.notEqual(json.status, 'failed', json.error);
    return json.status === 'done';
  }, 'the export after the restart');
  const file = await server.request('GET', `/api/exports/${started.id}/file`);
  const out = path.join(work.dir, 'resumed.mp4');
  writeFileSync(out, file.body);
  const v = (await probe(out)).streams.find((s: any) => s.codec_type === 'video');
  assert.equal(Number(v.nb_read_frames), 540);

  // a clean stop keeps everything as well
  await server.stop('SIGINT');
  server = await startServer(data);
  assert.equal((await server.request('GET', `/api/exports/${started.id}`)).json.status, 'done');
  assert.equal((await server.request('GET', `/api/exports/${started.id}/file`)).status, 200);
  assert.deepEqual((await server.request('GET', `/api/projects/${project.id}`)).json, saved);
  await server.stop();
  server = null;
});

test('stops quickly with open connections and running work', async () => {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    server = await startServer(data);
    const video = await server.add(await make(work.dir, 'video.mp4'));
    const clips = Array.from({ length: 30 }, (_, i) => part(`c${i}`, video.id, i * 3, 3));
    const project = (await server.request('POST', '/api/projects', { body: projectBody({ width: 1920, height: 1080, clips }) })).json;
    await server.request('POST', `/api/projects/${project.id}/exports`);
    // an idle keep-alive connection and an upload that never finishes
    const sockets = [connect(server.port, '127.0.0.1'), connect(server.port, '127.0.0.1')];
    for (const s of sockets) s.on('error', () => {});
    sockets[0].write('GET /api/system HTTP/1.1\r\nHost: x\r\n\r\n');
    sockets[1].write('POST /api/media?name=slow HTTP/1.1\r\nHost: x\r\nContent-Length: 1000000\r\n\r\nabc');
    await sleep(800);
    const child = server.child;
    const took = await server.stop(signal);
    for (const s of sockets) s.destroy();
    assert.ok(took < 5000, `${signal} took ${took} ms`);
    assert.equal(child.exitCode, 0, `${signal}: ${child.signalCode}\n${server.log()}`);
    server = null;
  }
});
