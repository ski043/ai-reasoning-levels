// Executes a FramePlan into an RGBA buffer. Server Skia is only used to rasterise text and
// shapes; every full frame operation is done here with plain loops.
import type { FramePlan, Group, Layer, MediaLayer, RasterLayer } from '../../../shared/plan.ts';
import { parseHex } from '../../../shared/plan.ts';
import { buildLut, gradeKey } from '../../../shared/color.ts';
import type { GradeParams } from '../../../shared/color.ts';
import type { Ctx, Raster } from '../../../shared/raster.ts';
import { isMasked, rotationBasis } from '../../../web/src/engine/gl/geometry.ts';
import type { Box } from '../../../web/src/engine/gl/geometry.ts';
import { drawOp } from './draw.ts';
import type { DrawOp } from './draw.ts';
import { blurPicture, FULL, nextPictureId } from './picture.ts';
import type { Picture } from './picture.ts';
import { applyTransition } from './transition.ts';

export interface RasterCanvas {
  getContext(type: '2d'): unknown;
  /** premultiplied RGBA */
  data(): Uint8Array;
}
export type CanvasFactory = (width: number, height: number) => RasterCanvas;

export type PictureFor = (layer: MediaLayer) => Picture | null;

const byte = (v: number) => Math.round(v * 255);
const rgb = (color: string): [number, number, number] => {
  const [r, g, b] = parseHex(color);
  return [byte(r), byte(g), byte(b)];
};

const RASTER_CACHE_BYTES = 192 * 1024 * 1024;

export class CpuCompositor {
  private createCanvas: CanvasFactory;
  private rasters = new Map<string, Picture>();
  private rasterBytes = 0;
  private luts = new Map<string, Float32Array>();
  private blurred = new Map<string, Picture>();
  private bufferA: Uint8Array | null = null;
  private bufferB: Uint8Array | null = null;

  constructor(createCanvas: CanvasFactory) {
    this.createCanvas = createCanvas;
  }

  /** `out` receives plan.width * plan.height * 4 bytes; its alpha bytes carry no meaning */
  render(plan: FramePlan, pictureFor: PictureFor, out: Uint8Array): void {
    const { width: W, height: H, frame } = plan;
    const tr = plan.transition;
    if (!tr) {
      this.group(plan.base, pictureFor, out, W, H, frame);
    } else {
      const size = W * H * 4;
      if (!this.bufferA || this.bufferA.length !== size) {
        this.bufferA = new Uint8Array(size);
        this.bufferB = new Uint8Array(size);
      }
      this.group(tr.from, pictureFor, this.bufferA, W, H, frame);
      this.group(tr.to, pictureFor, this.bufferB!, W, H, frame);
      applyTransition(tr.type, tr.progress, this.bufferA, this.bufferB!, out, W, H);
    }
    for (const layer of plan.layers) this.layer(layer, pictureFor, out, W, H, frame, null);
  }

  private group(g: Group, pictureFor: PictureFor, out: Uint8Array, W: number, H: number, frame: number): void {
    const [r, gr, b] = rgb(g.fill);
    new Uint32Array(out.buffer, out.byteOffset, W * H).fill(((255 << 24) | (b << 16) | (gr << 8) | r) >>> 0);
    for (let i = 0; i < g.layers.length; i++) {
      const layer = g.layers[i];
      const next = g.layers[i + 1];
      // do not paint the backdrop where the picture above will cover it anyway
      const hole = layer.role === 'backdrop' && next?.kind === 'media' ? this.cover(next, pictureFor, W, H) : null;
      this.layer(layer, pictureFor, out, W, H, frame, hole);
    }
    if (g.dim < 1) {
      const t = new Uint8Array(256);
      for (let v = 0; v < 256; v++) t[v] = v * Math.max(0, g.dim) + 0.5;
      for (let i = 0; i < W * H * 4; i += 4) {
        out[i] = t[out[i]];
        out[i + 1] = t[out[i + 1]];
        out[i + 2] = t[out[i + 2]];
      }
    }
  }

  /** the pixels a layer paints fully opaque, if it is a plain rectangle */
  private cover(layer: MediaLayer, pictureFor: PictureFor, W: number, H: number): Box | null {
    const basis = rotationBasis(layer.rotation);
    if (layer.opacity < 1 || layer.blend !== 'normal' || layer.reveal < 1 || basis.cos !== 1 || basis.sin !== 0 || isMasked(layer) || layer.chroma) return null;
    if (!pictureFor(layer)?.opaque) return null;
    const box = {
      x0: Math.max(0, Math.ceil(layer.cx - layer.w / 2 - 0.5) + 1),
      y0: Math.max(0, Math.ceil(layer.cy - layer.h / 2 - 0.5) + 1),
      x1: Math.min(W, Math.ceil(layer.cx + layer.w / 2 - 0.5) - 1),
      y1: Math.min(H, Math.ceil(layer.cy + layer.h / 2 - 0.5) - 1),
    };
    return box.x1 > box.x0 && box.y1 > box.y0 ? box : null;
  }

