// The playback engine behind the preview: transport, clock and drawing. Plans come from
// shared/plan.ts, pictures from sources.ts, sound from the audio engine and the drawing
// is done by the WebGL compositor.
import { buildFramePlan } from '../../../shared/plan.ts';
import type { FramePlan, MediaLayer } from '../../../shared/plan.ts';
import { frameAt, frameCount, projectDuration } from '../../../shared/timeline.ts';
import type { MediaItem, ProjectData } from '../../../shared/types.ts';
import { AudioEngine } from './audio/engine.ts';
import { Clock } from './clock.ts';
import { fontState, loadFonts, onFontLoaded, wantFont } from './fonts.ts';
import { sharpPictures } from './fullres.ts';
import type { SharpPictures } from './fullres.ts';
import { GlCompositor } from './gl/compositor.ts';
import { Library } from './library.ts';
import { itemSpeeds, planNeeds, upcomingNeeds } from './needs.ts';
import type { Need } from './needs.ts';
import { SourcePool } from './sources.ts';
import { Surface } from './surface.ts';
import type { Player, PlayerState } from './types.ts';
import { liveFrames } from './videoReader.ts';

/** a paused picture that takes longer than this is drawn with what there is */
const PATIENCE_MS = 180;

type Loop = { start: number; end: number; toEnd: boolean };

class PreviewPlayer implements Player {
  private surface: Surface | null = null;
  private compositor: GlCompositor | null = null;
  private compositors = new Map<HTMLCanvasElement, GlCompositor>();
  private library = new Library();
  private pool: SourcePool;
  private audio: AudioEngine | null = null;
  private measure: CanvasRenderingContext2D | null = null;

  private project: ProjectData | null = null;
  private media: Record<string, MediaItem> = {};
  private speeds = new Map<string, number>();
  private duration = 0;
  private frames = 0;
  /** rises whenever the same time could now look different */
  private version = 0;

  private state: PlayerState = { playing: false, time: 0, rate: 1, buffering: false };
  private listeners = new Set<(state: PlayerState) => void>();
  private frameListeners = new Set<(plan: FramePlan) => void>();
  private loop: Loop | null = null;
  private quality = 1080;
  private volume = 1;

  private plan: FramePlan | null = null;
  /** what is on the canvas, and whether every picture in it was the exact one */
  private drawn = '';
  private complete = false;
  /** the paused position being decoded; newer positions wait for it briefly */
  private inflight: { n: number; since: number } | null = null;
  private queued = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private sweepTimer: ReturnType<typeof setTimeout> | null = null;

  private clock: Clock | null = null;
  /** changes whenever playback starts, stops or jumps; stale callbacks compare it */
  private session = 0;
  private holdSince = 0;
  private lateSince = 0;
  private raf = 0;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private scrubTimer: ReturnType<typeof setTimeout> | null = null;
  private lastScrub = -1e9;

  private snapshots: Promise<unknown> = Promise.resolve();
  private offscreen: { canvas: OffscreenCanvas; compositor: GlCompositor } | null = null;
  private destroyed = false;
  private stopFonts: () => void;

  constructor() {
    this.pool = new SourcePool(this.library, () => this.requestDraw());
    this.stopFonts = onFontLoaded(() => {
      this.version++;
      this.requestDraw();
    });
    void loadFonts();
  }

  // ------------------------------------------------------------------ setup

  attach(canvas: HTMLCanvasElement | null): void {
    if (this.destroyed || canvas === (this.surface?.canvas ?? null)) return;
    this.surface?.dispose();
    this.surface = null;
    this.compositor = null;
    this.drawn = '';
    if (!canvas) return;
    this.surface = new Surface(canvas, () => this.requestDraw());
    let compositor = this.compositors.get(canvas);
    if (!compositor) {
      // canvases that left the page need no compositor any more
      for (const [old, c] of this.compositors) {
        if (!old.isConnected) {
          c.dispose();
          this.compositors.delete(old);
        }
      }
      try {
        // it restores a lost WebGL context by itself
        compositor = new GlCompositor(canvas);
        this.compositors.set(canvas, compositor);
      } catch (e) {
        console.error('the preview needs WebGL 2', e);
      }
    }
    this.compositor = compositor ?? null;
    this.requestDraw();
  }

