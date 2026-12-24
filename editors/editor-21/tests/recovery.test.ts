// Pulling the plug: nothing that was acknowledged may be lost.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { type Server, barcodeVideo, cleanup, clip, dataDir, download, probe, project, sleep, startServer, waitExport } from './helpers.ts';

describe('recovery', () => {
  const data = dataDir('recovery');
  let server: Server;
  after(async () => {
    await server.stop('SIGTERM');
    cleanup(data);
  });

  test('survives SIGKILL during upload, processing and export', async () => {
    server = await startServer(data);
    const source = barcodeVideo('long.mp4', '30', 1800);
    const media = (await server.upload(source)).body;
    const p = (await server.api('POST', '/api/projects', project('Keep', 1280, 720, 60, { clips: [clip('a', media.id, 0, 0, 60)] }))).body;
    const e = (await server.api('POST', `/api/projects/${p.id}/exports`)).body;

    // Half an upload, then the server dies.
    const req = http.request({ host: '127.0.0.1', port: server.port, method: 'POST', path: '/api/media?name=half.mp4', headers: { 'content-length': 10_000_000 } });
    req.on('error', () => {});
    req.write(readFileSync(source));
    for (let i = 0; i < 200; i++) {
      const now = (await server.api('GET', `/api/exports/${e.id}`)).body;
      if (now.progress > 0.15) break;
      await sleep(50);
    }
    const before = (await server.api('GET', `/api/exports/${e.id}`)).body;
    assert.equal(before.status, 'running');
    await server.stop('SIGKILL');
    req.destroy();

    server = await startServer(data);
    assert.deepEqual((await server.api('GET', '/api/media')).body.media.map((m: any) => m.id), [media.id], 'half an upload is not listed');
    assert.deepEqual(readdirSync(path.join(data, 'tmp')), []);
    assert.equal((await server.api('GET', `/api/projects/${p.id}`)).body.name, 'Keep');
    const resumed = (await server.api('GET', `/api/exports/${e.id}`)).body;
    assert.ok(['queued', 'running'].includes(resumed.status), resumed.status);
    assert.ok(resumed.progress >= before.progress - 1e-9, 'progress does not go back');

    // Again, this time a polite stop.
    await sleep(700);
    await server.stop('SIGTERM');
    server = await startServer(data);
    const done = await waitExport(server, e.id);
    assert.equal(done.status, 'done', `${done.error}\n${server.log()}`);
    const file = await download(server, `/api/exports/${e.id}/file`, path.join(data, 'out.mp4'));
    const v = probe(file).streams.find((s: any) => s.codec_type === 'video');
    assert.equal(Number(v.nb_read_frames), 3600);

    // Finished work stays after another restart.
    await server.stop('SIGKILL');
    server = await startServer(data);
    assert.equal((await server.api('GET', `/api/exports/${e.id}`)).body.status, 'done');
    assert.equal((await fetch(`${server.url}/api/exports/${e.id}/file`)).status, 200);
  });

  test('media interrupted while being processed is finished later', async () => {
    const source = barcodeVideo('long2.mp4', '30', 1500);
    const uploaded = (await server.upload(source)).body;
    await server.stop('SIGKILL');
    server = await startServer(data);
    let status = '';
    for (let i = 0; i < 600; i++) {
      const m = (await server.api('GET', '/api/media')).body.media.find((x: any) => x.id === uploaded.id);
      assert.ok(m, 'still listed');
      status = m.status;
      if (status === 'ready' || status === 'failed') break;
      await sleep(100);
    }
    assert.equal(status, 'ready');
    const index = (await server.api('GET', `/api/media/${uploaded.id}/index`)).body;
    assert.equal(index.frames, 1500);
    assert.equal(index.offsets.length, 1501);
    assert.equal(index.complete, true);
  });
});
