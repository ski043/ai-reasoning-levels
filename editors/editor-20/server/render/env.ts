/** The server side of the compositor: the same drawing code on a Skia canvas. */
import { createCanvas, GlobalFonts, ImageData, type Canvas } from '@napi-rs/canvas';
import path from 'node:path';
import sharp from 'sharp';
import { FONT_DIR, mediaFile } from '../config.ts';
import { FrameStream } from './decode.ts';
import type { MediaRecord } from '../store.ts';
import { fontFiles } from '../../shared/fonts.ts';
import { applyKernel, kernelParams } from '../../shared/color.ts';
import { layerGeometry, renderScene, type Drawable, type RenderEnv, type Surface } from '../../shared/render.ts';
import { mediaLayersOf, planScene, type Layer, type MediaLayer, type MediaLookup } from '../../shared/scene.ts';
import { endOf, sourceTime, speedOf, transitionSpans, type TransitionSpan } from '../../shared/timeline.ts';
import type { Project } from '../../shared/types.ts';

let fontsReady = false;
export function registerFonts(): void {
  if (fontsReady) return;
  for (const f of fontFiles()) GlobalFonts.registerFromPath(path.join(FONT_DIR, f.file), f.family);
  fontsReady = true;
}

interface RawDrawable extends Drawable { raw: Buffer }

interface Source {
  drawable: RawDrawable | null;
  stream?: FrameStream;
  start?: number; // source time of frame 0
  reversed?: Map<number, Buffer>;
  lastUsed: number;
  surface: Canvas;
}

export class SceneRenderer {
  private surfaces = new Map<string, Surface>();
  private sources = new Map<string, Source>();
  private sizes = new Map<string, [number, number]>();
  private spans: TransitionSpan[];
  private current = new Map<string, RawDrawable>();
  readonly canvas: Canvas;
  readonly project: Project;
  readonly lookup: MediaLookup;
  private records: Map<string, MediaRecord>;
  readonly W: number;
  readonly H: number;
  readonly env: RenderEnv;

  constructor(project: Project, records: MediaRecord[]) {
    registerFonts();
    this.project = project;
    this.records = new Map(records.map((r) => [r.id, r]));
    this.lookup = (id) => {
      const r = this.records.get(id);
      return r && { id: r.id, type: r.type, width: r.info.width, height: r.info.height, duration: r.info.duration, hasAudio: r.info.hasAudio };
    };
    this.W = project.width;
    this.H = project.height;
    this.canvas = createCanvas(this.W, this.H);
    this.spans = transitionSpans(project);
    this.env = {
      surface: (name, w, h) => this.surface(name, w, h),
      frame: (layer) => this.current.get(layer.key) ?? null,
      process: (key, d, color, chroma) => {
        const src = d as RawDrawable;
        const out = Buffer.allocUnsafeSlow(src.raw.length);
        applyKernel(src.raw, out, d.width, d.height, kernelParams(color, chroma));
        const s = this.surface(`px:${key}`, d.width, d.height);
        s.ctx.putImageData(new ImageData(new Uint8ClampedArray(out.buffer, out.byteOffset, out.length), d.width, d.height) as any, 0, 0);
        return { image: s.canvas, width: d.width, height: d.height };
      },
    };
  }

  private surface(name: string, w: number, h: number): Surface {
    let s = this.surfaces.get(name);
    if (!s || s.canvas.width !== w || s.canvas.height !== h) {
      const canvas = createCanvas(w, h);
      s = { canvas, ctx: canvas.getContext('2d') as any };
      s.ctx.imageSmoothingQuality = 'low';
      this.surfaces.set(name, s);
    } else s.ctx.clearRect(0, 0, w, h);
    return s;
  }

  /** The size to decode a layer at: large enough for the biggest it is ever shown. */
  private decodeSize(layer: MediaLayer): [number, number] {
    const cached = this.sizes.get(layer.key);
    if (cached) return cached;
    const item = layer.item;
    const fps = this.project.fps;
    let need = 0;
    const from = Math.floor(item.start * fps) - 60;
    const to = Math.ceil(endOf(item) * fps) + 60;
    const step = Math.max(1, Math.floor((to - from) / 400));
    const mw = layer.media.width!;
    const mh = layer.media.height!;
    for (let n = from; n <= to; n += step) {
      const local = n / fps - item.start;
      const g = layerGeometry({ ...layer, local: Math.max(0, Math.min(layer.length, local)) }, this.W, this.H);
      const k = g.w / Math.max(1, mw * (1 - g.crop.left - g.crop.right));
      need = Math.max(need, k);
    }
    if ((item as { fit?: string }).fit === 'blur') need = Math.max(need, Math.min(this.W / mw, this.H / mh));
    // Never enlarge in the decoder, and never go beyond what the frame could show twice over.
    need = Math.min(1, need || 1, (Math.max(this.W, this.H) * 2) / Math.max(mw, mh));
    const size: [number, number] = [Math.max(2, Math.round(mw * need)), Math.max(2, Math.round(mh * need))];
    this.sizes.set(layer.key, size);
    return size;
  }

