import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { make, probe, projectBody, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('media');
const files = work.dir;
let server: Server;

before(async () => {
  server = await startServer(path.join(work.dir, 'data'));
});
after(async () => {
  await server?.stop();
  work.remove();
});

const add = async (name: string) => server.add(await make(files, name));

test('every kind of file is classified and measured', async () => {
  const cases: [string, string, number | null, number | null, number | null, boolean][] = [
    // file, type, width, height, duration, hasAudio
    ['video.mp4', 'video', 640, 360, 3, true],
    ['rotated.mov', 'video', 360, 640, 3, true],
    ['silent.mp4', 'video', 320, 240, 2, false],
    ['vfr.mp4', 'video', 320, 240, 4.93, false],
    ['recording.webm', 'video', 320, 240, 2, true],
    ['anim.gif', 'video', 200, 120, 1, false],
    ['still.gif', 'image', 200, 120, null, false],
    ['photo.jpg', 'image', 1200, 800, null, false],
    ['alpha.png', 'image', 400, 300, null, false],
    ['music.mp3', 'audio', null, null, 4, true],
    ['cover.mp3', 'audio', null, null, 4, true],
    ['sound.wav', 'audio', null, null, 2, true],
    ['sound.flac', 'audio', null, null, 2, true],
    ['sound.m4a', 'audio', null, null, 2, true],
    ['sound.ogg', 'audio', null, null, 2, true],
  ];
  // all at once, like a whole shoot dropped onto the window
  const added = await Promise.all(cases.map(([name]) => add(name)));
  for (const [i, [name, type, width, height, duration, hasAudio]] of cases.entries()) {
    const item = added[i];
    assert.equal(item.type, type, name);
    assert.equal(item.name, name);
    assert.equal(item.width, width, `${name} width`);
    assert.equal(item.height, height, `${name} height`);
    assert.equal(item.hasAudio, hasAudio, `${name} hasAudio`);
    if (duration === null) assert.equal(item.duration, null, name);
    else assert.ok(Math.abs(item.duration - duration) < 0.15, `${name} duration ${item.duration}`);
    assert.ok(typeof item.id === 'string' && item.createdAt, name);
  }
  for (const item of added) {
    const done = await server.ready(item.id);
    assert.equal(done.status, 'ready', `${item.name}: ${done.error}`);
    assert.equal(done.progress, 1);
  }
  const list = await server.request('GET', '/api/media');
  assert.equal(list.status, 200);
  assert.equal(list.json.media.length, cases.length);
  const times = list.json.media.map((m: any) => m.createdAt);
  assert.deepEqual(times, [...times].sort(), 'oldest first');
});

test('derived files of a video', async () => {
  const item = await add('video.mp4');
  await server.ready(item.id);
  const get = (part: string) => server.request('GET', `/api/media/${item.id}/${part}`);

  const proxy = await get('proxy');
  assert.equal(proxy.status, 200);
  assert.equal(proxy.headers.get('content-type'), 'video/mp4');

  const index = await get('index');
  assert.equal(index.status, 200);
  assert.match(index.json.codec, /^avc1\.[0-9a-f]{6}$/);
  assert.equal(index.json.frames, 90);
  assert.equal(index.json.fps, 30);
  assert.equal(index.json.sizes.length, 90);
  assert.equal(index.json.offsets.length, 90);
  assert.ok(index.json.keys.length >= 1 && index.json.keys[0] === 0);
  assert.ok(Buffer.from(index.json.description, 'base64').length > 8);
  // every picture lies inside the preview file
  for (let i = 0; i < 90; i++) assert.ok(index.json.offsets[i] + index.json.sizes[i] <= proxy.body.length);

  const audio = await get('audio');
  assert.equal(audio.status, 200);
  assert.ok(Math.abs(audio.body.length - 3 * 48000 * 4) <= 4096 * 4, `pcm ${audio.body.length}`);
  const peaks = await get('peaks');
  assert.ok(peaks.body.length >= 295 && peaks.body.length <= 305, `peaks ${peaks.body.length}`);
  assert.equal((await get('analysis')).status, 200);
  const thumb = await get('thumbnail');
  assert.equal(thumb.headers.get('content-type'), 'image/jpeg');
  assert.ok(item.id && thumb.body[0] === 0xff && thumb.body[1] === 0xd8);
  const done = (await server.request('GET', `/api/media/${item.id}`)).json;
  assert.ok(done.filmstrip, 'filmstrip described');
  const sheet = await get('strip/0');
  assert.equal(sheet.status, 200);
  assert.equal(sheet.headers.get('content-type'), 'image/jpeg');
  assert.equal((await get('strip/999')).status, 404);
  assert.equal((await get('strip/abc')).status, 404);
});

test('range requests', async () => {
  const source = readFileSync(await make(files, 'video.mp4'));
  const item = await server.add(await make(files, 'video.mp4'), 'ranges "ü" .mp4');
  const url = `/api/media/${item.id}/file`;
  const size = source.length;

  const whole = await server.request('GET', url);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal(whole.headers.get('content-type'), 'video/mp4');
  assert.ok(whole.body.equals(source), 'the original comes back unchanged');

  const range = async (value: string) => server.request('GET', url, { headers: { range: value } });
  for (const [header, from, to] of [
    ['bytes=0-99', 0, 99],
    ['bytes=100-100', 100, 100],
    [`bytes=${size - 10}-`, size - 10, size - 1],
    ['bytes=-25', size - 25, size - 1],
    [`bytes=-${size * 2}`, 0, size - 1],
    [`bytes=5-${size * 2}`, 5, size - 1],
  ] as const) {
    const r = await range(header);
    assert.equal(r.status, 206, header);
    assert.equal(r.headers.get('content-range'), `bytes ${from}-${to}/${size}`, header);
    assert.equal(r.headers.get('content-length'), String(to - from + 1), header);
    assert.ok(r.body.equals(source.subarray(from, to + 1)), header);
  }
  for (const header of [`bytes=${size}-`, 'bytes=999999999-', 'bytes=-0']) {
    const r = await range(header);
    assert.equal(r.status, 416, header);
    assert.equal(r.headers.get('content-range'), `bytes */${size}`, header);
    assert.ok(r.json.error);
  }
  // a range this server does not understand is ignored
  for (const header of ['items=0-1', 'bytes=abc', 'bytes=5-1', 'bytes=0-1,4-5']) {
    assert.equal((await range(header)).status, 200, header);
  }
  const head = await server.request('HEAD', url);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), String(size));
  assert.equal(head.body.length, 0);

  const download = await server.request('GET', `${url}?download`);
  assert.match(download.headers.get('content-disposition') ?? '', /^attachment;/);
});

