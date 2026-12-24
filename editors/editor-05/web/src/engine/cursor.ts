import type { Piece, Tier } from './pieces.ts';

/** One place in one video from which pictures are decoded one after the other. */

export interface CursorEvents {
  picture(cursor: Cursor, index: number, image: VideoFrame): void;
  /** Pictures that were decoded but never came out. */
  missed(cursor: Cursor, indexes: number[]): void;
  broken(message: string): void;
}

let software = false;

export class Cursor {
  /** File and tier that is being decoded. */
  source = '';
  /** Item on the timeline this cursor works for. */
  run = '';
  /** Picture that can be fed next. Below 0 only a key picture can follow. */
  next = -1;
  /** Where the last pictures came from. The same piece loaded again may be encoded in another way. */
  piece: Piece | null = null;
  used = 0;
  lastSign = 0;
  private decoder: VideoDecoder | null = null;
  private config: VideoDecoderConfig | null = null;
  private pending = new Map<number, number>();
  private serial = 0;
  private generation = 0;
  private events: CursorEvents;

  constructor(events: CursorEvents) {
    this.events = events;
  }

  get waiting(): number {
    return this.pending.size;
  }

  isPending(index: number): boolean {
    for (const i of this.pending.values()) if (i === index) return true;
    return false;
  }

  open(source: string, stacked: boolean): void {
    this.source = source;
    this.next = -1;
    this.pending.clear();
    this.generation++;
    this.config = { codec: stacked ? 'avc1.640033' : 'avc1.64002a', optimizeForLatency: true, hardwareAcceleration: software ? 'prefer-software' : 'no-preference' };
  }

  private ensure(): VideoDecoder | null {
    if (!this.config) return null;
    if (this.decoder && this.decoder.state !== 'closed') {
      if (this.next < 0 && this.config !== this.current) {
        this.decoder.reset();
        this.decoder.configure(this.config);
        this.current = this.config;
      }
      return this.decoder;
    }
    const decoder = new VideoDecoder({
      output: (frame) => {
        const index = this.pending.get(frame.timestamp);
        this.lastSign = performance.now();
        if (index === undefined || this.decoder !== decoder) { frame.close(); return; }
        this.pending.delete(frame.timestamp);
        this.events.picture(this, index, frame);
      },
      error: (error) => {
        if (this.decoder !== decoder) return;
        this.decoder = null;
        this.next = -1;
        this.events.missed(this, [...this.pending.values()]);
        this.pending.clear();
        this.events.broken(error.message);
      },
    });
    this.config = { ...this.config, hardwareAcceleration: software ? 'prefer-software' : 'no-preference' };
    decoder.configure(this.config);
    this.decoder = decoder;
    this.current = this.config;
    this.next = -1;
    return decoder;
  }
  private current: VideoDecoderConfig | null = null;

  feed(index: number, key: boolean, data: Uint8Array<ArrayBuffer>): void {
    const decoder = this.ensure();
    if (!decoder) return;
    const timestamp = ++this.serial;
    if (this.pending.size === 0) this.lastSign = performance.now();
    this.pending.set(timestamp, index);
    decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp, data }));
    this.next = index + 1;
  }

  /** Some decoders hold pictures back until they are asked for all of them. */
  flush(): void {
    const { decoder, generation } = this;
    if (!decoder || decoder.state !== 'configured' || this.pending.size === 0) return;
    this.next = -1;
    this.lastSign = performance.now();
    const last = this.serial;
    decoder.flush().then(() => {
      if (this.generation !== generation || this.decoder !== decoder) return;
      const lost = [...this.pending].filter(([serial]) => serial <= last);
      for (const [serial] of lost) this.pending.delete(serial);
      if (lost.length > 0) this.events.missed(this, lost.map(([, index]) => index));
    }, () => undefined);
  }

  close(): void {
    const { decoder } = this;
    this.decoder = null;
    this.pending.clear();
    this.next = -1;
    if (decoder && decoder.state !== 'closed') decoder.close();
  }
}

/** Which kind of preview video this browser can play. */
export async function pickTier(): Promise<Tier> {
  if (typeof VideoDecoder === 'undefined') return 'jpeg';
  for (const hardwareAcceleration of ['no-preference', 'prefer-software'] as const) {
    try {
      const { supported } = await VideoDecoder.isConfigSupported({ codec: 'avc1.64002a', codedWidth: 1920, codedHeight: 1080, optimizeForLatency: true, hardwareAcceleration });
      if (supported) { software = hardwareAcceleration === 'prefer-software'; return 'hi'; }
    } catch { /* tried in another way */ }
  }
  return 'jpeg';
}

export const useSoftware = (): boolean => {
  const was = software;
  software = true;
  return !was;
};
