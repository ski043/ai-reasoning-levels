import type { ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Gpu, Tex } from '../../shared/gpu/types.ts';
import { peakScale } from '../../shared/render/animate.ts';
import { Finder, mostGrowth } from '../../shared/render/follow.ts';
import { clipSize } from '../../shared/render/geometry.ts';
import type { Shot } from '../../shared/render/plan.ts';
import { isSteady, Steadier, steadyLimit, type Correction } from '../../shared/render/steady.ts';
import { FROM_YUV, PREMULTIPLY } from '../../shared/render/shaders/video.ts';
import type { CompiledProject, PlacedClip } from '../../shared/timeline/compile.ts';
import { ffmpeg, startProcess } from '../ffmpeg.ts';
import { decodeArgs, refuseChip, usesChip } from '../media/decode.ts';
import type { RenderJob, RenderMedia } from './protocol.ts';

const AHEAD = 5;
const LONGEST_SKIP = 90;
const BATCH_BYTES = 384 << 20;

/** Pictures of one video, read in either direction. */
class VideoReader {
  private media: RenderMedia;
  private width: number;
  private height: number;
  private alpha: boolean;
  private bytes: number;
  private child: ChildProcess | null = null;
  private queue: Buffer[] = [];
  private spare: Buffer[] = [];
  private wake: (() => void) | null = null;
  private ended = false;
  /** Number of the picture that arrives next. */
  private next = -1;
  private current: { index: number; data: Buffer } | null = null;
  private batch = new Map<number, Buffer>();

  constructor(media: RenderMedia, width: number, height: number) {
    this.media = media;
    this.width = width;
    this.height = height;
    this.alpha = !!media.item.details?.alpha;
    this.bytes = this.alpha ? width * height * 4 : (width * height * 3) / 2;
  }

  private open(from: number): void {
    this.close();
    const { media, width, height, alpha, bytes } = this;
    const { file, source } = media;
    const chip = usesChip(file, source);
    const args = decodeArgs({ file, source, details: media.item.details!, from, width, height, format: alpha ? 'rgba' : 'yuv420p', chip });
    const child = startProcess('ffmpeg', ['-nostdin', '-v', 'error', '-threads', '6', ...args, '-f', 'rawvideo', 'pipe:1']);
    this.child = child;
    this.next = from;
    this.ended = false;
    let frame: Buffer | null = null;
    let filled = 0;
    child.stderr.on('data', () => {
      if (!chip || this.child !== child) return;
      // The processor goes on from here.
      refuseChip(file);
      this.open(this.next);
    });
    child.stdout.on('data', (chunk: Buffer) => {
      if (this.child !== child) return;
      let at = 0;
      while (at < chunk.length) {
        frame ??= this.spare.pop() ?? Buffer.allocUnsafeSlow(bytes);
        const n = chunk.copy(frame, filled, at, Math.min(chunk.length, at + bytes - filled));
        filled += n;
        at += n;
        if (filled < bytes) break;
        this.queue.push(frame);
        frame = null;
        filled = 0;
        this.wake?.();
        if (this.queue.length >= AHEAD) child.stdout.pause();
      }
    });
    const finish = () => {
      if (this.child !== child) return;
      this.ended = true;
      this.wake?.();
    };
    child.on('error', finish);
    child.stdout.on('end', finish);
  }

  close(): void {
    const { child } = this;
    this.child = null;
    child?.kill('SIGKILL');
    this.spare.push(...this.queue.splice(0));
    this.next = -1;
  }

  private async take(): Promise<Buffer | null> {
    while (this.queue.length === 0) {
      if (this.ended || !this.child) return null;
      await new Promise<void>((resolve) => { this.wake = resolve; });
      this.wake = null;
    }
    const data = this.queue.shift()!;
    if (this.queue.length < AHEAD) this.child?.stdout?.resume();
    this.next++;
    return data;
  }

  private keep(index: number, data: Buffer): Buffer {
    if (this.current && this.current.data !== data && this.spare.length < 8) this.spare.push(this.current.data);
    this.current = { index, data };
    return data;
  }

  /** The picture with this number. The data is only valid until the next call. */
  async read(index: number, backwards: boolean): Promise<Buffer | null> {
    if (this.current?.index === index) return this.current.data;
    if (backwards) return this.readBack(index);
    if (this.next < 0 || index < this.next || index > this.next + LONGEST_SKIP) this.open(index);
    let data = await this.forward(index);
    // Nothing came out: the end is missing or the index is wrong, so start earlier.
    for (const earlier of [60, 600, Infinity]) {
      if (data || index === 0) break;
      this.open(Math.max(0, index - earlier));
      data = await this.forward(index);
    }
    // A damaged part shows the last good picture.
    return data ? this.keep(index, data) : this.current?.data ?? null;
  }

