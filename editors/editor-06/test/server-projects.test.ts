// The project API, export routes and general HTTP behaviour, against the real server.
import { request } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MediaItem, Project } from '@shared/types';
import { openDatabase } from '../src/server/db';
import { Events } from '../src/server/events';
import { Projects } from '../src/server/projects';
import { dir, fixtures } from './fixtures.mjs';
import { api, project, until } from './helpers/api';
import { newDataDir, startServer, type TestServer } from './helpers/server';

fixtures(['small25.mp4', 'photo.jpg', 'mono.wav']);
let server: TestServer, a: ReturnType<typeof api>;
let video: MediaItem, photo: MediaItem, sound: MediaItem;
beforeAll(async () => {
  server = await startServer();
  a = api(server.url);
  [video, photo, sound] = await Promise.all(['small25.mp4', 'photo.jpg', 'mono.wav'].map((n) => a.upload(dir + n)));
});
afterAll(() => server.stop());

const rich = () => ({
  ...project({ name: 'Rich – ünïcode 🎬', clips: [{ mediaId: video.id, in: 1, out: 3 }, { mediaId: photo.id, start: 2, out: 4 }], audio: [{ mediaId: sound.id, out: 5 }], titles: [{ text: 'Zeile 1\nZeile 2' }] }),
  overlays: [{ id: 'o1', kind: 'media', track: 1, mediaId: photo.id, start: 0, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0, scale: 0.3 }],
  markers: [{ id: 'm1', t: 1, name: 'Here' }], future: { nested: [1, null, 'x'], number: 1e-7 },
});

