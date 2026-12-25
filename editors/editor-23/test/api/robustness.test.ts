// Things that once took the server down or wedged it: absurd values, awkward folder names and
// files, failed processing, a full disk and a long export in front of a short one.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initReserve, isDiskFull, withSpace } from '../../server/space.ts';
import { ffmpeg, make, probe, projectBody, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('robustness');
const data = path.join(work.dir, 'data');
let server: Server;

before(async () => {
  server = await startServer(data);
});
after(async () => {
  await server?.stop();
  work.remove();
});

const add = async (name: string) => server.add(await make(work.dir, name));
const part = (id: string, mediaId: string, start: number, seconds: number, over: Record<string, unknown> = {}) =>
  ({ id, mediaId, start, in: 0, out: seconds, volume: 1, fadeIn: 0, fadeOut: 0, ...over });
const title = (over: Record<string, unknown> = {}) => ({ id: 't', text: 'x', start: 0, end: 2, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', ...over });
const post = (body: Record<string, unknown>) => server.request('POST', '/api/projects', { body: projectBody(body) });

async function finish(id: string, on = server, seconds = 120): Promise<any> {
  for (let i = 0; i < seconds * 10; i++) {
    const { json } = await on.request('GET', `/api/exports/${id}`);
    if (!['queued', 'running'].includes(json.status)) return json;
    await sleep(100);
  }
  throw new Error(`Export ${id} did not finish.\n${on.log()}`);
}

function database<T>(run: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path.join(data, 'db.sqlite'));
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    return run(db);
  } finally {
    db.close();
  }
}

test('a slip of the keyboard cannot put anything beyond 24 hours', async () => {
  const photo = await add('photo.jpg');
  const refused: [string, Record<string, unknown>][] = [
    ['title end', { titles: [title({ end: 1e8 })] }],
    ['title start', { titles: [title({ start: 1e8, end: 1e8 + 1 })] }],
    ['title size', { titles: [title({ size: 100 })] }],
    ['title text', { titles: [title({ text: 'a'.repeat(20_000) })] }],
    ['picture shown for years', { clips: [part('c', photo.id, 0, 1e8)] }],
    ['clip start', { clips: [part('c', photo.id, 1e7, 5)] }],
    ['slowed past the end', { clips: [part('c', photo.id, 0, 80_000, { speed: 0.5 })] }],
    ['shape', { shapes: [{ id: 's', type: 'rect', start: 0, end: 2, x: 0.5, y: 0.5, w: 1e6, h: 1, fill: '#fff' }] }],
    ['caption', { captions: [{ id: 'k', start: 0, end: 1e9, text: 'x' }] }],
    ['scale', { clips: [part('c', photo.id, 0, 5, { transform: { scale: 1e9 } })] }],
  ];
  for (const [what, over] of refused) {
    const reply = await post(over);
    assert.equal(reply.status, 400, `${what}: ${reply.body.toString().slice(0, 200)}`);
    assert.equal(typeof reply.json.error, 'string');
  }
  assert.equal((await post({ titles: [title({ start: 86_000, end: 86_400 })] })).status, 201, 'exactly a day');

  // a long film renders in bounded pieces and the server stays responsive meanwhile
  const long = await post({ width: 64, height: 64, titles: [title({ end: 1800 })] });
  const started = (await server.request('POST', `/api/projects/${long.json.id}/exports`)).json;
  await sleep(300);
  const asked = Date.now();
  assert.equal((await server.request('GET', '/api/system')).status, 200);
  assert.ok(Date.now() - asked < 2000);
  const cancelled = await server.request('DELETE', `/api/exports/${started.id}`);
  assert.equal(cancelled.status, 200);
});

test('deeply nested data is refused, and old such data blocks no deletion', async () => {
  let deep: unknown = 1;
  for (let i = 0; i < 1100; i++) deep = [deep];
  assert.equal((await post({ deep })).status, 400);
  let fine: unknown = 'kept';
  for (let i = 0; i < 60; i++) fine = { x: fine };
  const saved = await post({ fine });
  assert.equal(saved.status, 201);
  assert.deepEqual((await server.request('GET', `/api/projects/${saved.json.id}`)).json.fine, fine);

  const [used, unused] = [await add('photo.jpg'), await add('alpha.png')];
  // as an earlier version could have stored it
  const old = JSON.stringify(projectBody({ name: 'Old one', deep, clips: [part('c', used.id, 0, 1)] }));
  database((db) => db.prepare("INSERT INTO projects (id, version, data, created_at, updated_at) VALUES ('p_deep', 1, ?, '', '')").run(old));
  const blocked = await server.request('DELETE', `/api/media/${used.id}`);
  assert.equal(blocked.status, 409);
  assert.match(blocked.json.error, /Old one/);
  assert.equal((await server.request('DELETE', `/api/media/${unused.id}`)).status, 204);
  assert.equal((await server.request('DELETE', '/api/projects/p_deep')).status, 204);
});

test('media whose processing failed leaves the project saveable and exportable', async () => {
  const video = await add('video.mp4');
  await server.ready(video.id);
  const folder = path.join(data, 'media', video.id);
  // as if the disk had been full while it was prepared
  database((db) => {
    const row = db.prepare('SELECT data FROM media WHERE id = ?').get(video.id) as { data: string };
    const media = JSON.parse(row.data);
    Object.assign(media.item, { status: 'failed', error: 'disk', proxy: false });
    db.prepare('UPDATE media SET data = ? WHERE id = ?').run(JSON.stringify(media), video.id);
  });
  rmSync(path.join(folder, 'audio.pcm'));
  const project = await post({ clips: [part('c1', video.id, 0, 2)] });
  assert.equal(project.status, 201, project.body.toString());
  const saved = await server.request('PUT', `/api/projects/${project.json.id}`, { body: { ...project.json, titles: [title()] } });
  assert.equal(saved.status, 200, saved.body.toString());
  const done = await finish((await server.request('POST', `/api/projects/${project.json.id}/exports`)).json.id);
  assert.equal(done.status, 'done', done.error);

  // it can be prepared again
  const retried = await server.request('POST', `/api/media/${video.id}/retry`);
  assert.equal(retried.status, 200);
  assert.equal((await server.ready(video.id)).status, 'ready');
  assert.equal((await server.request('POST', `/api/media/nothing/retry`)).status, 404);
});

test('a processing failure is tried again at the next start', async () => {
  const video = await add('video.mp4');
  await server.ready(video.id);
  await server.stop();
  const folder = path.join(data, 'media', video.id);
  const original = path.join(folder, 'original.mp4');
  database((db) => {
    const row = db.prepare('SELECT data FROM media WHERE id = ?').get(video.id) as { data: string };
    const media = JSON.parse(row.data);
    Object.assign(media.item, { status: 'processing', proxy: false });
    db.prepare('UPDATE media SET data = ? WHERE id = ?').run(JSON.stringify(media), video.id);
  });
  rmSync(path.join(folder, 'proxy.mp4'));
  chmodSync(original, 0o000); // a passing problem
  server = await startServer(data);
  assert.equal((await server.ready(video.id)).status, 'failed');
  await server.stop();
  chmodSync(original, 0o644);
  server = await startServer(data);
  assert.equal((await server.ready(video.id)).status, 'ready');
  assert.ok(existsSync(path.join(folder, 'proxy.mp4')));
});

test('a data folder with %, quotes, commas and brackets in its name', async () => {
  const odd = path.join(work.dir, "100%d o'clock, [a];b:c");
  mkdirSync(odd, { recursive: true });
  const other = await startServer(odd);
  try {
    const items = [];
    for (const name of ['video.mp4', 'photo.jpg', 'alpha.png', 'anim.gif']) items.push(await other.add(await make(work.dir, name)));
    for (const item of items) {
      const done = await other.ready(item.id);
      assert.equal(done.status, 'ready', `${item.name}: ${done.error}`);
      assert.equal((await other.request('GET', `/api/media/${item.id}/thumbnail`)).status, 200);
    }
    assert.equal((await other.request('GET', `/api/media/${items[0].id}/strip/0`)).status, 200);
    const clips = items.map((m, i) => part(`c${i}`, m.id, i, 1));
    const project = await other.request('POST', '/api/projects', { body: projectBody({ clips, titles: [title()] }) });
    const done = await finish((await other.request('POST', `/api/projects/${project.json.id}/exports`)).json.id, other);
    assert.equal(done.status, 'done', done.error);
  } finally {
    await other.stop();
  }
});

test('files whose timestamps do not start at zero are not called damaged', async () => {
  const full = path.join(work.dir, 'full.mkv');
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=30:duration=12', '-f', 'lavfi', '-i', 'sine=duration=12',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-c:a', 'aac', full]);
  const cut = path.join(work.dir, 'cut.mkv');
  await ffmpeg(['-ss', '6', '-copyts', '-i', full, '-to', '10', '-c', 'copy', cut]);
  const shifted = path.join(work.dir, 'shifted.mkv');
  await ffmpeg(['-i', full, '-t', '2', '-output_ts_offset', '5', '-c', 'copy', shifted]);
  for (const [file, seconds] of [[cut, 4], [shifted, 2]] as const) {
    const item = await server.add(file);
    assert.ok(Math.abs(item.duration - seconds) < 0.1, `${path.basename(file)}: ${item.duration}`);
    assert.equal((await server.ready(item.id)).status, 'ready');
  }
});

