import assert from 'node:assert/strict';
import { request } from 'node:http';
import { after, before, describe, test } from 'node:test';
import type { ExportDetails, MediaItem, Project } from '../../shared/model/types.ts';
import { App, sleep, type Reply } from '../lib/app.ts';

/** SPEC.md, sentence by sentence. */

const app = new App();
let video: MediaItem;
let sound: MediaItem;
let image: MediaItem;
let silent: MediaItem;
before(async () => {
  await app.start();
  video = await app.upload('coded30.mp4');
  sound = await app.upload('beeps.wav');
  image = await app.upload('picture.png');
  silent = await app.upload('coded60.mp4');
});
after(() => app.stop());

const refused = (reply: Reply, status: number, hint?: RegExp) => {
  assert.equal(reply.status, status, JSON.stringify(reply.body));
  assert.deepEqual(typeof reply.body.error, 'string');
  assert.ok((reply.body.error as string).length > 8);
  assert.match(reply.headers.get('content-type')!, /^application\/json/);
  if (hint) assert.match(reply.body.error as string, hint);
};
const body = (more: Record<string, unknown> = {}) => ({ name: 'Film', width: 1280, height: 720, fps: 25, clips: [], audio: [], titles: [], ...more });
const clip = (more: Record<string, unknown> = {}) => ({ id: 'c1', mediaId: video.id, start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const title = (more: Record<string, unknown> = {}) => ({ id: 't1', text: 'Hi', start: 0, end: 2, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', ...more });

describe('media', () => {
  test('items have the described fields', () => {
    const pick = ({ name, type, duration, width, height, hasAudio }: MediaItem) => ({ name, type, duration, width, height, hasAudio });
    assert.deepEqual(pick(video), { name: 'coded30.mp4', type: 'video', duration: 8, width: 640, height: 360, hasAudio: true });
    assert.deepEqual(pick(sound), { name: 'beeps.wav', type: 'audio', duration: 10, width: null, height: null, hasAudio: true });
    assert.deepEqual(pick(image), { name: 'picture.png', type: 'image', duration: null, width: 800, height: 500, hasAudio: false });
    assert.equal(silent.hasAudio, false);
  });

  test('the list is in upload order', async () => {
    const { status, body: list } = await app.call<{ media: MediaItem[] }>('GET', '/api/media');
    assert.equal(status, 200);
    assert.deepEqual(list.media.slice(0, 4).map((m) => m.id), [video.id, sound.id, image.id, silent.id]);
  });

  test('names with special characters survive, paths do not', async () => {
    const m = await app.upload('picture.png', 'Übung & 100% „Größe“ 🎬.png');
    assert.equal(m.name, 'Übung & 100% „Größe“ 🎬.png');
    const evil = await app.upload('picture.png', '../../etc/x.png');
    assert.equal(evil.name, 'x.png');
    const nameless = await app.call<MediaItem>('POST', '/api/media', new Uint8Array((await app.bytes(`/api/media/${image.id}/file`)).data));
    assert.equal(nameless.status, 201);
    assert.ok(nameless.body.name.length > 0);
  });

  test('unusable files are refused', async () => {
    for (const data of ['', 'just text', '#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n', '<svg xmlns="http://www.w3.org/2000/svg"/>']) refused(await app.call('POST', '/api/media?name=x.mp4', data), 400);
    refused(await app.call('POST', '/api/media?name=x.mp4', new Uint8Array(200000).map((_, i) => (i * 7919) & 255)), 400);
    const { body: list } = await app.call<{ media: MediaItem[] }>('GET', '/api/media');
    assert.ok(list.media.every((m) => m.name !== 'x.mp4'));
  });

  test('files are delivered in parts', async () => {
    const where = `/api/media/${video.id}/file`;
    const all = await app.bytes(where);
    assert.equal(all.status, 200);
    assert.equal(all.headers.get('accept-ranges'), 'bytes');
    assert.equal(all.headers.get('content-type'), 'video/mp4');
    const size = all.data.length;
    const cases: [string, number, number, number][] = [['bytes=0-99', 206, 0, 100], ['bytes=100-', 206, 100, size], ['bytes=-50', 206, size - 50, size], [`bytes=10-${size + 999}`, 206, 10, size]];
    for (const [range, status, a, b] of cases) {
      const part = await app.bytes(where, { Range: range });
      assert.equal(part.status, status, range);
      assert.equal(part.headers.get('content-range'), `bytes ${a}-${b - 1}/${size}`);
      assert.deepEqual(part.data, all.data.subarray(a, b));
    }
    const outside = await app.bytes(where, { Range: `bytes=${size}-` });
    assert.equal(outside.status, 416);
    assert.equal(outside.headers.get('content-range'), `bytes */${size}`);
    const head = await fetch(app.url + where, { method: 'HEAD' });
    assert.deepEqual([head.status, Number(head.headers.get('content-length')), (await head.arrayBuffer()).byteLength], [200, size, 0]);
    assert.equal((await app.bytes(where, { 'If-None-Match': all.headers.get('etag')! })).status, 304);
  });

  test('deleting works only while no project uses the file', async () => {
    const m = await app.upload('beeps.wav', 'spare.wav');
    const p = await app.create({ audio: [clip({ mediaId: m.id })] as never });
    refused(await app.call('DELETE', `/api/media/${m.id}`), 409, /spare\.wav/);
    assert.equal((await app.call('GET', `/api/media/${m.id}/file`)).status, 200);
    assert.equal((await app.call('PUT', `/api/projects/${p.id}`, { ...p, audio: [] })).status, 200);
    const gone = await app.call('DELETE', `/api/media/${m.id}`);
    assert.deepEqual([gone.status, gone.body], [204, null]);
    refused(await app.call('DELETE', `/api/media/${m.id}`), 404);
    refused(await app.call('GET', `/api/media/${m.id}/file`), 404);
    // Extensions count as well.
    const n = await app.upload('picture.png', 'overlay.png');
    const q = await app.create({ overlays: [{ ...clip({ mediaId: n.id }), lane: 1 }] as never });
    refused(await app.call('DELETE', `/api/media/${n.id}`), 409);
    assert.equal((await app.call('DELETE', `/api/projects/${q.id}`)).status, 204);
    assert.equal((await app.call('DELETE', `/api/media/${n.id}`)).status, 204);
    // Another camera of a scene is used, too, even if it is not shown anywhere right now.
    const [main, camera, sound] = [await app.upload('tiny.mp4', 'main.mp4'), await app.upload('tiny.mp4', 'camera.mp4'), await app.upload('beeps.wav', 'sound.wav')];
    const scene = clip({ mediaId: main.id, out: 1, sound: { mediaId: sound.id, shift: 2 }, takes: [{ mediaId: main.id, shift: 0 }, { mediaId: camera.id, shift: 0 }] });
    const r = await app.create({ clips: [scene] as never });
    refused(await app.call('DELETE', `/api/media/${camera.id}`), 409, /camera\.mp4/);
    refused(await app.call('DELETE', `/api/media/${sound.id}`), 409, /sound\.wav/);
    assert.equal((await app.call('PUT', `/api/projects/${r.id}`, { ...r, clips: [{ ...scene, sound: undefined, takes: undefined }] })).status, 200);
    for (const free of [camera, sound]) assert.equal((await app.call('DELETE', `/api/media/${free.id}`)).status, 204);
    refused(await app.call('POST', '/api/projects', { ...r, clips: [scene] }), 400, /recording that does not exist/);
  });

  test('an interrupted upload leaves nothing behind', async () => {
    const count = async () => (await app.call<{ media: MediaItem[] }>('GET', '/api/media')).body.media.length;
    const before = await count();
    await new Promise<void>((resolve) => {
      const req = request(`${app.url}/api/media?name=cut.mp4`, { method: 'POST', headers: { 'Content-Length': 5_000_000 } });
      req.on('error', () => resolve());
      req.write(Buffer.alloc(100_000));
      setTimeout(() => req.destroy(), 100);
    });
    await sleep(300);
    assert.equal(await count(), before);
    const { readdirSync } = await import('node:fs');
    assert.deepEqual(readdirSync(`${app.dataDir}/uploads`), []);
  });
});

describe('projects', () => {
  test('a project comes back exactly as it was sent', async () => {
    const sent = body({
      clips: [clip({ in: 2.5, out: 6, fadeOut: 0.5 }), clip({ id: 'c2', mediaId: image.id, start: 5.25, in: 0, out: 3 })], audio: [clip({ id: 'a1', mediaId: sound.id, volume: 0.3 }), clip({ id: 'a2', start: 1 })],
      titles: [title({ text: 'Grüße\n„Welt“ 🎉' })],
      captions: ['not', 'our', 'format'], effects: { deep: [{ er: null }] }, speed: 'fast', overlays: [{ foo: 1 }], zoom: 1.25,
    });
    const made = await app.call<Project>('POST', '/api/projects', sent);
    assert.equal(made.status, 201);
    const { id, version, ...rest } = made.body;
    assert.equal(version, 1);
    assert.ok(typeof id === 'string' && id.length > 0);
    assert.deepEqual(rest, sent);
    assert.deepEqual((await app.call('GET', `/api/projects/${id}`)).body, made.body);
    const list = await app.call<{ projects: Project[] }>('GET', '/api/projects');
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.projects.at(-1), made.body);
  });

  test('saving needs the current version', async () => {
    const p = await app.create({ name: 'One' });
    const saved = await app.call<Project>('PUT', `/api/projects/${p.id}`, { ...p, name: 'Two', extra: [1] });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body, { ...p, version: 2, name: 'Two', extra: [1] });
    refused(await app.call('PUT', `/api/projects/${p.id}`, { ...p, name: 'Three' }), 409);
    refused(await app.call('PUT', `/api/projects/${p.id}`, { ...p, version: 3 }), 409);
    refused(await app.call('PUT', `/api/projects/${p.id}`, { ...p, version: undefined }), 400);
    refused(await app.call('PUT', `/api/projects/${p.id}`, { ...saved.body, clips: 'none' }), 400);
    assert.deepEqual((await app.call('GET', `/api/projects/${p.id}`)).body, saved.body);
  });

  test('only one of many simultaneous saves wins', async () => {
    const p = await app.create({});
    const replies = await Promise.all(Array.from({ length: 20 }, (_, i) => app.call<Project>('PUT', `/api/projects/${p.id}`, { ...p, name: `Name ${i}` })));
    assert.equal(replies.filter((r) => r.status === 200).length, 1);
    assert.equal(replies.filter((r) => r.status === 409).length, 19);
    const now = await app.call<Project>('GET', `/api/projects/${p.id}`);
    assert.equal(now.body.version, 2);
    assert.equal(now.body.name, replies.find((r) => r.status === 200)!.body.name);
  });

  test('invalid projects are refused', async () => {
    const wrong: [string, Record<string, unknown>][] = [
      ['unknown media', { clips: [clip({ mediaId: 'nope' })] }], ['outside the file', { clips: [clip({ out: 9 })] }], ['negative in', { clips: [clip({ in: -1 })] }],
      ['empty part', { clips: [clip({ in: 2, out: 2 })] }], ['turned part', { clips: [clip({ in: 3, out: 2 })] }], ['overlap', { clips: [clip(), clip({ id: 'c2', start: 1 })] }],
      ['too loud', { clips: [clip({ volume: 2.5 })] }], ['negative volume', { audio: [clip({ volume: -0.1 })] }], ['negative start', { clips: [clip({ start: -1 })] }], ['negative fade', { clips: [clip({ fadeIn: -1 })] }],
      ['text as number', { clips: [clip({ start: '0' })] }], ['missing field', { clips: [clip({ out: undefined })] }], ['no id', { clips: [clip({ id: undefined })] }],
      ['sound as clip', { clips: [clip({ mediaId: sound.id })] }], ['image as sound', { audio: [clip({ mediaId: image.id })] }], ['silent video as sound', { audio: [clip({ mediaId: silent.id })] }],
      ['image that starts late', { clips: [clip({ mediaId: image.id, in: 1, out: 2 })] }], ['title without text', { titles: [title({ text: undefined })] }], ['title that ends first', { titles: [title({ start: 3 })] }],
      ['title colour', { titles: [title({ color: 'nonsense' })] }], ['title size', { titles: [title({ size: 0 })] }], ['title place', { titles: [title({ x: null })] }],
      ['name', { name: 5 }], ['no name', { name: undefined }], ['width', { width: 0 }], ['broken width', { width: 100.5 }], ['fps', { fps: 0 }], ['fps text', { fps: '30' }], ['no clips', { clips: undefined }], ['clips object', { clips: {} }], ['clip number', { clips: [5] }],
    ];
    for (const [what, more] of wrong) {
      const reply = await app.call('POST', '/api/projects', body(more));
      assert.equal(reply.status, 400, `${what}: ${JSON.stringify(reply.body)}`);
      refused(reply, 400);
    }
    refused(await app.call('POST', '/api/projects', '{"name": '), 400);
    for (const raw of ['[]', 'null', '"text"', '']) refused(await app.call('POST', '/api/projects', raw), 400);
  });

  test('tolerant where the numbers are fine', async () => {
    const good = [
      { clips: [clip({ out: 8 }), clip({ id: 'c2', start: 8, out: 0.1 })] }, { clips: [clip({ out: 0.1 + 0.2 }), clip({ id: 'c2', start: 0.3 })] }, { clips: [clip({ start: 4 }), clip({ id: 'c2', start: 2 }), clip({ id: 'c3' })] },
      { fps: 23.976, width: 100, height: 100 }, { audio: [clip({ mediaId: sound.id }), clip({ id: 'a2', mediaId: sound.id, start: 0.5, volume: 2, fadeIn: 9, fadeOut: 9 })] }, { titles: [title({ x: -0.2, y: 1.4 })] },
    ];
    for (const more of good) assert.equal((await app.call('POST', '/api/projects', body(more))).status, 201, JSON.stringify(more));
  });

  test('deleting a project', async () => {
    const p = await app.create({});
    assert.equal((await app.call('DELETE', `/api/projects/${p.id}`)).status, 204);
    refused(await app.call('GET', `/api/projects/${p.id}`), 404);
    refused(await app.call('PUT', `/api/projects/${p.id}`, p), 404);
    refused(await app.call('DELETE', `/api/projects/${p.id}`), 404);
  });

  test('earlier versions can be looked at', async () => {
    let p = await app.create({ name: 'First' });
    p = (await app.call<Project>('PUT', `/api/projects/${p.id}`, { ...p, name: 'Second' })).body;
    const list = await app.call<{ versions: { version: number }[] }>('GET', `/api/projects/${p.id}/history`);
    assert.deepEqual(list.body.versions.map((v) => v.version), [1]);
    assert.equal((await app.call<Project>('GET', `/api/projects/${p.id}/history/1`)).body.name, 'First');
    refused(await app.call('GET', `/api/projects/${p.id}/history/7`), 404);
  });
});

describe('exports', () => {
  test('an export uses the project as it was', async () => {
    const m = await app.upload('beeps.wav', 'gone.wav');
    const p = await app.create({ width: 160, height: 90, titles: [title({ end: 2 })] as never, audio: [clip({ mediaId: m.id })] as never });
    const started = await app.call<ExportDetails>('POST', `/api/projects/${p.id}/exports`);
    assert.equal(started.status, 202);
    const { id, projectId, status, progress, error } = started.body;
    assert.deepEqual({ projectId, status, progress, error }, { projectId: p.id, status: 'queued', progress: 0, error: null });
    refused(await app.call('GET', `/api/exports/${id}/file`), 409);
    // Everything it needs disappears right away.
    assert.equal((await app.call('DELETE', `/api/projects/${p.id}`)).status, 204);
    assert.equal((await app.call('DELETE', `/api/media/${m.id}`)).status, 204);
    const ended = await app.finished(id);
    assert.deepEqual([ended.status, ended.progress, ended.error], ['done', 1, null]);
    const file = await app.bytes(`/api/exports/${id}/file`);
    assert.deepEqual([file.status, file.headers.get('content-type')], [200, 'video/mp4']);
    assert.equal(file.data.toString('latin1', 4, 8), 'ftyp');
    assert.equal((await app.bytes(`/api/exports/${id}/file`, { Range: 'bytes=0-9' })).status, 206);
    refused(await app.call('DELETE', `/api/exports/${id}`), 409);
  });

  test('cancelling', async () => {
    const p = await app.create({ width: 1920, height: 1080, clips: [clip({ out: 8 })] as never });
    const { body: job } = await app.call<ExportDetails>('POST', `/api/projects/${p.id}/exports`);
    await sleep(400);
    const cancelled = await app.call<ExportDetails>('DELETE', `/api/exports/${job.id}`);
    assert.deepEqual([cancelled.status, cancelled.body.id, cancelled.body.status], [200, job.id, 'cancelled']);
    refused(await app.call('DELETE', `/api/exports/${job.id}`), 409);
    refused(await app.call('GET', `/api/exports/${job.id}/file`), 409);
    await sleep(300);
    assert.equal((await app.call<ExportDetails>('GET', `/api/exports/${job.id}`)).body.status, 'cancelled');
  });

  test('nothing to export', async () => {
    const p = await app.create({});
    refused(await app.call('POST', `/api/projects/${p.id}/exports`), 400);
    refused(await app.call('POST', `/api/projects/${p.id}/exports`, { format: 'tape' }), 400);
  });
});

describe('errors', () => {
  test('things that do not exist', async () => {
    for (const [method, where] of [
      ['GET', '/api/projects/x'], ['PUT', '/api/projects/x'], ['DELETE', '/api/projects/x'], ['POST', '/api/projects/x/exports'], ['GET', '/api/exports/x'], ['GET', '/api/exports/x/file'], ['DELETE', '/api/exports/x'],
      ['GET', '/api/media/x/file'], ['DELETE', '/api/media/x'], ['GET', '/api/nothing'], ['POST', '/api/nothing'], ['GET', '/api/media/..%2f..%2fetc/file'], ['GET', '/api'],
    ]) refused(await app.call(method, where, method === 'PUT' ? body({ version: 1 }) : undefined), 404);
  });
  test('wrong methods and other websites', async () => {
    refused(await app.call('PUT', '/api/media'), 405);
    const res = await fetch(`${app.url}/api/projects`, { method: 'POST', body: JSON.stringify(body()), headers: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(res.status, 403);
  });
});
