// Speech recognition through the real server and the real model, with speech made by the voices of macOS.
import { execFileSync } from 'node:child_process';
import { mkdirSync, openSync, closeSync, ftruncateSync, readdirSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SpeechInfo, Transcript, TranscriptNews } from '@shared/speech';
import list from '../src/server/speech/models.json';
import { dir, fixtures } from './fixtures.mjs';
import { api, project, until } from './helpers/api';
import { newDataDir, startServer, type TestServer } from './helpers/server';
import { canSpeak, edgeErrors, ENGLISH, GERMAN, problemsIn, repeated, speech, WORDS, wordErrors } from './speech-server/speech';

fixtures(['photo.jpg', 'silent.mp4', 'beat.wav', 'tone.wav', 'mono.wav']);
const scratch = newDataDir();

/** Short ways to ask for transcripts. */
function hearing(server: TestServer) {
  const a = api(server.url), path = (id: string) => `/api/media/${id}/transcript`;
  const get = (id: string) => a.get<Transcript>(path(id));
  return {
    ...a, get, info: () => a.get<SpeechInfo>('/api/speech'), web: a.get,
    ask: (id: string, body?: object) => a.post<Transcript & { error: string }>(path(id), body),
    drop: (id: string) => a.del(path(id)),
    /** Waits until it has ended. */
    ended: (id: string, timeout = 400_000) => until(async () => { const { body } = await get(id); return body.status === 'done' || body.status === 'failed' ? body : undefined; }, timeout),
    /** Waits until there are words but not all of them. */
    started: (id: string, timeout = 200_000) => until(async () => { const { body } = await get(id); if (body.status === 'done') throw new Error('it was too fast'); return body.words.length ? body : undefined; }, timeout),
  };
}

/** The process that recognises speech. */
function workers(server: TestServer): { pid: number; memory: number; nice: number }[] {
  const lines = execFileSync('ps', ['-Ao', 'ppid=,pid=,rss=,nice=,command=']).toString().split('\n');
  return lines.map((l) => l.trim().split(/\s+/)).filter((c) => Number(c[0]) === server.process.pid && c.some((x) => x.endsWith('speech-worker.js'))).map(([, pid, rss, nice]) => ({ pid: Number(pid), memory: Number(rss) / 1024, nice: Number(nice) }));
}

/** Collects what the server tells about transcripts. */
async function listen(server: TestServer) {
  const news: TranscriptNews[] = [], removed: string[] = [];
  let text = '';
  const req = request(`${server.url}/api/events`, (res) => res.on('data', (d) => {
    text += d;
    const parts = text.split('\n\n');
    text = parts.pop()!;
    for (const part of parts) {
      const [, type, data] = /^event: (.+)\ndata: (.+)$/s.exec(part) ?? [];
      if (type === 'transcript') news.push(JSON.parse(data));
      if (type === 'transcript-removed') removed.push(JSON.parse(data).mediaId);
    }
  }));
  req.on('error', () => {});
  await new Promise<void>((done) => { req.once('response', () => done()); req.end(); });
  return { news, removed, of: (id: string) => news.filter((n) => n.mediaId === id), close: () => req.destroy() };
}

