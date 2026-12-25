// Background work on new media: thumbnail, sound, waveform, preview proxy, frame index and
// filmstrip. Every output is written to a temporary name and renamed when complete, so a
// restart (even after kill -9) simply carries on with whatever is missing.
//
// A failure here never loses anything: the upload itself has already been checked, projects
// may use it and exports read the original. A failed item is tried again at the next start.
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { CPUS } from '../config.ts';
import { FF_QUIET, run, spawnTracked } from '../ffmpeg.ts';
import { isDiskFull, withSpace } from '../space.ts';
import { soundsLikeSpeech } from '../../shared/audio/analysis.ts';
import type { AudioAnalysis, Filmstrip } from '../../shared/types.ts';
import type { FrameIndex } from '../types.ts';
import { alphaProxyArgs, imageRgbaArgs, pcmArgs, proxyArgs, proxySize } from './conform.ts';
import { decodeArgs } from '../render/sources.ts';
import { readAvcConfig } from './process-mp4.ts';
import type { AnalyseJob } from './process-worker.ts';
import type { MediaStore, StoredMedia } from './store.ts';

export interface Processor {
  add(id: string): void;
  /** stop work on an item and wait until nothing touches its folder any more */
  cancel(id: string): Promise<void>;
  /** resolves true once audio.pcm is there, false when it never will be */
  audioReady(id: string): Promise<boolean>;
  /** queue whatever was unfinished or had failed when the server last stopped */
  resume(): void;
  /** prepare a failed item again; false when there is nothing to do */
  retry(id: string): boolean;
  stop(): Promise<void>;
}

const PREVIEW_IMAGE_SIDE = 2560;
const THUMB_SIDE = 320;
const TILE_HEIGHT = 72;
const SHEET = { cols: 10, rows: 10 };

interface Job {
  abort: AbortController;
  audio: Promise<boolean>;
  soundDone: (ok: boolean) => void;
  finished: Promise<void>;
}

