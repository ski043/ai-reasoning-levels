// Decoded source frames for the export, pulled from ffmpeg on demand.

import type { ChildProcess } from 'node:child_process';
import { colorFilters, fpsArg, rebase } from '../filters.ts';
import type { VideoInfo } from '../probe.ts';
import { start } from '../proc.ts';
import { i420Size } from './yuv.ts';

export interface SourceSpec {
  file: string;
  video: VideoInfo;
  width: number;
  height: number;
}

/** Opaque video travels as I420; video with transparency needs RGBA. */
export const rawFormat = (video: VideoInfo) => (video.alpha ? 'rgba' : 'yuv420p');

/** Reads frames of one file in order, starting at a frame of the media's own grid. */
export class Reader {
  /** Grid index of the frame in `current`. */
  index: number;
  current: Buffer | null = null;
  private child: ChildProcess;
  private queue: Buffer[] = [];
  private partial: Buffer;
  private filled = 0;
  private ended = false;
  private wake: (() => void) | null = null;
  private failure = '';

  constructor(spec: SourceSpec, first: number) {
    this.index = first - 1;
    const { video, width, height, file } = spec;
    const rate = video.fps[0] / video.fps[1];
    const at = first / rate;
    // Start decoding early enough to see the frame that is on screen at `at`.
    const seek = at - Math.max(1, video.maxGap + 0.5);
    const args = ['-hide_banner', '-v', 'error', '-nostdin', '-copyts'];
    if (seek > 0) args.push('-ss', seek.toFixed(6));
    const format = rawFormat(video);
    args.push(
      '-i', file,
      '-map', `0:${video.index}`,
      '-vf', [`${rebase(video.origin)}fps=fps=${fpsArg(video.fps)}:start_time=${at.toFixed(9)}`, ...colorFilters(video, width, height, format)].join(','),
      '-fps_mode', 'passthrough',
      '-f', 'rawvideo', '-pix_fmt', format, 'pipe:1',
    );
    const size = format === 'rgba' ? width * height * 4 : i420Size(width, height);
    this.partial = Buffer.allocUnsafe(size);
    this.child = start('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.child.stderr!.on('data', (d: Buffer) => {
      if (this.failure.length < 2000) this.failure += d.toString();
    });
    this.child.stdout!.on('data', (chunk: Buffer) => {
      let at_ = 0;
      while (at_ < chunk.length) {
        const n = Math.min(size - this.filled, chunk.length - at_);
        chunk.copy(this.partial, this.filled, at_, at_ + n);
        this.filled += n;
        at_ += n;
        if (this.filled === size) {
          this.queue.push(this.partial);
          this.partial = Buffer.allocUnsafe(size);
          this.filled = 0;
        }
      }
      if (this.queue.length >= 3) this.child.stdout!.pause();
      this.wake?.();
    });
    const finish = () => {
      this.ended = true;
      this.wake?.();
    };
    this.child.stdout!.once('end', finish);
    this.child.once('error', finish);
  }

  private async pull(): Promise<Buffer | null> {
    for (;;) {
      const frame = this.queue.shift();
      if (frame) {
        if (this.queue.length < 3) this.child.stdout!.resume();
        return frame;
      }
      if (this.ended) return null;
      this.child.stdout!.resume();
      await new Promise<void>((r) => (this.wake = r));
      this.wake = null;
    }
  }

  /** Advance to grid frame n (n >= index). Past the end, the last frame stays. */
  async advanceTo(n: number): Promise<Buffer | null> {
    while (this.index < n) {
      const frame = await this.pull();
      if (!frame) break;
      this.current = frame;
      this.index++;
    }
    return this.current;
  }

  get error(): string {
    return this.failure.trim().split('\n').slice(-2).join(' | ');
  }

  close(): void {
    this.child.kill('SIGKILL');
    this.queue = [];
    this.current = null;
  }
}

/** Open a reader that has a frame for n, stepping back if n is past the last real frame. */
export async function openAt(spec: SourceSpec, n: number): Promise<Reader> {
  let reader = new Reader(spec, n);
  if (await reader.advanceTo(n)) return reader;
  const rate = spec.video.fps[0] / spec.video.fps[1];
  let back = Math.max(0, n - Math.ceil(rate * (spec.video.maxGap + 2)));
  for (;;) {
    const error = reader.error;
    reader.close();
    reader = new Reader(spec, back);
    if (await reader.advanceTo(n)) return reader;
    if (back === 0) {
      reader.close();
      throw new Error(`A video frame could not be decoded. ${error}`);
    }
    back = 0;
  }
}

/** A short run of consecutive frames, for clips that play backwards. */
export async function readRun(spec: SourceSpec, from: number, to: number): Promise<Buffer[]> {
  const reader = await openAt(spec, from);
  const frames = [reader.current!];
  for (let n = from + 1; n <= to; n++) frames.push((await reader.advanceTo(n))!);
  reader.close();
  return frames;
}
