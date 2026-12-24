// Everything an export can become besides a video, how loud it gets, what is kept of its project, and where it may lie.
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dbToGain, LoudnessMeter } from '@shared/audio';
import type { ExportJob, StorageInfo } from '@shared/types';
import { run } from '../src/server/ffmpeg';
import { Leveller } from '../src/server/export/level';
import { project, until } from './helpers/api';
import { clip, exporter, framesOf, infoOf, loudest, soundOf, tone } from './helpers/exports';
import { codesIn } from './helpers/frames';
import { newDataDir, startServer, type TestServer } from './helpers/server';

let server: TestServer, e: ReturnType<typeof exporter>;
beforeAll(async () => { server = await startServer(); e = exporter(server.url); });
afterAll(async () => { e.clean(); await server.stop(); });

const probe = async (file: string) => JSON.parse((await run('ffprobe', ['-v', 'error', '-count_packets', '-show_streams', '-show_format', '-show_chapters', '-of', 'json', file])).stdout.toString()) as { streams: Record<string, string | number>[]; format: { duration: string; tags?: Record<string, string> }; chapters: { start_time: string; tags: { title: string } }[] };

/** Integrated loudness and highest true peak, as ffmpeg measures them. */
async function loudnessOf(file: string): Promise<{ lufs: number; peak: number }> {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-map', '0:a', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { maxStderr: 1e6 });
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
  return { lufs: Number(/I:\s+(-?[\d.]+|-inf)/.exec(summary)![1]), peak: Number(/Peak:\s+(-?[\d.]+)/.exec(summary)?.[1] ?? -Infinity) };
}

describe.concurrent('formats', () => {
  it('the sound alone as MP3 and WAV, exactly as long as the video', async () => {
    const [l, song] = await Promise.all(['landscape.mp4', 'song.mp3'].map((n) => e.media(n)));
    const parts = { clips: [clip(l, 0, 2, 5)], audio: [clip(song, 3, 0, 4)], markers: [{ id: 'm', t: 0, name: 'One', chapter: true }, { id: 'n', t: 3, name: 'Two; and = more', chapter: true }] };
    const p = await e.create(project(parts));
    for (const [format, codec, type] of [['mp3', 'mp3', 'audio/mpeg'], ['wav', 'pcm_s16le', 'audio/wav']] as const) {
      const job = await e.export(p.id, { format, name: 'Ep. 1' }), file = await e.download(job), info = await probe(file);
      expect(job).toMatchObject({ status: 'done', progress: 1, duration: 7, size: statSync(file).size });
      const r = await fetch(`${server.url}/api/exports/${job.id}/file?download=1`, { method: 'HEAD' });
      expect([r.headers.get('content-type'), r.headers.get('content-disposition')]).toEqual([type, `attachment; filename="Ep. 1.${format}"`]);
      expect(info.streams.map((s) => [s.codec_name, s.sample_rate, s.channels])).toEqual([[codec, '48000', 2]]);
      expect(info.format.tags?.title).toBe('Ep. 1');
      const s = await soundOf(file);
      expect(s.length).toBe(7 * 48_000);
      expect(tone(s, 440, 0.2, 2.8)).toBeCloseTo(0.177, 1.7);
      expect(tone(s, 220, 3.3, 6.8)).toBeGreaterThan(0.2);
      expect(tone(s, 220, 0.2, 2.8)).toBeLessThan(0.003);
      if (format === 'mp3') expect(info.chapters.map((c) => [Number(c.start_time), c.tags.title])).toEqual([[0, 'One'], [3, 'Two; and = more']]);
    }
  });

  it('a GIF with every second picture, in a sensible size', async () => {
    const l = await e.media('landscape.mp4'), p = await e.create(project({ width: 1920, height: 1080, clips: [clip(l, 0, 0, 6)], titles: [{ start: 1, end: 3, text: 'Look', y: 0.2 }] }));
    const job = await e.export(p.id, { format: 'gif', range: { start: 1, end: 4 }, loudness: -14 }), file = await e.download(job);
    expect(job).toMatchObject({ status: 'done', width: 854, height: 480, fps: 15, duration: 3 });
    expect((await fetch(`${server.url}/api/exports/${job.id}/file`, { method: 'HEAD' })).headers.get('content-type')).toBe('image/gif');
    const { streams: [s, ...others] } = await probe(file);
    expect([s.codec_name, s.width, s.height, Number(s.nb_read_packets), others.length]).toEqual(['gif', 854, 480, 45, 0]);
    expect(await codesIn(file)).toEqual(Array.from({ length: 45 }, (_, i) => 30 + 2 * i));
    // The colours are those of the video.
    const [gif, video] = await Promise.all([framesOf(file), e.export(p.id, { range: { start: 1, end: 4 } }).then((j) => e.download(j)).then((f) => framesOf(f))]);
    for (const [x, y] of [[0.1, 0.1], [0.42, 0.12], [0.97, 0.4], [0.03, 0.9]]) gif.at(10, x, y).forEach((v, i) => expect(Math.abs(v - video.at(20, x, y)[i])).toBeLessThan(28));
    const small = await e.export(p.id, { format: 'gif', height: 120, range: { start: 0, end: 1 } });
    expect(small).toMatchObject({ status: 'done', width: 214, height: 120 });
  });

  it('refuses GIFs that would be too long', async () => {
    const p = await e.create(project({ titles: [{ start: 0, end: 61 }] })), r = await e.post(`/api/projects/${p.id}/exports`, { format: 'gif' });
    expect([r.status, r.body.error]).toEqual([400, 'A GIF can be at most 60 seconds long. Choose a shorter part.']);
    expect((await e.get(`/api/exports?projectId=${p.id}`)).body.exports).toEqual([]);
    expect((await e.post(`/api/projects/${p.id}/exports`, { format: 'mkv' })).status).toBe(400);
  });
});

