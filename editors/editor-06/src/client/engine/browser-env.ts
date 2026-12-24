// The compositor's surroundings in the browser: pooled canvases, and WebGL2 (or the CPU) for per-pixel work.
import type { FrameRequest, MediaLookup } from '@shared/timing';
import type { Ctx2D, Picture, PixelFx, RenderEnv, Surface } from '@shared/render/env';
import { CpuPixels } from '@shared/render/pixels';
import { GlPixels } from './gl-pixels';

export interface BrowserEnvSource { media: MediaLookup; picture(req: FrameRequest): Picture | null }
export interface BrowserEnv extends RenderEnv { dispose(): void }

/** Surfaces kept for later use, in pixels. */
const POOL_PIXELS = 33_000_000;

function makeCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function makeSurface(w: number, h: number): Surface {
  const canvas = makeCanvas(w, h);
  return { ctx: canvas.getContext('2d') as unknown as Ctx2D, image: canvas, width: w, height: h };
}

/** `cpuOnly` leaves WebGL out (for tests). */
export function createBrowserEnv(source: BrowserEnvSource, options: { cpuOnly?: boolean } = {}): BrowserEnv {
  const free: Surface[] = [];
  let pooled = 0;
  let gl: GlPixels | null = null;
  let cpu: { kernels: CpuPixels; input: Surface; output: Surface } | null = null;
  let glWorks = !options.cpuOnly;

  const surface = (w: number, h: number): Surface => {
    const at = free.findLastIndex((s) => s.width === w && s.height === h);
    if (at < 0) return makeSurface(w, h);
    const [s] = free.splice(at, 1);
    pooled -= w * h;
    s.ctx.reset();
    return s;
  };
  const release = (s: Surface) => {
    free.push(s);
    pooled += s.width * s.height;
    while (pooled > POOL_PIXELS) { const old = free.shift()!; pooled -= old.width * old.height; }
  };
  const onCpu = (src: Picture, fx: PixelFx): Picture => {
    const { width: w, height: h } = src;
    if (!cpu || cpu.input.width !== w || cpu.input.height !== h) {
      const input = makeCanvas(w, h);
      cpu = {
        kernels: cpu?.kernels ?? new CpuPixels(),
        input: { ctx: input.getContext('2d', { willReadFrequently: true }) as unknown as Ctx2D, image: input, width: w, height: h },
        output: makeSurface(w, h),
      };
    }
    cpu.input.ctx.clearRect(0, 0, w, h);
    cpu.input.ctx.drawImage(src.image, 0, 0, w, h);
    const bytes = cpu.kernels.run(cpu.input.ctx.getImageData(0, 0, w, h).data, w, h, fx);
    cpu.output.ctx.putImageData(new ImageData(bytes, w, h), 0, 0);
    return cpu.output;
  };
  return {
    media: (id) => source.media(id),
    picture: (req) => source.picture(req),
    surface,
    release,
    pixels(src, fx) {
      if (glWorks) {
        if (gl?.lost) gl = null;
        gl ??= GlPixels.create(makeCanvas(16, 16));
        if (gl) return { image: gl.run(src.image as TexImageSource, src.width, src.height, fx), width: src.width, height: src.height };
        glWorks = false;
      }
      return onCpu(src, fx);
    },
    dispose() {
      gl?.dispose();
      gl = null; cpu = null;
      free.length = 0; pooled = 0;
    },
  };
}
