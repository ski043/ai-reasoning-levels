// Runs the Whisper model: sound in, tokens out, and where in the sound each of them is.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ort from 'onnxruntime-node';
import type { InferenceSession, Tensor } from 'onnxruntime-node';
import { BANDS, COLUMNS, melPicture } from './mel';
import { Tokens } from './tokens';

type Tensors = Record<string, Tensor>;
interface Config { decoder_layers: number; decoder_attention_heads: number; d_model: number }
interface Generation {
  alignment_heads: [number, number][]; suppress_tokens: number[]; begin_suppress_tokens: number[]; lang_to_id: Record<string, number>;
  task_to_id: { transcribe: number }; decoder_start_token_id: number; prev_sot_token_id: number; no_timestamps_token_id: number; eos_token_id: number;
}

/** The decoder has room for so many tokens, half of them for what it writes. */
const MOST_TOKENS = 224;
/** Columns of attention per second. */
export const PLACES = 50;

/** What the encoder made of one window. */
export type Encoded = Tensor;
export interface Written { tokens: number[]; /** Mean log probability of the tokens. */ logprob: number; /** 0..1 */ noSpeech: number }
export interface WriteOptions { language: string; prompt?: number[]; temperature?: number; random?: () => number }

/**
 * Threads that wait must sleep: by default they spin, which doubles the use of the processor and takes it away from
 * previews and exports. Memory goes back at once instead of being kept for the next run.
 */
const THRIFTY: InferenceSession.SessionOptions = {
  graphOptimizationLevel: 'all', enableCpuMemArena: false, enableMemPattern: false,
  extra: { session: { intra_op: { allow_spinning: '0' } } },
};

export class Whisper {
  private constructor(
    readonly tokens: Tokens,
    private readonly encoder: InferenceSession, private readonly decoder: InferenceSession,
    private readonly config: Config, private readonly generation: Generation,
  ) {}

  static async load(folder: string, threads: number): Promise<Whisper> {
    const json = <T>(name: string) => JSON.parse(readFileSync(join(folder, name), 'utf8')) as T;
    const open = (name: string) => ort.InferenceSession.create(join(folder, 'onnx', name), { ...THRIFTY, intraOpNumThreads: threads, interOpNumThreads: 1 });
    const [encoder, decoder] = await Promise.all([open('encoder_model_quantized.onnx'), open('decoder_model_merged_quantized.onnx')]);
    return new Whisper(new Tokens(folder), encoder, decoder, json('config.json'), json('generation_config.json'));
  }

  /** `sound`: at most 30 seconds at 16 kHz. */
  async encode(sound: Float32Array): Promise<Encoded> {
    return (await this.encoder.run({ input_features: new ort.Tensor('float32', melPicture(sound), [1, BANDS, COLUMNS]) })).last_hidden_state as Tensor;
  }

  /** How likely each language is, by its code. */
  async languages(encoded: Encoded): Promise<Map<string, number>> {
    const { logits } = await this.decoder.run(this.feeds(encoded, [this.generation.decoder_start_token_id]), ['logits']) as Tensors;
    const row = logits.data as Float32Array, entries = Object.entries(this.generation.lang_to_id);
    const max = Math.max(...entries.map(([, id]) => row[id])), weights = entries.map(([, id]) => Math.exp(row[id] - max)), sum = weights.reduce((a, b) => a + b);
    return new Map(entries.map(([token, ], i) => [token.slice(2, -2), weights[i] / sum]));
  }

  private start(language: string, prompt: number[] = []): number[] {
    const { generation: g } = this;
    return [...(prompt.length ? [g.prev_sot_token_id, ...prompt] : []), g.decoder_start_token_id, g.lang_to_id[`<|${language}|>`], g.task_to_id.transcribe, g.no_timestamps_token_id];
  }

  async write(encoded: Encoded, { language, prompt, temperature = 0, random = Math.random }: WriteOptions): Promise<Written> {
    const { generation: g } = this, eot = g.eos_token_id, start = this.start(language, prompt);
    let out = await this.decoder.run(this.feeds(encoded, start)) as Tensors;
    const vocabulary = out.logits.dims[2], all = out.logits.data as Float32Array;
    const askedAt = start.indexOf(g.decoder_start_token_id);
    // The token before <|notimestamps|> says "no speech", if it comes right at the start.
    const noSpeech = softmaxAt(all.subarray(askedAt * vocabulary, (askedAt + 1) * vocabulary), g.no_timestamps_token_id - 1);
    const past = this.cache(out);
    const tokens: number[] = [];
    let sum = 0;
    let row = all.subarray((start.length - 1) * vocabulary, start.length * vocabulary);
    while (tokens.length < MOST_TOKENS) {
      for (const t of g.suppress_tokens) row[t] = -Infinity;
      if (!tokens.length) for (const t of g.begin_suppress_tokens) row[t] = -Infinity;
      // No marks of time in the text.
      row.fill(-Infinity, g.no_timestamps_token_id);
      const { token, logprob } = pick(row, temperature, random);
      sum += logprob;
      if (token === eot) break;
      tokens.push(token);
      out = await this.decoder.run({ ...past, input_ids: ids([token]), encoder_hidden_states: encoded, use_cache_branch: flag(true) }) as Tensors;
      this.cache(out, past);
      row = out.logits.data as Float32Array;
    }
    return { tokens, logprob: sum / (tokens.length + 1), noSpeech };
  }