  setProject(project: ProjectData | null, media: Record<string, MediaItem>): void {
    if (this.destroyed || (project === this.project && media === this.media)) return;
    if (media !== this.media) this.library.setMedia(media);
    this.project = project;
    this.media = media;
    this.duration = project ? projectDuration(project) : 0;
    this.frames = project ? frameCount(project) : 0;
    this.speeds = project ? itemSpeeds(project) : new Map();
    for (const t of project?.titles ?? []) wantFont(t.font);
    wantFont(project?.captionStyle?.font);
    this.version++;
    this.ensureAudio()?.setProject(project, media);
    if (!project) {
      this.halt();
      this.emit({ playing: false, time: 0, buffering: false });
      this.clear();
      return;
    }
    if (this.state.playing && this.duration <= 0) this.finish(0);
    this.requestDraw();
  }

  private ensureAudio(): AudioEngine | null {
    if (!this.audio && this.project && typeof AudioContext !== 'undefined') {
      try {
        this.audio = new AudioEngine();
        this.audio.setVolume(this.volume);
      } catch (e) {
        console.warn('no sound in the preview', e);
      }
    }
    return this.audio;
  }

  // ------------------------------------------------------------------ transport

  seek(time: number): void {
    if (this.destroyed || !Number.isFinite(time)) return;
    const t = Math.max(0, time);
    if (this.state.playing) {
      // jump and carry on; the sound restarts once the pointer rests
      this.session++;
      this.audio?.stop();
      this.clock = new Clock(t, this.state.rate, () => 0);
      this.drawn = '';
      this.emit({ time: t });
      if (this.resumeTimer) clearTimeout(this.resumeTimer);
      this.resumeTimer = setTimeout(() => {
        this.resumeTimer = null;
        if (this.state.playing) this.startTransport(t);
      }, 70);
      return;
    }
    if (t === this.state.time) return;
    const moved = this.project && this.renderFrame(t) !== this.renderFrame(this.state.time);
    this.emit({ time: t });
    if (moved) this.scrubSound();
    this.requestDraw();
  }

  private scrubSound() {
    if (!this.audio) return;
    if (this.scrubTimer) clearTimeout(this.scrubTimer);
    const go = () => {
      this.scrubTimer = null;
      this.lastScrub = performance.now();
      this.audio?.scrub(this.state.time);
    };
    const wait = 70 - (performance.now() - this.lastScrub);
    if (wait <= 0) go();
    else this.scrubTimer = setTimeout(go, wait);
  }

  play(): void {
    if (this.destroyed || this.state.playing || !this.project || this.duration <= 0) return;
    if (this.scrubTimer) clearTimeout(this.scrubTimer);
    const { a, b } = this.range();
    const half = 0.5 / this.project.fps;
    let t = this.state.time;
    if (this.state.rate > 0) {
      if (t >= b - half) t = a;
    } else if (t <= a + half || t > b + half) t = b;
    this.inflight = null;
    this.emit({ playing: true, time: t, buffering: true });
    this.startTransport(t);
  }

  pause(): void {
    if (!this.state.playing || !this.project) return;
    const t = Math.max(0, Math.min(this.duration, this.clock?.read(performance.now()) ?? this.state.time));
    // stay on the picture that is showing
    this.finish(t >= this.duration - 1e-6 ? this.duration : this.renderFrame(t) / this.project.fps);
  }

  toggle(): void {
    if (this.state.playing) this.pause();
    else this.play();
  }

  setRate(rate: number): void {
    if (!Number.isFinite(rate)) return;
    if (rate === 0) return this.pause();
    const next = Math.sign(rate) * Math.min(16, Math.max(0.1, Math.abs(rate)));
    if (next === this.state.rate) return;
    if (!this.state.playing) return this.emit({ rate: next });
    const t = this.clock?.read(performance.now()) ?? this.state.time;
    this.session++;
    this.audio?.stop();
    this.emit({ rate: next });
    this.startTransport(t);
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
    this.audio?.setVolume(this.volume);
  }

  setLoop(range: { start: number; end: number } | null): void {
    this.loop = range && range.end - range.start > 1e-3
      // an end at the end of the film stays there when the film gets longer or shorter
      ? { start: Math.max(0, range.start), end: range.end, toEnd: this.duration > 0 && range.end >= this.duration - 1e-3 }
      : null;
  }

  setQuality(maxHeight: number): void {
    if (!(maxHeight > 0) || maxHeight === this.quality) return;
    this.quality = maxHeight;
    this.requestDraw();
  }

  /** the part of the timeline that plays */
  private range(): { a: number; b: number; looping: boolean } {
    const l = this.loop;
    if (l && l.start < this.duration - 1e-3) {
      return { a: l.start, b: l.toEnd ? this.duration : Math.min(l.end, this.duration), looping: true };
    }
    return { a: 0, b: this.duration, looping: false };
  }

