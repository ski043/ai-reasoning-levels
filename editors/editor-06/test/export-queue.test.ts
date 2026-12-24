// What happens around an export: many at once, cancelled, killed, with broken files, or with everything deleted.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, truncateSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExportJob, MediaItem } from '@shared/types';
import { api, project, until } from './helpers/api';
import { clip, exporter, framesOf, infoOf, soundOf } from './helpers/exports';
import { codesIn } from './helpers/frames';
import { startServer, type TestServer } from './helpers/server';

let server: TestServer, e: ReturnType<typeof exporter>;
beforeAll(async () => { server = await startServer(); e = exporter(server.url); });
afterAll(async () => { e.clean(); await server.stop(); });

const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);
const isOver = (j: ExportJob) => j.status !== 'queued' && j.status !== 'running';
const job = async (x: ReturnType<typeof api>, id: string) => (await x.get<ExportJob>(`/api/exports/${id}`)).body;
/** Waits for the end and checks on the way that the progress only grows. */
async function ended(x: ReturnType<typeof api>, id: string, from = 0): Promise<ExportJob> {
  let last = from;
  return until(async () => {
    const j = await job(x, id);
    if (j.progress < last) throw new Error(`progress went from ${last} to ${j.progress}`);
    if (j.progress === 1 && j.status !== 'done') throw new Error('finished before it was done');
    last = j.progress;
    return isOver(j) ? j : undefined;
  }, 120_000);
}
/** Command lines of running processes that contain a text. */
const processes = (text: string) => execFileSync('ps', ['-Axww', '-o', 'pid=,ppid=,command='], { maxBuffer: 1e8 }).toString().split('\n').filter((l) => l.includes(text));
const start = async (x: ReturnType<typeof exporter>, parts: Parameters<typeof project>[0], options?: object) => {
  const p = await x.create(project(parts)), r = await x.post<ExportJob>(`/api/projects/${p.id}/exports`, options);
  expect(r.status).toBe(202);
  return r.body;
};

describe('requests', () => {
  it('refuse what cannot be exported and say why', async () => {
    const l = await e.media('landscape.mp4'), empty = await e.create(project()), p = await e.create(project({ clips: [clip(l, 0, 0, 1)] }));
    const refused = async (id: string, body?: object) => { const r = await e.post(`/api/projects/${id}/exports`, body); return [r.status, r.body.error]; };
    expect(await refused(empty.id)).toEqual([400, 'This project is empty. Add something to the timeline first.']);
    expect(await refused(p.id, { range: { start: 2, end: 3 } })).toEqual([400, 'The chosen part lies after the end of the video.']);
    expect((await e.get(`/api/exports?projectId=${empty.id}`)).body.exports).toEqual([]);
  });
});

