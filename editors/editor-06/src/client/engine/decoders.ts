// Turns compressed preview frames into bitmaps, with a small pool of decoders.
//
// Every picture is copied into a bitmap as soon as it comes out, so no decoder ever waits for frames to be given back,
// and drawing a bitmap again and again costs next to nothing. Previews have no B-frames: pictures come out in the
// order they go in, and a decoder can jump to any key frame of the same kind of video without being emptied first.
import { getMedia } from '../state/store';
import type { SegmentRef, SegmentStore, Segment } from './segment-store';
import { unstack } from './stacked';
import { keyFrameBefore, segmentOf, videoInfo, type VideoInfo } from './video-info';

export interface FrameWant { mediaId: string; frame: number }
export const frameKey = (w: FrameWant): string => `${w.mediaId}/${w.frame}`;

interface DecoderHost {
  segments: SegmentStore;
  /** The picture is still of use. */
  isWanted(key: string): boolean;
  store(want: FrameWant, image: ImageBitmap): void;
  /** Something was finished, so there may be room for more. */
  changed(): void;
}

/** How a file is decoded. After an error it goes on with the next way. */
const WAYS = ['no-preference', 'prefer-software', 'mjpeg'] as const;
type Way = 0 | 1 | 2;
const MJPEG: Way = 2;

const isStacked = (mediaId: string): boolean => { const m = getMedia(mediaId); return !!m && !!videoInfo(m)?.stacked; };

const LANES = 5;
/** A lane takes more work while fewer frames than this are inside. */
const DEEP = 16;
const JPEGS = 8;
/** Some decoders keep frames back until they are emptied. */
const PATIENCE = 300;
const GIVE_UP = 4000;

interface Job extends FrameWant { stamp: number }

/** One decoder and where it stands. */
interface Lane {
  decoder: VideoDecoder | null;
  setup: string;
  mediaId: string;
  /** The frame it can take next without starting at a key frame. -1: none. */
  next: number;
  inside: Job[];
  usedAt: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

export class Decoders {
  /** VideoFrames that are open right now. For tests. */
  openFrames = 0;
  #lanes: Lane[] = [];
  #ways = new Map<string, Way>();
  #first: Way = typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined' ? MJPEG : 0;
  /** Whether a setup works; undefined while the browser is asked. */
  #supported = new Map<string, boolean | undefined>();
  #busy = new Set<string>();
  #lost = new Set<string>();
  #jpegs = 0;
  #stamp = 0;

  constructor(private readonly host: DecoderHost) {}

