// Who the server listens to, who it answers, and that it is alone with its data folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { request as httpRequest } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { socketPair } from '../../server/render/pipes.ts';
import { make, projectBody, scratch, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('security');
const data = path.join(work.dir, 'data');
let server: Server;

before(async () => {
  server = await startServer(data);
});
after(async () => {
  await server?.stop();
  work.remove();
});

/** a request whose Host and Origin are exactly as given (fetch will not send a false Host) */
function send(method: string, route: string, headers: Record<string, string>, body = ''): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: server.port, method, path: route, headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) } }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode!, json: text.startsWith('{') ? JSON.parse(text) : undefined }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

const projects = async () => (await server.request('GET', '/api/projects')).json.projects.length as number;

test('another website cannot change anything', async () => {
  const before = await projects();
  const body = JSON.stringify(projectBody());
  const own = `http://127.0.0.1:${server.port}`;
  for (const origin of ['https://evil.example', 'http://localhost:1', `http://localhost:${server.port}`, 'null']) {
    const reply = await send('POST', '/api/projects', { host: `127.0.0.1:${server.port}`, origin, 'content-type': 'text/plain' }, body);
    assert.equal(reply.status, 403, origin);
    assert.equal(typeof reply.json.error, 'string');
  }
  assert.equal(await projects(), before);
  const made = await send('POST', '/api/projects', { host: `127.0.0.1:${server.port}`, origin: own }, body);
  assert.equal(made.status, 201, 'the editor itself');
  assert.equal((await send('POST', '/api/projects', { host: `localhost:${server.port}`, origin: `http://localhost:${server.port}` }, body)).status, 201);
  assert.equal((await send('POST', '/api/projects', { host: `[::1]:${server.port}`, origin: `http://[::1]:${server.port}` }, body)).status, 201);
  assert.equal((await send('POST', '/api/projects', { host: `127.0.0.1:${server.port}` }, body)).status, 201, 'a program without Origin');
  for (const [method, route] of [['PUT', `/api/projects/${made.json.id}`], ['DELETE', `/api/projects/${made.json.id}`], ['POST', `/api/projects/${made.json.id}/exports`]]) {
    const reply = await send(method, route, { host: `127.0.0.1:${server.port}`, origin: 'http://evil.example' }, body);
    assert.equal(reply.status, 403, `${method} ${route}`);
  }
  assert.equal((await server.request('GET', `/api/projects/${made.json.id}`)).json.version, 1);
  // a refused upload is read and thrown away, and nothing is added
  const upload = await send('POST', '/api/media?name=x.jpg', { host: `127.0.0.1:${server.port}`, origin: 'http://evil.example' }, 'x'.repeat(2_000_000));
  assert.equal(upload.status, 403);
  assert.deepEqual((await server.request('GET', '/api/media')).json.media, []);
});

test('a domain name pointed at this computer reads nothing (DNS rebinding)', async () => {
  for (const host of [`evil.example:${server.port}`, 'localhost.evil.example', '127.0.0.1.nip.io', 'evil.example/x']) {
    for (const route of ['/api/projects', '/api/media', '/']) {
      assert.equal((await send('GET', route, { host })).status, 403, `${host} ${route}`);
    }
  }
  for (const host of [`localhost:${server.port}`, `LOCALHOST.:${server.port}`, `127.0.0.1:${server.port}`, `[::1]:${server.port}`, `192.168.1.20:${server.port}`, os.hostname(), 'studio.local', 'x']) {
    assert.equal((await send('GET', '/api/projects', { host })).status, 200, host);
  }
});

/** whether anything accepts a connection there */
const reaches = (host: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ host, port, timeout: 3000 });
    const done = (answer: boolean) => {
      socket.destroy();
      resolve(answer);
    };
    socket.on('connect', () => done(true));
    socket.on('error', () => done(false));
    socket.on('timeout', () => done(false));
  });

const lanAddress = Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address;

test('listens on both loopback addresses only, unless HOST says otherwise', async () => {
  const open = await startServer(path.join(work.dir, 'listen'), { HOST: '' });
  try {
    assert.ok(await reaches('127.0.0.1', open.port));
    assert.ok(await reaches('::1', open.port), '"localhost" may mean ::1');
    assert.equal((await fetch(`http://localhost:${open.port}/api/system`)).status, 200);
    if (lanAddress) assert.equal(await reaches(lanAddress, open.port), false, 'not from the network');
  } finally {
    await open.stop();
  }
  const six = await startServer(path.join(work.dir, 'listen'), { HOST: '::1' });
  try {
    assert.ok(await reaches('::1', six.port));
    assert.equal(await reaches('127.0.0.1', six.port), false);
  } finally {
    await six.stop();
  }
  if (lanAddress) {
    const all = await startServer(path.join(work.dir, 'listen'), { HOST: '0.0.0.0' });
    try {
      assert.ok(await reaches(lanAddress, all.port));
    } finally {
      await all.stop();
    }
  }
});

test('a second server leaves the data folder of the first one alone', async () => {
  // an upload is under way on the first server
  const video = await make(work.dir, 'video.mp4');
  const { readFileSync } = await import('node:fs');
  const bytes = readFileSync(video);
  const socket = connect(server.port, '127.0.0.1');
  let answer = '';
  socket.on('data', (d) => (answer += d));
  socket.write(`POST /api/media?name=slow.mp4 HTTP/1.1\r\nHost: localhost\r\nContent-Length: ${bytes.length}\r\nConnection: close\r\n\r\n`);
  socket.write(bytes.subarray(0, 1000));
  await assert.rejects(startServer(data), /already running with the data folder/);
  socket.write(bytes.subarray(1000));
  await new Promise((resolve) => socket.on('close', resolve));
  assert.match(answer, /^HTTP\/1\.1 201 /);
});

test('the lock ends with the process, however it ends', async () => {
  const own = path.join(work.dir, 'locked');
  const first = await startServer(own);
  await first.stop('SIGKILL');
  const second = await startServer(own);
  await second.stop();
});

test('only our own connection becomes the frame pipe to ffmpeg', async () => {
  let stranger: ReturnType<typeof connect> | null = null;
  let strangerClosed: Promise<unknown> = Promise.resolve();
  const pair = await socketPair((port) => {
    // somebody else gets there first
    stranger = connect(port, '127.0.0.1');
    stranger.on('error', () => {});
    strangerClosed = new Promise((resolve) => stranger!.on('close', resolve));
  });
  assert.ok(pair);
  assert.equal(pair.far.remotePort, pair.near.localPort);
  stranger!.resume();
  await strangerClosed;
  // (the far end is meant for a child process: it does not read until told to)
  const got = new Promise<string>((resolve) => pair.far.once('data', (d) => resolve(String(d))));
  pair.far.resume();
  pair.near.write('frame');
  assert.equal(await got, 'frame');
  pair.near.destroy();
  pair.far.destroy();
});
