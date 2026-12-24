// Source frames for rendering, read as raw RGBA from an ffmpeg pipe.
import type { Readable } from 'node:stream';
import { runFfmpeg, SAFE_INPUT, spawnPiped } from '../ffmpeg.ts';
import { decoderArgs, seekToFrame, sourceFilters } from '../media/filters.ts';
import type { SourceInfo } from '../db.ts';

export interface FrameSpec {
  /** Source video, or the normalised PNG of an image. */
  file: string;
  info: SourceInfo;
  width: number;
  height: number;
  /** Null for a still image. */
  fps: number | null;
  /** Seconds of picture in the file. */
  duration: number;
  lut?: string;
}

class ByteReader {
  private chunks: Buffer[] = [];
  private length = 0;
  private ended = false;
  private wake: (() => void) | null = null;
  private stream: Readable;
  private high: number;

  constructor(stream: Readable, high: number) {
    this.stream = stream;
    this.high = high;
    stream.on('data', (c: Buffer) => {
      this.chunks.push(c);
      this.length += c.length;
      if (this.length >= this.high) stream.pause();
      this.wake?.();
    });
    const end = () => {
      this.ended = true;
      this.wake?.();
    };
    stream.on('end', end);
    stream.on('close', end);
    stream.on('error', end);
  }

  /** Exactly `n` bytes, or null when the stream ends first. */
  async read(n: number): Promise<Buffer | null> {
    while (this.length < n && !this.ended) {
      await new Promise<void>((resolve) => {
        this.wake = () => {
          this.wake = null;
          resolve();
        };
        this.stream.resume();
      });
    }
    if (this.length < n) return null;
    const out = Buffer.allocUnsafe(n);
    let filled = 0;
    while (filled < n) {
      const c = this.chunks[0];
      const take = Math.min(c.length, n - filled);
      c.copy(out, filled, 0, take);
      filled += take;
      if (take === c.length) this.chunks.shift();
      else this.chunks[0] = c.subarray(take);
    }
    this.length -= n;
    if (this.length < this.high) this.stream.resume();
    return out;
  }
}

export class SourceFrames {
  private spec: FrameSpec;
  private frameBytes: number;
  private child: ReturnType<typeof spawnPiped> | null = null;
  private reader: ByteReader | null = null;
  /** Index of the next frame the running process will deliver. */
  private next = 0;
  private cache = new Map<number, Buffer>();
  private last: Buffer | null = null;
  private hardware: boolean;
  private readonly maxFrame: number;

  constructor(spec: FrameSpec) {
    this.spec = spec;
    this.frameBytes = spec.width * spec.height * 4;
    this.hardware = process.platform === 'darwin' && !spec.info.alpha;
    this.maxFrame = spec.fps ? Math.max(0, Math.ceil(spec.duration * spec.fps - 1e-3) - 1) : 0;
  }

  private stopProcess(): void {
    this.child?.kill('SIGKILL');
    this.child = null;
    this.reader = null;
  }

  private start(from: number): void {
    this.stopProcess();
    const s = this.spec;
    const fps = s.fps!;
    const args = ['-v', 'error', '-nostdin', ...SAFE_INPUT];
    if (this.hardware) args.push('-hwaccel', 'videotoolbox');
    const seek = seekToFrame(from, fps);
    args.push(...seek.input, ...decoderArgs(s.info), '-i', s.file, '-map', '0:v:0', '-an', '-sn', '-dn');
    args.push('-vf', sourceFilters(s.info, s.width, s.height, { fps, start: seek.start, rgb: true, lut: s.lut }));
    // Passthrough: every filtered frame once, nothing filled in before the first.
    args.push('-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1');
    const child = spawnPiped(args, ['ignore', 'pipe', 'pipe']);
    child.stderr.on('data', () => {});
    this.child = child;
    this.reader = new ByteReader(child.stdout, this.frameBytes * 3);
    this.next = from;
    // A picture from before the seek must never stand in for a missing one.
    this.last = null;
  }

  private async still(): Promise<Buffer> {
    if (this.last) return this.last;
    const s = this.spec;
    const chunks: Buffer[] = [];
    const info = { ...s.info, hdr: undefined, matrix: undefined };
    const child = spawnPiped(
      ['-v', 'error', '-nostdin', '-i', s.file, '-vf', sourceFilters(info, s.width, s.height, { rgb: true, lut: s.lut }), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
      ['ignore', 'pipe', 'pipe'],
    );
    let err = '';
    child.stdout.on('data', (d: Buffer) => chunks.push(d));
    child.stderr.on('data', (d: Buffer) => (err += d));
    await new Promise<void>((resolve) => child.once('close', () => resolve()));
    const data = Buffer.concat(chunks);
    if (data.length < this.frameBytes) throw new Error(`could not read an image: ${err.slice(-300)}`);
    this.last = data.subarray(0, this.frameBytes);
    return this.last;
  }

  /**
   * RGBA pixels of source frame `k`. `keep` frames are cached so that reversed
   * playback does not decode the same pictures again and again.
   */
  async get(k: number, reversed = false): Promise<Buffer> {
    if (!this.spec.fps) return this.still();
    k = Math.max(0, Math.min(k, this.maxFrame));
    const hit = this.cache.get(k);
    if (hit) return hit;
    const keep = reversed ? Math.max(4, Math.min(48, Math.floor((256 * 1024 * 1024) / this.frameBytes))) : 2;
    if (!this.child || k < this.next || k > this.next + 240) {
      this.cache.clear();
      this.start(reversed ? Math.max(0, k - keep + 1) : k);
    }
    while (this.next <= k) {
      const frame = await this.reader!.read(this.frameBytes);
      if (!frame) return this.afterEnd(k);
      this.cache.set(this.next, frame);
      this.last = frame;
      this.next++;
      if (this.cache.size > keep) this.cache.delete(this.cache.keys().next().value!);
    }
    return this.cache.get(k)!;
  }

  /** The file ended before frame `k`: hold the last picture. */
  private async afterEnd(k: number): Promise<Buffer> {
    if (this.last) {
      this.cache.set(k, this.last);
      return this.last;
    }
    if (this.hardware) {
      this.hardware = false;
      this.stopProcess();
      return this.get(k);
    }
    // Seeking landed past the last picture: walk back until something decodes.
    for (let back = 15; ; back *= 4) {
      const from = Math.max(0, k - back);
      this.start(from);
      let frame: Buffer | null;
      while (this.next <= k && (frame = await this.reader!.read(this.frameBytes))) {
        this.last = frame;
        this.next++;
      }
      if (this.last) {
        this.cache.set(k, this.last);
        return this.last;
      }
      if (from === 0) throw new Error(`no picture could be decoded from ${this.spec.info.file}`);
    }
  }

  close(): void {
    this.stopProcess();
    this.cache.clear();
    this.last = null;
  }
}

/** Fails early with a clear message if a source cannot be decoded at all. */
export async function checkReadable(file: string): Promise<void> {
  await runFfmpeg(['-v', 'error', ...SAFE_INPUT, '-t', '0.1', '-i', file, '-f', 'null', '-']);
}
