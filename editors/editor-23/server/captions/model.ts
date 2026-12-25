// The Whisper model: which files it needs, how it is loaded and how one window of
// audio is turned into words. Only the worker thread and the download script load
// the library itself (it pulls in ONNX Runtime).
import { statSync } from 'node:fs';
import path from 'node:path';

export const MODEL_ID = 'onnx-community/whisper-base_timestamped';
export const DTYPE = { encoder_model: 'fp32', decoder_model_merged: 'q8' } as const;

/** files the model needs, with the smallest size that can still be complete */
export const REQUIRED_FILES: [string, number][] = [
  ['config.json', 500],
  ['generation_config.json', 500],
  ['preprocessor_config.json', 100],
  ['tokenizer.json', 500_000],
  ['tokenizer_config.json', 10_000],
  ['onnx/encoder_model.onnx', 50_000_000],
  ['onnx/decoder_model_merged_quantized.onnx', 20_000_000],
];

export function missingModelFiles(modelDir: string): string[] {
  const root = path.join(modelDir, MODEL_ID);
  return REQUIRED_FILES.filter(([file, min]) => {
    try {
      return statSync(path.join(root, file)).size < min;
    } catch {
      return true;
    }
  }).map(([file]) => file);
}

export interface RawWord {
  text: string;
  /** seconds inside the window */
  start: number;
  end: number | null;
}

export interface TranscribeOptions {
  strict?: boolean;
  onPosition?: (seconds: number) => void;
  shouldStop?: () => boolean;
}

export interface SpeechModel {
  /** language codes the model knows, such as "en" */
  languages: string[];
  /** probabilities of the spoken language, most likely first; audio is 16 kHz mono */
  detect(audio: Float32Array): Promise<{ language: string; probability: number }[]>;
  /**
   * words of up to 30 s of 16 kHz mono audio; `strict` forbids repeating phrases,
   * `onPosition` reports how many seconds of the audio have been read so far,
   * `shouldStop` is asked after every token and ends the run with an error
   */
  transcribe(audio: Float32Array, language: string, opts?: TranscribeOptions): Promise<RawWord[]>;
  dispose(): Promise<void>;
}

/** languages written without spaces between words */
const UNSPACED: Record<string, string> = { zh: 'chinese', ja: 'japanese', th: 'thai', lo: 'lao', my: 'myanmar', yue: 'chinese' };

/**
 * The library gives every token the time at which the *next* one starts: the row of the
 * cross-attention that is read while a token is predicted is filed under the token before
 * it. Words then begin up to 0.3 s late, short ones above all, and a cut placed by such a
 * time takes away the start of the neighbouring word. Each time is moved back to its token.
 */
export function fixTokenTimes(model: { _extract_token_timestamps?: (...args: any[]) => { data: Float32Array; dims: number[] } }): void {
  const extract = model._extract_token_timestamps;
  if (typeof extract !== 'function') return;
  model._extract_token_timestamps = function (this: unknown, ...args: any[]) {
    const times = extract.apply(this, args);
    const length = times.dims[times.dims.length - 1];
    for (let row = 0; row * length < times.data.length; row++) {
      const data = times.data.subarray(row * length, (row + 1) * length);
      data.copyWithin(1, 0, length - 1);
    }
    return times;
  };
}

export async function loadSpeechModel(modelDir: string, opts: { threads: number; allowRemote?: boolean; onDownload?: (p: any) => void }): Promise<SpeechModel> {
  const tf = await import('@huggingface/transformers');
  const env = tf.env as any;
  env.cacheDir = modelDir;
  env.localModelPath = modelDir;
  env.allowLocalModels = true;
  env.allowRemoteModels = opts.allowRemote === true;
  if (tf.LogLevel) env.logLevel = tf.LogLevel.ERROR;

  const asr: any = await tf.pipeline('automatic-speech-recognition', MODEL_ID, {
    dtype: DTYPE,
    session_options: { intraOpNumThreads: opts.threads, interOpNumThreads: 1, logSeverityLevel: 3, extra: { session: { intra_op: { allow_spinning: '0' } } } },
    progress_callback: opts.onDownload,
  });

  const langToId: Record<string, number> = asr.model.generation_config.lang_to_id ?? {};
  const languages = Object.keys(langToId).map((k) => k.slice(2, -2));
  const startToken: number = asr.model.generation_config.decoder_start_token_id ?? 50258;

  fixTokenTimes(asr.model);

  // The pipeline drops the language token before grouping tokens into words, so tell
  // the tokenizer about languages that have no spaces.
  let current = 'en';
  const tokenizer = asr.tokenizer;
  const combine = tokenizer.combineTokensIntoWords.bind(tokenizer);
  tokenizer.combineTokensIntoWords = (tokens: number[], language?: string, ...rest: unknown[]) => combine(tokens, UNSPACED[current] ?? language, ...rest);

  return {
    languages,

    async detect(audio) {
      // one decoder step after <|startoftranscript|>: the next token is the language
      const { input_features } = await asr.processor(audio);
      const decoder_input_ids = new tf.Tensor('int64', BigInt64Array.from([BigInt(startToken)]), [1, 1]);
      const out: any = await asr.model({ input_features, decoder_input_ids });
      const logits = out.logits;
      const [, steps, vocab] = logits.dims as number[];
      const data = logits.data as Float32Array;
      const scores = Object.entries(langToId).map(([key, id]) => ({ language: key.slice(2, -2), score: data[(steps - 1) * vocab + id] }));
      const max = Math.max(...scores.map((s) => s.score));
      const sum = scores.reduce((a, s) => a + Math.exp(s.score - max), 0);
      return scores
        .map((s) => ({ language: s.language, probability: Math.exp(s.score - max) / sum }))
        .sort((a, b) => b.probability - a.probability);
    },

    async transcribe(audio, language, { strict = false, onPosition, shouldStop } = {}) {
      current = language;
      // Every segment the model finishes ends in a time token: that is how far it is.
      const firstTime: number = tokenizer.timestamp_begin ?? 50364;
      const streamer = new tf.BaseStreamer() as any;
      streamer.put = (value: bigint[][]) => {
        if (shouldStop?.()) throw new Error('Transcription was stopped');
        const token = Number(value[0]?.[value[0].length - 1] ?? 0);
        if (value[0]?.length === 1 && token > firstTime) onPosition?.((token - firstTime) * 0.02);
      };
      streamer.end = () => {};
      const out: any = await asr(audio, {
        return_timestamps: 'word',
        language,
        task: 'transcribe',
        streamer,
        ...(strict ? { no_repeat_ngram_size: 4 } : {}),
      });
      return (out.chunks ?? []).map((c: any) => ({ text: String(c.text ?? ''), start: Number(c.timestamp?.[0] ?? 0), end: c.timestamp?.[1] ?? null }));
    },

    async dispose() {
      await asr.dispose();
    },
  };
}
