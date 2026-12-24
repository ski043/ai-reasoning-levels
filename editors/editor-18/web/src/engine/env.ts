/** Supplies the shared compositor with pictures in the browser. */
import type { Clip } from '../../../shared/types.ts';
import { frameIndex } from '../../../shared/timeline.ts';
import type { Drawable, RenderEnv, Surface } from '../../../shared/render.ts';
import { applyPixelOps, hasPixelOps, opsKey } from '../../../shared/pixels.ts';
import { fontFiles } from '../../../shared/fonts.ts';
import { state } from '../store.ts';
import { VideoSource } from './frames.ts';

export async function loadFonts() {
  await Promise.all(fontFiles().map(async (f) => {
    const face = new FontFace(f.alias, `url(/fonts/${f.file.split('/').pop()})`, { weight: String(f.weight) });
    document.fonts.add(face);
    await face.load().catch(() => {});
  }));
}

export function createSurface(w: number, h: number): Surface {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d')! };
}

const images = new Map<string, ImageBitmap | null>();

export class BrowserEnv implements RenderEnv {
  surfaces = new Map<string, Surface>();
  private sources = new Map<string, VideoSource>();
  private graded = new Map<string, { key: string; surface: Surface }>();
  /** Set when a frame was requested that is not decoded yet. */
  waiting = false;
  onFrame: () => void = () => {};

  createSurface = createSurface;
  media = (id: string) => state.media.get(id);

  private source(clip: Clip): VideoSource {
    const key = `${clip.id}|${clip.mediaId}`;
    let s = this.sources.get(key);
    if (!s) { s = new VideoSource(clip.mediaId, () => this.onFrame()); this.sources.set(key, s); }
    s.lastUsed = performance.now();
    return s;
  }

  private image(mediaId: string): ImageBitmap | null {
    const hit = images.get(mediaId);
    if (hit !== undefined) return hit;
    images.set(mediaId, null);
    fetch(`/api/media/${mediaId}/image`)
      .then((r) => { if (!r.ok) throw new Error(); return r.blob(); })
      .then((b) => createImageBitmap(b))
      .then((bmp) => { images.set(mediaId, bmp); this.onFrame(); })
      .catch(() => setTimeout(() => images.delete(mediaId), 1000));
    return null;
  }

  private withOps(clip: Clip, img: ImageBitmap, frameKey: string, maxSide: number): Drawable {
    if (!hasPixelOps(clip)) return { img, w: img.width, h: img.height };
    const k = Math.min(1, maxSide / Math.max(img.width, img.height));
    const w = Math.max(2, Math.round(img.width * k)), h = Math.max(2, Math.round(img.height * k));
    const key = `${frameKey}|${opsKey(clip)}|${w}`;
    let g = this.graded.get(clip.id);
    if (!g) {
      const canvas = document.createElement('canvas');
      g = { key: '', surface: { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! } };
      this.graded.set(clip.id, g);
    }
    if (g.key !== key) {
      const { canvas, ctx } = g.surface;
      canvas.width = w; canvas.height = h;
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h);
      applyPixelOps(data.data, w, h, clip);
      ctx.putImageData(data, 0, 0);
      g.key = key;
    }
    return { img: g.surface.canvas, w, h };
  }

  frame(clip: Clip, s: number): Drawable | null {
    const m = state.media.get(clip.mediaId);
    if (!m) return null;
    if (m.type === 'image') {
      const img = this.image(m.id);
      if (!img) { this.waiting = true; return null; }
      return this.withOps(clip, img, m.id, 1600);
    }
    if (m.status !== 'ready' && !m.fps) return null;
    if (m.status === 'processing' && m.progress < 0.8) { this.waiting = true; return null; }
    const index = frameIndex(s, m.fps!, m.duration);
    const got = this.source(clip).get(index);
    if (!got || got.index !== index) this.waiting = true;
    if (!got) return null;
    return this.withOps(clip, got.bitmap, `${got.index}`, 960);
  }

  /** Starts decoding clips that are about to appear. */
  prefetch(clip: Clip, s: number) {
    const m = state.media.get(clip.mediaId);
    if (m?.type === 'video' && m.fps && (m.status !== 'processing' || m.progress >= 0.8)) this.source(clip).get(frameIndex(s, m.fps, m.duration));
    else if (m?.type === 'image') this.image(m.id);
  }

  /** Frees decoders that have not been used for a while. */
  collect() {
    const now = performance.now();
    const old = [...this.sources].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    let n = this.sources.size;
    for (const [key, s] of old) {
      if (now - s.lastUsed > 8000 || (n > 6 && now - s.lastUsed > 500)) {
        s.close(); this.sources.delete(key); this.graded.delete(key.split('|')[0]); n--;
      }
    }
  }
}
