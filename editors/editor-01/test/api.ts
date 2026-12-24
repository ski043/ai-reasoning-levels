import { rmSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { TMP, client, clip, done, fixtures, ok, pixels, probe, project, rms, sleep, sound, startServer } from './lib.ts';

// Two independent parts that can run side by side: "rules" and "crash". Without an argument both run.
const part = process.argv[2] || 'all', RULES = part !== 'crash', CRASH = part !== 'rules';
const DATA = join(TMP, 'api data ' + part); rmSync(DATA, { recursive: true, force: true });
await fixtures();
let srv = await startServer(DATA); let { call, upload, exportNow, file } = client(srv.url);
const eq = (a: any, b: any, w: string) => ok(JSON.stringify(a) === JSON.stringify(b), w, `${JSON.stringify(a)} != ${JSON.stringify(b)}`);
const near = (a: number, b: number, d: number, w: string) => ok(Math.abs(a - b) <= d, w, `${a} vs ${b}`);

// ---- media
const names = !RULES ? ['count30.mp4', 'bars.mp4'] : ['count30.mp4', 'count25.mkv', 'bars.mp4', 'portrait.mp4', 'red.mp4', 'hdr.mov', 'anam.mp4', 'tone.mp3', 'tone.wav', 'blue.png', 'photo.jpg', 'anim.gif', 'voice.webm'];
const up = await Promise.all(names.map((n) => upload(n))), m: Record<string, any> = Object.fromEntries(names.map((n, i) => [n, up[i].j]));
up.forEach((r, i) => ok(r.s === 201, 'upload ' + names[i], r.j));
if (RULES) {
eq(Object.keys(m['bars.mp4']), ['id', 'name', 'type', 'duration', 'width', 'height', 'hasAudio'], 'media shape');
eq([m['portrait.mp4'].width, m['portrait.mp4'].height], [720, 1280], 'rotated size');
eq([m['photo.jpg'].type, m['photo.jpg'].width, m['photo.jpg'].height, m['photo.jpg'].duration], ['image', 200, 400, null], 'EXIF rotation');
eq([m['anam.mp4'].width, m['anam.mp4'].height], [1047, 576], 'pixel aspect'); eq(m['red.mp4'].hasAudio, false, 'no sound');
eq([m['tone.mp3'].type, m['tone.mp3'].width], ['audio', null], 'audio'); near(m['tone.mp3'].duration, 5, 0.06, 'mp3 length'); near(m['voice.webm'].duration, 3, 0.05, 'webm without a length'); eq(m['anim.gif'].type, 'video', 'animated gif');
for (const f of ['cut.mp4', 'junk.mp4', 'notes.txt', 'evil.m3u8', 'empty.mp4']) { const r = await upload(f, 'x.mp4'); ok(r.s === 400 && r.j.error, 'reject ' + f, r); }
const list = (await call('GET', '/api/media')).j.media; ok(list.length === names.length, 'list'); 
const fr = await fetch(`${srv.url}/api/media/${m['bars.mp4'].id}/file`, { headers: { range: 'bytes=10-19' } }); eq([fr.status, (await fr.arrayBuffer()).byteLength, fr.headers.get('content-range')?.startsWith('bytes 10-19/')], [206, 10, true], 'range');
eq((await fetch(`${srv.url}/api/media/${m['bars.mp4'].id}/file`, { headers: { range: 'bytes=999999999-' } })).status, 416, 'range outside');
eq((await call('GET', '/api/media/nope/file')).s, 404, '404 media'); eq((await call('DELETE', '/api/media/nope')).s, 404, '404 delete');

}
// ---- projects
const C = m['count30.mp4'].id, base = project({ extra: { a: [1] }, clips: [clip('c1', C, 0, 1, 3, { note: 'hi' })] });
const p1 = await call('POST', '/api/projects', base); eq([p1.s, p1.j.version, p1.j.extra, p1.j.clips[0].note], [201, 1, { a: [1] }, 'hi'], 'create keeps extra fields');
eq((await call('DELETE', '/api/media/' + C)).s, 409, 'media in use');
const p2 = await call('PUT', '/api/projects/' + p1.j.id, { ...p1.j, name: 'B' }); eq([p2.s, p2.j.version, p2.j.name], [200, 2, 'B'], 'put');
eq([(await call('PUT', '/api/projects/' + p1.j.id, { ...p1.j, name: 'C' })).s, (await call('GET', '/api/projects/' + p1.j.id)).j.name], [409, 'B'], 'stale put');
if (RULES) {
const race = await Promise.all(Array.from({ length: 8 }, (_, i) => call('PUT', '/api/projects/' + p1.j.id, { ...p2.j, name: 'r' + i }))); eq(race.filter((r) => r.s === 200).length, 1, 'one winner'); 
const badOnes: [string, any][] = [
  ['media', { clips: [clip('a', 'nope', 0, 0, 1)] }], ['outside', { clips: [clip('a', C, 0, 0, 60)] }], ['overlap', { clips: [clip('a', C, 0, 0, 2), clip('b', C, 1, 0, 2)] }], ['reversed', { clips: [clip('a', C, 0, 2, 1)] }],
  ['negative', { clips: [clip('a', C, -1, 0, 1)] }], ['volume', { clips: [clip('a', C, 0, 0, 1, { volume: 3 })] }], ['audio in clips', { clips: [clip('a', m['tone.mp3'].id, 0, 0, 1)] }], ['silent audio', { audio: [clip('a', m['red.mp4'].id, 0, 0, 1)] }],
  ['title', { titles: [{ id: 't', text: 'x', start: 2, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }] }], ['fps', { fps: 0 }], ['width', { width: -5 }], ['clips', { clips: null }], ['image in', { clips: [clip('a', m['blue.png'].id, 0, 1, 2)] }], ['overlay media', { overlays: [clip('a', 'nope', 0, 0, 1)] }]];
for (const [w, o] of badOnes) { const r = await call('POST', '/api/projects', project(o)); ok(r.s === 400 && r.j.error, 'invalid ' + w, r); }
eq((await fetch(srv.url + '/api/projects', { method: 'POST', body: '{oops' })).status, 400, 'bad json'); { const { name: _n, ...noName } = project(); eq((await call('POST', '/api/projects', noName)).s, 400, 'missing field'); }
eq((await call('GET', '/api/projects/x')).s, 404, '404 project'); eq((await call('GET', '/api/exports/x')).s, 404, '404 export'); eq((await call('POST', '/api/projects/x/exports')).s, 404, '404 export of nothing');

}
// ---- exports: exact frames, gaps, fit, fades, sound
const grey = (v: number[]) => Math.round((v[1] - 16) / 5); // back to the frame number written in the picture
const make = async (o: any, name: string, opt?: any) => { const p = await call('POST', '/api/projects', project(o)); ok(p.s === 201, name + ' project', p.j); const e = await exportNow(p.j.id, opt); ok(e.status === 'done' && e.progress === 1, name + ' export', e); return file(e.id, name + '.mp4'); };
if (RULES) await Promise.all([
  (async () => {
    const f = await make({ clips: [clip('a', C, 0, 1, 2), clip('b', C, 1.5, 0, 1), clip('d', m['count25.mkv'].id, 2.5, 0.4, 1.4)], audio: [clip('s', m['tone.wav'].id, 3, 0, 1, { volume: 0.5 })] }, 'cuts');
    const px = (await pixels(f)).map(grey); eq(px.length, 120, 'frame count');
    ok(px.slice(0, 30).every((v, n) => v === (30 + n) % 40), 'first clip exact', px.slice(0, 30)); ok(px.slice(30, 45).every((v) => v <= 0), 'gap is black', px.slice(30, 45));
    ok(px.slice(45, 75).every((v, n) => v === n), 'second clip exact', px.slice(45, 75)); ok(px.slice(75, 105).every((v, n) => v === Math.floor(10 + (n * 25) / 30 + 0.06) % 40), '25 to 30 fps', px.slice(75, 105)); ok(px.slice(105).every((v) => v <= 0), 'end is black');
    const s = await sound(f); near(s.length / 48000, 4, 0.03, 'sound length'); ok(rms(s, 0.05, 0.95) > 0.05, 'sound in clip'); ok(rms(s, 1.03, 1.47) < 0.002, 'gap silent', rms(s, 1.03, 1.47)); ok(rms(s, 2.6, 2.95) < 0.002, 'silent clip'); near(rms(s, 3.1, 3.9), 0.125 * 4 * 0.707 * 0.5, 0.01, 'volume');
    let k = Math.round(2.9 * 48000); while (Math.abs(s[k]) < 0.05) k++; near(k / 48000, 3, 0.005, 'sound starts in place');
    const i = await probe(f, ['-show_streams', '-show_format']); const v = i.streams[0], a = i.streams[1]; eq([v.codec_name, v.width, v.height, v.r_frame_rate, v.avg_frame_rate, a.codec_name, v.pix_fmt, v.color_space], ['h264', 640, 360, '30/1', '30/1', 'aac', 'yuv420p', 'bt709'], 'streams'); near(Number(i.format.duration), 4, 0.04, 'length');
    const pk = (await probe(f, ['-select_streams', 'v', '-show_entries', 'packet=pts_time'])).packets.map((x: any) => +x.pts_time).sort((x: number, y: number) => x - y); ok(pk.every((t: number, n: number) => Math.abs(t - n / 30) < 1e-3), 'even timestamps', pk.slice(0, 5));
  })(),
  (async () => {
    const f = await make({ clips: [clip('p', m['blue.png'].id, 0, 0, 2, { fadeIn: 1, fadeOut: 0.5 })], titles: [{ id: 't', text: 'HHHH', start: 0.5, end: 1.5, x: 0.5, y: 0.5, size: 0.2, color: '#ff0000' }] }, 'fade');
    const c = await pixels(f, 0.5, 0.15), side = await pixels(f, 0.1, 0.5), mid = await pixels(f, 0.43, 0.5); near(c[15][2], 127, 5, 'fade in half'); near(c[52][2], 136, 6, 'fade out half'); near(c[35][2], 254, 4, 'full'); ok(side[35][2] < 4, 'letterbox black');
    const red = mid.map((q) => q[0] > 100); eq([red.indexOf(true), red.lastIndexOf(true)], [15, 44], 'title times');
  })(),
  (async () => {
    const f = await make({ fps: 29.97, clips: [clip('a', m['portrait.mp4'].id, 0, 0.5, 2.5, { speed: 2 }), clip('b', m['hdr.mov'].id, 1, 0, 1, { transition: { type: 'dissolve', duration: 0.5 } }), clip('d', m['red.mp4'].id, 2, 3, 4)], overlays: [clip('o', m['anim.gif'].id, 0.2, 0, 1, { track: 1, scale: 0.4, x: 0.8, y: 0.2 })],
      captions: [{ id: 'k', start: 0, end: 1, text: 'one two three' }], graphics: [{ id: 'g', kind: 'pixelate', start: 1, end: 2, x: 0.3, y: 0.3, w: 0.2, h: 0.2 }] }, 'mixed', { height: 480 });
    const i = await probe(f, ['-show_streams']); eq([i.streams[0].width, i.streams[0].height, i.streams[0].r_frame_rate, i.streams[0].nb_frames], [854, 480, '30000/1001', '90'], 'ntsc rate and size');
  })(),
  (async () => { const f = await make({ fps: 24, audio: [clip('s', C, 0.5, 1, 2)] }, 'audio only'); const s = await sound(f); ok(rms(s, 0, 0.45) < 0.002 && rms(s, 0.6, 1.4) > 0.05, 'sound of a video'); eq((await pixels(f)).length, 36, 'black video'); })(),
]);

// ---- snapshot, cancel, crash
if (CRASH) {
const long = project({ width: 1920, height: 1080, clips: Array.from({ length: 4 }, (_, i) => clip('c' + i, m['bars.mp4'].id, i * 8, 0, 8, { color: { exposure: 0.1 } })) });
const lp = (await call('POST', '/api/projects', long)).j, x1 = await call('POST', `/api/projects/${lp.id}/exports`); eq([x1.s, x1.j.progress, x1.j.error], [202, 0, null], 'export starts'); eq((await call('GET', `/api/exports/${x1.j.id}/file`)).s, 409, 'not ready');
const x2 = (await call('POST', `/api/projects/${lp.id}/exports`)).j; const can = await call('DELETE', '/api/exports/' + x2.id); eq([can.s, can.j.status], [200, 'cancelled'], 'cancel'); eq((await call('DELETE', '/api/exports/' + x2.id)).s, 409, 'cancel twice');
eq([(await call('DELETE', '/api/projects/' + lp.id)).s, (await call('DELETE', '/api/media/' + m['bars.mp4'].id)).s, (await call('GET', '/api/projects/' + lp.id)).s], [204, 204, 404], 'delete during export');
let pr = 0; while (pr < 0.3) { const x = (await call('GET', '/api/exports/' + x1.j.id)).j; if (x.status === 'done' || x.status === 'failed') break; pr = x.progress; await sleep(50); }
await srv.stop('SIGKILL'); srv = await startServer(DATA, srv.port); ({ call, upload, exportNow, file } = client(srv.url));
const after = (await call('GET', '/api/exports/' + x1.j.id)).j; ok(after.progress >= pr && after.status !== 'failed', 'progress survives a crash', [pr, after]);
let x; do { await sleep(100); x = (await call('GET', '/api/exports/' + x1.j.id)).j; ok(x.progress >= pr, 'never goes down'); pr = x.progress; } while (x.status === 'running' || x.status === 'queued');
eq(x.status, 'done', 'finishes after a crash'); eq((await probe(await file(x1.j.id, 'crash.mp4'), ['-show_streams'])).streams[0].nb_frames, '960', 'complete'); eq((await call('GET', '/api/media')).j.media.length, names.length - 1, 'media kept');
await sleep(200); ok(!existsSync(join(DATA, 'media', m['bars.mp4'].id)), 'files of deleted media are cleaned up'); eq(readdirSync(join(DATA, 'exports', x1.j.id)), ['video.mp4'], 'pieces are cleaned up');
}
eq((await call('GET', '/api/projects')).j.projects[0].id, p1.j.id, 'oldest first');
await srv.stop(); done('api ' + part);
