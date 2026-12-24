import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { B, DATA, M, MEDIA, TMP, clip, colors, finish, pcm, probe, proj, render, req, rms, setup, sleep, start, stop, up } from './helper.ts';

setup([]);

test('uploads: types, sizes, broken files', async () => {
  const want: Record<string, any> = { 'a.mp4': ['video', 1920, 1080, true], 'phone.mov': ['video', 1080, 1920, true], 'silent60.mp4': ['video', 1280, 720, false], 'music.mp3': ['audio', null, null, true], 'photo.jpg': ['image', 3000, 2000, false], 'logo.png': ['image', 400, 400, false], 'dv.mpg': ['video', 1024, 576, false], 'sync.mp4': ['video', 640, 360, true], 'alpha.webm': ['video', 400, 300, false], 'hdr.mov': ['video', 1920, 1080, false], 'vfr.mp4': ['video', 640, 360, false], 'voice.wav': ['audio', null, null, true] };
  const all = await Promise.all(Object.keys(want).map((f) => up(f)));
  all.forEach((r, i) => { const f = Object.keys(want)[i]; assert.equal(r.s, 201); assert.deepEqual([r.b.type, r.b.width, r.b.height, r.b.hasAudio], want[f], f); assert.equal(r.b.duration === null, r.b.type === 'image'); M[f] = r.b; });
  assert.ok(Math.abs(M['a.mp4'].duration - 12) < 0.05); assert.equal(M['hdr.mov'].hdr, true);
  for (const f of ['trunc.mp4', 'notes.txt', 'junk.mp4', 'empty.mp4']) { const r = await up(f); assert.equal(r.s, 400, f); assert.equal(typeof r.b.error, 'string'); }
  assert.equal((await req('GET', '/api/media')).b.media.length, all.length);
});

test('original file with ranges', async () => {
  const u = `${B}/api/media/${M['a.mp4'].id}/file`, o = fs.readFileSync(path.join(MEDIA, 'a.mp4'));
  assert.deepEqual(Buffer.from(await (await fetch(u)).arrayBuffer()), o);
  const r = await fetch(u, { headers: { range: 'bytes=100-199' } }); assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), `bytes 100-199/${o.length}`); assert.deepEqual(Buffer.from(await r.arrayBuffer()), o.subarray(100, 200));
  const t = await fetch(u, { headers: { range: 'bytes=-10' } }); assert.deepEqual(Buffer.from(await t.arrayBuffer()), o.subarray(-10));
  assert.equal((await fetch(u, { headers: { range: `bytes=${o.length}-` } })).status, 416);
});

test('projects: create, save, conflict, invalid, unknown fields', async () => {
  const a = M['a.mp4'], c = await req('POST', '/api/projects', proj({ clips: [clip('c1', a, 0, 0, 2, { wild: { x: 1 } })], extra: [1, 2] }));
  assert.equal(c.s, 201); assert.equal(c.b.version, 1); assert.deepEqual(c.b.extra, [1, 2]); assert.deepEqual(c.b.clips[0].wild, { x: 1 });
  const s = await req('PUT', `/api/projects/${c.b.id}`, { ...c.b, name: 'Neu' }); assert.equal(s.s, 200); assert.equal(s.b.version, 2);
  assert.equal((await req('PUT', `/api/projects/${c.b.id}`, { ...c.b, name: 'Alt' })).s, 409); assert.deepEqual((await req('GET', `/api/projects/${c.b.id}`)).b, s.b);
  const saves = await Promise.all(Array.from({ length: 8 }, (_, i) => req('PUT', `/api/projects/${c.b.id}`, { ...s.b, name: `n${i}` }))); assert.equal(saves.filter((x) => x.s === 200).length, 1); assert.equal(saves.filter((x) => x.s === 409).length, 7);
  const bad = [
    proj({ clips: [clip('c', { id: 'nope' }, 0, 0, 1)] }), proj({ clips: [clip('c', a, 0, 0, 99)] }), proj({ clips: [clip('c', a, 0, 2, 1)] }), proj({ clips: [clip('c', a, -1, 0, 1)] }), proj({ clips: [clip('c', a, 0, 0, 1, { volume: 3 })] }),
    proj({ clips: [clip('c', a, 0, 0, 2), clip('d', a, 1, 0, 2)] }), proj({ clips: [clip('c', M['music.mp3'], 0, 0, 1)] }), proj({ audio: [clip('c', M['photo.jpg'], 0, 0, 1)] }), proj({ audio: [clip('c', M['silent60.mp4'], 0, 0, 1)] }), proj({ width: 0 }), proj({ fps: 'x' }), { ...proj(), titles: undefined },
    proj({ titles: [{ id: 't', text: 'x', start: 2, end: 1, x: 0, y: 0, size: 0.1, color: '#fff' }] }), proj({ titles: [{ id: 't', text: 'x', start: 0, end: 1, x: 0, y: 0, size: 0.1, color: 'red;' }] }), [], null, 'x',
  ];
  for (const b of bad) { const r = await req('POST', '/api/projects', b); assert.equal(r.s, 400, JSON.stringify(b)); assert.ok(r.b.error); }
  assert.equal((await fetch(`${B}/api/projects`, { method: 'POST', body: '{oops' })).status, 400);
  assert.equal((await req('DELETE', `/api/media/${a.id}`)).s, 409);
  for (const [m, u] of [['GET', '/api/projects/x'], ['PUT', '/api/projects/x'], ['DELETE', '/api/projects/x'], ['GET', '/api/media/x/file'], ['DELETE', '/api/media/x'], ['GET', '/api/exports/x'], ['DELETE', '/api/exports/x'], ['POST', '/api/projects/x/exports'], ['GET', '/api/nothing']]) assert.equal((await req(m, u, m === 'PUT' ? {} : undefined)).s, 404, m + u);
  assert.equal((await req('DELETE', `/api/projects/${c.b.id}`)).s, 204); assert.equal((await req('GET', `/api/projects/${c.b.id}`)).s, 404);
});
