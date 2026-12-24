import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { ExportDetails, MediaItem, Project } from '../../shared/model/types.ts';
import { App, sleep } from '../lib/app.ts';
import { facts, grayFrames, readCode } from '../lib/look.ts';

/** Power cuts, restarts and many people at once. */

const use = (m: MediaItem, id: string, start: number, a: number, b: number) => ({ id, mediaId: m.id, start, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0 });

describe('the server is killed again and again', () => {
  const app = new App();
  before(() => app.start());
  after(() => app.stop());

  test('exports finish after the next start and nothing is lost', async () => {
    const m = await app.upload('coded30.mp4');
    const clips = Array.from({ length: 12 }, (_, i) => use(m, `c${i}`, i * 6, 1, 7));
    const p = await app.create({ name: 'Long', width: 1920, height: 1080, clips });
    const saved = await app.call<Project>('PUT', `/api/projects/${p.id}`, { ...p, name: 'Saved just before the crash' });
    const { body: job } = await app.call<ExportDetails>('POST', `/api/projects/${p.id}/exports`);
    let last = 0;
    for (const wait of [700, 1200, 60]) {
      await sleep(wait);
      const { body } = await app.call<ExportDetails>('GET', `/api/exports/${job.id}`);
      assert.ok(body.status === 'running' || body.status === 'queued', body.status);
      await app.halt('SIGKILL');
      await app.start();
      const after = (await app.call<ExportDetails>('GET', `/api/exports/${job.id}`)).body;
      assert.ok(after.progress >= last - 1e-9, `progress ${after.progress} after ${last}`);
      last = after.progress;
    }
    const ended = await app.finished(job.id, 80);
    assert.equal(ended.status, 'done', ended.error ?? '');
    mkdirSync(path.join(app.dataDir, 'test-output'));
    const { data } = await app.bytes(`/api/exports/${job.id}/file`);
    const { writeFile } = await import('node:fs/promises');
    const file = path.join(app.dataDir, 'test-output', 'long.mp4');
    await writeFile(file, data);
    const info = await facts(file);
    assert.equal(info.video!.frames, 72 * 30);
    info.video!.times.forEach((t, i) => assert.ok(Math.abs(t - i / 30) < 2e-5));
    const { frames } = await grayFrames(file, 320, 180);
    frames.forEach((f, k) => assert.equal(readCode(f, 320, 180), 30 + (k % 180), `picture ${k}`));
    assert.deepEqual((await app.call('GET', `/api/projects/${p.id}`)).body, saved.body);
    assert.equal((await app.call<{ media: MediaItem[] }>('GET', '/api/media')).body.media.length, 1);
    await sleep(200);
    assert.deepEqual(readdirSync(path.join(app.dataDir, 'exports')), [`${job.id}.mp4`]);
  });

  test('a clean stop keeps everything as well', async () => {
    const before = await Promise.all(['/api/media', '/api/projects', '/api/exports'].map((w) => app.call('GET', w)));
    await app.halt('SIGTERM');
    await app.start();
    const after = await Promise.all(['/api/media', '/api/projects', '/api/exports'].map((w) => app.call('GET', w)));
    assert.deepEqual(after.map((r) => r.body), before.map((r) => r.body));
  });
});

describe('many people at the same time', () => {
  const app = new App();
  before(() => app.start());
  after(() => app.stop());

  test('uploads, saves and exports side by side', async () => {
    const people = Array.from({ length: 6 }, async (_, n) => {
      const [m, s] = await Promise.all([app.upload(['coded30.mp4', 'coded25.mp4', 'coded60.mp4'][n % 3], `${n}.mp4`), app.upload('beeps.wav', `${n}.wav`)]);
      let p = await app.create({ name: `Person ${n}`, width: 640, height: 360 });
      for (let i = 0; i < 5; i++) {
        const reply = await app.call<Project>('PUT', `/api/projects/${p.id}`, { ...p, clips: [use(m, 'c', 0, 0.2 * i, 0.2 * i + 1 + n * 0.1)], audio: [use(s, 'a', 0, 0, 1)] });
        assert.equal(reply.status, 200);
        p = reply.body;
      }
      const jobs = await Promise.all([0, 1].map(() => app.call<ExportDetails>('POST', `/api/projects/${p.id}/exports`)));
      const ended = await Promise.all(jobs.map((j) => app.finished(j.body.id)));
      ended.forEach((e) => assert.equal(e.status, 'done', e.error ?? ''));
      const { data } = await app.bytes(`/api/exports/${ended[0].id}/file`);
      const { writeFile } = await import('node:fs/promises');
      const file = path.join(app.dataDir, `${n}.mp4`);
      await writeFile(file, data);
      const fps = m.details!.fpsNum! / m.details!.fpsDen!;
      const { frames } = await grayFrames(file, 640, 360);
      assert.equal(frames.length, Math.round((1 + n * 0.1) * 30));
      frames.forEach((f, k) => assert.equal(readCode(f, 640, 360), Math.floor((0.8 + k / 30) * fps + 1e-3), `person ${n}, picture ${k}`));
    });
    await Promise.all(people);
    const list = (await app.call<{ media: MediaItem[] }>('GET', '/api/media')).body.media;
    assert.equal(new Set(list.map((m) => m.id)).size, 12);
  });
});

describe('readers that leave early', () => {
  const app = new App();
  before(() => app.start());
  after(() => app.stop());

  test('leave no file open', async () => {
    const m = await app.upload('coded30.mp4');
    const proxy = m.details!.proxy!;
    const pieces = Array.from({ length: Math.ceil(proxy.frames / proxy.segmentFrames) }, (_, i) => `${app.url}/api/media/${m.id}/proxy/hi/${i}`);
    // They are gone before the pieces are made, as when somebody jumps through a new video.
    await Promise.all([...pieces, ...pieces].map((url, i) => fetch(url, { signal: AbortSignal.timeout(4 + i) }).then(() => assert.fail('too late'), () => undefined)));
    for (const url of pieces) assert.ok((await (await fetch(url)).arrayBuffer()).byteLength > 1000);
    await sleep(400);
    const open = spawnSync('lsof', ['-p', String(app.pid), '-Fn'], { encoding: 'utf8' }).stdout;
    assert.match(open, /kerf/, 'lsof works');
    assert.deepEqual(open.split('\n').filter((line) => line.includes('/cache/')), []);
  });
});
