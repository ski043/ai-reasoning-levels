// Turns each upload into what the editor needs: a low-resolution H.264 proxy (readable while it is
// still being made), 48 kHz PCM sound, a waveform and timeline thumbnails.

import fs from 'node:fs';
import path from 'node:path';
import { AUDIO_RATE, clamp } from '../shared/model.ts';
import { commitFile, fsyncPath, writeFileDurable } from './db.ts';
import { colorFilters, even, fpsArg, rebase } from './filters.ts';
import { type MediaRow, type StoredInfo, getMediaRow, listMediaRows, mediaDir, originalPath, setMediaState, storedInfo } from './media-db.ts';
import { ffmpeg, start } from './proc.ts';

export interface ProxyIndex {
  codec: string;
  width: number;
  height: number;
  fps: [number, number];
  /** Frames the finished proxy will have. */
  frames: number;
  /** Byte position of each frame; one more entry than there are frames. */
  offsets: number[];
  keys: number[];
  complete: boolean;
}

const liveIndex = new Map<string, ProxyIndex>();
const livePeaks = new Map<string, number[]>();
const progress = new Map<string, number>();
const waiting = new Map<string, { resolve: () => void; reject: (e: Error) => void }[]>();
const queue: string[] = [];
const running = new Map<string, { cancel: () => void }>();
const CONCURRENCY = 2;

export const progressOf = (id: string) => progress.get(id) ?? 0;

export function proxyIndex(id: string): ProxyIndex | null {
  const live = liveIndex.get(id);
  if (live) return live;
  try {
    return JSON.parse(fs.readFileSync(path.join(mediaDir(id), 'index.json'), 'utf8')) as ProxyIndex;
  } catch {
    return null;
  }
}

export function peaksOf(id: string): Buffer {
  const live = livePeaks.get(id);
  if (live) return Buffer.from(live);
  try {
    return fs.readFileSync(path.join(mediaDir(id), 'peaks.bin'));
  } catch {
    return Buffer.alloc(0);
  }
}

/** The finished file, or the one still being written. */
export function mediaFile(id: string, name: 'proxy.h264' | 'audio.pcm'): string {
  const done = path.join(mediaDir(id), name);
  return fs.existsSync(done) ? done : `${done}.tmp`;
}

export function enqueue(id: string, urgent = false): void {
  if (running.has(id)) return;
  const at = queue.indexOf(id);
  if (at >= 0) {
    if (!urgent) return;
    queue.splice(at, 1);
  }
  if (urgent) queue.unshift(id);
  else queue.push(id);
  pump();
}

/** Resolves when a file has been processed. */
export function whenReady(id: string): Promise<void> {
  const row = getMediaRow(id);
  if (!row) return Promise.reject(new Error('A media file is missing.'));
  if (row.status === 'ready') return Promise.resolve();
  if (row.status === 'failed') return Promise.reject(new Error(`"${row.name}" could not be processed: ${row.error ?? 'unknown error'}`));
  return new Promise((resolve, reject) => {
    waiting.set(id, [...(waiting.get(id) ?? []), { resolve, reject }]);
    enqueue(id, true);
  });
}

export function cancelProcessing(id: string): void {
  const at = queue.indexOf(id);
  if (at >= 0) queue.splice(at, 1);
  running.get(id)?.cancel();
}

export function resumeProcessing(): void {
  for (const row of listMediaRows(true)) if (row.status === 'processing') enqueue(row.id);
}

function settle(id: string, error?: Error): void {
  for (const w of waiting.get(id) ?? []) error ? w.reject(error) : w.resolve();
  waiting.delete(id);
}

