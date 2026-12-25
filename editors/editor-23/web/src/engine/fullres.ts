// Saved frames at full quality. The preview proxy is at most 1280 on its long side, so a
// larger still takes its video pictures from the original file where the browser can play
// it, and only where that picture agrees with the preview's (same frame, same colours).
import type { MediaItem } from '../../../shared/types.ts';
import { ElementReader } from './elementReader.ts';
import type { Picture } from './library.ts';
import type { Need } from './needs.ts';

const PROXY_SIDE = 1280;
const WAIT_MS = 6000;
/** small copies further apart than this (overall, or in one patch) are not the same picture */
const AGREE_MEAN = 5;
const AGREE_PATCH = 24;

export interface SharpPictures {
  /** by timeline item; null where the preview's picture has to do */
  get(itemId: string): Picture | null;
  close(): void;
}

/** how far two pictures are apart, on average and in the worst small patch (0..255) */
export function difference(a: CanvasImageSource, b: CanvasImageSource): { mean: number; patch: number } {
  const size = 192, patch = 12, across = size / patch;
  const ctx = new OffscreenCanvas(size, size * 2).getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(a, 0, 0, size, size);
  ctx.drawImage(b, 0, size, size, size);
  const { data } = ctx.getImageData(0, 0, size, size * 2);
  const half = data.length / 2;
  const patches = new Float64Array(across * across);
  for (let i = 0, px = 0; i < half; i += 4, px++) {
    const d = Math.abs(data[i] - data[half + i]) + Math.abs(data[i + 1] - data[half + i + 1]) + Math.abs(data[i + 2] - data[half + i + 2]);
    patches[Math.floor(px / size / patch) * across + Math.floor((px % size) / patch)] += d / (patch * patch * 3);
  }
  return { mean: patches.reduce((n, v) => n + v, 0) / patches.length, patch: Math.max(...patches) };
}

export async function sharpPictures(
  needs: Need[],
  media: Record<string, MediaItem>,
  outputSide: number,
  preview: (need: Need) => Picture | null,
): Promise<SharpPictures> {
  const wanted = outputSide <= PROXY_SIDE ? [] : needs.filter((n) => {
    const item = media[n.mediaId];
    return n.mediaType === 'video' && !!item?.fps && Math.max(item.width ?? 0, item.height ?? 0) > PROXY_SIDE;
  });
  const readers = wanted.map((need) => {
    const fps = media[need.mediaId].fps!;
    const reader = new ElementReader(need.mediaId, () => {});
    const aim = () => reader.aim((need.frame + 0.5) / fps, fps, 0);
    aim();
    return { need, reader, aim };
  });
  const since = performance.now();
  while (performance.now() - since < WAIT_MS && !readers.every((r) => r.reader.ready())) {
    await new Promise((resolve) => setTimeout(resolve, 30));
    for (const r of readers) r.aim();
  }
  const pictures = new Map<string, Picture>();
  for (const { need, reader } of readers) {
    const original = reader.ready() ? reader.picture() : null;
    const shown = preview(need);
    if (!original || !shown) continue;
    const apart = difference(original.source as CanvasImageSource, shown.source as CanvasImageSource);
    if (apart.mean <= AGREE_MEAN && apart.patch <= AGREE_PATCH) {
      pictures.set(need.key, { ...original, alpha: shown.alpha, stamp: `full:${need.mediaId}:${need.frame}` });
    }
  }
  return {
    get: (itemId) => pictures.get(itemId) ?? null,
    close: () => readers.forEach((r) => r.reader.close()),
  };
}
