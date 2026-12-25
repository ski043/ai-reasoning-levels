// One decoding cursor on a proxy file: a VideoDecoder and the decoded frames around one
// position. The caller says which frame it wants now and which range to have ready; the
// reader feeds the decoder, starting at a key frame only when it has to, and closes every
// frame that falls out of the range it was told to keep.
import { BrokenProxy } from './proxyFile.ts';
import type { ProxyFile } from './proxyFile.ts';

const MAX_IN_FLIGHT = 24;
/** frames a decoder may hold back until more input arrives */
const LAG = 2;

export interface Window {
  /** the frame to show now */
  want: number;
  /** frames to have decoded, inclusive */
  lo: number;
  hi: number;
  /** frames that may stay in memory, inclusive */
  keepLo: number;
  keepHi: number;
}

/** number of VideoFrames currently held by all readers (for leak checks) */
export const liveFrames = { count: 0 };

export class VideoReader {
  readonly file: ProxyFile;
  /** which timeline item this cursor serves */
  key = '';
  used = 0;
  private decoder: VideoDecoder | null = null;
  private frames = new Map<number, VideoFrame>();
  /** frames fed to the decoder that have not come out yet, in decode order */
  private pending: number[] = [];
  /** next frame to feed; -1 when the decoder needs a key frame */
  private next = -1;
  private win: Window = { want: 0, lo: 0, hi: 0, keepLo: 0, keepHi: 0 };
  /** the frame last handed out; kept until the wanted one is there */
  private shown = -1;
  private flushing = false;
  private fetching = false;
  private stall: ReturnType<typeof setTimeout> | null = null;
  private errors = 0;
  private shortReads = 0;
  /** times the decoder swallowed the wanted frame */
  private swallowed = 0;
  /** trimmed: nothing is decoded until the cursor is aimed again */
  private resting = false;
  private closed = false;
  private changed: () => void;

  constructor(file: ProxyFile, changed: () => void) {
    this.file = file;
    this.changed = changed;
  }

  aim(win: Window) {
    const last = this.file.frames - 1;
    const clamp = (v: number) => Math.max(0, Math.min(last, v));
    this.win = { want: clamp(win.want), lo: clamp(win.lo), hi: clamp(win.hi), keepLo: clamp(win.keepLo), keepHi: Math.max(0, win.keepHi) };
    this.resting = false;
    this.evict();
    this.pump();
  }

  has(i: number): boolean {
    return this.frames.has(i);
  }

  /** decoded or on its way */
  covers(i: number): boolean {
    return this.frames.has(i) || this.pending.includes(i);
  }

  get frameCount(): number {
    return this.frames.size;
  }

  get(i: number): VideoFrame | null {
    const f = this.frames.get(i);
    if (f) this.shown = i;
    return f ?? null;
  }

  /** the closest decoded frame, preferring one on the side playback comes from */
  nearest(i: number, forward: boolean): { index: number; frame: VideoFrame } | null {
    let before = -1, after = -1;
    for (const k of this.frames.keys()) {
      if (k <= i && (before < 0 || k > before)) before = k;
      if (k >= i && (after < 0 || k < after)) after = k;
    }
    const index = forward ? (before >= 0 ? before : after) : after >= 0 ? after : before;
    return index < 0 ? null : { index, frame: this.frames.get(index)! };
  }

  close() {
    this.closed = true;
    if (this.stall) clearTimeout(this.stall);
    this.stall = null;
    for (const f of this.frames.values()) this.release(f);
    this.frames.clear();
    this.pending = [];
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = null;
  }

  /** let go of the pictures of a cursor that is resting; the decoder stays set up */
  trim() {
    for (const f of this.frames.values()) this.release(f);
    this.frames.clear();
    // frames still coming out of the decoder are dropped, and must not be asked for again
    this.resting = true;
    this.win = { ...this.win, keepLo: 0, keepHi: -1 };
  }

  private release(f: VideoFrame) {
    f.close();
    liveFrames.count--;
  }

  private evict() {
    const { keepLo, keepHi, want } = this.win;
    const got = this.frames.has(want);
    for (const [i, f] of this.frames) {
      if ((i >= keepLo && i <= keepHi) || (!got && i === this.shown)) continue;
      this.release(f);
      this.frames.delete(i);
    }
  }

  private ensureDecoder(): boolean {
    if (this.decoder && this.decoder.state === 'configured') return true;
    try {
      const decoder: VideoDecoder = new VideoDecoder({
        output: (frame) => this.output(decoder, frame),
        error: (e) => this.failed(decoder, e),
      });
      decoder.configure(this.config());
      decoder.ondequeue = () => this.pump();
      this.decoder = decoder;
      this.pending = [];
      this.next = -1;
      return true;
    } catch (e) {
      console.warn('cannot decode preview', e);
      this.file.fail();
      return false;
    }
  }