describe.concurrent('exports', () => {
  it('run side by side without getting mixed up', async () => {
    const names = ['landscape.mp4', 'silent.mp4', 'web.webm', 'surround.mkv', 'late-video.mp4', 'camera.ts'], media = await Promise.all(names.map((n) => e.media(n)));
    const jobs = await Promise.all(media.map((m, i) => start(e, { clips: [clip(m, 0, 1, 3 + (i % 2))] })));
    const done = await Promise.all(jobs.map((j) => ended(e, j.id)));
    for (const [i, j] of done.entries()) {
      expect([names[i], j.status, j.error, j.progress, j.duration]).toEqual([names[i], 'done', null, 1, 2 + (i % 2)]);
      const codes = await codesIn(await e.download(j));
      expect([names[i], codes.length]).toEqual([names[i], 60 + 30 * (i % 2)]);
      if (names[i] !== 'late-video.mp4') expect([names[i], codes]).toEqual([names[i], range(codes[0], codes.length)]);
    }
  });

  it('wait for their turn when there are too many', async () => {
    const p = { width: 320, height: 180, titles: [{ start: 0, end: 1 }] }, jobs = await Promise.all(Array.from({ length: 12 }, () => start(e, p)));
    const waiting = jobs.filter((j) => j.status === 'queued');
    expect(waiting.length).toBeGreaterThan(0);
    const cancelled = await e.del<ExportJob>(`/api/exports/${waiting.at(-1)!.id}`), done = await Promise.all(jobs.map((j) => ended(e, j.id)));
    // It may have started in the meantime, but it has not ended in any other way.
    expect(done.map((j) => j.status).sort()).toEqual([...(cancelled.status === 200 ? ['cancelled'] : ['done']), ...new Array(11).fill('done')]);
  });

  it('use the project as it was when they were started', async () => {
    const own = [await e.upload('test/.fixtures/landscape.mp4', 'own.mp4'), await e.upload('test/.fixtures/tone.wav', 'own.wav')];
    const p = await e.create(project({ width: 1920, height: 1080, clips: [clip(own[0], 0, 0, 12)], audio: [clip(own[1], 0, 0, 10)] }));
    const { body: j } = await e.post<ExportJob>(`/api/projects/${p.id}/exports`);
    expect((await e.get(`/api/exports/${j.id}/file`)).status).toBe(409);
    expect((await e.put(`/api/projects/${p.id}`, { ...p, clips: [], audio: [] })).status).toBe(200);
    for (const path of [`/api/media/${own[0].id}`, `/api/media/${own[1].id}`, `/api/projects/${p.id}`]) expect((await e.del(path)).status).toBe(204);
    expect(await codesIn(await e.download(await ended(e, j.id)))).toEqual(range(0, 360));
    expect((await e.del(`/api/exports/${j.id}`)).status).toBe(409);
  });

  it('stop at once when they are cancelled, and leave nothing behind', async () => {
    const m = await e.media('hlg4k.mov'), p = { width: 3840, height: 2160, clips: Array.from({ length: 6 }, (_, i) => clip(m, i * 4, 0, 4, { look: { id: 'teal-orange', amount: 1 } })) };
    const j = await start(e, p), folder = join(server.dataDir, 'exports', j.id);
    await until(async () => (processes(j.id).length > 0 ? true : undefined));
    const cancelled = await e.del<ExportJob>(`/api/exports/${j.id}`);
    expect([cancelled.status, cancelled.body.status, cancelled.body.finishedAt !== null]).toEqual([200, 'cancelled', true]);
    await until(async () => (!existsSync(folder) && !processes(j.id).length ? true : undefined), 5000);
    expect((await e.del(`/api/exports/${j.id}`)).status).toBe(409);
    expect((await e.get(`/api/exports/${j.id}/file`)).body.error).toBe('This export was cancelled.');
    expect((await job(e, j.id)).status).toBe('cancelled');
  });

  it('survive the death of a render worker', async () => {
    const l = await e.media('landscape.mp4');
    const j = await start(e, { width: 1920, height: 1080, clips: Array.from({ length: 4 }, (_, i) => clip(l, i * 12, 0, 12, { scale: 1.1 })) });
    // Two times: a worker, and an encoder.
    for (const which of ['render-worker.js', `${j.id}/chunk-`]) {
      const [line] = await until(async () => { const found = processes(which).filter((l) => which.startsWith('render') ? l.includes(` ${server.process.pid} `) : true); return found.length ? found : undefined; });
      process.kill(Number(line.trim().split(/\s+/)[0]), 'SIGKILL');
    }
    const file = await e.download(await ended(e, j.id));
    expect(await infoOf(file)).toMatchObject({ frames: 1440, even: true });
    expect(server.log()).toMatch(/ended unexpectedly|encoder ended early/);
  });

  it('get through damaged files, holding the last good picture', async () => {
    const m = await e.media('cut-off.mp4'), f = await e.download(await ended(e, (await start(e, { clips: [clip(m, 0, 0, m.duration!), clip(m, m.duration!, 0, 1, { reverse: true })] })).id));
    const codes = await codesIn(f), n = Math.round(m.duration! * 30);
    expect(codes).toHaveLength(n + 30);
    expect(codes.slice(0, 100)).toEqual(range(0, 100));
    expect(codes.slice(n)).toEqual(range(0, 30).reverse());
  });

  it('say which file is broken when there is nothing to show', async () => {
    const m = await e.upload('test/.fixtures/landscape.mp4', 'Holiday.mp4'), folder = join(server.dataDir, 'media', m.id);
    await e.prepared(m.id);
    // The disk has eaten the pictures. The index at the end of the file is still there.
    const path = join(folder, readdirSync(folder).find((n) => n.startsWith('original'))!), bytes = readFileSync(path), at = bytes.lastIndexOf('moov');
    writeFileSync(path, Buffer.concat([bytes.subarray(0, 100_000), Buffer.alloc(at - 104_096), bytes.subarray(at - 4096)]));
    const j = await ended(e, (await start(e, { clips: [clip(m, 0, 6, 9)] })).id);
    // Decoders invent something for missing pictures, or give up.
    if (j.status === 'failed') expect(j.error).toMatch(/^Holiday\.mp4 cannot be read at 0:0\d\. /);
    else expect((await framesOf(await e.download(j), 32, 18)).count).toBe(90);
    truncateSync(path, 1000);
    // Several workers run into it at the same time. People hear of the first place, not of the one that was found first.
    const k = await ended(e, (await start(e, { clips: [clip(m, 0, 3, 12)] })).id);
    expect(k).toMatchObject({ status: 'failed', size: null });
    expect(k.error).toBe('Holiday.mp4 cannot be read at 0:03. The file may be damaged there. Trim or replace the clip, then export again.');
    await until(async () => (existsSync(join(server.dataDir, 'exports', k.id)) ? undefined : true), 5000);
  });
});

