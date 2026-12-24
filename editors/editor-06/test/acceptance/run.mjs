// Black-box check of SPEC.md: starts ./start.sh, talks only HTTP, and measures the exported files.
// node test/acceptance/run.mjs [name-filter]
import { execFile, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { promisify } from 'node:util';
import { dir, fixtures } from '../fixtures.mjs';

const exec = promisify(execFile);
fixtures();
const OUT = 'test/.out/acceptance/';
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
const filter = process.argv[2];

const freePort = () => new Promise((r) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); });
class App {
  constructor(data) { this.data = data; }
  async start() {
    this.port ??= await freePort(); this.base = `http://127.0.0.1:${this.port}`;
    this.proc = spawn('./start.sh', { env: { ...process.env, PORT: String(this.port), DATA_DIR: this.data }, stdio: ['ignore', 'ignore', 'inherit'] });
    this.exited = new Promise((r) => this.proc.once('exit', r));
    for (let i = 0; i < 100; i++) { try { if ((await fetch(this.base + '/api/media')).ok) return this; } catch {} await sleep(100); }
    throw new Error('server did not start');
  }
  async stop(sig = 'SIGTERM') { this.proc.kill(sig); await this.exited; }
  async call(method, path, body, raw) {
    const r = await fetch(this.base + path, { method, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)), headers: raw ? {} : { 'content-type': 'application/json' } });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    if ([400, 404, 409].includes(r.status) && typeof json?.error !== 'string') throw new Error(`${method} ${path}: ${r.status} without error text: ${text.slice(0, 200)}`);
    return { status: r.status, json, headers: r.headers };
  }
  async upload(name) { const r = await this.call('POST', `/api/media?name=${encodeURIComponent(name)}`, undefined, readFileSync(dir + name)); eq(r.status, 201, `upload ${name} ${JSON.stringify(r.json)}`); return r.json; }
  async project(p) { const r = await this.call('POST', '/api/projects', { name: 'Test', width: 1280, height: 720, fps: 30, clips: [], audio: [], titles: [], ...p }); eq(r.status, 201, JSON.stringify(r.json)); return r.json; }
  async startExport(id, body) { const r = await this.call('POST', `/api/projects/${id}/exports`, body); eq(r.status, 202, JSON.stringify(r.json)); return r.json; }
  async wait(id, seen = []) {
    for (;;) { const { json } = await this.call('GET', `/api/exports/${id}`); ok(json.progress >= (seen.at(-1) ?? 0), `progress went down: ${seen.at(-1)} -> ${json.progress}`); seen.push(json.progress); if (!['queued', 'running'].includes(json.status)) return json; await sleep(60); }
  }
  async export(p, label) {
    const proj = p.id ? p : await this.project(p); const job = await this.wait((await this.startExport(proj.id)).id);
    eq(job.status, 'done', job.error); eq(job.progress, 1, 'progress at end');
    return this.fetchFile(job.id, label ?? proj.id);
  }
  async fetchFile(id, label) { const r = await fetch(`${this.base}/api/exports/${id}/file`); eq(r.status, 200, 'export file'); const f = `${OUT}${label}.mp4`; writeFileSync(f, Buffer.from(await r.arrayBuffer())); return f; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const eq = (a, b, m = '') => { if (a !== b) throw new Error(`${m}: expected ${b}, got ${a}`); };
const ok = (c, m) => { if (!c) throw new Error(m); };
const near = (a, b, tol, m = '') => { if (!(Math.abs(a - b) <= tol)) throw new Error(`${m}: expected ${b} ±${tol}, got ${a}`); };

async function info(f) { return JSON.parse((await exec('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', f], { maxBuffer: 1e8 })).stdout); }
async function frames(f, w = 320, h = 180) { const { stdout } = await exec('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v', '-vf', `scale=${w}:${h}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { encoding: 'buffer', maxBuffer: 2 ** 31 - 1 }); const s = w * h * 3; return { w, h, n: stdout.length / s, at: (i) => stdout.subarray(i * s, i * s + s) }; }
const px = (fr, i, x, y) => { const o = (Math.floor(y * fr.h) * fr.w + Math.floor(x * fr.w)) * 3; return [...fr.at(i).subarray(o, o + 3)]; };
const code = (fr, i) => { let n = 0; for (let b = 0; b < 16; b++) if (px(fr, i, (b + 0.5) / 16, 0.75)[0] > 128) n |= 1 << b; return n; };
const lum = (fr, i) => { let s = 0; const b = fr.at(i); for (let k = 0; k < b.length; k += 7) s += b[k]; return s / (b.length / 7); };
/** Left channel as it is: ffmpeg's own downmix to mono in float adds 3 dB. */
async function sound(f) { const { stdout } = await exec('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:a', '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 2 ** 31 - 1 }); return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length)); }
const rms = (s, a, b) => { let t = 0; const i0 = Math.round(a * 48000), i1 = Math.min(s.length, Math.round(b * 48000)); for (let i = i0; i < i1; i++) t += s[i] * s[i]; return Math.sqrt(t / Math.max(1, i1 - i0)); };
/** Amplitude of one frequency. */
const tone = (s, f, a, b) => { let re = 0, im = 0; const i0 = Math.round(a * 48000), i1 = Math.round(b * 48000); for (let i = i0; i < i1; i++) { const w = (2 * Math.PI * f * i) / 48000; re += s[i] * Math.cos(w); im += s[i] * Math.sin(w); } return (2 * Math.hypot(re, im)) / (i1 - i0); };
/** First moment after `from` where the level crosses `level`. */
const onset = (s, from, level) => { for (let i = Math.round(from * 48000); i < s.length; i++) if (Math.abs(s[i]) > level) return i / 48000; return Infinity; };
const clip = (id, m, start, a, b, x = {}) => ({ id, mediaId: m.id, start, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0, ...x });
const title = (id, text, start, end, x = {}) => ({ id, text, start, end, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', ...x });

const cases = {
  async 'media list and metadata'(a) {
    const names = ['phone-portrait.mov', 'silent.mp4', 'song.mp3', 'exif6.jpg', 'logo.png', 'small25.mp4']; const got = [];
    for (const n of names) got.push(await a.upload(n));
    eq(JSON.stringify([got[0].type, got[0].width, got[0].height, got[0].hasAudio]), JSON.stringify(['video', 1080, 1920, true])); near(got[0].duration, 6, 0.1);
    eq(got[1].hasAudio, false); eq(JSON.stringify([got[2].type, got[2].width, got[2].height]), '["audio",null,null]');
    eq(JSON.stringify([got[3].type, got[3].duration, got[3].width, got[3].height, got[3].hasAudio]), '["image",null,1000,1600,false]');
    const { json } = await a.call('GET', '/api/media'); const order = json.media.map((m) => m.id).filter((i) => got.some((g) => g.id === i)); eq(order.join(), got.map((g) => g.id).join(), 'oldest first');
    const f = await fetch(`${a.base}/api/media/${got[4].id}/file`, { headers: { range: 'bytes=10-19' } }); eq(f.status, 206); eq(Buffer.from(await f.arrayBuffer()).toString('hex'), readFileSync(dir + 'logo.png').subarray(10, 20).toString('hex'));
    for (const n of ['garbage.mp4', 'garbage.mp3', 'notes.txt', 'empty.mp4', 'no-index.mp4']) eq((await a.call('POST', `/api/media?name=${n}`, undefined, readFileSync(dir + n))).status, 400, n);
    eq((await a.call('GET', '/api/media/nope/file')).status, 404); eq((await a.call('DELETE', '/api/media/nope')).status, 404);
    const p = await a.project({ clips: [clip('c', got[1], 0, 0, 1)] }); eq((await a.call('DELETE', `/api/media/${got[1].id}`)).status, 409); eq((await a.call('DELETE', `/api/projects/${p.id}`)).status, 204); eq((await a.call('DELETE', `/api/media/${got[1].id}`)).status, 204); eq((await a.call('GET', `/api/media/${got[1].id}/file`)).status, 404);
  },
  async 'project rules'(a) {
    const m = await a.upload('silent.mp4'), s = await a.upload('mono.wav'), im = await a.upload('photo.jpg');
    const extra = { overlays: [], custom: { deep: [1, { a: null }] } }; const p = await a.project({ ...extra, clips: [clip('c1', m, 0, 0, 2, { future: 'x' })] });
    eq(p.version, 1); eq(JSON.stringify(p.custom), JSON.stringify(extra.custom)); eq(p.clips[0].future, 'x');
    const put = await a.call('PUT', `/api/projects/${p.id}`, { ...p, name: 'Two' }); eq(put.status, 200); eq(put.json.version, 2); eq((await a.call('PUT', `/api/projects/${p.id}`, { ...p, name: 'Old' })).status, 409); eq((await a.call('GET', `/api/projects/${p.id}`)).json.name, 'Two');
    const race = await Promise.all(Array.from({ length: 12 }, (_, i) => a.call('PUT', `/api/projects/${p.id}`, { ...p, version: 2, name: `r${i}` }))); eq(race.filter((r) => r.status === 200).length, 1, 'one winner'); eq(race.filter((r) => r.status === 409).length, 11);
    const base = { name: 'x', width: 1280, height: 720, fps: 30, clips: [], audio: [], titles: [] };
    const bad = { 'missing media': { clips: [clip('c', { id: 'nope' }, 0, 0, 1)] }, 'past the end': { clips: [clip('c', m, 0, 0, 9)] }, 'negative in': { clips: [clip('c', m, 0, -1, 1)] }, 'out before in': { clips: [clip('c', m, 0, 2, 1)] }, overlap: { clips: [clip('c', m, 0, 0, 2), clip('d', m, 1, 0, 2)] }, 'sound as clip': { clips: [clip('c', s, 0, 0, 1)] }, 'image as sound': { audio: [clip('c', im, 0, 0, 1)] }, 'loud': { clips: [clip('c', m, 0, 0, 1, { volume: 3 })] }, 'negative start': { clips: [clip('c', m, -1, 0, 1)] }, 'no width': { width: undefined }, 'text width': { width: '1280' }, 'zero fps': { fps: 0 }, 'clips missing': { clips: undefined }, 'title backwards': { titles: [title('t', 'x', 3, 1)] }, 'title without text': { titles: [{ ...title('t', 'x', 0, 1), text: undefined }] }, 'bad colour': { titles: [title('t', 'x', 0, 1, { color: 'zzz' })] } };
    for (const [k, v] of Object.entries(bad)) { eq((await a.call('POST', '/api/projects', { ...base, ...v })).status, 400, `POST ${k}`); const cur = (await a.call('GET', `/api/projects/${p.id}`)).json; eq((await a.call('PUT', `/api/projects/${p.id}`, { ...cur, ...v })).status, 400, `PUT ${k}`); eq((await a.call('GET', `/api/projects/${p.id}`)).json.version, cur.version, 'unchanged'); }
    eq((await a.call('POST', '/api/projects', undefined, '{oops')).status, 400); eq((await a.call('POST', '/api/projects', [])).status, 400);
    for (const [me, pa] of [['GET', '/api/projects/nope'], ['PUT', '/api/projects/nope'], ['DELETE', '/api/projects/nope'], ['POST', '/api/projects/nope/exports'], ['GET', '/api/exports/nope'], ['GET', '/api/exports/nope/file'], ['DELETE', '/api/exports/nope']]) eq((await a.call(me, pa, me === 'PUT' ? { ...p } : undefined)).status, 404, me + pa);
    eq((await a.call('POST', '/api/projects', { ...base, clips: [clip('i', im, 0, 0, 500)] })).status, 201, 'long image');
  },
  async 'cuts, gap, image, title and sound land on their frames'(a) {
    const [l, s, im, t] = await Promise.all(['landscape.mp4', 'small25.mp4', 'photo.jpg', 'tone.wav'].map((n) => a.upload(n)));
    const f = await a.export({ clips: [clip('c1', l, 0, 2.5, 6), clip('c2', s, 3.5, 1, 3), clip('c3', im, 6.5, 0, 2)], audio: [clip('a1', t, 9, 0, 1.5, { volume: 0.8 })], titles: [title('t1', 'HELLO', 5.7, 6.2, { y: 0.5, size: 0.3 })] }, 'cuts');
    const i = await info(f); const v = i.streams.find((x) => x.codec_type === 'video'), au = i.streams.find((x) => x.codec_type === 'audio');
    eq(v.codec_name, 'h264'); eq(au.codec_name, 'aac'); eq(v.width, 1280); eq(v.height, 720); eq(v.avg_frame_rate, '30/1'); eq(v.pix_fmt, 'yuv420p'); near(Number(v.nb_read_frames), 315, 1, 'frame count'); near(Number(i.format.duration), 10.5, 0.05);
    const fr = await frames(f);
    for (let n = 0; n < 105; n++) near(code(fr, n), 75 + n, 0, `clip 1 frame ${n}`);
    for (let n = 105; n < 165; n++) near(code(fr, n), 25 + Math.floor(((n - 105) / 30) * 25 + 0.01), 1, `clip 2 frame ${n}`);
    ok(lum(fr, 168) < 3, 'gap is black'); ok(lum(fr, 194) < 3, 'gap is black at its end'); ok(lum(fr, 196) > 30, 'image is there'); ok(lum(fr, 253) > 30, 'image stays'); ok(lum(fr, 256) < 3, 'black after image');
    ok(lum(fr, 170) < 3, 'before title'); ok(lum(fr, 172) > 4 === true || lum(fr, 173) > 4, 'title appears'); ok(lum(fr, 188) < 3, 'title gone');
    // These files were made with ffmpeg's mono-to-stereo step, which stores 0.25 as 0.177.
    const L = 0.25 * Math.SQRT1_2; const snd = await sound(f); near(tone(snd, 440, 0.5, 3), L, 0.01, 'sound of clip 1'); near(tone(snd, 660, 4, 5), L, 0.01, 'sound of clip 2'); ok(rms(snd, 5.6, 8.9) < 0.002, 'silence in gap and image'); near(onset(snd, 8, 0.05), 9, 1 / 30, 'sound start'); near(tone(snd, 440, 9.2, 10.2), L * 0.8, 0.01, 'audio volume');
  },
  async 'fades, volume and overlapping sounds'(a) {
    const [r, b, m, t] = await Promise.all(['red.mp4', 'blue.mp4', 'mono.wav', 'song.mp3'].map((n) => a.upload(n)));
    const f = await a.export({ clips: [clip('c1', r, 0, 0, 4, { fadeIn: 1, fadeOut: 2, volume: 2 }), clip('c2', b, 4, 1, 3, { volume: 0 })], audio: [clip('a1', m, 4, 0, 2, { volume: 0.5 }), clip('a2', t, 4.5, 3, 4.5, { volume: 1 }), clip('a3', r, 6, 0, 2, { volume: 1, fadeOut: 1 })] }, 'fades');
    const fr = await frames(f, 32, 18); const red = (n) => px(fr, n, 0.5, 0.5)[0]; const full = red(45);
    ok(full > 200, 'red'); near(red(15) / full, 0.5, 0.06, 'half faded in'); near(red(90) / full, 0.5, 0.06, 'half faded out'); ok(red(0) < 20, 'starts black'); ok(red(119) < 20, 'ends black'); const bl = px(fr, 122, 0.5, 0.5); ok(bl[2] > 180 && bl[0] < 60, 'blue at the cut'); ok(lum(fr, 200) < 3, 'black under sound only');
    const s = await sound(f); near(tone(s, 300, 1.2, 1.9), 0.5, 0.03, 'volume 2'); near(tone(s, 300, 0.45, 0.55), 0.25, 0.04, 'fade in'); near(tone(s, 300, 2.95, 3.05), 0.25, 0.04, 'fade out'); near(tone(s, 440, 5, 5.9), 0.25, 0.02, 'half volume'); near(tone(s, 220, 5, 5.9), 0.25, 0.02, 'overlap adds'); ok(tone(s, 900, 4.1, 5.9) < 0.003, 'muted clip'); near(tone(s, 300, 6.1, 6.9), 0.25, 0.02, 'sound of a video'); near(tone(s, 300, 7.45, 7.55), 0.125, 0.03, 'its fade');
  },
  async 'fitting, rotation and title placement'(a) {
    const [p, s] = await Promise.all(['phone-portrait.mov', 'old.avi'].map((n) => a.upload(n)));
    const f = await a.export({ width: 1920, height: 1080, clips: [clip('c1', p, 0, 0, 1), clip('c2', s, 1, 0, 1)], titles: [title('t', 'HOH', 2, 3, { x: 0.3, y: 0.8, size: 0.2, color: '#00ff00' })] }, 'fit');
    const fr = await frames(f, 480, 270); const edge = (n, y = 0.5) => { let l = -1, r = -1; for (let x = 0; x < 480; x++) { const c = px(fr, n, (x + 0.5) / 480, y); if (Math.max(...c) > 40) { if (l < 0) l = x; r = x; } } return [l / 480, (r + 1) / 480]; };
    const [l1, r1] = edge(10, 0.3); near(l1, 0.5 - 0.31640625 / 2, 0.01, 'portrait left'); near(r1, 0.5 + 0.31640625 / 2, 0.01, 'portrait right');
    const [l2, r2] = edge(45, 0.8);  // the test picture has a black bar at the left edge further up
    near(l2, 0.5 - (720 / 576 / (16 / 9)) / 2, 0.02, '5:4 left'); near(r2, 0.5 + (720 / 576 / (16 / 9)) / 2, 0.02, '5:4 right');
    let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1; for (let y = 0; y < 270; y++) for (let x = 0; x < 480; x++) { const c = px(fr, 75, (x + 0.5) / 480, (y + 0.5) / 270); if (c[1] > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    near((x0 + x1 + 1) / 960, 0.3, 0.006, 'title x'); near((y0 + y1 + 1) / 540, 0.8, 0.01, 'title y'); ok((y1 - y0) / 270 > 0.12 && (y1 - y0) / 270 < 0.21, `title height ${(y1 - y0) / 270}`);
  },
  async 'other sizes and frame rates'(a) {
    const l = await a.upload('landscape.mp4'), c = await a.upload('film23976.mov');
    await Promise.all([[1080, 1920, 25, '25/1'], [640, 640, 60, '60/1'], [1920, 1080, 29.97, '30000/1001'], [854, 480, 23.976, '24000/1001'], [1280, 720, 50, '50/1']].map(async ([w, h, fps, str]) => {
      const f = await a.export({ width: w, height: h, fps, clips: [clip('c1', l, 0, 1, 3), clip('c2', c, 2, 0, 2)] }, `size-${w}x${h}`); const i = await info(f); const v = i.streams.find((x) => x.codec_type === 'video');
      eq(`${v.width}x${v.height}`, `${w}x${h}`); eq(v.avg_frame_rate, str); near(Number(v.nb_read_frames), 4 * fps, 1, 'frames'); near(Number(i.format.duration), 4, 0.06);
      if (w > h) { const fr = await frames(f); const R = eval(str.replace('/', '/')); for (const n of [0, 10, Math.round(1.5 * fps)]) near(code(fr, n), 30 + Math.floor((n / R) * 30 + 0.02), 1, `${fps} fps frame ${n}`); const cut = Math.round(2 * R); near(code(fr, cut + 2), 0, 4, 'after the cut'); near(code(fr, cut - 1), 30 + 59, 1.5, 'before the cut'); }
    }));
  },
  async 'export uses the project as it was, whatever happens later'(a) {
    const m = await a.upload('landscape.mp4'), s = await a.upload('beat.wav'); const p = await a.project({ width: 1920, height: 1080, clips: [clip('c1', m, 0, 0, 12)], audio: [clip('a', s, 0, 0, 12)] });
    const j = await a.startExport(p.id); eq(j.projectId, p.id); eq(j.error, null); ok(['queued', 'running'].includes(j.status), j.status); eq((await a.call('GET', `/api/exports/${j.id}/file`)).status, 409, 'file before done');
    eq((await a.call('PUT', `/api/projects/${p.id}`, { ...p, clips: [], audio: [] })).status, 200); eq((await a.call('DELETE', `/api/media/${m.id}`)).status, 204); eq((await a.call('DELETE', `/api/media/${s.id}`)).status, 204); eq((await a.call('DELETE', `/api/projects/${p.id}`)).status, 204);
    const d = await a.wait(j.id); eq(d.status, 'done', d.error); const f = await a.fetchFile(j.id, 'snapshot'); const fr = await frames(f); near(fr.n, 360, 1); for (const n of [0, 100, 359]) eq(code(fr, n), n, 'frame'); eq((await a.call('DELETE', `/api/exports/${j.id}`)).status, 409, 'cancel after end');
  },
  async 'cancel'(a) {
    const m = await a.upload('hlg4k.mov'); const p = await a.project({ width: 3840, height: 2160, clips: [0, 1, 2, 3, 4].map((i) => clip('c' + i, m, i * 4, 0, 4)) }); const j = await a.startExport(p.id); await sleep(400);
    const c = await a.call('DELETE', `/api/exports/${j.id}`); eq(c.status, 200); eq(c.json.status, 'cancelled'); eq((await a.call('DELETE', `/api/exports/${j.id}`)).status, 409); eq((await a.call('GET', `/api/exports/${j.id}/file`)).status, 409); await sleep(500); eq((await a.call('GET', `/api/exports/${j.id}`)).json.status, 'cancelled');
  },
  async 'many exports at once'(a) {
    const ms = await Promise.all(['landscape.mp4', 'sixty.mp4', 'web.webm', 'vfr.mp4', 'surround.mkv', 'camera.ts'].map((n) => a.upload(n)));
    await Promise.all(ms.map(async (m, i) => { const len = Math.floor(m.duration); const f = await a.export({ clips: [clip('c', m, 0, 0, len)] }, `many-${i}`); const fr = await frames(f); near(fr.n, len * 30, 1); if (m.name === 'vfr.mp4') { eq(code(fr, 100), 59, 'held frame'); eq(code(fr, 200), 200); } if (m.name === 'landscape.mp4') eq(code(fr, 200), 200); if (m.name === 'sixty.mp4') near(code(fr, 100), 200, 1); }));
  },
  async 'damaged and odd files export'(a) {
    const m = await a.upload('cut-off.mp4'), g = await a.upload('anim.gif'), h = await a.upload('pic.heic'), al = await a.upload('alpha.webm');
    const f = await a.export({ clips: [clip('c', m, 0, 0, m.duration), clip('g', g, 7, 0, 1.5), clip('h', h, 9, 0, 1), clip('w', al, 10, 0, 1)] }, 'odd'); const fr = await frames(f); near(fr.n, 330, 1); eq(code(fr, 100), 100); ok(lum(fr, 220) > 20, 'gif'); ok(lum(fr, 285) > 20, 'heic'); ok(px(fr, 315, 0.5, 0.5)[0] > 150, 'alpha video'); ok(px(fr, 301, 0.4, 0.2)[0] < 30, 'transparent part is black');
  },
};

const alone = {
  async 'survives kill -9 in the middle of an export'() {
    const a = await new App(`${process.cwd()}/${OUT}data-kill`).start(); apps.push(a); const m = await a.upload('landscape.mp4'), t = await a.upload('song.mp3'); const p = await a.project({ width: 1920, height: 1080, clips: [0, 1, 2, 3, 4].map((i) => clip('c' + i, m, i * 12, 0, 12)), audio: [clip('a', t, 0, 0, 20)], titles: [title('t', 'Kill me', 0, 60)] });
    const j = await a.startExport(p.id), q = await a.startExport(p.id); let last = 0; for (let i = 0; i < 400; i++) { const { json } = await a.call('GET', `/api/exports/${j.id}`); last = json.progress; if (last > 0.15) break; await sleep(25); } ok(last > 0 && last < 1, `killed at ${last}`);
    await a.stop('SIGKILL'); await sleep(300); await a.start(); eq((await a.call('GET', '/api/media')).json.media.length, 2); eq((await a.call('GET', `/api/projects/${p.id}`)).json.titles[0].text, 'Kill me');
    const [d, e] = await Promise.all([a.wait(j.id), a.wait(q.id)]); eq(d.status, 'done', d.error); eq(e.status, 'done', e.error); const f = await a.fetchFile(j.id, 'killed'); const fr = await frames(f); near(fr.n, 1800, 1); for (const n of [0, 359, 360, 777, 1500, 1799]) eq(code(fr, n), n % 360, `frame ${n}`); const i = await info(f); near(Number(i.format.duration), 60, 0.05); const s = await sound(f); near(tone(s, 220, 5, 6), 0.25, 0.03);
    const t0 = Date.now(); await a.stop('SIGTERM'); ok(Date.now() - t0 < 3000, 'stops quickly'); await a.start(); eq((await a.call('GET', `/api/exports/${j.id}`)).json.status, 'done'); await a.fetchFile(j.id, 'after-restart'); await a.stop();
    const left = (await exec('ps', ['-axo', 'pid,command'])).stdout.split('\n').filter((l) => l.includes('data-kill') && !l.includes('ps -axo')); eq(left.length, 0, `left over: ${left.join('\n')}`);
  },
};

const apps = []; const results = []; const t0 = Date.now();
const go = async (name, fn) => { if (filter && !name.includes(filter)) return; const t = Date.now(); try { await fn(); results.push([true, name]); console.log(`ok    ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { results.push([false, name]); console.log(`FAIL  ${name}: ${e.message}`); } };
const app = await new App(`${process.cwd()}/${OUT}data`).start();
await Promise.all([...Object.entries(cases).map(([n, f]) => go(n, () => f(app))), ...Object.entries(alone).map(([n, f]) => go(n, f))]);
await app.stop(); for (const a of apps) a.proc.kill('SIGKILL');
const failed = results.filter((r) => !r[0]).length;
console.log(`${results.length - failed}/${results.length} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(failed ? 1 : 0);
