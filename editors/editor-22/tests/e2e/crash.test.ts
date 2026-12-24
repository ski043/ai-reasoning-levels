// What must survive: the server being killed mid-upload or mid-processing, and
// many people uploading, saving and exporting at the same time.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { before, test } from 'node:test';
import {
  api, basicProject, clip, delay, download, ensureFixtures, ffprobeJson, fixture, freshDataDir, startServer, TMP,
  upload, waitExport, waitReady, type Server,
} from './helpers.ts';

const LONG = path.join(TMP, 'e2e', 'long.mp4');

before(async () => {
  await ensureFixtures();
  if (!fs.existsSync(LONG)) {
    fs.mkdirSync(path.dirname(LONG), { recursive: true });
    const r = spawnSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      '-t', '30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', LONG,
    ]);
    assert.equal(r.status, 0, String(r.stderr));
  }
});

const filesUnder = (dir: string): string[] =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)]))
    : [];

/** ffmpeg processes that are working on files of this data folder. */
const encodersOf = (dataDir: string): string[] =>
  String(spawnSync('ps', ['-axo', 'command=']).stdout)
    .split('\n')
    .filter((c) => /ffmpeg|ffprobe/.test(c) && c.includes(dataDir + path.sep));

async function until(check: () => boolean, what: string, timeoutMs = 30_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await delay(5);
  }
}

test('a server killed during an upload keeps nothing partial', async () => {
  const dir = freshDataDir('crash-upload');
  let server = await startServer(dir);
  try {
    const data = fs.readFileSync(LONG);
    const req = http.request(`${server.url}/api/media?name=half.mp4`, { method: 'POST', headers: { 'Content-Length': data.length } });
    req.on('error', () => {});
    req.write(data.subarray(0, data.length >> 1));
    const uploads = path.join(dir, 'uploads');
    await until(() => filesUnder(uploads).some((f) => fs.statSync(f).size > 0), 'the upload to reach the disk');
    await server.stop('SIGKILL');
    req.destroy();

    server = await startServer(dir);
    assert.deepEqual((await api(server, 'GET', '/api/media')).body.media, []);
    assert.deepEqual(filesUnder(uploads), []);
    assert.deepEqual(filesUnder(path.join(dir, 'media')), []);
  } finally {
    await server.stop();
  }
});

test('media that was still being processed is finished after a restart', async () => {
  const dir = freshDataDir('crash-ingest');
  let server = await startServer(dir);
  try {
    const up = await upload(server, LONG);
    assert.equal(up.status, 201, JSON.stringify(up.body));
    const id = up.body.id as string;
    const media = path.join(dir, 'media', id);
    // Kill while a step is being written: its temporary file is there, its result is not.
    await until(() => fs.readdirSync(media).some((f) => /^\.\d+-/.test(f)), 'processing to start writing');
    await server.stop('SIGKILL');
    const leftBehind = fs.readdirSync(media).filter((f) => /^\.\d+-/.test(f));
    assert.ok(leftBehind.length > 0, 'the test needs a half-written file');

    server = await startServer(dir);
    const listed = (await api(server, 'GET', '/api/media')).body.media;
    assert.deepEqual(listed.map((m: any) => m.id), [id], 'the upload was confirmed, so it must still be there');
    const done = await waitReady(server, id);
    assert.equal(done.duration > 29, true);
    assert.deepEqual(fs.readdirSync(media).filter((f) => leftBehind.includes(f)), [], 'no half-written files remain');
    assert.equal(encodersOf(dir).length, 0, 'no encoder of the killed server is left running');

    const project = await api(server, 'POST', '/api/projects', basicProject({ clips: [clip(id, 0, 10, 12)] }));
    assert.equal(project.status, 201, JSON.stringify(project.body));
    const job = await api(server, 'POST', `/api/projects/${project.body.id}/exports`);
    assert.equal((await waitExport(server, job.body.id)).status, 'done');
    const file = path.join(TMP, 'e2e', 'crash-ingest.mp4');
    await download(server, `/api/exports/${job.body.id}/file`, file);
    const video = ffprobeJson(file).streams.find((s: any) => s.codec_type === 'video');
    assert.equal(Number(video.nb_read_frames), 60);
  } finally {
    await server.stop();
  }
});

test('many people uploading, saving and exporting at once', async () => {
  const dir = freshDataDir('crowd');
  const server: Server = await startServer(dir);
  try {
    const names = ['landscape.mp4', 'second.mp4', 'phone.mov', 'music.mp3', 'scene.png', 'voice.wav', 'noaudio-60.mp4', 'upright.jpg'];
    const uploads = await Promise.all(names.map((n) => upload(server, fixture(n))));
    uploads.forEach((r, i) => assert.equal(r.status, 201, `${names[i]}: ${JSON.stringify(r.body)}`));
    const id = (n: string) => uploads[names.indexOf(n)].body.id as string;

    const projects = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        api(server, 'POST', '/api/projects', basicProject({ name: `p${i}`, clips: [clip(id('landscape.mp4'), 0, 0, 2)] })),
      ),
    );
    projects.forEach((p) => assert.equal(p.status, 201, JSON.stringify(p.body)));

    // Every project is saved five times in a row while the others are saved too.
    const saved = await Promise.all(
      projects.map(async ({ body }) => {
        let current = body;
        for (let i = 0; i < 5; i++) {
          const r = await api(server, 'PUT', `/api/projects/${current.id}`, {
            ...current,
            titles: [{ id: 't1', text: `round ${i}`, start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' }],
          });
          assert.equal(r.status, 200, JSON.stringify(r.body));
          current = r.body;
        }
        return current;
      }),
    );
    saved.forEach((p) => {
      assert.equal(p.version, 6);
      assert.equal(p.titles[0].text, 'round 4');
    });

    const jobs = await Promise.all(saved.map((p) => api(server, 'POST', `/api/projects/${p.id}/exports`)));
    jobs.forEach((j) => assert.equal(j.status, 202, JSON.stringify(j.body)));
    const results = await Promise.all(jobs.map((j) => waitExport(server, j.body.id)));
    results.forEach((r) => assert.equal(r.status, 'done', JSON.stringify(r)));
    await Promise.all(uploads.map((r) => waitReady(server, r.body.id)));
    assert.equal(encodersOf(dir).length, 0);
  } finally {
    await server.stop();
  }
});