  private startTransport(t: number) {
    const session = ++this.session;
    const rate = this.state.rate;
    this.clock = new Clock(t, rate, () => this.audio?.position() ?? NaN);
    this.holdSince = performance.now();
    this.lateSince = 0;
    this.drawn = '';
    this.startLoop();
    // draw and decode the first picture, then let time run
    this.advance(performance.now());
    if (session === this.session && this.pictureReady()) this.startClock(session, t);
  }

  private pictureReady(): boolean {
    return !this.surface || this.complete;
  }

  private startClock(session: number, t: number) {
    const clock = this.clock;
    if (session !== this.session || !clock || clock.mode !== 'hold' || this.holdSince < 0) return;
    this.holdSince = -1;
    const run = (mode: 'wall' | 'audio') => {
      if (session !== this.session) return;
      clock.start(mode, performance.now());
      this.emit({ buffering: false });
    };
    const audio = this.ensureAudio();
    if (this.state.rate < 0 || !audio) return run('wall');
    // never leave the picture frozen when sound cannot start
    const fallback = setTimeout(() => clock.mode === 'hold' && run('wall'), 1500);
    audio.play(t, this.state.rate).then(
      () => {
        clearTimeout(fallback);
        if (session === this.session) run('audio');
        else if (!this.state.playing) audio.stop();
      },
      (e) => {
        clearTimeout(fallback);
        console.warn('sound did not start', e);
        run('wall');
      },
    );
  }

