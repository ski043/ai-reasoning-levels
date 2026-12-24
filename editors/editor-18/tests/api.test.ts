/** Starts the real server on a free port with an empty data folder and exercises the API. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(process.env.TEST_TMP || tmpdir(), 'cutroom-test-'));
const data = join(dir, 'data');
let port = 0, base = '', server: ChildProcess;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ff = (...a: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
const file = (n: string) => join(dir, n);

async function freePort(): Promise<number> {
  return new Promise((resolve) => { const s = createServer(); s.listen(0, () => { const p = (s.address() as any).port; s.close(() => resolve(p)); }); });
}
async function start() {
  server = spawn(join(root, 'start.sh'), { env: { ...process.env, PORT: String(port), DATA_DIR: data }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { await fetch(`${base}/api/media`); return; } catch { await sleep(100); } }
  throw new Error('server did not start');
}
async function stop(signal: NodeJS.Signals = 'SIGTERM') {
  if (server.exitCode !== null || server.signalCode) return;
  const gone = new Promise((r) => server.once('exit', r));
  server.kill(signal);
  await gone;
}
async function call(method: string, path: string, body?: unknown) {
  const r = await fetch(base + path, { method, body: body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body as any : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text && r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
}
const upload = (n: string, name = n) => call('POST', `/api/media?name=${encodeURIComponent(name)}`, readFileSync(file(n)));
async function finished(id: string) {
  let last = 0;
  for (let i = 0; i < 1200; i++) {
    const { body } = await call('GET', `/api/exports/${id}`);
    assert.ok(body.progress >= last - 1e-9, `progress went down: ${last} -> ${body.progress}`);
    last = body.progress;
    if (!['queued', 'running'].includes(body.status)) return body;
    await sleep(150);
  }
  throw new Error('export did not finish');
}
async function download(id: string, to: string) {
  const r = await fetch(`${base}/api/exports/${id}/file`);
  assert.equal(r.status, 200);
  writeFileSync(file(to), Buffer.from(await r.arrayBuffer()));
}
/** Average colour of every frame. */
function colours(path: string): number[][] {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', 'scale=1:1:flags=area', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 1 << 26 });
  return Array.from({ length: raw.length / 3 }, (_, i) => [raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]]);
}
/** Loudness of each 10 ms. */
function loudness(path: string): number[] {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:a', '-ac', '1', '-ar', '48000', '-f', 's16le', 'pipe:1'], { maxBuffer: 1 << 26 });
  const s = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2);
  const out: number[] = [];
  for (let i = 0; i + 480 <= s.length; i += 480) { let m = 0; for (let k = 0; k < 480; k++) m = Math.max(m, Math.abs(s[i + k])); out.push(m / 32768); }
  return out;
}
const probe = (path: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path]).toString());

const media: Record<string, any> = {};
const item = (id: string, m: string, start: number, a: number, b: number, extra = {}) => ({ id, mediaId: media[m].id, start, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });
const project = (extra = {}) => ({ name: 'Test', width: 640, height: 360, fps: 30, clips: [] as any[], audio: [] as any[], titles: [] as any[], ...extra });

