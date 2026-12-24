/** Turns speech into words with timestamps, in a separate process. */
import { spawnTracked, killChildren } from './ffmpeg.ts';
import { loadPipeline } from './speech-model.ts';

const RATE = 16000;

function decode(file: string): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const child = spawnTracked('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-i', file, '-map', '0:a:0', '-af', `aresample=${RATE}:async=1:first_pts=0`, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    child.stdout!.on('data', (d) => chunks.push(d));
    child.on('error', reject);
    child.on('close', () => {
      const all = Buffer.concat(chunks);
      const copy = new ArrayBuffer(all.length - (all.length % 4));
      new Uint8Array(copy).set(all.subarray(0, copy.byteLength));
      resolve(new Float32Array(copy));
    });
  });
}

/** Whisper does not pick the language by itself in this library, so ask it which one it hears. */
async function detectLanguage(pipe: any, audio: Float32Array): Promise<string> {
  const { Tensor } = await import('@huggingface/transformers');
  const config = pipe.model.generation_config;
  const inputs = await pipe.processor(audio.subarray(0, RATE * 30));
  const out = await pipe.model({ input_features: inputs.input_features, decoder_input_ids: new Tensor('int64', [BigInt(config.decoder_start_token_id)], [1, 1]) });
  const data = out.logits.data;
  const offset = data.length - out.logits.dims.at(-1);
  let best = 'en';
  let score = -Infinity;
  for (const [token, id] of Object.entries(config.lang_to_id as Record<string, number>)) {
    if (data[offset + id] > score) { score = data[offset + id]; best = token.slice(2, -2); }
  }
  return best;
}

/** Stretches with sound, at most 28 s each, cut at quiet moments. */
function speechChunks(audio: Float32Array): Array<[number, number]> {
  const hop = RATE / 10;
  const level: number[] = [];
  for (let i = 0; i < audio.length; i += hop) {
    let sum = 0;
    const end = Math.min(audio.length, i + hop);
    for (let j = i; j < end; j++) sum += audio[j]! * audio[j]!;
    level.push(Math.sqrt(sum / (end - i)));
  }
  const out: Array<[number, number]> = [];
  let at = 0;
  while (at < level.length) {
    while (at < level.length && level[at]! < 0.004) at++;
    if (at >= level.length) break;
    let end = Math.min(level.length, at + 280);
    if (end < level.length) {
      let quiet = end;
      for (let i = end - 1; i > at + 140; i--) if (level[i]! < level[quiet]!) quiet = i;
      end = quiet;
    }
    out.push([Math.max(0, at - 2) * hop, Math.min(audio.length, end * hop)]);
    at = end;
  }
  return out;
}

process.on('disconnect', () => { killChildren(); process.exit(1); });

process.once('message', async (job: { file: string; language: string | null }) => {
  try {
    const audio = await decode(job.file);
    const words: Array<{ start: number; end: number; text: string }> = [];
    let language = job.language;
    if (audio.length > RATE / 4) {
      const pipe = await loadPipeline(false);
      const chunks = speechChunks(audio);
      if (!language && chunks.length) language = await detectLanguage(pipe, audio.subarray(chunks[0]![0]));
      let done = 0;
      for (const [from, to] of chunks) {
        const piece = audio.subarray(from, to);
        const result: any = await pipe(piece, { return_timestamps: 'word', language: language ?? 'en', task: 'transcribe' });
        const offset = from / RATE;
        const length = piece.length / RATE;
        for (const c of result.chunks ?? []) {
          const text = String(c.text).trim();
          const start = Math.min(length, c.timestamp?.[0] ?? 0);
          const end = Math.min(length, c.timestamp?.[1] ?? start + 0.3);
          // Skip the notes Whisper invents for music and silence.
          if (!text || /^[[(♪♫]/.test(text) || /[\])♪♫]$/.test(text)) continue;
          words.push({ text, start: Math.round((offset + start) * 1000) / 1000, end: Math.round((offset + Math.max(end, start + 0.05)) * 1000) / 1000 });
        }
        process.send!({ progress: ++done / chunks.length });
      }
    }
    process.send!({ done: true, words, language }, undefined, undefined, () => process.exit(0));
  } catch (err) {
    process.send!({ error: (err as Error).message }, undefined, undefined, () => process.exit(1));
  }
});