describe('without speech', () => {
  let server: TestServer, h: ReturnType<typeof hearing>;
  beforeAll(async () => { server = await startServer(); h = hearing(server); });
  afterAll(() => server?.stop());

  it('says what it can do', async () => {
    const { status, body } = await h.info();
    expect([status, body.available]).toEqual([200, true]);
    expect(body.model).toMatch(/^Whisper (base|small)$/);
    expect(body.languages.length).toBeGreaterThan(90);
    expect(body.languages).toContainEqual({ code: 'de', name: 'German' });
    expect(body.languages.every((l) => /^[a-z]{2}$/.test(l.code) && /^[A-Z]/.test(l.name) && l.name !== l.code)).toBe(true);
  });
  it('refuses what makes no sense, with a reason', async () => {
    const [photo, silent, tone] = await Promise.all(['photo.jpg', 'silent.mp4', 'tone.wav'].map((f) => h.upload(dir + f)));
    const answers = await Promise.all([
      h.ask('nothing'), h.get('nothing'), h.drop('nothing'), h.ask(photo.id), h.ask(silent.id), h.get(tone.id), h.drop(tone.id),
      h.ask(tone.id, { language: 'xx' }), h.ask(tone.id, { language: 5 }), h.ask(tone.id, { again: 'yes' }), h.call('POST', `/api/media/${tone.id}/transcript`, '{"language"'),
    ]);
    expect(answers.map((r) => r.status)).toEqual([404, 404, 404, 400, 400, 404, 404, 400, 400, 400, 400]);
    for (const { body } of answers) expect((body as unknown as { error: string }).error.length).toBeGreaterThan(15);
    expect(answers[3].body.error).toContain('photo.jpg');
    // Nothing of this has started the recognition.
    expect(workers(server)).toEqual([]);
  });
  it('hears nothing in silence, noise and music', async () => {
    const make = (name: string, source: string) => { const path = join(scratch, name); execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, '-ac', '2', path]); return path; };
    const chord = (a: number, b: number, c: number) => `(sin(2*PI*${a}*t)+sin(2*PI*${b}*t)+sin(2*PI*${c}*t))`;
    const files = [
      make('silence.wav', 'anullsrc=r=48000:d=40'), make('noise.wav', 'anoisesrc=d=40:c=pink:a=0.1:r=48000'),
      make('music.wav', `aevalsrc='0.1*${chord(220, 277, 330)}*lt(mod(t,4),2)+0.1*${chord(196, 247, 294)}*gte(mod(t,4),2)+0.5*sin(2*PI*55*mod(t,0.5))*exp(-14*mod(t,0.5))':d=60:s=48000`),
      dir + 'beat.wav',
    ];
    const items = await Promise.all(files.map((f) => h.upload(f)));
    for (const { id } of items) expect((await h.ask(id)).status).toBe(202);
    for (const { id, name } of items) {
      const t = await h.ended(id);
      expect(t.words.length, `${name}: ${t.words.map((w) => w.text).join(' ')}`).toBeLessThanOrEqual(1);
      expect(t).toMatchObject({ status: 'done', progress: 1, error: null });
    }
  });
});

