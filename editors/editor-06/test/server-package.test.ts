// Projects as one file: sent, received somewhere else, and refused when anything about the file is wrong.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MediaItem, Project } from '@shared/types';
import { readTar, tarEnd, tarHeader, tarPadding, tarSize } from '../src/server/tar';
import { dir, fixtures } from './fixtures.mjs';
import { api, project } from './helpers/api';
import { newDataDir, startServer, type TestServer } from './helpers/server';

fixtures(['small25.mp4', 'landscape.mp4', 'photo.jpg', 'mono.wav', 'logo.png']);

const download = async (server: TestServer, id: string) => {
  const r = await fetch(`${server.url}/api/projects/${id}/package`);
  return { status: r.status, headers: r.headers, bytes: Buffer.from(await r.arrayBuffer()) };
};
const when = new Date(0);
/** A tar file with these entries. */
const pack = (entries: [string, Buffer][]) => Buffer.concat([...entries.flatMap(([name, data]) => [tarHeader(name, data.length, when), data, tarPadding(data.length)]), tarEnd()]);
const manifest = (p: object, media: { id: string; name: string; entry: string }[], rushes: unknown = 1): [string, Buffer] => ['project.json', Buffer.from(JSON.stringify({ rushes, project: p, media }))];
const everything = async (server: TestServer) => {
  const a = api(server.url);
  return [(await a.get('/api/media')).body.media.length, (await a.get('/api/projects')).body.projects.length, readdirSync(join(server.dataDir, 'media')).length, readdirSync(join(server.dataDir, 'tmp')).filter((f) => /-m[0-9a-f]{16}$/.test(f)).length];
};