  private config(): VideoDecoderConfig {
    return { ...this.file.config!, hardwareAcceleration: this.errors ? 'prefer-software' : 'no-preference' };
  }

  private output(from: VideoDecoder, frame: VideoFrame) {
    liveFrames.count++;
    const i = frame.timestamp;
    const at = this.pending.indexOf(i);
    if (from !== this.decoder || this.closed || at < 0) return this.release(frame);
    const skipped = this.pending.splice(0, at + 1);
    // a damaged file can make a decoder drop a frame without an error: do not try forever
    const lost = skipped.indexOf(this.win.want);
    if (lost >= 0 && lost < at && ++this.swallowed > 5) {
      this.release(frame);
      return this.file.fail();
    }
    this.errors = 0;
    const { keepLo, keepHi, lo, hi, want } = this.win;
    if (i >= keepLo && i <= keepHi && !this.frames.has(i)) {
      this.frames.set(i, frame);
      if (i === want) {
        this.swallowed = 0;
        this.evict();
      }
      if (i === want || (i >= lo && i <= hi)) this.changed();
    } else this.release(frame);
    this.pump();
  }

  private failed(from: VideoDecoder, error: DOMException) {
    if (from !== this.decoder || this.closed) return;
    console.warn('video decoder error', error);
    this.decoder = null;
    this.pending = [];
    this.next = -1;
    this.flushing = false;
    if (++this.errors >= 3) this.file.fail();
    else setTimeout(() => this.pump(), 30);
  }

  private pump() {
    if (this.closed || this.resting || this.flushing || this.fetching || this.file.state !== 'ready') return;
    const { want, lo, hi } = this.win;
    const inFlight = new Set(this.pending);
    let first = -1, last = -1;
    for (let i = lo; i <= hi; i++) {
      if (this.frames.has(i) || inFlight.has(i)) continue;
      if (first < 0) first = i;
      last = i;
    }
    if (!this.frames.has(want) && !inFlight.has(want)) {
      first = want;
      last = Math.max(last, want);
    }
    if (first < 0) return this.settle();
    if (!this.ensureDecoder()) return;
    const decoder = this.decoder!;
    const key = this.file.keyBefore(first);
    // carry on from where we are unless the frame is behind us or a key frame is closer
    if (this.next < 0 || first < this.next || key > this.next + 1) {
      // jumping while a lot of now useless work is queued: throw it away
      if (decoder.decodeQueueSize > 6 && !inFlight.has(want)) {
        decoder.reset();
        decoder.configure(this.config());
        this.pending = [];
      }
      this.next = key;
    }
    const end = Math.min(this.file.frames - 1, last + LAG);
    while (this.next <= end && this.pending.length < MAX_IN_FLIGHT) {
      const data = this.file.sample(this.next);
      if (!data) return this.fetch(this.next, Math.min(this.file.frames - 1, end + 45));
      try {
        decoder.decode(new EncodedVideoChunk({ type: this.file.isKey(this.next) ? 'key' : 'delta', timestamp: this.next, data }));
      } catch (e) {
        this.failed(decoder, e as DOMException);
        return;
      }
      this.pending.push(this.next);
      this.next++;
    }
    this.settle();
  }

  private fetch(from: number, to: number) {
    this.fetching = true;
    const retry = () => {
      setTimeout(() => {
        this.fetching = false;
        this.pump();
      }, 500);
    };
    this.file.load(from, to).then(
      () => {
        if (this.closed) return;
        if (this.file.sample(from)) {
          this.fetching = false;
          return this.pump();
        }
        // the server has less than the index promises
        this.file.forget(from);
        if (++this.shortReads >= 2) this.file.fail();
        else retry();
      },
      (e) => {
        if (this.closed) return;
        if (e instanceof BrokenProxy) return this.file.fail();
        console.warn('preview data did not arrive, retrying', e);
        retry();
      },
    );
  }

  /** get frames out of the decoder that do not come by themselves */
  private settle() {
    const decoder = this.decoder;
    if (!decoder || !this.pending.length) return;
    if (this.next >= this.file.frames && decoder.decodeQueueSize === 0) return this.flush();
    if (!this.stall && !this.frames.has(this.win.want) && this.pending.includes(this.win.want)) {
      this.stall = setTimeout(() => {
        this.stall = null;
        if (this.closed || this.flushing || this.frames.has(this.win.want) || !this.pending.includes(this.win.want)) return;
        if (this.decoder && this.decoder.decodeQueueSize === 0) this.flush();
        else this.settle();
      }, 50);
    }
  }

  private flush() {
    const decoder = this.decoder;
    if (!decoder || this.flushing) return;
    this.flushing = true;
    const done = () => {
      if (decoder !== this.decoder || this.closed) return;
      this.flushing = false;
      // after a flush the decoder starts again at a key frame
      this.next = -1;
      this.pending = [];
      this.pump();
    };
    decoder.flush().then(done, done);
  }
}
