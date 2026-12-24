// Room on the disk, the trash, full disks, who else is there, and requests and pipes that break off.
import { execFileSync } from 'node:child_process';
import { chmodSync, closeSync, openSync, readdirSync, readFileSync, rmSync, statfsSync, writeSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { DeletedThings, MediaItem, Project, RestoredProject, StorageInfo } from '@shared/types';
import { transaction } from '../src/server/db';
import { isDiskFull } from '../src/server/errors';
import { Events } from '../src/server/events';
import { Presence } from '../src/server/presence';
import { Storage } from '../src/server/storage';
import { dir, fixtures } from './fixtures.mjs';
import { api, project, until } from './helpers/api';
import { newDataDir, startServer } from './helpers/server';

fixtures(['small25.mp4', 'photo.jpg', 'mono.wav', 'logo.png']);
const MB = 1 << 20;

/** small25.mp4 and enough empty space behind it to make it so large. */
function padded(size: number): Buffer {
  const video = readFileSync(dir + 'small25.mp4'), all = Buffer.alloc(size);
  video.copy(all);
  all.writeUInt32BE(size - video.length, video.length);
  all.write('free', video.length + 4, 'latin1');
  return all;
}

/** Everything a client writes to the server and gets back, without any help from an HTTP library. */
const raw = (port: number, text: string | Buffer, half = false) => new Promise<string>((done) => {
  const s = connect(port, '127.0.0.1');
  let answer = '';
  s.on('data', (d) => { answer += d; });
  s.on('close', () => done(answer));
  s.on('error', () => {});
  s.write(text);
  if (half) s.end();
});

describe.concurrent('the trash', () => {
  it('shows what takes how much room, and can be emptied', async () => {
    const server = await startServer(), a = api(server.url);
    const [video, photo, sound] = await Promise.all(['small25.mp4', 'photo.jpg', 'mono.wav'].map((n) => a.upload(dir + n)));
    await Promise.all([video, sound].map((m) => a.prepared(m.id)));
    const before = (await a.get<StorageInfo>('/api/storage')).body;
    expect(before).toMatchObject({ media: { bytes: video.size + photo.size + sound.size, count: 3 }, trash: { bytes: 0, count: 0 }, exports: { bytes: 0, count: 0 } });
    // The sound alone is 192 kB for each second.
    expect(before.previews.bytes).toBeGreaterThan(14 * 192_000);
    expect(before.total).toBeGreaterThan(before.free);
    await a.del(`/api/media/${video.id}`);
    const deleted = (await a.get<StorageInfo>('/api/storage')).body;
    expect(deleted.media).toEqual({ bytes: photo.size + sound.size, count: 2 });
    expect([deleted.trash.count, deleted.trash.bytes > video.size + 8 * 192_000]).toEqual([1, true]);
    const emptied = await a.post<StorageInfo>('/api/storage/empty-trash');
    expect([emptied.status, emptied.body.trash]).toEqual([200, { bytes: 0, count: 0 }]);
    expect(readdirSync(join(server.dataDir, 'media')).sort()).toEqual([photo.id, sound.id].sort());
    expect((await a.post(`/api/media/${video.id}/restore`)).status).toBe(404);
    expect((await a.get('/api/media')).body.media.length).toBe(2);
    await server.stop();
  });

  it('keeps deleted projects over a restart, with their versions and the files deleted after them', async () => {
    let server = await startServer(), a = api(server.url);
    const [video, photo] = await Promise.all(['small25.mp4', 'photo.jpg'].map((n) => a.upload(dir + n)));
    const first = await a.create(project({ name: 'Trip', clips: [{ mediaId: photo.id, out: 1 }] }));
    const p = (await a.put<Project>(`/api/projects/${first.id}`, { ...first, clips: project({ clips: [{ mediaId: video.id, out: 2 }, { mediaId: photo.id, start: 2, out: 1 }] }).clips })).body;
    await a.del(`/api/projects/${p.id}`);
    expect((await a.del(`/api/media/${video.id}`)).status).toBe(204);
    server = await server.restart();
    a = api(server.url);
    for (const r of [await a.get(`/api/projects/${p.id}`), await a.put(`/api/projects/${p.id}`, p), await a.del(`/api/projects/${p.id}`), await a.get(`/api/projects/${p.id}/versions`)]) expect(r.status).toBe(404);
    for (const path of ['/api/projects', '/api/overview']) expect((await a.get(path)).body.projects).toEqual([]);

    const back = await a.post(`/api/projects/${p.id}/restore`);
    expect([back.status, back.body]).toEqual([200, p]);
    expect((await a.get(`/api/media/${video.id}`)).status).toBe(200);
    expect((await a.get(`/api/projects/${p.id}/versions`)).body.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    // It protects its files again.
    expect((await a.del(`/api/media/${video.id}`)).status).toBe(409);
    expect((await a.post(`/api/projects/${p.id}/restore`)).body).toEqual(p);
    expect((await a.post('/api/projects/nope/restore')).status).toBe(404);

    // A file that is gone for good must not take the whole project with it.
    await a.del(`/api/projects/${p.id}`);
    await a.del(`/api/media/${video.id}`);
    await a.post('/api/storage/empty-trash');
    server = await server.restart();
    a = api(server.url);
    const { leftOut, ...rest } = (await a.post<RestoredProject>(`/api/projects/${p.id}/restore`)).body;
    expect([rest.version, rest.clips, leftOut]).toEqual([3, [p.clips[1]], { items: 1, files: ['small25.mp4'] }]);
    // That was said once, and is no part of the project.
    expect((await a.get(`/api/projects/${p.id}`)).body).toEqual(rest);
    expect((await a.post(`/api/projects/${p.id}/restore`)).body).toEqual(rest);
    expect((await a.put(`/api/projects/${p.id}`, rest)).status).toBe(200);
    expect((await a.get(`/api/projects/${p.id}/versions/2`)).body).toEqual(p);
    await server.stop();
  });

  it('keeps a file as long as somebody can go back to a version that uses it', async () => {
    let server = await startServer(), a = api(server.url);
    const [used, unused] = [await a.upload(dir + 'photo.jpg'), await a.upload(dir + 'logo.png')];
    const p = await a.create(project({ clips: [{ mediaId: used.id, out: 1 }] }));
    await a.put(`/api/projects/${p.id}`, { ...p, clips: [] });
    for (const m of [used, unused]) expect((await a.del(`/api/media/${m.id}`)).status).toBe(204);
    await server.stop();
    // Two days pass, and the versions are from a time when nobody wrote down which files they use.
    const db = new DatabaseSync(join(server.dataDir, 'rushes.db'));
    db.exec(`UPDATE media SET deleted_at = deleted_at - ${48 * 3_600_000}; UPDATE versions SET media = NULL;`);
    db.close();
    server = await server.restart();
    a = api(server.url);
    await until(async () => (readdirSync(join(server.dataDir, 'media')).length === 1 ? true : undefined));
    expect((await a.post(`/api/media/${unused.id}/restore`)).status).toBe(404);
    expect((await a.post(`/api/media/${used.id}/restore`)).status).toBe(200);
    const old = (await a.get<Project>(`/api/projects/${p.id}/versions/1`)).body;
    expect((await a.put(`/api/projects/${p.id}`, { ...old, version: 2 })).status).toBe(200);

    await a.del(`/api/projects/${p.id}`);
    await server.stop();
    const later = new DatabaseSync(join(server.dataDir, 'rushes.db'));
    later.exec(`UPDATE projects SET deleted_at = deleted_at - ${25 * 3_600_000};`);
    later.close();
    server = await server.restart();
    await until(async () => ((await api(server.url).post(`/api/projects/${p.id}/restore`)).status === 404 ? true : undefined));
    await server.stop();
    const end = new DatabaseSync(join(server.dataDir, 'rushes.db'));
    expect(end.prepare('SELECT (SELECT count(*) FROM projects) AS projects, (SELECT count(*) FROM versions) AS versions').get()).toEqual({ projects: 0, versions: 0 });
    end.close();
  });

  it('tells what can come back', async () => {
    const list = async () => (await api(server.url).get<DeletedThings>('/api/deleted')).body, started = Date.now();
    let server = await startServer(), a = api(server.url);
    expect(await list()).toEqual({ projects: [], media: [] });
    const [photo, logo, old] = [await a.upload(dir + 'photo.jpg'), await a.upload(dir + 'logo.png'), await a.upload(dir + 'logo.png', 'old.png')];
    const [one, two, before] = [await a.create(project({ name: 'One', clips: [{ mediaId: old.id, out: 1 }] })), await a.create(project({ name: '' })), await a.create(project({ name: 'Before' }))];
    await a.put(`/api/projects/${one.id}`, { ...one, clips: [] });
    for (const path of [`projects/${one.id}`, `media/${photo.id}`, `media/${old.id}`, `projects/${before.id}`]) {
      expect((await a.del(`/api/${path}`)).status).toBe(204);
      await new Promise((r) => setTimeout(r, 5));
    }
    await Promise.all([a.del(`/api/projects/${two.id}`), a.del(`/api/media/${logo.id}`)]);
    const all = await list();
    expect(all.projects.map(({ deletedAt: _, ...p }) => p)).toEqual([{ id: two.id, name: '' }, { id: before.id, name: 'Before' }, { id: one.id, name: 'One' }]);
    expect(all.media.map(({ deletedAt: _, ...m }) => m)).toEqual([{ id: logo.id, name: 'logo.png', type: 'image', size: logo.size }, { id: old.id, name: 'old.png', type: 'image', size: old.size }, { id: photo.id, name: 'photo.jpg', type: 'image', size: photo.size }]);
    for (const { deletedAt } of [...all.projects, ...all.media]) expect(Date.parse(deletedAt)).toBeGreaterThanOrEqual(started);

    await server.stop();
    const db = new DatabaseSync(join(server.dataDir, 'rushes.db'));
    // `old` is still kept for a version, but that was longer ago than a day.
    for (const [table, id] of [['media', old.id], ['projects', before.id]]) db.prepare(`UPDATE ${table} SET deleted_at = deleted_at - ${25 * 3_600_000} WHERE id = ?`).run(id);
    db.close();
    rmSync(join(server.dataDir, 'media', logo.id), { recursive: true });
    server = await server.restart();
    a = api(server.url);
    const later = await list();
    expect([later.projects.map((p) => p.id), later.media.map((m) => m.id)]).toEqual([[two.id, one.id], [photo.id]]);
    for (const path of [`projects/${one.id}`, `media/${photo.id}`]) expect((await a.post(`/api/${path}/restore`)).status).toBe(200);
    expect(await list()).toEqual({ projects: [all.projects[0]], media: [] });
    await server.stop();
  });

  it('counts everything that is left out of a restored project', async () => {
    const server = await startServer(), a = api(server.url);
    const [video, logo, sound, photo] = [await a.upload(dir + 'small25.mp4'), await a.upload(dir + 'logo.png'), await a.upload(dir + 'mono.wav'), await a.upload(dir + 'photo.jpg')];
    const overlay = (id: string, mediaId: string, track: number) => ({ id, kind: 'media', track, mediaId, start: 0, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0 });
    const p = await a.create(project({
      clips: [{ mediaId: video.id, out: 1 }, { mediaId: photo.id, start: 1, out: 1 }, { mediaId: video.id, start: 2, out: 1 }], audio: [{ mediaId: sound.id, out: 2 }], titles: [{}], overlays: [overlay('o1', logo.id, 1), overlay('o2', photo.id, 2)],
    }));
    await a.del(`/api/projects/${p.id}`);
    for (const m of [video, logo, sound]) await a.del(`/api/media/${m.id}`);
    await a.post('/api/storage/empty-trash');
    const back = (await a.post<RestoredProject>(`/api/projects/${p.id}/restore`)).body;
    expect([back.clips.length, back.audio.length, back.overlays?.length, back.titles.length]).toEqual([1, 0, 1, 1]);
    expect([back.leftOut?.items, back.leftOut?.files.sort()]).toEqual([4, ['logo.png', 'mono.wav', 'small25.mp4']]);
    await server.stop();
  });

  it('names a deleted file when a project needs it', async () => {
    const server = await startServer(), a = api(server.url);
    const m = await a.upload(dir + 'photo.jpg', 'beach.jpg');
    await a.del(`/api/media/${m.id}`);
    const r = await a.post('/api/projects', project({ clips: [{ mediaId: m.id, out: 1 }] }));
    expect([r.status, r.body.error]).toEqual([400, 'Clip 1 uses beach.jpg, which has been deleted.']);
    await server.stop();
  });
});

describe('a full disk', () => {
  it('is recognised in every form', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE t (x); PRAGMA max_page_count = 2;');
    let seen: unknown;
    // The error SQLite had, not the one of a ROLLBACK that comes too late.
    try { transaction(db, () => { for (;;) db.exec('INSERT INTO t VALUES (zeroblob(4000))'); }); } catch (e) { seen = e; }
    expect(String(seen)).toContain('full');
    expect([isDiskFull(seen), isDiskFull(new Error('x')), db.isTransaction]).toEqual([true, false, false]);
    db.close();
  });

  /** A disk of 1000 MB with nothing free, where spare pieces and deleted files can be thrown away. In MB. */
  function smallDisk(spare: number[], trash: number[]) {
    const gone: string[] = [], sum = (list: number[]) => list.reduce((a, b) => a + b, 0) * MB, all = sum(spare) + sum(trash);
    const drop = (name: string, from: number[]) => async () => { const next = from.shift(); if (next) gone.push(`${name} ${next}`); return !!next; };
    const storage = new Storage({ dataDir: dir, exports: { dropSpare: drop('piece', spare), spareBytes: async () => sum(spare) }, media: { dropOldestDeleted: drop('file', trash), trashBytes: async () => sum(trash) } } as never);
    Object.assign(storage, { disk: async () => ({ free: all - sum(spare) - sum(trash), total: 1000 * MB }) });
    return { storage, gone };
  }
  /** Stays free for the database. */
  const RESERVE = 64;

  it('costs first what can be made again, then what was deleted, oldest first, and no more than necessary', async () => {
    const { storage, gone } = smallDisk([100, 30], [200, 50, 70]);
    await storage.need((100 - RESERVE) * MB);
    expect(gone).toEqual(['piece 100']);
    await storage.need((300 - RESERVE) * MB);
    expect(gone).toEqual(['piece 100', 'piece 30', 'file 200']);
    const claim = await storage.claim((330 - RESERVE) * MB);
    expect(gone).toHaveLength(3);
    // What was promised to somebody is not free for others.
    await storage.need(50 * MB);
    expect(gone).toEqual(['piece 100', 'piece 30', 'file 200', 'file 50']);
    claim.release();
    await storage.need((380 - RESERVE) * MB);
    expect(gone).toHaveLength(4);
  });

  it('costs nothing when that would not be enough anyway', async () => {
    const { storage, gone } = smallDisk([100], [200]);
    for (const much of [storage.need((301 - RESERVE) * MB), storage.claim(300e9)]) await expect(much).rejects.toSatisfy(isDiskFull);
    await expect(storage.need(300e9)).rejects.toThrow('The disk is full');
    expect(gone).toEqual([]);
    // What was refused is not counted as taken.
    await storage.need((300 - RESERVE) * MB);
    expect(gone).toEqual(['piece 100', 'file 200']);
    const real = new Storage({ dataDir: dir, exports: { spareBytes: async () => 0 }, media: { trashBytes: async () => 0 } } as never);
    await real.need(0);
    await expect(real.need(1e17)).rejects.toThrow('this needs 100000000.0 GB');
  });

  it('costs no deleted files for a guess, and all it takes for what people have changed', async () => {
    const { storage, gone } = smallDisk([60, 40], [30, 20]);
    await storage.prepareFor(120 * MB);
    expect(gone).toEqual([]);
    await storage.prepareFor((90 - RESERVE) * MB);
    expect(gone).toEqual(['piece 60', 'piece 40']);
    await storage.prepareFor((140 - RESERVE) * MB);
    expect(gone).toHaveLength(2);
    const full = smallDisk([], [30, 20]);
    // Not even the part that is kept for the database would be free again, but this fits.
    await full.storage.needForDatabase(1 * MB);
    expect(full.gone).toEqual(['file 30']);
    // Once more it says that the disk is full, so what seems to be free is not.
    await full.storage.needForDatabase(1 * MB);
    expect(full.gone).toEqual(['file 30', 'file 20']);
    await expect(full.storage.needForDatabase(1 * MB)).rejects.toSatisfy(isDiskFull);
  });

  for (const system of ['HFS+', 'APFS']) {
    it.runIf(process.platform === 'darwin')(`makes room by itself, waits with previews, and says what is wrong (${system})`, async () => {
      const folder = newDataDir(), image = join(folder, 'small.dmg'), mount = join(folder, 'disk'), filler = join(mount, 'filler');
      execFileSync('hdiutil', ['create', '-size', '320m', '-fs', system, '-volname', 'rushes-room', image], { stdio: 'ignore' });
      execFileSync('hdiutil', ['attach', image, '-nobrowse', '-mountpoint', mount], { stdio: 'ignore' });
      const free = () => { const s = statfsSync(mount); return s.bavail * s.bsize; };
      const leave = async (bytes: number) => {
        rmSync(filler, { force: true });
        await until(async () => (free() > bytes ? true : undefined));
        // Block by block and then in small pieces: the last bit is less than the system says.
        const file = openSync(filler, 'w');
        for (const piece of [Buffer.alloc(MB), Buffer.alloc(4096)]) try { while (free() - bytes >= piece.length || !bytes) writeSync(file, piece); } catch { /* full */ }
        closeSync(file);
      };
      try {
        const server = await startServer({ dataDir: join(mount, 'data') }), a = api(server.url);
        const send = (name: string, data: Buffer) => a.post<MediaItem & { error: string }>(`/api/media?name=${name}`, data);
        const file = padded(40 * MB);
        const [first, second] = [(await send('first.mp4', file)).body, (await send('second.mp4', file)).body];
        await Promise.all([first, second].map((m) => a.prepared(m.id)));
        await leave(90 * MB);
        const refused = await send('third.mp4', file);
        expect([refused.status, refused.body.error]).toEqual([507, 'The disk is full. Free some space and try again.']);
        // Deleting something helps at once, and only the oldest thing in the trash goes.
        await a.del(`/api/media/${first.id}`);
        await a.del(`/api/media/${second.id}`);
        const huge = await raw(server.port, `POST /api/media?name=a.mp4 HTTP/1.1\r\nHost: x\r\nExpect: 100-continue\r\nConnection: close\r\nContent-Length: ${300e9}\r\n\r\n`);
        expect(huge).toMatch(/^HTTP\/1.1 507 /);
        // Both together would not have made enough room for that, so both are still there.
        expect((await a.get<StorageInfo>('/api/storage')).body.trash.count).toBe(2);
        const third = await send('third.mp4', file);
        expect(third.status, third.body.error).toBe(201);
        expect((await a.post(`/api/media/${first.id}/restore`)).status).toBe(404);
        expect((await a.post(`/api/media/${second.id}/restore`)).status).toBe(200);
        await Promise.all([second, third.body].map((m) => a.prepared(m.id)));

        // Room for a sound, but not for its decoded copy too.
        const samples = 24 * MB, header = readFileSync(dir + 'mono.wav').subarray(0, 44);
        header.writeUInt16LE(2, 22); header.writeUInt32LE(48_000 * 4, 28); header.writeUInt16LE(4, 32); header.writeUInt32LE(samples, 40); header.write('data', 36, 'latin1');
        await leave(100 * MB);
        const sound = (await send('long.wav', Buffer.concat([header, Buffer.alloc(samples)]))).body;
        expect(sound.derived?.audio, sound.error).toBe('pending');
        await new Promise((r) => setTimeout(r, 1000));
        expect((await a.get<MediaItem>(`/api/media/${sound.id}`)).body.derived.audio).toBe('pending');
        await leave(150 * MB);
        expect((await a.prepared(sound.id)).derived.audio).toBe('ready');

        // Somebody else has taken everything. The answer says so, and deleting still works.
        const p = await a.create(project({ clips: [{ mediaId: third.body.id, out: 2 }] }));
        await leave(0);
        const long = { ...p, name: 'x'.repeat(200), titles: project({ titles: Array.from({ length: 20_000 }, (_, i) => ({ text: `${i} ${Math.random()}`, start: i, end: i + 1 })) }).titles };
        const save = await a.put(`/api/projects/${p.id}`, long);
        expect([save.status, save.body.error]).toEqual([507, 'The disk is full. Free some space and try again.']);
        expect((await a.get(`/api/projects/${p.id}`)).body).toEqual(p);
        expect((await a.del(`/api/media/${second.id}`)).status).toBe(204);
        const saved = await a.put(`/api/projects/${p.id}`, long);
        expect(saved.status, JSON.stringify(saved.body).slice(0, 200)).toBe(200);
        await server.stop();
      } finally {
        execFileSync('hdiutil', ['detach', mount, '-force'], { stdio: 'ignore' });
      }
    });
  }
});

describe.concurrent('people', () => {
  it('see how many others have a project open', async () => {
    const server = await startServer(), a = api(server.url), p = await a.create(project());
    const news: { projectId: string; count: number }[] = [];
    const events = request(`${server.url}/api/events`, (res) => res.on('data', (d) => { for (const m of String(d).matchAll(/event: presence\ndata: (.*)\n/g)) news.push(JSON.parse(m[1])); })).end();
    await new Promise((r) => events.once('response', r));
    const path = `/api/projects/${p.id}/presence`;
    const here = async (client: string) => (await a.post(path, { client })).body;
    expect([await here('one'), await here('two'), await here('one'), await here('three')]).toEqual([{ others: 0 }, { others: 1 }, { others: 1 }, { others: 2 }]);
    expect((await a.call('DELETE', path, { client: 'two' })).status).toBe(204);
    expect((await a.call('DELETE', path, { client: 'nobody' })).status).toBe(204);
    expect(await here('one')).toEqual({ others: 1 });
    await until(async () => (news.length >= 4 ? true : undefined));
    expect(news).toEqual([1, 2, 3, 2].map((count) => ({ projectId: p.id, count })));
    for (const body of [{}, { client: '' }, { client: 5 }, null, '{', { client: 'x'.repeat(101) }]) expect((await a.post(path, body)).status, JSON.stringify(body)).toBe(400);
    expect((await a.post('/api/projects/nope/presence', { client: 'one' })).status).toBe(404);
    events.destroy();
    await server.stop();
  });

  it('count as gone when they fall silent', async () => {
    const events = new Events(), counts: number[] = [], room = new Presence(events, 300);
    events.on('presence', ({ count }) => counts.push(count));
    room.here('p', 'a'); room.here('p', 'b');
    for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 100)); room.here('p', 'a'); }
    expect(counts).toEqual([1, 2, 1]);
    expect(room.here('p', 'c')).toBe(1);
    events.emit('project-removed', { id: 'p' });
    expect(room.here('p', 'a')).toBe(0);
    room.left('p', 'a');
    events.close();
  });
});

