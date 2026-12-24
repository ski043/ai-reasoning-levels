/** Speech-to-text for automatic captions. */
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { q } from './db.ts';
import { bad, semaphore } from './util.ts';
import { readJson, sendJson, type Ctx } from './http.ts';
import { mediaFile, requireRecord, type MediaRecord } from './store.ts';
import { track } from './ffmpeg.ts';
import { speechAvailable } from './speech-model.ts';

const workerFile = fileURLToPath(new URL('./transcribe-worker.ts', import.meta.url));
const slot = semaphore(1);
const jobs = new Map<string, { progress: number; error: string | null }>();

function stored(id: string) {
  const row = q<{ words: string; language: string | null }>('SELECT words, language FROM transcripts WHERE media_id = ?').get(id);
  return row && { status: 'done' as const, progress: 1, words: JSON.parse(row.words), language: row.language };
}

function transcribe(rec: MediaRecord, language: string | null): void {
  const job = { progress: 0, error: null as string | null };
  jobs.set(rec.id, job);
  void slot(() => new Promise<void>((resolve) => {
    const child = track(fork(workerFile, [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }));
    let finished = false;
    child.on('message', (m: any) => {
      if (m.progress !== undefined) job.progress = m.progress;
      if (m.error) job.error = m.error;
      if (m.done) {
        finished = true;
        q('INSERT OR REPLACE INTO transcripts (media_id, words, language) VALUES (?, ?, ?)').run(rec.id, JSON.stringify(m.words), m.language);
        jobs.delete(rec.id);
      }
    });
    child.on('close', () => {
      if (!finished) job.error ??= 'Speech recognition stopped unexpectedly';
      resolve();
    });
    child.send({ file: mediaFile(rec.id, rec.info.file), language });
  }));
}

export function status(ctx: Ctx): void {
  sendJson(ctx.res, 200, { available: speechAvailable() });
}

export function get(ctx: Ctx): void {
  const rec = requireRecord(ctx.params[0]!);
  const done = stored(rec.id);
  if (done) return sendJson(ctx.res, 200, done);
  const job = jobs.get(rec.id);
  sendJson(ctx.res, 200, job
    ? { status: job.error ? 'failed' : 'running', progress: job.progress, error: job.error }
    : { status: 'none', progress: 0 });
}

export async function start(ctx: Ctx): Promise<void> {
  const rec = requireRecord(ctx.params[0]!);
  const body = await readJson(ctx.req);
  if (!rec.info.hasAudio) throw bad('This file has no sound to transcribe');
  if (!speechAvailable()) throw bad('Speech recognition is not installed. Run setup.sh with an internet connection once.');
  const language = typeof body.language === 'string' && /^[a-z]{2}$/.test(body.language) ? body.language : null;
  const done = stored(rec.id);
  if (done && (!language || done.language === language) && !body.again) return sendJson(ctx.res, 200, done);
  q('DELETE FROM transcripts WHERE media_id = ?').run(rec.id);
  const job = jobs.get(rec.id);
  if (!job || job.error) transcribe(rec, language);
  sendJson(ctx.res, 202, { status: 'running', progress: 0 });
}
