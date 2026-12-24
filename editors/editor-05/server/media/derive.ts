import { createWriteStream, existsSync, readdirSync } from 'node:fs';
import { mkdir, open, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { MediaDetails } from '../../shared/model/types.ts';
import { config, warn } from '../config.ts';
import { notFound } from '../errors.ts';
import { ffmpeg, Gate, ProcessError, run, SAFE, startProcess } from '../ffmpeg.ts';
import { removeQuietly } from '../files.ts';
import { CHIP, decode, decodeArgs, LABEL, pictureFilters, refuseChip, TO_JPEG, usesChip } from './decode.ts';
import { prepareImage } from './image.ts';
import { cacheDir, originalPath, type StoredMedia } from './library.ts';

/**
 * Everything the editor shows while working is derived from the original file:
 * sound samples, waveforms, small pictures and preview video. All of it lives
 * in the cache folder, is made when it is first needed, and may be deleted.
 */

/** For single pictures somebody is looking for right now. */
const instant = new Gate(4);
const urgent = new Gate(Math.max(3, Math.floor(config.cores / 3)));
const calm = new Gate(2);
const BYTES_PER_SAMPLE = 4;
export const PEAK_BLOCK = 240;

// ---- a file that can be read from any position ------------------------------

const copies = new Map<string, Promise<string>>();

/** The original, or a copy with a proper index for containers without one. */
export function readablePath(media: StoredMedia): Promise<string> {
  if (!media.source.copy) return Promise.resolve(originalPath(media));
  let job = copies.get(media.id);
  if (!job) {
    job = makeCopy(media);
    copies.set(media.id, job);
  }
  return job;
}

async function makeCopy(media: StoredMedia): Promise<string> {
  const target = path.join(cacheDir(media.id), 'indexed.mkv');
  if (existsSync(target)) return target;
  await mkdir(cacheDir(media.id), { recursive: true });
  const maps = [media.source.video, media.source.audio].flatMap((s) => (s ? ['-map', `0:${s.index}`] : []));
  try {
    await urgent.run(1, () => ffmpeg(['-fflags', '+genpts', ...SAFE, '-i', originalPath(media), ...maps, '-c', 'copy', '-f', 'matroska', '-y', `${target}.tmp`]));
    await rename(`${target}.tmp`, target);
    return target;
  } catch (error) {
    warn(`No index copy for ${media.name}:`, (error as Error).message);
    await removeQuietly(`${target}.tmp`);
    return originalPath(media);
  }
}

/** Streams keep their order in the copy, but get new numbers. */
export function readableSource(media: StoredMedia, file: string): StoredMedia['source'] {
  if (file === originalPath(media)) return media.source;
  const { video, audio } = media.source;
  return { ...media.source, video: video && { ...video, index: 0 }, audio: audio && { ...audio, index: video ? 1 : 0 } };
}

// ---- sound -------------------------------------------------------------------

export type SoundVariant = 'plain' | 'clean';

/** Decodes the sound of a file once to 48 kHz samples. Parts can be read while it is still running. */
class SoundJob {
  readonly file: string;
  /** Loudest and average level of every 5 ms. */
  peaks: Uint8Array = new Uint8Array(1 << 14);
  buckets = 0;
  samples = 0;
  done = false;
  error: Error | null = null;
  finished: Promise<void>;
  private waiting: (() => void)[] = [];
  private sum = 0;
  private top = 0;
  private filled = 0;

  constructor(media: StoredMedia, variant: SoundVariant) {
    const dir = cacheDir(media.id);
    this.file = path.join(dir, variant === 'clean' ? 'clean.s16' : 'sound.s16');
    this.finished = this.start(media, variant, dir).catch((error: Error) => {
      this.error = error;
      warn(`Sound of ${media.name}:`, error.message);
    }).finally(() => {
      this.done = true;
      this.wake();
    });
  }

  private wake(): void {
    const list = this.waiting;
    this.waiting = [];
    for (const go of list) go();
  }

  async until(samples: number): Promise<void> {
    while (!this.done && this.samples < samples) await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  /** Resolves once there are more peaks than `buckets`. */
  async grown(buckets: number): Promise<void> {
    while (!this.done && this.buckets <= buckets) await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private measure(chunk: Buffer): void {
    // Average volume and peaks are kept as square roots, which saves quiet details.
    const view = new Int16Array(chunk.buffer, chunk.byteOffset, chunk.length >> 1);
    for (let i = 0; i < view.length; i += 2) {
      const l = Math.abs(view[i]);
      const r = Math.abs(view[i + 1]);
      const v = l > r ? l : r;
      if (v > this.top) this.top = v;
      this.sum += (l * l + r * r) / 2;
      if (++this.filled === PEAK_BLOCK) this.bucket();
    }
  }

  private bucket(): void {
    if (this.buckets * 2 + 2 > this.peaks.length) {
      const bigger = new Uint8Array(this.peaks.length * 2);
      bigger.set(this.peaks);
      this.peaks = bigger;
    }
    this.peaks[this.buckets * 2] = Math.min(255, Math.round(Math.sqrt(this.top / 32768) * 255));
    this.peaks[this.buckets * 2 + 1] = Math.min(255, Math.round(Math.sqrt(Math.sqrt(this.sum / Math.max(1, this.filled)) / 32768) * 255));
    this.buckets++;
    this.sum = 0;
    this.top = 0;
    this.filled = 0;
  }

  private async start(media: StoredMedia, variant: SoundVariant, dir: string): Promise<void> {
    const saved = path.join(dir, variant === 'clean' ? 'clean.peaks' : 'sound.peaks');
    if (existsSync(this.file) && existsSync(saved)) {
      this.peaks = new Uint8Array(await readFile(saved));
      this.buckets = this.peaks.length >> 1;
      const handle = await open(this.file);
      this.samples = Math.floor((await handle.stat()).size / BYTES_PER_SAMPLE);
      await handle.close();
      return;
    }
    await mkdir(dir, { recursive: true });
    const file = await readablePath(media);
    const audio = readableSource(media, file).audio!;
    const temp = `${this.file}.tmp`;
    const wanted = Math.round((media.duration ?? 0) * 48000);
    const filters = [
      // One channel becomes two equally loud ones, more than two are mixed down.
      audio.channels === 1 ? 'pan=stereo|c0=c0|c1=c0' : 'aformat=channel_layouts=stereo',
      ...(variant === 'clean' ? ['highpass=f=70', 'afftdn=nr=22:nf=-38:tn=1:gs=8'] : []),
      'aresample=48000:async=1:first_pts=0',
    ];
    await urgent.run(1, async () => {
      const child = startProcess('ffmpeg', ['-nostdin', '-v', 'error', ...SAFE, '-i', file, '-map', `0:${audio.index}`, '-vn', '-sn', '-dn', '-af', filters.join(','), '-f', 's16le', '-ac', '2', '-ar', '48000', 'pipe:1']);
      const output = createWriteStream(temp);
      let rest: Buffer = Buffer.alloc(0);
      let stderr = '';
      child.stderr.on('data', (d: Buffer) => { if (stderr.length < 4000) stderr += d.toString(); });
      const closed = new Promise<number>((resolve, reject) => { child.on('error', reject); child.on('close', (code) => resolve(code ?? 1)); });
      for await (const part of child.stdout as AsyncIterable<Buffer>) {
        const all = rest.length ? Buffer.concat([rest, part]) : part;
        const usable = all.length - (all.length % BYTES_PER_SAMPLE);
        const chunk = Buffer.from(all.subarray(0, usable));
        rest = Buffer.from(all.subarray(usable));
        this.measure(chunk);
        await new Promise<void>((resolve, reject) => output.write(chunk, (error) => (error ? reject(error) : resolve())));
        this.samples += usable / BYTES_PER_SAMPLE;
        this.wake();
      }
      const code = await closed;
      if (this.filled > 0) this.bucket();
      await new Promise<void>((resolve) => output.end(resolve));
      if (this.samples === 0) throw new ProcessError('ffmpeg', code, stderr);
      if (code !== 0 && this.samples < wanted * 0.98) warn(`The sound of ${media.name} is damaged, ${Math.round(this.samples / 48000)} s were read`);
    });
    await writeFile(saved, this.peaks.subarray(0, this.buckets * 2));
    await rename(temp, this.file);
  }

  async read(from: number, count: number): Promise<Buffer> {
    await this.until(from + count);
    if (this.error && this.samples === 0) throw this.error;
    const out = Buffer.alloc(count * BYTES_PER_SAMPLE);
    const file = existsSync(this.file) ? this.file : `${this.file}.tmp`;
    const handle = await open(file);
    try {
      await handle.read(out, 0, out.length, from * BYTES_PER_SAMPLE);
    } finally {
      await handle.close();
    }
    return out;
  }
}

const sounds = new Map<string, SoundJob>();

export function soundOf(media: StoredMedia, variant: SoundVariant): SoundJob {
  if (!media.source.audio) throw notFound('sound');
  const key = `${media.id}:${variant}`;
  let job = sounds.get(key);
  if (!job || (job.error && job.done)) {
    job = new SoundJob(media, variant);
    sounds.set(key, job);
  }
  return job;
}

// ---- small pictures ------------------------------------------------------------

const once = new Map<string, Promise<unknown>>();

/** Runs a job for a file only once, also when many ask for it at the same time. */
export function shared<T>(key: string, work: () => Promise<T>): Promise<T> {
  let job = once.get(key) as Promise<T> | undefined;
  if (!job) {
    job = work().finally(() => once.delete(key));
    once.set(key, job);
  }
  return job;
}

export async function thumbOf(media: StoredMedia): Promise<string> {
  if (media.type === 'audio') throw notFound('picture');
  const alpha = !!media.details.alpha;
  const target = path.join(cacheDir(media.id), alpha ? 'thumb.png' : 'thumb.jpg');
  if (existsSync(target)) return target;
  return shared(target, () => urgent.run(0, async () => {
    await mkdir(cacheDir(media.id), { recursive: true });
    const k = Math.min(1, 400 / Math.max(media.width!, media.height!));
    const [w, h] = [Math.max(2, Math.round(media.width! * k)), Math.max(2, Math.round(media.height! * k))];
    const temp = `${target}.tmp`;
    const encode = ['-frames:v', '1', '-update', '1', ...(alpha ? ['-c:v', 'png'] : ['-c:v', 'mjpeg', '-q:v', '4']), '-f', 'image2', '-y', temp];
    if (media.type === 'image') await ffmpeg(['-i', await viewOf(media), '-vf', `scale=${w}:${h}${alpha ? '' : `,${TO_JPEG}`}`, ...encode]);
    else {
      const file = await readablePath(media);
      const from = Math.min(Math.round(media.details.frames! * 0.1), Math.round((media.details.fpsNum! / media.details.fpsDen!) * 1.5));
      const source = readableSource(media, file);
      await decode(file, source, (chip) => [...decodeArgs({ file, source, details: media.details, from, width: w, height: h, format: alpha ? 'rgba' : 'jpeg', chip }), ...encode], { one: true });
    }
    await rename(temp, target);
    return target;
  }));
}

/** Writes one picture of a video in full size. */
export async function freezeFrame(media: StoredMedia, time: number, target: string, change?: (frame: number) => Promise<string[]>): Promise<void> {
  const file = await readablePath(media);
  const { fpsNum, fpsDen, frames, alpha } = media.details;
  const from = Math.min(frames! - 1, Math.max(0, Math.floor((time * fpsNum!) / fpsDen! + 1e-3)));
  const filters = change ? await change(from) : [];
  const source = readableSource(media, file);
  await urgent.run(0, () => decode(file, source, (chip) => [
    ...decodeArgs({ file, source, details: media.details, from, width: media.width!, height: media.height!, format: 'rgba', chip }, filters.length ? [alpha ? 'format=yuva444p' : 'format=gbrp', ...filters] : []),
    '-frames:v', '1', '-update', '1', '-c:v', 'png', '-pix_fmt', alpha ? 'rgba' : 'rgb24', '-f', 'image2', '-y', target,
  ], { one: true }));
}

const imageNames = (media: StoredMedia) => (media.details.alpha ? ['image.png', 'view.png'] : ['image.jpg', 'view.jpg']);

async function stillOf(media: StoredMedia, which: 0 | 1): Promise<string> {
  if (media.type !== 'image') throw notFound('picture');
  const dir = cacheDir(media.id);
  const target = path.join(dir, imageNames(media)[which]);
  if (!existsSync(target)) {
    await shared(`${media.id}:image`, async () => {
      await mkdir(dir, { recursive: true });
      await urgent.run(0, () => prepareImage(originalPath(media), dir, !!media.details.alpha, !!media.source.tiled));
    });
  }
  return target;
}
/** The still in full size for exports, and a smaller one for the preview. */
export const imageOf = (media: StoredMedia): Promise<string> => stillOf(media, 0);
export const viewOf = (media: StoredMedia): Promise<string> => stillOf(media, 1);

/** Largest distance between two complete pictures in the ten seconds after a moment. */
async function keyGap(file: string, stream: number, from: number): Promise<number> {
  const { stdout } = await run('ffprobe', ['-v', 'error', ...SAFE, '-select_streams', String(stream), '-read_intervals', `${from.toFixed(3)}%+10`, '-show_entries', 'packet=pts_time,flags', '-of', 'csv=p=0', file], { timeout: 30000 });
  let last: number | null = null;
  let gap = 0;
  let end = 0;
  for (const line of stdout.toString().split('\n')) {
    const [pts, flags] = line.split(',');
    const t = Number(pts);
    if (!pts || !Number.isFinite(t)) continue;
    last ??= t;
    end = Math.max(end, t);
    if (flags?.startsWith('K')) { gap = Math.max(gap, t - last); last = t; }
  }
  return last === null ? Infinity : Math.max(gap, end - last);
}

export async function stripSheet(media: StoredMedia, sheet: number): Promise<string> {
  const info = media.details.strip;
  const sheets = info ? Math.ceil(info.count / (info.columns * info.rows)) : 0;
  if (!info || !Number.isInteger(sheet) || sheet < 0 || sheet >= sheets) throw notFound('picture');
  const dir = cacheDir(media.id);
  const target = (i: number) => path.join(dir, `strip-${i}.jpg`);
  if (existsSync(target(sheet))) return target(sheet);
  // Every sheet is its own job, so the first ones appear quickly in long files.
  return shared(target(sheet), () => calm.run(sheet, async () => {
    await mkdir(dir, { recursive: true });
    const file = await readablePath(media);
    const source = readableSource(media, file);
    const per = info.columns * info.rows;
    const count = Math.min(per, info.count - sheet * per);
    const from = sheet * per * info.interval;
    // Most cameras store a complete picture at least every second. Those are enough here, and much quicker to read.
    const gaps = await Promise.all([from, from + (count * info.interval) / 2].map((at) => keyGap(file, source.video!.index, at)));
    const quick = !source.video!.decoder && Math.max(...gaps) <= Math.max(1.1, info.interval * 1.4);
    const temp = path.join(dir, `strip-${sheet}.tmp.jpg`);
    await decode(file, source, (chip) => [
      ...(chip ? CHIP : []), ...(quick ? ['-skip_frame', 'nokey', '-discard:v', 'nokey'] : []), ...(from > 0 ? ['-noaccurate_seek', '-ss', from.toFixed(3)] : []), ...SAFE,
      ...(source.video!.decoder ? ['-c:v', source.video!.decoder] : []), '-i', file, '-map', `0:${source.video!.index}`,
      '-vf', `fps=fps=1/${info.interval}:start_time=0:round=down,tpad=stop=-1:stop_mode=clone,trim=end_frame=${count},${pictureFilters(source.video!, info.width, info.height, 'jpeg').join(',')},setsar=1,tile=${info.columns}x${info.rows}`,
      '-frames:v', '1', '-update', '1', '-c:v', 'mjpeg', '-q:v', '5', '-y', temp,
    ], { low: !quick, timeout: 600000 });
    await rename(temp, target(sheet));
    return target(sheet);
  }));
}

// ---- preview video ---------------------------------------------------------------

export type Tier = 'hi' | 'lo' | 'jpeg';
export const isTier = (t: string): t is Tier => t === 'hi' || t === 'lo' || t === 'jpeg';

/** Size of the pictures in one tier. */
export function tierSize(details: MediaDetails, tier: Tier): { width: number; height: number } {
  const p = details.proxy!;
  if (tier === 'hi') return { width: p.width, height: p.height };
  const k = Math.min(1, Math.sqrt((960 * 540) / (p.width * p.height)));
  return { width: Math.max(2, Math.round((p.width * k) / 2) * 2), height: Math.max(2, Math.round((p.height * k) / 2) * 2) };
}

/** Reads pictures of a preview, counted in its own steps. */
function previewArgs(media: StoredMedia, file: string, size: { width: number; height: number }, first: number, jpeg: boolean, chip: boolean): string[] {
  const { details } = media;
  const { step, stackedAlpha } = details.proxy!;
  const args = decodeArgs({ file, source: readableSource(media, file), details, from: first * step, step, ...size, format: stackedAlpha ? 'rgba' : jpeg ? 'jpeg' : 'yuv420p', chip });
  if (stackedAlpha) {
    // The colours are above, the transparency is below.
    args[args.indexOf('-vf') + 1] += `,split[c][a];[a]alphaextract,format=gray,scale=out_range=pc,format=rgba[m];[c]format=rgb24,format=rgba[d];[d][m]vstack,${jpeg ? TO_JPEG : `scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,${LABEL}`}`;
  }
  return args;
}

interface PieceJob {
  /** Pieces it will deliver. `end` comes closer when a more urgent job takes over the rest. */
  next: number;
  end: number;
  low: boolean;
  abort: AbortController;
  /** Pictures of the piece it is working on. */
  units: Buffer[];
  /** Who wants to have the pictures of a piece as soon as they are made. */
  viewers: Map<number, Set<Viewer>>;
  ended: Promise<void>;
}

interface Viewer {
  picture(unit: Buffer): void;
  /** The piece is complete, or the pictures so far cannot be used. */
  end(error?: Error): void;
}

/** Preview copy of one file, cut into pieces of about two seconds. */
class PreviewCopy {
  private media: StoredMedia;
  private tier: Tier;
  private dir: string;
  readonly count: number;
  private have = new Set<number>();
  private waiting = new Map<number, ((error?: Error) => void)[]>();
  private jobs = new Set<PieceJob>();
  private filling = false;
  private wanted = 0;
  private stopped = false;

  constructor(media: StoredMedia, tier: Tier) {
    this.media = media;
    this.tier = tier;
    this.dir = path.join(cacheDir(media.id), tier);
    const proxy = media.details.proxy!;
    this.count = Math.ceil(proxy.frames / proxy.segmentFrames);
    try { for (const name of readdirSync(this.dir)) if (/^\d+$/.test(name)) this.have.add(Number(name)); } catch { /* nothing yet */ }
  }

  stop(): void {
    this.stopped = true;
    for (const job of this.jobs) job.abort.abort(notFound('file'));
  }

  has(index: number): boolean {
    return this.have.has(index);
  }

  get complete(): boolean {
    return this.have.size >= this.count;
  }

  async piece(index: number, signal?: AbortSignal): Promise<string> {
    this.check(index);
    signal?.throwIfAborted();
    if (!this.have.has(index)) {
      const arriving = this.wait(index, signal);
      this.jobFor(index);
      await arriving;
    }
    void this.fill();
    return path.join(this.dir, String(index));
  }

  /** Passes on every picture of a piece while it is being made. Resolves after the last one. */
  async watch(index: number, signal: AbortSignal, picture: (unit: Buffer) => void): Promise<void> {
    this.check(index);
    signal.throwIfAborted();
    const arriving = this.wait(index, signal);
    const job = this.jobFor(index);
    const viewers = job.viewers.get(index) ?? new Set();
    job.viewers.set(index, viewers);
    let viewer: Viewer | undefined;
    try {
      await Promise.all([arriving, new Promise<void>((resolve, reject) => {
        if (job.next === index) for (const unit of job.units) picture(unit);
        viewers.add((viewer = { picture, end: (error) => (error ? reject(error) : resolve()) }));
      })]);
    } finally {
      viewers.delete(viewer!);
    }
    void this.fill();
  }

  private check(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.count) throw notFound('part of the preview');
    this.wanted = index;
  }

  /** The job that will deliver a missing piece in time, or a new one. */
  private jobFor(index: number): PieceJob {
    const jobs = [...this.jobs];
    const covers = (j: PieceJob, i: number) => i >= j.next && i < j.end;
    // If somebody waits for the piece before it as well, there is time enough until this one is needed.
    const known = jobs.find((j) => covers(j, index) && (index - j.next <= 1 || (!j.low && this.waiting.has(index - 1))));
    if (known) return known;
    // The pieces after it will most likely be asked for next.
    let end = index + 1;
    while (end < Math.min(this.count, index + 3) && !this.have.has(end) && !jobs.some((j) => covers(j, end) && (!j.low || j.next === end))) end++;
    // Work in the background goes only as far as here.
    for (const j of jobs) if (j.low && j.next < index && j.end > index) j.end = index;
    const job = this.newJob(index, end, false);
    job.ended = this.make(job);
    return job;
  }

  private newJob(next: number, end: number, low: boolean): PieceJob {
    const job: PieceJob = { next, end, low, abort: new AbortController(), units: [], viewers: new Map(), ended: Promise.resolve() };
    this.jobs.add(job);
    return job;
  }

  /** Resolves when a piece is there. If everybody who waits for a job leaves, it is stopped. */
  private wait(index: number, signal?: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const list = this.waiting.get(index) ?? [];
      this.waiting.set(index, list);
      const done = (error?: Error) => {
        signal?.removeEventListener('abort', leave);
        if (error) reject(error);
        else resolve();
      };
      const leave = () => {
        reject(signal!.reason as Error);
        list.splice(list.indexOf(done), 1);
        if (list.length === 0) this.waiting.delete(index);
        for (const job of this.jobs) {
          if (job.low || index < job.next || index >= job.end) continue;
          if ([...this.waiting.keys()].some((i) => i >= job.next && i < job.end)) continue;
          this.jobs.delete(job);
          job.abort.abort(signal!.reason);
        }
      };
      list.push(done);
      signal?.addEventListener('abort', leave, { once: true });
    });
  }

  /** Makes the rest in the background once somebody works with this file. */
  private async fill(): Promise<void> {
    if (this.filling || this.complete) return;
    this.filling = true;
    try {
      while (!this.complete && !this.stopped) {
        // First what somebody waits for.
        for (const job of this.jobs) await job.ended;
        if (this.complete || this.stopped) break;
        let from = this.wanted;
        for (let i = 0; i < this.count && this.have.has(from); i++) from = (from + 1) % this.count;
        let to = from + 1;
        while (to < this.count && to < from + 10 && !this.have.has(to)) to++;
        await calm.run(100, () => this.make(this.newJob(from, to, true)));
      }
    } catch (error) {
      if (!this.stopped) warn(`Preview of ${this.media.name}:`, (error as Error).message);
    } finally {
      this.filling = false;
    }
  }

  /** Makes the beginning, so that a new video can be played at once. */
  async start(): Promise<void> {
    if (this.have.size === 0 && this.jobs.size === 0 && !this.stopped) await this.make(this.newJob(0, 1, true));
  }

  private deliver(index: number, error?: Error): void {
    if (!error) this.have.add(index);
    const list = this.waiting.get(index);
    this.waiting.delete(index);
    for (const done of list ?? []) done(error);
  }

  private async make(job: PieceJob): Promise<void> {
    const { low, abort: { signal } } = job;
    try {
      if (low) await this.encode(job);
      else await urgent.run(0, () => this.encode(job), signal);
    } catch (error) {
      // Nobody waits for a job that was stopped. Whoever asks later gets a new one.
      if (!signal.aborted || this.stopped) for (let i = job.next; i < job.end; i++) this.deliver(i, error as Error);
      if (low) throw error;
    } finally {
      this.jobs.delete(job);
      for (const index of [...job.viewers.keys()]) this.closePiece(job, index, new Error('This piece was not finished'));
    }
  }

  /** Ends the work on a piece for everybody who watched it. */
  private closePiece(job: PieceJob, index: number, error?: Error): void {
    job.units = [];
    for (const viewer of job.viewers.get(index) ?? []) viewer.end(error);
    job.viewers.delete(index);
  }

  private async encode(job: PieceJob): Promise<void> {
    const { media, tier } = this;
    const { signal } = job.abort;
    const proxy = media.details.proxy!;
    await mkdir(this.dir, { recursive: true });
    const file = await readablePath(media);
    signal.throwIfAborted();
    const first = job.next * proxy.segmentFrames;
    const total = Math.min(job.end * proxy.segmentFrames, proxy.frames) - first;
    const jpeg = tier === 'jpeg';
    const chip = usesChip(file, readableSource(media, file));
    const encode = jpeg
      ? ['-c:v', 'mjpeg', '-q:v', '5', '-f', 'mjpeg']
      // With more threads the first pictures come later, and the last ones not sooner.
      : ['-c:v', 'libx264', '-preset', 'superfast', '-threads', '4', '-crf', tier === 'hi' ? '23' : '25', '-bf', '0', '-g', String(proxy.gop), '-keyint_min', String(proxy.gop), '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-x264-params', 'aud=1:repeat-headers=1:force-cfr=1', '-f', 'h264'];
    const child = startProcess('ffmpeg', ['-nostdin', '-v', 'error', ...previewArgs(media, file, tierSize(media.details, tier), first, jpeg, chip), '-frames:v', String(total), ...encode, '-flush_packets', '1', 'pipe:1'], {
      // Somebody may well wait for the beginning of a new video already.
      low: job.low && this.have.size > 0,
    });
    const kill = () => child.kill('SIGKILL');
    signal.addEventListener('abort', kill, { once: true });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      if (stderr.length < 4000) stderr += d.toString();
      if (chip) kill();
    });
    const closed = new Promise<number>((resolve, reject) => { child.on('error', reject); child.on('close', (code) => resolve(code ?? 1)); });

    let made = 0;
    const save = async () => {
      const index = job.next;
      const { units } = job;
      if (!this.have.has(index)) {
        const head = Buffer.alloc(4 + units.length * 4);
        head.writeUInt32LE(units.length, 0);
        units.forEach((u, i) => head.writeUInt32LE(u.length, 4 + i * 4));
        const target = path.join(this.dir, String(index));
        const temp = `${target}.${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
        await writeFile(temp, Buffer.concat([head, ...units]));
        await rename(temp, target);
      }
      job.next = index + 1;
      this.closePiece(job, index);
      this.deliver(index);
    };
    const unit = async (data: Buffer) => {
      job.units.push(data);
      for (const viewer of job.viewers.get(job.next) ?? []) viewer.picture(data);
      made++;
      if (job.units.length === proxy.segmentFrames || made === total) await save();
    };
    const splitter = jpeg ? splitJpeg() : splitH264();
    let taken = false;
    reading: for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      for (const u of splitter.push(chunk)) {
        await unit(u);
        // Somebody needs the next pieces sooner, so another job makes them.
        taken = job.next >= job.end && made < total;
        if (taken) { kill(); break reading; }
      }
    }
    const code = await closed;
    signal.removeEventListener('abort', kill);
    if (taken) return;
    signal.throwIfAborted();
    if (chip && stderr) {
      // The processor does the rest. Pictures that were passed on already may be damaged.
      refuseChip(file);
      this.closePiece(job, job.next, new Error('The pictures are made again'));
      return this.encode(job);
    }
    for (const u of splitter.end()) await unit(u);
    if (made < total) throw new ProcessError('ffmpeg', code, stderr || `only ${made} of ${total} pictures`);
  }
}

/** Every picture starts with the marker 00 00 00 01 09. */
function splitH264() {
  const MARK = Buffer.from([0, 0, 0, 1, 9]);
  let rest = Buffer.alloc(0);
  return {
    push(chunk: Buffer): Buffer[] {
      const all = Buffer.concat([rest, chunk]);
      const out: Buffer[] = [];
      let start = 0;
      let at = all.indexOf(MARK, Math.max(1, rest.length - 4));
      while (at > 0) {
        out.push(Buffer.from(all.subarray(start, at)));
        start = at;
        at = all.indexOf(MARK, at + 5);
      }
      rest = Buffer.from(all.subarray(start));
      return out;
    },
    end: (): Buffer[] => (rest.length > 0 ? [rest] : []),
  };
}

function splitJpeg() {
  const END = Buffer.from([0xff, 0xd9]);
  let rest = Buffer.alloc(0);
  return {
    push(chunk: Buffer): Buffer[] {
      const all = Buffer.concat([rest, chunk]);
      const out: Buffer[] = [];
      let start = 0;
      let at = all.indexOf(END, Math.max(0, rest.length - 1));
      while (at >= 0) {
        out.push(Buffer.from(all.subarray(start, at + 2)));
        start = at + 2;
        at = all.indexOf(END, start);
      }
      rest = Buffer.from(all.subarray(start));
      return out;
    },
    end: (): Buffer[] => [],
  };
}

const previews = new Map<string, PreviewCopy>();
/** What the browsers asked for last. */
let usual: Tier = 'hi';

function previewOf(media: StoredMedia, tier: Tier): PreviewCopy {
  if (!media.details.proxy) throw notFound('preview');
  usual = tier;
  const key = `${media.id}:${tier}`;
  let copy = previews.get(key);
  if (!copy) previews.set(key, (copy = new PreviewCopy(media, tier)));
  return copy;
}

export const hasPiece = (media: StoredMedia, tier: Tier, index: number): boolean => previewOf(media, tier).has(index);
export const previewPiece = (media: StoredMedia, tier: Tier, index: number, signal?: AbortSignal): Promise<string> => previewOf(media, tier).piece(index, signal);
export const watchPiece = (media: StoredMedia, tier: Tier, index: number, signal: AbortSignal, picture: (unit: Buffer) => void): Promise<void> => previewOf(media, tier).watch(index, signal, picture);

/**
 * One picture of the preview, long before its whole piece could be ready. This is what is shown
 * first after a jump. If the piece is there already it is the better choice, and there is no picture.
 */
export async function previewPicture(media: StoredMedia, tier: Tier, index: number, signal: AbortSignal): Promise<{ picture: Buffer | null; complete: boolean }> {
  const copy = previewOf(media, tier);
  const { frames, segmentFrames } = media.details.proxy!;
  if (!Number.isInteger(index) || index < 0 || index >= frames) throw notFound('picture');
  if (copy.has(Math.floor(index / segmentFrames))) return { picture: null, complete: copy.complete };
  return { picture: await onePicture(media, tierSize(media.details, tier), index, 3, signal), complete: false };
}

/** What a 4K camera makes. Pictures that are larger get this size. */
const LARGEST_PICTURE = 3840 * 2160;

/** One picture of the preview with all details of the file, for a playhead that rests while the camera is close. */
export async function fullPicture(media: StoredMedia, index: number, signal: AbortSignal): Promise<Buffer> {
  const { proxy } = media.details;
  if (!proxy || !Number.isInteger(index) || index < 0 || index >= proxy.frames) throw notFound('picture');
  const [w, h] = [media.width!, media.height!];
  const k = Math.min(1, Math.sqrt(LARGEST_PICTURE / (w * h)));
  const even = (n: number): number => Math.max(2, Math.round((n * k) / 2) * 2);
  return onePicture(media, { width: even(w), height: even(h) }, index, 2, signal);
}

async function onePicture(media: StoredMedia, size: { width: number; height: number }, index: number, quality: number, signal: AbortSignal): Promise<Buffer> {
  const file = await readablePath(media);
  const source = readableSource(media, file);
  return instant.run(0, () => decode(file, source, (chip) => [
    ...previewArgs(media, file, size, index, true, chip), '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', String(quality), '-f', 'mjpeg', 'pipe:1',
  ], { one: true, signal, timeout: 60000 }), signal);
}

/** Starts what almost every imported file will need in a moment. */
export function warmUp(media: StoredMedia): void {
  const quiet = (work: Promise<unknown>) => { work.catch((error: Error) => warn(`${media.name}:`, error.message)); };
  if (media.source.audio) soundOf(media, 'plain');
  if (media.type !== 'audio') quiet(thumbOf(media));
  if (media.details.strip) quiet(stripSheet(media, 0));
  if (media.details.proxy) {
    const copy = previewOf(media, usual);
    quiet(calm.run(50, () => copy.start()));
  }
}

export function forget(id: string): void {
  for (const tier of ['hi', 'lo', 'jpeg']) {
    previews.get(`${id}:${tier}`)?.stop();
    previews.delete(`${id}:${tier}`);
  }
  sounds.delete(`${id}:plain`);
  sounds.delete(`${id}:clean`);
  copies.delete(id);
}
