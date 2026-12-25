// The picture behind the source viewer's scrubber: frames of the video above, its sound below.
import { api } from '../../api.ts';
import type { MediaItem } from '../../../../shared/types.ts';
import { loadPeaks } from './peaks.ts';

const sheets = new Map<string, Promise<HTMLImageElement>>();

function sheet(url: string): Promise<HTMLImageElement> {
  let p = sheets.get(url);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('no filmstrip'));
      img.src = url;
    });
    p.catch(() => sheets.delete(url));
    sheets.set(url, p);
  }
  return p;
}

/** draws as the pieces arrive; returns what stops it */
export function drawStrip(canvas: HTMLCanvasElement, item: MediaItem): () => void {
  let alive = true;
  const scale = Math.min(2, devicePixelRatio || 1);
  const width = Math.round(canvas.clientWidth * scale), height = Math.round(canvas.clientHeight * scale);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const duration = item.duration ?? 0;
  const strip = item.type === 'video' ? item.filmstrip : null;
  const waveTop = strip && item.hasAudio ? Math.round(height * 0.66) : strip ? height : 0;

  if (strip && strip.count > 0 && duration > 0) {
    const h = waveTop;
    const slot = Math.max(1, (h * strip.tileW) / strip.tileH);
    const per = strip.cols * strip.rows;
    for (let x = 0; x < width; x += slot) {
      const t = (Math.min(width - 1, x + slot / 2) / width) * duration;
      const i = Math.max(0, Math.min(strip.count - 1, Math.round(t / strip.interval)));
      void sheet(api.stripUrl(item.id, Math.floor(i / per)))
        .then((img) => {
          if (!alive) return;
          const col = (i % per) % strip.cols, row = Math.floor((i % per) / strip.cols);
          ctx.drawImage(img, col * strip.tileW, row * strip.tileH, strip.tileW, strip.tileH, x, 0, slot, h);
        })
        .catch(() => {});
    }
  }
  if (item.hasAudio && waveTop < height) {
    loadPeaks(item.id)
      .then((peaks) => {
        if (!alive || !peaks.length || !duration) return;
        const space = height - waveTop;
        const middle = waveTop + space / 2;
        let loudest = 24;
        for (const v of peaks) loudest = Math.max(loudest, v);
        ctx.fillStyle = '#3ecf8e';
        const bar = Math.max(1, Math.round(2 * scale));
        for (let x = 0; x < width; x += bar + 1) {
          const from = Math.floor((x / width) * duration * 100), to = Math.max(from + 1, Math.floor(((x + bar + 1) / width) * duration * 100));
          let max = 0;
          for (let j = from; j < Math.min(to, peaks.length); j++) max = Math.max(max, peaks[j]);
          const h = Math.max(1, (max / loudest) * (space - 4));
          ctx.fillRect(x, middle - h / 2, bar, h);
        }
      })
      .catch(() => {});
  }
  return () => {
    alive = false;
  };
}
