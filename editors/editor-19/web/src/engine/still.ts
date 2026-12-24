// The current frame at full project size, for thumbnails.
import { renderFrame, type Env, type Picture } from '../../../shared/render.ts';
import { sourcesAt } from '../../../shared/timeline.ts';
import type { ProjectData } from '../../../shared/types.ts';
import { mediaById } from '../store.ts';
import { gradeImage } from './grade-gl.ts';

const load = <T extends HTMLImageElement | HTMLVideoElement>(el: T, url: string, event: string) =>
  new Promise<T>((resolve, reject) => {
    el.addEventListener(event, () => resolve(el), { once: true });
    el.addEventListener('error', () => reject(new Error('Could not load a picture')), { once: true });
    el.src = url;
  });

export async function renderStill(p: ProjectData, t: number): Promise<Blob> {
  const pictures = new Map<string, Picture>();
  for (const ref of sourcesAt(p, t, mediaById)) {
    const m = mediaById(ref.mediaId)!;
    if (m.type === 'image') {
      const img = await load(new Image(), `/api/media/${m.id}/proxy`, 'load');
      pictures.set(ref.key, { image: img, width: img.naturalWidth, height: img.naturalHeight });
    } else {
      // Use the original file for full quality when the browser can play it.
      const v = document.createElement('video');
      v.muted = true;
      v.preload = 'auto';
      try {
        await load(v, `/api/media/${m.id}/file`, 'loadeddata');
        if (!v.videoWidth) throw new Error();
      } catch {
        await load(v, `/api/media/${m.id}/proxy`, 'loadeddata');
      }
      const done = new Promise((r) => v.addEventListener('seeked', r, { once: true }));
      v.currentTime = (Math.floor(ref.sourceTime * (m.fps ?? 30) + 1e-4) + 0.5) / (m.fps ?? 30);
      await done;
      pictures.set(ref.key, { image: v, width: v.videoWidth, height: v.videoHeight });
    }
  }
  const make = (w: number, h: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return { canvas, ctx: canvas.getContext('2d')! };
  };
  const scratch = new Map<string, ReturnType<typeof make>>();
  const env: Env = {
    media: mediaById,
    picture: (k) => pictures.get(k) ?? null,
    grade: (k, pic, params) => ({ image: gradeImage('still:' + k, pic.image, pic.width, pic.height, params), width: pic.width, height: pic.height }),
    canvas(key, w, h) {
      let s = scratch.get(key);
      if (!s || s.canvas.width !== w || s.canvas.height !== h) scratch.set(key, (s = make(w, h)));
      return s;
    },
  };
  const out = make(p.width, p.height);
  renderFrame(out.ctx, env, p, t, p.width, p.height);
  return new Promise((resolve, reject) => out.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the frame'))), 'image/png'));
}
