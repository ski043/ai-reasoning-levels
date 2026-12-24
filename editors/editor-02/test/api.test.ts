import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { App, clip, ff, probe, project, rms, pcm, tmp, numbered, readNumbers } from './helpers.ts';

const d = tmp(), f = (n: string) => join(d, n);
describe('API', { concurrency: 4 }, () => {
  const app = new App(); let av: any, png: any, wav: any, mute: any;
  before(async () => {
    ff('-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'sine=440:d=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', f('av.mp4'));
    ff('-display_rotation', '90', '-i', f('av.mp4'), '-c', 'copy', f('rot.mov'));
    ff('-f', 'lavfi', '-i', 'testsrc=s=300x200:d=1', '-frames:v', '1', f('p.png'));
    ff('-f', 'lavfi', '-i', 'testsrc=s=300x200:d=1', '-frames:v', '1', f('p.jpg'));
    ff('-f', 'lavfi', '-i', 'sine=880:d=3', f('s.wav')); ff('-f', 'lavfi', '-i', 'sine=880:d=3', '-i', f('p.png'), '-map', '0', '-map', '1', '-c:v', 'png', '-disposition:v', 'attached_pic', f('cover.mp3'));
    ff('-f', 'lavfi', '-i', 'testsrc=s=320x240:r=15:d=2', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', f('m.webm'));
    ff('-f', 'lavfi', '-i', 'testsrc=s=320x240:r=10:d=1', f('a.gif')); ff('-f', 'lavfi', '-i', 'testsrc=s=720x576:r=25:d=1,setsar=16/15', f('sar.mp4'));
    await app.start(); av = await app.media(f('av.mp4')); png = await app.media(f('p.png')); wav = await app.media(f('s.wav')); mute = await app.media(f('m.webm'));
  });
  after(() => app.end());

  it('describes media', async () => {
    assert.deepEqual({ ...av, id: 0, duration: 4 }, { id: 0, name: 'av.mp4', type: 'video', duration: 4, width: 640, height: 360, hasAudio: true });
    assert.ok(Math.abs(av.duration - 4) < 0.1);
    assert.deepEqual({ ...png, id: 0 }, { id: 0, name: 'p.png', type: 'image', duration: null, width: 300, height: 200, hasAudio: false });
    assert.equal(wav.type, 'audio'); assert.equal(wav.width, null); assert.equal(mute.hasAudio, false);
    const r = await app.media(f('rot.mov')); assert.deepEqual([r.width, r.height], [360, 640]);
    const g = await app.media(f('a.gif')); assert.equal(g.type, 'video');
    const c = await app.media(f('cover.mp3')); assert.equal(c.type, 'audio');
    const s = await app.media(f('sar.mp4')); assert.deepEqual([s.width, s.height], [768, 576]);
  });
  it('turns JPEGs by their EXIF orientation', async () => {
    const j = readFileSync(f('p.jpg')), t = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex');
    writeFileSync(f('exif.jpg'), Buffer.concat([j.subarray(0, 2), t, j.subarray(2)]));
    const r = await app.media(f('exif.jpg')); assert.deepEqual([r.width, r.height], [200, 300]);
  });
  it('refuses files that cannot be used', async () => {
    writeFileSync(f('t.mp4'), 'hello, this is text\n'.repeat(50)); writeFileSync(f('r.mp3'), Buffer.from(Array.from({ length: 200000 }, (_, i) => (i * 7919 * (i >> 3)) & 255)));
    writeFileSync(f('empty.mp4'), ''); writeFileSync(f('cut.mp4'), readFileSync(f('av.mp4')).subarray(0, 20000)); writeFileSync(f('x.m3u8'), '#EXTM3U\n#EXTINF:1,\n/etc/hosts\n'); writeFileSync(f('cut.png'), readFileSync(f('p.png')).subarray(0, 40));
    for (const n of ['t.mp4', 'r.mp3', 'empty.mp4', 'cut.mp4', 'x.m3u8', 'cut.png']) { const r = await app.upload(f(n)); assert.equal(r.status, 400, n); assert.equal(typeof r.body.error, 'string'); }
  });
  it('uses what is left of a truncated recording', async () => {
    ff('-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=6', '-c:v', 'libx264', '-preset', 'ultrafast', f('l.mkv')); const b = readFileSync(f('l.mkv')); writeFileSync(f('l2.mkv'), b.subarray(0, b.length >> 1));
    const r = await app.media(f('l2.mkv')); assert.ok(r.duration > 1 && r.duration < 5, String(r.duration));
  });
  it('serves ranges', async () => {
    const all = readFileSync(f('av.mp4')), u = `${app.url}/api/media/${av.id}/file`, get = (r: string) => fetch(u, { headers: { range: r } });
    assert.ok(Buffer.from(await (await fetch(u)).arrayBuffer()).equals(all));
    let r = await get('bytes=10-19'); assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), `bytes 10-19/${all.length}`); assert.ok(Buffer.from(await r.arrayBuffer()).equals(all.subarray(10, 20)));
    r = await get('bytes=-5'); assert.ok(Buffer.from(await r.arrayBuffer()).equals(all.subarray(-5))); assert.equal((await get(`bytes=${all.length}-`)).status, 416);
    r = await get(`bytes=5-`); assert.equal((await r.arrayBuffer()).byteLength, all.length - 5);
  });
  it('keeps projects with versions and unknown fields', async () => {
    const p = project({ clips: [clip('c', av.id, 0, 0, 2, { mystery: { a: [1] } })], extra: 'yes' });
    const a = await app.call('POST', '/api/projects', p); assert.equal(a.status, 201); assert.equal(a.body.version, 1); assert.deepEqual({ ...a.body, id: 0, version: 0 }, { ...p, id: 0, version: 0 });
    const path = `/api/projects/${a.body.id}`, both = await Promise.all([1, 2, 3].map((n) => app.call('PUT', path, { ...a.body, name: `N${n}` })));
    assert.deepEqual(both.map((x) => x.status).sort(), [200, 409, 409]); assert.equal((await app.call('GET', path)).body.version, 2);
    assert.equal((await app.call('PUT', path, { ...a.body, version: 2, fps: 0 })).status, 400);
    assert.equal((await app.call('DELETE', `/api/media/${av.id}`)).status, 409);
    assert.equal((await app.call('DELETE', path)).status, 204); assert.equal((await app.call('GET', path)).status, 404);
  });
  it('refuses invalid projects', async () => {
    const T = { id: 't', text: 'a', start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' };
    const bad: any[] = [null, [], {}, project({ width: 641 }), project({ fps: 'x' }), project({ clips: undefined }), project({ clips: [clip('c', 'nope', 0, 0, 1)] }), project({ clips: [clip('c', av.id, 0, 0, 9)] }),
      project({ clips: [clip('c', av.id, 0, 2, 1)] }), project({ clips: [clip('c', av.id, -1, 0, 1)] }), project({ clips: [clip('c', av.id, 0, 0, 1, { volume: 3 })] }), project({ clips: [clip('a', av.id, 0, 0, 2), clip('b', av.id, 1, 0, 2)] }),
      project({ clips: [clip('c', wav.id, 0, 0, 1)] }), project({ audio: [clip('c', png.id, 0, 0, 1)] }), project({ titles: [{ ...T, end: 0 }] }), project({ titles: [{ ...T, color: 'red' }] }), project({ titles: [{ ...T, text: 5 }] })];
    for (const [i, b] of bad.entries()) { const r = await app.call('POST', '/api/projects', b); assert.equal(r.status, 400, `case ${i}`); assert.equal(typeof r.body.error, 'string'); }
    assert.equal((await fetch(app.url + '/api/projects', { method: 'POST', body: '{' })).status, 400);
    for (const p of ['media/x', 'media/x/file', 'projects/x', 'exports/x', 'exports/x/file', 'nothing']) assert.equal((await app.call('GET', `/api/${p}`)).status, 404, p);
  });
  it('exports what the timeline says', async () => {
    const F = 'crop=iw:ih:0:0,'; ff('-f', 'lavfi', '-i', numbered(640, 360, '30', 10), '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '90', '-bf', '2', f('n.mp4')); const n = await app.media(f('n.mp4'));
    const file = await app.render(project({ clips: [clip('a', n.id, 0, 2, 4), clip('b', n.id, 3, 5.5, 8.5), clip('c', png.id, 7, 0, 1), clip('s', n.id, 8, 0, 2, { speed: 2 })], audio: [clip('x', wav.id, 1, 0, 1, { volume: 0.5 })] }));
    const p = probe(file), v = p.streams.find((s: any) => s.codec_type === 'video'), a = p.streams.find((s: any) => s.codec_type === 'audio');
    assert.deepEqual([v.codec_name, v.width, v.height, v.r_frame_rate, v.nb_frames, a.codec_name], ['h264', 640, 360, '30/1', '270', 'aac']); assert.ok(Math.abs(+p.format.duration - 9) < 0.05);
    const q = readNumbers(file, F), near = (i: number, want: number) => assert.ok(Math.abs(q[i] - want) <= 1, `frame ${i} shows ${q[i]}, not ${want}`);
    assert.equal(q.length, 270); for (let i = 0; i < 60; i++) near(i, 60 + i); for (let i = 60; i < 90; i++) assert.equal(q[i], 0); for (let i = 90; i < 180; i++) near(i, 165 + i - 90); for (let i = 241; i < 269; i++) near(i, (i - 240) * 2);
    const s = pcm(file); assert.ok(rms(s, 0, 0.97) < 0.001); assert.ok(rms(s, 1.05, 1.95) > 0.03); assert.ok(rms(s, 2.03, 3) < 0.001);
  });
  it('mixes frame rates, sizes, NTSC and fades', async () => {
    ff('-f', 'lavfi', '-i', numbered(360, 640, '60', 4), '-c:v', 'libx264', '-preset', 'ultrafast', f('p60.mp4')); const n = await app.media(f('p60.mp4'));
    const file = await app.render(project({ width: 320, height: 180, fps: 29.97, clips: [clip('a', n.id, 0, 1, 3, { fadeIn: 0.5 })], titles: [{ id: 't', text: 'Hi', start: 0.5, end: 4, x: 0.5, y: 0.5, size: 0.2, color: '#ff0000' }] }));
    const v = probe(file).streams[0]; assert.equal(v.r_frame_rate, '30000/1001'); assert.equal(v.nb_frames, '120');
  });
  it('cancels', async () => {
    const p = (await app.call('POST', '/api/projects', project({ width: 1920, height: 1080, titles: [{ id: 't', text: 'Long', start: 0, end: 300, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' }] }))).body;
    const e = (await app.call('POST', `/api/projects/${p.id}/exports`)).body; assert.equal(e.projectId, p.id); assert.equal((await app.call('GET', `/api/exports/${e.id}/file`)).status, 409);
    await new Promise((r) => setTimeout(r, 400)); const c = await app.call('DELETE', `/api/exports/${e.id}`); assert.equal(c.status, 200); assert.equal(c.body.status, 'cancelled'); assert.equal((await app.call('DELETE', `/api/exports/${e.id}`)).status, 409);
  });
  it('exports the snapshot although everything is deleted', async () => {
    const m = await app.media(f('av.mp4')), p = (await app.call('POST', '/api/projects', project({ clips: [clip('c', m.id, 0, 0, 3)] }))).body, e = (await app.call('POST', `/api/projects/${p.id}/exports`)).body;
    assert.equal((await app.call('DELETE', `/api/projects/${p.id}`)).status, 204); assert.equal((await app.call('DELETE', `/api/media/${m.id}`)).status, 204); assert.equal((await app.call('GET', `/api/media/${m.id}`)).status, 404);
    assert.equal(probe(await app.wait(e.id)).streams[0].nb_frames, '90');
  });
});

describe('Crashes', () => {
  it('finishes exports after being killed', async () => {
    const app = await new App().start();
    ff('-f', 'lavfi', '-i', numbered(1280, 720, '30', 20), '-f', 'lavfi', '-i', 'sine=300:d=20', '-c:v', 'libx264', '-preset', 'ultrafast', f('k.mp4')); const m = await app.media(f('k.mp4'));
    const p = (await app.call('POST', '/api/projects', project({ width: 1920, height: 1080, clips: [clip('c', m.id, 0, 0, 20)], titles: [{ id: 't', text: 'x', start: 0, end: 20, x: 0.05, y: 0.05, size: 0.02, color: '#fff' }] }))).body;
    const ids = await Promise.all([0, 1].map(async () => (await app.call('POST', `/api/projects/${p.id}/exports`)).body.id)); let at = 0;
    for (let i = 0; i < 200 && at < 0.3; i++) { at = (await app.call('GET', `/api/exports/${ids[0]}`)).body.progress; await new Promise((r) => setTimeout(r, 40)); }
    assert.ok(at >= 0.3 && at < 1, `at ${at}`); await app.stop('SIGKILL'); await app.start();
    assert.equal((await app.call('GET', '/api/media')).body.media.length, 1); const s = (await app.call('GET', `/api/exports/${ids[0]}`)).body; assert.ok(s.progress >= at, `${s.progress} < ${at}`);
    for (const id of ids) { const q = readNumbers(await app.wait(id)); assert.equal(q.length, 600); for (let i = 0; i < 600; i++) assert.ok(Math.abs(q[i] - i) <= 1, `frame ${i} shows ${q[i]}`); }
    await app.end();
  });
});
