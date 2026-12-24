// Thumbnails, waveforms, still images and PCM audio, fetched when first needed.
import { RATE } from '../../../shared/audio.ts';
import { FONTS, fontFamily } from '../../../shared/fonts.ts';

const listeners = new Set<() => void>();
export const onAsset = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
const changed = () => listeners.forEach((f) => f());

const images = new Map<string, HTMLImageElement>();
export function image(url: string): HTMLImageElement | null {
  let img = images.get(url);
  if (!img) {
    img = new Image();
    img.onload = changed;
    // Try again later if it was not ready yet.
    img.onerror = () => setTimeout(() => images.delete(url), 2000);
    img.src = url;
    images.set(url, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

const peakCache = new Map<string, Uint8Array | 'loading'>();
export function peaks(mediaId: string): Uint8Array | null {
  const hit = peakCache.get(mediaId);
  if (hit) return hit === 'loading' ? null : hit;
  peakCache.set(mediaId, 'loading');
  fetch(`/api/media/${mediaId}/peaks`)
    .then(async (r) => {
      if (!r.ok) throw new Error();
      peakCache.set(mediaId, new Uint8Array(await r.arrayBuffer()));
      changed();
    })
    .catch(() => setTimeout(() => peakCache.delete(mediaId), 1500));
  return null;
}

/* ---------- PCM ---------- */

const CHUNK = RATE * 2; // frames
const MAX_CHUNKS = 400; // about 150 MB
const chunks = new Map<string, Int16Array>();
const loading = new Map<string, Promise<void>>();

function loadChunk(mediaId: string, speed: number, index: number): Promise<void> {
  const key = `${mediaId}@${speed}:${index}`;
  if (chunks.has(key)) return Promise.resolve();
  let job = loading.get(key);
  if (!job) {
    const from = index * CHUNK * 4;
    job = fetch(`/api/media/${mediaId}/pcm?speed=${speed}`, { headers: { range: `bytes=${from}-${from + CHUNK * 4 - 1}` } })
      .then(async (r) => {
        if (r.status === 416) chunks.set(key, new Int16Array(0));
        else if (r.ok) chunks.set(key, new Int16Array(await r.arrayBuffer()));
        while (chunks.size > MAX_CHUNKS) chunks.delete(chunks.keys().next().value!);
      })
      .catch(() => {})
      .finally(() => loading.delete(key));
    loading.set(key, job);
  }
  return job;
}

/** Length of each source in frames, to avoid asking past its end. */
const lengths = new Map<string, number>();
export const knowLength = (mediaId: string, seconds: number) => lengths.set(mediaId, seconds * RATE);

/** Makes sure the audio for a range of source frames is in memory. */
export function needPcm(mediaId: string, speed: number, fromFrame: number, frames: number): Promise<void> {
  const end = lengths.get(mediaId);
  if (end !== undefined) frames = Math.min(frames, Math.floor(end / speed) - 1 - fromFrame);
  if (frames <= 0) return Promise.resolve();
  const jobs: Promise<void>[] = [];
  const first = Math.max(0, Math.floor(fromFrame / CHUNK));
  const last = Math.max(0, Math.floor((fromFrame + frames - 1) / CHUNK));
  for (let i = first; i <= last; i++) jobs.push(loadChunk(mediaId, speed, i));
  return Promise.all(jobs).then(() => {});
}

export function readPcm(mediaId: string, speed: number, fromFrame: number, frames: number, out: Int16Array) {
  let done = Math.max(0, -fromFrame);
  while (done < frames) {
    const at = fromFrame + done;
    const index = Math.floor(at / CHUNK);
    const offset = at - index * CHUNK;
    const n = Math.min(frames - done, CHUNK - offset);
    const chunk = chunks.get(`${mediaId}@${speed}:${index}`);
    if (chunk) {
      const part = chunk.subarray(offset * 2, (offset + n) * 2);
      out.set(part, done * 2);
    } else void loadChunk(mediaId, speed, index);
    done += n;
  }
}

/* ---------- fonts ---------- */

export const fontsReady: Promise<unknown> = Promise.all(
  FONTS.map(async (f) => {
    const face = new FontFace(fontFamily(f.id), `url(/fonts/${f.file})`);
    document.fonts.add(face);
    await face.load().catch(() => {});
  }),
).then(changed);