describe.concurrent('project packages', () => {
  it('bring a whole project to another computer', async () => {
    const [here, there] = [await startServer(), await startServer()], a = api(here.url), b = api(there.url);
    const [video, photo, sound, logo] = await Promise.all([a.upload(dir + 'small25.mp4', 'Größe ½ "Urlaub"/2024.mp4'), a.upload(dir + 'photo.jpg'), a.upload(dir + 'mono.wav', '日本.wav'), a.upload(dir + 'logo.png', '.png')]);
    await a.upload(dir + 'landscape.mp4', 'not used.mp4');
    const p = await a.create({
      ...project({ name: 'Größe: 1/2', clips: [{ mediaId: video.id, out: 8 }, { mediaId: photo.id, start: 8, out: 3 }, { mediaId: video.id, start: 11, in: 1, out: 2 }], audio: [{ mediaId: sound.id, out: 5, volume: 0.5, synced: { to: video.id, by: 1.25 } }], titles: [{ text: 'Hi\nthere' }] }),
      overlays: [{ id: 'o1', kind: 'media', track: 1, mediaId: logo.id, start: 1, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0 }],
    } as never);
    const sent = await download(here, p.id);
    expect([sent.status, sent.headers.get('content-type'), Number(sent.headers.get('content-length')), sent.headers.get('content-disposition')])
      .toEqual([200, 'application/octet-stream', sent.bytes.length, `attachment; filename="Gr__e: 1/2.rushes"; filename*=UTF-8''Gr%C3%B6%C3%9Fe%3A%201%2F2.rushes`]);

    // Every tar program can look inside, and finds the files as they were uploaded.
    const folder = newDataDir();
    writeFileSync(join(folder, 'p.tar'), sent.bytes);
    const names = execFileSync('tar', ['-tf', join(folder, 'p.tar')]).toString().trim().split('\n');
    expect(names[0]).toBe('project.json');
    expect(names.length).toBe(5);
    mkdirSync(join(folder, 'out'));
    execFileSync('tar', ['-xf', join(folder, 'p.tar'), '-C', join(folder, 'out')]);
    expect(readFileSync(join(folder, 'out', names[1])).equals(readFileSync(dir + 'small25.mp4'))).toBe(true);

    const got = await b.post<Project>('/api/projects/package', sent.bytes);
    expect(got.status, JSON.stringify(got.body)).toBe(201);
    const media = (await b.get<{ media: MediaItem[] }>('/api/media')).body.media, twin = (m: MediaItem) => media.find((x) => x.name === m.name)!;
    expect(media.map((m) => m.name).sort()).toEqual([video, photo, sound, logo].map((m) => m.name).sort());
    for (const m of [video, photo, sound, logo]) {
      expect(twin(m)).toMatchObject({ type: m.type, size: m.size, duration: m.duration, width: m.width, height: m.height, projectId: got.body.id });
      expect(twin(m).id).not.toBe(m.id);
    }
    const twinOf = (id: string) => twin([video, photo, sound, logo].find((m) => m.id === id)!).id;
    const swap = <T extends { mediaId: string; synced?: { to: string } }>(list: T[]) => list.map((x) => ({ ...x, mediaId: twinOf(x.mediaId), ...(x.synced ? { synced: { ...x.synced, to: twinOf(x.synced.to) } } : {}) }));
    expect(got.body).toEqual({ ...p, id: got.body.id, version: 1, clips: swap(p.clips), audio: swap(p.audio), overlays: swap((p as Project & { overlays: { mediaId: string }[] }).overlays) });
    expect((await b.prepared(twin(video).id)).derived.video).toBe('ready');
    expect((await b.get(`/api/projects/${got.body.id}/frame?t=2`)).status).toBe(200);
    expect((await fetch(`${there.url}/api/media/${twin(sound).id}/file`).then((r) => r.arrayBuffer())).byteLength).toBe(sound.size);

    // Received again, the files are there already.
    const again = await b.post<Project>('/api/projects/package', sent.bytes);
    expect([again.status, again.body.clips.map((c) => c.mediaId)]).toEqual([201, got.body.clips.map((c) => c.mediaId)]);
    expect(again.body.id).not.toBe(got.body.id);
    expect(await everything(there)).toEqual([4, 2, 4, 0]);
    await Promise.all([here.stop(), there.stop()]);
  });

  it('do not mistake a file of the same size for the same file', async () => {
    const server = await startServer(), a = api(server.url), bytes = readFileSync(dir + 'mono.wav'), other = Buffer.from(bytes);
    other[other.length - 100] ^= 1;
    const mine = (await a.post<MediaItem>('/api/media?name=a.wav', bytes)).body;
    const r = await a.post<Project>('/api/projects/package', pack([manifest(project({ audio: [{ mediaId: mine.id, out: 2 }] }), [{ id: mine.id, name: 'a.wav', entry: 'x' }]), ['x', other]]));
    expect(r.status).toBe(201);
    const id = r.body.audio[0].mediaId;
    expect(id).not.toBe(mine.id);
    const kept = await fetch(`${server.url}/api/media/${id}/file`);
    expect(Buffer.from(await kept.arrayBuffer()).equals(other)).toBe(true);
    await server.stop();
  });

  it('add nothing when something is wrong with them', async () => {
    const server = await startServer(), a = api(server.url);
    const photo = readFileSync(dir + 'photo.jpg'), sound = readFileSync(dir + 'mono.wav'), files = [{ id: 'm1', name: 'photo.jpg', entry: 'media/1' }, { id: 'm2', name: 'mono.wav', entry: 'media/2' }];
    const p = project({ clips: [{ mediaId: 'm1', out: 2 }], audio: [{ mediaId: 'm2', out: 2 }] }), good: [string, Buffer][] = [manifest(p, files), ['media/1', photo], ['media/2', sound]], whole = pack(good);
    const damaged = Buffer.from(whole);
    damaged[whole.length - 1024 - sound.length - 512 - 200] ^= 0xff;
    const badHeader = Buffer.from(whole), second = tarSize([good[0][1].length]) - 1024;
    badHeader[second + 125] = 0x39;
    const huge = tarHeader('project.json', 9 * 1024 ** 3, when);
    const cases: [string, Buffer | string, RegExp][] = [
      ['nothing', '', /not a project package/], ['a photo', photo, /not a project package/], ['text', 'hello '.repeat(500), /not a project package/],
      ['another tar', pack([['readme.txt', Buffer.from('hi')]]), /not a project package/], ['an endless manifest', huge, /not a project package/],
      ['a manifest that is no JSON', pack([['project.json', Buffer.from('{')]]), /not a project package/],
      ['a manifest with other things', pack([['project.json', Buffer.from('[1]')]]), /not a project package/],
      ['a list of nonsense', pack([['project.json', Buffer.from(JSON.stringify({ rushes: 1, project: p, media: [5, null] }))]]), /not a project package/],
      ['a newer version', pack([manifest(p, files, 2)]), /newer version of Rushes/],
      ['cut off', whole.subarray(0, whole.length - 5000), /damaged: it ends too early/], ['cut off early', whole.subarray(0, 60_000), /damaged: it ends too early/],
      ['a damaged header', badHeader, /damaged: a header is damaged/],
      ['a file that is missing', pack(good.slice(0, 2)), /incomplete: mono\.wav is missing/],
      ['a file that is not listed', pack([manifest(p, files.slice(0, 1)), ...good.slice(1)]), /cannot be used/],
      ['a file that cannot be used', pack([good[0], good[1], ['media/2', Buffer.from('no sound at all')]]), /cannot be used/],
      ['a playlist that points elsewhere', pack([good[0], good[1], ['media/2', Buffer.from('#EXTM3U\n#EXTINF:1,\n/etc/passwd\n')]]), /playlist/],
      ['a wrong project', pack([manifest({ ...p, fps: 1000 }, files), ...good.slice(1)]), /The project in this package cannot be used\. .*fps/],
      ['a project that is a string', pack([manifest('x' as never, files), ...good.slice(1)]), /not a project package/],
      ['lists that are none', pack([manifest({ ...p, clips: 7, audio: [null] }, files), ...good.slice(1)]), /cannot be used/],
      ['more than the file has', pack([manifest(project({ audio: [{ mediaId: 'm2', out: 60 }] }), files), ...good.slice(1)]), /cannot be used/],
    ];
    for (const [what, body, message] of cases) {
      const r = await a.post('/api/projects/package', body).catch((e: Error) => { throw new Error(`${what}: ${e.message}`, { cause: e }); });
      expect([what, r.status, r.body.error]).toEqual([what, 400, expect.stringMatching(message)]);
      expect(await everything(server).then((e) => [what, e[0], e[1], e[3]])).toEqual([what, 0, 0, 0]);
    }
    // A header names only a place in the package, never one on the disk.
    const names = [{ ...files[0], name: '../../../evil.jpg', entry: '../../../../evil' }, { ...files[1], name: '/etc/evil.wav', entry: '/etc/evil' }];
    const r = await a.post<Project>('/api/projects/package', pack([manifest(p, names), ['../../../../evil', photo], ['/etc/evil', sound]]));
    expect(r.status).toBe(201);
    expect(await everything(server)).toEqual([2, 1, 2, 0]);
    expect(readdirSync(join(server.dataDir, 'media', r.body.clips[0].mediaId)).sort()).toEqual(['image.jpg', 'original.jpg', 'poster.jpg']);
    expect((await a.get('/api/projects/nope/package')).status).toBe(404);
    expect(server.log()).not.toContain('Error');
    await server.stop();
  });

  it('forgive another computer that measures a little shorter', async () => {
    const server = await startServer(), a = api(server.url), body = (out: number) => pack([manifest(project({ audio: [{ mediaId: 'm', out }] }), [{ id: 'm', name: 'a.wav', entry: 'a' }]), ['a', readFileSync(dir + 'mono.wav')]]);
    const r = await a.post<Project>('/api/projects/package', body(6.02));
    expect([r.status, r.body.audio[0].out]).toEqual([201, 6]);
    expect((await a.post('/api/projects/package', body(6.7))).status).toBe(400);
    await server.stop();
  });

  it('leave nothing when the sender goes away', async () => {
    const server = await startServer(), whole = pack([manifest(project({ clips: [{ mediaId: 'm', out: 2 }] }), [{ id: 'm', name: 'a.mp4', entry: 'a' }]), ['a', readFileSync(dir + 'landscape.mp4')]]);
    await new Promise<void>((done) => {
      const req = request(`${server.url}/api/projects/package`, { method: 'POST', headers: { 'Content-Length': whole.length } });
      req.on('error', () => done());
      req.write(whole.subarray(0, whole.length >> 1), () => setTimeout(() => req.destroy(new Error('gone')), 100));
    });
    for (let i = 0; i < 100 && (await everything(server))[3]; i++) await new Promise((r) => setTimeout(r, 50));
    expect(await everything(server)).toEqual([0, 0, 0, 0]);
    expect(server.log()).not.toContain('Error');
    await server.stop();
  });
});