describe.concurrent('what breaks off', () => {
  it('requests that are no HTTP get an answer people can read', async () => {
    const server = await startServer();
    const body = (answer: string) => JSON.parse(answer.split('\r\n\r\n')[1]) as { error: string };
    const cases: [string | Buffer, string, RegExp, boolean?][] = [
      [Buffer.from('POST /api/media?name=ünï日本.png HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n'), '400', /percent-encoded/],
      ['GARBAGE\r\n\r\n', '400', /not a valid HTTP request/],
      [`GET /${'x'.repeat(20_000)} HTTP/1.1\r\nHost: x\r\n\r\n`, '431', /too long/],
      [`GET / HTTP/1.1\r\nHost: x\r\nX-Long: ${'x'.repeat(20_000)}\r\n\r\n`, '431', /too long/],
      ['POST /api/projects HTTP/1.1\r\nHost: x\r\nContent-Length: 500\r\n\r\n{"name":', '400', /ended before/, true],
      ['POST /api/media?name=a.png HTTP/1.1\r\nHost: x\r\nContent-Length: 5000000\r\n\r\nabc', '400', /ended before/, true],
    ];
    for (const [text, status, message, half] of cases) {
      const answer = await raw(server.port, text, half);
      expect(answer).toMatch(new RegExp(`^HTTP/1.1 ${status} [\\s\\S]*Content-Type: application/json`));
      expect(body(answer).error).toMatch(message);
    }
    await server.stop();
  });

  it('a reader of the log that goes away does not disturb anybody', async () => {
    const server = await startServer(), a = api(server.url), m = await a.upload(dir + 'photo.jpg');
    server.process.stdout!.destroy();
    server.process.stderr!.destroy();
    // Nobody may read it now, which the server writes to its log.
    chmodSync(join(server.dataDir, 'media', m.id, 'original.jpg'), 0);
    for (let i = 0; i < 5; i++) expect((await a.get(`/api/media/${m.id}/file`)).status).toBe(500);
    expect((await a.get('/api/media')).body.media.length).toBe(1);
    expect((await a.post('/api/projects', project())).status).toBe(201);
    expect(await server.stop()).toBeLessThan(2000);
  });

  it('a client that asks first gets its answer before it sends the file', async () => {
    const server = await startServer();
    const ask = (length: number) => new Promise<string>((done) => {
      const s = connect(server.port, '127.0.0.1');
      s.once('data', (d) => { done(String(d).split('\r\n')[0]); s.destroy(); });
      s.on('error', () => {});
      s.write(`POST /api/media?name=a.mp4 HTTP/1.1\r\nHost: x\r\nExpect: 100-continue\r\nContent-Length: ${length}\r\n\r\n`);
    });
    expect([await ask(1000), await ask(900 * 1024 ** 4)]).toEqual(['HTTP/1.1 100 Continue', 'HTTP/1.1 507 Insufficient Storage']);
    await server.stop();
  });
});
