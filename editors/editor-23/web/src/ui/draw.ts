// Draws raster layers of a render plan on a 2D canvas, for thumbnails of titles,
// captions and shapes. Uses the same rasteriser as the preview and the export.
import type { RasterLayer } from '../../../shared/plan.ts';

let measure: CanvasRenderingContext2D | null = null;
export function measureCtx(): CanvasRenderingContext2D {
  measure ??= document.createElement('canvas').getContext('2d')!;
  return measure;
}

const cache = new Map<string, HTMLCanvasElement>();

function bitmap(layer: RasterLayer): HTMLCanvasElement {
  const key = layer.raster.key;
  let canvas = cache.get(key);
  if (canvas) {
    cache.delete(key);
    cache.set(key, canvas);
    return canvas;
  }
  canvas = document.createElement('canvas');
  canvas.width = layer.raster.width;
  canvas.height = layer.raster.height;
  layer.raster.draw(canvas.getContext('2d')!);
  cache.set(key, canvas);
  if (cache.size > 120) cache.delete(cache.keys().next().value!);
  return canvas;
}

/** font files may arrive after the first drawing */
export const forgetRasters = () => cache.clear();

/** `k` is destination pixels per plan pixel */
export function drawRasterLayer(ctx: CanvasRenderingContext2D, layer: RasterLayer, k: number): void {
  if (layer.opacity <= 0 || layer.reveal <= 0) return;
  const w = layer.w * k, h = layer.h * k;
  ctx.save();
  ctx.translate(layer.cx * k, layer.cy * k);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.globalAlpha = layer.opacity;
  if (layer.blur > 0) ctx.filter = `blur(${layer.blur * k}px)`;
  if (layer.reveal < 1) {
    ctx.beginPath();
    ctx.rect(-w / 2, -h / 2, w * layer.reveal, h);
    ctx.clip();
  }
  ctx.drawImage(bitmap(layer), -w / 2, -h / 2, w, h);
  ctx.restore();
}
