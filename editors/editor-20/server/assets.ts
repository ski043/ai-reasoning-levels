/** Prepares what the editor needs for smooth editing: preview copy, thumbnails, sound data. */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import sharp, { type Sharp } from 'sharp';
import heicConvert from 'heic-convert';
import { ffmpeg } from './ffmpeg.ts';
import { commitFile, exists, newId, once, semaphore } from './util.ts';
import { busy, collectGarbage, getRecord, mediaFile, setStatus, updateInfo, type MediaRecord } from './store.ts';
import { q } from './db.ts';
import { BT709_TAGS, toProxy } from './video.ts';
import { PEAKS_PER_SECOND, SAMPLE_RATE, variantKey, type Variant } from '../shared/audiomix.ts';

const shared = once();
const tmpName = (file: string) => file.replace(/(\.[a-z0-9]+)$/i, `.${newId()}.tmp$1`);
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

async function produce(final: string, make: (tmp: string) => Promise<unknown>): Promise<string> {
  if (exists(final)) return final;
  return shared(final, async () => {
    if (exists(final)) return final;
    const tmp = tmpName(final);
    try {
      await make(tmp);
      await commitFile(tmp, final);
    } finally {
      await fsp.rm(tmp, { force: true });
    }
    return final;
  });
}

// ---------------------------------------------------------------- images

export async function loadImage(source: string, kind: 'sharp' | 'heic' | 'ffmpeg'): Promise<Sharp> {
  const options = { limitInputPixels: 2e8, density: 144 };
  if (kind === 'sharp') return sharp(source, options);
  if (kind === 'heic') {
    try {
      const png = await heicConvert({ buffer: (await fsp.readFile(source)) as unknown as ArrayBufferLike, format: 'PNG' });
      return sharp(Buffer.from(png), options);
    } catch {
      /* fall through to ffmpeg, which reads some HEIF files itself */
    }
  }
  const tmp = `${source}.${newId()}.png`;
  try {
    await ffmpeg(['-i', source, '-frames:v', '1', '-update', '1', tmp]);
    return sharp(await fsp.readFile(tmp), options);
  } finally {
    await fsp.rm(tmp, { force: true });
  }
}

/** Upright, sRGB copy of a picture that the renderer and the browser both use. */
export function normalizedImage(rec: MediaRecord): Promise<string> {
  return produce(mediaFile(rec.id, 'image.png'), async (tmp) => {
    const img = await loadImage(mediaFile(rec.id, rec.info.file), rec.info.imageKind ?? 'sharp');
    await img.rotate().resize(8192, 8192, { fit: 'inside', withoutEnlargement: true }).toColorspace('srgb').png({ compressionLevel: 6 }).toFile(tmp);
  });
}

async function imageAssets(rec: MediaRecord): Promise<void> {
  const full = await normalizedImage(rec);
  await produce(mediaFile(rec.id, 'preview.webp'), (tmp) =>
    sharp(full, { limitInputPixels: 2e8 }).resize(1920, 1920, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 92, alphaQuality: 100 }).toFile(tmp));
  await produce(mediaFile(rec.id, 'thumbs.jpg'), (tmp) =>
    sharp(full, { limitInputPixels: 2e8 }).resize(240, 135, { fit: 'inside' }).flatten({ background: '#202024' }).jpeg({ quality: 82 }).toFile(tmp));
}

// ---------------------------------------------------------------- video

export function proxySize(width: number, height: number): { width: number; height: number } {
  const k = Math.min(1, 1280 / Math.max(width, height));
  return { width: even(width * k), height: even(height * k) };
}

async function videoProxy(rec: MediaRecord, onProgress: (p: number) => void): Promise<void> {
  const info = rec.info;
  const size = proxySize(info.width!, info.height!);
  const filters = [info.fps && info.fps > 61 ? 'fps=60:start_time=0:round=up' : '', toProxy(info.picture!, size.width, size.height)].filter(Boolean).join(',');
  await produce(mediaFile(rec.id, 'proxy.mp4'), (tmp) =>
    ffmpeg([
      '-i', mediaFile(rec.id, info.file), '-map', '0:v:0', '-vf', filters,
      '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'fastdecode', '-crf', '21', '-g', '15', '-bf', '0', '-pix_fmt', 'yuv420p', ...BT709_TAGS,
      '-fps_mode', 'passthrough', '-enc_time_base', 'demux', '-video_track_timescale', '90000', '-an', '-movflags', '+faststart', tmp,
    ], { duration: info.duration!, onProgress }));
  updateInfo(rec.id, (i) => { i.proxy = size; });
}

