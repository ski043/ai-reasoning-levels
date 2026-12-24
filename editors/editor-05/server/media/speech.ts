import { fork, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { LANGUAGES } from '../../shared/text/languages.ts';
import { config, log, warn } from '../config.ts';
import { HttpError } from '../errors.ts';
import { PEAK_BLOCK, soundOf } from './derive.ts';
import { cacheDir, type StoredMedia } from './library.ts';
import type { SpeechNews, SpeechOrder } from './speech.process.ts';
import type { SpokenWord } from './words.ts';

/**
 * Turns the speech of a file into words with times. A file is cut into parts of
 * less than half a minute, at quiet moments. Only parts somebody asks for are
 * worked on, one after the other, and every finished part is kept.
 */

const MODEL = path.join(config.root, 'assets/speech/whisper-small.bin');
const LISTENER = path.join(config.root, 'assets/speech/silero-vad.bin');
const PROCESS = path.join(import.meta.dirname, import.meta.filename.endsWith('.ts') ? 'speech.process.ts' : 'speech.mjs');
/** Work goes on this long after the last time somebody asked for it. */
const PATIENCE = 25_000;
const IDLE = 60_000;

let broken = false;
const installed = ((): boolean => {
  const { resolve } = createRequire(import.meta.url);
  try { resolve(`@fugood/node-whisper-${process.platform}-${process.arch}/package.json`); resolve('@fugood/whisper.node'); return true; } catch { return false; }
})();
export const canListen = (): boolean => installed && !broken && existsSync(MODEL) && existsSync(LISTENER);

// ---- the process ------------------------------------------------------------------

class Listener {
  private child: ChildProcess | null = null;
  private ready: Promise<ChildProcess> | null = null;
  private waiting = new Map<number, { resolve: (r: { words: SpokenWord[]; language: string | null }) => void; reject: (e: Error) => void }>();
  private count = 0;
  private idle: NodeJS.Timeout | undefined;

  private start(): Promise<ChildProcess> {
    const child = fork(PROCESS, [MODEL, LISTENER], { cwd: config.root, serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    this.child = child;
    let lastWords = '';
    child.stderr!.on('data', (d: Buffer) => { lastWords = (lastWords + d.toString()).slice(-1500); });
    return new Promise((resolve, reject) => {
      const gone = (error: Error) => {
        if (this.child === child) { this.child = null; this.ready = null; }
        reject(error);
        for (const w of this.waiting.values()) w.reject(error);
        this.waiting.clear();
      };
      child.on('error', gone);
      child.on('exit', (code, signal) => gone(new Error(`The speech process ended (${signal ?? code}). ${lastWords.split('\n').slice(-4).join(' ')}`)));
      child.on('message', (news: SpeechNews) => {
        if (news.kind === 'ready') resolve(child);
        else if (news.kind === 'failed') { broken = true; warn('Speech cannot be recognised here:', news.error); child.kill('SIGKILL'); } else {
          const order = this.waiting.get(news.id);
          this.waiting.delete(news.id);
          if (news.kind === 'words') order?.resolve(news);
          else order?.reject(new Error(news.error));
        }
      });
    });
  }

  async run(order: Omit<SpeechOrder, 'id'>): Promise<{ words: SpokenWord[]; language: string | null }> {
    clearTimeout(this.idle);
    this.ready ??= this.start();
    const child = await this.ready;
    const id = ++this.count;
    // Half a minute of sound never takes this long, not even on an old computer.
    const late = setTimeout(() => child.kill('SIGKILL'), 8 * 60_000);
    try {
      return await new Promise((resolve, reject) => {
        this.waiting.set(id, { resolve, reject });
        child.send({ ...order, id } satisfies SpeechOrder);
      });
    } finally {
      clearTimeout(late);
      clearTimeout(this.idle);
      this.idle = setTimeout(() => this.child?.kill('SIGKILL'), IDLE);
      this.idle.unref();
    }
  }
}
const listener = new Listener();

// ---- what is known about a file -----------------------------------------------------

interface Kept { language: string | null; parts: Record<string, SpokenWord[]> }

class Transcript {
  readonly media: StoredMedia;
  readonly asked: string;
  readonly translate: boolean;
  language: string | null = null;
  parts: { from: number; to: number }[] = [];
  readonly done = new Map<number, SpokenWord[]>();
  readonly wanted = new Set<number>();
  lastAsked = 0;
  error: Error | null = null;
  readonly loaded: Promise<void>;
  private waiting: (() => void)[] = [];
  private failures = new Map<number, number>();

  constructor(media: StoredMedia, language: string, translate: boolean) {
    this.media = media;
    this.asked = language;
    this.translate = translate;
    this.loaded = this.load();
  }

  private get file(): string { return path.join(cacheDir(this.media.id), `speech-${this.asked}${this.translate ? '-en' : ''}.json`); }

  private async load(): Promise<void> {
    const sound = soundOf(this.media, 'plain');
    await sound.finished;
    if (sound.error) throw sound.error;
    this.parts = quietParts(sound.peaks, sound.buckets);
    if (!existsSync(this.file)) return;
    try {
      const kept = JSON.parse(await readFile(this.file, 'utf8')) as Kept;
      this.language = kept.language;
      for (const [i, words] of Object.entries(kept.parts)) this.done.set(Number(i), words);
    } catch (error) { warn('Transcript:', (error as Error).message); }
  }

  within(from: number, to: number): number[] {
    return this.parts.flatMap((p, i) => (p.to > from + 0.01 && p.from < to - 0.01 ? [i] : []));
  }

  /** Resolves with the next finished part. */
  progress(): Promise<void> { return new Promise((resolve) => this.waiting.push(resolve)); }
  private wake(): void { const all = this.waiting; this.waiting = []; for (const go of all) go(); }

  next(): number | undefined { return [...this.wanted].sort((a, b) => a - b)[0]; }

  async work(i: number): Promise<void> {
    const { from, to } = this.parts[i];
    try {
      const { words, language } = await listener.run({ file: soundOf(this.media, 'plain').file, from: Math.round(from * 48000), count: Math.round((to - from) * 48000), language: this.language ?? this.asked, translate: this.translate });
      // A long recording is in one language, so the first clear answer counts.
      if (!this.language && language) this.language = language;
      const place = (t: number) => Math.round((t + from) * 1000) / 1000;
      this.done.set(i, words.map((w) => ({ ...w, s: place(w.s), e: place(w.e) })));
      this.wanted.delete(i);
      await this.save();
    } catch (error) {
      const failures = (this.failures.get(i) ?? 0) + 1;
      this.failures.set(i, failures);
      warn(`Speech of ${this.media.name}, part ${i}:`, (error as Error).message);
      if (failures >= 2 || broken) { this.wanted.clear(); this.error = error as Error; }
    }
    this.wake();
  }

  private async save(): Promise<void> {
    const kept: Kept = { language: this.language, parts: Object.fromEntries(this.done) };
    await mkdir(path.dirname(this.file), { recursive: true });
    await writeFile(`${this.file}.tmp`, JSON.stringify(kept));
    await rename(`${this.file}.tmp`, this.file);
  }
}

/** Cuts a recording at its quietest moments into parts of 18 to 29 seconds. */
export function quietParts(peaks: Uint8Array, buckets: number): { from: number; to: number }[] {
  const rate = 48000 / PEAK_BLOCK;
  const length = buckets / rate;
  const parts: { from: number; to: number }[] = [];
  const half = Math.round(rate * 0.15);
  let from = 0;
  while (length - from > 29) {
    let best = { at: from + 29, sum: Infinity };
    const [a, b] = [Math.round((from + 18) * rate), Math.round((from + 28.8) * rate)];
    let sum = 0;
    for (let i = a - half; i < a + half; i++) sum += peaks[i * 2 + 1];
    for (let i = a; i < b; i++) {
      if (sum <= best.sum) best = { at: i / rate, sum };
      sum += peaks[(i + half) * 2 + 1] - peaks[(i - half) * 2 + 1];
    }
    parts.push({ from, to: best.at });
    from = best.at;
  }
  if (length - from > 0.1) parts.push({ from, to: length });
  return parts;
}

// ---- who is next --------------------------------------------------------------------

const transcripts = new Map<string, Transcript>();
let running = false;
async function pump(): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const now = Date.now();
      const next = [...transcripts].find(([, t]) => t.wanted.size > 0 && now - t.lastAsked < PATIENCE);
      if (!next) break;
      // Everybody gets one part at a time.
      transcripts.delete(next[0]);
      transcripts.set(...next);
      await next[1].work(next[1].next()!);
    }
  } finally {
    running = false;
  }
}

