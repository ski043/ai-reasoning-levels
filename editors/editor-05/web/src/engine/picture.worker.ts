import CanvasKitInit from 'canvaskit-wasm';
import wasmUrl from 'canvaskit-wasm/bin/canvaskit.wasm?url';
import type { MediaItem, Project } from '../../../shared/model/types.ts';
import { WebGlGpu } from '../../../shared/gpu/webgl.ts';
import { Compositor, type LayerBox, type RenderOptions } from '../../../shared/render/compositor.ts';
import type { Box } from '../../../shared/render/geometry.ts';
import { planFrame, shotsOf, type FramePlan, type Shot } from '../../../shared/render/plan.ts';
import { COPY } from '../../../shared/render/shaders/core.ts';
import { Steadier } from '../../../shared/render/steady.ts';
import { TextEngine } from '../../../shared/text/engine.ts';
import { clipAtFrame, compileProject, type CompiledProject, type PlacedClip } from '../../../shared/timeline/compile.ts';
import { camerasOf, runningIn, seenBy } from '../../../shared/timeline/takes.ts';
import { pickTier } from './cursor.ts';
import { pictureTime, SAMPLES, type Clock, type FromPicture, type Quality, type Scene, type Tiles, type ToPicture } from './protocol.ts';
import { samplePicture } from './samples.ts';
import { isPassing, Sources } from './sources.ts';

/** Draws the preview, away from the page, so the editor stays quick meanwhile. */

const post = (message: FromPicture, transfer: Transferable[] = []): void => (self as unknown as Worker).postMessage(message, transfer);

const nextTick: (go: () => void) => void = typeof requestAnimationFrame === 'function' ? (go) => requestAnimationFrame(go) : (go) => setTimeout(go, 15);

/** Steps the preview takes when the computer cannot keep up: size of the picture, and preview video. */
const LEVELS = [
  { scale: 1, tier: 'hi' }, { scale: 0.75, tier: 'hi' }, { scale: 0.6, tier: 'lo' }, { scale: 0.45, tier: 'lo' }, { scale: 0.33, tier: 'lo' },
] as const;

/** Milliseconds after which the playhead rests. */
const RESTS = 220;

/** All cameras of one part of a scene, drawn into the corner of the screen before they are copied to their own place. */
interface Wall {
  compiled: CompiledProject;
  columns: number;
  cameras: { id: string; from: number; to: number }[];
}
/** Pictures of the other cameras that are prepared in advance. */
const AHEAD_BESIDE = 5;
/** So many cameras are only decoded in small while playing. */
const MANY_CAMERAS = 5;

/** A picture that somebody waits for. */
type Job = Extract<ToPicture, { type: 'still' }> & { since?: number; coarse?: Shot[] };

class Stage {
  private canvas: OffscreenCanvas;
  private gpu: WebGlGpu;
  private compositor: Compositor;
  private sources: Sources;
  private media = new Map<string, MediaItem>(SAMPLES.map((m) => [m.id, m]));
  private project: Project | null = null;
  private compiled: CompiledProject | null = null;
  private plans = new Map<number, FramePlan>();
  private clock: Clock = { playing: false, rate: 1, at: 0, wall: 0 };
  private view = { width: 640, height: 360 };
  private quality: Quality = 'auto';
  private options: RenderOptions = {};
  private scheduled = false;
  /** Something changed, so the same picture has to be drawn again. */
  private dirty = true;
  private shown = -1;
  private shownExact = false;
  /** Clips in that picture that have more details than their preview copies show. */
  private coarse: Shot[] = [];
  /** When the current picture was asked for, and since when the exact pictures are late. */
  private askedFor = -1;
  private askedAt = 0;
  private lateSince = 0;
  /** Where the playhead was in the last moments. */
  private trail: { frame: number; at: number }[] = [];
  private primed = true;
  private late = 0;
  private stalled = false;
  private slow: boolean;
  private level = 0;
  private drawn = 0;
  private dropped = 0;
  private windowStart = 0;
  private lastPlayed = -1;
  private smooth = 0;
  private scenes = new Map<number, Scene>();
  private jobs: Job[] = [];
  private strip: OffscreenCanvasRenderingContext2D;
  private tiles: Tiles | null = null;
  private walls = new Map<string, Wall>();
  private tilesExact = true;
  private tilesAt = 0;
  private text: TextEngine;
  private motions = new Map<string, Float32Array>();
  private steadier = new Steadier((id, piece) => this.motions.get(`${id}/${piece}`) ?? null);

