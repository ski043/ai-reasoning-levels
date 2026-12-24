// Listens to two files away from the page, so nothing stutters.
import { ApiError, urls } from '../../state/api';
import { findMatch, RATE, type Match, type Recording } from './match';

export interface Heard { id: string; used: [number, number] }
export type Question = { a: Heard; b: Heard };
export type Answer = { match: Match | null } | { error: string };

/** What the server prepared: 48 kHz, stereo, 16 bit. */
const FULL = 48_000, STEP = FULL / RATE, BYTES = 4;
/** Keeps what is above half of RATE out of it, where it would come back as something else. */
const LOW_PASS = (() => {
  const half = 3 * STEP, cut = 0.45 / STEP, taps = Float32Array.from({ length: 2 * half + 1 }, (_, i) => { const x = i - half; return (x ? Math.sin(2 * Math.PI * cut * x) / (Math.PI * x) : 2 * cut) * (0.5 + 0.5 * Math.cos((Math.PI * x) / (half + 1))); });
  const sum = taps.reduce((a, b) => a + b, 0);
  return taps.map((x) => x / sum);
})();

async function get(url: string, headers: Record<string, string> = {}): Promise<ArrayBuffer> {
  const res = await fetch(url, { headers });
  if (res.status === 416) return new ArrayBuffer(0);
  if (!res.ok) throw new ApiError(res.status, res.status === 409 ? 'The sound is still being prepared. Try again in a moment.' : 'The sound of this file cannot be read.');
  return res.arrayBuffer();
}
async function read(id: string, from: number, to: number): Promise<Float32Array> {
  const n = Math.round((to - from) * RATE), out = new Float32Array(n), margin = LOW_PASS.length >> 1, first = Math.round(from * FULL) - margin, skip = Math.max(0, -first);
  const last = first + n * STEP + 2 * margin;
  const bytes = await get(urls.audio(id), { Range: `bytes=${(first + skip) * BYTES}-${last * BYTES - 1}` }), pcm = new Int16Array(bytes, 0, 2 * Math.floor(bytes.byteLength / BYTES));
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < LOW_PASS.length; k++) { const at = 2 * (i * STEP + k - skip); if (at >= 0 && at < pcm.length) sum += LOW_PASS[k] * (pcm[at] + pcm[at + 1]); }
    out[i] = sum / 65536;
  }
  return out;
}
const recording = async ({ id, used }: Heard): Promise<Recording> => ({ peaks: new Uint8Array(await get(urls.peaks(id))), used, read: (from, to) => read(id, from, to) });

self.onmessage = async (e: MessageEvent<Question>) => {
  let answer: Answer;
  try {
    const [a, b] = await Promise.all([recording(e.data.a), recording(e.data.b)]);
    answer = { match: await findMatch(a, b) };
  } catch (error) { answer = { error: error instanceof ApiError ? error.message : 'The sound could not be compared.' }; }
  self.postMessage(answer);
};