async function thumbnails(rec: MediaRecord): Promise<void> {
  const proxy = mediaFile(rec.id, 'proxy.mp4');
  const duration = rec.info.duration!;
  const size = proxySize(rec.info.width!, rec.info.height!);
  const height = 90;
  const width = even(Math.min(320, (size.width / size.height) * height));
  const interval = Math.max(0.5, duration / 240);
  const count = Math.max(1, Math.ceil(duration / interval));
  const cols = Math.min(10, count);
  const rows = Math.ceil(count / cols);
  await produce(mediaFile(rec.id, 'thumbs.jpg'), (tmp) =>
    ffmpeg(['-i', proxy, '-vf', `fps=1/${interval.toFixed(6)}:start_time=0:round=up,scale=${width}:${height},tpad=stop_mode=clone:stop_duration=${(interval * cols).toFixed(3)},tile=${cols}x${rows}`, '-frames:v', '1', '-q:v', '5', '-update', '1', tmp]));
  updateInfo(rec.id, (i) => { i.thumbs = { interval, count, cols, rows, width, height }; });
}

// ---------------------------------------------------------------- sound

export function basePcm(rec: MediaRecord): Promise<string> {
  return produce(mediaFile(rec.id, 'audio.pcm'), (tmp) =>
    ffmpeg(['-i', mediaFile(rec.id, rec.info.file), '-map', '0:a:0', '-vn', '-af', `aresample=${SAMPLE_RATE}:async=1:first_pts=0`, '-ac', '2', '-ar', String(SAMPLE_RATE), '-f', 's16le', tmp]));
}

