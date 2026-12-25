// kill -9 in the middle of everything, then start again: nothing confirmed is lost, nothing
// half-written is served, and unfinished work is finished.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import path from 'node:path';
import { ffmpeg, make, probe, projectBody, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('crash');
const data = path.join(work.dir, 'data');
let server: Server;

before(async () => {
  server = await startServer(data);
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=12', '-f', 'lavfi', '-i', 'sine=frequency=500:duration=12',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(work.dir, 'long.mp4')]);
});
after(async () => {
  await server?.stop();
  work.remove();
});

const restart = async () => {
  await server.stop('SIGKILL');
  server = await startServer(data);
};
const part = (id: string, mediaId: string, start: number, seconds: number) =>
  ({ id, mediaId, start, in: 0, out: seconds, volume: 1, fadeIn: 0, fadeOut: 0 });
const library = async () => (await server.request('GET', '/api/media')).json.media as any[];
const folders = (name: string) => (existsSync(path.join(data, name)) ? readdirSync(path.join(data, name)).sort() : []);

/** every library item has exactly one folder, with the original untouched, and no scraps */
async function tidy(): Promise<void> {
  const items = await library();
  assert.deepEqual(folders('media'), items.map((m) => m.id).sort(), 'one folder per item');
  assert.deepEqual(folders('uploads'), [], 'no half-received files');
  for (const item of items) {
    const files = folders(path.join('media', item.id));
    assert.ok(!files.some((f) => f.startsWith('tmp-') || f === '.unlisted'), `${item.name}: ${files.join()}`);
    const served = await server.request('GET', `/api/media/${item.id}/file`);
    assert.equal(served.status, 200);
    assert.equal(served.body.length, item.size, `${item.name} is whole`);
  }
}

test('during an upload', async () => {
  const kept = await server.add(await make(work.dir, 'photo.jpg'));
  await server.ready(kept.id);
  const bytes = readFileSync(path.join(work.dir, 'long.mp4'));
  for (const part_ of [0.01, 0.6, 1]) {
    const req = httpRequest({ host: '127.0.0.1', port: server.port, method: 'POST', path: '/api/media?name=half.mp4', headers: { 'content-length': String(bytes.length) } });
    req.on('error', () => {});
    let answered = 0;
    req.on('response', (res) => {
      answered = res.statusCode!;
      res.on('error', () => {});
      res.resume();
    });
    req.write(bytes.subarray(0, Math.floor(bytes.length * part_)));
    if (part_ === 1) req.end();
    await sleep(part_ === 1 ? 30 : 250);
    await restart();
    req.destroy();
    const items = await library();
    if (part_ < 1) assert.equal(items.length, 1, 'a file that never arrived completely is not listed');
    else assert.ok(answered !== 201 || items.length === 2, 'what was confirmed is there');
    for (const item of items.slice(1)) assert.equal((await server.ready(item.id)).status, 'ready');
    await tidy();
    for (const item of items.slice(1)) assert.equal((await server.request('DELETE', `/api/media/${item.id}`)).status, 204);
  }
});

test('during media processing, at different stages', async () => {
  for (const after_ of [0, 250, 900]) {
    const item = await server.add(path.join(work.dir, 'long.mp4'));
    await sleep(after_);
    await restart();
    const done = await server.ready(item.id);
    assert.equal(done.status, 'ready', done.error);
    const index = (await server.request('GET', `/api/media/${item.id}/index`)).json;
    assert.equal(index.frames, 360);
    const proxy = await server.request('GET', `/api/media/${item.id}/proxy`);
    assert.equal(proxy.status, 200);
    const copy = path.join(work.dir, 'proxy.mp4');
    writeFileSync(copy, proxy.body);
    assert.equal(Number((await probe(copy)).streams[0].nb_read_frames), 360, 'the preview is whole');
    assert.equal((await server.request('GET', `/api/media/${item.id}/audio`)).body.length > 12 * 48000 * 4 - 8000, true);
    assert.equal((await server.request('GET', `/api/media/${item.id}/strip/0`)).status, 200);
    await tidy();
    assert.equal((await server.request('DELETE', `/api/media/${item.id}`)).status, 204);
  }
});

test('an encoder left running by a killed server is stopped at the next start', async () => {
  const orphans = () => execFileSync('ps', ['-axww', '-o', 'pid=,ppid=,command=']).toString().split('\n')
    .filter((l) => /^\s*\d+\s+1\s+(\S*\/)?ffmpeg /.test(l) && l.includes(data + path.sep));
  const big = path.join(work.dir, 'big.mp4');
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30:duration=40', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', big]);
  const item = await server.add(big);
  const file = path.join(data, 'media', item.id);
  for (let i = 0; i < 200 && !folders(path.join('media', item.id)).some((f) => f.endsWith('proxy.mp4')); i++) await sleep(50);
  assert.ok(existsSync(file));
  await server.stop('SIGKILL');
  await sleep(300);
  const left = orphans().length;
  assert.ok(left > 0, 'the encoder outlives the killed server, or this test shows nothing');
  server = await startServer(data);
  await sleep(200);
  // (the new server's own ffmpeg has it as parent, not 1)
  assert.equal(orphans().length, 0, `${left} were running`);
  assert.equal((await server.ready(item.id)).status, 'ready');
  assert.equal((await server.request('DELETE', `/api/media/${item.id}`)).status, 204);
});