  private async forward(index: number): Promise<Buffer | null> {
    let last: Buffer | null = null;
    while (this.next <= index) {
      const data = await this.take();
      if (!data) return last;
      if (last) this.spare.push(last);
      last = data;
    }
    return last;
  }

  private async readBack(index: number): Promise<Buffer | null> {
    const ready = this.batch.get(index);
    if (ready) return this.keepBack(index, ready);
    this.batch.clear();
    const count = Math.max(2, Math.min(24, Math.floor(BATCH_BYTES / this.bytes)));
    const from = Math.max(0, index - count + 1);
    this.open(from);
    for (let i = from; i <= index; i++) {
      const data = await this.take();
      if (!data) break;
      this.batch.set(i, data);
    }
    this.close();
    const data = this.batch.get(index) ?? [...this.batch.values()].pop();
    return data ? this.keepBack(index, data) : this.current?.data ?? null;
  }

  private keepBack(index: number, data: Buffer): Buffer {
    this.current = { index, data };
    return data;
  }
}

interface Loaded {
  tex: Tex;
  index: number;
  planes: Tex[];
  reader: VideoReader | null;
  used: number;
}

/** Size at which a file has to be read, so that nothing gets blurry. `growth` is what following something and zooms add. */
export function decodeSize(clip: PlacedClip, width: number, height: number, growth = 1): { width: number; height: number } {
  const { item, media } = clip;
  const sw = media.width ?? width;
  const sh = media.height ?? height;
  const size = clipSize(item, media, width, height);
  const { crop } = item;
  const keys = item.keys?.scale;
  const most = Math.max(0.01, keys?.length ? keys.reduce((m, k) => Math.max(m, k.v), 0) : item.scale ?? 1) * peakScale(item.anim) * (isSteady(item, media) ? steadyLimit(item) : 1) * growth;
  const kx = (size.w / (sw * (crop ? 1 - crop.l - crop.r : 1))) * most;
  const ky = (size.h / (sh * (crop ? 1 - crop.t - crop.b : 1))) * most;
  const k = Math.min(1, Math.max(kx, ky, 64 / Math.max(sw, sh)));
  const even = (n: number) => Math.max(2, Math.ceil(n / 2 - 1e-6) * 2);
  return { width: even(sw * k), height: even(sh * k) };
}

/** A time in which the pictures of a clip are read at one size. */
export interface Stretch { from: number; to: number; width: number; height: number }

/** Seconds between two zooms for which it is not worth it to read the file at another size. */
const BRIEF = 8;

/** While the camera is close, more of a file is needed than in the rest of the clip. */
export function stretchesOf(clip: PlacedClip, finder: Finder, width: number, height: number): Stretch[] {
  const [first, last] = [Math.min(clip.start, clip.enter?.t0 ?? clip.start), Math.max(clip.end, clip.leave?.t1 ?? clip.end)];
  const close: [number, number][] = [];
  for (const { placed } of finder.zoomsOver(clip, first, last).sort((a, b) => a.placed.start - b.placed.start)) {
    const before = close.at(-1);
    const from = placed.start < first + BRIEF ? first : placed.start;
    const to = placed.end > last - BRIEF ? last : placed.end;
    if (before && from < before[1] + BRIEF) before[1] = Math.max(before[1], to);
    else close.push([from, to]);
  }
  const borders = [...new Set([first, ...close.flat(), last])];
  const all: Stretch[] = [];
  for (let i = 0; i + 1 < borders.length; i++) {
    const [from, to] = [borders[i], borders[i + 1]];
    const size = decodeSize(clip, width, height, mostGrowth(finder, clip, from, to));
    const before = all.at(-1);
    if (before?.width === size.width && before.height === size.height) before.to = to;
    else all.push({ from, to, ...size });
  }
  return all;
}

/** Delivers the source pictures of a project as textures. */
export class Pictures {
  private gpu: Gpu;
  private job: RenderJob;
  private media: Map<string, RenderMedia>;
  private loaded = new Map<string, Loaded>();
  private stretches = new Map<PlacedClip, Stretch[]>();
  private finder: Finder;
  private fps: number;
  private clock = 0;

