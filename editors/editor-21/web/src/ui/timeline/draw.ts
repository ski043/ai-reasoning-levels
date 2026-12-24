// Paints filmstrips and waveforms for the part of a lane that is on screen.

import type { MediaMap } from '../../../../shared/evaluate.ts';
import { type AudioClip, type Clip, clamp, endOf, fadeFactor, keyframeValue, sourceTimeAt } from '../../../../shared/model.ts';
import { peaksFor, sheet, still, thumbsOf } from './assets.ts';

export interface LaneView {
  zoom: number;
  /** Timeline position (px) at the left edge of the canvas. */
  from: number;
  width: number;
  height: number;
}

function filmstrip(ctx: CanvasRenderingContext2D, view: LaneView, c: Clip, media: MediaMap, x0: number, x1: number, y: number, h: number): void {
  const m = media.get(c.mediaId);
  if (!m) return;
  const left = c.start * view.zoom - view.from;
  if (m.type === 'image') {
    const img = still(c.mediaId);
    if (!img) return;
    const w = (h * img.naturalWidth) / img.naturalHeight;
    for (let x = left + Math.floor((x0 - left) / w) * w; x < x1; x += w) ctx.drawImage(img, x, y, w, h);
    return;
  }
  const info = thumbsOf(c.mediaId);
  if (!info) return;
  const w = Math.max(8, (h * info.width) / info.height);
  const perSheet = info.columns * info.rows;
  for (let i = Math.floor((x0 - left) / w); left + i * w < x1; i++) {
    const t = c.start + ((i + 0.5) * w) / view.zoom;
    const st = sourceTimeAt(c, clamp(t, c.start, endOf(c)));
    const index = clamp(Math.round(st / info.interval), 0, info.count - 1);
    const img = sheet(c.mediaId, Math.floor(index / perSheet));
    if (!img) continue;
    const cell = index % perSheet;
    ctx.drawImage(img, (cell % info.columns) * info.width, Math.floor(cell / info.columns) * info.height, info.width, info.height, left + i * w, y, w, h);
  }
}

function waveform(ctx: CanvasRenderingContext2D, view: LaneView, c: Clip | AudioClip, x0: number, x1: number, y: number, h: number, color: string): void {
  const peaks = peaksFor(c.mediaId);
  if (!peaks.length) return;
  const end = endOf(c);
  ctx.fillStyle = color;
  const mid = y + h;
  const speed = (c.out - c.in) / Math.max(1e-6, end - c.start);
  for (let x = Math.floor(x0); x < x1; x++) {
    const t = (x + view.from) / view.zoom;
    if (t < c.start || t > end) continue;
    const a = sourceTimeAt(c, t) * 100;
    const b = a + (speed / view.zoom) * 100 * (c.reversed ? -1 : 1);
    let peak = 0;
    const lo = Math.max(0, Math.floor(Math.min(a, b)));
    const hi = Math.min(peaks.length - 1, Math.ceil(Math.max(a, b)));
    const step = Math.max(1, Math.floor((hi - lo) / 24));
    for (let i = lo; i <= hi; i += step) peak = Math.max(peak, peaks[i]!);
    const volume = c.keyframes?.volume ? keyframeValue(c.keyframes.volume, t - c.start, c.volume) : c.volume;
    const gain = (c.muted ? 0 : volume) * fadeFactor(t, c.start, end, c.fadeIn, c.fadeOut);
    const amp = Math.min(1, Math.pow(peak / 255, 0.8) * gain) * h;
    ctx.fillRect(x, mid - amp, 1, Math.max(amp, 0.6));
  }
}

export function drawLane(
  ctx: CanvasRenderingContext2D,
  view: LaneView,
  kind: 'main' | 'overlay' | 'audio',
  items: (Clip | AudioClip)[],
  media: MediaMap,
): void {
  ctx.clearRect(0, 0, view.width, view.height);
  for (const c of items) {
    const left = c.start * view.zoom - view.from;
    const right = endOf(c) * view.zoom - view.from;
    const x0 = Math.max(0, left);
    const x1 = Math.min(view.width, right);
    if (x1 <= x0) continue;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(left + 0.5, 2, Math.max(1, right - left - 1), view.height - 4, 5);
    ctx.clip();
    ctx.fillStyle = kind === 'audio' ? '#173b30' : kind === 'overlay' ? '#2f2950' : '#1d3242';
    ctx.fillRect(x0, 0, x1 - x0, view.height);
    const hasAudio = media.get(c.mediaId)?.hasAudio;
    if (kind === 'audio') waveform(ctx, view, c, x0, x1, 16, view.height - 19, '#59d3a3');
    else {
      const sound = hasAudio && kind === 'main' ? 20 : 0;
      filmstrip(ctx, view, c as Clip, media, x0, x1, 2, view.height - 4 - sound);
      if (sound) {
        ctx.fillStyle = '#142230';
        ctx.fillRect(x0, view.height - 2 - sound, x1 - x0, sound);
        waveform(ctx, view, c, x0, x1, view.height - 2 - sound, sound, '#6fb3d9');
      }
    }
    ctx.restore();
  }
}