/** at most `limit` tasks at a time, in order of arrival; an aborted one leaves the queue */
function lane(limit: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (signal: AbortSignal, task: () => Promise<void>): Promise<void> => {
    signal.throwIfAborted();
    if (running >= limit) {
      await new Promise<void>((resolve, reject) => {
        const start = () => {
          signal.removeEventListener('abort', leave);
          resolve();
        };
        const leave = () => {
          waiting.splice(waiting.indexOf(start), 1);
          reject(signal.reason);
        };
        waiting.push(start);
        signal.addEventListener('abort', leave, { once: true });
      });
    } else running++;
    try {
      await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

async function ff(args: string[], signal: AbortSignal, maxStdout?: number): Promise<Buffer> {
  signal.throwIfAborted();
  const r = await run('ffmpeg', args, { signal, maxStdout });
  if (r.code !== 0) throw new Error(r.stderr.trim().split('\n').slice(-3).join(' | ') || `ffmpeg stopped (${r.code})`);
  return r.stdout;
}

/** make `name` in `dir` unless it is there already */
async function output(dir: string, name: string, make: (tmp: string) => Promise<void>): Promise<void> {
  const target = path.join(dir, name);
  if (existsSync(target)) return;
  const tmp = path.join(dir, `tmp-${randomBytes(6).toString('hex')}-${name}`);
  try {
    await make(tmp);
    const handle = await open(tmp, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(tmp, target);
  } finally {
    await rm(tmp, { force: true });
  }
}

/** rgba to PNG (keeps transparency) or JPEG, chosen by the file name */
export async function encodeStill(rgba: Buffer, width: number, height: number, out: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const jpg = out.endsWith('.jpg');
  const child = spawnTracked('ffmpeg', [
    ...FF_QUIET, '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', 'pipe:0',
    ...(jpg ? ['-vf', 'scale=flags=accurate_rnd+full_chroma_int:out_color_matrix=bt601:out_range=pc,format=yuvj444p', '-q:v', '2'] : ['-compression_level', '4']),
    '-frames:v', '1', '-update', '1', out,
  ], { stdio: ['pipe', 'ignore', 'ignore'] });
  const kill = () => child.kill('SIGKILL');
  signal.addEventListener('abort', kill, { once: true });
  child.stdin!.on('error', () => {});
  child.stdin!.end(rgba);
  const [code] = await once(child, 'close');
  signal.removeEventListener('abort', kill);
  if (code !== 0) throw new Error('the picture could not be written');
}

/** small JPEG of an rgba picture, transparency shown on dark grey */
async function smallJpeg(rgba: Buffer, width: number, height: number): Promise<Buffer> {
  const full = createCanvas(width, height);
  full.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, width * height * 4), width, height), 0, 0);
  const size = proxySize(width, height, THUMB_SIDE);
  const small = createCanvas(size.width, size.height);
  const ctx = small.getContext('2d');
  ctx.fillStyle = '#1b1d22';
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(full, 0, 0, size.width, size.height);
  return small.encode('jpeg', 82);
}

/** forces the names of new files in `dir` to disk */
async function syncDir(dir: string): Promise<void> {
  const handle = await open(dir, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** the poster of a file whose real one could not be made */
async function blankJpeg(): Promise<Buffer> {
  const canvas = createCanvas(THUMB_SIDE, 180);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1b1d22';
  ctx.fillRect(0, 0, THUMB_SIDE, 180);
  return canvas.encode('jpeg', 80);
}

async function waveformJpeg(peaks: Buffer): Promise<Buffer> {
  const canvas = createCanvas(THUMB_SIDE, 180);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1b1d22';
  ctx.fillRect(0, 0, THUMB_SIDE, 180);
  ctx.fillStyle = '#7fd4b4';
  let loudest = 32;
  for (const v of peaks) if (v > loudest) loudest = v;
  const bars = 80;
  for (let i = 0; i < bars; i++) {
    const from = Math.floor((i * peaks.length) / bars), to = Math.max(from + 1, Math.floor(((i + 1) * peaks.length) / bars));
    let max = 0;
    for (let j = from; j < to && j < peaks.length; j++) if (peaks[j] > max) max = peaks[j];
    const h = Math.max(2, (max / loudest) * 150);
    ctx.fillRect(i * 4 + 1, 90 - h / 2, 2.5, h);
  }
  return canvas.encode('jpeg', 85);
}

function analyse(job: AnalyseJob, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./process-worker.ts', import.meta.url), { workerData: job });
    const stop = () => void worker.terminate();
    signal.addEventListener('abort', stop, { once: true });
    let failure: Error | null = null;
    worker.on('error', (e) => (failure = e as Error));
    worker.on('exit', (code) => {
      signal.removeEventListener('abort', stop);
      if (code === 0 && !failure) resolve();
      else reject(failure ?? new Error('the sound could not be analysed'));
    });
  });
}

export function createProcessor(store: MediaStore): Processor {
  const jobs = new Map<string, Job>();
  // quick work (thumbnails, sound, pictures) is never stuck behind a long preview encode
  const quick = lane(3);
  const heavy = lane(Math.max(1, Math.min(2, Math.floor(CPUS / 6))));
  let stopping = false;

  // ---------------------------------------------------------------- steps

  /** a step whose absence only makes the library look plainer must not fail the file */
  async function optional(id: string, what: string, signal: AbortSignal, task: () => Promise<void>): Promise<void> {
    try {
      await task();
    } catch (e) {
      if (signal.aborted) throw e;
      console.warn(`processing ${id}: no ${what}: ${(e as Error).message}`);
    }
  }

  async function poster(id: string, signal: AbortSignal, task: () => Promise<void>): Promise<void> {
    await optional(id, 'thumbnail', signal, task);
    await optional(id, 'thumbnail', signal, () => output(store.dir(id), 'thumb.jpg', async (tmp) => writeFile(tmp, await blankJpeg())));
  }

  async function sound(id: string, media: StoredMedia, signal: AbortSignal): Promise<void> {
    const dir = store.dir(id);
    await output(dir, 'audio.pcm', async (tmp) => void (await ff(pcmArgs(path.join(dir, media.source), media.meta, tmp), signal)));
    const made = [path.join(dir, 'peaks.bin'), path.join(dir, 'analysis.json')];
    if (made.every((f) => existsSync(f))) return;
    for (const f of made) await rm(f, { force: true }); // the two are written together
    await output(dir, 'analysis.json', (analysis) =>
      output(dir, 'peaks.bin', (peaks) => analyse({ pcm: path.join(dir, 'audio.pcm'), peaks, analysis }, signal)));
  }

  async function videoThumb(id: string, media: StoredMedia, signal: AbortSignal): Promise<void> {
    const dir = store.dir(id);
    const v = media.meta.video!;
    await output(dir, 'thumb.jpg', async (tmp) => {
      const size = proxySize(v.width, v.height, THUMB_SIDE);
      // a little way in: films often start black
      const late = Math.floor(Math.min(3, (media.item.duration ?? 0) * 0.15) * v.fps);
      let rgba: Buffer = Buffer.alloc(0);
      for (const startFrame of [late, 0]) {
        rgba = await ff(await decodeArgs(path.join(dir, media.source), media.meta, { startFrame, ...size, frames: 1 }, dir, signal), signal);
        if (rgba.length >= size.width * size.height * 4) break;
      }
      if (rgba.length < size.width * size.height * 4) throw new Error('no picture could be read');
      await writeFile(tmp, await smallJpeg(rgba, size.width, size.height));
    });
  }

  async function soundThumb(id: string, media: StoredMedia, signal: AbortSignal): Promise<void> {
    const dir = store.dir(id);
    await output(dir, 'thumb.jpg', async (tmp) => {
      if (media.cover !== null) {
        try {
          await ff([
            ...FF_QUIET, '-y', '-i', path.join(dir, media.original), '-map', `0:${media.cover}`, '-frames:v', '1',
            '-vf', `scale=${THUMB_SIDE}:${THUMB_SIDE}:force_original_aspect_ratio=decrease:out_range=pc,format=yuvj420p`, '-update', '1', tmp,
          ], signal);
          return;
        } catch (e) {
          if (signal.aborted) throw e; // a broken cover picture just means a waveform
        }
      }
      await writeFile(tmp, await waveformJpeg(await readFile(path.join(dir, 'peaks.bin'))));
    });
  }

  async function picture(id: string, media: StoredMedia, signal: AbortSignal): Promise<void> {
    const dir = store.dir(id);
    const v = media.meta.video!;
    let proxy = ['proxy.jpg', 'proxy.png'].find((n) => existsSync(path.join(dir, n)));
    if (!proxy || !existsSync(path.join(dir, 'thumb.jpg'))) {
      const scale = Math.min(1, PREVIEW_IMAGE_SIDE / Math.max(v.width, v.height));
      const width = Math.max(1, Math.round(v.width * scale)), height = Math.max(1, Math.round(v.height * scale));
      const rgba = await ff(imageRgbaArgs(path.join(dir, media.source), width, height), signal, width * height * 4 + 4096);
      if (rgba.length < width * height * 4) throw new Error('no picture could be read');
      let transparent = false;
      if (v.hasAlpha) for (let i = 3; i < width * height * 4 && !transparent; i += 4) transparent = rgba[i] < 255;
      proxy = transparent ? 'proxy.png' : 'proxy.jpg';
      await output(dir, proxy, (tmp) => encodeStill(rgba.subarray(0, width * height * 4), width, height, tmp, signal));
      await output(dir, 'thumb.jpg', async (tmp) => writeFile(tmp, await smallJpeg(rgba, width, height)));
    }
    store.update(id, (m) => {
      m.item.hasAlpha = proxy === 'proxy.png';
      m.item.proxy = true;
    });
  }

  /** one of the browser's copies of a video: 'proxy.mp4', or the transparent 'alpha.webm' */
  async function encodeCopy(id: string, media: StoredMedia, name: 'proxy.mp4' | 'alpha.webm', signal: AbortSignal, progress: (p: number) => void): Promise<void> {
    const dir = store.dir(id);
    const expected = Math.max(1, (media.item.duration ?? 0) * media.meta.video!.fps);
    await output(dir, name, async (tmp) => {
      signal.throwIfAborted();
      const args = (name === 'proxy.mp4' ? proxyArgs : alphaProxyArgs)(path.join(dir, media.source), media.meta, tmp);
      const child = spawnTracked('ffmpeg', ['-progress', 'pipe:1', '-nostats', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
      const kill = () => child.kill('SIGKILL');
      signal.addEventListener('abort', kill, { once: true });
      let log = '';
      child.stderr!.on('data', (d) => (log = (log + d).slice(-2000)));
      createInterface({ input: child.stdout! }).on('line', (line) => {
        if (line.startsWith('frame=')) progress(Math.min(1, Number(line.slice(6)) / expected));
      });
      const [code] = await once(child, 'close');
      signal.removeEventListener('abort', kill);
      signal.throwIfAborted();
      if (code !== 0) throw new Error(log.trim().split('\n').slice(-3).join(' | ') || 'the preview could not be encoded');
    });
  }

  async function frameIndex(id: string, media: StoredMedia, signal: AbortSignal): Promise<void> {
    const dir = store.dir(id);
    await output(dir, 'index.json', async (tmp) => {
      const proxy = path.join(dir, 'proxy.mp4');
      signal.throwIfAborted();
      const r = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pos,size,flags', '-of', 'compact=p=0', proxy], { signal, maxStdout: 256 * 1024 * 1024 });
      if (r.code !== 0) throw new Error('the preview could not be indexed');
      const offsets: number[] = [], sizes: number[] = [], keys: number[] = [];
      for (const line of r.stdout.toString().split('\n')) {
        const m = line.match(/size=(\d+)\|pos=(\d+)\|flags=(\S)/);
        if (!m) continue;
        if (m[3] === 'K') keys.push(offsets.length);
        sizes.push(Number(m[1]));
        offsets.push(Number(m[2]));
      }
      if (!offsets.length) throw new Error('the preview has no frames');
      const config = await readAvcConfig(proxy);
      const index: FrameIndex = {
        codec: config.codec, description: config.description.toString('base64'), width: config.width, height: config.height,
        fps: media.meta.video!.fps, frames: offsets.length, offsets, sizes, keys,
      };
      await writeFile(tmp, JSON.stringify(index));
    });
  }

  async function filmstrip(id: string, media: StoredMedia, signal: AbortSignal): Promise<void> {
    if (media.item.filmstrip) return;
    const dir = store.dir(id);
    const v = media.meta.video!;
    const duration = media.item.duration ?? 0;
    // tiles every half second for short films, at most about 480 for long ones
    const interval = Math.max(0.5, Math.ceil((duration / 480) * 2) / 2);
    const count = Math.max(1, Math.ceil(duration / interval - 1e-3));
    const aspect = v.width / v.height;
    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
    const tileW = Math.min(320, Math.max(16, even(TILE_HEIGHT * aspect)));
    const tileH = Math.min(TILE_HEIGHT * 2, Math.max(2, even(tileW / aspect)));
    const prefix = `tmp-${randomBytes(6).toString('hex')}-`;
    const perSheet = SHEET.cols * SHEET.rows;
    const sheets = Math.ceil(count / perSheet);
    try {
      // long films have a key frame every half second: decoding only those is quick
      const quickly = duration > 60 ? ['-skip_frame', 'nokey'] : [];
      await ff([
        ...FF_QUIET, '-y', ...quickly, '-i', path.join(dir, 'proxy.mp4'), '-an', '-vf',
        // the clones make sure that even a film of two frames fills every tile
        `tpad=stop_mode=clone:stop_duration=${interval},fps=fps=1000/${Math.round(interval * 1000)}:start_time=0:round=near,`
        + `tpad=stop_mode=clone:stop=${count},trim=end_frame=${count},`
        + `scale=${tileW}:${tileH}:in_color_matrix=bt709:in_range=tv:out_color_matrix=bt601:out_range=pc,format=yuvj420p,tile=${SHEET.cols}x${SHEET.rows}`,
        // the muxer reads the whole path as a pattern: a "%" in the folder names must be doubled
        '-fps_mode', 'passthrough', '-q:v', '5', '-start_number', '0', '-f', 'image2', path.join(dir.replaceAll('%', '%%'), `${prefix}%d.jpg`),
      ], signal);
      let made = 0;
      for (; made < sheets && existsSync(path.join(dir, `${prefix}${made}.jpg`)); made++) {
        await rename(path.join(dir, `${prefix}${made}.jpg`), path.join(dir, `strip-${made}.jpg`));
      }
      if (!made) throw new Error('the filmstrip could not be made');
      const strip: Filmstrip = { interval, tileW, tileH, cols: SHEET.cols, rows: SHEET.rows, count: Math.min(count, made * perSheet), sheets: made };
      store.update(id, (m) => (m.item.filmstrip = strip));
    } finally {
      for (const name of readdirSync(dir)) if (name.startsWith(prefix)) await rm(path.join(dir, name), { force: true });
    }
  }

  // ---------------------------------------------------------------- scheduling

  /** once more after a short pause (a signal or a full disk may have hit ffmpeg) */
  async function twice(signal: AbortSignal, task: () => Promise<void>): Promise<void> {
    try {
      await task();
    } catch (e) {
      await delay(700, undefined, { signal });
      if (stopping || signal.aborted) throw e;
      await task();
    }
  }

  async function work(id: string, job: Job): Promise<void> {
    const signal = job.abort.signal;
    const media = store.get(id);
    if (!media || media.item.status !== 'processing') return;
    const progress = (p: number) => store.setProgress(id, p);
    const { type, hasAudio } = media.item;

    await quick(signal, () => twice(signal, async () => {
      signal.throwIfAborted();
      if (type === 'image') return picture(id, media, signal);
      if (type === 'video') await poster(id, signal, () => videoThumb(id, media, signal));
      progress(0.04);
      if (hasAudio) await sound(id, media, signal);
      job.soundDone(hasAudio);
      if (type === 'audio') await poster(id, signal, () => soundThumb(id, media, signal));
    }));

    if (type === 'video') {
      const from = hasAudio ? 0.15 : 0.05;
      progress(from);
      await heavy(signal, () => twice(signal, async () => {
        signal.throwIfAborted();
        // a transparent video gets a second copy that keeps the alpha, for the preview
        const alpha = !!media.item.hasAlpha;
        const span = (0.9 - from) * (alpha ? 0.4 : 1);
        await encodeCopy(id, media, 'proxy.mp4', signal, (p) => progress(from + p * span));
        await frameIndex(id, media, signal);
        if (alpha) await encodeCopy(id, media, 'alpha.webm', signal, (p) => progress(from + span + p * (0.9 - from - span)));
        store.update(id, (m) => (m.item.proxy = true));
        progress(0.93);
        await optional(id, 'filmstrip', signal, () => filmstrip(id, store.get(id) ?? media, signal));
      }));
    }

    let speech = false;
    if (hasAudio) {
      await optional(id, 'speech check', signal, async () => {
        const { rms } = JSON.parse(await readFile(path.join(store.dir(id), 'analysis.json'), 'utf8')) as AudioAnalysis;
        speech = soundsLikeSpeech(rms);
      });
    }

    // "ready" promises that the derived files are there, also after a power cut
    if (existsSync(store.dir(id))) await syncDir(store.dir(id));
    store.update(id, (m) => {
      if (speech) m.item.speech = true;
      m.item.status = 'ready';
      m.item.progress = 1;
      m.item.error = null;
    });
  }

  /** false when the database could not be written */
  function setState(id: string, status: 'processing' | 'failed', error: string | null): boolean {
    try {
      withSpace(() => store.update(id, (m) => {
        m.item.status = status;
        m.item.progress = 0;
        m.item.error = error;
      }));
      return true;
    } catch (e) {
      console.error(`could not record the state of ${id}:`, (e as Error).message);
      return false;
    }
  }

  function retry(id: string): boolean {
    if (stopping || jobs.has(id)) return false;
    const media = store.get(id);
    if (media?.item.status !== 'failed' || !existsSync(store.dir(id)) || !setState(id, 'processing', null)) return false;
    add(id);
    return true;
  }

  function add(id: string): void {
    if (stopping || jobs.has(id)) return;
    let soundDone!: (ok: boolean) => void;
    const audio = new Promise<boolean>((r) => (soundDone = r));
    const job: Job = { abort: new AbortController(), audio, soundDone, finished: Promise.resolve() };
    jobs.set(id, job);
    job.finished = work(id, job)
      .catch((e) => {
        if (stopping || job.abort.signal.aborted) return; // stays "processing": resumed later
        console.error(`processing ${id} failed:`, e);
        const full = isDiskFull(e) || /no space left/i.test((e as Error).message);
        setState(id, 'failed', full
          ? 'The disk was full while this file was being prepared. Free some space, then restart Reelsmith.'
          : 'The preview of this file could not be prepared. Restart Reelsmith to try again.');
      })
      .finally(() => {
        job.soundDone(existsSync(path.join(store.dir(id), 'audio.pcm')));
        jobs.delete(id);
      });
  }

  return {
    add,
    retry,
    async cancel(id) {
      const job = jobs.get(id);
      if (!job) return;
      job.abort.abort();
      await Promise.race([job.finished, delay(3000, undefined, { ref: false })]);
    },
    audioReady(id) {
      return jobs.get(id)?.audio ?? Promise.resolve(existsSync(path.join(store.dir(id), 'audio.pcm')));
    },
    resume() {
      for (const media of store.list()) {
        const dir = store.dir(media.item.id);
        const status = media.item.status;
        if (status === 'ready' || !existsSync(dir)) continue;
        for (const name of readdirSync(dir)) if (name.startsWith('tmp-')) rmSync(path.join(dir, name), { force: true });
        // what failed before may have failed for a passing reason: a full disk, a killed encoder
        if (status === 'failed') retry(media.item.id);
        else add(media.item.id);
      }
    },
    async stop() {
      stopping = true;
      const all = [...jobs.values()];
      for (const job of all) job.abort.abort();
      await Promise.race([Promise.allSettled(all.map((j) => j.finished)), delay(1500, undefined, { ref: false })]);
    },
  };
}
