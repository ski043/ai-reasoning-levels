/** The HTTP API of SPEC.md, against a real server with real files. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORK = path.join(ROOT, '.cache', 'test');
const DATA = path.join(WORK, 'data');
let B = '';
let port = 0;
let server: ChildProcess | null = null;

const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer().listen(0, () => { const { port } = s.address() as net.AddressInfo; s.close(() => resolve(port)); });
});

async function boot(): Promise<void> {
  server = spawn(process.execPath, [path.join(ROOT, 'server/main.ts')], { env: { ...process.env, PORT: String(port), DATA_DIR: DATA }, stdio: 'ignore' });
  for (let i = 0; i < 200; i++) {
    try { await fetch(`${B}/api/media`); return; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  throw new Error('the server did not start');
}
const stop = async () => {
  if (!server) return;
  const s = server;
  server = null;
  s.kill('SIGTERM');
  await new Promise((r) => s.once('exit', r));
};

async function call(method: string, url: string, body?: unknown, status?: number): Promise<any> {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(B + url, { method, headers: body && !raw ? { 'content-type': 'application/json' } : {}, body: raw ? new Uint8Array(body as Buffer) : body ? JSON.stringify(body) : undefined });
  const data = res.status === 204 ? null : await res.json();
  if (status !== undefined) assert.equal(res.status, status, `${method} ${url}: ${JSON.stringify(data)}`);
  if (res.status >= 400) assert.equal(typeof data.error, 'string');
  return data;
}

const ffmpeg = (args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
const make = (name: string, args: string[]) => { const f = path.join(WORK, name); ffmpeg([...args, f]); return fs.readFileSync(f); };

test.before(async () => {
  fs.rmSync(WORK, { recursive: true, force: true });
  fs.mkdirSync(WORK, { recursive: true });
  port = await freePort();
  B = `http://localhost:${port}`;
  await boot();
});
test.after(async () => { await stop(); });

const media: Record<string, any> = {};

test('upload: good files are described, unusable ones refused', async () => {
  // Red, green and blue seconds, so that cuts can be checked in the export.
  const rgb = make('rgb.mp4', ['-f', 'lavfi', '-i', 'color=red:s=640x360:r=30:d=1', '-f', 'lavfi', '-i', 'color=0x00ff00:s=640x360:r=30:d=1', '-f', 'lavfi', '-i', 'color=blue:s=640x360:r=30:d=1', '-f', 'lavfi', '-i', 'sine=d=3', '-filter_complex', '[0][1][2]concat=n=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac']);
  const silent = make('silent.mp4', ['-f', 'lavfi', '-i', 'color=white:s=360x640:r=30000/1001:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  const png = make('pic.png', ['-f', 'lavfi', '-i', 'color=yellow:s=400x300', '-frames:v', '1']);
  const tone = make('tone.wav', ['-f', 'lavfi', '-i', 'sine=frequency=500:d=5']);
  for (const [name, file] of [['rgb.mp4', rgb], ['silent.mp4', silent], ['pic.png', png], ['tone.wav', tone]] as const) {
    media[name] = await call('POST', `/api/media?name=${encodeURIComponent(name)}`, file, 201);
  }
  const pick = (m: any) => [m.type, m.width, m.height, m.hasAudio];
  assert.deepEqual(pick(media['rgb.mp4']), ['video', 640, 360, true]);
  assert.deepEqual(pick(media['silent.mp4']), ['video', 360, 640, false]);
  assert.deepEqual(pick(media['pic.png']), ['image', 400, 300, false]);
  assert.equal(media['pic.png'].duration, null);
  assert.equal(media['tone.wav'].width, null);
  assert.ok(Math.abs(media['rgb.mp4'].duration - 3) < 0.05);
  await call('POST', '/api/media?name=broken.mp4', Buffer.from('not a video at all'.repeat(50)), 400);
  await call('POST', '/api/media?name=empty.mp4', Buffer.alloc(0), 400);
  assert.deepEqual((await call('GET', '/api/media', undefined, 200)).media.map((m: any) => m.name), Object.keys(media));
  const part = await fetch(`${B}/api/media/${media['rgb.mp4'].id}/file`, { headers: { range: 'bytes=10-19' } });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 10);
});

const item = (id: string, name: string, start: number, a: number, b: number) => ({ id, mediaId: media[name].id, start, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0 });
const body = () => ({
  name: 'Spec', width: 640, height: 360, fps: 30,
  // blue 0-1, gap 1-1.5, red 1.5-2.5, picture 2.5-3.5
  clips: [item('a', 'rgb.mp4', 0, 2, 3), item('b', 'rgb.mp4', 1.5, 0, 1), item('c', 'pic.png', 2.5, 0, 1)],
  audio: [item('d', 'tone.wav', 0, 1, 4), item('e', 'rgb.mp4', 3, 0, 1)],
  titles: [] as unknown[],
  extra: { kept: true },
});
let project: any;

test('projects: validation, versions and conflicts', async () => {
  project = await call('POST', '/api/projects', body(), 201);
  assert.equal(typeof project.version, 'number');
  assert.deepEqual(project.extra, { kept: true });
  const saved = await call('PUT', `/api/projects/${project.id}`, { ...project, name: 'Renamed' }, 200);
  assert.equal(saved.version, project.version + 1);
  await call('PUT', `/api/projects/${project.id}`, { ...project, name: 'Stale' }, 409);
  assert.equal((await call('GET', `/api/projects/${project.id}`, undefined, 200)).name, 'Renamed');
  project = saved;
  await call('DELETE', `/api/media/${media['tone.wav'].id}`, undefined, 409);
  const bad = [
    { clips: [item('a', 'rgb.mp4', 0, 0, 2), item('b', 'rgb.mp4', 1, 0, 2)] },
    { clips: [item('a', 'rgb.mp4', 0, 0, 9)] },
    { clips: [{ ...item('a', 'rgb.mp4', 0, 0, 1), mediaId: 'nope' }] },
    { audio: [item('a', 'silent.mp4', 0, 0, 1)] },
    { audio: [{ ...item('a', 'tone.wav', 0, 0, 1), volume: 3 }] },
    { titles: undefined },
  ];
  for (const change of bad) await call('POST', '/api/projects', { ...body(), ...change }, 400);
  await call('GET', '/api/projects/nope', undefined, 404);
});

test('export: exact cuts, black gaps, survives a restart, uses the project as it was', async () => {
  const job = await call('POST', `/api/projects/${project.id}/exports`, undefined, 202);
  assert.deepEqual([job.status, job.progress, job.error], ['queued', 0, null]);
  await call('GET', `/api/exports/${job.id}/file`, undefined, 409);
  await stop();
  await boot();
  // Changing the project now must not change the export.
  await call('PUT', `/api/projects/${project.id}`, { ...project, clips: [], audio: [] }, 200);
  let now = job;
  let last = 0;
  while (now.status === 'queued' || now.status === 'running') {
    await new Promise((r) => setTimeout(r, 100));
    now = await call('GET', `/api/exports/${job.id}`, undefined, 200);
    assert.ok(now.progress >= last);
    last = now.progress;
  }
  assert.equal(now.status, 'done', now.error);
  await call('DELETE', `/api/exports/${job.id}`, undefined, 409);
  const mp4 = path.join(WORK, 'out.mp4');
  fs.writeFileSync(mp4, Buffer.from(await (await fetch(`${B}/api/exports/${job.id}/file`)).arrayBuffer()));
  const streams = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', mp4]).toString()).streams;
  assert.deepEqual(streams.map((s: any) => s.codec_name), ['h264', 'aac']);
  assert.deepEqual([streams[0].color_space, streams[0].color_transfer, streams[0].color_primaries], ['bt709', 'bt709', 'bt709']);
  assert.deepEqual([streams[0].width, streams[0].height, streams[0].r_frame_rate, streams[0].nb_frames], [640, 360, '30/1', '120']);
  // The middle pixel of every frame.
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', mp4, '-vf', 'crop=2:2:320:180,scale=1:1:flags=neighbor,format=rgb24', '-f', 'rawvideo', '-']);
  const colour = (n: number) => {
    const [r, g, b] = [raw[n * 3]!, raw[n * 3 + 1]!, raw[n * 3 + 2]!];
    if (r > 180 && g > 180 && b < 80) return 'yellow';
    if (r > 180 && g < 80) return 'red';
    if (b > 180 && r < 80) return 'blue';
    return r < 30 && g < 30 && b < 30 ? 'black' : `${r},${g},${b}`;
  };
  const expected = (n: number) => (n < 30 ? 'blue' : n < 45 ? 'black' : n < 75 ? 'red' : n < 105 ? 'yellow' : 'black');
  for (let n = 0; n < 120; n++) assert.equal(colour(n), expected(n), `frame ${n}`);
});

test('cancel', async () => {
  const p = await call('POST', '/api/projects', body(), 201);
  const job = await call('POST', `/api/projects/${p.id}/exports`, undefined, 202);
  assert.equal((await call('DELETE', `/api/exports/${job.id}`, undefined, 200)).status, 'cancelled');
  await call('DELETE', `/api/exports/${job.id}`, undefined, 409);
  await call('DELETE', `/api/projects/${p.id}`, undefined, 204);
  await call('GET', `/api/projects/${p.id}`, undefined, 404);
});

test('an HDR phone clip gets a preview copy that is labelled as ordinary video', async () => {
  const hlg = make('hlg.mov', ['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=1', '-vf', 'format=yuv420p10le', '-c:v', 'libx265', '-x265-params', 'colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc:log-level=error', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', '-tag:v', 'hvc1']);
  const { id } = await call('POST', '/api/media?name=hlg.mov', hlg, 201);
  for (let i = 0; i < 300; i++) {
    const m = (await call('GET', '/api/media', undefined, 200)).media.find((x: any) => x.id === id);
    if (m.status === 'ready') break;
    assert.notEqual(m.status, 'failed', m.error);
    await new Promise((r) => setTimeout(r, 200));
  }
  const copy = path.join(WORK, 'proxy.mp4');
  fs.writeFileSync(copy, Buffer.from(await (await fetch(`${B}/api/media/${id}/proxy`)).arrayBuffer()));
  const [v] = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', copy]).toString()).streams;
  assert.deepEqual([v.color_space, v.color_transfer, v.color_primaries], ['bt709', 'bt709', 'bt709']);
});
