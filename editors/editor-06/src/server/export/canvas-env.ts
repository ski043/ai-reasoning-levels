// The compositor's surroundings on the server: Skia canvases, the CPU pixel kernels, and the bundled fonts.
import { createCanvas, GlobalFonts, ImageData, loadImage, setTextRenderer, type Canvas } from '@napi-rs/canvas';
import { join } from 'node:path';
import type { FrameRequest, MediaLookup } from '@shared/timing';
import type { Ctx2D, Picture, PixelFx, RenderEnv, Surface } from '@shared/render/env';
import { fontFiles, fontsChanged } from '@shared/render/fonts';
import { CpuPixels } from '@shared/render/pixels';

// Draw text with the system's own renderer, as Chrome does, so letters have the same weight as in the preview.
// This holds for the whole process and has to happen before the first canvas.
setTextRenderer('system');

let registeredFrom = '';
/** Makes the bundled fonts available. `folder` is the absolute path of assets/fonts. */
export function registerFonts(folder: string): void {
  if (registeredFrom === folder) return;
  for (const f of fontFiles()) {
    const weight = f.weight[0] === f.weight[1] ? String(f.weight[0]) : f.weight.join(' ');
    if (!GlobalFonts.registerFromPath(join(folder, f.file), f.family, { weight })) throw new Error(`Cannot read the font ${f.file}`);
  }
  registeredFrom = folder;
  fontsChanged();
}

const imageOf = (c: Canvas) => c as unknown as CanvasImageSource;
const contextOf = (c: Canvas) => c.getContext('2d') as unknown as Ctx2D;
const imageData = (bytes: Uint8Array | Uint8ClampedArray, w: number, h: number) =>
  new ImageData(new Uint8ClampedArray(bytes.buffer as ArrayBuffer, bytes.byteOffset, w * h * 4), w, h);

/**
 * A picture made of raw straight-alpha RGBA bytes. Keep one per decoder and call set() for each frame: nothing is
 * allocated then, and colour work reads the bytes directly. set() does not copy, so do not reuse the buffer while
 * the frame is drawn.
 */
export class RawPicture implements Picture {
  readonly width: number;
  readonly height: number;
  #bytes: Uint8Array | null = null;
  #canvas: Canvas | null = null;
  #stale = false;

  constructor(width: number, height: number) { this.width = width; this.height = height; }

  set(bytes: Uint8Array): this { this.#bytes = bytes; this.#stale = true; return this; }
  get rgba(): Uint8Array | null { return this.#bytes; }
  get image(): CanvasImageSource {
    this.#canvas ??= createCanvas(this.width, this.height);
    if (this.#stale && this.#bytes) this.#canvas.getContext('2d').putImageData(imageData(this.#bytes, this.width, this.height), 0, 0);
    this.#stale = false;
    return imageOf(this.#canvas);
  }
}

/** Reads an image file. With `size` it is scaled down to that once, which saves the scaling in every frame. */
export async function loadStill(path: string, size?: { width: number; height: number }): Promise<Picture> {
  const image = await loadImage(path);
  const smaller = size && size.width < image.width && size.height < image.height ? size : image;
  const canvas = createCanvas(smaller.width, smaller.height), ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, smaller.width, smaller.height);
  return { image: imageOf(canvas), width: smaller.width, height: smaller.height };
}

/** Surfaces kept for later use, in pixels. About 16 full HD pictures. */
const POOL_PIXELS = 33_000_000;

export interface NodeEnvSource { media: MediaLookup; picture(req: FrameRequest): Picture | null }

export function createNodeEnv(source: NodeEnvSource): RenderEnv {
  const free: Surface[] = [];
  let pooled = 0;
  const cpu = new CpuPixels();
  let output: Surface | null = null;
  const surface = (w: number, h: number): Surface => {
    const at = free.findLastIndex((s) => s.width === w && s.height === h);
    if (at >= 0) {
      const [s] = free.splice(at, 1);
      pooled -= w * h;
      s.ctx.reset();
      return s;
    }
    const canvas = createCanvas(w, h);
    return { ctx: contextOf(canvas), image: imageOf(canvas), width: w, height: h };
  };
  const release = (s: Surface) => {
    free.push(s);
    pooled += s.width * s.height;
    while (pooled > POOL_PIXELS) { const old = free.shift()!; pooled -= old.width * old.height; }
  };
  const bytesOf = (p: Picture): Uint8Array | Uint8ClampedArray => {
    if (p instanceof RawPicture && p.rgba) return p.rgba;
    const own = p.image as unknown as Partial<Canvas>;
    if (typeof own.getContext === 'function') return contextOf(own as Canvas).getImageData(0, 0, p.width, p.height).data;
    const s = surface(p.width, p.height);
    s.ctx.drawImage(p.image, 0, 0, p.width, p.height);
    const { data } = s.ctx.getImageData(0, 0, p.width, p.height);
    release(s);
    return data;
  };
  return {
    media: (id) => source.media(id),
    picture: (req) => source.picture(req),
    surface,
    release,
    pixels(src: Picture, fx: PixelFx): Picture {
      const { width: w, height: h } = src;
      const bytes = cpu.run(bytesOf(src), w, h, fx);
      if (output && (output.width !== w || output.height !== h)) { release(output); output = null; }
      output ??= surface(w, h);
      output.ctx.putImageData(imageData(bytes, w, h) as unknown as globalThis.ImageData, 0, 0);
      return output;
    },
  };
}
