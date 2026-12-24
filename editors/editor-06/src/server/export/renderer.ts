// Draws frames of a project on the server. Runs inside render-worker, one chunk or one single frame at a time.
import { createCanvas, type Canvas } from '@napi-rs/canvas';
import { frameRequests, sceneAt, toRate, type FrameRequest, type Scene } from '@shared/timing';
import { pictureSize, renderFrame, type Ctx2D, type Picture, type RenderEnv } from '@shared/render/index';
import { createNodeEnv, loadStill, RawPicture } from './canvas-env';
import { openPictures, SourceError, type Pictures } from './decoder';
import { Encoder } from './encoder';
import { FramePool, type Frame } from './frames';
import { itemOf, type Loaded, type Size } from './loaded';
import { framesOf, needsOf, type Need } from './needs';
import type { ChunkTask, FrameRange } from './protocol';
import { plainClip, sceneKey } from './shortcuts';
import { ToRgba, ToYuv, yuvBytes } from './yuv';

/** Decoders for clips that begin within this many frames are started already, but only so many at once. */
const AHEAD_FRAMES = 45;
const AHEAD_DECODERS = 3;
/** Unused raw pictures that are kept, in bytes. */
const SPARE_BYTES = 200e6;
/** Pixels of still pictures that are kept between chunks. */
const STILL_PIXELS = 60e6;

/** The current picture of an item, converted when somebody looks at it. */
class Shown {
  #frame: Frame | null = null;
  #stale = false;
  readonly #raw: RawPicture;
  readonly #convert: ToRgba | null;