export interface SpeechAnswer {
  language: string | null;
  words: SpokenWord[];
  /** Finished part of what was asked for, from 0 to 1. */
  ready: number;
  done: boolean;
}

/** Words between two moments of a file. Answers after a few seconds with what there is; ask again until it is done. */
export async function speechOf(media: StoredMedia, from: number, to: number, language: string, translate: boolean, look: boolean): Promise<SpeechAnswer> {
  if (!media.hasAudio) throw new HttpError(400, 'This file has no sound.');
  if (!canListen()) throw new HttpError(503, 'Speech recognition is not installed. Run ./setup.sh again with an internet connection.');
  if (language !== 'auto' && !LANGUAGES.some((l) => l.id === language)) throw new HttpError(400, 'This language is not known.');
  const key = `${media.id} ${language} ${translate}`;
  let t = transcripts.get(key);
  if (!t) {
    t = new Transcript(media, language, translate);
    transcripts.set(key, t);
    t.loaded.catch(() => transcripts.delete(key));
    while (transcripts.size > 200) transcripts.delete(transcripts.keys().next().value!);
  }
  await t.loaded;
  const asked = t.within(from, Math.min(to, media.duration ?? to));
  const missing = () => asked.filter((i) => !t.done.has(i));
  if (!look && missing().length > 0) {
    if (t.error) { const { message } = t.error; t.error = null; throw new HttpError(500, `The speech could not be recognised. ${message}`.slice(0, 300)); }
    for (const i of missing()) t.wanted.add(i);
    t.lastAsked = Date.now();
    const news = t.progress();
    void pump();
    await Promise.race([news, new Promise((resolve) => setTimeout(resolve, 3000))]);
  }
  const left = missing().length;
  return {
    language: t.language ?? (language === 'auto' ? null : language),
    words: asked.flatMap((i) => t.done.get(i) ?? []).filter((w) => w.e > from && w.s < to),
    ready: asked.length ? Math.round(((asked.length - left) / asked.length) * 1000) / 1000 : 1,
    done: left === 0,
  };
}

export function forgetSpeech(id: string): void {
  for (const key of transcripts.keys()) if (key.startsWith(id)) transcripts.delete(key);
}
if (installed && !existsSync(MODEL)) log('There is no speech model, so captions from speech are not offered.');
