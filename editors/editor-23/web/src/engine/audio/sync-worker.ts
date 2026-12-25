// Reads the two sounds from the server and lines them up. One request per worker.
import { SAMPLE_RATE } from '../../../../shared/types.ts';
import type { MediaItem } from '../../../../shared/types.ts';
import { findOffset } from './sync-core.ts';
import type { SoundOffset, SoundReader } from './sync-core.ts';

export interface SyncRequest {
  videoMediaId: string;
  audioMediaId: string;
}

export type SyncReply = { type: 'done'; result: SoundOffset } | { type: 'error'; message: string };

const post = (reply: SyncReply) => self.postMessage(reply);

/** a file's sound through range requests */
async function reader(id: string): Promise<SoundReader> {
  const base = new URL(`/api/media/${encodeURIComponent(id)}`, self.location.origin).href;
  const info = await fetch(base);
  if (!info.ok) throw new Error('One of the two files does not exist any more.');
  const item = (await info.json()) as MediaItem;
  if (item.status === 'processing') throw new Error(`"${item.name}" is still being processed. Try again when it is ready.`);
  if (!item.hasAudio) throw new Error(`"${item.name}" has no sound to compare with.`);
  const unreadable = () => new Error(`The sound of "${item.name}" could not be read.`);
  const get = async (from: number, to: number) => {
    const res = await fetch(`${base}/audio`, { headers: { range: `bytes=${from}-${to}` } });
    if (res.status !== 206) throw unreadable();
    return res;
  };
  const probe = await get(0, 3);
  await probe.arrayBuffer();
  const total = Number(/\/(\d+)\s*$/.exec(probe.headers.get('content-range') ?? '')?.[1]);
  if (!(total > 0)) throw unreadable();
  const length = Math.floor(total / 4);
  return {
    length,
    async read(start, count) {
      const out = new Float32Array(count);
      const a = Math.max(0, start), b = Math.min(length, start + count);
      if (b <= a) return out;
      const data = new Int16Array(await (await get(a * 4, b * 4 - 1)).arrayBuffer());
      for (let i = 0; i < data.length >> 1; i++) out[a - start + i] = (data[2 * i] + data[2 * i + 1]) / 65536;
      return out;
    },
  };
}

self.onmessage = async (event: MessageEvent<SyncRequest>) => {
  try {
    const video = await reader(event.data.videoMediaId);
    const audio = await reader(event.data.audioMediaId);
    if (video.length < SAMPLE_RATE || audio.length < SAMPLE_RATE) throw new Error('Both sounds need to be at least a second long.');
    post({ type: 'done', result: await findOffset(video, audio) });
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
