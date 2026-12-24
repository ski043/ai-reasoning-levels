/** Thumbnails and sound waves drawn inside timeline items. */
import { PEAKS_PER_SECOND, variantKey } from '../../../shared/audio.ts';
import { itemSpeed } from '../../../shared/timeline.ts';
import { state, emit } from '../store.ts';

interface Thumbs { img: HTMLImageElement; tw: number; th: number; cols: number; count: number; interval: number }
const thumbs = new Map<string, Thumbs | null>();
const peaks = new Map<string, Uint8Array | null>();
export let artVersion = 0;
const bump = () => { artVersion++; emit(); };

export function thumbsOf(mediaId: string): Thumbs | null {
  const hit = thumbs.get(mediaId);
  if (hit !== undefined) return hit;
  const m = state.media.get(mediaId);
  if (!m || m.type === 'audio' || m.status === 'processing') return null;
  thumbs.set(mediaId, null);
  fetch(`/api/media/${mediaId}/thumbs.json`).then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((meta) => {
    const img = new Image();
    img.onload = () => { thumbs.set(mediaId, { ...meta, img }); bump(); };
    img.onerror = () => thumbs.delete(mediaId);
    img.src = `/api/media/${mediaId}/thumbs.jpg`;
  }).catch(() => setTimeout(() => thumbs.delete(mediaId), 1500));
  return null;
}

export function peaksOf(mediaId: string, variant: string): Uint8Array | null {
  const key = `${mediaId}/${variant}`;
  const hit = peaks.get(key);
  if (hit !== undefined) return hit;
  const m = state.media.get(mediaId);
  if (!m || !m.hasAudio || m.status === 'processing') return null;
  peaks.set(key, null);
  fetch(`/api/media/${mediaId}/peaks?v=${variant}`)
    .then(async (r) => { if (!r.ok) throw new Error(); peaks.set(key, new Uint8Array(await r.arrayBuffer())); bump(); })
    .catch(() => setTimeout(() => peaks.delete(key), 1500));
  return null;
}

/**
 * Draws the visible part of an item: `offset` is where the canvas starts inside
 * the item, in pixels.
 */
export function drawItemArt(canvas: HTMLCanvasElement, item: any, offset: number, width: number, height: number, pps: number, kind: string) {
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  const m = state.media.get(item.mediaId);
  if (!m) return;
  const speed = itemSpeed(item);
  const still = m.type === 'image' || item.freezeAt != null;
  const wave = m.hasAudio && !item.muted && !still;
  const waveH = kind === 'audio' ? height : wave ? Math.round(height * 0.36) : 0;
  const thumbH = kind === 'audio' ? 0 : height - waveH;

  if (thumbH > 0) {
    const t = thumbsOf(item.mediaId);
    if (t) {
      const w = (thumbH * t.tw) / t.th;
      for (let x = -(offset % w); x < width; x += w) {
        const at = item.freezeAt ?? item.in + ((x + offset + w / 2) / pps) * speed;
        const i = m.type === 'image' ? 0 : Math.max(0, Math.min(t.count - 1, Math.floor(at / t.interval)));
        ctx.drawImage(t.img, (i % t.cols) * t.tw, Math.floor(i / t.cols) * t.th, t.tw, t.th, x, 0, w + 0.5, thumbH);
      }
    }
  }
  if (waveH > 0 && wave) {
    const p = peaksOf(item.mediaId, variantKey(item));
    if (!p) return;
    const top = height - waveH;
    if (kind !== 'audio') { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, top, width, waveH); }
    ctx.fillStyle = kind === 'audio' ? 'rgba(190,255,232,0.85)' : 'rgba(150,214,255,0.9)';
    const base = item.in / speed;
    const per = PEAKS_PER_SECOND / pps;
    for (let x = 0; x < width; x++) {
      const a = Math.floor((base * PEAKS_PER_SECOND) + (x + offset) * per);
      let v = 0;
      for (let i = a; i < a + Math.max(1, per); i++) v = Math.max(v, p[i] ?? 0);
      const h = Math.min(waveH, Math.sqrt(v / 255) * item.volume ** 0.5 * (waveH - 2));
      ctx.fillRect(x, height - h, 1, h);
    }
  }
}