/** The sound as something an <audio> element can play. */
export async function soundFile(rec: MediaRecord): Promise<string> {
  const pcm = await basePcm(rec);
  return produce(mediaFile(rec.id, 'sound.m4a'), (tmp) =>
    ffmpeg(['-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '2', '-i', pcm, '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-f', 'mp4', tmp]));
}

export async function peaksFile(rec: MediaRecord): Promise<string> {
  const pcm = await basePcm(rec);
  return produce(mediaFile(rec.id, 'peaks.bin'), async (tmp) => {
    const bin = SAMPLE_RATE / PEAKS_PER_SECOND;
    const peaks: number[] = [];
    let max = 0;
    let n = 0;
    let odd: Buffer | null = null;
    for await (let chunk of fs.createReadStream(pcm, { highWaterMark: 1 << 20 }) as AsyncIterable<Buffer>) {
      if (odd) chunk = Buffer.concat([odd, chunk]);
      const frames = Math.floor(chunk.length / 4);
      for (let i = 0; i < frames; i++) {
        const l = Math.abs(chunk.readInt16LE(i * 4));
        const r = Math.abs(chunk.readInt16LE(i * 4 + 2));
        if (l > max) max = l;
        if (r > max) max = r;
        if (++n === bin) { peaks.push(Math.min(255, Math.round((max / 32768) * 255))); max = 0; n = 0; }
      }
      odd = chunk.length % 4 ? chunk.subarray(frames * 4) : null;
    }
    if (n) peaks.push(Math.min(255, Math.round((max / 32768) * 255)));
    await fsp.writeFile(tmp, Uint8Array.from(peaks));
  });
}

/** atempo starts sounds a little early; these delays were measured with click tracks. */
export function tempoDelay(speed: number): number {
  if (Math.abs(speed - 1) < 1e-4) return 0;
  if (speed > 1) return speed <= 2 ? 0.013 : 0.019;
  if (speed >= 0.75) return 0.026;
  if (speed >= 0.5) return 0.026 + ((0.75 - speed) / 0.25) * 0.014;
  return 0.04 + Math.min(1, (0.5 - speed) / 0.25) * 0.065;
}

function tempoChain(speed: number): string[] {
  const out: string[] = [];
  let s = speed;
  while (s < 0.5) { out.push('atempo=0.5'); s /= 0.5; }
  while (s > 2) { out.push('atempo=2'); s /= 2; }
  if (Math.abs(s - 1) > 1e-4) out.push(`atempo=${s.toFixed(5)}`);
  if (out.length) out.push(`adelay=delays=${Math.round(tempoDelay(speed) * 48000)}S:all=1`);
  return out;
}

const FX: Record<string, string[]> = {
  deep: ['asetrate=48000*0.79', 'aresample=48000', 'atempo=1.265823', 'adelay=delays=13:all=1'],
  high: ['asetrate=48000*1.4', 'aresample=48000', 'atempo=0.714286', 'adelay=delays=30:all=1'],
  telephone: ['highpass=f=400', 'highpass=f=400', 'lowpass=f=3000', 'lowpass=f=3000', 'volume=1.8'],
  radio: ['highpass=f=250', 'lowpass=f=4800', 'acompressor=threshold=0.08:ratio=6:makeup=3'],
  echo: ['aecho=0.8:0.75:230|460:0.4|0.22'],
  hall: ['aecho=0.8:0.8:37|61|89|127:0.35|0.3|0.25|0.2'],
  enhance: ['highpass=f=85', 'equalizer=f=220:t=q:w=1:g=-2', 'equalizer=f=3200:t=q:w=1:g=4', 'acompressor=threshold=0.1:ratio=3:attack=8:release=120:makeup=1.8', 'alimiter=limit=0.95'],
};

/** A processed version of a file's sound (speed, reverse, noise reduction, effects). */
export async function variantPcm(rec: MediaRecord, v: Variant): Promise<string> {
  const base = await basePcm(rec);
  const key = variantKey(v);
  if (key === 'base') return base;
  return produce(mediaFile(rec.id, `var-${key}.pcm`), async (tmp) => {
    const filters: string[] = [];
    if (v.reverse) filters.push('areverse');
    if (v.denoise) filters.push('highpass=f=70', 'afftdn=nr=20:nf=-35:tn=1');
    if (v.fx && FX[v.fx]) filters.push(...FX[v.fx]!);
    filters.push(...tempoChain(v.speed));
    // Keep the length exact so that positions still map onto the picture.
    const samples = Math.round((fs.statSync(base).size / 4) / v.speed);
    filters.push('apad', `atrim=end_sample=${samples}`);
    await ffmpeg(['-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '2', '-i', base, '-af', filters.join(','), '-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '2', tmp]);
  });
}

// ---------------------------------------------------------------- queue

const slot = semaphore(2);
const queued = new Set<string>();

async function process_(id: string): Promise<void> {
  const rec = getRecord(id);
  if (!rec || rec.status !== 'processing') return;
  busy.add(id);
  try {
    let done = 0;
    const report = (p: number) => {
      const now = Date.now();
      if (now - done > 300) { done = now; setStatus(id, 'processing', Math.min(0.99, p)); }
    };
    if (rec.type === 'image') await imageAssets(rec);
    else {
      if (rec.info.hasAudio) { await peaksFile(rec); report(0.1); }
      if (rec.type === 'video') {
        await videoProxy(rec, (p) => report(0.1 + p * 0.82));
        await thumbnails(getRecord(id, true)!);
      }
    }
    setStatus(id, 'ready', 1);
  } catch (err) {
    console.error(`Processing ${rec.name} failed:`, (err as Error).message);
    // A server that is shutting down kills ffmpeg; try again next start.
    if (!shuttingDown) setStatus(id, 'failed', 0, 'This file could not be prepared for editing');
  } finally {
    busy.delete(id);
    void collectGarbage();
  }
}

export let shuttingDown = false;
export const beginShutdown = () => { shuttingDown = true; };

export function enqueueProcessing(id: string): void {
  if (queued.has(id)) return;
  queued.add(id);
  void slot(() => process_(id)).finally(() => queued.delete(id));
}

export function resumeProcessing(): void {
  for (const r of q<{ id: string }>("SELECT id FROM media WHERE status = 'processing' AND deleted = 0 ORDER BY seq").all()) enqueueProcessing(r.id);
}