describe.runIf(canSpeak)('with speech', () => {
  let server: TestServer, h: ReturnType<typeof hearing>;
  const english = speech('english', 'Samantha', ENGLISH), german = speech('german', 'Anna', GERMAN);
  beforeAll(async () => { server = await startServer(); h = hearing(server); });
  afterAll(() => server?.stop());

  it('writes down English and German, asked for at once', async () => {
    const events = await listen(server);
    const [en, de] = await Promise.all([english, german].map((s) => h.upload(s.path)));
    const asked = await Promise.all([en, de].map(({ id }) => h.ask(id)));
    expect(asked.map((r) => [r.status, r.body.status])).toEqual([[202, 'queued'], [202, 'queued']]);
    const transcripts = await Promise.all([en, de].map(({ id }) => h.ended(id)));
    for (const [i, [t, said, limit]] of ([[transcripts[0], english, 0.05], [transcripts[1], german, 0.1]] as const).entries()) {
      const text = t.words.map((w) => w.text).join(' ');
      expect(t, text).toMatchObject({ mediaId: [en, de][i].id, status: 'done', progress: 1, language: ['en', 'de'][i], error: null });
      expect(wordErrors(said.phrases, t.words), text).toBeLessThanOrEqual(limit);
      expect(problemsIn(t.words, said.duration)).toEqual([]);
      const edges = edgeErrors(said.phrases, t.words).sort((a, b) => a - b);
      expect(edges[Math.floor(edges.length / 2)]).toBeLessThan(0.08);
      expect(edges.at(-1)).toBeLessThan(0.3);
    }
    expect(transcripts[0].words.some((w) => /^um\b/i.test(w.text)), 'keeps "um"').toBe(true);
    // One after the other, with news that only ever go forward.
    expect(workers(server).length).toBe(1);
    for (const { id } of [en, de]) {
      const news = events.of(id), progress = news.map((n) => n.progress);
      expect([news[0].status, news.at(-1)!.status]).toEqual(['queued', 'done']);
      expect(news.some((n) => n.status === 'running')).toBe(true);
      expect(progress).toEqual(progress.toSorted((a, b) => a - b));
      expect(news.at(-1)!.wordCount).toBe((await h.get(id)).body.words.length);
      expect(news.every((n) => !('words' in n))).toBe(true);
    }
    events.close();
  });

  it('knows when each word is said', async () => {
    const said = speech('words', 'Samantha', WORDS), { id } = await h.upload(said.path);
    await h.ask(id, { language: 'en' });
    const { words, language } = await h.ended(id);
    expect(language).toBe('en');
    expect(wordErrors(said.phrases, words)).toBeLessThanOrEqual(0.15);
    const off = said.phrases.flatMap((p) => { const w = words.find((x) => x.text.toLowerCase().startsWith(p.text) && Math.abs(x.start - p.start) < 1); return w ? [Math.abs(w.start - p.start), Math.abs(w.end - p.end)] : []; }).sort((a, b) => a - b);
    expect(off.length).toBeGreaterThan(20);
    expect(off[Math.floor(off.length / 2)]).toBeLessThan(0.07);
    expect(off[Math.floor(off.length * 0.9)]).toBeLessThan(0.2);
  });

  it('finds the voice in a video with music under it', async () => {
    const path = join(scratch, 'talk.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25', '-i', english.path, '-stream_loop', '-1', '-i', dir + 'beat.wav', '-f', 'lavfi', '-i', "aevalsrc='0.05*(sin(2*PI*220*t)+sin(2*PI*277*t)+sin(2*PI*330*t))':s=48000",
      '-filter_complex', '[2]volume=0.5[b];[1][b][3]amix=inputs=3:duration=first:normalize=0[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', path]);
    const { id } = await h.upload(path);
    await h.ask(id);
    const { words } = await h.ended(id);
    expect(wordErrors(english.phrases, words), words.map((w) => w.text).join(' ')).toBeLessThanOrEqual(0.08);
    expect(edgeErrors(english.phrases, words).sort((a, b) => a - b)[7]).toBeLessThan(0.15);
  });

  it('keeps the finished one until the new one is done', async () => {
    const { id } = await h.upload(english.path);
    await h.ask(id);
    const first = await h.ended(id);
    // The same one for the same wish, whoever asks.
    for (const body of [undefined, {}, { language: 'auto' }, { language: 'en' }]) expect(await h.ask(id, body)).toMatchObject({ status: 200, body: { status: 'done', words: first.words } });
    const events = await listen(server);
    expect(await h.ask(id, { language: 'de' })).toMatchObject({ status: 202, body: { status: 'queued', language: 'de', words: [], progress: 0 } });
    expect((await h.ask(id, { language: 'de' })).status).toBe(200);
    // Stopped: the one from before is back.
    expect((await h.drop(id)).status).toBe(204);
    expect((await h.get(id)).body).toEqual(first);
    expect(events.of(id).at(-1)).toMatchObject({ status: 'done', language: 'en', wordCount: first.words.length });
    // Done: the one from before is gone.
    expect((await h.ask(id, { again: true })).status).toBe(202);
    expect((await h.ended(id)).words).toEqual(first.words);
    expect((await h.drop(id)).status).toBe(204);
    expect((await h.get(id)).status).toBe(404);
    expect(events.removed).toEqual([id]);
    events.close();
  });

  it('goes away with its file and comes back with it', async () => {
    const long = repeated(english, 4, join(scratch, 'gone.wav')), { id } = await h.upload(long.path);
    await h.ask(id);
    const part = await h.started(id);
    expect((await h.del(`/api/media/${id}`)).status).toBe(204);
    expect((await h.get(id)).status).toBe(404);
    await until(async () => (workers(server).length ? undefined : true), 2000);
    expect((await h.post(`/api/media/${id}/restore`)).status).toBe(200);
    expect((await h.get(id)).body.words.slice(0, part.words.length)).toEqual(part.words);
    const whole = await h.ended(id);
    expect(wordErrors(long.phrases, whole.words)).toBeLessThanOrEqual(0.05);
  });

  it('stops at once, and the next one gets its turn', async () => {
    const long = repeated(english, 6, join(scratch, 'stop.wav')), items = await Promise.all([h.upload(long.path), h.upload(german.path)]);
    for (const { id } of items) await h.ask(id);
    await h.started(items[0].id);
    const [before] = workers(server), at = performance.now();
    expect((await h.drop(items[0].id)).status).toBe(204);
    expect(performance.now() - at).toBeLessThan(500);
    await until(async () => (workers(server).some((w) => w.pid === before.pid) ? undefined : true), 2000);
    expect((await h.get(items[0].id)).status).toBe(404);
    expect((await h.ended(items[1].id)).status).toBe('done');
  });
});

