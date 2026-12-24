import { open } from 'node:fs/promises';
import os from 'node:os';
import { initWhisper, initWhisperVad, type WhisperContext, type WhisperVadContext } from '@fugood/whisper.node';
import { envelope, wordsFrom, type SpokenWord, type Token } from './words.ts';

/**
 * Listens to speech in a process of its own. A crash of the model harms nothing
 * else, and its memory is free again as soon as nobody needs it.
 */

export interface SpeechOrder { id: number; file: string; /** Samples at 48 kHz, two channels. */ from: number; count: number; language: string; translate: boolean }
export type SpeechNews = { kind: 'ready' } | { kind: 'failed'; error: string } | { kind: 'words'; id: number; words: SpokenWord[]; language: string | null } | { kind: 'error'; id: number; error: string };

const [model, listener] = process.argv.slice(2);
const say = (news: SpeechNews): void => { process.send?.(news); };
const threads = Math.max(2, Math.min(8, Math.floor(os.availableParallelism() * 0.6)));
try { os.setPriority(8); } catch { /* not everybody may do that */ }

/** 48 kHz stereo to 16 kHz mono, without the high tones that would fold back. */
const TAPS = 45;
const filter = Float32Array.from({ length: TAPS }, (_, i) => {
  const x = i - (TAPS - 1) / 2;
  const cut = 0.15;
  const ideal = x === 0 ? 2 * cut : Math.sin(2 * Math.PI * cut * x) / (Math.PI * x);
  return ideal * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (TAPS - 1)));
});
function toModel(stereo: Int16Array): Int16Array {
  const n = stereo.length >> 1;
  const mono = new Float32Array(n + TAPS);
  for (let i = 0; i < n; i++) mono[i + (TAPS >> 1)] = (stereo[i * 2] + stereo[i * 2 + 1]) / 2;
  const out = new Int16Array(Math.floor(n / 3));
  for (let i = 0, at = 0; i < out.length; i++, at += 3) {
    let sum = 0;
    for (let k = 0; k < TAPS; k++) sum += mono[at + k] * filter[k];
    out[i] = Math.max(-32768, Math.min(32767, Math.round(sum)));
  }
  return out;
}

async function samples(o: SpeechOrder): Promise<Int16Array> {
  const file = await open(o.file);
  try {
    const buffer = Buffer.alloc(o.count * 4);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, o.from * 4);
    return toModel(new Int16Array(buffer.buffer, buffer.byteOffset, bytesRead >> 1));
  } finally {
    await file.close();
  }
}

let whisper: WhisperContext;
let ear: WhisperVadContext;

async function work(o: SpeechOrder): Promise<{ words: SpokenWord[]; language: string | null }> {
  const sound = await samples(o);
  if (sound.length < 1600) return { words: [], language: null };
  // Where nobody speaks the model would make something up.
  const spoken = await ear.detectSpeechData(sound, { threshold: 0.35, minSpeechDurationMs: 120, minSilenceDurationMs: 250, speechPadMs: 120 });
  if (spoken.length === 0) return { words: [], language: null };
  // Searching wider than this makes the punctuation worse, not better.
  const { promise } = whisper.transcribeData(sound, { language: o.language, translate: o.translate, maxThreads: threads, includeTokens: true, suppressNst: true });
  const result = await promise;
  const near = (t: number): boolean => spoken.some((x) => t > x.t0 / 100 - 0.4 && t < x.t1 / 100 + 0.4);
  const tokens = result.segments.filter((s) => (s.avgLogprob ?? 0) > -1.4).flatMap((s) => s.tokens ?? []).filter((t: Token) => near(t.tDtw / 1000));
  return { words: wordsFrom(tokens, envelope(sound)), language: o.language === 'auto' && (result.languageProb ?? 0) < 0.5 ? null : result.language ?? null };
}

process.on('disconnect', () => process.exit(0));
process.on('message', (o: SpeechOrder) => {
  void work(o).then((r) => say({ kind: 'words', id: o.id, ...r }), (error: Error) => say({ kind: 'error', id: o.id, error: error.message }));
});

const load = (useGpu: boolean): Promise<WhisperContext> => initWhisper({ filePath: model, useGpu, useFlashAttn: false, dtwAheadsPreset: 'small' });
try {
  ear = await initWhisperVad({ filePath: listener });
  whisper = await load(true).catch(() => load(false));
  say({ kind: 'ready' });
} catch (error) {
  say({ kind: 'failed', error: (error as Error).message });
}
