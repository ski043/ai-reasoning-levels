// Draws project frames on the server with the same compositor as the preview.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, ImageData, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import { FONTS_DIR } from '../config.ts';
import type { SourceInfo } from '../db.ts';
import { toneMapLutFile } from '../media/filters.ts';
import { SourceFrames } from './frames.ts';
import { allFaces } from '../../shared/fonts.ts';
import { buildLut, gradeKey, lutToCube } from '../../shared/color.ts';
import { composeFrame, transitionWindows, visualLayers, type TransitionWindow, type VisualLayer } from '../../shared/layers.ts';
import { placeClip, renderFrame, type DrawSource, type RenderEnv } from '../../shared/render.ts';
import { applyChroma, applySharpen } from '../../shared/pixel.ts';
import { clipDuration, sourceFrameAt } from '../../shared/time.ts';
import type { Clip, ProjectData } from '../../shared/model.ts';
import type { Ctx, Surface } from '../../shared/text.ts';

export interface RenderMedia {
  type: 'video' | 'audio' | 'image';
  /** Video: the source file. Image: the upright PNG. */
  file: string;
  info: SourceInfo;
  width: number;
  height: number;
  duration: number;
}

let fontsReady = false;
export function registerFonts(): void {
  if (fontsReady) return;
  for (const face of allFaces()) {
    const file = path.join(FONTS_DIR, face.file);
    if (fs.existsSync(file)) GlobalFonts.registerFromPath(file, face.name);
  }
  fontsReady = true;
}

export function gradeLutFile(clip: Clip, lutDir: string): string | undefined {
  const key = gradeKey(clip.color, clip.look);
  if (!key) return undefined;
  const hash = crypto.createHash('sha1').update(key).digest('hex').slice(0, 20);
  const file = path.join(lutDir, `grade-${hash}.cube`);
  if (!fs.existsSync(file)) {
    const tmp = `${file}.${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, lutToCube(buildLut(clip.color, clip.look)));
    fs.renameSync(tmp, file);
  }
  return file;
}

interface LayerSource {
  frames: SourceFrames;
  canvas: Canvas;
  ctx: SKRSContext2D;
  width: number;
  height: number;
  /** Source frame currently on the canvas. */
  shown: number;
  lastUsed: number;
}

/** The size a clip's source is decoded at: as large as it is ever shown, never larger than it is. */
export function decodeSize(clip: Clip, srcW: number, srcH: number, W: number, H: number): [number, number] {
  const duration = clipDuration(clip);
  const times = new Set<number>([0, duration / 2, duration]);
  for (const list of Object.values(clip.keyframes ?? {})) for (const k of list ?? []) times.add(Math.max(0, Math.min(duration, k.t)));
  let need = 0;
  for (const t of times) {
    const p = placeClip(clip, srcW, srcH, W, H, t);
    let dw = p.dw;
    let dh = p.dh;
    if (p.rotation === 0) {
      dw = Math.round(p.cx + p.dw / 2) - Math.round(p.cx - p.dw / 2);
      dh = Math.round(p.cy + p.dh / 2) - Math.round(p.cy - p.dh / 2);
    }
    need = Math.max(need, dw / p.sw, dh / p.sh);
  }
  const k = Math.min(1, Math.max(need, 0.02));
  return [Math.max(2, Math.round(srcW * k)), Math.max(2, Math.round(srcH * k))];
}

export class Renderer implements RenderEnv {
  readonly W: number;
  readonly H: number;
  readonly canvas: Canvas;
  private ctx: SKRSContext2D;
  private project: ProjectData;
  private media: Record<string, RenderMedia>;
  private windows: TransitionWindow[];
  private surfaces = new Map<string, { canvas: Canvas; ctx: SKRSContext2D }>();
  private clips = new Map<string, LayerSource>();
  private current = new Map<string, DrawSource>();
  private lutDir: string;

  constructor(project: ProjectData, media: Record<string, RenderMedia>, lutDir: string) {
    registerFonts();
    this.project = project;
    this.media = media;
    this.lutDir = lutDir;
    this.W = project.width;
    this.H = project.height;
    this.canvas = createCanvas(this.W, this.H);
    this.ctx = this.canvas.getContext('2d');
    this.windows = transitionWindows(project);
    if (Object.values(media).some((m) => m.info.hdr)) {
      for (const m of Object.values(media)) if (m.info.hdr) toneMapLutFile(m.info.hdr);
    }
  }

  surface(name: string, width: number, height: number): Surface {
    let s = this.surfaces.get(name);
    if (!s || s.canvas.width !== width || s.canvas.height !== height) {
      const canvas = createCanvas(width, height);
      s = { canvas, ctx: canvas.getContext('2d') };
      s.ctx.imageSmoothingEnabled = true;
      s.ctx.imageSmoothingQuality = 'high';
      this.surfaces.set(name, s);
    }
    return s as unknown as Surface;
  }

  source(layer: VisualLayer): DrawSource | null {
    return this.current.get(layer.clip.id) ?? null;
  }

  private async load(layer: VisualLayer, frame: number): Promise<void> {
    const clip = layer.clip;
    const m = this.media[clip.mediaId];
    if (!m || m.type === 'audio') return;
    let entry = this.clips.get(clip.id);
    if (!entry) {
      const [width, height] = decodeSize(clip, m.width, m.height, this.W, this.H);
      const frames = new SourceFrames({
        file: m.file,
        info: m.info,
        width,
        height,
        fps: m.type === 'video' ? (m.info.fps ?? 30) : null,
        duration: m.duration,
        lut: gradeLutFile(clip, this.lutDir),
      });
      const canvas = createCanvas(width, height);
      entry = { frames, canvas, ctx: canvas.getContext('2d'), width, height, shown: -1, lastUsed: frame };
      this.clips.set(clip.id, entry);
    }
    entry.lastUsed = frame;
    const k = m.type === 'video' ? sourceFrameAt(layer.sourceTime, m.info.fps ?? 30, clip.reversed) : 0;
    if (entry.shown !== k) {
      let pixels = await entry.frames.get(k, clip.reversed);
      const sharpen = clip.color?.sharpen ?? 0;
      if (clip.chroma || sharpen > 0) {
        pixels = Buffer.from(pixels);
        if (clip.chroma) applyChroma(pixels, clip.chroma);
        if (sharpen > 0) applySharpen(pixels, entry.width, entry.height, sharpen);
      }
      const data = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength);
      entry.ctx.putImageData(new ImageData(data, entry.width, entry.height), 0, 0);
      entry.shown = k;
    }
    this.current.set(clip.id, { image: entry.canvas as unknown as CanvasImageSource, width: entry.width, height: entry.height });
  }

  /** Draws frame `frame` and returns its RGBA pixels. */
  async render(frame: number): Promise<Buffer> {
    const layers = composeFrame(this.project, frame, this.windows);
    this.current.clear();
    await Promise.all(visualLayers(layers).map((l) => this.load(l, frame)));
    renderFrame(this.ctx as unknown as Ctx, this.project, frame, this, this.windows);
    // Free decoders of clips that are over.
    for (const [id, entry] of this.clips) {
      if (frame - entry.lastUsed > 2) {
        entry.frames.close();
        this.clips.delete(id);
      }
    }
    const data = this.ctx.getImageData(0, 0, this.W, this.H).data;
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }

  close(): void {
    for (const e of this.clips.values()) e.frames.close();
    this.clips.clear();
  }
}
