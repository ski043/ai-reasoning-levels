// Runs in Chrome: draws scenes with the browser environment and sends the pixels back.
import { compileProject } from '@shared/timing';
import { loadFonts, renderFrame, type Picture } from '@shared/render/index';
import { createBrowserEnv, type BrowserEnv } from '../../src/client/engine/browser-env';
import { MEDIA, picture } from './pictures';
import { media, SCENES } from './scenes';

const pictures = new Map<string, Picture>();
function pictureOf(id: string): Picture {
  let p = pictures.get(id);
  if (!p) {
    const m = MEDIA[id], c = new OffscreenCanvas(m.width, m.height);
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(picture(m.kind, m.width, m.height)), m.width, m.height), 0, 0);
    pictures.set(id, (p = { image: c, width: m.width, height: m.height }));
  }
  return p;
}

const envs: Record<string, BrowserEnv> = {};
const make = (cpuOnly: boolean) => (envs[String(cpuOnly)] ??= createBrowserEnv({ media, picture: (r) => pictureOf(r.mediaId) }, { cpuOnly }));

async function draw(name: string, width: number, height: number, cpuOnly: boolean): Promise<void> {
  const scene = SCENES.find((s) => s.name === name)!;
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  renderFrame(ctx, compileProject(scene.project), scene.frame, make(cpuOnly), { width, height });
  await fetch(`/result?name=${encodeURIComponent(name)}`, { method: 'POST', body: ctx.getImageData(0, 0, width, height).data });
}

/** The kinds of picture a player can hand over. Every one is upright and stands for the same content. */
async function kindsOfPicture(): Promise<Record<string, Picture>> {
  const photo = pictureOf('photo'), logo = pictureOf('logo'), { width, height } = photo;
  const canvas = photo.image as OffscreenCanvas, seeThrough = logo.image as OffscreenCanvas;
  const element = document.createElement('canvas');
  element.width = width; element.height = height;
  element.getContext('2d')!.drawImage(canvas, 0, 0);
  const img = new Image();
  img.src = URL.createObjectURL(await seeThrough.convertToBlob());
  await img.decode();
  const yuv = (init: Partial<VideoFrameBufferInit>) => {
    const w = 320, h = 180, data = new Uint8Array((w * h * 3) / 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = 16 + ((x * 2 + y * 3) % 220);
    for (let i = 0; i < (w * h) / 4; i++) { data[w * h + i] = 60 + (i % 160); data[(w * h * 5) / 4 + i] = 200 - Math.floor(i / 160); }
    return new VideoFrame(data, { format: 'I420', codedWidth: w, codedHeight: h, timestamp: 0, colorSpace: { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', fullRange: false }, ...init });
  };
  const of = (image: CanvasImageSource, w: number, h: number): Picture => ({ image, width: w, height: h });
  return {
    'canvas element': of(element, width, height),
    'bitmap': of(await createImageBitmap(canvas), width, height),
    'see-through bitmap': of(await createImageBitmap(seeThrough), logo.width, logo.height),
    'see-through image element': of(img, logo.width, logo.height),
    'rgb frame': of(new VideoFrame(canvas, { timestamp: 0 }), width, height),
    'yuv frame': of(yuv({}), 320, 180),
    'cropped yuv frame': of(yuv({ visibleRect: { x: 32, y: 16, width: 256, height: 144 } }), 256, 144),
    'stretched yuv frame': of(yuv({ displayWidth: 426, displayHeight: 180 }), 426, 180),
    'smaller than it says': of(canvas, width * 2, height * 2),
  };
}

/** Mean difference (0..255) between WebGL2 and the CPU, for every kind of picture. */
async function comparePictures(): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const [name, p] of Object.entries(await kindsOfPicture())) {
    const [a, b] = [false, true].map((cpuOnly) => {
      const ctx = new OffscreenCanvas(p.width, p.height).getContext('2d')!;
      ctx.drawImage(make(cpuOnly).pixels(p, { split: { dx: 3, dy: 1 } }).image, 0, 0);
      return ctx.getImageData(0, 0, p.width, p.height).data;
    });
    result[name] = a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
  }
  return result;
}

Object.assign(window, { ready: loadFonts(), draw, comparePictures });
