// Still pictures taken straight from the source media (no effects applied), for the
// look previews and the chroma key eyedropper.
import { api } from '../api.ts';
import type { MediaItem } from '../../../shared/types.ts';

interface Player {
  video: HTMLVideoElement;
  queue: Promise<unknown>;
}
const videos = new Map<string, Player>();

function once(target: EventTarget, event: string, ms = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      target.removeEventListener(event, good);
      target.removeEventListener('error', bad);
      ok ? resolve() : reject(new Error('media did not load'));
    };
    const good = () => done(true);
    const bad = () => done(false);
    const timer = setTimeout(bad, ms);
    target.addEventListener(event, good);
    target.addEventListener('error', bad);
  });
}

function draw(source: CanvasImageSource, width: number, height: number, max: number): HTMLCanvasElement {
  const k = Math.min(1, max / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(width * k));
  canvas.height = Math.max(2, Math.round(height * k));
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function image(url: string, max: number): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return draw(img, img.naturalWidth, img.naturalHeight, max);
}

function playerFor(id: string): Player {
  let p = videos.get(id);
  if (p) return p;
  if (videos.size >= 3) {
    const [oldest, old] = videos.entries().next().value!;
    old.video.removeAttribute('src');
    old.video.load();
    videos.delete(oldest);
  }
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  const loaded = once(video, 'loadeddata', 15_000);
  video.src = api.mediaUrl(id, 'proxy');
  p = { video, queue: loaded };
  loaded.catch(() => videos.delete(id));
  videos.set(id, p);
  return p;
}

/** the source picture at `time` seconds, at most `max` pixels on the long side */
export async function sourceFrame(item: MediaItem, time: number, max = 1280): Promise<HTMLCanvasElement> {
  if (item.type === 'image') return image(api.mediaUrl(item.id, 'proxy'), max).catch(() => image(api.mediaUrl(item.id, 'thumbnail'), max));
  const p = playerFor(item.id);
  const job = p.queue
    .catch(() => {})
    .then(async () => {
      const v = p.video;
      // the middle of the frame, so that rounding never lands on the one before
      const at = Math.max(0, Math.min((v.duration || time + 1) - 0.001, time + 0.5 / (item.fps || 30)));
      if (Math.abs(v.currentTime - at) > 1e-4) {
        const seeked = once(v, 'seeked');
        v.currentTime = at;
        await seeked;
      }
      if (!v.videoWidth) throw new Error('no picture');
      return draw(v, v.videoWidth, v.videoHeight, max);
    });
  p.queue = job;
  return job.catch(() => image(api.mediaUrl(item.id, 'thumbnail'), max));
}
