import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { make, projectBody, scratch, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('projects');
let server: Server;
let video: string;
let silent: string;
let image: string;
let sound: string;

before(async () => {
  server = await startServer(path.join(work.dir, 'data'));
  const add = async (name: string) => (await server.add(await make(work.dir, name))).id as string;
  [video, silent, image, sound] = await Promise.all(['video.mp4', 'silent.mp4', 'photo.jpg', 'sound.wav'].map(add));
});
after(async () => {
  await server?.stop();
  work.remove();
});

const clip = (over: Record<string, unknown> = {}) => ({ id: 'c1', mediaId: video, start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0, ...over });
const title = (over: Record<string, unknown> = {}) => ({ id: 't1', text: 'Hello', start: 0.5, end: 3, x: 0.5, y: 0.8, size: 0.1, color: '#ffffff', ...over });
const create = async (over: Record<string, unknown> = {}) => {
  const reply = await server.request('POST', '/api/projects', { body: projectBody(over) });
  assert.equal(reply.status, 201, reply.body.toString());
  return reply.json;
};

test('create, read, list, save and delete', async () => {
  const first = await create({ name: 'First', clips: [clip()], titles: [title()] });
  assert.equal(first.version, 1);
  assert.ok(first.id);
  assert.equal(first.clips[0].out, 2);
  const second = await create({ name: 'Second' });
  const list = (await server.request('GET', '/api/projects')).json.projects;
  assert.deepEqual(list.map((p: any) => p.name), ['First', 'Second'], 'oldest first');

  const read = await server.request('GET', `/api/projects/${first.id}`);
  assert.equal(read.status, 200);
  assert.deepEqual(read.json, first);

  const saved = await server.request('PUT', `/api/projects/${first.id}`, { body: { ...first, name: 'Renamed' } });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.version, 2);
  assert.equal(saved.json.name, 'Renamed');
  // saving makes it no younger
  assert.equal((await server.request('GET', '/api/projects')).json.projects[0].id, first.id);

  const stale = await server.request('PUT', `/api/projects/${first.id}`, { body: { ...first, name: 'Stale' } });
  assert.equal(stale.status, 409);
  assert.ok(stale.json.error);
  const future = await server.request('PUT', `/api/projects/${first.id}`, { body: { ...first, version: 99 } });
  assert.equal(future.status, 409);
  assert.equal((await server.request('GET', `/api/projects/${first.id}`)).json.name, 'Renamed');

  assert.equal((await server.request('DELETE', `/api/projects/${second.id}`)).status, 204);
  assert.equal((await server.request('DELETE', `/api/projects/${second.id}`)).status, 404);
  assert.equal((await server.request('GET', `/api/projects/${second.id}`)).status, 404);
  assert.equal((await server.request('PUT', `/api/projects/${second.id}`, { body: second })).status, 404);
});

test('a project with only the fields of the specification is accepted', async () => {
  const project = await create({
    clips: [clip({ in: 0.5, out: 2.5 }), clip({ id: 'c2', mediaId: image, start: 2, in: 0, out: 4 }), clip({ id: 'c3', mediaId: silent, start: 7, out: 2 })],
    audio: [
      clip({ id: 'a1', mediaId: sound, volume: 0.3, out: 2 }),
      clip({ id: 'a2', mediaId: video, start: 0.2, volume: 2, out: 3.04 }),
      clip({ id: 'a3', mediaId: sound, start: 0.2, volume: 0, out: 2 }),
    ],
    titles: [title()],
  });
  assert.equal(project.clips.length, 3);
});

test('unknown fields come back untouched', async () => {
  const extra = { nested: { deep: [1, 'two', null, { three: 3.5 }] }, flag: false, text: 'äöü 漢字 🎬', zero: 0, empty: '' };
  const project = await create({
    plugin: extra,
    clips: [clip({ myClipNote: extra })],
    titles: [title({ myTitleNote: extra })],
  });
  for (const p of [project, (await server.request('GET', `/api/projects/${project.id}`)).json]) {
    assert.deepEqual(p.plugin, extra);
    assert.deepEqual(p.clips[0].myClipNote, extra);
    assert.deepEqual(p.titles[0].myTitleNote, extra);
  }
  const saved = await server.request('PUT', `/api/projects/${project.id}`, { body: project });
  assert.deepEqual(saved.json.plugin, extra);
});