describe('projects', () => {
  it('are created, read, saved and deleted', async () => {
    const body = rich();
    const made = await a.post<Project>('/api/projects', body);
    expect(made.status).toBe(201);
    const { id } = made.body;
    // Exactly what was sent, plus id and version.
    expect(made.body).toEqual({ id: expect.any(String), version: 1, ...body });
    expect((await a.get(`/api/projects/${id}`)).body).toEqual(made.body);

    const next = { ...made.body, name: 'Changed', titles: [] };
    const saved = await a.put(`/api/projects/${id}`, next);
    expect([saved.status, saved.body]).toEqual([200, { ...next, version: 2 }]);
    expect((await a.get(`/api/projects/${id}`)).body).toEqual(saved.body);

    // The old version is refused and changes nothing.
    const stale = await a.put(`/api/projects/${id}`, { ...made.body, name: 'Too late' });
    expect([stale.status, typeof stale.body.error]).toEqual([409, 'string']);
    expect((await a.put(`/api/projects/${id}`, { ...next, version: 3 })).status).toBe(409);
    expect((await a.get(`/api/projects/${id}`)).body).toEqual(saved.body);

    const gone = await a.del(`/api/projects/${id}`);
    expect([gone.status, gone.body]).toEqual([204, '']);
    for (const r of [await a.get(`/api/projects/${id}`), await a.put(`/api/projects/${id}`, next), await a.del(`/api/projects/${id}`), await a.get(`/api/projects/${id}/versions`), await a.post(`/api/projects/${id}/exports`), await a.get(`/api/projects/${id}/frame?t=0`)]) {
      expect([r.status, typeof r.body.error]).toEqual([404, 'string']);
    }
  });

  it('are listed oldest first, and by change for the start screen', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await a.create(project({ name: `P${i}`, clips: [{ mediaId: photo.id, start: 5, out: 1 }, { id: 'c0', mediaId: video.id, out: 2 }] }))).id);
    await a.put(`/api/projects/${ids[1]}`, { ...(await a.get(`/api/projects/${ids[1]}`)).body, name: 'P1b' });
    const all = (await a.get<{ projects: Project[] }>('/api/projects')).body.projects.filter((p) => ids.includes(p.id));
    expect(all.map((p) => p.name)).toEqual(['P0', 'P1b', 'P2', 'P3']);
    expect(all[1]).toEqual((await a.get(`/api/projects/${ids[1]}`)).body);
    const [first] = (await a.get('/api/overview')).body.projects;
    expect(first).toEqual({ id: ids[1], name: 'P1b', version: 2, width: 1280, height: 720, fps: 30, duration: 6, createdAt: expect.any(String), updatedAt: expect.any(String), posterMediaId: video.id, clipCount: 2, blank: false });
    expect(first.updatedAt >= first.createdAt).toBe(true);
  });

  it('that are blank go for good when they are deleted, and only those', async () => {
    const blankOnes = async () => (await a.get<{ projects: { id: string; blank: boolean }[] }>('/api/overview')).body.projects.filter((p) => p.blank).map((p) => p.id);
    const make = (more: object = { blank: true }) => a.create({ ...project(), ...more });
    const p = await make();
    expect([p.blank, (await a.get(`/api/projects/${p.id}`)).body, await blankOnes()]).toEqual([true, p, [p.id]]);
    expect((await a.del(`/api/projects/${p.id}`)).status).toBe(204);
    for (const r of [await a.post(`/api/projects/${p.id}/restore`), await a.get(`/api/projects/${p.id}`), await a.get(`/api/projects/${p.id}/versions`), await a.del(`/api/projects/${p.id}`)]) expect(r.status).toBe(404);

    // Without the mark, saved again, or with something in it: somebody may miss it.
    const plain = await make({}), no = await make({ blank: false }), again = await make(), full = await make({ titles: project({ titles: [{}] }).titles }), files = await make();
    expect(no).not.toHaveProperty('blank');
    expect((await a.put(`/api/projects/${again.id}`, again)).body).toMatchObject({ version: 2, blank: true });
    expect((await a.post(`/api/media?name=mine.wav&project=${files.id}`, readFileSync(dir + 'mono.wav'))).status).toBe(201);
    expect(await blankOnes()).toEqual([]);
    for (const { id } of [plain, no, again, full, files]) {
      expect((await a.del(`/api/projects/${id}`)).status).toBe(204);
      expect((await a.get('/api/deleted')).body.projects.map((d: { id: string }) => d.id)).toContain(id);
      expect((await a.post(`/api/projects/${id}/restore`)).status).toBe(200);
    }
    expect((await a.get('/api/deleted')).body.projects.map((d: { id: string }) => d.id)).not.toContain(p.id);
    expect((await a.post('/api/projects', { ...project(), blank: 'yes' })).status).toBe(400);
    // Whoever sends a project to another computer wants it there.
    const sent = await make(), bytes = Buffer.from(await (await fetch(`${server.url}/api/projects/${sent.id}/package`)).arrayBuffer()), got = await a.post<Project>('/api/projects/package', bytes);
    expect([got.status, 'blank' in got.body]).toEqual([201, false]);
  });

  it('that are blank go by themselves after a day, unless somebody has them open', () => {
    const db = openDatabase(newDataDir()), events = new Events(), gone: string[] = [], open = new Set(['open']);
    events.on('project-removed', ({ id }) => gone.push(id));
    const projects = new Projects({ db, events } as never), look = () => projects.removeBlank((id) => open.has(id));
    const put = (id: string, hours: number, data: object = { blank: true }, version = 1, clips = 0) => db.prepare(`INSERT INTO projects (id, version, data, name, width, height, fps, duration, clips, poster, created_at, updated_at)
      VALUES (?, ?, ?, 'Untitled', 1920, 1080, 30, 0, ?, NULL, ?, ?)`).run(id, version, JSON.stringify(data), clips, new Date(Date.now() - hours * 3_600_000).toISOString(), new Date().toISOString());
    put('old', 25); put('open', 25); put('young', 23); put('unmarked', 2500, {}); put('saved', 25, { blank: true }, 2); put('full', 25, { blank: true }, 1, 1); put('odd', 25, { blank: 'true' });
    // Right after a start no editor has said yet that it is there.
    look();
    expect(gone).toEqual([]);
    look();
    expect(gone).toEqual(['old']);
    // Closed now, and opened again just before the next look.
    open.clear(); look(); open.add('open'); look();
    expect(gone).toEqual(['old']);
    open.clear(); look(); look(); look();
    expect(gone).toEqual(['old', 'open']);
    expect(projects.overview().map((p) => p.id).sort()).toEqual(['full', 'odd', 'saved', 'unmarked', 'young']);
    events.close(); db.close();
  });

  it('are checked before they are saved', async () => {
    const p = await a.create(project({ clips: [{ mediaId: video.id, out: 2 }] }));
    const cases: [object, RegExp][] = [
      [{ clips: [{ ...p.clips[0], out: 9 }] }, /^Clip 1 uses a part after the end of small25\.mp4/],
      [{ clips: [{ ...p.clips[0], mediaId: 'nope' }] }, /does not exist/],
      [{ clips: [{ ...p.clips[0], mediaId: sound.id }] }, /mono\.wav is a sound/],
      [{ audio: [{ ...p.clips[0], mediaId: photo.id }] }, /photo\.jpg has none/],
      [{ clips: [p.clips[0], { ...p.clips[0], id: 'x', start: 1 }] }, /overlap/],
      [{ width: 1281 }, /even/], [{ fps: 0 }, /fps/], [{ name: null }, /name/], [{ clips: null }, /clips/],
    ];
    for (const [change, message] of cases) {
      for (const r of [await a.post('/api/projects', { ...p, ...change }), await a.put(`/api/projects/${p.id}`, { ...p, ...change })]) {
        expect(r.status, JSON.stringify(change)).toBe(400);
        expect(r.body.error).toMatch(message);
      }
    }
    for (const version of [undefined, null, '1', 1.5]) expect((await a.put(`/api/projects/${p.id}`, { ...p, version })).status).toBe(400);
    for (const body of ['', '{', '[]', 'null', '"x"', '\xff\xfe', '{"name":"x"} extra']) {
      const r = await a.post('/api/projects', body);
      expect([r.status, typeof r.body.error], body).toEqual([400, 'string']);
      expect((await a.put(`/api/projects/${p.id}`, body)).status, body).toBe(400);
    }
    expect((await a.get(`/api/projects/${p.id}`)).body).toEqual(p);
    // The type of the body is not what counts, its content is.
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'application/json; charset=utf-8']) expect((await a.post('/api/projects', JSON.stringify(project()), { 'Content-Type': type })).status).toBe(201);
  });

  it('have one winner when many save at once', async () => {
    let p = await a.create(project({ name: 'start' }));
    for (let round = 0; round < 5; round++) {
      const answers = await Promise.all(Array.from({ length: 20 }, (_, i) => a.put(`/api/projects/${p.id}`, { ...p, name: `round ${round} by ${i}` })));
      const won = answers.filter((r) => r.status === 200);
      expect(won.length).toBe(1);
      expect(answers.filter((r) => r.status === 409).length).toBe(19);
      p = won[0].body;
      expect(p.version).toBe(round + 2);
      expect((await a.get(`/api/projects/${p.id}`)).body).toEqual(p);
    }
  });

  it('keep their history', async () => {
    let p = await a.create(project({ name: 'v1' }));
    const first = p;
    for (let i = 2; i <= 108; i++) p = (await a.put(`/api/projects/${p.id}`, { ...p, name: `v${i}`, clips: i === 108 ? [{ ...project({ clips: [{ mediaId: video.id, out: 2 }] }).clips[0] }] : [] })).body;
    const { versions } = (await a.get(`/api/projects/${p.id}/versions`)).body;
    expect(versions[0]).toEqual({ version: 108, savedAt: expect.any(String), name: 'v108', clips: 1, duration: 2 });
    // The last hundred, and one for the hour (or the two hours) before them.
    expect(versions.slice(0, 100).map((v: { version: number }) => v.version)).toEqual(Array.from({ length: 100 }, (_, i) => 108 - i));
    expect(versions.length).toBeGreaterThan(100); expect(versions.length).toBeLessThan(103);
    expect((await a.get(`/api/projects/${p.id}/versions/50`)).body).toEqual({ ...first, version: 50, name: 'v50' });
    expect((await a.get(`/api/projects/${p.id}/versions/2`)).status).toBe(404);
    expect((await a.get(`/api/projects/${p.id}/versions/999`)).status).toBe(404);
    expect((await a.get(`/api/projects/${p.id}/versions/x`)).status).toBe(404);
  });

  it('can be large', async () => {
    const titles = Array.from({ length: 5000 }, (_, i) => ({ text: `Word ${i} `.repeat(20), start: i, end: i + 1 }));
    const p = await a.create(project({ titles }));
    expect(p.titles.length).toBe(5000);
    const tooLarge = await a.post('/api/projects', `{"name":"${'x'.repeat(33 * 1024 * 1024)}"}`);
    expect([tooLarge.status, typeof tooLarge.body.error]).toEqual([413, 'string']);
  });
});