  private drawableFrom(source: Source, raw: Buffer, width: number, height: number): RawDrawable {
    const ctx = source.surface.getContext('2d');
    ctx.putImageData(new ImageData(new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.length), width, height) as any, 0, 0);
    return { image: source.surface, width, height, raw };
  }

  private async load(layer: MediaLayer, frame: number, keepRawOnly: boolean): Promise<RawDrawable> {
    const rec = this.records.get(layer.item.mediaId)!;
    const [width, height] = this.decodeSize(layer);
    let source = this.sources.get(layer.key);
    if (!source) {
      source = { drawable: null, lastUsed: frame, surface: createCanvas(width, height) };
      this.sources.set(layer.key, source);
    }
    source.lastUsed = frame;
    if (rec.type === 'image') {
      if (!source.drawable) {
        const raw = await sharp(mediaFile(rec.id, 'image.png'), { limitInputPixels: 2e8 })
          .resize(width, height, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
        source.drawable = this.drawableFrom(source, Buffer.from(raw), width, height);
      }
      return source.drawable;
    }
    const fps = this.project.fps;
    const speed = speedOf(layer.item);
    const time = sourceTime(layer.item, frame / fps, fps);
    let raw: Buffer;
    if (layer.item.reverse) {
      // ffmpeg only reads forwards, so fetch a block ahead and hand it out backwards.
      let k = source.start === undefined ? -1 : Math.round(((source.start - time) * fps) / speed);
      if (!source.reversed?.has(k)) {
        const block = Math.max(4, Math.min(30, Math.floor(120e6 / (width * height * 4))));
        const low = time - ((block - 1) * speed) / fps;
        const stream = new FrameStream(rec, width, height, Math.max(0, low), speed, fps);
        source.reversed = new Map();
        source.start = time;
        k = 0;
        try {
          for (let j = 0; j < block; j++) {
            const offset = low < 0 ? Math.max(0, Math.round(((low + (j * speed) / fps) * fps) / speed)) : j;
            source.reversed.set(block - 1 - j, await stream.frame(offset));
          }
        } finally {
          stream.close();
        }
      }
      raw = source.reversed.get(k)!;
    } else {
      let k = source.start === undefined ? -1 : Math.round(((time - source.start) * fps) / speed);
      if (!source.stream || k < source.stream.position) {
        source.stream?.close();
        source.start = time;
        source.stream = new FrameStream(rec, width, height, time, speed, fps);
        k = 0;
      }
      raw = await source.stream.frame(k);
    }
    if (keepRawOnly) return { image: null, width, height, raw };
    return this.drawableFrom(source, raw, width, height);
  }

  private release(frame: number): void {
    for (const [key, s] of this.sources) {
      if (s.lastUsed < frame - 2) {
        s.stream?.close();
        this.sources.delete(key);
      }
    }
  }

  /** A single full-frame video with nothing on top needs no drawing at all. */
  private passthrough(layers: Layer[]): MediaLayer | null {
    const l = layers[0];
    if (layers.length !== 1 || !l || l.kind !== 'media' || l.media.type !== 'video') return null;
    const item = l.item as any;
    if (item.color || item.chroma || item.mask || item.border || item.shadow || item.blend || item.fit === 'blur') return null;
    const g = layerGeometry(l, this.W, this.H);
    const plain = l.alpha * g.opacity >= 0.999 && g.wipe >= 1 && g.blur <= 0 && !g.flipH && !g.flipV && !g.rotation
      && !g.crop.left && !g.crop.right && !g.crop.top && !g.crop.bottom
      && Math.abs(g.w - this.W) < 0.6 && Math.abs(g.h - this.H) < 0.6 && Math.abs(g.cx - this.W / 2) < 0.6 && Math.abs(g.cy - this.H / 2) < 0.6;
    if (!plain) return null;
    const [w, h] = this.decodeSize(l);
    return w === this.W && h === this.H ? l : null;
  }

  /** RGBA pixels of output frame n. */
  async render(n: number): Promise<Buffer> {
    const t = n / this.project.fps;
    const layers = planScene(this.project, this.lookup, t, this.spans);
    const direct = this.passthrough(layers);
    this.current.clear();
    if (direct) {
      const d = await this.load(direct, n, true);
      this.release(n);
      return d.raw;
    }
    const media = mediaLayersOf(layers);
    const loaded = await Promise.all(media.map((l) => this.load(l, n, false)));
    media.forEach((l, i) => this.current.set(l.key, loaded[i]!));
    renderScene(this.canvas.getContext('2d') as any, this.project, this.W, this.H, layers, this.env);
    this.release(n);
    return Buffer.from(this.canvas.data());
  }

  close(): void {
    for (const s of this.sources.values()) s.stream?.close();
    this.sources.clear();
  }
}