function pump(): void {
  while (running.size < CONCURRENCY && queue.length) {
    const id = queue.shift()!;
    const row = getMediaRow(id);
    if (!row) continue;
    let cancelled = false;
    let kill = () => {};
    running.set(id, {
      cancel: () => {
        cancelled = true;
        kill();
      },
    });
    progress.set(id, 0);
    process_(row, (fn) => (kill = fn))
      .then(() => settle(id))
      .catch((e: Error) => {
        if (!cancelled && getMediaRow(id)) {
          console.error(`Processing ${row.name} failed:`, e.message);
          setMediaState(id, 'failed', 'The file could not be prepared for editing.');
          settle(id, e);
        }
      })
      .finally(() => {
        running.delete(id);
        liveIndex.delete(id);
        livePeaks.delete(id);
        progress.delete(id);
        pump();
      });
  }
}

type OnKill = (kill: () => void) => void;

async function process_(row: MediaRow, onKill: OnKill): Promise<void> {
  const info = storedInfo(row);
  if (row.type === 'image') await processImage(row, info);
  else await processStreams(row, info, onKill);
}

async function processImage(row: MediaRow, info: StoredInfo): Promise<void> {
  const dir = mediaDir(row.id);
  const full = path.join(dir, 'full.png');
  const pix = info.alpha ? 'rgba' : 'rgb24';
  // Decoding to PNG first applies rotation and assembles tiled phone pictures.
  await ffmpeg(['-i', originalPath(row), '-frames:v', '1', '-pix_fmt', pix, '-f', 'image2', '-c:v', 'png', `${full}.tmp`]);
  commitFile(`${full}.tmp`, full);
  const w = row.width!;
  const h = row.height!;
  const s = Math.min(1, 2048 / Math.max(w, h));
  const pw = Math.max(1, Math.round(w * s));
  const ph = Math.max(1, Math.round(h * s));
  const preview = path.join(dir, 'preview.png');
  await ffmpeg(['-i', full, '-vf', `scale=${pw}:${ph}:flags=lanczos`, '-pix_fmt', pix, '-f', 'image2', '-c:v', 'png', `${preview}.tmp`]);
  commitFile(`${preview}.tmp`, preview);
  const t = Math.min(1, 320 / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * t));
  const th = Math.max(1, Math.round(h * t));
  const thumb = path.join(dir, 'thumbs-0.jpg');
  await ffmpeg(['-i', preview, '-filter_complex', `color=black:s=${tw}x${th}[bg];[0]scale=${tw}:${th}[fg];[bg][fg]overlay=format=auto`, '-frames:v', '1', '-q:v', '4', thumb]);
  fsyncPath(thumb);
  info.preview = { width: pw, height: ph };
  info.thumbs = { interval: 1, width: tw, height: th, columns: 1, rows: 1, count: 1 };
  setMediaState(row.id, 'ready', null, info);
}

const AUD = Buffer.from([0, 0, 0, 1, 9]);

/** Cuts an H.264 byte stream into frames at access unit delimiters. */
class AccessUnits {
  private buf: Buffer = Buffer.alloc(0);
  private scanned = 1;
  push(chunk: Buffer, emit: (au: Buffer) => void): void {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const i = this.buf.indexOf(AUD, this.scanned);
      if (i < 0) break;
      emit(this.buf.subarray(0, i));
      this.buf = this.buf.subarray(i);
      this.scanned = 1;
    }
    this.scanned = Math.max(1, this.buf.length - AUD.length + 1);
  }
  flush(emit: (au: Buffer) => void): void {
    if (this.buf.length > AUD.length) emit(this.buf);
    this.buf = Buffer.alloc(0);
  }
}

function inspect(au: Buffer): { key: boolean; codec: string | null } {
  let key = false;
  let codec: string | null = null;
  const prefix = Buffer.from([0, 0, 1]);
  for (let i = au.indexOf(prefix); i >= 0 && i + 3 < au.length; i = au.indexOf(prefix, i + 3)) {
    const type = au[i + 3]! & 31;
    if (type === 7) codec = 'avc1.' + au.subarray(i + 4, i + 7).toString('hex');
    if (type === 5) {
      key = true;
      break;
    }
    if (type === 1) break;
  }
  return { key, codec };
}