  constructor(canvas: OffscreenCanvas, tiles: OffscreenCanvas, gpu: WebGlGpu, text: TextEngine, slow: boolean) {
    this.canvas = canvas;
    this.strip = tiles.getContext('2d')!;
    this.gpu = gpu;
    this.text = text;
    this.slow = slow;
    this.level = slow ? 2 : 0;
    this.compositor = new Compositor(gpu, text);
    const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
    this.sources = new Sources(gpu, (slow ? 160 : memory >= 8 ? 480 : 256) << 20, () => this.schedule());
    this.compositor.steady = (clip, frame) => this.steadier.at(clip.item, clip.media, frame);
    this.compositor.given = () => this.sources.given;
    this.sources.setSample('@a', samplePicture('a'));
    this.sources.setSample('@b', samplePicture('b'));
  }

  handle(message: ToPicture): void {
    switch (message.type) {
      case 'media':
        this.media = new Map([...SAMPLES, ...message.media].map((m) => [m.id, m]));
        this.sources.forget(new Set(this.media.keys()));
        this.recompile();
        break;
      case 'project':
        this.project = message.project;
        this.recompile();
        break;
      case 'view':
        this.view = { width: message.width, height: message.height };
        if (message.quality !== this.quality) { this.quality = message.quality; this.level = this.slow ? 2 : 0; }
        this.dirty = true;
        break;
      case 'clock':
        if (message.clock.playing !== this.clock.playing || message.clock.rate !== this.clock.rate) {
          this.windowStart = 0;
          this.lastPlayed = -1;
          this.late = 0;
          this.dirty = true;
        }
        this.clock = message.clock;
        this.primed = false;
        break;
      case 'options':
        this.options = message.options;
        this.dirty = true;
        break;
      case 'tiles':
        this.tiles = message.tiles;
        this.walls.clear();
        this.dirty = true;
        break;
      case 'motion':
        this.motions.set(`${message.id}/${message.piece}`, message.data);
        this.steadier.refresh();
        this.dirty = true;
        break;
      case 'scene':
        this.scenes.set(message.id, message.scene);
        break;
      case 'drop':
        this.scenes.delete(message.id);
        break;
      case 'still':
        this.jobs.push(message);
        break;
      case 'font':
        void this.text.ensure(message.font, message.text).then(() => { this.dirty = true; this.schedule(); });
        break;
    }
    this.schedule();
  }

  setTier(best: 'hi' | 'jpeg'): void {
    this.sources.best = best;
    this.schedule();
  }

  private recompile(): void {
    if (!this.project) return;
    this.compiled = compileProject(this.project, (id) => this.media.get(id));
    this.plans.clear();
    this.walls.clear();
    this.dirty = true;
  }

  private plan(frame: number): FramePlan {
    let plan = this.plans.get(frame);
    if (!plan) {
      if (this.plans.size > 600) this.plans.clear();
      this.plans.set(frame, (plan = planFrame(this.compiled!, frame)));
    }
    return plan;
  }

  schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    nextTick(() => {
      this.scheduled = false;
      try {
        if (this.gpu.gl.isContextLost()) return;
        if (this.tick()) this.schedule();
      } catch (error) {
        console.error(error);
        post({ type: 'failed', message: (error as Error).message });
      }
    });
  }

  /** Seconds the playhead was dragged over in the last moments. A jump is not a movement. */
  private movement(frame: number, now: number): number {
    const { trail } = this;
    if (trail.at(-1)?.frame !== frame) trail.push({ frame, at: now });
    while (now - trail[0].at > 150 && trail.length > 1) trail.shift();
    if (this.clock.playing || trail.length < 4 || now - trail.at(-1)!.at > 40) return 0;
    return Math.abs(frame - trail[0].frame) / this.compiled!.fps;
  }

  /** Returns true if it has to go on. */
  private tick(): boolean {
    const { compiled, clock, sources } = this;
    if (!compiled) return false;
    const now = performance.now();
    if (sources.sharper) { sources.sharper = false; this.dirty = true; }
    const last = Math.max(0, compiled.frames - 1);
    const at = (time: number) => Math.min(last, Math.max(0, Math.floor(time * compiled.fps + 1e-3)));
    const frame = at(pictureTime(clock));
    const direction = clock.playing && clock.rate < 0 ? -1 : 1;
    const speed = clock.playing ? Math.abs(clock.rate) : 1;
    const level = LEVELS[clock.playing || this.slow ? this.level : 0];

    // The pictures needed next, in the order they are shown.
    const moved = this.movement(frame, now);
    const ahead = clock.playing || !this.primed ? Math.max(6, Math.ceil(compiled.fps * 0.35 * Math.min(2, speed))) : this.shownExact && this.shown === frame ? 4 : 0;
    const stride = Math.max(1, Math.round((speed * compiled.fps) / 60));
    const near: Shot[][] = [];
    for (let k = 0; k <= ahead; k++) {
      const f = frame + k * stride * direction;
      if (f < 0 || f > last) break;
      near.push(shotsOf(this.plan(f)));
    }
    const later = (from: number, to: number): Shot[] => {
      const shots: Shot[] = [];
      for (let s = from; s <= to; s += 0.5) shots.push(...shotsOf(this.plan(at((frame + 0.5) / compiled.fps + s * direction * speed))));
      return shots;
    };
    const far = compiled.frames > 0 && !isPassing(moved) ? later(0.5, clock.playing || !this.primed ? 8 : 4) : [];
    // The other cameras of the scene are ready as well, so changing to one of them takes no time.
    const beside: Shot[][] = [];
    if (this.tiles && compiled.frames > 0 && !isPassing(moved)) {
      for (let k = 0; k <= Math.min(ahead, AHEAD_BESIDE); k++) beside.push(this.cameraShots(at((frame + 0.5 + k * stride * direction) / compiled.fps)));
      for (let s = 0.5; s <= (clock.playing || !this.primed ? 4 : 1); s += 0.5) far.push(...this.cameraShots(at((frame + 0.5) / compiled.fps + s * direction * speed)));
    }
    const small = (this.quality === 'fast' || (this.quality === 'auto' && (beside[0]?.length ?? 0) >= MANY_CAMERAS)) && clock.playing;
    const tier = this.quality === 'best' ? 'hi' : small ? 'lo' : level.tier;
    sources.prepare(near, far, tier, { playing: clock.playing, starting: !!clock.start && !this.primed, moved, beside });
    if (this.tiles && !this.tilesExact && !clock.playing && now - this.tilesAt > 60) this.dirty = true;

    if (!this.primed) {
      const enough = near.slice(0, Math.min(near.length, 6)).every((shots) => sources.isReady(shots));
      if (enough && (clock.start !== 'safe' || sources.isLoaded(later(0.5, 2)))) {
        this.primed = true;
        post({ type: 'primed', at: clock.at });
      }
    }

    if (frame !== this.askedFor) { this.askedFor = frame; this.askedAt = now; }
    const ready = near.length === 0 || sources.isReady(near[0]);
    if (ready) this.lateSince = 0;
    else if (this.lateSince === 0) this.lateSince = now;
    let again = clock.playing;
    if (frame !== this.shown || this.dirty || !this.shownExact) {
      if (clock.playing) {
        // Without its picture the last one stays, but not for long.
        if (ready || now - this.late > 250) this.draw(frame, level.scale);
        if (ready) this.late = now;
      } else if (ready || (this.shown === frame && this.dirty && this.shownExact) || now - this.lateSince > 90) {
        if (ready || this.dirty || frame !== this.shown || now - this.askedAt < 1500) this.draw(frame, this.slow ? level.scale : 1);
        if (!this.shownExact) again = true;
      } else again = true;
    }
    this.watchStall(ready, now);
    if (clock.playing) this.measure(frame, now);
    if (this.jobs.length === 0) {
      // A picture in full size takes a moment. It is only fetched where the playhead rests.
      if (clock.playing || !this.shownExact || frame !== this.shown) sources.sharpen([]);
      else if (now - this.askedAt > RESTS) sources.sharpen(this.coarse);
      else if (this.coarse.length > 0) again = true;
    }
    if (!clock.playing && (sources.busy || !this.primed)) again = true;
    if (this.sideWork(now)) again = true;
    return again;
  }

  private draw(frame: number, scale: number): void {
    const compiled = this.compiled!;
    const { width, height } = this.outputSize(scale);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    if (this.tiles) this.drawTiles(frame);
    this.sources.exact = true;
    const plan = compiled.frames > 0 ? this.plan(frame) : { frame: 0, time: 0, layers: [], cue: null };
    const { tex, boxes, complete } = this.compositor.render(compiled, plan, width, height, this.sources.get, this.options);
    this.compositor.present(tex);
    this.compositor.finish();
    this.shown = frame;
    this.dirty = false;
    this.shownExact = this.sources.exact && complete;
    this.coarse = this.clock.playing || this.slow ? [] : this.coarseIn(plan, boxes, width, height);
    this.drawn++;
    const part = (b: Box) => ({ cx: b.cx / width, cy: b.cy / height, w: b.w / width, h: b.h / height });
    post({
      type: 'shown', frame, exact: this.shownExact,
      boxes: this.clock.playing ? [] : boxes.map((b) => ({ ...b, ...part(b), ...(b.within ? { within: { ...b.within, ...part(b.within) } } : {}) })),
    });
  }

  // ---- all cameras of a scene side by side ---------------------------------------------

  /** The part of a scene at the playhead, like `partAt` finds it for the buttons. */
  private partAt(frame: number): PlacedClip | null {
    const { main, overlays } = this.compiled!;
    const here = [clipAtFrame(main, frame), ...overlays.filter((c) => frame >= c.f0 && frame < c.f1).reverse()].filter((c): c is PlacedClip => (c?.item.takes?.length ?? 0) > 1);
    return here.find((c) => c.item.id === this.tiles!.part) ?? here[0] ?? null;
  }

  private wallOf(part: PlacedClip): Wall {
    const { width, height } = this.tiles!;
    const columns = Math.max(1, Math.floor(this.canvas.width / width));
    const key = `${part.item.id}/${columns}`;
    const known = this.walls.get(key);
    if (known) return known;
    const find = (id: string) => this.media.get(id);
    const cameras = camerasOf(part.item, find);
    const [w, h] = [columns * width, Math.ceil(cameras.length / columns) * height];
    const { start, speed, ramp, reverse } = part.item;
    const overlays = cameras.map((camera, i) => {
      const media = find(camera.mediaId);
      const [mw, mh] = [media?.width ?? 16, media?.height ?? 9];
      const seen = seenBy(part.item, camera);
      return {
        id: `camera:${camera.mediaId}`, mediaId: camera.mediaId, start, in: seen.in, out: seen.out, speed, ramp, reverse, volume: 0, fadeIn: 0, fadeOut: 0, lane: i + 1,
        scale: Math.min(width / mw, height / mh) / Math.min(w / mw, h / mh), x: ((i % columns) + 0.5) * (width / w), y: (Math.floor(i / columns) + 0.5) * (height / h),
      };
    });
    const project: Project = { id: 'cameras', version: 0, name: '', width: w, height: h, fps: this.project!.fps, clips: [], audio: [], titles: [], overlays };
    const wall = { compiled: compileProject(project, find), columns, cameras: cameras.map((camera, i) => ({ id: overlays[i].id, ...runningIn(part.item, camera, find(camera.mediaId)) })) };
    if (this.walls.size > 400) this.walls.clear();
    this.walls.set(key, wall);
    return wall;
  }

  /** What the cameras show. One that was not running then shows nothing. */
  private wallPlan(part: PlacedClip, wall: Wall, frame: number): FramePlan {
    const plan = planFrame(wall.compiled, frame);
    const local = (frame + 0.5) / this.compiled!.fps - part.start;
    const running = new Set(wall.cameras.filter((c) => local >= c.from && local < c.to).map((c) => c.id));
    return { ...plan, layers: plan.layers.filter((layer) => layer.kind !== 'shot' || running.has(layer.shot.clip.item.id)) };
  }

  private cameraShots(frame: number): Shot[] {
    const part = this.partAt(frame);
    return part ? shotsOf(this.wallPlan(part, this.wallOf(part), frame)) : [];
  }

  private drawTiles(frame: number): void {
    const { width, height, gap, columns } = this.tiles!;
    const { strip, canvas } = this;
    const part = this.compiled!.frames > 0 ? this.partAt(frame) : null;
    this.tilesAt = performance.now();
    this.tilesExact = true;
    if (!part) { strip.clearRect(0, 0, strip.canvas.width, strip.canvas.height); return; }
    const wall = this.wallOf(part);
    const { width: w, height: h } = wall.compiled.project;
    this.sources.exact = true;
    const { tex, complete } = this.compositor.render(wall.compiled, this.wallPlan(part, wall, frame), w, h, this.sources.get);
    this.tilesExact = this.sources.exact && complete;
    // From the big screen they can be copied without waiting for the graphics chip.
    const k = Math.min(1, canvas.width / w, canvas.height / h);
    const [x, y] = [(w * k) / canvas.width, (h * k) / canvas.height];
    this.gpu.draw({ shader: COPY, textures: [tex], uniforms: { amount: 1 }, target: null, clear: [0, 0, 0, 1], quad: { corners: [[0, 0], [x, 0], [0, y], [x, y]], uv: [[0, 0], [1, 0], [0, 1], [1, 1]] } });
    const rows = Math.ceil(wall.cameras.length / columns);
    const [across, down] = [Math.min(columns, wall.cameras.length) * (width + gap) - gap, rows * (height + gap) - gap];
    if (strip.canvas.width !== across || strip.canvas.height !== down) { strip.canvas.width = across; strip.canvas.height = down; }
    wall.cameras.forEach((_, i) => strip.drawImage(
      canvas, (i % wall.columns) * width * k, Math.floor(i / wall.columns) * height * k, width * k, height * k,
      (i % columns) * (width + gap), Math.floor(i / columns) * (height + gap), width, height,
    ));
    this.compositor.finish();
  }

  /** Clips that are seen larger than their preview copies are. */
  private coarseIn(plan: FramePlan, boxes: readonly LayerBox[], width: number, height: number): Shot[] {
    const places = new Map(boxes.map((b) => [b.id, b]));
    return shotsOf(plan).filter((shot) => {
      const box = places.get(shot.clip.item.id);
      if (!box) return false;
      const reach = Math.hypot(box.w, box.h) / 2;
      return Math.abs(box.cx - width / 2) < reach + width / 2 && Math.abs(box.cy - height / 2) < reach + height / 2 && this.sources.isCoarse(shot, box.w, box.h);
    }).slice(0, 4);
  }

  private outputSize(scale: number): { width: number; height: number } {
    const { project } = this;
    const { width, height } = this.view;
    const pw = project?.width ?? 16;
    const ph = project?.height ?? 9;
    const k = Math.min(1, width / pw, height / ph) * scale;
    return { width: Math.max(16, Math.round(pw * k)), height: Math.max(16, Math.round(ph * k)) };
  }

  /** Playing waits when the pictures do not arrive in time. */
  private watchStall(ready: boolean, now: number): void {
    const { clock } = this;
    const stalled = clock.playing && !ready && now - this.late > 700 && this.late > 0;
    if (stalled === this.stalled) return;
    if (this.stalled && clock.playing && !ready) return;
    this.stalled = stalled;
    post({ type: 'stalled', stalled });
  }

  /** Finds out if the computer keeps up, and draws smaller pictures if not. */
  private measure(frame: number, now: number): void {
    if (this.lastPlayed >= 0 && frame !== this.lastPlayed) {
      const expected = Math.max(1, Math.abs(this.clock.rate) * this.compiled!.fps / 60);
      this.dropped += Math.max(0, Math.round(Math.abs(frame - this.lastPlayed) / expected) - 1);
    }
    this.lastPlayed = frame;
    if (this.windowStart === 0) { this.windowStart = now; this.drawn = 0; this.dropped = 0; return; }
    if (now - this.windowStart < 1000) return;
    const { drawn, dropped } = this;
    this.windowStart = now;
    this.drawn = 0;
    this.dropped = 0;
    post({ type: 'stats', dropped, drawn, level: this.level });
    if (this.quality !== 'auto' || this.stalled) return;
    if (dropped > drawn * 0.15 && this.level < LEVELS.length - 1) { this.level++; this.smooth = 0; }
    else if (dropped === 0 && ++this.smooth > 12 && this.level > (this.slow ? 1 : 0)) { this.level--; this.smooth = 0; }
  }

  // ---- pictures for the panels, covers and saved frames ------------------------------

  /** Does a little of the work that can wait. Returns true if more is left. */
  private sideWork(now: number): boolean {
    if (this.jobs.length > 0) this.stillPicture(this.jobs[0], now);
    if (this.scenes.size === 0) return this.jobs.length > 0;
    const until = performance.now() + (this.clock.playing ? 2 : 10);
    for (const [id, scene] of this.scenes) {
      if (!this.scene(id, scene)) continue;
      this.scenes.delete(id);
      if (performance.now() > until) break;
    }
    return this.scenes.size > 0 || this.jobs.length > 0;
  }

  private scene(id: number, scene: Scene): boolean {
    const { compiled, sources } = this;
    const current = compiled && compiled.frames > 0 ? shotsOf(this.plan(Math.max(0, this.shown))) : [];
    const size = sources.borrowNow(current[0] ?? null);
    const now = size ? { ...SAMPLES[2], ...size } : null;
    const media = (key: string): MediaItem | undefined => (key === '@now' ? now ?? undefined : this.media.get(key));
    // Without a picture in the viewer the landscape is shown.
    const project = now ? scene.project : JSON.parse(JSON.stringify(scene.project).replaceAll('"@now"', '"@a"')) as Project;
    const mini = compileProject(project, media);
    const plan = planFrame(mini, Math.min(Math.max(0, mini.frames - 1), Math.max(0, Math.floor(scene.time * mini.fps + 1e-3))));
    const { tex, complete } = this.compositor.render(mini, plan, scene.width, scene.height, sources.get);
    const pixels = complete ? this.gpu.read(tex) : null;
    this.compositor.finish();
    if (!pixels) return false;
    const canvas = new OffscreenCanvas(scene.width, scene.height);
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer), scene.width, scene.height), 0, 0);
    const image = canvas.transferToImageBitmap();
    post({ type: 'scene', id, image }, [image]);
    return true;
  }

  private stillPicture(job: Job, now: number): void {
    const { compiled, sources } = this;
    const waited = now - (job.since ??= now);
    if (!compiled) return;
    const frame = Math.min(Math.max(0, compiled.frames - 1), Math.max(0, Math.floor(job.time * compiled.fps + 1e-3)));
    const shots = compiled.frames > 0 ? shotsOf(this.plan(frame)) : [];
    if (waited < 6000) {
      if (!this.clock.playing && frame !== this.shown) sources.prepare([shots], [], 'hi', { aside: true });
      if (!sources.isReady(shots)) return;
    }
    if (job.coarse && !sources.sharpen(job.coarse) && waited < 10000) return;
    const width = Math.max(2, Math.round((job.height * compiled.project.width) / compiled.project.height));
    const plan = compiled.frames > 0 ? this.plan(frame) : { frame: 0, time: 0, layers: [], cue: null };
    const { tex, boxes, complete } = this.compositor.render(compiled, plan, width, job.height, sources.get);
    if (!complete && waited < 6000) {
      // A font is still on its way.
      this.compositor.finish();
      return;
    }
    if (!job.coarse && (job.coarse = this.coarseIn(plan, boxes, width, job.height)).length > 0) {
      this.compositor.finish();
      return;
    }
    this.jobs.shift();
    const pixels = this.gpu.read(tex);
    this.compositor.finish();
    const canvas = new OffscreenCanvas(width, job.height);
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer), width, job.height), 0, 0);
    canvas.convertToBlob({ type: job.mime, quality: 0.86 }).then((blob) => post({ type: 'still', id: job.id, blob }), () => post({ type: 'still', id: job.id, blob: null }));
  }
}

