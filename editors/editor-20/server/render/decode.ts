/** Sequential frame reading through ffmpeg. */
import type { ChildProcess } from 'node:child_process';
import sharp from 'sharp';
import { mediaFile } from '../config.ts';
import { spawnTracked } from '../ffmpeg.ts';
import { toRgb } from '../video.ts';
import type { MediaRecord } from '../store.ts';

/**
 * Frames of one file starting at source time `start`, one every `speed / fps` seconds.
 * Frame k is the newest frame of the file at or before start + k * speed / fps.
 */
export class FrameStream {
  private child: ChildProcess;
  private chunks: Buffer[] = [];
  private buffered = 0;
  private ended = false;
  private wake: (() => void) | null = null;
  private index = -1;
  private current: Buffer | null = null;
  private error = '';
  readonly size: number;
  readonly width: number;
  readonly height: number;

  constructor(rec: MediaRecord, width: number, height: number, start: number, speed: number, fps: number) {
    this.width = width;
    this.height = height;
    this.size = width * height * 4;
    const seek = Math.max(0, start - 2);
    const filters = [
      'settb=AVTB',
      // A millisecond of slack absorbs rounding in the file's timestamps.
      `setpts=PTS-(${(start - seek + 0.001).toFixed(6)})/TB`,
      `fps=fps=${(fps / speed).toFixed(8)}:start_time=0:round=up`,
      toRgb(rec.info.picture!, width, height),
    ];
    this.child = spawnTracked('ffmpeg', [
      '-hide_banner', '-nostdin', '-v', 'error',
      ...(seek > 0 ? ['-ss', seek.toFixed(6)] : []),
      // Several workers decode at once; more threads each would mostly cost memory.
      '-threads', '4', '-i', mediaFile(rec.id, rec.info.file), '-map', '0:v:0', '-an', '-sn',
      '-vf', filters.join(','), '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    this.child.stdout!.on('data', (d: Buffer) => {
      this.chunks.push(d);
      this.buffered += d.length;
      if (this.buffered >= this.size * 2) this.child.stdout!.pause();
      this.wake?.();
    });
    this.child.stderr!.on('data', (d) => { this.error = (this.error + d).slice(-2000); });
    const end = () => { this.ended = true; this.wake?.(); };
    this.child.stdout!.on('end', end);
    this.child.on('error', end);
  }

  private async next(): Promise<Buffer | null> {
    while (this.buffered < this.size) {
      if (this.ended) return null;
      this.child.stdout!.resume();
      await new Promise<void>((resolve) => { this.wake = resolve; });
      this.wake = null;
    }
    const out = Buffer.allocUnsafeSlow(this.size);
    let filled = 0;
    while (filled < this.size) {
      const chunk = this.chunks[0]!;
      const take = Math.min(chunk.length, this.size - filled);
      chunk.copy(out, filled, 0, take);
      filled += take;
      if (take === chunk.length) this.chunks.shift();
      else this.chunks[0] = chunk.subarray(take);
    }
    this.buffered -= this.size;
    return out;
  }

  /** Frame k; k must not go backwards. Past the end of the file the last frame is held. */
  async frame(k: number): Promise<Buffer> {
    while (this.index < k) {
      const buf = await this.next();
      if (!buf) break;
      this.current = buf;
      this.index++;
    }
    if (!this.current) throw new Error(`No frames could be read${this.error ? `: ${this.error.trim()}` : ''}`);
    return this.current;
  }

  get position(): number { return this.index; }

  close(): void {
    this.child.kill('SIGKILL');
    this.chunks = [];
    this.current = null;
  }
}

/** Save the frame at time t of a video as a PNG, at the file's own size. */
export async function grabFrame(rec: MediaRecord, t: number, out: string): Promise<void> {
  const width = rec.info.width!;
  const height = rec.info.height!;
  const stream = new FrameStream(rec, width, height, t, 1, 30);
  try {
    let data: Buffer;
    try {
      data = await stream.frame(0);
    } catch {
      // The very end of a file has no frame of its own, so take the last one before it.
      stream.close();
      const late = new FrameStream(rec, width, height, Math.max(0, t - 0.5), 1, 30);
      try { data = await late.frame(15); } finally { late.close(); }
    }
    await sharp(data, { raw: { width, height, channels: 4 } }).png().toFile(out);
  } finally {
    stream.close();
  }
}