test('broken and unsupported files are refused with a message', async () => {
  const video = readFileSync(await make(files, 'video.mp4'));
  const jpg = readFileSync(await make(files, 'photo.jpg'));
  const png = readFileSync(await make(files, 'alpha.png'));
  const mp3 = readFileSync(await make(files, 'music.mp3'));
  const flac = readFileSync(await make(files, 'sound.flac'));
  const webm = readFileSync(await make(files, 'recording.webm'));
  const damaged = (data: Buffer, from: number, to: number) => {
    const copy = Buffer.from(data);
    randomBytes(Math.floor(data.length * to) - Math.floor(data.length * from)).copy(copy, Math.floor(data.length * from));
    return copy;
  };
  const half = (data: Buffer) => data.subarray(0, data.length >> 1);
  const before = (await server.request('GET', '/api/media')).json.media.length;
  const cases: [string, Uint8Array | string][] = [
    ['empty.mp4', Buffer.alloc(0)],
    ['random.mp4', randomBytes(100000)],
    ['zeros.mp4', Buffer.alloc(100000)],
    ['notes.txt', 'just some words\n'.repeat(100)],
    ['drawing.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'],
    ['subs.srt', '1\n00:00:00,000 --> 00:00:01,000\nHello\n'],
    ['list.m3u8', '#EXTM3U\n#EXTINF:1,\n/etc/passwd\n#EXT-X-ENDLIST\n'],
    ['concat.mp4', "ffconcat version 1.0\nfile '/etc/passwd'\n"],
    ['archive.zip', Buffer.concat([Buffer.from('PK\x03\x04'), randomBytes(5000)])],
    ['cut.mp4', half(video)],
    ['cut.jpg', half(jpg)],
    ['cut.png', half(png)],
    ['cut.flac', half(flac)],
    ['cut.webm', half(webm).subarray(0, 300)],
    ['header.mp4', video.subarray(0, 40)],
    ['signature.png', png.subarray(0, 8)],
    ['damaged.png', damaged(png, 0.3, 0.9)],
    ['damaged.mp3', damaged(mp3, 0.02, 0.99)],
    ['damaged.mp4', damaged(video, 0.02, 0.6)],
  ];
  for (const [name, data] of cases) {
    const reply = await server.upload(typeof data === 'string' ? Buffer.from(data) : data, name);
    assert.equal(reply.status, 400, `${name}: ${reply.body.toString().slice(0, 200)}`);
    assert.ok(typeof reply.json.error === 'string' && reply.json.error.length > 5, name);
  }
  assert.equal((await server.request('GET', '/api/media')).json.media.length, before, 'nothing was added');
  assert.deepEqual(readdirSync(path.join(server.dataDir, 'uploads')), [], 'no temporary files left');
});

