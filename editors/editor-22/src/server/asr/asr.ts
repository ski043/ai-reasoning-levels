// Queues transcriptions and caches their results next to the media.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { dirs, mediaFile, MODELS_DIR } from '../config.ts';
import type { Events } from '../events.ts';
import { runFfmpeg } from '../ffmpeg.ts';
import type { Ingest } from '../media/ingest.ts';
import { ASR_FILES, ASR_MODEL } from './model.ts';
import type { AsrReply, AsrRequest } from './worker.ts';
import { activeRanges, parsePeaks } from '../../shared/peaks.ts';

export interface TranscriptState {
  status: 'none' | 'queued' | 'running' | 'done' | 'failed';
  progress: number;
  language?: string;
  words?: { start: number; end: number; text: string }[];
  error?: string;
}

export class Asr {
  private events: Events;
  private ingest: Ingest;
  private states = new Map<string, TranscriptState>();
  private queue: { mediaId: string; language: string }[] = [];
  private busy = false;
  private worker: Worker | null = null;

  constructor(events: Events, ingest: Ingest) {
    this.events = events;
    this.ingest = ingest;
  }

  available(): boolean {
    return ASR_FILES.every((f) => fs.existsSync(path.join(MODELS_DIR, ASR_MODEL, f)));
  }

  private file(mediaId: string, language: string): string {
    return mediaFile(mediaId, `transcript-${language}.json`);
  }

  status(mediaId: string, language: string): TranscriptState {
    const lang = /^[a-z]{2,4}$/.test(language) ? language : 'auto';
    const state = this.states.get(`${mediaId}|${lang}`);
    if (state) return state;
    try {
      return JSON.parse(fs.readFileSync(this.file(mediaId, lang), 'utf8')) as TranscriptState;
    } catch {
      return { status: 'none', progress: 0 };
    }
  }

  start(mediaId: string, language: string): TranscriptState {
    const current = this.status(mediaId, language);
    if (current.status === 'done' || current.status === 'queued' || current.status === 'running') return current;
    const state: TranscriptState = { status: 'queued', progress: 0 };
    this.states.set(`${mediaId}|${language}`, state);
    this.queue.push({ mediaId, language });
    void this.pump();
    return state;
  }

  private set(mediaId: string, language: string, state: TranscriptState): void {
    this.states.set(`${mediaId}|${language}`, state);
    this.events.send('transcript', { mediaId, language, status: state.status, progress: state.progress });
  }

  private async pump(): Promise<void> {
    if (this.busy) return;
    const job = this.queue.shift();
    if (!job) return;
    this.busy = true;
    const { mediaId, language } = job;
    const tmp = path.join(dirs.tmp, `asr-${mediaId}.f32`);
    try {
      this.set(mediaId, language, { status: 'running', progress: 0.02 });
      const pcm = await this.ingest.pcm(mediaId, '');
      await this.ingest.step(mediaId, 'peaks');
      const ranges = activeRanges(parsePeaks(await fsp.readFile(mediaFile(mediaId, 'peaks.bin'))), -45, 0.15, 0.5);
      await runFfmpeg(['-v', 'error', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', pcm, '-ar', '16000', '-ac', '1', '-f', 'f32le', '-y', tmp]);
      const result = await this.recognise({ id: `${mediaId}-${language}`, pcm: tmp, language, ranges }, (v) =>
        this.set(mediaId, language, { status: 'running', progress: 0.05 + v * 0.95 }),
      );
      const state: TranscriptState = { status: 'done', progress: 1, language: result.language, words: result.words };
      await fsp.writeFile(this.file(mediaId, language), JSON.stringify(state));
      this.states.delete(`${mediaId}|${language}`);
      this.events.send('transcript', { mediaId, language, status: 'done', progress: 1 });
    } catch (err) {
      console.error('Transcription failed:', (err as Error).message);
      this.set(mediaId, language, { status: 'failed', progress: 0, error: 'Speech recognition failed for this file.' });
    } finally {
      await fsp.rm(tmp, { force: true });
      this.busy = false;
      void this.pump();
    }
  }

  private recognise(req: AsrRequest, onProgress: (v: number) => void): Promise<{ words: TranscriptState['words']; language: string }> {
    return new Promise((resolve, reject) => {
      this.worker ??= new Worker(new URL('./asr-worker.js', import.meta.url), { workerData: { modelsDir: MODELS_DIR } });
      const worker = this.worker;
      const cleanup = () => {
        worker.off('message', onMessage);
        worker.off('error', onError);
        worker.off('exit', onExit);
      };
      const onMessage = (msg: AsrReply) => {
        if (msg.id !== req.id) return;
        if (msg.type === 'progress') return onProgress(msg.value);
        cleanup();
        if (msg.type === 'done') resolve({ words: msg.words, language: msg.language });
        else reject(new Error(msg.message));
      };
      const onError = (err: Error) => {
        cleanup();
        this.worker = null;
        reject(err);
      };
      const onExit = () => onError(new Error('speech recognition stopped'));
      worker.on('message', onMessage);
      worker.on('error', onError);
      worker.on('exit', onExit);
      worker.postMessage(req);
    });
  }

  async close(): Promise<void> {
    this.queue = [];
    await this.worker?.terminate();
  }
}
