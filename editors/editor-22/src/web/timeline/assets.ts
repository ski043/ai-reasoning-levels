// Thumbnails and waveforms for the timeline, loaded once per file.
import { parsePeaks, type Peaks } from '../../shared/peaks.ts';
import { urls } from '../api.ts';

export interface Sprite {
  image: ImageBitmap;
  count: number;
  interval: number;
  width: number;
  height: number;
  columns: number;
}

const sprites = new Map<string, Sprite | null>();
const peaks = new Map<string, Peaks | null>();
const posters = new Map<string, ImageBitmap | null>();
const listeners = new Set<() => void>();

export function onAssets(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const changed = () => listeners.forEach((l) => l());

function once<T>(cache: Map<string, T | null>, key: string, load: () => Promise<T>): T | null {
  if (cache.has(key)) return cache.get(key)!;
  cache.set(key, null);
  load().then(
    (v) => {
      cache.set(key, v);
      changed();
    },
    () => window.setTimeout(() => cache.delete(key), 3000),
  );
  return null;
}

async function bitmap(url: string): Promise<ImageBitmap> {
  const r = await fetch(url);
  if (!r.ok) throw new Error('not ready');
  return createImageBitmap(await r.blob());
}

export function sprite(mediaId: string): Sprite | null {
  return once(sprites, mediaId, async () => {
    const r = await fetch(urls.thumbs(mediaId));
    if (!r.ok) throw new Error('not ready');
    const meta = (await r.json()) as Omit<Sprite, 'image'>;
    return { ...meta, image: await bitmap(urls.thumbsImage(mediaId)) };
  });
}

export function poster(mediaId: string): ImageBitmap | null {
  return once(posters, mediaId, () => bitmap(urls.poster(mediaId)));
}

export function waveform(mediaId: string): Peaks | null {
  return once(peaks, mediaId, async () => {
    const r = await fetch(urls.peaks(mediaId));
    if (!r.ok) throw new Error('not ready');
    return parsePeaks(await r.arrayBuffer());
  });
}
