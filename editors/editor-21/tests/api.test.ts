// The API in SPEC.md, request by request.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { type Server, barcodeVideo, beeps, cleanup, clip, dataDir, ffmpeg, fixture, project, solid, startServer, waitExport } from './helpers.ts';

describe('api', () => {
  let server: Server;
  let data: string;
  let video: any;
  let sound: any;
  let image: any;

  before(async () => {
    data = dataDir('api');
    // A data folder that does not exist yet has to be created.
    server = await startServer(path.join(data, 'nested', 'data'));
  });
  after(async () => {
    await server.stop('SIGTERM');
    cleanup(data);
  });

  test('starts empty', async () => {
    assert.deepEqual((await server.api('GET', '/api/media')).body, { media: [] });
    assert.deepEqual((await server.api('GET', '/api/projects')).body, { projects: [] });
  });

  test('uploads video, audio and images', async () => {
    const v = await server.upload(barcodeVideo('cfr30.mp4', '30', 300), 'clip ä.mp4');
    assert.equal(v.status, 201);
    assert.equal(v.body.name, 'clip ä.mp4');
    assert.equal(v.body.type, 'video');
    assert.equal(v.body.width, 384);
    assert.equal(v.body.height, 216);
    assert.equal(v.body.hasAudio, false);
    assert.ok(Math.abs(v.body.duration - 10) < 0.05);
    video = v.body;
    const a = await server.upload(beeps('beeps.wav', 10));
    assert.equal(a.status, 201);
    assert.equal(a.body.type, 'audio');
    assert.equal(a.body.width, null);
    assert.equal(a.body.height, null);
    assert.equal(a.body.hasAudio, true);
    sound = a.body;
    const i = await server.upload(solid('red.png', 'red', '200x100'));
    assert.equal(i.status, 201);
    assert.equal(i.body.type, 'image');
    assert.equal(i.body.duration, null);
    assert.deepEqual([i.body.width, i.body.height], [200, 100]);
    image = i.body;
    const list = (await server.api('GET', '/api/media')).body.media;
    assert.deepEqual(list.map((m: any) => m.id), [video.id, sound.id, image.id]);
  });

  test('reports the size as seen after rotation', async () => {
    const rotated = fixture('rotated.mp4', (out) => {
      const src = barcodeVideo('cfr30.mp4', '30', 300);
      ffmpeg('-display_rotation', '90', '-i', src, '-t', '1', '-c', 'copy', out);
    });
    const r = await server.upload(rotated);
    assert.equal(r.status, 201);
    assert.deepEqual([r.body.width, r.body.height], [216, 384]);
    assert.equal((await server.api('DELETE', `/api/media/${r.body.id}`)).status, 204);
  });

  test('a clip shorter than a second still gets its thumbnail', async () => {
    const blink = fixture('blink.mp4', (out) => ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30', '-frames:v', '3', '-pix_fmt', 'yuv420p', out));
    const { body } = await server.upload(blink);
    let item: any;
    for (let i = 0; i < 100 && item?.status !== 'ready'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      item = (await server.api('GET', '/api/media')).body.media.find((m: any) => m.id === body.id);
    }
    assert.equal(item.status, 'ready');
    assert.equal((await fetch(`${server.url}/api/media/${body.id}/thumbs/0`)).status, 200);
    assert.equal((await server.api('DELETE', `/api/media/${body.id}`)).status, 204);
  });

  test('turns away files it cannot use', async () => {
    const empty = fixture('empty.mp4', (out) => writeFileSync(out, ''));
    const text = fixture('text.mp4', (out) => writeFileSync(out, 'hello\n'.repeat(200)));
    const noise = fixture('noise.mp4', (out) => writeFileSync(out, Buffer.from(Array.from({ length: 100_000 }, (_, i) => (i * 7919) % 256))));
    // An MP4 cut off before its index was written.
    const cut = fixture('cut.mp4', (out) => {
      const whole = readFileSync(barcodeVideo('cfr30.mp4', '30', 300));
      writeFileSync(out, whole.subarray(0, Math.floor(whole.length / 2)));
    });
    for (const file of [empty, text, noise, cut]) {
      const r = await server.upload(file);
      assert.equal(r.status, 400, file);
      assert.equal(typeof r.body.error, 'string');
    }
    assert.equal((await server.api('GET', '/api/media')).body.media.length, 3);
  });

  test('serves the original with ranges', async () => {
    const bytes = await readFile(barcodeVideo('cfr30.mp4', '30', 300));
    const all = await fetch(`${server.url}/api/media/${video.id}/file`);
    assert.equal(all.status, 200);
    assert.ok(Buffer.from(await all.arrayBuffer()).equals(bytes));
    const part = await fetch(`${server.url}/api/media/${video.id}/file`, { headers: { range: 'bytes=10-19' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes 10-19/${bytes.length}`);
    assert.ok(Buffer.from(await part.arrayBuffer()).equals(bytes.subarray(10, 20)));
    const suffix = await fetch(`${server.url}/api/media/${video.id}/file`, { headers: { range: 'bytes=-5' } });
    assert.ok(Buffer.from(await suffix.arrayBuffer()).equals(bytes.subarray(bytes.length - 5)));
    const beyond = await fetch(`${server.url}/api/media/${video.id}/file`, { headers: { range: `bytes=${bytes.length}-` } });
    assert.equal(beyond.status, 416);
  });

  test('projects: create, list, update, conflict, delete', async () => {
    const body = project('P', 640, 360, 30, { clips: [clip('a', video.id, 0, 0, 2)], extra: { keep: 'me' } });
    const c = await server.api('POST', '/api/projects', body);
    assert.equal(c.status, 201);
    assert.equal(c.body.version, 1);
    assert.equal(typeof c.body.id, 'string');
    assert.deepEqual(c.body.extra, { keep: 'me' }, 'extra fields are kept');
    const id = c.body.id;
    assert.deepEqual((await server.api('GET', `/api/projects/${id}`)).body.clips, body.clips);

    const up = await server.api('PUT', `/api/projects/${id}`, { ...c.body, name: 'Q' });
    assert.equal(up.status, 200);
    assert.equal(up.body.version, 2);
    const stale = await server.api('PUT', `/api/projects/${id}`, { ...c.body, name: 'R' });
    assert.equal(stale.status, 409);
    assert.equal(typeof stale.body.error, 'string');
    assert.equal((await server.api('GET', `/api/projects/${id}`)).body.name, 'Q', 'a conflict changes nothing');

    const bad = await server.api('PUT', `/api/projects/${id}`, { ...up.body, clips: [clip('a', 'missing', 0, 0, 2)] });
    assert.equal(bad.status, 400);
    assert.equal((await server.api('GET', `/api/projects/${id}`)).body.version, 2);

    assert.equal((await server.api('GET', '/api/projects')).body.projects.length, 1);
    assert.equal((await server.api('DELETE', `/api/media/${video.id}`)).status, 409);
    assert.equal((await server.api('DELETE', `/api/projects/${id}`)).status, 204);
    assert.equal((await server.api('GET', `/api/projects/${id}`)).status, 404);
    assert.equal((await server.api('PUT', `/api/projects/${id}`, up.body)).status, 404);
    assert.equal((await server.api('DELETE', `/api/projects/${id}`)).status, 404);
  });

  test('rejects invalid projects', async () => {
    const ok = () => project('P', 640, 360, 30, { clips: [clip('a', video.id, 0, 0, 2)] });
    const cases: [string, unknown][] = [
      ['not json', '{nope'],
      ['not an object', '[1]'],
      ['missing clips', { ...ok(), clips: undefined }],
      ['unknown media', project('P', 640, 360, 30, { clips: [clip('a', 'nope', 0, 0, 2)] })],
      ['beyond the file', project('P', 640, 360, 30, { clips: [clip('a', video.id, 0, 0, 12)] })],
      ['out before in', project('P', 640, 360, 30, { clips: [clip('a', video.id, 0, 3, 2)] })],
      ['overlap', project('P', 640, 360, 30, { clips: [clip('a', video.id, 0, 0, 2), clip('b', video.id, 1, 0, 2)] })],
      ['audio as clip', project('P', 640, 360, 30, { clips: [clip('a', sound.id, 0, 0, 2)] })],
      ['silent media as audio', project('P', 640, 360, 30, { audio: [clip('a', video.id, 0, 0, 2)] })],
      ['volume', project('P', 640, 360, 30, { clips: [clip('a', video.id, 0, 0, 2, { volume: 3 })] })],
      ['negative start', project('P', 640, 360, 30, { clips: [clip('a', video.id, -1, 0, 2)] })],
      ['zero width', { ...ok(), width: 0 }],
      ['title without text', { ...ok(), titles: [{ id: 't', start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }] }],
    ];
    for (const [label, body] of cases) {
      const r = await server.api('POST', '/api/projects', body);
      assert.equal(r.status, 400, label);
      assert.equal(typeof r.body.error, 'string', label);
    }
    assert.equal((await server.api('GET', '/api/projects')).body.projects.length, 0);
  });

  test('unknown things are 404 with a message', async () => {
    for (const [method, url] of [
      ['GET', '/api/media/nope/file'],
      ['DELETE', '/api/media/nope'],
      ['GET', '/api/projects/nope'],
      ['DELETE', '/api/projects/nope'],
      ['POST', '/api/projects/nope/exports'],
      ['GET', '/api/exports/nope'],
      ['GET', '/api/exports/nope/file'],
      ['DELETE', '/api/exports/nope'],
      ['GET', '/api/nothing'],
    ] as const) {
      const r = await server.api(method, url);
      assert.equal(r.status, 404, `${method} ${url}`);
      assert.equal(typeof r.body.error, 'string', `${method} ${url}`);
    }
  });

  test('exports: conflict before done, cancel, snapshot', async () => {
    const p = (await server.api('POST', '/api/projects', project('Snap', 320, 180, 30, { clips: [clip('a', video.id, 0, 0, 10)] }))).body;
    const one = await server.api('POST', `/api/projects/${p.id}/exports`);
    assert.equal(one.status, 202);
    assert.equal(one.body.projectId, p.id);
    assert.ok(['queued', 'running'].includes(one.body.status));
    assert.equal(one.body.error, null);
    const early = await server.api('GET', `/api/exports/${one.body.id}/file`);
    assert.equal(early.status, 409);
    const cancelled = await server.api('DELETE', `/api/exports/${one.body.id}`);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, 'cancelled');
    assert.equal((await server.api('DELETE', `/api/exports/${one.body.id}`)).status, 409);
    assert.equal((await server.api('GET', `/api/exports/${one.body.id}/file`)).status, 409);

    // Changing and deleting the project afterwards must not affect a running export.
    const two = await server.api('POST', `/api/projects/${p.id}/exports`);
    await server.api('PUT', `/api/projects/${p.id}`, { ...p, clips: [clip('a', video.id, 0, 0, 1)] });
    await server.api('DELETE', `/api/projects/${p.id}`);
    assert.equal((await server.api('DELETE', `/api/media/${video.id}`)).status, 204, 'no project uses it any more');
    const done = await waitExport(server, two.body.id);
    assert.equal(done.status, 'done', done.error);
    assert.equal(done.progress, 1);
    const file = await fetch(`${server.url}/api/exports/${two.body.id}/file`);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'video/mp4');
    assert.ok((await file.arrayBuffer()).byteLength > 1000);
    assert.equal((await server.api('DELETE', `/api/exports/${two.body.id}`)).status, 409);
  });
});
