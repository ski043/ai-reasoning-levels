// Speech to text, fully offline, in its own process.
import { readFileSync } from 'node:fs';
import { env, pipeline } from '@huggingface/transformers';
import { MODELS } from './config.ts';
import { MODEL, MODEL_DTYPE } from './transcribe-model.ts';


process.on('disconnect', () => process.exit(1));

process.once('message', async ({ pcm, language }: { pcm: string; language: string }) => {
  try {
    env.cacheDir = MODELS;
    env.allowRemoteModels = false;
    // The stored PCM is 48 kHz stereo; the model wants 16 kHz mono.
    const raw = readFileSync(pcm);
    const src = new Int16Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4) * 2);
    const audio = new Float32Array(Math.floor(src.length / 6));
    for (let i = 0; i < audio.length; i++) {
      let sum = 0;
      for (let k = 0; k < 6; k++) sum += src[i * 6 + k];
      audio[i] = sum / 6 / 32768;
    }
    const asr = await pipeline('automatic-speech-recognition', MODEL, { dtype: MODEL_DTYPE });
    const result: any = await asr(audio, { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5, language, task: 'transcribe' });
    const words: { s: number; e: number; t: string }[] = [];
    for (const c of result.chunks ?? []) {
      const raw = String(c.text);
      const t = raw.trim();
      const s = c.timestamp[0];
      const e = c.timestamp[1] ?? s + 0.3;
      if (!t || !Number.isFinite(s) || /^\[.*\]$|^\(.*\)$/.test(t)) continue;
      // On music or noise the model invents words, often timed past the end of the file.
      if (s >= audio.length / 16000 - 0.05) continue;
      const prev = words[words.length - 1];
      // A piece without a leading space continues the previous word.
      if (prev && !raw.startsWith(' ') && s - prev.e < 0.3 && !['chinese', 'japanese'].includes(language)) {
        prev.t += t;
        prev.e = e;
      } else words.push({ s, e, t });
    }
    process.send!({ words }, () => process.exit(0));
  } catch (e: any) {
    process.send!({ error: String(e?.message ?? e) }, () => process.exit(1));
  }
});
