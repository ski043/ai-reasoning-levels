/** The browser side of the compositor. */
import { applyKernel, kernelParams } from '../../../shared/color.ts';
import type { Drawable, RenderEnv, Surface } from '../../../shared/render.ts';
import type { MediaLayer } from '../../../shared/scene.ts';
import { Kernel } from './gl.ts';

export function browserEnv(frame: (layer: MediaLayer) => Drawable | null): RenderEnv {
  const surfaces = new Map<string, Surface>();
  const kernel = new Kernel();
  const surface = (name: string, w: number, h: number): Surface => {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    let s = surfaces.get(name);
    if (!s || s.canvas.width !== w || s.canvas.height !== h) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      s = { canvas, ctx: canvas.getContext('2d')! };
      s.ctx.imageSmoothingQuality = 'low';
      if (surfaces.size > 120) surfaces.clear();
      surfaces.set(name, s);
    } else s.ctx.clearRect(0, 0, w, h);
    return s;
  };
  return {
    surface,
    frame,
    process(key, d, color, chroma) {
      const params = kernelParams(color, chroma);
      const out = surface(`px:${key}`, d.width, d.height);
      if (kernel.run(d.image as TexImageSource, d.width, d.height, params)) {
        out.ctx.drawImage(kernel.canvas, 0, 0);
      } else {
        out.ctx.drawImage(d.image as CanvasImageSource, 0, 0);
        const data = out.ctx.getImageData(0, 0, d.width, d.height);
        applyKernel(data.data, data.data, d.width, d.height, params);
        out.ctx.putImageData(data, 0, 0);
      }
      return { image: out.canvas, width: d.width, height: d.height };
    },
  };
}