test('a short export does not wait for long ones', async () => {
  const video = await add('video.mp4');
  const clips = Array.from({ length: 60 }, (_, i) => part(`c${i}`, video.id, i * 3, 3));
  const long = (await post({ width: 1920, height: 1080, clips })).json;
  const short = (await post({ titles: [title({ end: 1 })] })).json;
  const longRuns = [];
  for (let i = 0; i < 3; i++) longRuns.push((await server.request('POST', `/api/projects/${long.id}/exports`)).json);
  await sleep(1500);
  const quick = (await server.request('POST', `/api/projects/${short.id}/exports`)).json;
  const done = await finish(quick.id, server, 60);
  assert.equal(done.status, 'done', done.error);
  const states = await Promise.all(longRuns.map(async (e) => (await server.request('GET', `/api/exports/${e.id}`)).json));
  assert.ok(states.every((e) => e.status === 'running' && e.progress < 0.95), JSON.stringify(states.map((e) => [e.status, e.progress])));
  // and the long ones share the workers: none of them stands still behind the others
  await sleep(4000);
  for (const e of longRuns) assert.ok((await server.request('GET', `/api/exports/${e.id}`)).json.progress > 0.02);
  for (const e of longRuns) assert.equal((await server.request('DELETE', `/api/exports/${e.id}`)).status, 200);
});

test('the reserve is given up when the disk is full, and only then', () => {
  const dir = path.join(work.dir, 'reserve');
  mkdirSync(dir, { recursive: true });
  // a real "database or disk is full" from SQLite
  const db = new DatabaseSync(path.join(dir, 'full.sqlite'));
  db.exec('CREATE TABLE t (x BLOB); PRAGMA max_page_count = 3;');
  let real: unknown;
  try {
    db.exec('INSERT INTO t VALUES (zeroblob(1000000))');
  } catch (e) {
    real = e;
  }
  db.close();
  assert.ok(isDiskFull(real), String(real));
  assert.ok(isDiskFull(Object.assign(new Error('x'), { code: 'ENOSPC' })));
  assert.ok(!isDiskFull(new Error('something else')));

  initReserve(dir);
  const file = path.join(dir, 'reserve.bin');
  assert.equal(statSync(file).size, 8 * 1024 * 1024);
  assert.throws(() => withSpace(() => { throw new Error('unrelated'); }), /unrelated/);
  assert.ok(existsSync(file));
  let tries = 0;
  assert.equal(withSpace(() => {
    if (++tries === 1) throw real;
    return 'done';
  }), 'done');
  assert.equal(existsSync(file), false);
  writeFileSync(file, '');
});
