/** Draws the preview and runs playback. */
import { planScene, mediaLayersOf, type Layer, type MediaLayer } from '../../../shared/scene.ts';
import { renderScene, type Drawable } from '../../../shared/render.ts';
import { endOf, projectDuration, sourceTime, speedOf, transitionSpans } from '../../../shared/timeline.ts';
import type { Project } from '../../../shared/types.ts';
import { store, transport, lookup, seek } from '../store/editor.ts';
import { browserEnv } from './env.ts';
import { FrameReader } from './video.ts';
import { AudioEngine } from './audio.ts';
import { loadFonts, onAssets, pictureOf } from './assets.ts';

export const audio = new AudioEngine();

class Player {
  private canvas: HTMLCanvasElement | null = null;
  private readers = new Map<string, FrameReader>();
  private env = browserEnv((layer) => this.drawable(layer));
  private raf = 0;
  private drawing = false;
  private again = false;
  private lastFrame = -1;
  private lastProject: Project | null = null;
  private dirty = true;
  private queued = false;
  /** Listeners redraw overlays after each preview frame. */
  onDraw = new Set<() => void>();
  droppedFrames = 0;

  constructor() {
    store.subscribe(() => this.stateChanged());
    transport.subscribe(() => { if (!store.state.playing) this.invalidate(); });
    onAssets(() => this.invalidate());
    void loadFonts().then(() => this.invalidate());
  }

  attach(canvas: HTMLCanvasElement | null): void {
    this.canvas = canvas;
    this.invalidate();
  }

  private stateChanged(): void {
    const { project, playing } = store.state;
    if (project !== this.lastProject) {
      this.lastProject = project;
      if (project) audio.setProject(project, lookup);
      this.invalidate();
    }
    if (playing && !audio.playing && !this.starting) void this.startPlayback();
    else if (!playing && (audio.playing || this.starting)) this.stopPlayback();
  }

