// End-to-end tests of the API in SPEC.md. Starts its own server on a free port.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'cutline-test-'));
const data = join(work, 'data');
let server: ChildProcess;
let base = '';
let port = 0;

const ff = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
const file = (n: string) => join(work, n);

async function start() {
  server = spawn(process.execPath, ['server/main.ts'], { cwd: root, env: { ...process.env, PORT: String(port), DATA_DIR: data }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(base + '/api/media');
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error('server did not start');
}

async function stop(signal: NodeJS.Signals = 'SIGTERM') {
  const done = new Promise((r) => server.once('close', r));
  server.kill(signal);
  await done;
}

async function api(method: string, path: string, body?: unknown) {
  const r = await fetch(base + path, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = r.status === 204 ? '' : await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}

async function upload(name: string) {
  const r = await fetch(`${base}/api/media?name=${encodeURIComponent(name)}`, { method: 'POST', body: readFileSync(file(name)) });
  return { status: r.status, body: (await r.json()) as any };
}

async function waitExport(id: string, onPoll?: (j: any) => void | Promise<void>) {
  let last = 0;
  for (;;) {
    const j = (await api('GET', `/api/exports/${id}`)).body;
    assert.ok(j.progress >= last - 1e-9, `progress went down: ${last} -> ${j.progress}`);
    last = j.progress;
    await onPoll?.(j);
    if (j.status !== 'queued' && j.status !== 'running') return j;
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function download(id: string, name: string) {
  const r = await fetch(`${base}/api/exports/${id}/file`);
  assert.equal(r.status, 200);
  writeFileSync(file(name), Buffer.from(await r.arrayBuffer()));
  return file(name);
}

/** Average colour of output frame n. */
function colourAt(video: string, n: number): [number, number, number] {
  const out = execFileSync('ffmpeg', ['-v', 'error', '-i', video, '-vf', `select=eq(n\\,${n}),scale=1:1:flags=area`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  return [out[0], out[1], out[2]];
}
const near = (a: number[], b: number[], tol = 12) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= tol), `colour ${a} is not ${b}`);

function streams(video: string) {
  return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', video]).toString()).streams;
}

const item = (id: string, mediaId: string, start: number, from: number, to: number, extra: object = {}) =>
  ({ id, mediaId, start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });
const project = (over: object = {}) => ({ name: 'T', width: 320, height: 180, fps: 30, clips: [] as any[], audio: [] as any[], titles: [] as any[], ...over });

const m: Record<string, any> = {};

before(async () => {
  port = await new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const p = (s.address() as any).port;
      s.close(() => resolve(p));
    });
  });
  base = `http://localhost:${port}`;
  ff('-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file('red.mp4'));
  ff('-f', 'lavfi', '-i', 'color=c=blue:s=180x320:r=25:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file('blue-tall.mp4'));
  ff('-f', 'lavfi', '-i', 'sine=f=1000:r=44100:d=5', '-c:a', 'libmp3lame', file('tone.mp3'));
  ff('-f', 'lavfi', '-i', 'color=c=0x00ff00:s=200x200', '-frames:v', '1', file('green.png'));
  writeFileSync(file('junk.mp4'), Buffer.alloc(50000, 7));
  await start();
  for (const n of ['red.mp4', 'blue-tall.mp4', 'tone.mp3', 'green.png']) {
    const r = await upload(n);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    m[n.split('.')[0]] = r.body;
  }
});

after(async () => {
  await stop();
  rmSync(work, { recursive: true, force: true });
});

describe('media', () => {
  test('describes uploads', () => {
    assert.deepEqual([m.red.type, m.red.width, m.red.height, m.red.hasAudio], ['video', 320, 180, true]);
    assert.ok(Math.abs(m.red.duration - 4) < 0.05);
    assert.deepEqual([m.tone.type, m.tone.width, m.tone.height], ['audio', null, null]);
    assert.deepEqual([m.green.type, m.green.duration, m.green.width], ['image', null, 200]);
    assert.equal(m['blue-tall'].hasAudio, false);
  });
  test('rejects unusable files', async () => {
    const r = await upload('junk.mp4');
    assert.equal(r.status, 400);
    assert.equal(typeof r.body.error, 'string');
  });
  test('lists oldest first and serves ranges', async () => {
    const list = (await api('GET', '/api/media')).body.media;
    assert.deepEqual(list.map((x: any) => x.name), ['red.mp4', 'blue-tall.mp4', 'tone.mp3', 'green.png']);
    const original = readFileSync(file('red.mp4'));
    const r = await fetch(`${base}/api/media/${m.red.id}/file`, { headers: { range: 'bytes=10-19' } });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-range'), `bytes 10-19/${original.length}`);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), original.subarray(10, 20));
    const tail = await fetch(`${base}/api/media/${m.red.id}/file`, { headers: { range: 'bytes=-5' } });
    assert.deepEqual(Buffer.from(await tail.arrayBuffer()), original.subarray(-5));
    assert.equal((await fetch(`${base}/api/media/${m.red.id}/file`, { headers: { range: 'bytes=999999999-' } })).status, 416);
  });
  test('unknown things are 404 with a message', async () => {
    for (const p of ['/api/media/nope/file', '/api/projects/nope', '/api/exports/nope', '/api/nothing', '/api/exports/nope/file']) {
      const r = await api('GET', p);
      assert.equal(r.status, 404, p);
      assert.equal(typeof r.body.error, 'string', p);
    }
    assert.equal((await api('DELETE', '/api/media/nope')).status, 404);
  });
});

describe('projects', () => {
  test('create, version check, keep extra fields, delete', async () => {
    const c = await api('POST', '/api/projects', project({ extra: { anything: [1, 2] } }));
    assert.equal(c.status, 201);
    assert.equal(c.body.version, 1);
    assert.deepEqual(c.body.extra, { anything: [1, 2] });
    const u = await api('PUT', `/api/projects/${c.body.id}`, { ...c.body, name: 'Two' });
    assert.equal(u.status, 200);
    assert.equal(u.body.version, 2);
    const stale = await api('PUT', `/api/projects/${c.body.id}`, { ...c.body, name: 'Three' });
    assert.equal(stale.status, 409);
    assert.equal((await api('GET', `/api/projects/${c.body.id}`)).body.name, 'Two');
    assert.equal((await api('DELETE', `/api/projects/${c.body.id}`)).status, 204);
    assert.equal((await api('GET', `/api/projects/${c.body.id}`)).status, 404);
  });
  test('rejects invalid projects', async () => {
    const bad = [
      project({ clips: [item('a', 'missing', 0, 0, 1)] }),
      project({ clips: [item('a', m.red.id, 0, 0, 9)] }),
      project({ clips: [item('a', m.red.id, 0, 2, 1)] }),
      project({ clips: [item('a', m.red.id, 0, 0, 2), item('b', m.red.id, 1, 0, 2)] }),
      project({ clips: [item('a', m.tone.id, 0, 0, 1)] }),
      project({ audio: [item('a', m.green.id, 0, 0, 1)] }),
      project({ clips: [item('a', m.red.id, 0, 0, 1, { volume: 3 })] }),
      project({ fps: 0 }),
      project({ titles: [{ id: 't', text: 'x', start: 1, end: 0, x: 0, y: 0, size: 0.1, color: '#fff' }] }),
      { name: 'x' },
    ];
    for (const body of bad) {
      const r = await api('POST', '/api/projects', body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(typeof r.body.error, 'string');
    }
    assert.equal((await api('POST', '/api/projects', '{not json')).status, 400);
  });
  test('media in use cannot be deleted', async () => {
    const c = await api('POST', '/api/projects', project({ clips: [item('a', m.green.id, 0, 0, 1)] }));
    assert.equal((await api('DELETE', `/api/media/${m.green.id}`)).status, 409);
    await api('DELETE', `/api/projects/${c.body.id}`);
  });
});

describe('exports', () => {
  test('cuts, gaps, fades, images and sound are placed to the frame', async () => {
    const p = await api('POST', '/api/projects', project({
      clips: [item('a', m.red.id, 0.5, 0, 1), item('b', m['blue-tall'].id, 1.5, 0, 1), item('c', m.green.id, 3, 0, 1, { fadeIn: 0.5 })],
      audio: [item('s', m.tone.id, 2.5, 0, 0.5)],
    }));
    const e = await api('POST', `/api/projects/${p.body.id}/exports`);
    assert.equal(e.status, 202);
    assert.equal(e.body.projectId, p.body.id);
    assert.ok(['queued', 'running'].includes(e.body.status));
    const early = await api('GET', `/api/exports/${e.body.id}/file`);
    assert.equal(early.status, 409);
    const done = await waitExport(e.body.id);
    assert.equal(done.status, 'done', done.error);
    assert.equal(done.progress, 1);
    const out = await download(e.body.id, 'a.mp4');
    const [v, a] = streams(out);
    assert.deepEqual([v.codec_name, v.width, v.height, v.r_frame_rate, v.nb_frames, a.codec_name], ['h264', 320, 180, '30/1', '120', 'aac']);
    near(colourAt(out, 14), [0, 0, 0]);
    near(colourAt(out, 15), [255, 0, 0]);
    near(colourAt(out, 44), [255, 0, 0]);
    // A tall clip is centred on black, not cropped or stretched.
    const column = (n: number, x: number) =>
      execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-vf', `select=eq(n\\,${n}),format=rgb24,crop=1:1:${x}:90`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    near([...column(45, 160)], [0, 0, 255]);
    near([...column(45, 112)], [0, 0, 255]);
    near([...column(45, 105)], [0, 0, 0]);
    near([...column(45, 208)], [0, 0, 255]);
    near([...column(45, 215)], [0, 0, 0]);
    near(colourAt(out, 80), [0, 0, 0]);
    // A square picture fading in over half a second.
    near([...column(90, 160)], [0, 0, 0]);
    near([...column(97, 160)], [0, 119, 0], 20);
    near([...column(119, 160)], [0, 255, 0]);
    // Sound starts where the timeline says, to within a frame.
    const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-map', '0:a', '-ac', '1', '-ar', '48000', '-f', 's16le', '-'], { maxBuffer: 1e8 });
    const loud = (from: number, to: number) => {
      let max = 0;
      for (let i = Math.round(from * 48000); i < Math.round(to * 48000); i++) max = Math.max(max, Math.abs(pcm.readInt16LE(i * 2)));
      return max;
    };
    assert.ok(loud(0, 0.5 - 1 / 30) < 200, 'silent before the first clip');
    assert.ok(loud(0.5, 0.5 + 1 / 30) > 2000, 'clip sound starts on time');
    assert.ok(loud(1.5 + 1 / 30, 2.5 - 1 / 30) < 200, 'silent clip and gap');
    assert.ok(loud(2.5, 2.5 + 1 / 30) > 2000, 'music starts on time');
    assert.ok(loud(3 + 1 / 30, 3.9) < 200, 'silent after the music');
  });

  test('colour looks clip at black and white, as in the preview', async () => {
    const looks = [{ look: 'warm' }, { look: 'mono' }, { color: { saturation: 0.8 } }];
    const p = await api('POST', '/api/projects', project({ clips: looks.map((extra, i) => item('l' + i, m.red.id, i, 0, 1, extra)) }));
    const e = await api('POST', `/api/projects/${p.body.id}/exports`);
    assert.equal((await waitExport(e.body.id)).status, 'done');
    const out = await download(e.body.id, 'looks.mp4');
    const [warm, mono, vivid] = [colourAt(out, 10), colourAt(out, 40), colourAt(out, 70)];
    assert.ok(warm[0] > 230 && warm[1] < 40 && warm[2] < 40, `warm red: ${warm}`);
    assert.ok(Math.abs(mono[0] - mono[1]) < 4 && Math.abs(mono[1] - mono[2]) < 4, `grey: ${mono}`);
    near(vivid, [255, 0, 0]);
  });

  test('uses the project as it was, survives deletion, handles odd sizes', async () => {
    const r = await upload('red.mp4');
    const p = await api('POST', '/api/projects', project({ width: 321, height: 181, fps: 24, clips: [item('a', r.body.id, 0, 0, 3)] }));
    const e = await api('POST', `/api/projects/${p.body.id}/exports`);
    await api('DELETE', `/api/projects/${p.body.id}`);
    assert.equal((await api('DELETE', `/api/media/${r.body.id}`)).status, 204);
    const done = await waitExport(e.body.id);
    assert.equal(done.status, 'done', done.error);
    const [v] = streams(await download(e.body.id, 'b.mp4'));
    assert.deepEqual([v.width, v.height, v.nb_frames], [321, 181, '72']);
  });

  test('cancel, and cancelling an ended export', async () => {
    const p = await api('POST', '/api/projects', project({ width: 1280, height: 720, clips: [item('a', m.green.id, 0, 0, 120)] }));
    const e = await api('POST', `/api/projects/${p.body.id}/exports`);
    const c = await api('DELETE', `/api/exports/${e.body.id}`);
    assert.equal(c.status, 200);
    assert.equal(c.body.status, 'cancelled');
    assert.equal((await api('DELETE', `/api/exports/${e.body.id}`)).status, 409);
    assert.equal((await api('GET', `/api/exports/${e.body.id}/file`)).status, 409);
  });

  test('finishes after the server is killed, and keeps everything', async () => {
    const p = await api('POST', '/api/projects', project({ width: 1280, height: 720, clips: [item('a', m.green.id, 0, 0, 40)], audio: [item('s', m.tone.id, 0, 0, 5)] }));
    const before = (await api('GET', '/api/projects')).body.projects.length;
    const e = await api('POST', `/api/projects/${p.body.id}/exports`);
    for (;;) {
      const j = (await api('GET', `/api/exports/${e.body.id}`)).body;
      if (j.progress > 0.2) break;
      assert.ok(j.status === 'queued' || j.status === 'running', `ended before it could be interrupted: ${j.status} ${j.error ?? ''}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    const interrupted = (await api('GET', `/api/exports/${e.body.id}`)).body.progress;
    await stop('SIGKILL');
    await start();
    const resumed = (await api('GET', `/api/exports/${e.body.id}`)).body;
    assert.ok(resumed.progress >= interrupted);
    const done = await waitExport(e.body.id);
    assert.equal(done.status, 'done', done.error);
    const [v] = streams(await download(e.body.id, 'c.mp4'));
    assert.equal(v.nb_frames, '1200');
    assert.equal((await api('GET', '/api/projects')).body.projects.length, before);
    assert.equal((await api('GET', '/api/media')).body.media.length, 4);
  });

  test('several uploads, saves and exports at once', async () => {
    const uploads = await Promise.all(Array.from({ length: 4 }, () => upload('tone.mp3')));
    assert.ok(uploads.every((u) => u.status === 201));
    const p = await api('POST', '/api/projects', project({ clips: [item('a', m.red.id, 0, 0, 1)] }));
    const saves = await Promise.all(Array.from({ length: 6 }, (_, i) => api('PUT', `/api/projects/${p.body.id}`, { ...p.body, name: 'n' + i })));
    assert.equal(saves.filter((s) => s.status === 200).length, 1);
    assert.equal(saves.filter((s) => s.status === 409).length, 5);
    const jobs = await Promise.all(Array.from({ length: 4 }, () => api('POST', `/api/projects/${p.body.id}/exports`)));
    const results = await Promise.all(jobs.map((j) => waitExport(j.body.id)));
    assert.ok(results.every((r) => r.status === 'done'), JSON.stringify(results));
    for (const u of uploads) assert.equal((await api('DELETE', `/api/media/${u.body.id}`)).status, 204);
  });
});

describe('editor', () => {
  test('is served at / and /?project=', async () => {
    for (const path of ['/', '/?project=abc']) {
      const r = await fetch(base + path);
      assert.equal(r.status, 200);
      assert.match(await r.text(), /<div id="app">/);
    }
    assert.equal((await fetch(base + '/../package.json')).status, 404);
    assert.equal((await fetch(base + '/%2e%2e/package.json')).status, 404);
  });
});