describe.runIf(canSpeak)('when things go wrong', () => {
  const english = speech('english', 'Samantha', ENGLISH);

  it('goes on after kill -9 of the server and of the recognition, and loses no word', async () => {
    let server = await startServer(), h = hearing(server);
    const long = repeated(english, 5, join(scratch, 'kill.wav')), { id } = await h.upload(long.path);
    await h.ask(id);
    const part = await h.started(id);
    await server.kill();
    server = await server.restart();
    h = hearing(server);
    const after = (await h.get(id)).body;
    expect(after.status).toBe('running');
    expect(after.progress).toBeGreaterThanOrEqual(part.progress);
    expect(after.words.slice(0, part.words.length)).toEqual(part.words);
    const [worker] = await until(async () => { const w = workers(server); return w.length ? w : undefined; });
    process.kill(worker.pid, 'SIGKILL');
    const whole = await h.ended(id);
    expect(whole).toMatchObject({ status: 'done', error: null });
    expect(wordErrors(long.phrases, whole.words)).toBeLessThanOrEqual(0.05);
    expect(problemsIn(whole.words, long.duration)).toEqual([]);
    expect(await server.stop()).toBeLessThan(2000);
  }, 500_000);

  it('is still right after ten minutes, with little memory, while the server stays quick', async () => {
    const server = await startServer(), h = hearing(server);
    const long = repeated(english, Math.ceil(600 / english.duration), join(scratch, 'long.wav')), { id } = await h.upload(long.path);
    await h.ask(id);
    let most = 0, slowest = 0;
    const priorities = new Set<number>();
    const watch = setInterval(async () => {
      const [w] = workers(server);
      if (w) { most = Math.max(most, w.memory); priorities.add(w.nice); }
      const at = performance.now();
      await h.web('/api/media');
      slowest = Math.max(slowest, performance.now() - at);
    }, 1000);
    const { words } = await h.ended(id, 1_200_000);
    clearInterval(watch);
    expect(wordErrors(long.phrases, words)).toBeLessThanOrEqual(0.05);
    expect(problemsIn(words, long.duration)).toEqual([]);
    // The last minute is as good as the first.
    const late = long.phrases.slice(-english.phrases.length), edges = edgeErrors(late, words).sort((a, b) => a - b);
    expect(edges[Math.floor(edges.length / 2)]).toBeLessThan(0.08);
    expect(most).toBeLessThan(1000);
    expect(Math.min(...priorities), 'gives way to previews and exports').toBeGreaterThan(0);
    expect(slowest).toBeLessThan(1000);
    await server.stop();
  }, 1_300_000);

  it('everything else works without the model', async () => {
    const server = await startServer({ env: { SPEECH_MODELS: join(scratch, 'nothing') } }), h = hearing(server);
    expect((await h.info()).body).toMatchObject({ available: false, model: null });
    const { id } = await h.upload(dir + 'mono.wav'), refused = await h.ask(id);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain('get-speech-model');
    expect((await h.get(id)).status).toBe(404);
    const p = await h.create(project({ audio: [{ mediaId: id, out: 1 }], titles: [{ end: 1 }] }));
    expect((await h.export(p.id)).status).toBe('done');
    await server.stop();
  });

  it('gives up on a broken model, says so, and leaves the finished one alone', async () => {
    const good = await startServer(), h = hearing(good), { id } = await h.upload(english.path), other = (await h.upload(dir + 'mono.wav')).id;
    await h.ask(id);
    const first = await h.ended(id);
    await good.stop();
    const models = join(scratch, 'broken');
    for (const m of [list.voice, list.base]) for (const f of m.files) {
      const path = join(models, m.folder, f.path);
      mkdirSync(dirname(path), { recursive: true });
      const file = openSync(path, 'w');
      ftruncateSync(file, f.size);
      closeSync(file);
    }
    const bad = await startServer({ dataDir: good.dataDir, env: { SPEECH_MODELS: models } }), b = hearing(bad);
    await b.ask(id, { again: true });
    await b.ask(other);
    expect(await b.ended(other)).toMatchObject({ status: 'failed', words: [], error: expect.stringContaining('mono.wav') });
    const back = (await b.get(id)).body;
    expect(back).toEqual({ ...first, error: expect.stringContaining('could not be recognised') });
    // Asking again after a failure is a new try.
    expect((await b.ask(other)).status).toBe(202);
    await bad.stop();
  });
});

afterAll(() => { for (const f of readdirSync(scratch)) rmSync(join(scratch, f), { recursive: true, force: true }); });
