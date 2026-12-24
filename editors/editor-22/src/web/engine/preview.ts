// Draws the preview with the same compositor the server exports with, and runs
// the animation loop that keeps picture, playhead and timecode moving.
import { composeFrame, transitionWindows, visualLayers, type TransitionWindow, type VisualLayer } from '../../shared/layers.ts';
import { placeClip, renderFrame, type DrawSource, type RenderEnv } from '../../shared/render.ts';
import { sourceFrameAt, sourceTimeAt } from '../../shared/time.ts';
import { allFaces } from '../../shared/fonts.ts';
import type { Ctx, Surface } from '../../shared/text.ts';
import type { Clip, ProjectData } from '../../shared/model.ts';
import { urls } from '../api.ts';
import { get, useStore } from '../store.ts';
import { effectsKey, needsProcessing, Processor } from './gl.ts';
import { proxyIndex, VideoStream } from './video.ts';
import { audioEngine } from './audio.ts';
import { transport } from './transport.ts';

const MAX_STREAMS = 8;

// ---------------------------------------------------------------- fonts

let fontsPromise: Promise<unknown> | null = null;

export function loadFonts(): Promise<unknown> {
  fontsPromise ??= Promise.allSettled(
    allFaces().map(async (face) => {
      const font = new FontFace(face.name, `url(/fonts/${face.file})`);
      document.fonts.add(font);
      await font.load();
    }),
  ).then(() => playback.invalidate());
  return fontsPromise;
}

// ---------------------------------------------------------------- pictures

const bitmaps = new Map<string, ImageBitmap | 'loading' | 'failed'>();

/** A still picture from a URL, loaded once. */
export function picture(url: string): ImageBitmap | null {
  const hit = bitmaps.get(url);
  if (hit === 'loading' || hit === 'failed') return null;
  if (hit) return hit;
  bitmaps.set(url, 'loading');
  void fetch(url)
    .then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      // Ignore embedded colour profiles, as the export does.
      const bitmap = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      bitmaps.set(url, bitmap);
      playback.invalidate();
    })
    .catch(() => {
      bitmaps.set(url, 'failed');
      window.setTimeout(() => bitmaps.delete(url), 2000);
    });
  return null;
}

// ---------------------------------------------------------------- renderer

interface Loaded {
  source: DrawSource;
  exact: boolean;
}

export class PreviewRenderer implements RenderEnv {
  W = 2;
  H = 2;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private surfaces = new Map<string, { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D }>();
  private streams = new Map<string, VideoStream>();
  private processed = new Map<string, { key: string; bitmap: ImageBitmap }>();
  private current = new Map<string, DrawSource>();
  private processor = new Processor();
  private windows: TransitionWindow[] = [];
  private windowsFor: ProjectData | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  surface(name: string, width: number, height: number): Surface {
    let s = this.surfaces.get(name);
    if (!s || s.canvas.width !== width || s.canvas.height !== height) {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      s = { canvas, ctx };
      this.surfaces.set(name, s);
    }
    return s as unknown as Surface;
  }

  source(layer: VisualLayer): DrawSource | null {
    return this.current.get(layer.clip.id) ?? null;
  }

  private stream(clip: Clip): VideoStream {
    let s = this.streams.get(clip.id);
    if (!s || s.mediaId !== clip.mediaId) {
      s?.close();
      s = new VideoStream(clip.mediaId, () => playback.invalidate());
      this.streams.set(clip.id, s);
    }
    s.lastUsed = performance.now();
    return s;
  }

  private effects(clip: Clip, image: ImageBitmap, frame: number, packed: boolean, sharpenStep: number): ImageBitmap {
    if (!needsProcessing(clip, packed)) return image;
    const key = `${clip.mediaId}|${frame}|${packed}|${image.width}|${effectsKey(clip)}`;
    const hit = this.processed.get(clip.id);
    if (hit?.key === key) return hit.bitmap;
    hit?.bitmap.close();
    const bitmap = this.processor.process(image, { packed, clip, sharpenStep });
    this.processed.set(clip.id, { key, bitmap });
    return bitmap;
  }

  private load(layer: VisualLayer): Loaded | null {
    const clip = layer.clip;
    const media = get().media[clip.mediaId];
    if (!media || media.type === 'audio') return null;
    // The exporter sharpens at the size it decodes (as large as shown, never
    // larger than the source); match the kernel to that.
    const sharpenStep = (bitmapWidth: number) => {
      const p = placeClip(clip, media.width!, media.height!, this.project!.width, this.project!.height, layer.local);
      const shown = media.width! * Math.min(1, Math.max(p.dw / p.sw, p.dh / p.sh));
      return Math.max(0.5, bitmapWidth / Math.max(1, shown));
    };

    if (media.type === 'image') {
      const image = picture(urls.preview(media.id)) ?? null;
      if (!image) return null;
      const out = this.effects(clip, image, 0, false, sharpenStep(image.width));
      return { source: { image: out, width: out.width, height: out.height }, exact: true };
    }

    const poster = (): Loaded | null => {
      if (!media.ready?.poster) return null;
      const image = picture(urls.poster(media.id));
      return image ? { source: { image, width: image.width, height: image.height }, exact: false } : null;
    };
    if (!media.ready?.proxy) return poster();
    const stream = this.stream(clip);
    if (stream.broken) return poster();
    const fps = media.fps ?? 30;
    const k = sourceFrameAt(layer.sourceTime, fps, clip.reversed);
    stream.want(k, clip.reversed);
    const pic = stream.get(k);
    if (!pic || !stream.index) return poster();
    const packed = !!stream.index.alpha;
    const out = this.effects(clip, pic.image, pic.frame, packed, sharpenStep(pic.image.width));
    const exact = pic.frame === Math.max(0, Math.min(k, stream.index.offsets.length - 1));
    return { source: { image: out, width: out.width, height: out.height }, exact };
  }