  /**
   * Which part of the sound the decoder looks at while it writes each token: rows of `columns` values, one for each
   * token and one for the end.
   */
  async attention(encoded: Encoded, language: string, tokens: number[], columns: number): Promise<Float32Array[]> {
    const start = this.start(language);
    const heads = Map.groupBy(this.generation.alignment_heads, ([layer]) => layer);
    const names = [...heads.keys()].map((layer) => `cross_attentions.${layer}`);
    const out = await this.decoder.run(this.feeds(encoded, [...start, ...tokens]), names) as Tensors;
    const length = start.length + tokens.length, first = start.length - 1;
    const rows = Array.from({ length: tokens.length + 1 }, () => new Float32Array(columns));
    for (const [layer, list] of heads) {
      const { data, dims } = out[`cross_attentions.${layer}`], wide = dims[3];
      for (const [, head] of list) addHead(rows, (data as Float32Array).subarray(head * length * wide, (head + 1) * length * wide), first, length, wide, columns);
    }
    return rows;
  }

  // -------------------------------------------------------------- inputs and outputs of the decoder

  private feeds(encoded: Encoded, tokens: number[]): Tensors {
    const { decoder_layers, decoder_attention_heads: heads, d_model } = this.config;
    const empty = new ort.Tensor('float32', new Float32Array(0), [1, heads, 0, d_model / heads]);
    const feeds: Tensors = { input_ids: ids(tokens), encoder_hidden_states: encoded, use_cache_branch: flag(false) };
    for (let l = 0; l < decoder_layers; l++) for (const part of PARTS) feeds[`past_key_values.${l}.${part}`] = empty;
    return feeds;
  }

  /** What the decoder remembers for the next token. What it knows about the sound comes only with its first answer. */
  private cache(out: Tensors, past: Tensors = {}): Tensors {
    for (let l = 0; l < this.config.decoder_layers; l++) {
      for (const part of PARTS) {
        const name = `past_key_values.${l}.${part}`;
        if (past[name] && part.startsWith('encoder')) continue;
        past[name]?.dispose();
        past[name] = out[`present.${l}.${part}`];
      }
    }
    return past;
  }
}

const PARTS = ['decoder.key', 'decoder.value', 'encoder.key', 'encoder.value'];
const ids = (tokens: number[]) => new ort.Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, tokens.length]);
const flag = (on: boolean) => new ort.Tensor('bool', [on], [1]);

/** Probability of one token. */
function softmaxAt(row: Float32Array, token: number): number {
  let max = -Infinity, sum = 0;
  for (let i = 0; i < row.length; i++) if (row[i] > max) max = row[i];
  for (let i = 0; i < row.length; i++) sum += Math.exp(row[i] - max);
  return Math.exp(row[token] - max) / sum;
}

/** The next token: the most likely one, or with a temperature a random one, likely ones more often. */
function pick(row: Float32Array, temperature: number, random: () => number): { token: number; logprob: number } {
  let token = 0, sum = 0;
  for (let i = 0; i < row.length; i++) if (row[i] > row[token]) token = i;
  const max = row[token];
  for (let i = 0; i < row.length; i++) sum += Math.exp(row[i] - max);
  if (temperature > 0) {
    let total = 0;
    for (let i = 0; i < row.length; i++) total += Math.exp((row[i] - max) / temperature);
    let left = random() * total;
    for (let i = 0; i < row.length && left > 0; i++) { const w = Math.exp((row[i] - max) / temperature); if (w > 0) token = i; left -= w; }
  }
  return { token, logprob: row[token] - max - Math.log(sum) };
}

/** Adds one attention head: scaled so that every column counts the same for all tokens, and smoothed. */
function addHead(rows: Float32Array[], data: Float32Array, first: number, length: number, wide: number, columns: number): void {
  const plain = new Float32Array(length * columns);
  for (let r = 0; r < length; r++) {
    let sum = 0;
    for (let c = 0; c < columns; c++) sum += data[r * wide + c];
    for (let c = 0; c < columns; c++) plain[r * columns + c] = data[r * wide + c] / (sum || 1);
  }
  for (let c = 0; c < columns; c++) {
    let sum = 0, squares = 0;
    for (let r = 0; r < length; r++) { const v = plain[r * columns + c]; sum += v; squares += v * v; }
    const mean = sum / length, spread = Math.sqrt(Math.max(1e-20, squares / length - mean * mean));
    for (let r = 0; r < length; r++) plain[r * columns + c] = (plain[r * columns + c] - mean) / spread;
  }
  const near = new Float32Array(MEDIAN);
  rows.forEach((row, i) => {
    const at = (first + i) * columns;
    for (let c = 0; c < columns; c++) {
      for (let k = 0; k < MEDIAN; k++) {
        const x = Math.abs(c + k - (MEDIAN >> 1));
        near[k] = plain[at + (x < columns ? x : 2 * (columns - 1) - x)];
      }
      row[c] += near.sort()[MEDIAN >> 1];
    }
  });
}
const MEDIAN = 7;
