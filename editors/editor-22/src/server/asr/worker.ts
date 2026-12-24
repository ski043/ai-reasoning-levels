// Speech to text in its own thread, one piece of audio (up to 28 s) at a time.
import fs from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { ASR_DTYPE, ASR_MODEL } from './model.ts';

export interface AsrRequest {
  id: string;
  /** 16 kHz mono float32 file. */
  pcm: string;
  language: string;
  /** Stretches with sound, in seconds. */
  ranges: [number, number][];
}

export type AsrReply =
  | { id: string; type: 'progress'; value: number }
  | { id: string; type: 'done'; words: { start: number; end: number; text: string }[]; language: string }
  | { id: string; type: 'error'; message: string };

env.allowRemoteModels = false;
env.localModelPath = (workerData as { modelsDir: string }).modelsDir;

let loading: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function load(): Promise<AutomaticSpeechRecognitionPipeline> {
  loading ??= (async () => {
    const options = { dtype: ASR_DTYPE };
    try {
      // The GPU is many times faster; fall back to the CPU where there is none.
      return await pipeline('automatic-speech-recognition', ASR_MODEL, { ...options, device: 'webgpu' });
    } catch {
      return await pipeline('automatic-speech-recognition', ASR_MODEL, { ...options, device: 'cpu' });
    }
  })();
  return loading;
}

const RATE = 16000;
const MAX = 28;

/** Cuts the sound into pieces of at most 28 s, preferably in silence. */
function chunks(audio: Float32Array, ranges: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  const total = audio.length / RATE;
  const pieces: [number, number][] = [];
  for (const [a, b] of ranges) {
    let start = Math.max(0, a - 0.2);
    const end = Math.min(total, b + 0.25);
    while (end - start > MAX) {
      // The quietest 200 ms between 18 s and 28 s.
      let best = start + MAX;
      let bestEnergy = Infinity;
      for (let t = start + 18; t < start + MAX - 0.2; t += 0.1) {
        let e = 0;
        for (let i = Math.floor(t * RATE); i < Math.floor((t + 0.2) * RATE) && i < audio.length; i++) e += audio[i] * audio[i];
        if (e < bestEnergy) {
          bestEnergy = e;
          best = t + 0.1;
        }
      }
      pieces.push([start, best]);
      start = best;
    }
    pieces.push([start, end]);
  }
  for (const [a, b] of pieces) {
    const last = out[out.length - 1];
    if (last && b - last[0] <= MAX && a - last[1] < 2.5) last[1] = Math.max(last[1], b);
    else out.push([last ? Math.max(a, last[1]) : a, b]);
  }
  return out.filter(([a, b]) => b - a > 0.15);
}

/**
 * The model likes to stretch a word across the pause next to it. Keeps each
 * word within the stretch of sound it shares the most time with.
 */
function withinSpeech(start: number, end: number, ranges: [number, number][]): [number, number] {
  let home: [number, number] | undefined;
  let shared = 0;
  for (const r of ranges) {
    const overlap = Math.min(end, r[1]) - Math.max(start, r[0]);
    if (overlap > shared) [home, shared] = [r, overlap];
  }
  return home ? [Math.max(start, home[0] - 0.15), Math.min(end, home[1] + 0.15)] : [start, end];
}

async function detectLanguage(asr: AutomaticSpeechRecognitionPipeline, audio: Float32Array): Promise<string> {
  const inputs = await (asr.processor as unknown as (a: Float32Array) => Promise<{ input_features: unknown }>)(audio);
  const tokenizer = asr.tokenizer as unknown as { convert_tokens_to_ids(t: string): number; decode(ids: number[]): string };
  const sot = tokenizer.convert_tokens_to_ids('<|startoftranscript|>');
  const model = asr.model as unknown as { generate(o: object): Promise<{ tolist(): bigint[][] }> };
  const out = await model.generate({ inputs: inputs.input_features, decoder_input_ids: [[BigInt(sot)]], max_new_tokens: 1 });
  const ids = out.tolist()[0].map(Number);
  return /<\|([a-z]{2,4})\|>\s*$/.exec(tokenizer.decode(ids))?.[1] ?? 'en';
}

async function transcribe(req: AsrRequest): Promise<void> {
  const asr = await load();
  const buf = fs.readFileSync(req.pcm);
  const audio = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength - (buf.byteLength % 4)));
  const list = chunks(audio, req.ranges);
  const words: { start: number; end: number; text: string }[] = [];
  let language = req.language;
  const totalSeconds = list.reduce((n, [a, b]) => n + b - a, 0) || 1;
  let done = 0;
  for (const [a, b] of list) {
    const piece = audio.subarray(Math.floor(a * RATE), Math.min(audio.length, Math.ceil(b * RATE)));
    if (language === 'auto') language = await detectLanguage(asr, piece);
    const result = (await asr(piece, { return_timestamps: 'word', language, task: 'transcribe' })) as {
      chunks?: { text: string; timestamp: [number, number | null] }[];
    };
    for (const c of result.chunks ?? []) {
      const text = c.text.trim();
      if (!text) continue;
      const start = a + Math.max(0, c.timestamp[0]);
      let end = a + (c.timestamp[1] ?? c.timestamp[0] + 0.3);
      if (!(end > start)) end = start + 0.2;
      if (start >= b + 0.3) continue;
      const [from, to] = withinSpeech(start, Math.min(end, b + 0.3), req.ranges);
      words.push({ start: Math.round(from * 1000) / 1000, end: Math.round(to * 1000) / 1000, text });
    }
    done += b - a;
    parentPort!.postMessage({ id: req.id, type: 'progress', value: done / totalSeconds } satisfies AsrReply);
  }
  words.sort((x, y) => x.start - y.start);
  parentPort!.postMessage({ id: req.id, type: 'done', words, language: language === 'auto' ? 'en' : language } satisfies AsrReply);
}

parentPort!.on('message', (req: AsrRequest) => {
  transcribe(req).catch((err: Error) => parentPort!.postMessage({ id: req.id, type: 'error', message: err.message } satisfies AsrReply));
});
