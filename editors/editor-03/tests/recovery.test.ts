import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { B, DATA, M, MEDIA, TMP, clip, colors, finish, pcm, probe, proj, render, req, rms, setup, sleep, start, stop, up } from './helper.ts';

setup([]);

test('exports use a snapshot, survive a crash, can be cancelled', async () => {
  const m = (await up('a.mp4', 'gone.mp4')).b, p = (await req('POST', '/api/projects', proj({ width: 1920, height: 1080, clips: [0, 1, 2].map((i) => clip(`c${i}`, m, i * 12, 0, 12, { fx: { blur: 40 } })) }))).b;
  const e = (await req('POST', `/api/projects/${p.id}/exports`)).b, c = (await req('POST', `/api/projects/${p.id}/exports`)).b;
  assert.equal((await fetch(`${B}/api/exports/${e.id}/file`)).status, 409);
  assert.equal((await req('DELETE', `/api/projects/${p.id}`)).s, 204); assert.equal((await req('DELETE', `/api/media/${m.id}`)).s, 204); assert.equal((await req('GET', `/api/media/${m.id}/file`)).s, 404);
  const x = await req('DELETE', `/api/exports/${c.id}`); assert.equal(x.s, 200); assert.equal(x.b.status, 'cancelled'); assert.equal((await req('DELETE', `/api/exports/${c.id}`)).s, 409);
  while ((await req('GET', `/api/exports/${e.id}`)).b.progress < 0.15) await sleep(30);
  await stop('SIGKILL'); await start();
  const s = (await req('GET', `/api/exports/${e.id}`)).b; assert.ok(['queued', 'running'].includes(s.status)); await stop('SIGINT'); await start();
  const f = await finish(e.id, path.join(TMP, 'crash.mp4')); assert.equal(probe(f).streams[0].nb_read_packets, '1080'); assert.equal((await req('DELETE', `/api/exports/${e.id}`)).s, 409);
  assert.equal((await fetch(`${B}/api/exports/${e.id}/file`, { headers: { range: 'bytes=0-9' } })).status, 206); assert.ok(!fs.existsSync(path.join(DATA, 'media', m.id)));
});
