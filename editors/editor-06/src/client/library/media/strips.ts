import { STRIP_FRAMES } from '@shared/segments';
import type { MediaItem } from '@shared/types';
import { urls } from '../../state/api';

const KEPT = 60;
const strips = new Map<string, Promise<HTMLImageElement>>();
/** Ten pictures side by side, one per second. */
function strip(mediaId: string, n: number): Promise<HTMLImageElement> {
  const url = urls.strip(mediaId, n);
  let run = strips.get(url);
  if (!run) {
    const img = new Image();
    img.src = url;
    run = img.decode().then(() => img);
    run.catch(() => strips.delete(url));
    strips.set(url, run);
    if (strips.size > KEPT) strips.delete(strips.keys().next().value!);
  }
  return run;
}

/** Draws the picture of second `t` into the canvas, complete and in the middle. `stillWanted` is asked once it is loaded. */
export async function drawSecond(canvas: HTMLCanvasElement, mediaId: string, t: number, stillWanted: () => boolean): Promise<void> {
  const second = Math.max(0, Math.floor(t)), img = await strip(mediaId, Math.floor(second / STRIP_FRAMES));
  if (!stillWanted()) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1), W = Math.round(canvas.clientWidth * ratio), H = Math.round(canvas.clientHeight * ratio);
  if (!W || !H) return;
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const w = img.naturalWidth / STRIP_FRAMES, h = img.naturalHeight, k = Math.min(W / w, H / h), ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (second % STRIP_FRAMES) * w, 0, w, h, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k);
}

/** Pictures from the whole file side by side, as many as fit. */
export async function drawStrip(canvas: HTMLCanvasElement, m: Pick<MediaItem, 'id' | 'duration' | 'width' | 'height'>, stillWanted: () => boolean): Promise<void> {
  const ratio = Math.min(2, window.devicePixelRatio || 1), W = Math.round(canvas.clientWidth * ratio), H = Math.round(canvas.clientHeight * ratio), length = m.duration ?? 0;
  if (!W || !H || !length) return;
  canvas.width = W;
  canvas.height = H;
  const count = Math.max(1, Math.round(W / Math.max(H * 0.75, (H * (m.width ?? 16)) / (m.height ?? 9)))), w = W / count, ctx = canvas.getContext('2d')!;
  await Promise.all(Array.from({ length: count }, async (_, i) => {
    const second = Math.floor(Math.min(length - 0.01, ((i + 0.5) / count) * length)), img = await strip(m.id, Math.floor(second / STRIP_FRAMES));
    if (!stillWanted()) return;
    const sw = img.naturalWidth / STRIP_FRAMES, sh = img.naturalHeight, k = Math.max(w / sw, H / sh);
    ctx.drawImage(img, (second % STRIP_FRAMES) * sw + (sw - w / k) / 2, (sh - H / k) / 2, w / k, H / k, i * w, 0, w, H);
  }));
}
