// Small pictures of videos and photos for the timeline. The server keeps one picture per second, ten in a file.
import { STRIP_FRAMES, STRIP_HEIGHT, stripFrameWidth } from '@shared/segments';
import type { MediaItem } from '@shared/types';
import { urls } from '../state/api';
import { getMedia, useEditor } from '../state/store';
import { repaintMedia } from './paint';

/** Files kept in memory, about half a megabyte each. */
const KEEP = 200;
/** The server makes them when asked, so more at a time would only make each one slower. */
const PARALLEL = 3;
const MOST = 80;
const RETRY = 4000;

interface Sheet { image: ImageBitmap | null; state: 'waiting' | 'loading' | 'ready' | 'failed'; used: number; mediaId: string; url: string }
const sheets = new Map<string, Sheet>();
let queue: Sheet[] = [];
let running = 0, clock = 0;
/** Files of which a request was given up. Those still in sight ask again once the rest is through. */
const givenUp = new Set<string>();

function want(url: string, mediaId: string): ImageBitmap | null {
  let s = sheets.get(url);
  if (!s) {
    s = { image: null, state: 'waiting', used: 0, mediaId, url };
    sheets.set(url, s);
    queue.push(s);
    next();
  }
  s.used = ++clock;
  return s.image;
}

function next(): void {
  while (running < PARALLEL && queue.length) {
    // What was asked for last is what people look at now.
    const s = queue.pop()!;
    running++;
    s.state = 'loading';
    void load(s).finally(() => { running--; next(); });
  }
  // Scrolling fast through a long video asks for much that is out of sight again.
  if (queue.length > MOST) { for (const s of queue.splice(0, queue.length - MOST)) { sheets.delete(s.url); givenUp.add(s.mediaId); } }
  if (!running && givenUp.size) { const ids = [...givenUp]; givenUp.clear(); ids.forEach(repaintMedia); }
}

async function load(s: Sheet): Promise<void> {
  try {
    const res = await fetch(s.url);
    if (!res.ok) throw new Error(String(res.status));
    s.image = await createImageBitmap(await res.blob());
    s.state = 'ready';
    forget();
    repaintMedia(s.mediaId);
  } catch {
    s.state = 'failed';
    // The file may still be in preparation, or the server away. Asked again when it is drawn the next time.
    setTimeout(() => { if (sheets.get(s.url) === s) { sheets.delete(s.url); if (getMedia(s.mediaId)) repaintMedia(s.mediaId); } }, RETRY);
  }
}

function forget(): void {
  const ready = [...sheets.values()].filter((s) => s.state === 'ready');
  if (ready.length <= KEEP) return;
  for (const s of ready.sort((a, b) => a.used - b.used).slice(0, ready.length - KEEP)) { s.image?.close(); sheets.delete(s.url); }
}

/** A part of a picture, ready for drawImage. */
export interface Thumb { image: ImageBitmap; x: number; y: number; w: number; h: number }

export const posterOf = (mediaId: string): Thumb | null => {
  const image = want(urls.poster(mediaId), mediaId);
  return image && { image, x: 0, y: 0, w: image.width, h: image.height };
};

/** Picture of a video at a second of the file. While the right one is on its way, the nearest one that is there. */
export function thumbAt(m: MediaItem, second: number): Thumb | null {
  const count = Math.max(1, Math.ceil((m.duration ?? 1) - 1e-3));
  const at = Math.min(count - 1, Math.max(0, second)), n = Math.floor(at / STRIP_FRAMES);
  const exact = pictureIn(want(urls.strip(m.id, n), m.id), m, at - n * STRIP_FRAMES);
  if (exact) return exact;
  for (let d = 1; d <= 3; d++) for (const k of [n - d, n + d]) {
    const near = k >= 0 ? sheets.get(urls.strip(m.id, k)) : undefined;
    if (near?.image) return pictureIn(near.image, m, k < n ? STRIP_FRAMES - 1 : 0);
  }
  return posterOf(m.id);
}

function pictureIn(image: ImageBitmap | null, m: MediaItem, i: number): Thumb | null {
  if (!image) return null;
  const w = m.width && m.height ? stripFrameWidth(m.width, m.height) : image.width / STRIP_FRAMES;
  return { image, x: Math.min(i, Math.floor(image.width / w) - 1) * w, y: 0, w, h: Math.min(image.height, STRIP_HEIGHT) };
}

// A video that has finished preparing may have pictures now that failed before.
useEditor.subscribe((s, before) => {
  if (s.media === before.media) return;
  for (const [url, sheet] of sheets) {
    if (sheet.state === 'failed' && s.media[sheet.mediaId]?.derived.video === 'ready' && before.media[sheet.mediaId]?.derived.video !== 'ready') { sheets.delete(url); repaintMedia(sheet.mediaId); }
  }
});