  private project: ProjectData | null = null;
  /** Clips in the picture last drawn. */
  private visible = new Set<string>();

  /** Draws `frame`. Returns false while some picture is still on its way. */
  render(project: ProjectData, frame: number): boolean {
    this.project = project;
    if (this.windowsFor !== project) {
      this.windows = transitionWindows(project);
      this.windowsFor = project;
    }
    const layers = composeFrame(project, frame, this.windows);
    this.current.clear();
    this.visible.clear();
    let exact = true;
    for (const layer of visualLayers(layers)) {
      this.visible.add(layer.clip.id);
      const loaded = this.load(layer);
      if (loaded) this.current.set(layer.clip.id, loaded.source);
      const media = get().media[layer.clip.mediaId];
      if (media && media.type !== 'audio') exact &&= !!loaded?.exact;
    }
    renderFrame(this.ctx as unknown as Ctx, project, frame, this, this.windows);
    this.collect();
    return exact;
  }

  /** Starts decoding clips that come up in the next moments. */
  prefetch(project: ProjectData, time: number, seconds: number): void {
    for (const clip of [...project.clips, ...(project.overlays ?? [])]) {
      // A clip on screen already (fading in before its cut) keeps its decoder to itself.
      if (clip.start <= time || clip.start > time + seconds || this.visible.has(clip.id)) continue;
      const media = get().media[clip.mediaId];
      if (!media) continue;
      if (media.type === 'image') picture(urls.preview(media.id));
      else if (media.ready?.proxy) {
        const stream = this.stream(clip);
        const k = sourceFrameAt(sourceTimeAt(clip, clip.start), media.fps ?? 30, clip.reversed);
        stream.want(k, clip.reversed);
      }
    }
    // Index files of clips further ahead, so that decoders start quickly.
    for (const clip of project.clips) {
      const media = get().media[clip.mediaId];
      // For pictures "proxy" means a preview image; only videos have a frame index.
      if (clip.start > time && clip.start < time + 10 && media?.type === 'video' && media.ready?.proxy) {
        void proxyIndex(clip.mediaId).catch(() => {});
      }
    }
  }

  private collect(): void {
    if (this.streams.size <= MAX_STREAMS) return;
    const old = [...this.streams.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [id, stream] of old.slice(0, this.streams.size - MAX_STREAMS)) {
      stream.close();
      this.streams.delete(id);
      this.processed.get(id)?.bitmap.close();
      this.processed.delete(id);
    }
  }

  resize(width: number, height: number): void {
    if (this.canvas.width === width && this.canvas.height === height) return;
    this.canvas.width = width;
    this.canvas.height = height;
    this.W = width;
    this.H = height;
  }

  dispose(): void {
    for (const s of this.streams.values()) s.close();
    this.streams.clear();
    for (const p of this.processed.values()) p.bitmap.close();
    this.processed.clear();
  }
}

// ---------------------------------------------------------------- loop

type FrameListener = (time: number) => void;

class Playback {
  private renderer: PreviewRenderer | null = null;
  private raf = 0;
  private dirty = true;
  private lastFrame = -1;
  private lastTime = -1;
  private listeners = new Set<FrameListener>();
  /** Counters for checking smoothness. */
  stats = { drawn: 0, late: 0, frame: -1, exact: true };

  attach(canvas: HTMLCanvasElement): () => void {
    this.renderer = new PreviewRenderer(canvas);
    this.dirty = true;
    void loadFonts();
    const unsubscribeTransport = transport.subscribe(() => this.invalidate());
    const unsubscribeStore = useStore.subscribe((s, prev) => {
      if (s.data !== prev.data || s.media !== prev.media) {
        audioEngine.update(s.data);
        transport.clampToProject();
        this.invalidate();
      }
      if (s.projectId !== prev.projectId) {
        transport.pause();
        transport.markIn = transport.markOut = null;
        transport.seek(0);
      }
      if (s.editingTitle !== prev.editingTitle) this.invalidate();
    });
    audioEngine.update(get().data);
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      this.draw();
    };
    this.raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(this.raf);
      unsubscribeTransport();
      unsubscribeStore();
      this.renderer?.dispose();
      this.renderer = null;
    };
  }

  resize(width: number, height: number): void {
    this.renderer?.resize(width, height);
    this.invalidate();
  }

  invalidate(): void {
    this.dirty = true;
  }

  /** Listeners run whenever the shown time changes (playhead, timecode). */
  onTime(listener: FrameListener): () => void {
    this.listeners.add(listener);
    listener(transport.now());
    return () => this.listeners.delete(listener);
  }

  private draw(): void {
    transport.tick();
    const data = get().data;
    const time = transport.now();
    if (time !== this.lastTime) {
      this.lastTime = time;
      for (const l of this.listeners) l(time);
    }
    if (!data || !this.renderer) return;
    const frame = transport.frame();
    if (!this.dirty && frame === this.lastFrame) return;
    const skipped = transport.playing && this.lastFrame >= 0 ? Math.max(0, frame - this.lastFrame - 1) : 0;
    this.dirty = false;
    this.lastFrame = frame;
    try {
      const exact = this.renderer.render(data, frame);
      this.stats = { drawn: this.stats.drawn + 1, late: this.stats.late + skipped, frame, exact };
    } catch (err) {
      console.error('preview:', err);
    }
    if (transport.playing) this.renderer.prefetch(data, frame / data.fps, 1.5);
    else if (transport.skim === null) this.renderer.prefetch(data, frame / data.fps, 0.5);
  }
}

export const playback = new Playback();
