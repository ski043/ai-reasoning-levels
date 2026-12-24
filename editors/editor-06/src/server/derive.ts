// Everything computed from uploaded files: sound data, preview segments, filmstrips, posters.
//
// Background work goes through each item in batches, taking turns, with low priority. What an editor asks for goes
// first and is shared between everybody who asks for the same thing. A video's progress is what lies on disk, so work
// goes on after a restart without any extra bookkeeping.
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { segmentCount, stripCount } from '@shared/segments';
import type { MediaItem } from '@shared/types';
import { HttpError, isAbort, isShortage, logError } from './errors';
import { exists, TempFiles } from './files';
import type { SourceInfo } from './ffmpeg';
import { Pool, Shared } from './pool';
import { encodeSegments, fullFrame, makeStrip, posterFrame, stripSegments, videoSource, type PreviewCodec, type VideoSource } from './previews';
import { runTask } from './worker';

/** What this module needs from the media store. */
export interface MediaRecords {
  item(id: string): MediaItem | undefined;
  source(id: string): SourceInfo;
  original(id: string): string;
  /** What ffmpeg reads. */
  decode(id: string): string;
  folder(id: string): string;
  tables: string;
  /** Rejects when so many bytes would fill the disk. */
  need(bytes: number): Promise<void>;
  /** Saves the change and tells the editors. */
  update(id: string, patch: { loudness?: number | null; peak?: number | null; derived?: Partial<MediaItem['derived']> }): void;
}

/** Segments per ffmpeg run in the background: about 30 s of video. */
const BATCH = 15;
const BACKGROUND_RUNS = 2;
/** Segments per run when an editor is waiting. */
const URGENT_BATCH = 4;
const URGENT_RUNS = 4;
/** Filmstrips may use all but this many of the urgent runs, so playback always gets one. */
const KEEP_FOR_PLAYBACK = 2;
/** A waiting editor uses a running background batch if that reaches the segment within so many segments. */
const SOON = 3;
/** With a full disk, background work looks again after so many ms whether there is room. */
const LOOK_AGAIN = 15_000;

interface Want { id: string; codec: PreviewCodec; n: number; forStrip: boolean; resolve: (path: string) => void; reject: (e: unknown) => void }
interface Batch { id: string; codec: PreviewCodec; next: number; end: number; urgent: boolean; stop: AbortController }
/** What is on disk of one video. */
interface Shelf { segments: Set<number>; strips: Set<number>; segmentTotal: number; stripTotal: number }

export class Derive {
  private stopped = false;
  private sounds = new Pool(2);
  private small = new Pool(4);
  private soundJobs = new Shared<string>();
  private segmentJobs = new Shared<string>();
  private smallJobs = new Shared<string>();
  private wants: Want[] = [];
  private batches = new Set<Batch>();
  private shelves = new Map<string, Shelf>();
  /** Videos with background work left; the first one is next. */
  private queue: string[] = [];
  /** Items background work is for: enqueued and not dropped since. */
  private active = new Set<string>();
  /** Videos whose turn it is right now. */
  private stepping = new Set<string>();
  private soundPart = new Map<string, number>();
  private told = new Map<string, number>();
  /** Items whose background work had to wait for room on the disk. */
  private waiting = new Set<string>();
  private lookAgain: NodeJS.Timeout | undefined;

  constructor(private readonly media: MediaRecords, private readonly temp: TempFiles) {}

  // -------------------------------------------------------------- paths

  pcmPath(id: string) { return join(this.media.folder(id), 'audio.pcm'); }
  peaksPath(id: string) { return join(this.media.folder(id), 'peaks.bin'); }
  posterPath(id: string) { return join(this.media.folder(id), 'poster.jpg'); }
  segmentPath(id: string, codec: PreviewCodec, n: number) { return join(this.media.folder(id), codec, `${n}.bin`); }
  stripPath(id: string, n: number) { return join(this.media.folder(id), 'strips', `${n}.jpg`); }

  // -------------------------------------------------------------- background

  /** After an upload, a restore or a restart: does whatever is still missing. */
  async enqueue(id: string) {
    const item = this.media.item(id);
    if (!item) return;
    this.active.add(id);
    if (item.hasAudio && !(item.derived.audio === 'ready' && (await exists(this.pcmPath(id))) && (await exists(this.peaksPath(id))))) {
      if (item.derived.audio !== 'pending') this.media.update(id, { derived: { audio: 'pending' } });
      this.sound(id, false).catch((e) => this.stumble(id, `sound of ${item.name}`, e));
    }
    if (item.type === 'video') {
      this.poster(id).catch((e) => this.stumble(id, `poster of ${item.name}`, e));
      const shelf = await this.shelf(id, true);
      if (complete(shelf)) this.tell(id, true);
      else {
        if (item.derived.video !== 'pending') this.media.update(id, { derived: { video: 'pending' } });
        if (!this.queue.includes(id) && !this.stepping.has(id)) this.queue.push(id);
        this.pump();
      }
    }
  }