  invalidate(): void {
    this.dirty = true;
    if (store.state.playing || this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; void this.drawPaused(); });
  }

  private reader(layer: MediaLayer): FrameReader {
    const key = `${layer.key}:${layer.item.mediaId}`;
    let r = this.readers.get(key);
    if (!r) {
      r = new FrameReader(layer.item.mediaId, () => { if (!store.state.playing && this.waiting) this.invalidate(); });
      this.readers.set(key, r);
    }
    r.lastUsed = performance.now();
    return r;
  }

  private waiting = false;

  private drawable(layer: MediaLayer): Drawable | null {
    const media = store.state.media[layer.item.mediaId];
    if (!media) return null;
    if (media.type === 'image') {
      const image = pictureOf(media);
      return image ? { image, width: image.width, height: image.height } : null;
    }
    const image = this.reader(layer).get(layer.srcTime);
    return image ? { image, width: image.width, height: image.height } : null;
  }

  private wantFrames(layers: Layer[]): Array<Promise<void>> {
    const out: Array<Promise<void>> = [];
    for (const layer of mediaLayersOf(layers)) {
      const media = store.state.media[layer.item.mediaId];
      if (media?.type !== 'video' || media.status !== 'ready') continue;
      const reader = this.reader(layer);
      reader.want(layer.srcTime, layer.item.reverse);
      if (!reader.has(layer.srcTime)) out.push(reader.ready(layer.srcTime, layer.item.reverse));
    }
    return out;
  }

  /** Size the canvas to what is visible, never larger than the project. */
  private resize(project: Project): CanvasRenderingContext2D | null {
    const canvas = this.canvas;
    if (!canvas) return null;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const boxW = canvas.clientWidth * dpr;
    const boxH = canvas.clientHeight * dpr;
    const k = Math.min(1, 1600 / Math.max(project.width, project.height), Math.max(boxW / project.width, boxH / project.height) || 1);
    const w = Math.max(16, Math.round(project.width * k));
    const h = Math.max(16, Math.round(project.height * k));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return canvas.getContext('2d', { alpha: false });
  }

  private paint(project: Project, layers: Layer[]): void {
    const ctx = this.resize(project);
    if (!ctx) return;
    renderScene(ctx, project, ctx.canvas.width, ctx.canvas.height, layers, this.env);
    for (const l of this.onDraw) l();
  }

  /** What is shown when not playing: the exact frame at the playhead (or under the mouse). */
  private async drawPaused(): Promise<void> {
    if (this.drawing) { this.again = true; return; }
    this.drawing = true;
    try {
      do {
        this.again = false;
        const project = store.state.project;
        if (!project || store.state.playing) break;
        const total = projectDuration(project);
        const time = transport.skim ?? transport.time;
        // At the very end, keep showing the last frame.
        const n = Math.min(Math.round(time * project.fps), Math.max(0, Math.ceil(total * project.fps - 1e-4) - 1));
        const layers = planScene(project, lookup, n / project.fps);
        const waits = this.wantFrames(layers);
        this.waiting = waits.length > 0;
        if (waits.length) await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 120))]);
        if (store.state.playing) break;
        this.paint(project, layers);
        this.waiting = mediaLayersOf(layers).some((l) => {
          const m = store.state.media[l.item.mediaId];
          return m?.type === 'video' && !this.reader(l).has(l.srcTime);
        });
        this.release();
      } while (this.again);
      this.dirty = false;
    } finally {
      this.drawing = false;
    }
  }

  private release(): void {
    if (this.readers.size <= 5) return;
    const old = [...this.readers].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [key, r] of old.slice(0, this.readers.size - 5)) {
      if (performance.now() - r.lastUsed < 500) continue;
      r.close();
      this.readers.delete(key);
    }
  }

  private starting = false;

  private async startPlayback(): Promise<void> {
    const project = store.state.project;
    if (!project) return;
    this.starting = true;
    const total = projectDuration(project);
    const { loop, rangeIn, rangeOut } = store.state;
    if (total <= 0) { this.starting = false; store.set({ playing: false }); return; }
    if (transport.time >= total - 1 / project.fps) transport.set(loop && rangeIn !== null ? rangeIn : 0);
    else if (loop && rangeIn !== null && rangeOut !== null && (transport.time < rangeIn || transport.time >= rangeOut - 1 / project.fps)) transport.set(rangeIn);
    transport.setSkim(null);
    await audio.unlock();
    audio.setProject(project, lookup);
    // Have the first pictures and sound ready so that both start together.
    const t = transport.time;
    const waits = this.wantFrames(planScene(project, lookup, t));
    const soundReady = (async () => {
      for (let i = 0; i < 40 && !audio.prefetch(t, t + 1); i++) await new Promise((r) => setTimeout(r, 25));
    })();
    await Promise.race([Promise.all([...waits, soundReady]), new Promise((r) => setTimeout(r, 1200))]);
    this.starting = false;
    if (!store.state.playing) return;
    audio.start(transport.time);
    this.lastFrame = -1;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
  }

  private stopPlayback(): void {
    cancelAnimationFrame(this.raf);
    this.starting = false;
    const project = store.state.project;
    if (audio.playing && project) {
      audio.stop();
      transport.set(Math.round(transport.time * project.fps) / project.fps);
    }
    this.invalidate();
  }

  private tick = (): void => {
    if (!store.state.playing) return;
    this.raf = requestAnimationFrame(this.tick);
    const project = store.state.project!;
    const total = projectDuration(project);
    const { loop, rangeIn, rangeOut } = store.state;
    const end = loop && rangeIn !== null && rangeOut !== null ? Math.min(total, rangeOut) : total;
    let time = audio.time();
    if (time >= end - 1e-4) {
      if (loop) {
        time = rangeIn ?? 0;
        audio.start(time);
        this.lastFrame = -1;
      } else {
        store.set({ playing: false });
        seek(total);
        return;
      }
    }
    audio.tick();
    transport.set(time);
    const n = Math.floor(time * project.fps + 1e-6);
    if (n === this.lastFrame && !this.dirty) return;
    if (this.lastFrame >= 0 && n > this.lastFrame + 1) this.droppedFrames += n - this.lastFrame - 1;
    this.lastFrame = n;
    this.dirty = false;
    const t = n / project.fps;
    const layers = planScene(project, lookup, t);
    this.wantFrames(layers);
    this.paint(project, layers);
    this.prewarm(project, t);
    this.release();
  };

  /** Start decoding clips shortly before the playhead reaches them. */
  private prewarm(project: Project, t: number): void {
    const soon = t + 1;
    const spans = transitionSpans(project);
    const items = [...project.clips.map((c) => ['c', c] as const), ...(project.overlays ?? []).map((o) => ['o', o] as const)];
    for (const [kind, item] of items) {
      const span = kind === 'c' ? spans.find((s) => s.b === item) : undefined;
      const begins = span ? span.from : item.start;
      if (begins <= t || begins > soon || endOf(item) <= soon - 1) continue;
      const media = store.state.media[item.mediaId];
      if (media?.type !== 'video') { if (media) pictureOf(media); continue; }
      const key = `${kind}:${item.id}:${item.mediaId}`;
      let r = this.readers.get(key);
      if (!r) { r = new FrameReader(item.mediaId, () => {}); this.readers.set(key, r); }
      r.lastUsed = performance.now();
      const src = Math.max(0, item.reverse ? sourceTime(item, begins, project.fps) : item.in + (begins - item.start) * speedOf(item));
      r.want(src, item.reverse);
    }
  }

  toggle(): void {
    store.set({ playing: !store.state.playing });
  }

  pause(): void {
    if (store.state.playing) store.set({ playing: false });
  }
}

export const player = new Player();