describe('exports', () => {
  it('have all their routes', async () => {
    const p = await a.create(project({ clips: [{ mediaId: video.id, out: 1 }] }));
    for (const body of [undefined, {}, { quality: 'draft' }]) {
      const r = await a.post(`/api/projects/${p.id}/exports`, body);
      expect(r.status).toBe(202);
      expect(r.body).toMatchObject({ id: expect.any(String), projectId: p.id, progress: 0 });
    }
    for (const body of ['{', '[]', { quality: 'x' }, { range: { start: 3, end: 1 } }]) expect((await a.post(`/api/projects/${p.id}/exports`, body)).status).toBe(400);
    const { exports } = (await a.get(`/api/exports?projectId=${p.id}`)).body;
    expect(exports.length).toBe(3);
    expect((await a.get(`/api/exports/${exports[0].id}`)).body.id).toBe(exports[0].id);
    for (const r of [await a.get('/api/exports/nope'), await a.get('/api/exports/nope/file'), await a.del('/api/exports/nope')]) expect([r.status, typeof r.body.error]).toEqual([404, 'string']);
    const frame = (query: string) => a.get(`/api/projects/${p.id}/frame?${query}`);
    for (const q of ['t=x', 't=-1', 't=0&h=5', 't=0&h=20.5', 't=']) expect((await frame(q)).status, q).toBe(400);
  });
});