describe.concurrent('loudness', () => {
  it('reaches the target in every format, and no peak gets too high', async () => {
    const [voice, beat] = await Promise.all(['voice.m4a', 'beat.wav'].map((n) => e.media(n)));
    // Quiet speech, and beats that stick out far above it.
    const p = await e.create(project({ audio: [clip(voice, 0, 0, 14, { volume: 0.15 }), clip(beat, 5, 0, 8, { volume: 0.4 })] })), titles = await e.create(project({ titles: [{ start: 0, end: 2 }] }));
    const files = await Promise.all((['mp4', 'mp3', 'wav'] as const).map((format) => e.export(p.id, { format, loudness: -14, quality: 'high' }).then((j) => e.download(j))));
    for (const [i, file] of files.entries()) {
      const { lufs, peak } = await loudnessOf(file);
      expect([i, Math.abs(lufs + 14) <= 0.6]).toEqual([i, true]);
      // Encoders that leave something out move the peaks a little.
      expect(peak).toBeLessThanOrEqual(i === 2 ? -0.8 : -0.1);
    }
    const quieter = await loudnessOf(await e.download(await e.export(p.id, { format: 'wav', loudness: -30 })));
    expect(Math.abs(quieter.lufs + 30)).toBeLessThan(0.2);
    // The mix itself is the same, only louder.
    const [plain, levelled] = [await soundOf(await e.download(await e.export(p.id, { format: 'wav' }))), await soundOf(files[2])];
    const gain = loudest(levelled, 1, 1.5) / loudest(plain, 1, 1.5);
    expect(gain).toBeGreaterThan(1.5);
    expect(loudest(levelled, 3.2, 3.3) / loudest(plain, 3.2, 3.3)).toBeCloseTo(gain, 1);
    // Silence stays silence.
    expect(loudest(await soundOf(await e.download(await e.export(titles.id, { format: 'wav', loudness: -14 }))), 0, 2)).toBe(0);
  });
});

describe('the leveller', () => {
  const tones = (n: number, amp: (t: number) => number, freq = 997) => Float32Array.from({ length: n }, (_, i) => amp(i / 48_000) * Math.sin((2 * Math.PI * freq * i) / 48_000 + 0.7));
  function level(x: Float32Array, gain: number, sizes: number[]) {
    const l = new Leveller(gain), out: number[] = [];
    let at = 0;
    for (let i = 0; at < x.length; i++) { const part = x.subarray(at, at + sizes[i % sizes.length]); at += part.length; out.push(...l.process(part, part)[0]); }
    return Float32Array.from([...out, ...l.finish()[0]]);
  }
  /** Highest point of the wave, found with 16 times as many samples. */
  async function truePeak(x: Float32Array): Promise<number> {
    const meter = 16;
    let most = 0;
    for (let i = 24; i < x.length - 24; i += 1) {
      if (Math.abs(x[i]) < 0.4) continue;
      for (let p = 0; p < meter; p++) {
        let sum = 0;
        for (let k = -23; k <= 24; k++) { const d = k - p / meter; sum += x[i + k] * (d === 0 ? 1 : (Math.sin(Math.PI * d) / (Math.PI * d)) * (0.5 + 0.5 * Math.cos((Math.PI * d) / 24))); }
        most = Math.max(most, Math.abs(sum));
      }
    }
    return most;
  }

  it('changes nothing but the volume where nothing is too loud, whatever the size of the pieces', () => {
    for (const [length, sizes] of [[10_000, [4096]], [100, [100]], [777, [1, 200, 13]], [5000, [240, 8, 7]]] as const) {
      const x = tones(length, () => 0.2), y = level(x, 2, [...sizes]);
      expect(y.length).toBe(length);
      expect(Math.max(...y.map((v, i) => Math.abs(v - 2 * x[i])))).toBeLessThan(1e-6);
    }
  });
  it('holds back what is too loud, between the samples too, and lets go again', async () => {
    // A quarter of the sample rate, shifted: every sample lies far below the peak of its wave.
    const high = level(tones(24_000, () => 0.9, 12_000), 1.5, [1000]), x = tones(96_000, (t) => (t > 0.5 && t < 0.6 ? 0.9 : 0.1)), y = level(x, 4, [24_000]);
    expect(await truePeak(high)).toBeLessThan(dbToGain(-0.8));
    expect(await truePeak(y)).toBeLessThan(dbToGain(-0.8));
    expect(loudest(y, 0.52, 0.58)).toBeGreaterThan(0.85);
    expect(loudest(y, 0.1, 0.4)).toBeCloseTo(0.4, 3);
    expect(loudest(y, 1.6, 2)).toBeCloseTo(0.4, 2);
    const meter = new LoudnessMeter();
    meter.pushFloat(y, y);
    expect(meter.result().peak).toBeLessThan(dbToGain(-0.99));
  });
});

