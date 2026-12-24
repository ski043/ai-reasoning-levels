// Decodes proxy frames on request with WebCodecs, forwards or backwards.

import type { ProxyStream } from './proxy.ts';

/** How many frames to have ready beyond the one on screen. */
const AHEAD = 6;

type Picture = VideoFrame | ImageBitmap;

export class FrameDecoder {
  private stream: ProxyStream;
  private decoder: VideoDecoder | null = null;
  private frames = new Map<number, Picture>();
  /** Fed to the decoder and not yet out. */
  private inFlight = new Set<number>();
  private next = -1;
  private target = 0;
  private backwards = false;
  private generation = 0;
  private waiting = false;
  private flushed = false;
  private errors = 0;
  private onFrame: () => void;
  closed = false;

  constructor(stream: ProxyStream, onFrame: () => void) {
    this.stream = stream;
    this.onFrame = onFrame;
  }

  /** The frame if it is decoded; otherwise null, and it is on its way. */
  get(n: number, backwards = false): Picture | null {
    if (this.closed) return null;
    this.target = n;
    this.backwards = backwards;
    this.trim();
    this.pump();
    return this.frames.get(n) ?? null;
  }

  has(n: number): boolean {
    return this.frames.has(n);
  }

  /** The decoded frame closest to n, to show while the right one is being made. */
  nearest(n: number): { frame: Picture; index: number } | null {
    let best: { frame: Picture; index: number } | null = null;
    for (const [index, frame] of this.frames) if (!best || Math.abs(index - n) < Math.abs(best.index - n)) best = { frame, index };
    return best;
  }

  private trim(): void {
    const t = this.target;
    // Backwards we keep the whole group of pictures, or every step would decode it again.
    const lo = this.backwards ? this.stream.keyBefore(t) : t - 1;
    const hi = this.backwards ? t + 1 : t + AHEAD + 1;
    for (const [i, f] of this.frames) {
      if (i < lo || i > hi) {
        // Keep one stale frame so there is something to show during a jump.
        if (this.frames.size === 1) break;
        f.close();
        this.frames.delete(i);
      }
    }
  }

  private reset(at: number): void {
    this.generation++;
    this.inFlight.clear();
    this.flushed = false;
    const info = this.stream.info!;
    if (!this.decoder || this.decoder.state === 'closed') {
      this.decoder = new VideoDecoder({
        output: (frame) => this.output(frame),
        error: (e) => {
          console.warn('video decoder', e.message);
          this.errors++;
          this.decoder = null;
          this.next = -1;
          if (this.errors < 5) queueMicrotask(() => this.pump());
        },
      });
    } else this.decoder.reset();
    this.decoder.configure({ codec: info.codec, codedWidth: info.width, codedHeight: info.height, optimizeForLatency: true });
    this.next = at;
  }

  private output(frame: VideoFrame): void {
    // The timestamp carries generation and frame number.
    const generation = Math.floor(frame.timestamp / 1e7);
    const index = frame.timestamp % 1e7;
    if (generation !== this.generation || this.closed) {
      frame.close();
      return;
    }
    this.inFlight.delete(index);
    const lo = this.backwards ? this.stream.keyBefore(this.target) : this.target - 1;
    if (index < lo || (this.backwards && index > this.target + 1)) {
      // Needed only to get to the target.
      frame.close();
    } else if (this.backwards) {
      // Holding many VideoFrames stalls hardware decoders, so copy.
      void createImageBitmap(frame).then((bitmap) => {
        frame.close();
        if (this.closed || generation !== this.generation) return bitmap.close();
        this.keep(index, bitmap);
      });
      return;
    } else this.keep(index, frame);
    this.pump();
  }

  private keep(index: number, picture: Picture): void {
    this.frames.get(index)?.close();
    this.frames.set(index, picture);
    if (index === this.target) this.onFrame();
    this.pump();
  }

  private pump(): void {
    const info = this.stream.info;
    if (this.closed || this.waiting || this.errors >= 5) return;
    if (!info) return this.after(this.stream.refresh());
    const total = info.complete ? this.stream.available : info.frames;
    const target = Math.min(this.target, total - 1);
    if (target < 0) return;
    if (target >= this.stream.available) return this.after(this.stream.refresh());

    const have = this.frames.has(target) || this.inFlight.has(target);
    const key = this.stream.keyBefore(target);
    // Start over if the target is behind us, or a later key frame gets there sooner.
    if (this.next < 0 || (!have && (target < this.next || key > this.next))) {
      this.reset(key);
    }
    const until = this.backwards ? target : target + AHEAD;
    while (this.next <= until && this.decoder && this.decoder.decodeQueueSize < 16) {
      if (this.next >= this.stream.available) {
        if (!info.complete) return this.after(this.stream.refresh());
        break;
      }
      const data = this.stream.chunk(this.next);
      if (!data) return this.after(this.stream.wait(this.next));
      if (this.flushed) {
        this.reset(this.stream.keyBefore(this.next));
        continue;
      }
      this.inFlight.add(this.next);
      this.decoder.decode(new EncodedVideoChunk({ type: this.stream.isKey(this.next) ? 'key' : 'delta', timestamp: this.generation * 1e7 + this.next, data }));
      this.next++;
    }
    // Some decoders hold the last frames back until told that nothing follows.
    const atEnd = info.complete && this.next >= this.stream.available;
    if (this.decoder && !this.flushed && this.inFlight.size && (atEnd || this.backwards) && this.next > target) {
      this.flushed = true;
      this.decoder.flush().catch(() => {});
    }
  }

  private after(p: Promise<unknown>): void {
    this.waiting = true;
    void p.then(() => {
      this.waiting = false;
      this.pump();
    });
  }

  close(): void {
    this.closed = true;
    for (const f of this.frames.values()) f.close();
    this.frames.clear();
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = null;
  }
}
