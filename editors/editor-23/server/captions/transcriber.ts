// Speech to text jobs: one at a time, in a worker thread.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { CPUS, MODEL_DIR } from '../config.ts';
import type { TranscribeJob, Transcriber } from '../types.ts';
import { MODEL_ID, missingModelFiles } from './model.ts';
import { ABORT, BUSY } from './protocol.ts';
import type { FromWorker, ToWorker, WorkerData } from './protocol.ts';

/** the model takes about 1 GB of memory: let it go after this long without work */
const IDLE_MS = 5 * 60 * 1000;

interface Task {
  job: TranscribeJob;
  pcmPath: string;
  language: string | null;
}

export interface TranscriberOptions {
  modelDir?: string;
  threads?: number;
  idleMs?: number;
  /** replaces the worker script, for tests */
  workerUrl?: URL;
}

/** language code for "de", "de-DE" or "German"; null means detect; undefined is unknown */
export function languageCode(input: string | undefined, known: string[]): string | null | undefined {
  const value = (input ?? '').trim().toLowerCase();
  if (!value || value === 'auto') return null;
  const code = value.split(/[-_]/)[0];
  if (known.includes(code)) return code;
  if (code === 'nb' && known.includes('no')) return 'no';
  if (code === 'jv' && known.includes('jw')) return 'jw';
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  return known.find((k) => names.of(k === 'jw' ? 'jv' : k)?.toLowerCase() === value);
}

