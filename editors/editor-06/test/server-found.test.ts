// Files without an entry in the database may be the only copies of what somebody has filmed. The server never just deletes them.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MediaItem } from '@shared/types';
import { clearFound } from '../src/server/found';
import { dir, fixtures } from './fixtures.mjs';
import { api, project } from './helpers/api';
import { newDataDir, startServer } from './helpers/server';

fixtures(['small25.mp4', 'photo.jpg']);
const list = (...path: string[]) => (existsSync(join(...path)) ? readdirSync(join(...path)).sort() : []);

describe.concurrent('files the database does not know', () => {
  it('stay when the database is lost, until somebody deletes them', async () => {
    const server = await startServer(), a = api(server.url);
    const media = [await a.upload(dir + 'small25.mp4'), await a.upload(dir + 'photo.jpg')], ids = media.map((m) => m.id).sort();
    const p = await a.create(project({ clips: [{ mediaId: media[0].id, out: 1 }] })), job = await a.export(p.id, { quality: 'draft', height: 180 });
    expect(job.status, job.error ?? '').toBe('done');
    await server.kill();
    // A backup of rushes.db and the folders alone: what was written last is still in rushes.db-wal.
    const dataDir = newDataDir();
    cpSync(server.dataDir, dataDir, { recursive: true, filter: (path) => !/rushes\.db-/.test(path) });
    let copy = await startServer({ dataDir });
    const b = api(copy.url);
    expect((await b.get('/api/media')).body.media).toEqual([]);
    const check = () => {
      expect([list(dataDir, 'found'), list(dataDir, 'found/media'), list(dataDir, 'found/exports')]).toEqual([['exports', 'media'], ids, [job.id]]);
      for (const [m, name] of [[media[0], 'small25.mp4'], [media[1], 'photo.jpg']] as [MediaItem, string][]) {
        expect(readFileSync(join(dataDir, 'found/media', m.id, `original.${name.split('.')[1]}`)).equals(readFileSync(dir + name))).toBe(true);
      }
      expect(list(dataDir, 'found/exports', job.id)).toEqual(['video.mp4']);
    };
    check();
    expect(copy.log().match(/The database is new, but there are files from before: 2 in media\/ and 1 in exports\/\. They are now in .*found and stay there/g)).toHaveLength(1);
    // It is no longer empty now, and nothing changes for them.
    const again = await b.upload(dir + 'photo.jpg');
    copy = await copy.restart();
    expect(list(dataDir, 'media')).toEqual([again.id]);
    await clearFound(dataDir, new Date('2999-01-01'));
    check();
    expect(copy.log()).not.toContain('files');
    await copy.stop();
  });

  it('are kept for a month when there are only some, without what was never finished', async () => {
    let server = await startServer();
    const a = api(server.url), kept = await a.upload(dir + 'photo.jpg'), { dataDir } = server;
    await server.stop();
    const put = (path: string, text = 'x') => { mkdirSync(join(dataDir, path, '..'), { recursive: true }); writeFileSync(join(dataDir, path), text); };
    const whole = `m${'1'.repeat(16)}`, rest = `m${'2'.repeat(16)}`, film = `e${'3'.repeat(16)}`, unfinished = `e${'4'.repeat(16)}`;
    put(`media/${whole}/original.mov`); put(`media/${whole}/image.jpg`); put('media/by-hand.mp4'); put('media/.DS_Store');
    for (const name of ['image.jpg', 'poster.jpg', 'audio.pcm', 'h264/0.bin', 'strips/12.jpg', '.DS_Store']) put(`media/${rest}/${name}`);
    put(`exports/${film}/video.mp4`); put(`exports/${unfinished}/chunk-00000-abc.mp4`); put(`exports/${unfinished}/sound.m4a`);
    server = await server.restart();
    const [day] = list(dataDir, 'found'), at = (d: number) => new Date(Date.now() + d * 24 * 3_600_000);
    expect([day, list(dataDir, 'found')]).toEqual([`until-${at(30).toISOString().slice(0, 10)}`, [day]]);
    expect([list(dataDir, 'found', day, 'media'), list(dataDir, 'found', day, 'media', whole), list(dataDir, 'found', day, 'exports')]).toEqual([['by-hand.mp4', whole], ['image.jpg', 'original.mov'], [film]]);
    expect([list(dataDir, 'media'), list(dataDir, 'exports')]).toEqual([['.DS_Store', kept.id], []]);
    expect(server.log()).toMatch(/There are files that the database does not know: 2 in media\/ and 1 in exports\//);
    await server.stop();
    // The same name once more must not replace the first one.
    put(`media/${whole}/original.mov`, 'y');
    server = await server.restart();
    expect(list(dataDir, 'found', day, 'media')).toEqual(['by-hand.mp4', whole, `${whole}-2`]);
    await server.stop();

    mkdirSync(join(dataDir, 'found', 'until-later'));
    await clearFound(dataDir, at(30));
    expect(list(dataDir, 'found')).toEqual([day, 'until-later']);
    await clearFound(dataDir, at(31));
    expect(list(dataDir, 'found')).toEqual(['until-later']);
    rmSync(join(dataDir, 'found'), { recursive: true });
    await clearFound(dataDir);
  });

  it('are kept as well when somebody has put folders of their own there', async () => {
    let server = await startServer();
    const kept = await api(server.url).upload(dir + 'photo.jpg'), { dataDir } = server, elsewhere = newDataDir();
    await server.stop();
    const put = (path: string) => { mkdirSync(join(dataDir, path, '..'), { recursive: true }); writeFileSync(join(dataDir, path), path); };
    const odd = `m${'5'.repeat(16)}`, mine = ['media/Holiday footage/beach.mp4', 'media/Holiday footage/day 2/hotel.mov', 'media/poster/poster.jpg', `media/${odd}/image.jpg`, `media/${odd}/my notes.txt`, 'exports/final/my film.mp4'];
    mine.forEach(put);
    writeFileSync(join(elsewhere, 'far.mp4'), 'x');
    symlinkSync(elsewhere, join(dataDir, 'media/link'));
    mkdirSync(join(dataDir, 'media/empty'));
    server = await server.restart();
    const [day] = list(dataDir, 'found');
    for (const path of mine) expect(readFileSync(join(dataDir, 'found', day, path), 'utf8')).toBe(path);
    expect([list(dataDir, 'found', day, 'media'), list(dataDir, 'media'), list(dataDir, 'exports')]).toEqual([['Holiday footage', 'link', odd, 'poster'], [kept.id], []]);
    expect(list(elsewhere)).toEqual(['far.mp4']);
    await server.stop();
  });

  it('come back with the database they belong to', async () => {
    let server = await startServer(), a = api(server.url);
    const { dataDir } = server, away = newDataDir(), names = ['rushes.db', 'rushes.db-wal', 'rushes.db-shm'];
    const video = await a.upload(dir + 'small25.mp4'), p = await a.create(project({ clips: [{ mediaId: video.id, out: 1 }] })), job = await a.export(p.id, { quality: 'draft', height: 180 });
    const film = Buffer.from(await (await fetch(`${server.url}/api/exports/${job.id}/file`)).arrayBuffer());
    expect(film.length).toBeGreaterThan(1000);
    /** Puts the database into another folder, and any that is there in its place. */
    const swap = (from: string, to: string) => { for (const name of names) { rmSync(join(to, name), { force: true }); if (existsSync(join(from, name))) renameSync(join(from, name), join(to, name)); } };
    const works = async (from: string) => {
      const found = `The database knows files that were put aside in ${join(dataDir, 'found')}. They are back: 1 to media/ and 1 to exports/.`;
      expect(server.log(), from).toContain(found);
      expect([list(dataDir, 'media'), list(dataDir, 'exports')], from).toEqual([[video.id], [job.id]]);
      expect(Buffer.from(await (await fetch(`${server.url}/api/media/${video.id}/file`)).arrayBuffer()).equals(readFileSync(dir + 'small25.mp4')), from).toBe(true);
      expect(Buffer.from(await (await fetch(`${server.url}/api/exports/${job.id}/file`)).arrayBuffer()).equals(film), from).toBe(true);
    };
    await server.kill();

    swap(dataDir, away);
    server = await server.restart();
    expect((await api(server.url).get('/api/media')).body.media).toEqual([]);
    expect([list(dataDir, 'media'), list(dataDir, 'found/media')]).toEqual([[], [video.id]]);
    await server.stop();
    swap(away, dataDir);
    server = await server.restart(); a = api(server.url);
    await works('found');
    expect(existsSync(join(dataDir, 'found'))).toBe(false);
    await server.stop();

    // The same with a database that has other things in it, so that the files wait for a month only.
    swap(dataDir, away);
    server = await server.restart();
    const other = await api(server.url).upload(dir + 'photo.jpg');
    await server.stop();
    mkdirSync(join(dataDir, 'media', video.id), { recursive: true });
    renameSync(join(dataDir, 'found/media', video.id), join(dataDir, 'media', video.id));
    renameSync(join(dataDir, 'found/exports', job.id), join(dataDir, 'exports', job.id));
    server = await server.restart();
    const [day] = list(dataDir, 'found');
    expect(list(dataDir, 'found', day, 'media')).toEqual([video.id]);
    await server.stop();
    swap(away, dataDir);
    rmSync(join(dataDir, 'media', other.id), { recursive: true });
    server = await server.restart(); a = api(server.url);
    await works(day);
    expect(existsSync(join(dataDir, 'found'))).toBe(false);
    const again = await a.export(p.id, { quality: 'draft', height: 180, range: { start: 0, end: 0.5 } });
    expect(again.status, again.error ?? '').toBe('done');
    await server.stop();
  });

  it('that are missing are named instead of a broken answer', async () => {
    const server = await startServer(), a = api(server.url), [video, photo] = [await a.upload(dir + 'small25.mp4'), await a.upload(dir + 'photo.jpg')];
    const p = await a.create(project({ clips: [{ mediaId: video.id, out: 1 }, { mediaId: photo.id, start: 1, out: 1 }] }));
    await a.prepared(video.id);
    for (const m of [video, photo]) rmSync(join(server.dataDir, 'media', m.id), { recursive: true });
    for (const [path, name] of [[`media/${video.id}/file`, 'small25.mp4'], [`media/${photo.id}/file`, 'photo.jpg'], [`media/${video.id}/still?t=1`, 'small25.mp4'], [`projects/${p.id}/package`, '']]) {
      const r = await a.call(path.includes('still') ? 'POST' : 'GET', `/api/${path}`);
      expect([r.status, r.body.error], path).toEqual([404, expect.stringMatching(new RegExp(`^The file of .*${name} is missing in the data folder`))]);
    }
    expect((await a.get('/api/media')).body.media).toHaveLength(2);
    await server.stop();
  });
});