/** writes raw HTTP and returns whatever the server answers within a moment */
function raw(head: string, body?: Uint8Array, wait = 1500): Promise<string> {
  return new Promise((resolve) => {
    let answer = '';
    const socket = connect(server.port, '127.0.0.1', () => {
      socket.write(head);
      if (body) socket.write(body);
    });
    socket.on('data', (d) => (answer += d));
    socket.on('error', () => {});
    const done = () => {
      socket.destroy();
      resolve(answer);
    };
    socket.on('end', done);
    setTimeout(done, wait);
  });
}

test('uploads over 2 GB are refused before they are read', async () => {
  const tooBig = 2 * 1024 ** 3 + 1;
  const plain = await raw(`POST /api/media?name=big HTTP/1.1\r\nHost: x\r\nContent-Length: ${tooBig}\r\n\r\n`);
  assert.match(plain, /^HTTP\/1\.1 413/);
  assert.match(plain, /"error"/);
  const expecting = await raw(`POST /api/media?name=big HTTP/1.1\r\nHost: x\r\nContent-Length: ${tooBig}\r\nExpect: 100-continue\r\n\r\n`);
  assert.match(expecting, /^HTTP\/1\.1 413/);
});

test('an aborted upload leaves nothing behind', async () => {
  const before = (await server.request('GET', '/api/media')).json.media.length;
  const video = readFileSync(await make(files, 'video.mp4'));
  await raw(`POST /api/media?name=half HTTP/1.1\r\nHost: x\r\nContent-Length: ${video.length}\r\n\r\n`, video.subarray(0, video.length >> 1), 300);
  await raw(`POST /api/media?name=chunk HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n400\r\n`, video.subarray(0, 1024), 300);
  await sleep(300);
  assert.deepEqual(readdirSync(path.join(server.dataDir, 'uploads')), []);
  assert.equal((await server.request('GET', '/api/media')).json.media.length, before);
  assert.equal((await server.request('GET', '/api/system')).status, 200);
});

test('a download the client gives up on does not hurt the server', async () => {
  const item = await add('video.mp4');
  for (let i = 0; i < 20; i++) {
    const controller = new AbortController();
    const res = await fetch(`${server.url}/api/media/${item.id}/file`, { signal: controller.signal });
    controller.abort();
    await res.arrayBuffer().catch(() => {});
  }
  assert.equal((await server.request('GET', '/api/system')).status, 200);
});