test('the extensions of the editor are saved and returned', async () => {
  const body = {
    clips: [
      clip({
        speed: 2, muted: false, label: 'intro', out: 3,
        transform: { x: 0, y: 0, scale: 1.2, rotation: 0, opacity: 1, fit: 'cover' },
        color: { exposure: 0.1 }, look: null, transition: { type: 'dissolve', duration: 0.5 },
        keyframes: { scale: [{ t: 0, v: 1 }, { t: 1, v: 1.5, ease: 'easeInOut' }] },
      }),
    ],
    overlays: [clip({ id: 'o1', mediaId: image, track: 1, out: 2 })],
    captions: [{ id: 'k1', start: 0, end: 1, text: 'Hi there', words: [{ text: 'Hi', start: 0, end: 0.4 }] }],
    shapes: [{ id: 's1', type: 'rect', start: 0, end: 1, x: 0.5, y: 0.5, w: 0.2, h: 0.1, fill: '#ff0000' }],
    markers: [{ id: 'm1', t: 1, label: 'Chapter' }],
    captionStyle: { size: 0.05, mode: 'highlight' },
    tracks: { clips: { muted: true } },
    background: '#101010',
    ducking: { enabled: true, amount: 0.6 },
    masterVolume: 1.2,
  };
  const project = await create(body);
  for (const [key, value] of Object.entries(body)) assert.deepEqual(project[key], value, key);
});

test('invalid projects get 400 and a message', async () => {
  const cases: [string, Record<string, unknown>][] = [
    ['unknown media', { clips: [clip({ mediaId: 'm_nothing' })] }],
    ['no mediaId', { clips: [clip({ mediaId: undefined })] }],
    ['out before in', { clips: [clip({ in: 2, out: 1 })] }],
    ['empty part', { clips: [clip({ in: 1, out: 1 })] }],
    ['past the end of the file', { clips: [clip({ out: 3.2 })] }],
    ['negative in', { clips: [clip({ in: -0.5 })] }],
    ['negative start', { clips: [clip({ start: -1 })] }],
    ['start as text', { clips: [clip({ start: '0' })] }],
    ['volume too high', { clips: [clip({ volume: 2.1 })] }],
    ['negative volume', { clips: [clip({ volume: -0.1 })] }],
    ['negative fade', { clips: [clip({ fadeIn: -1 })] }],
    ['missing volume', { clips: [clip({ volume: undefined })] }],
    ['overlap', { clips: [clip(), clip({ id: 'c2', start: 1.9 })] }],
    ['duplicate id', { clips: [clip(), clip({ start: 5 })] }],
    ['duplicate id across tracks', { clips: [clip()], titles: [title({ id: 'c1' })] }],
    ['sound on the video track', { clips: [clip({ mediaId: sound })] }],
    ['picture on the audio track', { audio: [clip({ mediaId: image })] }],
    ['silent video as sound', { audio: [clip({ mediaId: silent })] }],
    ['picture with an in point', { clips: [clip({ mediaId: image, in: 1, out: 3 })] }],
    ['overlay without a track', { overlays: [clip()] }],
    ['title that ends before it starts', { titles: [title({ start: 2, end: 1 })] }],
    ['title without text', { titles: [title({ text: undefined })] }],
    ['title of size 0', { titles: [title({ size: 0 })] }],
    ['clips not a list', { clips: {} }],
    ['clips missing', { clips: undefined }],
    ['audio missing', { audio: undefined }],
    ['titles missing', { titles: undefined }],
    ['clip not an object', { clips: [null] }],
    ['name not text', { name: 7 }],
    ['width 0', { width: 0 }],
    ['width not whole', { width: 640.5 }],
    ['height too large', { height: 100000 }],
    ['fps 0', { fps: 0 }],
    ['fps as text', { fps: '30' }],
    ['unknown transition', { clips: [clip({ transition: { type: 'explode', duration: 1 } })] }],
    ['speed 0', { clips: [clip({ speed: 0 })] }],
  ];
  const before = (await server.request('GET', '/api/projects')).json.projects.length;
  const good = await create({ clips: [clip()] });
  for (const [name, over] of cases) {
    const post = await server.request('POST', '/api/projects', { body: projectBody(over) });
    assert.equal(post.status, 400, `POST ${name}: ${post.body.toString()}`);
    assert.ok(typeof post.json.error === 'string' && post.json.error.length > 5, name);
    const put = await server.request('PUT', `/api/projects/${good.id}`, { body: { ...projectBody(over), version: 1 } });
    assert.equal(put.status, 400, `PUT ${name}: ${put.body.toString()}`);
  }
  assert.equal((await server.request('GET', '/api/projects')).json.projects.length, before + 1);
  assert.equal((await server.request('GET', `/api/projects/${good.id}`)).json.version, 1, 'a refused save changes nothing');
});