let stage: Stage | null = null;
const early: ToPicture[] = [];

async function start(canvas: OffscreenCanvas, tiles: OffscreenCanvas): Promise<void> {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('This browser cannot draw the preview, because WebGL 2 is missing or turned off.');
  canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); post({ type: 'lost' }); });
  const tier = pickTier();
  const ck = await CanvasKitInit({ locateFile: () => wasmUrl });
  const text = new TextEngine(ck, async (file) => {
    const res = await fetch(`/fonts/${file}`);
    if (!res.ok) throw new Error(`Font ${file} is missing`);
    const data = await res.arrayBuffer();
    // The picture is drawn again as soon as the letters are there.
    setTimeout(() => stage?.handle({ type: 'options', options: currentOptions }), 0);
    return data;
  });
  let renderer = String(gl.getParameter(gl.RENDERER));
  if (/^(webkit|mozilla)/i.test(renderer)) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (info) renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
  }
  stage = new Stage(canvas, tiles, new WebGlGpu(gl), text, /swiftshader|llvmpipe|software|basic render/i.test(renderer));
  for (const message of early.splice(0)) take(message);
  void tier.then((best) => {
    stage!.setTier(best === 'jpeg' ? 'jpeg' : 'hi');
    post({ type: 'ready', renderer, decoder: best });
  });
}

let currentOptions: RenderOptions = {};
function take(message: ToPicture): void {
  if (message.type === 'options') currentOptions = message.options;
  stage!.handle(message);
}

self.onmessage = (event: MessageEvent<ToPicture>) => {
  const message = event.data;
  if (message.type === 'start') start(message.canvas, message.tiles).catch((error: Error) => post({ type: 'failed', message: error.message }));
  else if (stage) take(message);
  else early.push(message);
};
