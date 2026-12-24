// Speech to text with Whisper, fully offline. Runs in its own process.

import { env, pipeline } from '@huggingface/transformers';
import fs from 'node:fs';
import { MODEL_DIR } from './config.ts';
import { CAPTION_MODEL, CAPTION_DTYPE } from './captions-model.ts';

interface Word {
  text: string;
  start: number;
  end: number;
}

const RATE = 16000;

/** Split at the quietest spot so that words are not cut in half. */
function chunks(audio: Float32Array): [number, number][] {
  const out: [number, number][] = [];
  const max = 28 * RATE;
  let from = 0;
  while (from < audio.length) {
    let to = Math.min(audio.length, from + max);
    if (to < audio.length) {
      let best = to;
      let quietest = Infinity;
      for (let at = from + 18 * RATE; at < to; at += RATE / 20) {
        let e = 0;
        for (let i = at; i < at + RATE / 10 && i < audio.length; i++) e += audio[i]! * audio[i]!;
        if (e < quietest) {
          quietest = e;
          best = at + RATE / 20;
        }
      }
      to = best;
    }
    out.push([from, to]);
    from = to;
  }
  return out;
}

function loud(audio: Float32Array): boolean {
  let peak = 0;
  for (let i = 0; i < audio.length; i++) peak = Math.max(peak, Math.abs(audio[i]!));
  return peak > 0.02;
}

/**
 * Recognisers often stretch a word into the pause after it (or start it in the pause before).
 * Keep to the part that can actually be heard, or cuts and subtitles land in silence.
 */
function audible(audio: Float32Array, start: number, end: number): [number, number] {
  const step = RATE / 100;
  const from = Math.max(0, Math.floor((start * RATE) / step));
  const to = Math.min(Math.floor(audio.length / step), Math.ceil((end * RATE) / step));
  const levels: number[] = [];
  for (let w = from; w < to; w++) {
    let peak = 0;
    for (let i = w * step; i < (w + 1) * step; i++) peak = Math.max(peak, Math.abs(audio[i]!));
    levels.push(peak);
  }
  const limit = Math.max(0.012, Math.max(0, ...levels) * 0.07);
  const first = levels.findIndex((v) => v > limit);
  if (first < 0) return [start, end];
  let last = levels.length - 1;
  while (last > first && levels[last]! <= limit) last--;
  const heardFrom = ((from + first) * step) / RATE - 0.06;
  const heardTo = ((from + last + 1) * step) / RATE + 0.14;
  return [heardFrom > start + 0.15 ? heardFrom : start, Math.min(end, heardTo)];
}

process.once('message', async (job: { file: string; language: string }) => {
  try {
    env.cacheDir = MODEL_DIR;
    env.allowRemoteModels = false;
    const asr = await pipeline('automatic-speech-recognition', CAPTION_MODEL, { dtype: CAPTION_DTYPE, local_files_only: true });
    const raw = fs.readFileSync(job.file);
    const audio = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
    const words: Word[] = [];
    const list = chunks(audio);
    for (let i = 0; i < list.length; i++) {
      const [from, to] = list[i]!;
      const part = audio.slice(from, to);
      if (loud(part)) {
        const out = (await asr(part, { return_timestamps: 'word', language: job.language, task: 'transcribe' })) as {
          chunks?: { text: string; timestamp: [number, number | null] }[];
        };
        for (const c of out.chunks ?? []) {
          const text = c.text.trim();
          if (!text || /^[\[(*♪]/.test(text) || /[\])*♪]$/.test(text)) continue;
          const offset = from / RATE;
          const start = offset + Math.max(0, c.timestamp[0]);
          const end = offset + Math.min((to - from) / RATE, c.timestamp[1] ?? c.timestamp[0] + 0.3);
          const [a, b] = audible(audio, start, end);
          words.push({ text, start: a, end: Math.max(a + 0.08, b) });
        }
      }
      process.send!({ type: 'progress', value: (i + 1) / list.length });
    }
    process.send!({ type: 'done', words }, undefined, {}, () => process.exit(0));
  } catch (e) {
    console.error(e);
    process.send!({ type: 'error', message: (e as Error).message }, undefined, {}, () => process.exit(1));
  }
});
process.on('disconnect', () => process.exit(1));