  private startLoop() {
    if (this.raf) return;
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      this.lastTick = performance.now();
      this.advance(this.lastTick);
    };
    this.raf = requestAnimationFrame(tick);
    // animation frames stop in a hidden tab; the end of the film must still be noticed
    this.watchdog = setInterval(() => {
      if (performance.now() - this.lastTick > 200) this.advance(performance.now());
    }, 250);
  }

  private stopLoop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
  }

  private advance(now: number) {
    const clock = this.clock;
    if (!this.state.playing || !clock || !this.project) return;
    const fps = this.project.fps;
    const rate = this.state.rate;
    const t = clock.read(now);
    const { a, b, looping } = this.range();
    if (clock.mode !== 'hold') {
      // the sound may stop a few milliseconds short of the end
      const ended = rate > 0 ? t >= b - 0.002 || (clock.waiting && t >= b - 0.1) : t <= a + 0.002;
      if (ended) {
        if (!looping) return this.finish(rate > 0 ? b : a);
        this.session++;
        this.audio?.stop();
        return this.startTransport(rate > 0 ? a : b - 1 / fps);
      }
    }
    const n = this.renderFrame(t);
    const time = clock.mode === 'hold' ? t : Math.min(this.duration, n / fps);
    if (time !== this.state.time) this.emit({ time });
    this.renderPlaying(n, now);
    if (clock.waiting) this.emit({ buffering: true });
    if (clock.mode === 'hold' && this.holdSince >= 0 && !this.resumeTimer && (this.pictureReady() || now - this.holdSince > 700)) {
      this.startClock(this.session, t);
    }
  }

  private finish(time: number) {
    this.halt();
    this.emit({ playing: false, time, buffering: false, rate: this.state.rate < 0 ? 1 : this.state.rate });
    this.drawn = '';
    this.requestDraw();
  }

  private halt() {
    this.session++;
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    this.stopLoop();
    this.audio?.stop();
    this.clock = null;
    this.inflight = null;
  }

  // ------------------------------------------------------------------ drawing

  /** the output frame shown at time t: the very end of the film keeps the last one */
  private renderFrame(t: number): number {
    const fps = this.project!.fps;
    const n = frameAt(t, fps);
    return this.frames > 0 && n >= this.frames && t <= this.duration + 0.5 / fps ? this.frames - 1 : n;
  }

  private outputSize(): [number, number] {
    const p = this.project!;
    let scale = Math.min(1, this.quality / p.height);
    const box = this.surface?.size();
    if (box) scale = Math.min(scale, box.width / p.width, box.height / p.height);
    let width = p.width * scale, height = p.height * scale;
    // a box laid out in whole pixels: fill it exactly, or the browser resamples the picture
    if (box && Math.abs(width - box.width) <= 2 && Math.abs(height - box.height) <= 2) {
      width = box.width;
      height = box.height;
    }
    return [Math.max(16, Math.round(width)), Math.max(16, Math.round(height))];
  }

  private build(project: ProjectData, media: Record<string, MediaItem>, n: number, width: number, height: number): FramePlan {
    this.measure ??= document.createElement('canvas').getContext('2d')!;
    const plan = buildFramePlan(project, media, n / project.fps, width, height, this.measure);
    // text drawn before its font had arrived must not be reused from a cache
    for (const layer of plan.layers) {
      if (layer.kind === 'raster') layer.raster = { ...layer.raster, key: `${layer.raster.key}#${fontState.generation}` };
    }
    return plan;
  }

  private draw(plan: FramePlan, sig: string, complete: boolean) {
    try {
      this.compositor!.render(plan, this.pool);
    } catch (e) {
      console.error('the preview could not be drawn', e);
      return;
    }
    this.plan = plan;
    this.drawn = sig;
    this.complete = complete;
    for (const listener of this.frameListeners) listener(plan);
  }

  private clear() {
    this.drawn = '';
    this.plan = null;
    this.inflight = null;
    const canvas = this.surface?.canvas;
    if (!canvas || !this.compositor) return;
    const empty = { fill: '#000000', layers: [], dim: 1 };
    this.compositor.render({ width: canvas.width, height: canvas.height, time: 0, frame: 0, base: empty, transition: null, layers: [] }, this.pool);
  }

  /** paused: redraw as soon as the current task is done */
  private requestDraw() {
    if (this.queued || this.destroyed || this.state.playing) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.drawStill();
    });
  }

  private drawStill() {
    const project = this.project;
    if (this.destroyed || this.state.playing || !project || !this.compositor) return;
    const now = performance.now();
    const wanted = this.renderFrame(this.state.time);
    const [width, height] = this.outputSize();
    // Rapid seeks: finish the position being decoded before going on to the newest one,
    // so the picture keeps moving. A newest one that is already decoded goes first.
    if (this.inflight && this.inflight.n !== wanted) {
      const newest = planNeeds(this.build(project, this.media, wanted, width, height), this.speeds);
      if (now - this.inflight.since > PATIENCE_MS || newest.every((n) => this.pool.cached(n))) this.inflight = null;
    }
    this.inflight ??= { n: wanted, since: now };
    const { n, since } = this.inflight;
    const plan = this.build(project, this.media, n, width, height);
    const needs = planNeeds(plan, this.speeds);
    this.pool.update(needs, [], 'still', 1);
    const sig = `${this.version}:${n}:${width}:${height}`;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (needs.every((need) => this.pool.ready(need))) {
      if (sig !== this.drawn || !this.complete) this.draw(plan, sig, true);
      this.inflight = null;
      this.emit({ buffering: false });
      if (n !== wanted) this.requestDraw();
      else this.prepareWhenIdle(needs);
    } else if (now - since >= PATIENCE_MS) {
      this.draw(plan, sig, false);
      this.emit({ buffering: true });
      // images that failed or a proxy that appears later are retried
      this.retryTimer = setTimeout(() => this.requestDraw(), 700);
    } else {
      this.retryTimer = setTimeout(() => this.requestDraw(), PATIENCE_MS - (now - since) + 1);
    }
  }

  /** once the pointer rests, decode what playing from here will show next */
  private prepareWhenIdle(needs: Need[]) {
    if (this.sweepTimer) clearTimeout(this.sweepTimer);
    this.sweepTimer = setTimeout(() => {
      this.sweepTimer = null;
      if (!this.destroyed && !this.state.playing) this.pool.sweep();
    }, 3000);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.destroyed || this.state.playing || !this.project || !this.surface) return;
      const soon = upcomingNeeds(this.project, this.media, this.state.time, 1, false);
      if (soon.length) this.pool.update(needs, soon, 'still', 1);
    }, 120);
  }

  private renderPlaying(n: number, now: number) {
    const project = this.project!;
    if (!this.compositor) return;
    const [width, height] = this.outputSize();
    const sig = `${this.version}:${n}:${width}:${height}`;
    if (sig === this.drawn && this.complete) return;
    const rate = this.state.rate;
    const plan = this.build(project, this.media, n, width, height);
    const needs = planNeeds(plan, this.speeds);
    const t = n / project.fps;
    const horizon = 1.5 * Math.abs(rate);
    let soon = upcomingNeeds(project, this.media, t, horizon, rate < 0);
    const { a, b, looping } = this.range();
    if (looping && (rate > 0 ? b - t : t - a) < horizon) {
      const restart = rate > 0 ? this.renderFrame(a) : this.renderFrame(b - 1 / project.fps);
      soon = [...planNeeds(this.build(project, this.media, restart, width, height), this.speeds), ...soon];
    }
    this.pool.update(needs, soon, rate > 0 ? 'forward' : 'reverse', Math.abs(rate));
    if (needs.every((need) => this.pool.ready(need))) {
      this.draw(plan, sig, true);
      this.lateSince = 0;
      if (this.clock?.mode !== 'hold' && !this.clock?.waiting) this.emit({ buffering: false });
      return;
    }
    // drop frames rather than fall behind: show the closest picture there is
    // before the clock runs there is nothing to keep up with: wait for the exact picture
    this.lateSince ||= now;
    const slack = Math.max(12, Math.round(8 * Math.abs(rate)));
    const running = this.clock?.mode !== 'hold';
    if ((running && needs.every((need) => this.pool.available(need, slack))) || now - this.lateSince > 150) this.draw(plan, sig, false);
    if (now - this.lateSince > 500) this.emit({ buffering: true });
  }

  // ------------------------------------------------------------------ queries

  subscribe(listener: (state: PlayerState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(patch: Partial<PlayerState>) {
    const next = { ...this.state, ...patch };
    if (next.playing === this.state.playing && next.time === this.state.time && next.rate === this.state.rate && next.buffering === this.state.buffering) return;
    this.state = next;
    for (const listener of this.listeners) listener(next);
  }

  getState(): PlayerState {
    return this.state;
  }

  getPlan(): FramePlan | null {
    return this.plan;
  }

  onFrame(listener: (plan: FramePlan) => void): () => void {
    this.frameListeners.add(listener);
    return () => this.frameListeners.delete(listener);
  }

  getLevels(): { l: number; r: number } {
    const audible = this.state.playing || performance.now() - this.lastScrub < 250;
    return audible && this.audio ? this.audio.getLevels() : { l: 0, r: 0 };
  }

  /** counters for tests and diagnostics */
  stats() {
    return { ...this.pool.stats(), liveFrames: liveFrames.count, clock: this.clock?.mode ?? null };
  }

  snapshot(time?: number, maxHeight?: number): Promise<Blob | null> {
    const at = time ?? this.state.time;
    const job = this.snapshots.then(() => this.takeSnapshot(at, maxHeight));
    this.snapshots = job.catch(() => null);
    return job;
  }

  private async takeSnapshot(time: number, maxHeight?: number): Promise<Blob | null> {
    await loadFonts();
    const { project, media } = this;
    if (!project || this.destroyed) return null;
    const height = Math.max(16, Math.round(Math.min(project.height, maxHeight && maxHeight > 0 ? maxHeight : project.height)));
    const width = Math.max(16, Math.round((project.width * height) / project.height));
    const plan = this.build(project, media, this.renderFrame(Math.max(0, time)), width, height);
    const needs = planNeeds(plan, itemSpeeds(project));
    const pool = new SourcePool(this.library, () => queueMicrotask(check));
    let done = () => {};
    let sharp: SharpPictures | null = null;
    const check = () => {
      pool.update(needs, [], 'still', 1);
      if (needs.every((n) => pool.ready(n))) done();
    };
    try {
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 8000);
        const poll = setInterval(() => check(), 200);
        done = () => {
          clearTimeout(timeout);
          clearInterval(poll);
          done = () => {};
          resolve();
        };
        check();
      });
      if (this.destroyed) return null;
      // larger than the proxy: take what the original can give
      const originals = await sharpPictures(needs, media, Math.max(width, height), (need) =>
        pool.get({ itemId: need.key, mediaId: need.mediaId, mediaType: need.mediaType, frameIndex: need.frame } as MediaLayer));
      sharp = originals;
      if (this.destroyed) return null;
      if (!this.offscreen) {
        const canvas = new OffscreenCanvas(width, height);
        this.offscreen = { canvas, compositor: new GlCompositor(canvas) };
      }
      this.offscreen.compositor.render(plan, { get: (layer) => originals.get(layer.itemId) ?? pool.get(layer) });
      return await this.offscreen.canvas.convertToBlob({ type: 'image/png' });
    } finally {
      (sharp as SharpPictures | null)?.close();
      pool.destroy();
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.halt();
    this.destroyed = true;
    for (const timer of [this.retryTimer, this.idleTimer, this.sweepTimer, this.scrubTimer]) if (timer) clearTimeout(timer);
    this.stopFonts();
    this.surface?.dispose();
    this.surface = null;
    for (const c of this.compositors.values()) c.dispose();
    this.compositors.clear();
    this.compositor = null;
    this.offscreen?.compositor.dispose();
    this.offscreen = null;
    this.pool.destroy();
    this.library.dispose();
    this.audio?.dispose();
    this.audio = null;
    this.listeners.clear();
    this.frameListeners.clear();
  }
}

export function createPlayer(): Player {
  return new PreviewPlayer();
}