test('rename', async () => {
  const item = await add('sound.wav');
  const ok = await server.request('PATCH', `/api/media/${item.id}`, { body: { name: 'Intro jingle' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.name, 'Intro jingle');
  assert.equal((await server.request('GET', `/api/media/${item.id}`)).json.name, 'Intro jingle');
  for (const body of [{ name: '' }, { name: '   ' }, { name: 5 }, {}, []]) {
    assert.equal((await server.request('PATCH', `/api/media/${item.id}`, { body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await server.request('PATCH', `/api/media/${item.id}`, { raw: '{nope' })).status, 400);
  assert.equal((await server.request('PATCH', '/api/media/m_missing', { body: { name: 'x' } })).status, 404);
});

test('delete: 204, 404, and 409 while a project uses the file', async () => {
  const item = await add('photo.jpg');
  const other = await add('alpha.png');
  const project = (
    await server.request('POST', '/api/projects', {
      body: projectBody({ clips: [{ id: 'c1', mediaId: item.id, start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0 }], extra: { logo: { mediaId: other.id } } }),
    })
  ).json;
  for (const id of [item.id, other.id]) {
    const refused = await server.request('DELETE', `/api/media/${id}`);
    assert.equal(refused.status, 409);
    assert.match(refused.json.error, /My video/);
    assert.equal((await server.request('GET', `/api/media/${id}`)).status, 200);
  }
  assert.equal((await server.request('DELETE', `/api/projects/${project.id}`)).status, 204);
  assert.equal((await server.request('DELETE', `/api/media/${item.id}`)).status, 204);
  assert.equal((await server.request('DELETE', `/api/media/${item.id}`)).status, 404);
  assert.equal((await server.request('GET', `/api/media/${item.id}`)).status, 404);
  assert.equal((await server.request('GET', `/api/media/${item.id}/file`)).status, 404);
  assert.ok(!readdirSync(path.join(server.dataDir, 'media')).includes(item.id));
});

test('delete while the file is still being processed', async () => {
  const item = await add('video.mp4');
  assert.equal((await server.request('DELETE', `/api/media/${item.id}`)).status, 204);
  await sleep(1500);
  assert.equal((await server.request('GET', `/api/media/${item.id}`)).status, 404);
  assert.ok(!readdirSync(path.join(server.dataDir, 'media')).some((n) => n.startsWith(item.id)));
  const next = await add('sound.wav');
  assert.equal((await server.ready(next.id)).status, 'ready');
});

test('freeze frame', async () => {
  const item = await add('rotated.mov');
  for (const time of [0, 1.5, 2.999]) {
    const reply = await server.request('POST', `/api/media/${item.id}/frame`, { body: { time } });
    assert.equal(reply.status, 201, `${time}: ${reply.body.toString()}`);
    assert.equal(reply.json.type, 'image');
    assert.equal(reply.json.width, 360);
    assert.equal(reply.json.height, 640);
  }
  for (const body of [{}, { time: -1 }, { time: 'soon' }, { time: null }, { time: 100 }]) {
    assert.equal((await server.request('POST', `/api/media/${item.id}/frame`, { body })).status, 400, JSON.stringify(body));
  }
  const sound = await add('sound.wav');
  assert.equal((await server.request('POST', `/api/media/${sound.id}/frame`, { body: { time: 0 } })).status, 400);
  assert.equal((await server.request('POST', '/api/media/m_missing/frame', { body: { time: 0 } })).status, 404);
});

test('a recording without a duration still gets a frame index', async () => {
  const item = await add('recording.webm');
  assert.equal((await server.ready(item.id)).status, 'ready');
  const index = (await server.request('GET', `/api/media/${item.id}/index`)).json;
  assert.ok(Math.abs(index.frames - 60) <= 1, `frames ${index.frames}`);
});

test('the preview of an upright phone video is upright', async () => {
  const item = await add('rotated.mov');
  await server.ready(item.id);
  const proxy = await server.request('GET', `/api/media/${item.id}/proxy`);
  const file = path.join(files, 'proxy-rotated.mp4');
  writeFileSync(file, proxy.body);
  const video = (await probe(file)).streams.find((s: any) => s.codec_type === 'video');
  assert.equal(video.width, 360);
  assert.equal(video.height, 640);
});