describe('the server', () => {
  it('answers wrong addresses and methods clearly', async () => {
    for (const [method, path, status] of [
      ['GET', '/api/nothing', 404], ['GET', '/api', 404], ['GET', '/api/media/x/y/z/w', 404], ['GET', '/api/media/', 404], ['GET', '/api/media/%zz', 400], ['GET', `/api/media/${'x'.repeat(5000)}`, 404],
      ['GET', '/api/media/__proto__', 404], ['GET', '/api/projects/constructor', 404], ['GET', "/api/projects/' OR 1=1", 404], ['GET', '/api/media/..%2F..%2Frushes.db/file', 404],
      ['PUT', '/api/media', 405], ['DELETE', '/api/projects', 405], ['PATCH', '/api/exports/x', 405], ['POST', '/api/overview', 405], ['POST', '/', 405], ['POST', '/fonts/x', 405],
      ['GET', '/fonts/nope.woff2', 404], ['GET', '/fonts/..%2F..%2Fpackage.json', 404], ['GET', '/..%2f..%2fpackage.json', 404], ['GET', '/assets/../../../package.json', 404], ['GET', '/package.json', 404],
    ] as const) {
      const r = await a.call(method, path.replaceAll(' ', '%20'));
      expect([r.status, typeof r.body.error], `${method} ${path}`).toEqual([status, 'string']);
      if (status === 405) expect(r.headers.get('allow')).toMatch(/[A-Z]/);
    }
    const options = await a.call('OPTIONS', '/api/projects');
    expect([options.status, options.headers.get('allow')]).toEqual([204, 'GET, HEAD, POST, OPTIONS']);
  });

  it('refuses writes from other websites', async () => {
    const p = await a.create(project());
    for (const headers of [{ Origin: 'https://evil.example' }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }, { Origin: `http://127.0.0.1:${server.port + 1}` }] as Record<string, string>[]) {
      expect((await a.call('DELETE', `/api/projects/${p.id}`, undefined, headers)).status, JSON.stringify(headers)).toBe(403);
      expect((await a.post('/api/projects', project(), headers)).status).toBe(403);
    }
    expect((await a.get(`/api/projects/${p.id}`, { Origin: 'https://evil.example' })).status).toBe(200);
    expect((await a.call('DELETE', `/api/projects/${p.id}`, undefined, { Origin: server.url })).status).toBe(204);
  });

  it('tells open editors what changes', async () => {
    const events: [string, any][] = [];
    let connected = false;
    const req = request(`${server.url}/api/events`, (res) => {
      connected = res.headers['content-type']!.includes('text/event-stream');
      let text = '';
      res.on('data', (d: Buffer) => {
        text += d;
        for (let end = text.indexOf('\n\n'); end >= 0; end = text.indexOf('\n\n')) {
          const m = /^event: (.*)\ndata: (.*)$/.exec(text.slice(0, end));
          if (m) events.push([m[1], JSON.parse(m[2])]);
          text = text.slice(end + 2);
        }
      });
    }).end();
    await until(async () => (connected || undefined));
    const m = await a.upload(dir + 'small25.mp4', 'seen.mp4');
    const p = await a.create(project({ titles: [{ end: 0.1 }] }));
    await a.put(`/api/projects/${p.id}`, p);
    await a.post(`/api/projects/${p.id}/exports`);
    await a.del(`/api/projects/${p.id}`);
    await a.prepared(m.id);
    await a.del(`/api/media/${m.id}`);
    await until(async () => (events.some(([t]) => t === 'media-removed') ? true : undefined));
    const mine = events.filter(([, d]) => [m.id, p.id].includes(d.id) || d.projectId === p.id);
    const types = mine.map(([t]) => t);
    expect(mine[0][1]).toMatchObject({ id: m.id, name: 'seen.mp4', derived: { video: 'pending', progress: 0 } });
    expect(mine.filter(([t]) => t === 'project').map(([, d]) => d)).toEqual([{ id: p.id, version: 1 }, { id: p.id, version: 2 }]);
    expect(types).toContain('project-removed'); expect(types).toContain('export');
    expect(types.at(-1)).toBe('media-removed');
    const progress = mine.filter(([t]) => t === 'media').map(([, d]) => d.derived.progress);
    expect(progress).toEqual([...progress].sort((x, y) => x - y));
    expect(progress.at(-1)).toBe(1);
    req.destroy();
  });

  it('serves the editor and its fonts', async () => {
    const built = existsSync(resolve('dist/client/index.html'));
    for (const path of ['/', '/?project=abc']) {
      const r = await a.get(path);
      if (!built) { expect([r.status, r.body.error]).toEqual([404, expect.stringContaining('setup.sh')]); continue; }
      expect([r.status, r.headers.get('content-type'), r.headers.get('cache-control')]).toEqual([200, 'text/html; charset=utf-8', 'no-cache']);
    }
    if (built) {
      const [asset] = readdirSync(resolve('dist/client/assets'));
      expect((await a.get(`/assets/${asset}`)).headers.get('cache-control')).toContain('immutable');
    }
    const font = readdirSync(resolve('assets/fonts')).find((f) => f.endsWith('.woff2') || f.endsWith('.ttf'));
    if (font) {
      const r = await fetch(`${server.url}/fonts/${encodeURIComponent(font)}`);
      expect([r.status, r.headers.get('cache-control')]).toEqual([200, 'public, max-age=31536000, immutable']);
      expect(r.headers.get('content-type')).toMatch(/^font\//);
    }
  });

  it('remembers everything after a restart', async () => {
    const p = await a.create(rich() as never);
    // Exports of the tests before would go on in between.
    await until(async () => ((await a.get('/api/exports')).body.exports.every((j: { finishedAt: string | null }) => j.finishedAt) ? true : undefined));
    const before = [(await a.get('/api/projects')).body, (await a.get('/api/media')).body.media.map((m: MediaItem) => m.id), (await a.get('/api/exports')).body];
    // Leftovers of a killed server.
    writeFileSync(join(server.dataDir, 'tmp', 'half-an-upload'), 'x');
    for (const rest of ['media/mstray', 'exports/estray']) mkdirSync(join(server.dataDir, rest), { recursive: true });
    const took = await server.stop();
    expect(took).toBeLessThan(2000);
    server = await server.restart();
    a = api(server.url);
    expect([(await a.get('/api/projects')).body, (await a.get('/api/media')).body.media.map((m: MediaItem) => m.id), (await a.get('/api/exports')).body]).toEqual(before);
    expect((await a.get(`/api/projects/${p.id}`)).body).toEqual(p);
    expect(readdirSync(join(server.dataDir, 'tmp'))).not.toContain('half-an-upload');
    expect(readdirSync(join(server.dataDir, 'media'))).not.toContain('mstray');
    expect(readdirSync(join(server.dataDir, 'exports'))).not.toContain('estray');
    // There was nothing in them that anybody could miss.
    expect(readdirSync(server.dataDir)).not.toContain('found');
  });
});