  /** The item is gone, and so is all work for it. */
  drop(id: string) {
    this.active.delete(id);
    this.waiting.delete(id);
    for (const b of this.batches) if (b.id === id) b.stop.abort();
    this.settle((w) => w.id === id, (w) => w.reject(deleted()));
    this.queue = this.queue.filter((q) => q !== id);
    this.shelves.delete(id);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.lookAgain);
    for (const b of this.batches) b.stop.abort();
  }

  private pump() {
    while (!this.stopped && this.stepping.size < BACKGROUND_RUNS && this.queue.length && !this.wants.length) {
      const id = this.queue.shift()!;
      this.stepping.add(id);
      // Broken off because it was deleted; if it has come back since, there is still work to do.
      this.step(id).catch((e) => { this.giveUp(id, e); return isAbort(e); }).then((more) => {
        this.stepping.delete(id);
        if (more && this.active.has(id)) this.queue.push(id);
        this.pump();
      });
    }
  }

  private giveUp(id: string, e: unknown) {
    const item = this.media.item(id);
    if (item && this.stumble(id, `previews of ${item.name}`, e)) this.media.update(id, { derived: { video: 'failed' } });
  }

  /** True when the file is to blame. Work that only lacked room goes on by itself once there is some. */
  private stumble(id: string, what: string, e: unknown): boolean {
    if (this.stopped || isAbort(e) || !this.active.has(id)) return false;
    if (!isShortage(e)) { logError(what, e); return true; }
    if (!this.waiting.has(id)) logError(`${what} waits for room`, e);
    this.waiting.add(id);
    this.lookAgain ??= setTimeout(() => {
      this.lookAgain = undefined;
      for (const one of this.waiting) void this.enqueue(one);
    }, LOOK_AGAIN).unref();
    return false;
  }

  /** One batch of segments, or the filmstrips that have become possible. False when nothing is left. */
  private async step(id: string): Promise<boolean> {
    if (!this.active.has(id)) return false;
    const shelf = await this.shelf(id);
    const source = this.source(id);
    const strips: number[] = [];
    for (let n = 0; n < shelf.stripTotal && strips.length < 4; n++) {
      if (shelf.strips.has(n)) continue;
      const [a, b] = stripSegments(source, n);
      let ready = true;
      for (let i = a; i <= b; i++) ready &&= shelf.segments.has(i);
      if (ready) strips.push(n);
    }
    if (strips.length) {
      await Promise.all(strips.map((n) => this.strip(id, n)));
    } else {
      let first = 0;
      while (first < shelf.segmentTotal && shelf.segments.has(first)) first++;
      let end = first;
      while (end < shelf.segmentTotal && end - first < BATCH && !shelf.segments.has(end)) end++;
      if (end > first) await this.runBatch({ id, codec: 'h264', next: first, end, urgent: false, stop: new AbortController() });
    }
    this.tell(id, true);
    return !complete(shelf);
  }

  private async shelf(id: string, fresh = false): Promise<Shelf> {
    const known = this.shelves.get(id);
    if (known && !fresh) return known;
    const item = this.media.item(id)!;
    const numbers = async (folder: string, ext: string) => {
      const names = await readdir(join(this.media.folder(id), folder)).catch(() => [] as string[]);
      return new Set(names.filter((f) => f.endsWith(ext)).map((f) => Number(f.slice(0, -ext.length))));
    };
    const shelf: Shelf = {
      segments: await numbers('h264', '.bin'), strips: await numbers('strips', '.jpg'),
      segmentTotal: segmentCount(item.duration!, item.previewFps!), stripTotal: stripCount(item.duration!),
    };
    this.shelves.set(id, shelf);
    return shelf;
  }

  /** Publishes progress, at most twice a second unless something important happened. */
  private tell(id: string, now = false) {
    if (!now && Date.now() - (this.told.get(id) ?? 0) < 500) return;
    const item = this.media.item(id);
    if (!item) return;
    this.told.set(id, Date.now());
    const shelf = this.shelves.get(id);
    const audio = item.derived.audio === 'pending' ? this.soundPart.get(id) ?? 0 : 1;
    const video = item.type !== 'video' ? 1 : shelf ? 0.9 * (shelf.segments.size / shelf.segmentTotal) + 0.1 * (shelf.strips.size / shelf.stripTotal) : 0;
    const share = item.type !== 'video' ? 1 : item.hasAudio ? 0.15 : 0;
    const progress = Math.min(1, Math.round((share * audio + (1 - share) * video) * 1000) / 1000);
    const state = item.type === 'video' && shelf && complete(shelf) ? 'ready' as const : item.derived.video;
    if (progress !== item.derived.progress || state !== item.derived.video) this.media.update(id, { derived: { progress, video: state } });
  }

  // -------------------------------------------------------------- sound

  /** Path of the decoded sound, decoding it before everything else if it is missing. */
  async ensurePcm(id: string): Promise<string> {
    if ((await exists(this.pcmPath(id))) && (await exists(this.peaksPath(id)))) return this.pcmPath(id);
    return this.sound(id, true);
  }

  private sound(id: string, urgent: boolean): Promise<string> {
    const { audio } = this.media.source(id);
    if (!audio) return Promise.reject(new HttpError(404, `${this.media.item(id)?.name ?? 'This file'} has no sound.`));
    const job = this.soundJobs.get(id, undefined, () => this.sounds.run(async () => {
      const { duration } = this.media.item(id)!;
      const pcm = this.temp.path('audio.pcm'), peaks = this.temp.path('peaks.bin');
      try {
        const frames = Math.ceil(duration! * 48_000);
        await this.media.need(frames * 4);
        const result = await runTask({ kind: 'sound', input: this.media.decode(id), audio, frames, pcm, peaks }, {
          timeout: 3_600_000,
          onProgress: (part) => { this.soundPart.set(id, part); this.tell(id); },
        });
        await rename(peaks, this.peaksPath(id));
        await rename(pcm, this.pcmPath(id));
        this.media.update(id, { ...result, derived: { audio: 'ready' } });
        this.tell(id, true);
        return this.pcmPath(id);
      } catch (e) {
        if (!this.stopped && !isShortage(e)) this.media.update(id, { derived: { audio: 'failed' } });
        throw e;
      } finally {
        this.soundPart.delete(id);
        await Promise.all([rm(pcm, { force: true }), rm(peaks, { force: true })]);
      }
    }, { key: id }));
    if (urgent) this.sounds.hurry(id);
    return job;
  }

  // -------------------------------------------------------------- segments

  /** Path of preview segment `n`, made now if it is missing. */
  async segment(id: string, codec: PreviewCodec, n: number, signal?: AbortSignal, forStrip = false): Promise<string> {
    const item = this.videoItem(id);
    if (n >= segmentCount(item.duration!, item.previewFps!)) throw new HttpError(404, `${item.name} has no preview segment ${n}.`);
    const path = this.segmentPath(id, codec, n);
    if (await exists(path)) return path;
    return this.segmentJobs.get(`${id}/${codec}/${n}`, signal, (s) => new Promise((resolve, reject) => {
      const want: Want = { id, codec, n, forStrip, resolve, reject };
      this.wants.push(want);
      s.addEventListener('abort', () => { this.wants = this.wants.filter((w) => w !== want); reject(s.reason); }, { once: true });
      this.serve();
    }));
  }

  /** Starts urgent runs for what editors wait for. */
  private serve() {
    if (this.stopped) return;
    for (;;) {
      const urgent = [...this.batches].filter((b) => b.urgent);
      const open = this.wants.filter((w) => ![...this.batches].some((b) => reaches(b, w)));
      const want = open.find((w) => !w.forStrip) ?? open[0];
      if (!want) return;
      if (urgent.length >= (want.forStrip ? URGENT_RUNS - KEEP_FOR_PLAYBACK : URGENT_RUNS)) {
        // Somebody scrubbing leaves runs behind that nobody waits for any more.
        const idle = urgent.find((b) => !this.wants.some((w) => reaches(b, w)));
        if (!idle) return;
        this.batches.delete(idle);
        idle.stop.abort();
        continue;
      }
      const { id, codec, n } = want;
      const { duration, previewFps } = this.videoItem(id);
      const end = Math.min(n + URGENT_BATCH, segmentCount(duration!, previewFps!));
      void this.runBatch({ id, codec, next: n, end, urgent: true, stop: new AbortController() }).catch((e) => {
        if (!isAbort(e) && !this.stopped) logError('preview segment', e);
      });
    }
  }

  /** One ffmpeg run. Everybody waiting for one of its segments gets it as soon as it is there. */
  private async runBatch(batch: Batch): Promise<void> {
    const { id, codec, urgent } = batch;
    this.batches.add(batch);
    try {
      if (urgent) {
        // Do not make again what is already there.
        for (let n = batch.next + 1; n < batch.end; n++) if (await exists(this.segmentPath(id, codec, n))) batch.end = n;
      }
      await encodeSegments({
        source: this.source(id), codec, first: batch.next, count: batch.end - batch.next, background: !urgent, signal: batch.stop.signal,
        onSegment: async (n, data) => {
          const path = this.segmentPath(id, codec, n);
          await this.keep(id, data, path);
          batch.next = n + 1;
          if (codec === 'h264') this.shelves.get(id)?.segments.add(n);
          this.settle((w) => w.id === id && w.codec === codec && w.n === n, (w) => w.resolve(path));
          this.tell(id);
        },
      });
    } catch (e) {
      if (urgent && !batch.stop.signal.aborted) this.settle((w) => reaches(batch, w), (w) => w.reject(e));
      throw e;
    } finally {
      this.batches.delete(batch);
      this.serve();
      this.pump();
    }
  }

  private settle(which: (w: Want) => boolean, how: (w: Want) => void) {
    const hit = this.wants.filter(which);
    this.wants = this.wants.filter((w) => !hit.includes(w));
    hit.forEach(how);
  }

  // -------------------------------------------------------------- pictures

  async strip(id: string, n: number, signal?: AbortSignal): Promise<string> {
    const item = this.videoItem(id);
    if (n >= stripCount(item.duration!)) throw new HttpError(404, `${item.name} has no filmstrip ${n}.`);
    const path = this.stripPath(id, n);
    if (await exists(path)) return path;
    return this.smallJobs.get(`${id}/strip/${n}`, signal, async (s) => {
      const source = this.source(id);
      const [a, b] = stripSegments(source, n);
      await Promise.all(Array.from({ length: b - a + 1 }, (_, i) => this.segment(id, 'h264', a + i, s, true)));
      return this.small.run(async () => {
        await this.keep(id, await makeStrip(source, n, (i) => this.segmentPath(id, 'h264', i)), path);
        this.shelves.get(id)?.strips.add(n);
        return path;
      }, { signal: s });
    });
  }

  /** Small picture of a video or an image. */
  async poster(id: string, signal?: AbortSignal): Promise<string> {
    const item = this.media.item(id)!;
    const path = this.posterPath(id);
    if (await exists(path)) return path;
    return this.smallJobs.get(`${id}/poster`, signal, (s) => this.small.run(async () => {
      if (item.type === 'image') { await this.image(id); return path; }
      const frame = await posterFrame(this.source(id));
      if (item.alpha) {
        const png = this.temp.path('poster.png'), jpg = this.temp.path('poster.jpg');
        try {
          await this.temp.write(frame, png);
          await runTask({ kind: 'poster', input: png, output: jpg }, { timeout: 30_000 });
          await rename(jpg, path);
        } finally { await rm(png, { force: true }); }
      } else await this.keep(id, frame, path);
      return path;
    }, { signal: s }));
  }

  /** Makes the display version and poster of an image again. */
  private async image(id: string) {
    const folder = this.temp.path('image');
    try {
      await makeImage(this.media.original(id), folder);
      for (const name of await readdir(folder)) await rename(join(folder, name), join(this.media.folder(id), name));
    } finally { await rm(folder, { recursive: true, force: true }); }
  }

  ensureImage(id: string, path: string, signal?: AbortSignal): Promise<string> {
    return this.smallJobs.get(`${id}/image`, signal, (s) => this.small.run(async () => { if (!(await exists(path))) await this.image(id); return path; }, { signal: s }));
  }

  still(id: string, t: number): Promise<Buffer> {
    return this.small.run(() => fullFrame(this.source(id), t), { first: true });
  }

  // -------------------------------------------------------------- helpers

  /** Puts a finished file into the folder of its item, unless that was deleted in the meantime. */
  private async keep(id: string, data: Uint8Array, path: string) {
    await this.media.need(data.length);
    if (!this.media.item(id)) throw deleted();
    await this.temp.write(data, path);
  }

  private videoItem(id: string): MediaItem {
    const item = this.media.item(id);
    if (item?.type !== 'video') throw new HttpError(404, `${item?.name ?? 'This file'} is not a video.`);
    return item;
  }
  private source(id: string): VideoSource {
    return videoSource(this.videoItem(id), this.media.source(id).video!, this.media.decode(id), this.media.tables);
  }
}

const deleted = () => new DOMException('The file was deleted', 'AbortError');

const complete = (s: Shelf) => s.segments.size >= s.segmentTotal && s.strips.size >= s.stripTotal;

/** Whether a run will make the segment someone waits for, and soon enough. */
const reaches = (b: Batch, w: Want) => b.id === w.id && b.codec === w.codec && w.n >= b.next && w.n < b.end && (b.urgent || w.n - b.next <= SOON);

/** Longest side of the display version of an image. */
const IMAGE_SIDE = 4096;

export async function makeImage(original: string, folder: string) {
  await mkdir(folder, { recursive: true });
  return runTask({ kind: 'image', input: original, outFolder: folder, maxSide: IMAGE_SIDE }, { timeout: 120_000 });
}