before(async () => {
  ff('-f', 'lavfi', '-i', 'color=red:s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=440:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file('red.mp4'));
  ff('-f', 'lavfi', '-i', 'color=blue:s=640x360:r=25:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file('blue.mp4'));
  ff('-display_rotation', '90', '-i', file('red.mp4'), '-c', 'copy', file('rotated.mp4'));
  ff('-f', 'lavfi', '-i', 'sine=f=600:d=1', file('beep.wav'));
  ff('-f', 'lavfi', '-i', 'color=green:s=300x300:d=1', '-frames:v', '1', '-update', '1', file('green.png'));
  writeFileSync(file('broken.mp4'), readFileSync(file('red.mp4')).subarray(0, 900));
  writeFileSync(file('text.mp4'), 'this is not a video');
  writeFileSync(file('empty.mov'), '');
  port = await freePort();
  base = `http://localhost:${port}`;
  await start();
});
after(async () => { await stop('SIGKILL'); rmSync(dir, { recursive: true, force: true }); });

test('starts empty and serves the editor', async () => {
  assert.deepEqual((await call('GET', '/api/media')).body, { media: [] });
  assert.deepEqual((await call('GET', '/api/projects')).body, { projects: [] });
  const page = await fetch(`${base}/?project=abc`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /app\.js/);
});

test('uploads media and describes it', async () => {
  for (const [key, name] of [['red', 'red.mp4'], ['blue', 'blue.mp4'], ['rot', 'rotated.mp4'], ['beep', 'beep.wav'], ['green', 'green.png']]) {
    const r = await upload(name);
    assert.equal(r.status, 201, `${name}: ${JSON.stringify(r.body)}`);
    media[key] = r.body;
  }
  const { red, blue, rot, beep, green } = media;
  assert.deepEqual([red.type, red.width, red.height, red.hasAudio, red.name], ['video', 640, 360, true, 'red.mp4']);
  assert.ok(Math.abs(red.duration - 4) < 0.1);
  assert.equal(blue.hasAudio, false);
  assert.deepEqual([rot.width, rot.height], [360, 640]);
  assert.deepEqual([beep.type, beep.width, beep.height, beep.hasAudio], ['audio', null, null, true]);
  assert.deepEqual([green.type, green.duration, green.width, green.height], ['image', null, 300, 300]);
  assert.deepEqual((await call('GET', '/api/media')).body.media.map((m: any) => m.id), [red, blue, rot, beep, green].map((m) => m.id));
});

test('rejects files it cannot use', async () => {
  for (const n of ['broken.mp4', 'text.mp4', 'empty.mov']) {
    const r = await upload(n);
    assert.equal(r.status, 400, n);
    assert.equal(typeof r.body.error, 'string');
  }
  assert.equal((await call('GET', '/api/media')).body.media.length, 5);
});

test('serves the original with ranges', async () => {
  const original = readFileSync(file('red.mp4'));
  const whole = await fetch(`${base}/api/media/${media.red.id}/file`);
  assert.equal(whole.status, 200);
  assert.ok(Buffer.from(await whole.arrayBuffer()).equals(original));
  const part = await fetch(`${base}/api/media/${media.red.id}/file`, { headers: { range: 'bytes=10-19' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 10-19/${original.length}`);
  assert.ok(Buffer.from(await part.arrayBuffer()).equals(original.subarray(10, 20)));
  const tail = await fetch(`${base}/api/media/${media.red.id}/file`, { headers: { range: 'bytes=-5' } });
  assert.ok(Buffer.from(await tail.arrayBuffer()).equals(original.subarray(-5)));
  assert.equal((await fetch(`${base}/api/media/${media.red.id}/file`, { headers: { range: `bytes=${original.length}-` } })).status, 416);
});

test('saves projects with versions and keeps unknown fields', async () => {
  const body = project({ clips: [item('c1', 'red', 0, 0, 2)], somethingNew: { a: 1 } });
  const made = await call('POST', '/api/projects', body);
  assert.equal(made.status, 201);
  assert.equal(made.body.version, 1);
  assert.deepEqual(made.body.somethingNew, { a: 1 });
  const saved = await call('PUT', `/api/projects/${made.body.id}`, { ...made.body, name: 'Renamed' });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.version, 2);
  const stale = await call('PUT', `/api/projects/${made.body.id}`, { ...made.body, name: 'Old' });
  assert.equal(stale.status, 409);
  assert.equal(typeof stale.body.error, 'string');
  assert.equal((await call('GET', `/api/projects/${made.body.id}`)).body.name, 'Renamed');
  assert.equal((await call('DELETE', `/api/media/${media.red.id}`)).status, 409);
  assert.equal((await call('DELETE', `/api/projects/${made.body.id}`)).status, 204);
  assert.equal((await call('GET', `/api/projects/${made.body.id}`)).status, 404);
});

test('rejects invalid projects and unknown ids', async () => {
  const bad = [
    project({ clips: [{ ...item('c', 'red', 0, 0, 2), mediaId: 'nope' }] }),
    project({ clips: [item('c', 'red', 0, 0, 9)] }),
    project({ clips: [item('c', 'red', 0, 2, 1)] }),
    project({ clips: [item('a', 'red', 0, 0, 2), item('b', 'red', 1, 0, 2)] }),
    project({ clips: [item('c', 'red', -1, 0, 2)] }),
    project({ clips: [item('c', 'beep', 0, 0, 1)] }),
    project({ clips: [item('c', 'red', 0, 0, 2, { volume: 3 })] }),
    project({ audio: [item('a', 'blue', 0, 0, 1)] }),
    project({ titles: [{ id: 't', text: 'x', start: 2, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }] }),
    project({ width: 0 }),
    { name: 'no lists' },
  ];
  for (const p of bad) assert.equal((await call('POST', '/api/projects', p)).status, 400, JSON.stringify(p));
  assert.equal((await call('POST', '/api/projects', '{nope')).status, 400);
  for (const [m, p] of [['GET', '/api/projects/x'], ['PUT', '/api/projects/x'], ['DELETE', '/api/projects/x'], ['POST', '/api/projects/x/exports'], ['GET', '/api/exports/x'], ['GET', '/api/exports/x/file'], ['DELETE', '/api/exports/x'], ['DELETE', '/api/media/x'], ['GET', '/api/media/x/file']]) {
    const r = await call(m, p, m === 'PUT' ? { version: 1 } : undefined);
    assert.equal(r.status, 404, `${m} ${p}`);
    assert.equal(typeof r.body.error, 'string');
  }
});

test('exports cuts, gaps, titles and sound in the right places', async () => {
  const p = (await call('POST', '/api/projects', project({
    clips: [item('a', 'red', 0, 0, 1), item('b', 'blue', 1.5, 0, 1), item('c', 'green', 2.5, 0, 1, { fadeOut: 0.5 })],
    audio: [item('s', 'beep', 4, 0, 0.5)],
    titles: [{ id: 't', text: '████████', start: 5, end: 5.5, x: 0.5, y: 0.5, size: 0.3, color: '#ffffff' }],
  }))).body;
  const started = await call('POST', `/api/projects/${p.id}/exports`);
  assert.equal(started.status, 202);
  assert.deepEqual([started.body.projectId, started.body.status, started.body.progress, started.body.error], [p.id, 'queued', 0, null]);
  assert.equal((await call('GET', `/api/exports/${started.body.id}/file`)).status, 409);
  // later changes and deletions must not reach the running export
  assert.equal((await call('DELETE', `/api/projects/${p.id}`)).status, 204);
  assert.equal((await call('DELETE', `/api/media/${media.blue.id}`)).status, 204);
  const done = await finished(started.body.id);
  assert.equal(done.status, 'done', done.error);
  assert.equal(done.progress, 1);
  assert.equal((await call('DELETE', `/api/exports/${done.id}`)).status, 409);
  await download(done.id, 'a.mp4');
  const info = probe(file('a.mp4'));
  const v = info.streams.find((s: any) => s.codec_type === 'video'), a = info.streams.find((s: any) => s.codec_type === 'audio');
  assert.deepEqual([v.codec_name, v.width, v.height, v.r_frame_rate, a.codec_name], ['h264', 640, 360, '30/1', 'aac']);
  assert.equal(Number(v.nb_frames), 165);
  const c = colours(file('a.mp4'));
  const is = (f: number, want: string) => {
    const [r, g, b] = c[f];
    const got = r > 180 && g > 180 ? 'white' : r > 150 && g < 80 ? 'red' : b > 150 && r < 80 ? 'blue' : g > 80 && r < 60 && b < 60 ? 'green' : r + g + b < 30 ? 'black' : 'mixed';
    assert.equal(got, want, `frame ${f} is ${c[f]}`);
  };
  is(0, 'red'); is(29, 'red'); is(30, 'black'); is(44, 'black'); is(45, 'blue'); is(74, 'blue'); is(75, 'green'); is(89, 'green');
  assert.ok(c[104][1] < 25, 'faded to black');
  is(120, 'black');
  assert.ok(c[150][0] > 20 && c[149][0] < 5 && c[164][0] > 20, 'title appears on frame 150');
  const l = loudness(file('a.mp4'));
  assert.ok(l[50] > 0.05 && l[120] < 0.01, 'sound of the red clip, then silence in the gap');
  assert.ok(l[398] < 0.02 && l[401] > 0.05 && l[448] > 0.05 && l[452] < 0.02, `beep from 4.0 to 4.5 (${l.slice(397, 403)})`);
});

test('cancels an export', async () => {
  const p = (await call('POST', '/api/projects', project({ width: 1920, height: 1080, clips: [item('a', 'green', 0, 0, 120)] }))).body;
  const e = (await call('POST', `/api/projects/${p.id}/exports`)).body;
  await sleep(500);
  const r = await call('DELETE', `/api/exports/${e.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'cancelled');
  assert.equal((await call('DELETE', `/api/exports/${e.id}`)).status, 409);
  assert.equal((await call('GET', `/api/exports/${e.id}/file`)).status, 409);
});

test('finishes an export after the server was killed, and keeps everything', async () => {
  const p = (await call('POST', '/api/projects', project({ width: 1280, height: 720, clips: [item('a', 'green', 0, 0, 20)] }))).body;
  const e = (await call('POST', `/api/projects/${p.id}/exports`)).body;
  let before = 0;
  for (let i = 0; i < 100 && before < 0.1; i++) { await sleep(100); before = (await call('GET', `/api/exports/${e.id}`)).body.progress; }
  const list = (await call('GET', '/api/media')).body;
  await stop('SIGKILL');
  await start();
  assert.deepEqual((await call('GET', '/api/media')).body.media.map((m: any) => m.id), list.media.map((m: any) => m.id));
  assert.equal((await call('GET', `/api/projects/${p.id}`)).body.version, 1);
  const again = (await call('GET', `/api/exports/${e.id}`)).body;
  assert.ok(again.progress >= before);
  const done = await finished(e.id);
  assert.equal(done.status, 'done', done.error);
  await download(e.id, 'b.mp4');
  assert.equal(Number(probe(file('b.mp4')).streams[0].nb_frames), 600);
  assert.ok(statSync(file('b.mp4')).size > 1000);
});

test('handles several uploads, saves and exports at once', async () => {
  const ups = await Promise.all(Array.from({ length: 8 }, (_, i) => upload('red.mp4', `copy${i}.mp4`)));
  assert.ok(ups.every((r) => r.status === 201));
  const p = (await call('POST', '/api/projects', project({ clips: [item('a', 'red', 0, 0, 1)] }))).body;
  const puts = await Promise.all(Array.from({ length: 10 }, (_, i) => call('PUT', `/api/projects/${p.id}`, { ...p, name: `n${i}` })));
  assert.equal(puts.filter((r) => r.status === 200).length, 1);
  assert.equal(puts.filter((r) => r.status === 409).length, 9);
  const jobs = await Promise.all(Array.from({ length: 4 }, () => call('POST', `/api/projects/${p.id}/exports`)));
  for (const j of jobs) assert.equal((await finished(j.body.id)).status, 'done');
});
