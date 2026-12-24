// The Node side of the comparison, also used by the contact sheets.
import { createCanvas, ImageData, type Canvas } from '@napi-rs/canvas';
import { resolve } from 'node:path';
import { compileProject } from '@shared/timing';
import { renderFrame, type Ctx2D, type RenderEnv } from '@shared/render/index';
import { createNodeEnv, RawPicture, registerFonts } from '../../src/server/export/canvas-env';
import { MEDIA, picture } from './pictures';
import { media, type Scene } from './scenes';

registerFonts(resolve('assets/fonts'));
const pictures = new Map<string, RawPicture>();
export const nodeEnv: RenderEnv = createNodeEnv({
  media,
  picture: ({ mediaId }) => {
    let p = pictures.get(mediaId);
    if (!p) { const m = MEDIA[mediaId]; pictures.set(mediaId, (p = new RawPicture(m.width, m.height).set(picture(m.kind, m.width, m.height)))); }
    return p;
  },
});

export function drawInNode(scene: Scene, width: number, height: number, env = nodeEnv): Canvas {
  const canvas = createCanvas(width, height);
  renderFrame(canvas.getContext('2d') as unknown as Ctx2D, compileProject(scene.project), scene.frame, env, { width, height });
  return canvas;
}

export interface Difference { /** 0..255 */ mean: number; /** Share of pixels that differ clearly. */ strong: number }
export function compare(a: Uint8Array | Uint8ClampedArray, b: Uint8Array | Uint8ClampedArray): Difference {
  let sum = 0, strong = 0;
  for (let i = 0; i < a.length; i += 4) {
    const r = Math.abs(a[i] - b[i]), g = Math.abs(a[i + 1] - b[i + 1]), c = Math.abs(a[i + 2] - b[i + 2]);
    sum += r + g + c;
    if (Math.max(r, g, c) > 40) strong++;
  }
  return { mean: sum / ((a.length / 4) * 3), strong: strong / (a.length / 4) };
}

/** Pictures with captions in a grid. */
export function sheet(cells: { name: string; image: Canvas }[], columns: number, w: number, h: number): Buffer {
  const pad = 6, label = 18, rows = Math.ceil(cells.length / columns);
  const c = createCanvas(columns * (w + pad) + pad, rows * (h + label + pad) + pad), ctx = c.getContext('2d');
  ctx.fillStyle = '#202020'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.font = '12px "Rushes inter latin"';
  ctx.imageSmoothingQuality = 'high';
  cells.forEach(({ name, image }, i) => {
    const x = pad + (i % columns) * (w + pad), y = pad + Math.floor(i / columns) * (h + label + pad);
    ctx.drawImage(image, x, y, w, h);
    ctx.fillStyle = '#ddd'; ctx.fillText(name, x + 2, y + h + 13);
  });
  return c.toBuffer('image/png');
}

export function canvasOf(px: Uint8Array | Uint8ClampedArray, w: number, h: number): Canvas {
  const c = createCanvas(w, h);
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
  return c;
}