  constructor(readonly size: Size, readonly alpha: boolean) {
    this.#raw = new RawPicture(size.width, size.height);
    this.#convert = alpha ? null : new ToRgba(size.width, size.height);
  }
  shows(frame: Frame): boolean { return frame === this.#frame; }
  show(frame: Frame): void { if (frame !== this.#frame) { this.#frame = frame; this.#stale = true; } }
  get picture(): RawPicture {
    if (this.#stale) { this.#raw.set(this.#convert ? this.#convert.run(this.#frame!.bytes) : this.#frame!.bytes); this.#stale = false; }
    return this.#raw;
  }
  forget(): void { this.#frame = null; this.#stale = false; }
}

interface Run {
  need: Need; pictures: Pictures;
  /** The picture an item shows now, or the two that are mixed for it. */
  shown: Shown[];
  /** What came out of the decoder last. Smooth slow motion goes back to the picture before the newest. */
  recent: { k: number; frame: Frame }[];
}

export class Renderer {
  readonly #env: RenderEnv;
  readonly #pool = new FramePool(SPARE_BYTES);
  readonly #stills = new Map<string, Picture>();
  #spareShown: Shown[] = [];
  #canvas: Canvas | null = null;
  #toYuv: ToYuv | null = null;
  // The frame that is being drawn right now.
  #loaded: Loaded | null = null;
  /** By item. */
  #runs = new Map<string, Run>();

  constructor(private readonly alive: () => void) {
    this.#env = createNodeEnv({ media: (id) => this.#loaded!.media(id), picture: (req) => this.#picture(req) });
  }

  /** Renders one chunk into its file. */
  async chunk(p: Loaded, task: ChunkTask, onFrame: (done: number) => void): Promise<void> {
    const { scenario: s, cp } = p, size: Size = s, { num, den } = toRate(s.project.fps);
    const starting = Encoder.start({ ...task, width: s.width, height: s.height, rate: { num, den: den * task.step } }, onFrame);
    // Whatever happens first is reported below.
    starting.catch(() => {});
    let last: { key: string | null; frame: Frame } | null = null;
    try {
      const scenes = this.#begin(p, task, task.step), needs = needsOf(p, scenes);
      this.#openAhead(p, needs, task.f0, task.software);
      const encoder = await starting;
      for (const scene of scenes) {
        this.#openAhead(p, needs, scene.frame, task.software);
        const key = sceneKey(scene, cp, p.media);
        let frame: Frame;
        if (last && key !== null && key === last.key) frame = last.frame;
        else {
          await this.#loadFrame(p, scene);
          const plain = plainClip(scene, cp, size, p.media);
          frame = plain ? (await this.#framesOf(plain.item.id, scene.frame))[0].keep() : this.#draw(p, scene.frame);
          last?.frame.drop();
          last = { key, frame };
        }
        await encoder.write(frame.keep());
        this.#closeBefore(scene.frame + 1);
      }
      await encoder.finish();
    } catch (e) {
      await starting.then((encoder) => encoder.cancel(), () => {});
      throw e;
    } finally {
      last?.frame.drop();
      this.#end();
    }
  }

  /** One finished frame as PNG. */
  async png(p: Loaded, n: number): Promise<Buffer> {
    try {
      const scenes = this.#begin(p, { f0: n, f1: n + 1 });
      this.#openAhead(p, needsOf(p, scenes), n, false);
      await this.#loadFrame(p, scenes[0]);
      return await this.#paint(p, n).encode('png');
    } finally { this.#end(); }
  }

  #begin(p: Loaded, { f0, f1 }: FrameRange, step = 1): Scene[] {
    this.#loaded = p;
    return Array.from({ length: Math.ceil((f1 - f0) / step) }, (_, i) => sceneAt(p.cp, f0 + i * step, p.media));
  }
  #end(): void {
    this.#closeBefore(Infinity);
    this.#loaded = null;
  }

  // -------------------------------------------------------------- sources

  #openAhead(p: Loaded, needs: Need[], n: number, software: boolean): void {
    let waiting = new Set([...this.#runs.values()].filter((r) => r.need.first > n)).size;
    while (needs.length && (needs[0].first <= n || (needs[0].first <= n + AHEAD_FRAMES && waiting < AHEAD_DECODERS))) {
      const need = needs.shift()!, { item, source, path } = p.scenario.media[need.mediaId];
      if (need.first > n) waiting++;
      const pictures = openPictures({ name: item.name, path, video: source.video!, frames: framesOf(need), ...need.size, tables: p.scenario.tables, software }, this.#pool, this.alive);
      const run: Run = { need, pictures, shown: [], recent: [] };
      for (const key of need.keys) this.#runs.set(key, run);
    }
  }

  #closeBefore(n: number): void {
    for (const r of new Set(this.#runs.values())) {
      if (r.need.last >= n) continue;
      r.pictures.close();
      for (const { frame } of r.recent) frame.drop();
      for (const s of r.shown) s.forget();
      this.#spareShown = [...r.shown, ...this.#spareShown].slice(0, 3);
      for (const key of r.need.keys) this.#runs.delete(key);
    }
  }

  /** The pictures an item needs for output frame `n`, one after the other: a decoder only goes forwards. */
  async #framesOf(key: string, n: number): Promise<Frame[]> {
    const run = this.#runs.get(key)!, wanted = run.need.frames.get(n)!, out: Frame[] = [];
    for (const k of wanted) {
      let known = run.recent.find((r) => r.k === k);
      if (!known) {
        run.recent.push((known = { k, frame: (await run.pictures.get(k)).keep() }));
        if (run.recent.length > 2) run.recent.shift()!.frame.drop();
      }
      out.push(known.frame);
    }
    return out;
  }

  /** Waits until everything that frame shows is there. */
  async #loadFrame(p: Loaded, scene: Scene): Promise<void> {
    await Promise.all(frameRequests(scene, p.media).map(async (req) => {
      if (req.type === 'image') { await this.#still(p, req); return; }
      if (req.mix) return;
      const frames = await this.#framesOf(req.key, scene.frame), run = this.#runs.get(req.key)!, alpha = !!p.scenario.media[req.mediaId].source.video!.alpha;
      // Whoever shows one of them already goes on with it, which saves converting it again.
      const free = run.shown.filter((s) => !frames.some((f) => s.shows(f)));
      const shown = frames.map((f) => run.shown.find((s) => s.shows(f)) ?? free.pop() ?? this.#takeShown(run.need.size, alpha));
      shown.forEach((s, i) => s.show(frames[i]));
      run.shown = [...shown, ...free];
    }));
  }

  #takeShown(size: Size, alpha: boolean): Shown {
    const at = this.#spareShown.findIndex((s) => s.size.width === size.width && s.size.height === size.height && s.alpha === alpha);
    return at >= 0 ? this.#spareShown.splice(at, 1)[0] : new Shown(size, alpha);
  }

  /**
   * How large a still picture is loaded, and where it is kept. This renderer goes on with other projects and later
   * states of the same one, so the size belongs to the key: the item may be shown larger there.
   */
  #stillOf(p: Loaded, req: FrameRequest): { key: string; size: Size | undefined } {
    const size = pictureSize(p.cp, itemOf(p, req.itemId), p.scenario, p.media) ?? undefined;
    return { key: `${req.mediaId}|${req.itemId}|${size ? `${size.width}x${size.height}` : 'whole'}`, size };
  }

  async #still(p: Loaded, req: FrameRequest): Promise<void> {
    const { key, size } = this.#stillOf(p, req), known = this.#stills.get(key);
    if (known) { this.#stills.delete(key); this.#stills.set(key, known); return; }
    const { item, path } = p.scenario.media[req.mediaId];
    let picture: Picture;
    try { picture = await loadStill(path, size); } catch (e) {
      throw Object.assign(new SourceError(`${item.name} cannot be read. Replace the picture, then export again.`), { detail: String(e) });
    }
    this.#stills.set(key, picture);
    let pixels = [...this.#stills.values()].reduce((sum, s) => sum + s.width * s.height, 0);
    for (const [old, s] of this.#stills) {
      if (pixels <= STILL_PIXELS || old === key) break;
      this.#stills.delete(old);
      pixels -= s.width * s.height;
    }
  }

  #picture(req: FrameRequest): Picture | null {
    if (req.type === 'image') return this.#stills.get(this.#stillOf(this.#loaded!, req).key) ?? null;
    return this.#runs.get(req.key)?.shown[req.mix ? 1 : 0]?.picture ?? null;
  }

  // -------------------------------------------------------------- drawing

  #paint(p: Loaded, n: number): Canvas {
    const { width, height } = p.scenario;
    if (this.#canvas?.width !== width || this.#canvas.height !== height) this.#canvas = createCanvas(width, height);
    const canvas = this.#canvas;
    // After a drawing that broke off its clips and settings are still there, so the next one gets a new canvas.
    this.#canvas = null;
    renderFrame(canvas.getContext('2d') as unknown as Ctx2D, p.cp, n, this.#env, { width, height });
    return (this.#canvas = canvas);
  }

  #draw(p: Loaded, n: number): Frame {
    const { width, height } = p.scenario;
    const rgba = this.#paint(p, n).data(), frame = this.#pool.take(yuvBytes(width, height));
    if (this.#toYuv?.width !== width || this.#toYuv.height !== height) this.#toYuv = new ToYuv(width, height);
    this.#toYuv.run(rgba, frame.bytes);
    return frame;
  }
}