export function createTranscriber(options: TranscriberOptions = {}): Transcriber {
  const modelDir = options.modelDir ?? MODEL_DIR;
  const threads = options.threads ?? Math.max(1, Math.min(4, Math.floor(CPUS / 2)));
  const jobs = new Map<string, TranscribeJob>();
  const byKey = new Map<string, TranscribeJob>();
  const queue: Task[] = [];
  let running: Task | null = null;
  let worker: Worker | null = null;
  let flags = new Int32Array(new SharedArrayBuffer(8));
  let closing: Promise<void> | null = null;
  let idle: NodeJS.Timeout | null = null;
  let stopped = false;
  let languages: string[] | null = null;

  const available = () => missingModelFiles(modelDir).length === 0;

  function knownLanguages(): string[] {
    if (!languages) {
      const file = path.join(modelDir, MODEL_ID, 'generation_config.json');
      if (!existsSync(file)) return ['en'];
      const config = JSON.parse(readFileSync(file, 'utf8'));
      languages = Object.keys(config.lang_to_id ?? {}).map((k) => k.slice(2, -2));
    }
    return languages;
  }

  const copy = (job: TranscribeJob): TranscribeJob => ({ ...job, ...(job.words ? { words: job.words.map((w) => ({ ...w })) } : {}) });

  function finish(status: 'done' | 'failed', error: string | null): void {
    if (!running) return;
    const { job } = running;
    job.status = status;
    job.error = error;
    if (status === 'done') job.progress = 1;
    running = null;
    worker?.unref();
    pump();
    if (!running) armIdle();
  }

  function armIdle(): void {
    if (idle) clearTimeout(idle);
    if (!worker) return;
    idle = setTimeout(() => void close(), options.idleMs ?? IDLE_MS);
    idle.unref();
  }

  /**
   * Ask the worker to free the model and end. It is never terminated: killing the
   * thread while ONNX Runtime is computing aborts the whole process.
   */
  function close(): Promise<void> {
    const old = worker;
    if (!old) return closing ?? Promise.resolve();
    // with `worker` cleared, its listeners no longer touch any job
    worker = null;
    old.ref();
    closing = new Promise<void>((resolve) => {
      const giveUp = setTimeout(() => {
        old.unref();
        resolve();
      }, 30_000);
      old.once('exit', () => {
        clearTimeout(giveUp);
        resolve();
      });
      Atomics.add(flags, BUSY, 1);
      old.postMessage({ type: 'close' } satisfies ToWorker);
    }).then(() => {
      closing = null;
    });
    return closing;
  }

  // process.exit() during a computation would abort too: stop the model first and
  // hold the exit until it is at rest (and unloaded, if that has already begun).
  const beforeExit = () => {
    Atomics.store(flags, ABORT, 1);
    for (let i = 0, left = 0; i < 200 && (left = Atomics.load(flags, BUSY)) > 0; i++) Atomics.wait(flags, BUSY, left, 100);
  };

  function startWorker(): Worker {
    flags = new Int32Array(new SharedArrayBuffer(8));
    const data: WorkerData = { modelDir, threads, flags: flags.buffer };
    const own = flags;
    process.off('exit', beforeExit);
    process.on('exit', beforeExit);
    const next = new Worker(options.workerUrl ?? new URL('./worker.ts', import.meta.url), { workerData: data });
    next.on('message', (message: FromWorker) => {
      if (worker !== next || message.type === 'closed' || message.id !== running?.job.id) return;
      const { job } = running;
      if (message.type === 'progress') {
        job.progress = Math.min(0.99, Math.max(job.progress, message.progress));
        if (message.language) job.language = message.language;
      } else if (message.type === 'done') {
        if (message.language) job.language = message.language;
        job.words = message.words;
        finish('done', null);
      } else {
        finish('failed', message.message);
      }
    });
    const lost = (reason: string) => {
      if (worker !== next) return;
      worker = null;
      finish('failed', reason);
    };
    next.on('error', (error) => lost(`The speech recogniser stopped: ${(error as Error).message}`));
    next.on('exit', () => lost('The speech recogniser stopped unexpectedly'));
    // a thread that is gone is at rest, however it went
    next.once('exit', () => Atomics.store(own, BUSY, 0));
    return next;
  }

  function pump(): void {
    if (running || stopped || !queue.length) return;
    if (idle) clearTimeout(idle);
    // wait for a worker that is shutting down, so two never load the model at once
    if (closing) {
      void closing.then(pump);
      return;
    }
    running = queue.shift()!;
    const { job, pcmPath, language } = running;
    job.status = 'running';
    try {
      worker ??= startWorker();
      worker.ref();
      Atomics.add(flags, BUSY, 1);
      worker.postMessage({ type: 'job', id: job.id, pcmPath, language } satisfies ToWorker);
    } catch (error) {
      finish('failed', `The speech recogniser could not start: ${(error as Error).message}`);
    }
  }

  function start(mediaId: string, pcmPath: string, language?: string): TranscribeJob {
    const job: TranscribeJob = { id: randomUUID(), mediaId, status: 'queued', progress: 0, error: null };
    const fail = (message: string) => {
      job.status = 'failed';
      job.error = message;
      jobs.set(job.id, job);
      return copy(job);
    };
    if (stopped) return fail('The server is shutting down');
    if (!available()) return fail('The speech model is not installed');
    const code = languageCode(language, knownLanguages());
    if (code === undefined) return fail(`Unknown language "${language}"`);
    const key = `${mediaId}\n${code ?? ''}`;
    let existing = byKey.get(key);
    // an automatic run that turned out to be in the requested language will do as well
    if ((!existing || existing.status === 'failed') && code) {
      const auto = byKey.get(`${mediaId}\n`);
      if (auto?.status === 'done' && auto.language === code) existing = auto;
    }
    if (existing && existing.status !== 'failed') return copy(existing);
    if (!existsSync(pcmPath)) return fail('This file has no sound to transcribe');
    if (code) job.language = code;
    jobs.set(job.id, job);
    byKey.set(key, job);
    queue.push({ job, pcmPath, language: code });
    pump();
    return copy(job);
  }

  async function stop(): Promise<void> {
    stopped = true;
    if (idle) clearTimeout(idle);
    for (const task of running ? [running, ...queue.splice(0)] : queue.splice(0)) {
      task.job.status = 'failed';
      task.job.error = 'The server is shutting down';
    }
    running = null;
    // the run ends at its next token, then the worker leaves by itself
    Atomics.store(flags, ABORT, 1);
    await close();
    process.off('exit', beforeExit);
  }

  return {
    available,
    start,
    get: (jobId) => {
      const job = jobs.get(jobId);
      return job ? copy(job) : null;
    },
    stop,
  };
}