  private layer(layer: Layer, pictureFor: PictureFor, out: Uint8Array, W: number, H: number, frame: number, hole: Box | null): void {
    if (!(layer.opacity > 0)) return;
    const op = layer.kind === 'media' ? this.mediaOp(layer, pictureFor) : this.rasterOp(layer);
    if (op) drawOp(out, W, H, op, frame, hole);
  }

  private mediaOp(layer: MediaLayer, pictureFor: PictureFor): DrawOp | null {
    let pic = pictureFor(layer);
    if (!pic) return null;
    if (layer.blur > 0) pic = this.blur(pic, (layer.blur * layer.src.w * (pic.width / pic.region.w)) / layer.w);
    return {
      pic,
      src: layer.src,
      cx: layer.cx, cy: layer.cy, w: layer.w, h: layer.h,
      rotation: layer.rotation,
      flipH: layer.flipH, flipV: layer.flipV,
      opacity: layer.opacity, blend: layer.blend, reveal: layer.reveal,
      mirror: layer.mirror, pixelate: layer.pixelate, glitch: layer.glitch, chromatic: layer.chromatic,
      sharpen: layer.sharpen, sharpenStep: layer.sharpenStep, chroma: layer.chroma,
      lut: layer.grade && !pic.graded ? this.lut(layer.grade) : null,
      vignette: layer.vignette, grain: layer.grain,
      cornerRadius: layer.cornerRadius, ellipse: layer.ellipse, feather: layer.feather,
      border: layer.border ? { width: layer.border.width, color: rgb(layer.border.color) } : null,
      shadow: layer.shadow
        ? { blur: layer.shadow.blur, dx: layer.shadow.dx, dy: layer.shadow.dy, color: rgb(layer.shadow.color), opacity: layer.shadow.opacity }
        : null,
    };
  }

  private rasterOp(layer: RasterLayer): DrawOp {
    let pic = this.raster(layer.raster);
    if (layer.blur > 0) pic = blurPicture(pic, (layer.blur * layer.raster.width) / layer.w, true);
    return {
      pic,
      src: FULL,
      cx: layer.cx, cy: layer.cy, w: layer.w, h: layer.h,
      rotation: layer.rotation,
      flipH: layer.flipH, flipV: layer.flipV,
      opacity: layer.opacity, blend: layer.blend, reveal: layer.reveal,
      mirror: false, pixelate: 0, glitch: 0, chromatic: 0, sharpen: 0, sharpenStep: 1, chroma: null, lut: null,
      vignette: 0, grain: 0, cornerRadius: 0, ellipse: false, feather: 0, border: null, shadow: null,
    };
  }

  private raster(raster: Raster): Picture {
    const known = this.rasters.get(raster.key);
    if (known) {
      this.rasters.delete(raster.key);
      this.rasters.set(raster.key, known);
      return known;
    }
    const canvas = this.createCanvas(raster.width, raster.height);
    raster.draw(canvas.getContext('2d') as Ctx);
    const pic: Picture = {
      data: new Uint8Array(canvas.data()),
      width: raster.width, height: raster.height,
      region: FULL, opaque: false, graded: true, id: nextPictureId(),
    };
    this.rasters.set(raster.key, pic);
    this.rasterBytes += pic.data.length;
    for (const [key, old] of this.rasters) {
      if (this.rasterBytes <= RASTER_CACHE_BYTES || key === raster.key) break;
      this.rasters.delete(key);
      this.rasterBytes -= old.data.length;
    }
    return pic;
  }

  private lut(grade: GradeParams): Float32Array {
    const key = gradeKey(grade);
    let lut = this.luts.get(key);
    if (!lut) {
      lut = buildLut(grade);
      this.luts.set(key, lut);
      if (this.luts.size > 64) this.luts.delete(this.luts.keys().next().value!);
    }
    return lut;
  }

  private blur(pic: Picture, sigma: number): Picture {
    const key = `${pic.id}:${sigma.toFixed(2)}`;
    let out = this.blurred.get(key);
    if (!out) {
      out = blurPicture(pic, sigma, false);
      this.blurred.set(key, out);
      if (this.blurred.size > 6) this.blurred.delete(this.blurred.keys().next().value!);
    }
    return out;
  }
}
