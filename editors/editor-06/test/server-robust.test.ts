// What must hold when things go wrong: kill -9, full disks, huge files, busy ports.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { once } from 'node:events';
import { describe, expect, it } from 'vitest';
import type { MediaItem, Project } from '@shared/types';
import { openDatabase } from '../src/server/db';
import { Events } from '../src/server/events';
import { TempFiles } from '../src/server/files';
import { Media } from '../src/server/media';
import { dir, fixtures } from './fixtures.mjs';
import { api, project } from './helpers/api';
import { newDataDir, startServer } from './helpers/server';

fixtures(['small25.mp4', 'photo.jpg', 'mono.wav', 'hlg4k.mov']);

/** Resident memory in MB, without the helper processes. */
const memory = (pid: number) => Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)]).toString()) / 1024;
const children = (pid: number) => { try { return execFileSync('pgrep', ['-P', String(pid)]).toString().trim().split('\n').map(Number); } catch { return []; } };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe.concurrent('robustness', () => {
  it('kill -9 during uploads and saves loses nothing that was confirmed', async () => {
    let server = await startServer();
    const media = new Map<string, MediaItem>(), projects = new Map<string, Project>();
    for (let round = 0; round < 4; round++) {
      const a = api(server.url);
      let going = true;
      const work = [
        ...['small25.mp4', 'photo.jpg', 'mono.wav', 'small25.mp4'].map(async (name) => {
          while (going) { const r = await a.send(dir + name).catch(() => null); if (r?.status === 201) media.set(r.body.id, r.body); else if (r) throw new Error(JSON.stringify(r.body)); }
        }),
        ...[1, 2, 3].map(async (n) => {
          let p = await a.create(project({ name: `${round}.${n}` })).catch(() => null);
          for (let i = 0; going && p; i++) {
            projects.set(p.id, p);
            const r = await a.put<Project>(`/api/projects/${p.id}`, { ...p, name: `${round}.${n}.${i}` }).catch(() => null);
            p = r?.status === 200 ? r.body : null;
          }
        }),
      ];
      const goal = media.size + 3;
      while (media.size < goal) await new Promise((r) => setTimeout(r, 20));
      await new Promise((r) => setTimeout(r, round * 70));
      going = false;
      await server.kill();
      await Promise.all(work);
      server = await server.restart();
      const b = api(server.url);
      const list = (await b.get<{ media: MediaItem[] }>('/api/media')).body.media;
      for (const m of media.values()) expect(list.find((x) => x.id === m.id)?.size).toBe(m.size);
      // Every item that is listed is complete, and nothing else lies around.
      for (const m of list) expect((await fetch(`${server.url}/api/media/${m.id}/file`).then((r) => r.arrayBuffer())).byteLength).toBe(m.size);
      expect(readdirSync(join(server.dataDir, 'media')).sort()).toEqual(list.map((m) => m.id).sort());
      const saved = (await b.get<{ projects: Project[] }>('/api/projects')).body.projects;
      for (const p of projects.values()) {
        const now = saved.find((x) => x.id === p.id)!;
        // The save that was under way may have made it or not.
        expect([p.version, p.version + 1]).toContain(now.version);
        if (now.version === p.version) expect(now).toEqual(p);
      }
    }
    expect(media.size).toBeGreaterThan(4);
    expect(projects.size).toBeGreaterThan(4);
    await server.stop();
  });

  it('takes a file of more than 2 GB with little memory', async () => {
    const server = await startServer(), a = api(server.url);
    // A normal video followed by a "free" box that fills it up.
    const start = readFileSync(dir + 'small25.mp4'), size = 2.2 * 1024 ** 3 >>> 0;
    const free = Buffer.alloc(8);
    free.writeUInt32BE(size - start.length, 0); free.write('free', 4, 'latin1');
    let top = 0;
    const watch = setInterval(() => { top = Math.max(top, memory(server.process.pid!)); }, 50);
    const before = memory(server.process.pid!);
    const answer = await new Promise<{ status: number; body: MediaItem }>((done, fail) => {
      const req = request(`${server.url}/api/media?name=big.mp4`, { method: 'POST', headers: { 'Content-Length': size } }, (res) => {
        let text = '';
        res.on('data', (d) => { text += d; });
        res.on('end', () => done({ status: res.statusCode!, body: JSON.parse(text) }));
      });
      req.on('error', fail);
      void (async () => {
        req.write(start); req.write(free);
        const zeros = Buffer.alloc(4 << 20);
        for (let left = size - start.length - 8; left > 0; left -= zeros.length) if (!req.write(left < zeros.length ? zeros.subarray(0, left) : zeros)) await once(req, 'drain');
        req.end();
      })();
    });
    clearInterval(watch);
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    expect(answer.body).toMatchObject({ size, duration: 8, width: 640 });
    expect(top - before).toBeLessThan(150);
    const end = await fetch(`${server.url}/api/media/${answer.body.id}/file`, { headers: { Range: 'bytes=-10' } });
    expect([end.status, end.headers.get('content-range')]).toEqual([206, `bytes ${size - 10}-${size - 1}/${size}`]);
    expect((await a.prepared(answer.body.id)).derived.video).toBe('ready');
    await server.stop();
    execFileSync('rm', ['-r', server.dataDir]);
  });

  it('stops quickly in the middle of work and takes its helpers along', async () => {
    const server = await startServer(), a = api(server.url);
    await Promise.all(Array.from({ length: 4 }, () => a.upload(dir + 'hlg4k.mov')));
    const events = request(`${server.url}/api/events`).end();
    events.on('error', () => {});
    await once(events, 'response');
    const pending = a.send(dir + 'hlg4k.mov').catch(() => null);
    await new Promise((r) => setTimeout(r, 50));
    const helpers = children(server.process.pid!);
    expect(helpers.length).toBeGreaterThan(0);
    expect(await server.stop()).toBeLessThan(2000);
    await pending;
    await new Promise((r) => setTimeout(r, 200));
    expect(helpers.filter(alive)).toEqual([]);
    expect(server.log()).not.toMatch(/Error/);
  });

  it('decodes in software when the hardware decoder fails', async () => {
    const folder = newDataDir(), real = execFileSync('which', ['ffmpeg']).toString().trim();
    writeFileSync(join(folder, 'ffmpeg'), `#!/bin/sh\ncase "$*" in *-hwaccel*) echo hw >> "${folder}/tries"; echo 'hardware accelerator failed to decode picture' >&2; exit 1;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    const server = await startServer({ env: { PATH: `${folder}:${process.env.PATH}` } }), a = api(server.url);
    const item = await a.prepared((await a.upload(dir + 'hlg4k.mov')).id);
    expect(item.derived.video).toBe('ready');
    expect((await a.post(`/api/media/${item.id}/still?t=1`)).status).toBe(201);
    if (process.platform === 'darwin') expect(existsSync(join(folder, 'tries'))).toBe(true);
    await server.stop();
  });

  it('deletes files a day after their item, unless an export or an older version needs them', async () => {
    const dataDir = newDataDir(), needed = new Set(['mkept']);
    const db = openDatabase(dataDir), events = new Events(), temp = new TempFiles(join(dataDir, 'tmp'));
    const hours = (h: number) => Date.now() - h * 3_600_000;
    for (const [id, deleted] of [['mlive', null], ['mnew', hours(23)], ['mold', hours(25)], ['mkept', hours(25)]] as const) {
      const item = { id, name: `${id}.wav`, type: 'audio', duration: 1, hasAudio: true, derived: { audio: 'ready', video: 'none', progress: 1 } };
      db.prepare('INSERT INTO media (id, item, source, ext, deleted_at) VALUES (?, ?, ?, ?, ?)').run(id, JSON.stringify(item), '{}', 'wav', deleted);
      mkdirSync(join(dataDir, 'media', id), { recursive: true });
    }
    const versions = new Set(['mkept']);
    const media = new Media({
      dataDir, db, events, exports: { usesMedia: (id: string) => needed.has(id) }, projects: { mediaInVersions: async () => versions },
    } as never, temp);
    const left = () => readdirSync(join(dataDir, 'media')).sort();
    await media.collect();
    expect(left()).toEqual(['mkept', 'mlive', 'mnew']);
    expect([media.list().map((m) => m.id), media.getAny('mkept')?.name, media.get('mkept')]).toEqual([['mlive'], 'mkept.wav', undefined]);
    expect(() => media.restore('mkept')).toThrow('gone');
    needed.clear();
    await media.collect();
    expect(left()).toEqual(['mkept', 'mlive', 'mnew']);
    versions.clear();
    await media.collect();
    expect(left()).toEqual(['mlive', 'mnew']);
    media.close(); events.close(); db.close();
  });

  it('kill -9 leaves no helpers behind either', async () => {
    const server = await startServer(), a = api(server.url);
    await Promise.all(Array.from({ length: 4 }, () => a.upload(dir + 'hlg4k.mov')));
    const helpers = children(server.process.pid!);
    expect(helpers.length).toBeGreaterThan(0);
    await server.kill();
    // Each notices when it wants to hand over its next result, which takes a while on a busy computer.
    for (let i = 0; i < 300 && helpers.some(alive); i++) await new Promise((r) => setTimeout(r, 100));
    expect(helpers.filter(alive)).toEqual([]);
  });

  it('says so when the port or the data folder is taken', async () => {
    const other = createServer().listen(0, '127.0.0.1');
    await once(other, 'listening');
    const { port } = other.address() as AddressInfo;
    await expect(startServer({ port })).rejects.toThrow(`Port ${port} is already in use`);
    other.close();
    const first = await startServer(), a = api(first.url);
    const p = await a.create(project());
    await expect(startServer({ dataDir: first.dataDir })).rejects.toThrow('Another Rushes server is already using this data folder');
    expect((await a.get(`/api/projects/${p.id}`)).status).toBe(200);
    await expect(startServer({ env: { PORT: 'x' }, port: 70000 })).rejects.toThrow('PORT must be a number');
    await first.stop();
  });

  it.runIf(process.platform === 'darwin')('a full disk is a clear answer, not a crash', async () => {
    const folder = newDataDir(), image = join(folder, 'small.dmg'), mount = join(folder, 'disk');
    execFileSync('hdiutil', ['create', '-size', '120m', '-fs', 'HFS+', '-volname', 'rushes-test', image], { stdio: 'ignore' });
    execFileSync('hdiutil', ['attach', image, '-nobrowse', '-mountpoint', mount], { stdio: 'ignore' });
    try {
      const server = await startServer({ dataDir: join(mount, 'data') }), a = api(server.url);
      const m = await a.upload(dir + 'small25.mp4');
      const p = await a.create(project({ clips: [{ mediaId: m.id, out: 2 }] }));
      const announced = await a.post('/api/media?name=big.wav', Buffer.alloc(100 << 20));
      expect([announced.status, announced.body.error]).toEqual([507, 'The disk is full. Free some space and try again.']);
      // Without a length the server only finds out while writing.
      const chunked = await new Promise<{ status: number; text: string }>((done, fail) => {
        const req = request(`${server.url}/api/media?name=big.wav`, { method: 'POST' }, (res) => { let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => done({ status: res.statusCode!, text })); });
        req.on('error', fail);
        const block = Buffer.alloc(1 << 20);
        let sent = 0;
        const more = () => { while (sent < 300 && !req.destroyed) { sent++; if (!req.write(block)) return; } if (sent >= 300) req.end(); };
        req.on('drain', more);
        more();
      });
      expect(chunked.status, chunked.text).toBe(507);
      expect(readdirSync(join(server.dataDir, 'tmp')).filter((f) => /-m/.test(f))).toEqual([]);
      expect((await a.get(`/api/projects/${p.id}`)).body).toEqual(p);
      expect((await a.put(`/api/projects/${p.id}`, p)).status).toBe(200);
      await server.stop();
    } finally {
      execFileSync('hdiutil', ['detach', mount, '-force'], { stdio: 'ignore' });
    }
    expect(existsSync(join(mount, 'data'))).toBe(false);
  });
});