  constructor(gpu: Gpu, job: RenderJob, compiled: CompiledProject) {
    this.gpu = gpu;
    this.job = job;
    this.media = new Map(job.media.map((m) => [m.item.id, m]));
    this.fps = compiled.fps;
    this.finder = new Finder(compiled, job.width, job.height, (clip, frame) => (isSteady(clip.item, clip.media) ? this.steady(clip, frame) : null));
  }

  private size({ clip, local }: Shot): Stretch {
    let list = this.stretches.get(clip);
    if (!list) this.stretches.set(clip, list = stretchesOf(clip, this.finder, this.job.width, this.job.height));
    // Times are compared halfway between two pictures.
    const time = clip.start + local + 0.5 / this.fps;
    return list.find((s) => time < s.to) ?? list.at(-1)!;
  }

  private key(shot: Shot): string {
    const { clip } = shot;
    const { width, height } = this.size(shot);
    return clip.media.type === 'image' ? `${clip.media.id}:${width}x${height}` : `${clip.track}:${clip.item.id}:${width}`;
  }

  get = (shot: Shot): Tex | null => this.loaded.get(this.key(shot))?.tex ?? null;

  private steadier = new Steadier((id, piece) => {
    const folder = this.media.get(id)?.motion;
    if (!folder) return null;
    try {
      const bytes = readFileSync(path.join(folder, `motion-${piece}.bin`));
      return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    } catch { return null; }
  });
  steady = (clip: PlacedClip, frame: number): Correction | null => this.steadier.at(clip.item, clip.media, frame);

  /** Loads what the next picture needs and lets go of everything else. */
  async prepare(shots: Shot[]): Promise<void> {
    this.clock++;
    await Promise.all(shots.map((shot) => this.load(shot)));
    for (const [key, one] of this.loaded) if (this.clock - one.used > 45) this.release(key, one);
  }

  private async load(shot: Shot): Promise<void> {
    const { clip } = shot;
    const key = this.key(shot);
    let one = this.loaded.get(key);
    if (!one) {
      const media = this.media.get(clip.media.id);
      if (!media) return;
      const { width, height } = this.size(shot);
      const { gpu } = this;
      if (clip.media.type === 'image') {
        const pixels = await ffmpeg(['-i', media.image!, '-vf', `scale=${width}:${height}:flags=lanczos+accurate_rnd+full_chroma_int,format=rgba`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1']);
        const raw = gpu.createTexture(width, height);
        gpu.upload(raw, pixels);
        const tex = gpu.createTexture(width, height);
        gpu.draw({ shader: PREMULTIPLY, textures: [raw], target: tex, blend: 'copy' });
        gpu.destroyTexture(raw);
        one = { tex, index: 0, planes: [], reader: null, used: this.clock };
      } else {
        const alpha = !!clip.media.details?.alpha;
        const planes = alpha
          ? [gpu.createTexture(width, height)]
          : [gpu.createTexture(width, height, 'r8'), gpu.createTexture(width / 2, height / 2, 'r8'), gpu.createTexture(width / 2, height / 2, 'r8')];
        one = { tex: gpu.createTexture(width, height), index: -1, planes, reader: new VideoReader(media, width, height), used: this.clock };
      }
      this.loaded.set(key, one);
    }
    one.used = this.clock;
    if (!one.reader || one.index === shot.frame) return;
    const data = await one.reader.read(shot.frame, !!clip.item.reverse);
    if (!data) {
      if (one.index < 0) this.gpu.draw({ shader: PREMULTIPLY, textures: [one.planes[0]], target: one.tex, blend: 'copy' });
      return;
    }
    const { gpu } = this;
    const { width, height } = one.tex;
    if (one.planes.length === 1) {
      gpu.upload(one.planes[0], data);
      gpu.draw({ shader: PREMULTIPLY, textures: one.planes, target: one.tex, blend: 'copy' });
    } else {
      const y = width * height;
      gpu.upload(one.planes[0], data.subarray(0, y));
      gpu.upload(one.planes[1], data.subarray(y, y + y / 4));
      gpu.upload(one.planes[2], data.subarray(y + y / 4));
      gpu.draw({ shader: FROM_YUV, textures: one.planes, uniforms: { size: [width, height] }, target: one.tex, blend: 'copy' });
    }
    one.index = shot.frame;
  }

  private release(key: string, one: Loaded): void {
    one.reader?.close();
    for (const tex of [one.tex, ...one.planes]) this.gpu.destroyTexture(tex);
    this.loaded.delete(key);
  }

  close(): void {
    for (const [key, one] of this.loaded) this.release(key, one);
  }
}