  segmentFor(v: VideoInfo, frame: number): SegmentRef { return { mediaId: v.id, codec: this.#way(v.id) === MJPEG ? 'mjpeg' : 'h264', n: segmentOf(v, frame) }; }
  /** No way of decoding this one is left. */
  isLost(want: FrameWant): boolean { return this.#lost.has(frameKey(want)); }
  get usesMjpeg(): boolean { return this.#first === MJPEG; }

  forgive(mediaId: string): void {
    for (const key of this.#lost) if (key.startsWith(`${mediaId}/`)) this.#lost.delete(key);
  }

  /** Starts decoding, most urgent first. Whatever is stored, being decoded, not loaded yet or lost must be skipped by the caller or is skipped here. */
  pump(wants: FrameWant[]): void {
    if (!wants.length) return;
    const places = new Map(wants.map((w, i) => [frameKey(w), i]));
    for (const [i, want] of wants.entries()) {
      const key = frameKey(want), media = getMedia(want.mediaId), v = media && videoInfo(media);
      if (!v || this.#busy.has(key) || this.#lost.has(key)) continue;
      const ref = this.segmentFor(v, want.frame), segment = this.host.segments.get(ref);
      if (!segment) continue;
      if (ref.codec === 'mjpeg') { this.#jpeg(v, want, segment); continue; }
      if (!this.#prepared(v, segment)) continue;
      const lane = this.#laneFor(v, want, i, places);
      if (lane) this.#feed(lane, v, want, segment);
    }
  }

  #way(mediaId: string): Way { return Math.max(this.#first, this.#ways.get(mediaId) ?? 0) as Way; }
  #nextWay(mediaId: string): void { this.#ways.set(mediaId, Math.min(MJPEG, this.#way(mediaId) + 1) as Way); }

  #setupOf(v: VideoInfo, segment: Segment): VideoDecoderConfig {
    return { codec: segment.setup?.codec ?? 'avc1.640028', optimizeForLatency: true, hardwareAcceleration: WAYS[this.#way(v.id)] as HardwareAcceleration };
  }
  /** Asks the browser once whether it can decode this. False while there is no answer. */
  #prepared(v: VideoInfo, segment: Segment): boolean {
    const config = this.#setupOf(v, segment), key = JSON.stringify(config);
    if (this.#supported.get(key)) return true;
    if (this.#supported.has(key)) { if (this.#supported.get(key) === false) { this.#nextWay(v.id); this.host.changed(); } return false; }
    this.#supported.set(key, undefined);
    VideoDecoder.isConfigSupported(config).then((r) => !!r.supported, () => false).then((ok) => { this.#supported.set(key, ok); this.host.changed(); });
    return false;
  }

  // -------------------------------------------------------------- choosing a decoder

  /** A decoder that stands right before the frame, or else the one that is least useful where it stands. */
  #laneFor(v: VideoInfo, want: FrameWant, urgency: number, places: Map<string, number>): Lane | null {
    const start = keyFrameBefore(v, want.frame);
    const here = this.#lanes.filter((l) => l.mediaId === v.id && l.next >= start && l.next <= want.frame);
    if (here.length) { const best = here.reduce((a, b) => (b.next > a.next ? b : a)); return best.inside.length < DEEP ? best : null; }
    let choice: Lane | null = null, least = urgency;
    for (const l of this.#lanes) {
      if (l.inside.length >= DEEP) continue;
      // The place in the list of what this decoder would do next; Infinity when nobody needs that.
      const use = l.next < 0 ? Infinity : places.get(`${l.mediaId}/${l.next}`) ?? Infinity;
      if (use > least || (use === least && choice && l.usedAt < choice.usedAt)) { choice = l; least = use; }
    }
    if ((!choice || least < Infinity || choice.inside.length) && this.#lanes.length < LANES) {
      choice = { decoder: null, setup: '', mediaId: '', next: -1, inside: [], usedAt: 0, timer: undefined };
      this.#lanes.push(choice);
    }
    return choice;
  }

  // -------------------------------------------------------------- WebCodecs

  #feed(lane: Lane, v: VideoInfo, want: FrameWant, segment: Segment): void {
    const start = keyFrameBefore(v, want.frame), base = segmentOf(v, want.frame) * v.perSegment;
    try {
      this.#open(lane, this.#setupOf(v, segment), segment);
      const from = lane.mediaId === v.id && lane.next >= start && lane.next <= want.frame ? lane.next : start;
      for (let frame = from; frame <= want.frame; frame++) {
        const data = segment.frames[frame - base];
        if (!data) throw new Error(`Segment ${segmentOf(v, frame)} of ${v.id} is too short`);
        const job: Job = { mediaId: v.id, frame, stamp: ++this.#stamp };
        lane.decoder!.decode(new EncodedVideoChunk({ type: frame === start ? 'key' : 'delta', timestamp: job.stamp, data }));
        lane.inside.push(job);
        this.#busy.add(frameKey(job));
      }
      lane.mediaId = v.id;
      lane.next = want.frame + 1;
      lane.usedAt = performance.now();
      this.#watch(lane);
    } catch (e) { this.#broke(lane, e, v.id); }
  }

  #open(lane: Lane, config: VideoDecoderConfig, segment: Segment): void {
    const setup = `${config.hardwareAcceleration} ${segment.setup?.parameters}`;
    if (lane.decoder?.state === 'configured' && lane.setup === setup) return;
    if (lane.decoder?.state !== 'configured') {
      lane.decoder = new VideoDecoder({
        output: (picture) => { this.openFrames++; void this.#take(lane, decoder, picture); },
        error: (e) => { if (lane.decoder === decoder) this.#broke(lane, e); },
      });
    }
    const decoder = lane.decoder;
    decoder.configure(config);
    lane.setup = setup;
    lane.next = -1;
  }

  async #take(lane: Lane, decoder: VideoDecoder, picture: VideoFrame): Promise<void> {
    try {
      if (lane.decoder !== decoder) return;
      const at = lane.inside.findIndex((j) => j.stamp === picture.timestamp);
      if (at < 0) return;
      // Whatever went in before and did not come out was dropped by the decoder.
      const [job] = lane.inside.splice(0, at + 1).reverse(), key = frameKey(job);
      this.#watch(lane);
      try {
        if (this.host.isWanted(key)) this.host.store(job, isStacked(job.mediaId) ? await unstack(picture) : await createImageBitmap(picture));
      } catch (e) {
        console.error('A decoded picture could not be copied', e);
        this.#lost.add(key);
      } finally { this.#busy.delete(key); }
    } finally {
      picture.close();
      this.openFrames--;
      this.host.changed();
    }
  }

  /** Looks after decoders that keep pictures to themselves, or hang. */
  #watch(lane: Lane): void {
    clearTimeout(lane.timer);
    if (!lane.inside.length) return;
    const decoder = lane.decoder;
    lane.timer = setTimeout(() => {
      if (lane.decoder !== decoder || decoder?.state !== 'configured') return;
      lane.next = -1;
      lane.timer = setTimeout(() => { if (lane.decoder === decoder && lane.inside.length) this.#broke(lane, new Error('The decoder does not answer')); }, GIVE_UP);
      decoder.flush().then(() => {
        if (lane.decoder === decoder && lane.inside.length) this.#broke(lane, new Error('Pictures are missing'));
      }, () => { /* reported through the error callback */ });
    }, PATIENCE);
  }

  /** `mediaId`: the file it happened with, when no frame of it is inside yet. */
  #broke(lane: Lane, e: unknown, mediaId?: string): void {
    const inside = lane.inside;
    this.#close(lane);
    this.#lanes = this.#lanes.filter((l) => l !== lane);
    for (const job of inside) this.#busy.delete(frameKey(job));
    // Browsers take decoders away from pages in the background. That says nothing about the file.
    const reclaimed = e instanceof DOMException && e.name === 'QuotaExceededError';
    const blame = mediaId ?? inside[0]?.mediaId;
    if (!reclaimed && blame) {
      console.warn(`Decoding with ${WAYS[this.#way(blame)]} failed, trying another way.`, e);
      this.#nextWay(blame);
    }
    this.host.changed();
  }

  #close(lane: Lane): void {
    clearTimeout(lane.timer);
    const { decoder } = lane;
    lane.decoder = null;
    lane.inside = [];
    if (decoder && decoder.state !== 'closed') decoder.close();
  }

  // -------------------------------------------------------------- pictures one by one

  #jpeg(v: VideoInfo, want: FrameWant, segment: Segment): void {
    if (this.#jpegs >= JPEGS) return;
    const key = frameKey(want), data = segment.frames[want.frame % v.perSegment];
    if (!data) { this.#lost.add(key); return; }
    this.#jpegs++;
    this.#busy.add(key);
    createImageBitmap(new Blob([data as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })).then(async (image) => {
      if (!v.stacked) return image;
      try { return await unstack(image); } finally { image.close(); }
    }).then((image) => this.host.store(want, image), () => { this.#lost.add(key); }).finally(() => {
      this.#jpegs--;
      this.#busy.delete(key);
      this.host.changed();
    });
  }
}
