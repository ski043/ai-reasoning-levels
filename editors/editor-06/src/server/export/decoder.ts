// Source pictures for one stretch of one item, decoded by ffmpeg in the background.
import type { Socket } from 'node:net';
import { rateValue } from '@shared/timing';
import { decodeArgs, type VideoInfo } from '../ffmpeg';
import type { Frame, FramePool } from './frames';
import { connectFfmpeg, EndedEarly, type Connected } from './loopback';
import { yuvBytes } from './yuv';

export interface DecodeJob {
  /** For messages. */
  name: string;
  path: string;
  video: VideoInfo;
  /** Normalised source frames in the order they are shown: only ever forwards, or only ever backwards. No repeats. */
  frames: number[];
  width: number; height: number;
  tables: string;
  software: boolean;
}

export interface Pictures {
  /** Picture `k` of the job. Pictures can only be asked for in order; one may be asked for again. */
  get(k: number): Promise<Frame>;
  close(): void;
}

/** The file is to blame. The message is for people. */
export class SourceError extends Error {}
/** The hardware decoder gave up somewhere; nothing it made can be trusted. */
export class HardwareError extends Error {}

/** Bytes of finished pictures that wait here, but at least so many pictures. ffmpeg keeps some more. */
const READY = 20e6, LEAST_READY = 4;
/** Pictures that are decoded in one go when a clip runs backwards. */
const BLOCK_BYTES = 160e6;

export function openPictures(job: DecodeJob, pool: FramePool, alive: () => void): Pictures {
  const { frames } = job;
  return frames.length > 1 && frames[1] < frames[0] ? new Backward(job, pool, alive) : new Forward(job, pool, Math.max(LEAST_READY, Math.floor(READY / frameBytes(job))), alive);
}

const frameBytes = (j: Pick<DecodeJob, 'video' | 'width' | 'height'>) => (j.video.alpha ? j.width * j.height * 4 : yuvBytes(j.width, j.height));

/** How ffmpeg gets to exactly these ascending frames, and which ones it will send. */
function selection(frames: number[]): { count: number; step?: number; pick?: number[]; sent: number[] } {
  const from = frames[0], count = frames.at(-1)! - from + 1, step = frames.length > 1 ? frames[1] - from : 1;
  if (frames.every((k, i) => k === from + i * step)) return { count, step, sent: frames };
  // A few pictures too many are cheaper to send than to sort out.
  if (count <= frames.length * 1.5) return { count, sent: Array.from({ length: count }, (_, i) => from + i) };
  return { count, pick: frames.map((k) => k - from), sent: frames };
}

function ffmpegArgs(j: DecodeJob, url: string): string[] {
  const { video } = j, { count, step, pick } = selection(j.frames);
  // More threads would only decode further ahead than needed.
  const threads = video.width * video.height > 2_300_000 ? 4 : 2;
  return [
    '-max_error_rate', '1', '-filter_threads', '1', '-threads', String(threads),
    ...decodeArgs(j.path, video, {
      from: j.frames[0], count, step, pick, rate: video.fps, width: j.width, height: j.height,
      format: video.alpha ? 'rgba' : 'yuv420p', tables: j.tables, software: j.software,
    }),
    '-f', 'rawvideo', url,
  ];
}

class Forward implements Pictures {
  readonly #sent: number[];
  readonly #size: number;
  readonly #ready: { k: number; frame: Frame }[] = [];
  #current: { k: number; frame: Frame } | null = null;
  #filling: Frame | null = null;
  #filled = 0;
  #received = 0;
  #ffmpeg: Connected | null = null;
  #closed = false;
  #over: Error | true | null = null;
  #wake: (() => void) | null = null;

  constructor(private readonly job: DecodeJob, private readonly pool: FramePool, private readonly limit: number, private readonly alive: () => void) {
    this.#sent = selection(job.frames).sent;
    this.#size = frameBytes(job);
    this.#run().catch((e: Error) => { this.#over = e; }).finally(() => this.#wake?.());
  }