async function processStreams(row: MediaRow, info: StoredInfo, onKill: OnKill): Promise<void> {
  const dir = mediaDir(row.id);
  for (const f of fs.readdirSync(dir)) if (f !== row.file) fs.rmSync(path.join(dir, f), { force: true });
  const duration = row.duration!;
  const video = info.video;
  const args = ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-copyts', '-i', originalPath(row)];
  const graph: string[] = [];
  const outputs: string[] = [];
  let index: ProxyIndex | null = null;
  let thumbs: StoredInfo['thumbs'];

  if (video) {
    const w = row.width!;
    const h = row.height!;
    const scale = Math.min(1, 720 / Math.min(w, h), 1920 / Math.max(w, h));
    const pw = even(w * scale);
    const ph = even(h * scale);
    const rate = video.fps[0] / video.fps[1];
    const interval = duration <= 150 ? 1 : duration <= 600 ? 2 : duration <= 3600 ? 5 : 10;
    const th = 90;
    const tw = even(clamp((th * w) / h, 40, 240));
    graph.push(
      `[0:${video.index}]${rebase(video.origin)}fps=fps=${fpsArg(video.fps)}:start_time=0,tpad=stop_mode=clone:stop_duration=${(duration + 1).toFixed(3)},trim=end_frame=${video.frames},split=2[pv][tv]`,
      `[pv]${colorFilters(video, pw, ph, 'yuv420p').join(',')}[vp]`,
      `[tv]tpad=stop_mode=clone:stop_duration=${interval},fps=fps=1/${interval}:start_time=0,${colorFilters(video, tw, th, 'rgba').join(',')},scale=out_color_matrix=smpte170m:out_range=pc,format=yuvj420p,tile=10x5[vt]`,
    );
    outputs.push(
      '-map', '[vp]', '-fps_mode', 'passthrough', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
      '-g', String(Math.max(1, Math.round(rate / 2))), '-bf', '0', '-x264-params', 'aud=1:repeat-headers=1', '-f', 'h264', 'pipe:1',
      '-map', '[vt]', '-fps_mode', 'passthrough', '-q:v', '4', '-start_number', '0', path.join(dir, 'thumbs-%d.jpg'),
    );
    index = { codec: 'avc1.64001f', width: pw, height: ph, fps: video.fps, frames: video.frames, offsets: [0], keys: [], complete: false };
    thumbs = { interval, width: tw, height: th, columns: 10, rows: 5, count: Math.max(1, Math.ceil(duration / interval - 0.5)) };
    info.proxy = { width: pw, height: ph };
    liveIndex.set(row.id, index);
  }

  const hasAudio = !!row.has_audio && info.audioIndex !== null;
  if (hasAudio) {
    graph.push(`[0:${info.audioIndex}]${rebase(info.origin, 'asetpts')}aresample=${AUDIO_RATE}:async=1:first_pts=0,aformat=sample_fmts=s16:channel_layouts=stereo,apad,atrim=end=${duration}[a]`);
    outputs.push('-map', '[a]', '-c:a', 'pcm_s16le', '-f', 's16le', 'pipe:3');
    livePeaks.set(row.id, []);
  }

  const proxyTmp = path.join(dir, 'proxy.h264.tmp');
  const pcmTmp = path.join(dir, 'audio.pcm.tmp');
  const videoFd = video ? fs.openSync(proxyTmp, 'w') : -1;
  const audioFd = hasAudio ? fs.openSync(pcmTmp, 'w') : -1;

  try {
    const code = await new Promise<{ code: number; stderr: string }>((resolve, reject) => {
      const stdio: ('ignore' | 'pipe')[] = ['ignore', video ? 'pipe' : 'ignore', 'pipe'];
      if (hasAudio) stdio.push('pipe');
      const child = start('ffmpeg', [...args, '-filter_complex', graph.join(';'), ...outputs], { stdio });
      onKill(() => child.kill('SIGKILL'));
      let stderr = '';
      child.stderr!.on('data', (d: Buffer) => {
        if (stderr.length < 4000) stderr += d.toString();
      });

      if (video && index) {
        const units = new AccessUnits();
        let position = 0;
        let found = false;
        const emit = (au: Buffer) => {
          const { key, codec } = inspect(au);
          if (codec && !found) {
            index!.codec = codec;
            found = true;
          }
          fs.writeSync(videoFd, au);
          position += au.length;
          if (key) index!.keys.push(index!.offsets.length - 1);
          index!.offsets.push(position);
          progress.set(row.id, Math.min(0.99, (index!.offsets.length - 1) / index!.frames));
        };
        child.stdout!.on('data', (d: Buffer) => units.push(d, emit));
        child.stdout!.on('end', () => units.flush(emit));
      }

      if (hasAudio) {
        const peaks = livePeaks.get(row.id)!;
        let bytes = 0;
        let loudest = 0;
        let filled = 0;
        let carry = Buffer.alloc(0);
        const pipe = child.stdio[3] as NodeJS.ReadableStream;
        pipe.on('data', (d: Buffer) => {
          fs.writeSync(audioFd, d);
          bytes += d.length;
          const data = carry.length ? Buffer.concat([carry, d]) : d;
          const usable = data.length - (data.length % 2);
          for (let i = 0; i < usable; i += 2) {
            const v = Math.abs(data.readInt16LE(i));
            if (v > loudest) loudest = v;
            // 480 stereo samples per peak: 100 peaks a second.
            if (++filled === 960) {
              peaks.push(Math.min(255, Math.round((loudest / 32767) * 255)));
              loudest = 0;
              filled = 0;
            }
          }
          carry = Buffer.from(data.subarray(usable));
          if (!video) progress.set(row.id, Math.min(0.99, bytes / (duration * AUDIO_RATE * 4)));
        });
        pipe.on('end', () => {
          if (filled) peaks.push(Math.min(255, Math.round((loudest / 32767) * 255)));
        });
      }

      child.once('error', reject);
      child.once('close', (c) => resolve({ code: c ?? -1, stderr }));
    });

    const made = index ? index.offsets.length - 1 : 0;
    // A file that is damaged part way through still yields the part that can be read.
    const salvaged = video ? made > 0 : hasAudio && fs.fstatSync(audioFd).size > 0;
    if (code.code !== 0 && !salvaged) throw new Error(code.stderr.trim().split('\n').slice(-3).join(' | ') || `ffmpeg exited with ${code.code}`);
    if (video && made === 0) throw new Error('No video frames could be decoded.');
  } finally {
    if (videoFd >= 0) fs.closeSync(videoFd);
    if (audioFd >= 0) fs.closeSync(audioFd);
  }

  if (!getMediaRow(row.id)) return;
  if (video && index) {
    index.frames = index.offsets.length - 1;
    index.complete = true;
    info.video = { ...video, frames: index.frames };
    commitFile(proxyTmp, path.join(dir, 'proxy.h264'));
    writeFileDurable(path.join(dir, 'index.json'), JSON.stringify(index));
    const sheets = fs.readdirSync(dir).filter((f) => /^thumbs-\d+\.jpg$/.test(f));
    for (const s of sheets) fsyncPath(path.join(dir, s));
    thumbs!.count = clamp(thumbs!.count, 1, Math.max(1, sheets.length * 50));
    info.thumbs = thumbs;
  }
  if (hasAudio) {
    commitFile(pcmTmp, path.join(dir, 'audio.pcm'));
    writeFileDurable(path.join(dir, 'peaks.bin'), Buffer.from(livePeaks.get(row.id)!));
  }
  setMediaState(row.id, 'ready', null, info);
}
