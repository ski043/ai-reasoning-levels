// Static files, odd requests and the small endpoints.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { SFX } from '../../shared/sfx.ts';
import { make, ROOT, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('server');
let server: Server;

before(async () => {
  server = await startServer(path.join(work.dir, 'data'));
});
after(async () => {
  await server?.stop();
  work.remove();
});

function raw(request: string): Promise<string> {
  return new Promise((resolve) => {
    let answer = '';
    const socket = connect(server.port, '127.0.0.1', () => socket.write(request));
    socket.on('data', (d) => (answer += d));
    socket.on('error', () => {});
    const done = () => {
      socket.destroy();
      resolve(answer);
    };
    socket.on('close', done);
    setTimeout(done, 700);
  });
}

test('serves the app and the fonts', async () => {
  const dist = path.join(ROOT, 'web', 'dist', 'index.html');
  for (const url of ['/', '/?project=abc', '/index.html']) {
    const reply = await server.request('GET', url);
    if (existsSync(dist)) {
      assert.equal(reply.status, 200, url);
      assert.match(reply.headers.get('content-type') ?? '', /^text\/html/);
      assert.ok(reply.body.equals(readFileSync(dist)));
    } else assert.equal(reply.status, 503, url);
  }
  const fonts = path.join(ROOT, 'assets', 'fonts');
  const font = readdirSync(fonts).find((f) => /\.(ttf|otf|woff2?)$/i.test(f))!;
  const reply = await server.request('GET', `/fonts/${encodeURIComponent(font)}`);
  assert.equal(reply.status, 200);
  assert.equal(reply.body.length, statSync(path.join(fonts, font)).size);
  assert.match(reply.headers.get('content-type') ?? '', /^font\//);
  assert.equal((await server.request('GET', '/fonts/none.ttf')).status, 404);
  assert.equal((await server.request('GET', '/nothing/here')).status, 404);
});

test('no path leads out of the public folders', async () => {
  const attempts = [
    '/../package.json',
    '/fonts/../../package.json',
    '/fonts/..%2f..%2fpackage.json',
    '/fonts/%2e%2e/%2e%2e/package.json',
    '/fonts/%2e%2e%2f%2e%2e%2fpackage.json',
    '/assets/..%2f..%2f..%2fpackage.json',
    '/..%2f..%2fpackage.json',
    '/%2e%2e/%2e%2e/etc/passwd',
    '/fonts//etc/passwd',
    '//etc/passwd',
    '/fonts/..\\..\\package.json',
    '/fonts/%5c..%5c..%5cpackage.json',
    '/fonts/%00',
    '/api/media/..%2f..%2fdb.sqlite',
    '/api/media/%2e%2e/file',
  ];
  for (const attempt of attempts) {
    // sent raw: a client library would tidy the address up first
    const answer = await raw(`GET ${attempt} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
    assert.match(answer, /^HTTP\/1\.1 (400|404|503)/, `${attempt}: ${answer.slice(0, 200)}`);
    assert.ok(!answer.includes('"dependencies"') && !answer.includes('root:'), attempt);
  }
});

test('garbage on the wire does not stop the server', async () => {
  for (const request of [
    'NOT HTTP\r\n\r\n',
    'GET /api/system HTTP/9.9\r\n\r\n',
    'GET http://[ HTTP/1.1\r\nHost: x\r\n\r\n',
    'GET /api/system HTTP/1.1\r\nHost: x\r\nContent-Length: abc\r\n\r\n',
    `GET /${'a'.repeat(100000)} HTTP/1.1\r\nHost: x\r\n\r\n`,
    'BREW /api/media HTTP/1.1\r\nHost: x\r\n\r\n',
    'OPTIONS * HTTP/1.1\r\nHost: x\r\n\r\n',
    'CONNECT x:1 HTTP/1.1\r\nHost: x\r\n\r\n',
  ]) await raw(request);
  await sleep(100);
  assert.equal((await server.request('GET', '/api/system')).status, 200, server.log());
});

test('system, errors and HEAD', async () => {
  const system = await server.request('GET', '/api/system');
  assert.equal(typeof system.json.captions, 'boolean');
  const head = await server.request('HEAD', '/api/media');
  assert.equal(head.status, 200);
  assert.equal(head.body.length, 0);
  const missing = await server.request('GET', '/api/nothing');
  assert.equal(missing.status, 404);
  assert.ok(missing.json.error);
  const method = await server.request('DELETE', '/api/media');
  assert.equal(method.status, 405);
  assert.ok(method.headers.get('allow'));
});

test('captions jobs', async () => {
  const { captions } = (await server.request('GET', '/api/system')).json;
  const sound = await server.add(await make(work.dir, 'sound.wav'));
  const silent = await server.add(await make(work.dir, 'silent.mp4'));
  const photo = await server.add(await make(work.dir, 'photo.jpg'));
  for (const item of [silent, photo]) {
    const reply = await server.request('POST', `/api/media/${item.id}/transcribe`);
    assert.ok([400, 503].includes(reply.status), `${reply.status} ${reply.body}`);
    assert.ok(reply.json.error);
  }
  assert.equal((await server.request('POST', '/api/media/nope/transcribe')).status, 404);
  const reply = await server.request('POST', `/api/media/${sound.id}/transcribe`);
  if (!captions) {
    assert.equal(reply.status, 503);
    assert.ok(reply.json.error);
  } else {
    assert.equal(reply.status, 202, reply.body.toString());
    assert.equal((await server.request('GET', `/api/jobs/${reply.json.id}`)).status, 200);
  }
  assert.equal((await server.request('GET', '/api/jobs/nope')).status, 404);
});

test('generated sounds and backgrounds are ordinary files', async () => {
  for (const sound of SFX.slice(0, 3)) {
    const reply = await server.request('POST', '/api/media/generate', { body: { kind: 'sfx', sound: sound.id } });
    assert.equal(reply.status, 201, `${sound.id}: ${reply.body}`);
  }
  const sfx = await server.request('POST', '/api/media/generate', { body: { kind: 'sfx', sound: SFX[0].id } });
  assert.equal(sfx.status, 201, sfx.body.toString());
  assert.equal(sfx.json.type, 'audio');
  assert.equal(sfx.json.origin, 'generated');
  assert.ok(sfx.json.duration > 0.05);
  const card = await server.request('POST', '/api/media/generate', { body: { kind: 'color', color: '#102030', color2: '#ff8800', angle: 45, width: 1280, height: 720 } });
  assert.equal(card.status, 201, card.body.toString());
  assert.equal(card.json.type, 'image');
  assert.equal(card.json.width, 1280);
  assert.equal(card.json.height, 720);
  for (const body of [
    {}, { kind: 'song' }, { kind: 'sfx' }, { kind: 'sfx', sound: '../etc/passwd' },
    { kind: 'color', color: 'reddish', width: 100, height: 100 },
    { kind: 'color', color: '#fff', width: 8, height: 100 },
    { kind: 'color', color: '#fff', width: 100000, height: 100000 },
    { kind: 'color', color: '#fff', width: 100.5, height: 100 },
  ]) {
    const reply = await server.request('POST', '/api/media/generate', { body });
    assert.equal(reply.status, 400, `${JSON.stringify(body)}: ${reply.body}`);
    assert.ok(reply.json.error);
  }
});