  /** All pictures have arrived. */
  get complete(): boolean { return this.#received === this.#sent.length; }

  async #run(): Promise<void> {
    const ff = await connectFfmpeg((url) => ffmpegArgs(this.job, url)).catch((e) => { throw e instanceof EndedEarly ? this.#unreadable(e.message) : e; });
    this.#ffmpeg = ff;
    if (this.#closed) { this.#stop(); return; }
    ff.socket.on('data', (b: Buffer) => this.#take(b, ff.socket));
    await new Promise<void>((resolve) => { ff.socket.once('close', () => resolve()); });
    const code = await ff.ended;
    if (this.#closed) return;
    this.#checkHardware();
    if (this.complete) { this.#over = true; return; }
    // Killed from outside, which says nothing about the file.
    if (code === null) throw new Error('The decoder ended unexpectedly');
    throw this.#unreadable(`ffmpeg ended with code ${code}: ${ff.log()}`);
  }

  #unreadable(why: string): SourceError {
    const { name, path, video } = this.job, at = this.#sent[this.#received] / rateValue(video.fps), clock = `${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')}`;
    return Object.assign(new SourceError(`${name} cannot be read at ${clock}. The file may be damaged there. Trim or replace the clip, then export again.`), {
      detail: `${this.#received} of ${this.#sent.length} pictures came out of ${path}. ${why}`,
    });
  }

  /** ffmpeg goes on after such a failure, but with pictures missing. */
  #checkHardware(): void {
    const log = this.#ffmpeg?.log();
    if (log && !this.job.software && /hardware accelerator failed/i.test(log)) throw new HardwareError(log);
  }

  #take(b: Buffer, socket: Socket): void {
    this.alive();
    for (let at = 0; at < b.length;) {
      if (this.complete) return;
      this.#filling ??= this.pool.take(this.#size);
      const n = Math.min(b.length - at, this.#size - this.#filled);
      b.copy(this.#filling.bytes, this.#filled, at, at + n);
      at += n;
      this.#filled += n;
      if (this.#filled < this.#size) break;
      this.#ready.push({ k: this.#sent[this.#received++], frame: this.#filling });
      this.#filling = null;
      this.#filled = 0;
      this.#wake?.();
    }
    if (this.#ready.length >= this.limit) socket.pause();
  }

  async get(k: number): Promise<Frame> {
    while (this.#current?.k !== k) {
      const next = this.#ready.shift();
      if (next) {
        this.#current?.frame.drop();
        this.#current = next;
        this.#checkHardware();
        if (this.#ready.length < this.limit) this.#ffmpeg?.socket.resume();
      } else if (this.#over || this.#closed) {
        throw this.#over instanceof Error ? this.#over : new Error(`Picture ${k} of ${this.job.name} was not decoded`);
      } else {
        await new Promise<void>((resolve) => { this.#wake = resolve; });
        this.#wake = null;
      }
    }
    return this.#current.frame;
  }

  /** Waits until everything is decoded and hands over the pictures. */
  async all(): Promise<Map<number, Frame>> {
    while (!this.complete) {
      if (this.#over instanceof Error) throw this.#over;
      if (this.#closed) throw new Error('closed');
      await new Promise<void>((resolve) => { this.#wake = resolve; });
      this.#wake = null;
    }
    this.#checkHardware();
    return new Map(this.#ready.splice(0).map(({ k, frame }) => [k, frame]));
  }

  #stop(): void {
    this.#ffmpeg?.child.kill('SIGKILL');
    this.#ffmpeg?.socket.destroy();
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#stop();
    for (const { frame } of this.#ready.splice(0)) frame.drop();
    this.#current?.frame.drop();
    this.#filling?.drop();
    this.#current = null;
    this.#filling = null;
    this.#wake?.();
  }
}

/** Decodes short blocks forwards and hands them out from the end. The block before is made in the meantime. */
class Backward implements Pictures {
  readonly #blocks: number[][];
  #open: { frames: number[]; reader: Forward }[] = [];
  #block: { frames: number[]; pictures: Map<number, Frame> } | null = null;
  #closed = false;

  constructor(private readonly job: DecodeJob, private readonly pool: FramePool, private readonly alive: () => void) {
    this.#blocks = blocksOf(job);
    this.#prepare();
  }

  #prepare(): void {
    while (this.#open.length < (this.#block ? 1 : 2) && this.#blocks.length) {
      const frames = this.#blocks.shift()!;
      this.#open.push({ frames, reader: new Forward({ ...this.job, frames }, this.pool, Infinity, this.alive) });
    }
  }

  async get(k: number): Promise<Frame> {
    while (!this.#block?.pictures.has(k)) {
      this.#dropBlock();
      const next = this.#open.shift();
      if (!next) throw new Error(`Picture ${k} of ${this.job.name} was not decoded`);
      try { this.#block = { frames: next.frames, pictures: await next.reader.all() }; } finally { next.reader.close(); }
      if (this.#closed) { this.#dropBlock(); throw new Error('closed'); }
      this.#prepare();
    }
    return this.#block.pictures.get(k)!;
  }

  #dropBlock(): void {
    for (const frame of this.#block?.pictures.values() ?? []) frame.drop();
    this.#block = null;
  }

  close(): void {
    this.#closed = true;
    this.#dropBlock();
    for (const { reader } of this.#open.splice(0)) reader.close();
  }
}

/** Blocks for a backward run, last pictures first, each ascending. They begin at keyframes where that is possible. */
export function blocksOf(job: Pick<DecodeJob, 'frames' | 'video' | 'width' | 'height'>): number[][] {
  const most = Math.max(4, Math.floor(BLOCK_BYTES / frameBytes(job)));
  const rate = rateValue(job.video.fps), keys = job.video.keyframes.map((t) => Math.round(t * rate));
  const ascending = [...job.frames].reverse(), out: number[][] = [];
  for (let end = ascending.length; end > 0;) {
    let begin = Math.max(0, end - most);
    // A block that starts at a keyframe leaves nothing half used: the next one ends right before it.
    if (begin > 0) {
      const key = keys.find((k) => k >= ascending[begin] && k <= ascending[end - 1]);
      if (key !== undefined) begin = ascending.findIndex((k) => k >= key);
    }
    out.push(ascending.slice(begin, end));
    end = begin;
  }
  return out;
}
