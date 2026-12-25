// Uploaded fonts: validation (hostile files included), use in exports, deleting.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { projectBody, ROOT, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('fonts');
const dataDir = path.join(work.dir, 'data');
const bundled = (name: string) => readFileSync(path.join(ROOT, 'assets', 'fonts', name));
let server: Server;

before(async () => {
  server = await startServer(dataDir);
});
after(async () => {
  await server?.stop();
  work.remove();
});

const upload = (data: Uint8Array, name: string) =>
  server.request('POST', `/api/fonts?name=${encodeURIComponent(name)}`, { raw: data, headers: { 'content-type': 'application/octet-stream' } });
const list = async () => (await server.request('GET', '/api/fonts')).json.fonts;

async function project(font: string, over: Record<string, unknown> = {}): Promise<any> {
  const reply = await server.request('POST', '/api/projects', {
    body: projectBody({ width: 320, height: 180, titles: [{ id: 't', text: 'Handwritten', start: 0, end: 0.5, x: 0.5, y: 0.5, size: 0.25, color: '#ffffff', font }], ...over }),
  });
  assert.equal(reply.status, 201, reply.body.toString());
  return reply.json;
}

async function finish(id: string): Promise<any> {
  for (let i = 0; i < 1800; i++) {
    const { json } = await server.request('GET', `/api/exports/${id}`);
    if (!['queued', 'running'].includes(json.status)) return json;
    await sleep(50);
  }
  throw new Error(`Export ${id} did not finish.\n${server.log()}`);
}

/** the first frame of a finished export, in grey */
async function firstFrame(exportId: string, name: string): Promise<Buffer> {
  const job = await finish(exportId);
  assert.equal(job.status, 'done', `${job.error}\n${server.log()}`);
  const out = path.join(work.dir, name);
  writeFileSync(out, (await server.request('GET', `/api/exports/${exportId}/file`)).body);
  return execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { maxBuffer: 1 << 26 });
}
const differing = (a: Buffer, b: Buffer) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 60 ? 1 : 0), 0);
const start = async (projectId: string) => {
  const reply = await server.request('POST', `/api/projects/${projectId}/exports`);
  assert.equal(reply.status, 202, reply.body.toString());
  return reply.json.id as string;
};

test('a font can be added, is listed and served, and the same file is one font', async () => {
  assert.deepEqual(await list(), []);
  const data = bundled('Pacifico-400.ttf');
  const added = await upload(data, 'My Brand.ttf');
  assert.equal(added.status, 201, added.body.toString());
  assert.match(added.json.key, /^custom-[0-9a-f]{16}$/);
  assert.equal(added.json.ext, 'ttf');
  assert.ok(added.json.name.length > 0);
  assert.ok(added.json.cap > 0.4 && added.json.cap < 1.2, `cap ${added.json.cap}`);
  assert.equal((await upload(data, 'again.ttf')).json.key, added.json.key);
  assert.equal((await list()).length, 1);
  const served = await server.request('GET', `/api/fonts/${added.json.key}/file`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'font/ttf');
  assert.ok(served.body.equals(data));
  for (const key of ['custom-0000000000000000', '..%2f..%2fprojects.db', 'x']) {
    assert.equal((await server.request('GET', `/api/fonts/${key}/file`)).status, 404, key);
  }
});

test('broken, foreign and oversized files are refused and nothing is left behind', async () => {
  const data = bundled('Anton-400.ttf');
  const before = (await list()).length;
  const bad: [string, Uint8Array][] = [
    ['empty', new Uint8Array(0)],
    ['text', Buffer.from('not a font at all, just words')],
    ['cut off', data.subarray(0, 3000)],
    ['web font', Buffer.concat([Buffer.from('wOF2'), data])],
    ['collection', Buffer.concat([Buffer.from('ttcf'), data])],
    ['header only', Buffer.concat([data.subarray(0, 12), Buffer.alloc(2000, 0xff)])],
    ['zeros', Buffer.alloc(200_000)],
  ];
  for (const [what, bytes] of bad) {
    const reply = await upload(bytes, `${what}.ttf`);
    assert.equal(reply.status, 400, `${what}: ${reply.status} ${reply.body}`);
    assert.ok(reply.json.error, what);
  }
  const huge = await upload(Buffer.alloc(31 * 1024 * 1024, 1), 'huge.ttf').catch(() => null);
  if (huge) assert.equal(huge.status, 413);
  assert.equal((await list()).length, before);
});

test('damaged fonts never take the server down', async () => {
  const data = bundled('Caveat-700.ttf');
  // a small fixed generator, so that a failure can be repeated
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  for (let round = 0; round < 40; round++) {
    const copy = Buffer.from(data);
    const hits = 1 + random(round % 2 ? 2000 : 30);
    // the table directory stays whole in half of the rounds, so that more reaches the engine
    const from = round % 4 < 2 ? 400 : 0;
    for (let i = 0; i < hits; i++) copy[from + random(copy.length - from)] = random(256);
    const reply = await upload(copy, `damaged-${round}.ttf`);
    assert.ok(reply.status === 201 || reply.status === 400 || reply.status === 409, `round ${round}: ${reply.status} ${reply.body}`);
    if (reply.status === 201 && reply.json.name) await server.request('DELETE', `/api/fonts/${reply.json.key}`);
  }
  assert.equal((await server.request('GET', '/api/fonts')).status, 200, server.log());
  assert.equal(server.child.exitCode, null, server.log());
});

test('a title in an uploaded font is exported in that font, also after the font is gone', async () => {
  const added = (await upload(bundled('Pacifico-400.ttf'), 'script.ttf')).json;
  const own = await project(added.key);
  const fallback = await project('custom-ffffffffffffffff', { name: 'Unknown font' });
  const same = await project('Pacifico-400', { name: 'Bundled twin' });

  const [a, b, c] = await Promise.all([start(own.id), start(fallback.id), start(same.id)]);
  const mine = await firstFrame(a, 'own.mp4');
  const other = await firstFrame(b, 'fallback.mp4');
  const twin = await firstFrame(c, 'twin.mp4');
  assert.ok(differing(mine, other) > 800, `${differing(mine, other)} pixels differ from the fallback font`);
  // the same face as the bundled one (which may sit a pixel or two higher or lower)
  assert.ok(differing(mine, twin) < differing(mine, other) / 2, `${differing(mine, twin)} against ${differing(mine, other)}`);

  // a font in use cannot be deleted
  const refused = await server.request('DELETE', `/api/fonts/${added.key}`);
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /My video/);

  // an export keeps what it was started with
  const late = await start(own.id);
  assert.equal((await server.request('DELETE', `/api/projects/${own.id}`)).status, 204);
  assert.equal((await server.request('DELETE', `/api/fonts/${added.key}`)).status, 204);
  assert.equal((await server.request('GET', `/api/fonts/${added.key}/file`)).status, 404);
  assert.ok(differing(await firstFrame(late, 'late.mp4'), mine) < 50);
  assert.equal((await server.request('DELETE', `/api/fonts/${added.key}`)).status, 404);
});

test('uploaded fonts are still there after a restart', async () => {
  const added = (await upload(bundled('Oswald-600.ttf'), 'tall.ttf')).json;
  await server.stop();
  server = await startServer(dataDir);
  assert.ok((await list()).some((f: any) => f.key === added.key));
  assert.equal((await server.request('GET', `/api/fonts/${added.key}/file`)).status, 200);
});