describe('what is kept of a project', () => {
  const parts = {
    name: 'My film', titles: [{ start: 0, end: 2, text: 'Hello <there>', caption: true }, { start: 3, end: 5, text: 'Two\nlines', caption: true }, { start: 0, end: 6, text: 'A title' }],
    markers: [{ id: 'a', t: 0, name: 'Start', chapter: true }, { id: 'b', t: 4, name: 'Later', chapter: true }],
  };
  it('chapters and captions stay as they were, also when the project is changed and deleted', async () => {
    const p = await e.create(project(parts)), job = (await e.post<ExportJob>(`/api/projects/${p.id}/exports`, { range: { start: 1, end: 6 }, name: 'Part: 1' })).body;
    const about = { projectName: 'My film', captionCount: 2, chapters: [{ t: 0, name: 'Start' }, { t: 3, name: 'Later' }] };
    expect(job).toMatchObject(about);
    expect((await e.put(`/api/projects/${p.id}`, { ...p, name: 'Other', titles: p.titles.slice(2), markers: [] })).status).toBe(200);
    expect((await e.del(`/api/projects/${p.id}`)).status).toBe(204);
    await until(async () => ((await e.get<ExportJob>(`/api/exports/${job.id}`)).body.status === 'done' ? true : undefined));
    expect((await e.get(`/api/exports?projectId=${p.id}`)).body.exports).toMatchObject([about]);
    const srt = await e.get(`/api/exports/${job.id}/captions`), vtt = await e.get(`/api/exports/${job.id}/captions?format=vtt`);
    expect(srt.body).toBe('1\n00:00:00,000 --> 00:00:01,000\nHello <there>\n\n2\n00:00:02,000 --> 00:00:04,000\nTwo\nlines\n');
    expect(vtt.body).toBe('WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHello &lt;there&gt;\n\n00:00:02.000 --> 00:00:04.000\nTwo\nlines\n');
    expect([srt, vtt].map((r) => [r.headers.get('content-type'), r.headers.get('content-disposition')])).toEqual([
      ['application/x-subrip; charset=utf-8', 'attachment; filename="Part: 1.srt"'], ['text/vtt; charset=utf-8', 'attachment; filename="Part: 1.vtt"'],
    ]);
    expect((await e.get(`/api/exports/${job.id}/captions?format=txt`)).status).toBe(400);
    expect((await e.get('/api/exports/nothing/captions')).status).toBe(404);
  });
  it('there is nothing to load without captions', async () => {
    const p = await e.create(project({ titles: [{ start: 0, end: 1 }] })), job = await e.export(p.id);
    expect(job).toMatchObject({ captionCount: 0, chapters: [], projectName: 'Test' });
    const r = await e.get(`/api/exports/${job.id}/captions`);
    expect([r.status, r.body.error]).toEqual([404, 'This export has no captions.']);
  });

  it('exports can be removed once they have ended, and their files with them', async () => {
    const p = await e.create(project({ width: 320, height: 180, titles: [{ start: 0, end: 40 }] })), events: string[] = [], stop = new AbortController();
    const listening = fetch(`${server.url}/api/events`, { signal: stop.signal }).then(async (r) => { for await (const b of r.body!) events.push(Buffer.from(b).toString()); }).catch(() => {});
    const running = (await e.post<ExportJob>(`/api/projects/${p.id}/exports`)).body, early = await e.post(`/api/exports/${running.id}/remove`);
    expect([early.status, early.body.error]).toEqual([409, 'This export has not ended yet. Cancel it first.']);
    expect((await e.del(`/api/exports/${running.id}`)).status).toBe(200);
    const done = await e.export(p.id, { range: { start: 0, end: 1 } }), folder = (id: string) => join(server.dataDir, 'exports', id);
    expect(existsSync(folder(done.id))).toBe(true);
    for (const { id } of [running, done]) {
      expect((await e.post(`/api/exports/${id}/remove`)).status).toBe(204);
      expect(existsSync(folder(id))).toBe(false);
      for (const path of ['', '/file', '/captions']) expect((await e.get(`/api/exports/${id}${path}`)).status).toBe(404);
      expect((await e.post(`/api/exports/${id}/remove`)).status).toBe(404);
    }
    expect((await e.get(`/api/exports?projectId=${p.id}`)).body.exports).toEqual([]);
    await until(async () => (events.join('').includes(`event: export-removed\ndata: {"id":"${done.id}"}`) ? true : undefined));
    stop.abort();
    await listening;
    expect((await e.get<StorageInfo>('/api/storage')).body.exports.count).toBeGreaterThanOrEqual(0);
  });

  it('exports from before all this get sensible values', async () => {
    const own = await startServer(), x = exporter(own.url);
    let again: TestServer | undefined;
    try {
      const p = await x.create(project(parts)), gone = await x.create(project({ ...parts, name: 'Gone' })), jobs = [await x.export(p.id), await x.export(gone.id), await x.export(p.id)];
      await own.stop();
      // The database as it was before the step that added captions. The last export has not ended there.
      const db = new DatabaseSync(join(own.dataDir, 'rushes.db')), packed = JSON.stringify({ scenario: { project: p, media: {}, width: 1280, height: 720, tables: 'tables' }, range: { f0: 0, f1: 180 }, chunks: [{ f0: 0, f1: 90 }, { f0: 90, f1: 180 }] });
      db.exec(`DROP TABLE gone_media; ALTER TABLE exports DROP COLUMN captions; UPDATE exports SET job = json_remove(job, '$.chapters', '$.captionCount', '$.projectName'); DELETE FROM projects WHERE id = '${gone.id}'; PRAGMA user_version = 3`);
      db.prepare("UPDATE exports SET status = 'running', project = ?, job = json_set(job, '$.status', 'running', '$.progress', 0) WHERE id = ?").run(packed, jobs[2].id);
      db.close();
      rmSync(join(own.dataDir, 'exports', jobs[2].id), { recursive: true });
      again = await own.restart();
      const y = exporter(again.url), get = async (i: number) => (await y.get<ExportJob>(`/api/exports/${jobs[i].id}`)).body, nothing = { status: 'done', captionCount: 0, chapters: [] };
      expect(await get(0)).toMatchObject({ ...nothing, projectName: 'My film' });
      expect(await get(1)).toMatchObject({ ...nothing, projectName: 'Gone' });
      expect((await y.get(`/api/exports/${jobs[0].id}/captions`)).status).toBe(404);
      const last = await until(async () => { const j = await get(2); return j.status === 'running' || j.status === 'queued' ? undefined : j; });
      expect(last).toMatchObject({ status: 'done', captionCount: 2, chapters: [{ t: 0, name: 'Start' }, { t: 4, name: 'Later' }], projectName: 'My film' });
      expect((await y.get(`/api/exports/${jobs[2].id}/captions`)).body).toContain('Hello');
      expect(await infoOf(await y.download(last))).toMatchObject({ frames: 180, even: true });
      y.clean();
    } finally {
      x.clean();
      await (again ?? own).stop();
    }
  });
});

describe('a data folder with an unusual name', () => {
  it.each(['a#b?c=1', "it's 100%d [x] a:b;c \"q\"", 'back\\slash ~ -ä\n\t$HOME'])('%j can hold exports of every format', async (name) => {
    const parent = mkdtempSync(join(newDataDir(), 'x-')), dataDir = resolve(parent, name);
    mkdirSync(dataDir);
    const own = await startServer({ dataDir }), x = exporter(own.url);
    try {
      const l = await x.media('landscape.mp4'), p = await x.create(project({ width: 640, height: 360, clips: [clip(l, 0, 0, 3), clip(l, 3, 6, 7, { scale: 1.2 })], titles: [{ start: 1, end: 2 }] }));
      const jobs = await Promise.all((['mp4', 'gif', 'mp3', 'wav'] as const).map((format) => x.export(p.id, { format, loudness: -16 })));
      expect(jobs.map((j) => [j.status, j.error])).toEqual(jobs.map(() => ['done', null]));
      expect(await infoOf(await x.download(jobs[0]))).toMatchObject({ frames: 120, even: true });
    } finally {
      x.clean();
      await own.stop();
    }
  });
});
