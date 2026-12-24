/** Frame-accurate decoding of the preview copies with WebCodecs. */
import { ALL_FORMATS, Input, UrlSource, VideoSampleSink, type VideoSample } from 'mediabunny';

const inputs = new Map<string, Promise<VideoSampleSink>>();

function sinkFor(mediaId: string): Promise<VideoSampleSink> {
  let p = inputs.get(mediaId);
  if (!p) {
    p = (async () => {
      const input = new Input({ source: new UrlSource(`/api/media/${mediaId}/proxy`), formats: ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error('no video');
      return new VideoSampleSink(track);
    })();
    p.catch(() => setTimeout(() => inputs.delete(mediaId), 2000));
    inputs.set(mediaId, p);
  }
  return p;
}

interface Frame { time: number; image: ImageBitmap }

const EPS = 0.001;

/** One moving read position in one file. */
export class FrameReader {
  private frames: Frame[] = [];
  private iterator: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private target = 0;
  private backward = false;
  private from = 0; // where the current decoding run began
  private ended = false;
  private pumping = false;
  private closed = false;
  private waiters: Array<() => void> = [];
  lastUsed = 0;
  failed = false;
  readonly mediaId: string;
  private onFrame: () => void;

  constructor(mediaId: string, onFrame: () => void) {
    this.mediaId = mediaId;
    this.onFrame = onFrame;
  }

  private get last(): number { return this.frames.length ? this.frames[this.frames.length - 1]!.time : -Infinity; }

  /** Is the frame for time t decoded? */
  has(t: number): boolean {
    if (!this.frames.length) return false;
    const first = this.frames[0]!.time;
    // Before the file's first frame, the first frame is the right one.
    if (first > t + EPS) return this.from <= t + EPS;
    return this.last > t + EPS || this.ended || Math.abs(this.last - t) <= EPS;
  }

  /** The best picture available for time t right now. */
  get(t: number): ImageBitmap | null {
    let best: Frame | null = null;
    for (const f of this.frames) {
      if (f.time <= t + EPS) best = f;
      else break;
    }
    return (best ?? this.frames[0])?.image ?? null;
  }

  want(t: number, backward = false): void {
    this.target = Math.max(0, t);
    this.backward = backward;
    if (!this.pumping && !this.closed) void this.pump();
  }

  /** Wait until the frame for t is there (or cannot be). */
  async ready(t: number, backward = false): Promise<void> {
    this.want(t, backward);
    const deadline = performance.now() + 4000;
    while (!this.has(Math.max(0, t)) && !this.failed && !this.closed && performance.now() < deadline) {
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
        setTimeout(resolve, 100);
      });
      this.want(t, backward);
    }
  }

  private wake(): void {
    const w = this.waiters;
    this.waiters = [];
    for (const f of w) f();
  }

  private drop(keep: (f: Frame, i: number) => boolean): void {
    this.frames = this.frames.filter((f, i) => {
      if (keep(f, i)) return true;
      f.image.close();
      return false;
    });
  }

  private async pump(): Promise<void> {
    this.pumping = true;
    try {
      const sink = await sinkFor(this.mediaId);
      while (!this.closed) {
        const t = this.target;
        const behind = this.frames.length > 0 && t + EPS < this.frames[0]!.time && this.from > t + EPS;
        const ahead = t > Math.max(this.last, this.from) + 1.2 && !this.ended;
        if (!this.iterator || behind || ahead) {
          void this.iterator?.return();
          this.drop(() => false);
          this.ended = false;
          this.from = this.backward ? Math.max(0, t - 0.5) : t;
          this.iterator = sink.samples(this.from);
        }
        const lookahead = this.backward ? 0 : 0.2;
        const enough = this.has(t) && (this.last >= t + lookahead || this.frames.length >= 40);
        if (enough || this.ended) {
          this.wake();
          if (this.target === t) break;
          continue;
        }
        const iterator: AsyncGenerator<VideoSample, void, unknown> = this.iterator;
        const next = await iterator.next();
        if (this.closed || iterator !== this.iterator) { if (!next.done) next.value.close(); continue; }
        if (next.done) {
          this.ended = true;
          this.wake();
          this.onFrame();
          continue;
        }
        const sample = next.value;
        const time = sample.timestamp;
        const video = sample.toVideoFrame();
        let image: ImageBitmap;
        try {
          image = await createImageBitmap(video);
        } finally {
          video.close();
          sample.close();
        }
        this.frames.push({ time, image });
        // Keep the frame on screen and what comes after; drop what has passed.
        const now = this.target;
        let current = -1;
        for (let i = 0; i < this.frames.length; i++) if (this.frames[i]!.time <= now + EPS) current = i;
        const keepBack = this.backward ? 30 : 0;
        if (current - keepBack > 0) this.drop((_f, i) => i >= current - keepBack);
        this.wake();
        if (time >= now - EPS) this.onFrame();
      }
    } catch (err) {
      if (!this.closed) {
        console.warn('Could not decode', this.mediaId, err);
        this.failed = true;
        this.iterator = null;
        setTimeout(() => { this.failed = false; }, 2000);
      }
    } finally {
      this.pumping = false;
      this.wake();
      this.onFrame();
    }
  }

  close(): void {
    this.closed = true;
    void this.iterator?.return();
    this.iterator = null;
    this.drop(() => false);
    this.wake();
  }
}