test('during saves', async () => {
  let project = (await server.request('POST', '/api/projects', { body: projectBody({ name: 'v1', filler: 'x'.repeat(200_000) }) })).json;
  for (let round = 0; round < 5; round++) {
    let acknowledged = project.version;
    let stop = false;
    const saving = (async () => {
      while (!stop) {
        try {
          const reply = await server.request('PUT', `/api/projects/${project.id}`, { body: { ...project, name: `v${project.version + 1}` } });
          if (reply.status !== 200) break;
          project = reply.json;
          acknowledged = project.version;
        } catch {
          break;
        }
      }
    })();
    await sleep(40 + round * 37);
    await server.stop('SIGKILL');
    stop = true;
    await saving;
    server = await startServer(data);
    const stored = (await server.request('GET', `/api/projects/${project.id}`)).json;
    assert.ok(stored.version === acknowledged || stored.version === acknowledged + 1, `acknowledged ${acknowledged}, stored ${stored.version}`);
    assert.equal(stored.name, `v${stored.version}`, 'name and version belong together');
    assert.equal(stored.filler.length, 200_000);
    project = stored;
  }
});

test('while deleting', async () => {
  for (const wait of [0, 2, 8]) {
    const item = await server.add(await make(work.dir, 'video.mp4'));
    await server.ready(item.id);
    const gone = server.request('DELETE', `/api/media/${item.id}`).catch(() => null);
    await sleep(wait);
    await restart();
    const reply = await gone;
    const listed = (await library()).some((m) => m.id === item.id);
    if (reply?.status === 204) assert.equal(listed, false, 'a confirmed deletion stays');
    await tidy();
    if (listed) await server.request('DELETE', `/api/media/${item.id}`);
  }
});

test('several times during one export', { timeout: 240_000 }, async () => {
  const video = await server.add(path.join(work.dir, 'long.mp4'));
  const clips = Array.from({ length: 10 }, (_, i) => part(`c${i}`, video.id, i * 6, 6));
  const project = (await server.request('POST', '/api/projects', { body: projectBody({ width: 1280, height: 720, clips }) })).json;
  const started = (await server.request('POST', `/api/projects/${project.id}/exports`)).json;
  let seen = 0;
  const read = async () => {
    const { json } = await server.request('GET', `/api/exports/${started.id}`);
    assert.ok(json.progress >= seen, `progress fell from ${seen} to ${json.progress} across a restart`);
    seen = json.progress;
    assert.notEqual(json.status, 'failed', json.error);
    return json;
  };
  let kills = 0;
  for (const mark of [0.02, 0.3, 0.6, 0.9, 0.97]) {
    let info = await read();
    while (info.status !== 'done' && info.progress < mark) {
      await sleep(20);
      info = await read();
    }
    if (info.status === 'done') break;
    await restart();
    kills++;
    // the file is not served before it is finished
    const early = await server.request('GET', `/api/exports/${started.id}/file`);
    assert.ok(early.status === 409 || (await read()).status === 'done', `${early.status}`);
  }
  assert.ok(kills >= 3, `killed only ${kills} times`);
  let info = await read();
  while (info.status !== 'done') {
    await sleep(100);
    info = await read();
  }
  const file = await server.request('GET', `/api/exports/${started.id}/file`);
  const out = path.join(work.dir, 'survivor.mp4');
  writeFileSync(out, file.body);
  const streams = (await probe(out)).streams;
  assert.equal(Number(streams.find((s: any) => s.codec_type === 'video').nb_read_frames), 1800);
  assert.ok(Math.abs(Number(streams.find((s: any) => s.codec_type === 'audio').duration) - 60) < 0.05);
  // and once it is finished it stays finished
  await restart();
  assert.equal((await read()).status, 'done');
  assert.deepEqual((await server.request('GET', `/api/exports/${started.id}/file`)).body.length, file.body.length);
  assert.deepEqual(folders(path.join('exports', started.id)), ['output.mp4'], 'nothing left over');
});