describe('a server that is killed', () => {
  it('finishes its exports after the next start, without beginning again', async () => {
    const own = await startServer(), x = exporter(own.url);
    let again: TestServer | undefined;
    try {
      const l: MediaItem = await x.media('landscape.mp4'), t = await x.media('song.mp3');
      const parts = { width: 1920, height: 1080, clips: Array.from({ length: 8 }, (_, i) => clip(l, i * 12, 0, 12)), audio: [clip(t, 0, 0, 20)], titles: [{ start: 0, end: 96, text: 'Kill me' }] };
      const first = await start(x, parts), cut = await start(x, { ...parts, clips: parts.clips.slice(0, 3), titles: [] }), folder = join(own.dataDir, 'exports', first.id);
      const chunks = () => readdirSync(folder).filter((n) => /^chunk-.*\.mp4$/.test(n));
      await until(async () => (existsSync(folder) && chunks().length >= 2 ? true : undefined), 60_000);
      await own.kill();
      const kept = chunks(), before = kept.map((n) => readFileSync(join(folder, n)).length);
      // Nobody is left who would go on writing.
      await until(async () => (processes(resolve(own.dataDir)).length ? undefined : true), 5000);
      again = await own.restart();
      const y = exporter(again.url), list = (await y.get<{ exports: ExportJob[] }>('/api/exports')).body.exports;
      expect(list.map((j) => j.id)).toEqual([cut.id, first.id]);
      expect(list[1].progress).toBeGreaterThan(0);
      expect(kept.filter((n) => existsSync(join(folder, n))).map((n) => readFileSync(join(folder, n)).length)).toEqual(before);
      const [a, b] = await Promise.all([ended(y, first.id, list[1].progress), ended(y, cut.id)]);
      expect(await codesIn(await y.download(a))).toEqual(Array.from({ length: 8 }, () => range(0, 360)).flat());
      expect(await infoOf(await y.download(b))).toMatchObject({ frames: 1080, even: true, video: 36, audio: 36 });
      expect(readdirSync(folder)).toEqual(['video.mp4']);

      // An orderly stop in the middle is quick, ends every process, and loses nothing either.
      const c = await start(y, parts);
      await until(async () => ((await job(y, c.id)).progress > 0.05 ? true : undefined));
      expect(await again.stop()).toBeLessThan(3000);
      expect(processes(resolve(own.dataDir))).toEqual([]);
      again = await again.restart();
      expect((await ended(api(again.url), c.id)).status).toBe('done');
      y.clean();
    } finally {
      x.clean();
      await (again ?? own).stop();
    }
  });

  it('finishes files of every format, however often it is killed', async () => {
    let own = await startServer();
    const x = exporter(own.url);
    try {
      const l = await x.media('landscape.mp4'), t = await x.media('song.mp3');
      const parts = { width: 1280, height: 720, clips: Array.from({ length: 5 }, (_, i) => clip(l, i * 11, 1, 12, i % 2 ? { color: { exposure: 5 } } : {})), audio: [clip(t, 0, 0, 20)], titles: [{ start: 0, end: 55, text: 'Again' }] };
      const jobs = await Promise.all((['mp4', 'gif', 'mp3', 'wav'] as const).map((format) => start(x, parts, { format, loudness: -16 })));
      const all = async () => (await api(own.url).get<{ exports: ExportJob[] }>('/api/exports')).body.exports, seen = new Map<string, number>();
      for (const life of [100, 400, 800, 1200, 1700, 2300, 3000]) {
        await new Promise((r) => setTimeout(r, life));
        for (const j of await all()) { expect(j.progress).toBeGreaterThanOrEqual(seen.get(j.id) ?? 0); seen.set(j.id, j.progress); }
        await own.kill();
        own = await own.restart();
      }
      const y = exporter(own.url), [mp4, gif, mp3, wav] = await Promise.all(jobs.map((j) => ended(y, j.id, seen.get(j.id))));
      const shown = Array.from({ length: 5 }, () => range(30, 330)).flat();
      expect(await codesIn(await y.download(mp4))).toEqual(shown);
      expect(await codesIn(await y.download(gif))).toEqual(shown.filter((_, i) => i % 2 === 0));
      for (const j of [mp3, wav]) expect((await soundOf(await y.download(j))).length).toBe(55 * 48_000);
      const files = (id: string) => readdirSync(join(own.dataDir, 'exports', id));
      expect(jobs.map((j) => files(j.id))).toEqual([['video.mp4'], ['picture.gif'], ['sound.mp3'], ['sound.wav']]);
      y.clean();
    } finally {
      x.clean();
      await own.stop();
    }
  });

  it.runIf(process.platform === 'darwin')('go on with another encoder when the one of the computer gives up', async () => {
    // An ffmpeg that lets the encoder of the Mac make two parts and then refuses it.
    const bin = mkdtempSync(join(tmpdir(), 'ffmpeg-')), real = execFileSync('which', ['ffmpeg']).toString().trim();
    mkdirSync(join(bin, 'used'));
    writeFileSync(join(bin, 'ffmpeg'), `#!/bin/sh
case "$*" in *tcp:*h264_videotoolbox*)
  mkdir "${bin}/used/1" 2>/dev/null || mkdir "${bin}/used/2" 2>/dev/null || { echo "Error: cannot create compression session: -12915" >&2; exit 187; }
esac
exec "${real}" "$@"
`, { mode: 0o755 });
    const own = await startServer({ env: { PATH: `${bin}:${process.env.PATH}`, VIDEO_ENCODER: '' } }), x = exporter(own.url);
    try {
      const l = await x.media('landscape.mp4'), j = await ended(x, (await start(x, { width: 640, height: 360, clips: [clip(l, 0, 0, 12), clip(l, 12, 0, 12)] })).id);
      expect(j).toMatchObject({ status: 'done', error: null });
      const file = await x.download(j);
      expect(readdirSync(join(bin, 'used'))).toEqual(['1', '2']);
      expect(readFileSync(file).includes('x264 - core')).toBe(true);
      expect(await codesIn(file)).toEqual([...range(0, 360), ...range(0, 360)]);
      expect(await infoOf(file)).toMatchObject({ frames: 720, even: true });
    } finally {
      x.clean();
      await own.stop();
      rmSync(bin, { recursive: true, force: true });
    }
  });
});