test('malformed bodies get 400', async () => {
  const project = await create();
  for (const raw of ['', '{', 'nonsense', '[1,2', '"text"', '[]', 'null', '42', '{"name":NaN}', '﻿']) {
    const post = await server.request('POST', '/api/projects', { raw, headers: { 'content-type': 'application/json' } });
    assert.equal(post.status, 400, `POST ${JSON.stringify(raw)}`);
    assert.ok(post.json.error);
    const put = await server.request('PUT', `/api/projects/${project.id}`, { raw, headers: { 'content-type': 'application/json' } });
    assert.equal(put.status, 400, `PUT ${JSON.stringify(raw)}`);
  }
  assert.equal((await server.request('PUT', `/api/projects/${project.id}`, { body: projectBody() })).status, 400, 'no version');
  const huge = await server.request('POST', '/api/projects', { raw: `{"name":"${'x'.repeat(40 * 1024 * 1024)}"}` });
  assert.equal(huge.status, 413);
  assert.equal((await server.request('GET', '/api/system')).status, 200);
});

test('of many saves based on one version exactly one wins', async () => {
  const project = await create({ clips: [clip()] });
  for (let round = 1; round <= 3; round++) {
    const current = (await server.request('GET', `/api/projects/${project.id}`)).json;
    assert.equal(current.version, round);
    const replies = await Promise.all(
      Array.from({ length: 40 }, (_, i) => server.request('PUT', `/api/projects/${project.id}`, { body: { ...current, name: `writer ${i}` } })),
    );
    const winners = replies.filter((r) => r.status === 200);
    assert.equal(winners.length, 1, `round ${round}: ${replies.map((r) => r.status)}`);
    assert.equal(replies.filter((r) => r.status === 409).length, 39);
    const stored = (await server.request('GET', `/api/projects/${project.id}`)).json;
    assert.equal(stored.version, round + 1);
    assert.equal(stored.name, winners[0].json.name);
  }
});

test('many projects made at once', async () => {
  const before = (await server.request('GET', '/api/projects')).json.projects.length;
  const made = await Promise.all(Array.from({ length: 50 }, (_, i) => create({ name: `p${i}` })));
  assert.equal(new Set(made.map((p) => p.id)).size, 50);
  assert.equal((await server.request('GET', '/api/projects')).json.projects.length, before + 50);
});

test('things that do not exist', async () => {
  for (const [method, url] of [
    ['GET', '/api/projects/nope'],
    ['DELETE', '/api/projects/nope'],
    ['PUT', '/api/projects/nope'],
    ['GET', '/api/media/nope'],
    ['GET', '/api/media/nope/file'],
    ['GET', '/api/media/nope/proxy'],
    ['GET', '/api/media/nope/thumbnail'],
    ['DELETE', '/api/media/nope'],
    ['GET', '/api/exports/nope'],
    ['GET', '/api/exports/nope/file'],
    ['DELETE', '/api/exports/nope'],
    ['POST', '/api/exports/nope/remove'],
    ['POST', '/api/projects/nope/exports'],
    ['GET', '/api/jobs/nope'],
    ['GET', '/api/nothing'],
    ['GET', '/api'],
    ['GET', '/api/media/%2e%2e%2f%2e%2e%2fpackage.json/file'],
    ['GET', '/api/projects/%00'],
    ['GET', `/api/projects/${"'; DROP TABLE projects;--".replaceAll(' ', '%20')}`],
  ]) {
    const reply = await server.request(method, url, method === 'PUT' ? { body: projectBody({ version: 1 }) } : {});
    assert.equal(reply.status, 404, `${method} ${url}: ${reply.status} ${reply.body.toString().slice(0, 100)}`);
    assert.ok(reply.json.error, url);
  }
  const garbled = await server.request('GET', '/api/projects/%zz');
  assert.equal(garbled.status, 400);
  assert.ok(garbled.json.error);
  const wrong = await server.request('PATCH', '/api/projects');
  assert.equal(wrong.status, 405);
  assert.ok(wrong.headers.get('allow')?.includes('POST'));
});