describe('the container', () => {
  const read = async (bytes: Buffer, piece: number) => {
    const out: [string, number, string][] = [];
    const chunks = async function* () { for (let at = 0; at < bytes.length; at += piece) yield bytes.subarray(at, at + piece); };
    for await (const { name, size, data } of readTar(chunks())) {
      const parts: Buffer[] = [];
      if (name !== 'skipped') for await (const part of data) parts.push(part);
      out.push([name, size, Buffer.concat(parts).toString()]);
    }
    return out;
  };
  it('is read the same however it arrives', async () => {
    const all = pack([['a', Buffer.from('one')], ['skipped', Buffer.alloc(3000, 'x')], ['empty', Buffer.alloc(0)], ['b', Buffer.alloc(512, 'y')]]);
    for (const piece of [1, 7, 512, 1000, 1 << 20]) expect(await read(all, piece)).toEqual([['a', 3, 'one'], ['skipped', 3000, ''], ['empty', 0, ''], ['b', 512, 'y'.repeat(512)]]);
  });
  it('is made by other programs too', async () => {
    const folder = newDataDir(), long = `${'folder/'.repeat(15)}file.txt`;
    mkdirSync(join(folder, 'folder/'.repeat(15)), { recursive: true });
    writeFileSync(join(folder, long), 'hello');
    execFileSync('tar', ['--format', 'ustar', '-cf', join(folder, 'x.tar'), '-C', folder, 'folder'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
    expect(await read(readFileSync(join(folder, 'x.tar')), 4096)).toEqual([[long, 5, 'hello']]);
  });
  it('holds files of any size', async () => {
    for (const size of [0, 1, 8 ** 11 - 1, 8 ** 11, 5e12]) {
      const chunks = async function* () { yield tarHeader('big', size, when); };
      const first = await readTar(chunks()).next();
      expect([first.value?.name, first.value?.size]).toEqual(['big', size]);
    }
    expect(tarSize([0, 1, 512, 513])).toBe(512 * (1 + 2 + 2 + 3 + 2));
  });
});
