// The REST API from SPEC.md, exercised against a real server.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import {
  api, basicProject, clip, ensureFixtures, fixture, freshDataDir, startServer, upload, waitExport, waitReady, type Server,
} from './helpers.ts';

let server: Server;
const media: Record<string, any> = {};

before(async () => {
  await ensureFixtures();
  server = await startServer(freshDataDir('api'));
});

after(async () => {
  await server.stop();
});

describe('media', () => {
  test('accepts phone clips, odd files, sounds and images, several at once', async () => {
    const names = ['landscape.mp4', 'noaudio-60.mp4', 'phone.mov', 'vfr.mp4', 'hdr-hlg.mov', 'odd.webm', 'music.mp3', 'voice.wav',
      'scene.png', 'rotated.jpg', 'logo.png', 'small.webp', 'anim.gif'];
    const results = await Promise.all(names.map((n) => upload(server, fixture(n))));
    results.forEach((r, i) => {
      assert.equal(r.status, 201, `${names[i]}: ${JSON.stringify(r.body)}`);
      media[names[i]] = r.body;
    });
    const phone = media['phone.mov'];
    assert.deepEqual([phone.type, phone.width, phone.height, phone.hasAudio], ['video', 720, 1280, true]);
    assert.equal(media['rotated.jpg'].width, 1600);
    assert.equal(media['rotated.jpg'].height, 1200);
    assert.equal(media['scene.png'].duration, null);
    assert.equal(media['music.mp3'].type, 'audio');
    assert.equal(media['music.mp3'].width, null);
    assert.ok(Math.abs(media['music.mp3'].duration - 20) < 0.1);
    assert.equal(media['noaudio-60.mp4'].hasAudio, false);
    assert.equal(media['anim.gif'].type, 'video');
    assert.deepEqual([media['odd.webm'].width, media['odd.webm'].height], [853, 481]);
    for (const m of Object.values(media)) {
      for (const key of ['id', 'name', 'type', 'duration', 'width', 'height', 'hasAudio']) assert.ok(key in m, `${key} missing`);
    }
  });

  test('turns down broken and unusable files with a message', async () => {
    for (const name of ['empty.mp4', 'garbage.mp4', 'notes.txt', 'fake.jpg', 'truncated.mp4', 'truncated-nomoov.mp4']) {
      const r = await upload(server, fixture(name));
      assert.equal(r.status, 400, `${name}: ${JSON.stringify(r.body)}`);
      assert.equal(typeof r.body.error, 'string');
      assert.ok(r.body.error.length > 10);
    }
    const list = await api(server, 'GET', '/api/media');
    assert.equal(list.body.media.length, Object.keys(media).length, 'rejected files are not listed');
  });

  test('lists oldest first and serves the original with ranges', async () => {
    const list = await api(server, 'GET', '/api/media');
    const dates = list.body.media.map((m: any) => m.createdAt);
    assert.deepEqual(dates, [...dates].sort());

    const m = media['landscape.mp4'];
    const original = fs.readFileSync(fixture('landscape.mp4'));
    const full = await api(server, 'GET', `/api/media/${m.id}/file`);
    assert.equal(full.status, 200);
    assert.ok(Buffer.from(full.body).equals(original));
    assert.equal(full.headers.get('accept-ranges'), 'bytes');

    const part = await api(server, 'GET', `/api/media/${m.id}/file`, undefined, { Range: 'bytes=100-199' });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes 100-199/${original.length}`);
    assert.ok(Buffer.from(part.body).equals(original.subarray(100, 200)));

    const tail = await api(server, 'GET', `/api/media/${m.id}/file`, undefined, { Range: 'bytes=-50' });
    assert.equal(tail.status, 206);
    assert.ok(Buffer.from(tail.body).equals(original.subarray(original.length - 50)));

    const open = await api(server, 'GET', `/api/media/${m.id}/file`, undefined, { Range: `bytes=${original.length - 10}-` });
    assert.equal(open.status, 206);
    assert.equal(Buffer.from(open.body).length, 10);

    const bad = await api(server, 'GET', `/api/media/${m.id}/file`, undefined, { Range: `bytes=${original.length + 10}-` });
    assert.equal(bad.status, 416);
  });

  test('an interrupted upload leaves nothing behind', async () => {
    const before = (await api(server, 'GET', '/api/media')).body.media.length;
    await new Promise<void>((resolve) => {
      const req = http.request(`${server.url}/api/media?name=half.mp4`, { method: 'POST', headers: { 'Content-Length': 1_000_000 } });
      req.on('error', () => resolve());
      req.write(fs.readFileSync(fixture('landscape.mp4')).subarray(0, 100_000), () => {
        setTimeout(() => {
          req.destroy();
          resolve();
        }, 100);
      });
    });
    await new Promise((r) => setTimeout(r, 500));
    assert.equal((await api(server, 'GET', '/api/media')).body.media.length, before);
    assert.deepEqual(fs.readdirSync(path.join(server.dataDir, 'uploads')), []);
  });

  test('refuses files over 2 GB from the announced length', async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const req = http.request(`${server.url}/api/media?name=big.mp4`, { method: 'POST', headers: { 'Content-Length': 3 * 1024 ** 3 } }, (res) => {
        res.resume();
        resolve(res.statusCode!);
        req.destroy();
      });
      req.on('error', reject);
      req.write(Buffer.alloc(1024));
    });
    assert.equal(status, 400);
  });

  test('unknown things are 404', async () => {
    for (const route of ['/api/media/nope', '/api/media/nope/file', '/api/projects/nope', '/api/exports/nope', '/api/exports/nope/file', '/api/nothing']) {
      const r = await api(server, 'GET', route);
      assert.equal(r.status, 404, route);
      assert.equal(typeof r.body.error, 'string', route);
    }
    assert.equal((await api(server, 'DELETE', '/api/media/nope')).status, 404);
    assert.equal((await api(server, 'PUT', '/api/projects/nope', basicProject({ version: 1 }))).status, 404);
    assert.equal((await api(server, 'DELETE', '/api/projects/nope')).status, 404);
    assert.equal((await api(server, 'DELETE', '/api/exports/nope')).status, 404);
    assert.equal((await api(server, 'POST', '/api/projects/nope/exports')).status, 404);
  });
});

describe('projects', () => {
  let project: any;

  test('creates with version 1 and keeps extra fields', async () => {
    const video = media['landscape.mp4'].id;
    const data = basicProject({
      clips: [{ ...clip(video, 0, 0, 2), customNote: 'keep me' }],
      titles: [{ id: 't1', text: 'Hello', start: 0, end: 2, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', font: 'inter', glow: true }],
      myExtension: { nested: [1, 2, 3] },
    });
    const r = await api(server, 'POST', '/api/projects', data);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    project = r.body;
    assert.equal(project.version, 1);
    assert.equal(typeof project.id, 'string');
    assert.equal(project.clips[0].customNote, 'keep me');
    assert.equal(project.titles[0].glow, true);
    assert.deepEqual(project.myExtension, { nested: [1, 2, 3] });
    const got = await api(server, 'GET', `/api/projects/${project.id}`);
    assert.deepEqual(got.body, project);
  });

  test('saves with the right version and answers 409 for an old one', async () => {
    const next = { ...project, name: 'Renamed' };
    const saved = await api(server, 'PUT', `/api/projects/${project.id}`, next);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.version, 2);
    assert.equal(saved.body.name, 'Renamed');

    const stale = await api(server, 'PUT', `/api/projects/${project.id}`, { ...project, name: 'Stale write' });
    assert.equal(stale.status, 409);
    assert.equal(typeof stale.body.error, 'string');
    const now = await api(server, 'GET', `/api/projects/${project.id}`);
    assert.equal(now.body.name, 'Renamed');
    assert.equal(now.body.version, 2);
    project = now.body;
  });

  test('only one of many writers based on the same version wins', async () => {
    const attempts = await Promise.all(
      Array.from({ length: 8 }, (_, i) => api(server, 'PUT', `/api/projects/${project.id}`, { ...project, name: `writer ${i}` })),
    );
    assert.equal(attempts.filter((a) => a.status === 200).length, 1);
    assert.equal(attempts.filter((a) => a.status === 409).length, 7);
    project = (await api(server, 'GET', `/api/projects/${project.id}`)).body;
  });

  test('rejects invalid projects with 400 and a message', async () => {
    const video = media['landscape.mp4'].id;
    const image = media['scene.png'].id;
    const audio = media['music.mp3'].id;
    const silent = media['noaudio-60.mp4'].id;
    const cases: Array<[string, any]> = [
      ['not an object', [1, 2]],
      ['not JSON', '{'],
      ['no name', basicProject({ name: undefined })],
      ['bad size', basicProject({ width: 0 })],
      ['bad fps', basicProject({ fps: 0 })],
      ['clips missing', { name: 'x', width: 640, height: 360, fps: 30, audio: [], titles: [] }],
      ['unknown media', basicProject({ clips: [clip('nope', 0, 0, 1)] })],
      ['sound on the picture track', basicProject({ clips: [clip(audio, 0, 0, 1)] })],
      ['image as sound', basicProject({ audio: [clip(image, 0, 0, 1)] })],
      ['silent video as sound', basicProject({ audio: [clip(silent, 0, 0, 1)] })],
      ['part past the end', basicProject({ clips: [clip(video, 0, 0, 100)] })],
      ['out before in', basicProject({ clips: [clip(video, 0, 2, 1)] })],
      ['negative start', basicProject({ clips: [clip(video, -1, 0, 1)] })],
      ['image with an in point', basicProject({ clips: [clip(image, 0, 1, 3)] })],
      ['overlapping clips', basicProject({ clips: [clip(video, 0, 0, 2), clip(video, 1, 0, 2)] })],
      ['volume too high', basicProject({ clips: [clip(video, 0, 0, 2, { volume: 3 })] })],
      ['negative fade', basicProject({ clips: [clip(video, 0, 0, 2, { fadeIn: -1 })] })],
      ['missing volume', basicProject({ clips: [{ id: 'a', mediaId: video, start: 0, in: 0, out: 1, fadeIn: 0, fadeOut: 0 }] })],
      ['duplicate ids', basicProject({ clips: [{ ...clip(video, 0, 0, 1), id: 'same' }, { ...clip(video, 2, 0, 1), id: 'same' }] })],
      ['title without colour', basicProject({ titles: [{ id: 't', text: 'x', start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1 }] })],
      ['title ends before start', basicProject({ titles: [{ id: 't', text: 'x', start: 2, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }] })],
    ];
    for (const [label, body] of cases) {
      const r = await api(server, 'POST', '/api/projects', body, { 'Content-Type': 'application/json' });
      assert.equal(r.status, 400, `${label}: ${r.status} ${JSON.stringify(r.body)}`);
      assert.equal(typeof r.body.error, 'string', label);
    }
    // An invalid save changes nothing.
    const bad = await api(server, 'PUT', `/api/projects/${project.id}`, { ...project, clips: [clip('nope', 0, 0, 1)] });
    assert.equal(bad.status, 400);
    assert.equal((await api(server, 'GET', `/api/projects/${project.id}`)).body.version, project.version);
  });

  test('accepts a project with only the base fields, images and sounds included', async () => {
    const data = basicProject({
      clips: [clip(media['scene.png'].id, 0, 0, 3), clip(media['phone.mov'].id, 3, 0.5, 2.5)],
      audio: [clip(media['music.mp3'].id, 0, 2, 6), clip(media['landscape.mp4'].id, 1, 0, 1)],
    });
    const r = await api(server, 'POST', '/api/projects', data);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const list = (await api(server, 'GET', '/api/projects')).body.projects;
    assert.ok(list.length >= 2);
    assert.equal(list.at(-1).id, r.body.id, 'oldest first');
  });

  test('media in use cannot be deleted; free media can', async () => {
    const used = await api(server, 'DELETE', `/api/media/${media['landscape.mp4'].id}`);
    assert.equal(used.status, 409);
    assert.match(used.body.error, /used in/);
    const free = await api(server, 'DELETE', `/api/media/${media['logo.png'].id}`);
    assert.equal(free.status, 204);
    assert.equal((await api(server, 'GET', `/api/media/${media['logo.png'].id}`)).status, 404);
    assert.equal((await api(server, 'GET', `/api/media/${media['logo.png'].id}/file`)).status, 404);
    const gone = await api(server, 'POST', '/api/projects', basicProject({ clips: [clip(media['logo.png'].id, 0, 0, 2)] }));
    assert.equal(gone.status, 400);
  });

  test('deleting a project frees its media', async () => {
    const list = (await api(server, 'GET', '/api/projects')).body.projects;
    for (const p of list) assert.equal((await api(server, 'DELETE', `/api/projects/${p.id}`)).status, 204);
    assert.equal((await api(server, 'DELETE', `/api/media/${media['rotated.jpg'].id}`)).status, 204);
    assert.equal((await api(server, 'DELETE', `/api/media/${media['landscape.mp4'].id}`)).status, 204);
    assert.equal((await api(server, 'GET', `/api/projects/${list[0].id}`)).status, 404);
  });

  test('everything is still there after a restart', async () => {
    const phone = media['phone.mov'].id;
    await waitReady(server, phone);
    const created = (await api(server, 'POST', '/api/projects', basicProject({ clips: [clip(phone, 0, 0, 2)] }))).body;
    const mediaBefore = (await api(server, 'GET', '/api/media')).body;
    const port = server.port;
    await server.stop();
    server = await startServer(server.dataDir, port);
    assert.deepEqual((await api(server, 'GET', '/api/projects')).body.projects, [created]);
    const mediaAfter = (await api(server, 'GET', '/api/media')).body;
    assert.deepEqual(mediaAfter.media.map((m: any) => m.id), mediaBefore.media.map((m: any) => m.id));
  });

  test('cross-origin writes are refused', async () => {
    const r = await api(server, 'POST', '/api/projects', basicProject(), { Origin: 'http://example.com' });
    assert.equal(r.status, 403);
    const same = await api(server, 'POST', '/api/projects', basicProject(), { Origin: server.url });
    assert.equal(same.status, 201);
    const none = await api(server, 'POST', '/api/projects', basicProject(), { Origin: 'null' });
    assert.equal(none.status, 403);
  });

  test('bad addresses and odd names do no harm', async () => {
    assert.equal((await api(server, 'GET', '/%E0%A4%A')).status, 404);
    const image = await upload(server, fixture('scene.png'));
    const title = { id: 't', text: 'x', start: 0, end: 0.2, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' };
    const p = await api(server, 'POST', '/api/projects', basicProject({ name: 'Zero\u0000byte and half an emoji \ud800', clips: [clip(image.body.id, 0, 0, 0.2)], titles: [title] }));
    assert.equal(p.status, 201, JSON.stringify(p.body));
    const job = await api(server, 'POST', `/api/projects/${p.body.id}/exports`);
    assert.equal((await waitExport(server, job.body.id)).status, 'done');
    const file = await api(server, 'GET', `/api/exports/${job.body.id}/file`);
    assert.equal(file.status, 200);
    assert.match(file.headers.get('content-disposition') ?? '', /attachment; filename="/);
  });

  test('every built-in sound effect can be added as media', async () => {
    const list = await fetch(`${server.url}/sfx/index.json`).then((r) => r.json());
    assert.ok(list.length >= 14, `${list.length} effects`);
    for (const effect of list) {
      const bytes = await (await fetch(`${server.url}/sfx/${effect.id}.wav`)).bytes();
      const r = await api(server, 'POST', `/api/media?name=${effect.id}.wav`, bytes);
      assert.equal(r.status, 201, `${effect.id}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.type, 'audio');
      assert.ok(r.body.duration > 0.05 && Math.abs(r.body.duration - effect.duration) < 0.11, `${effect.id}: ${r.body.duration} s`);
    }
  });
});
