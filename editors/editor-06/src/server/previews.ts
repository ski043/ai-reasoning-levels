// The ffmpeg runs behind previews: segments, filmstrips and posters. Knows nothing about queues or the database.
import { spawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { gopFrames, mediaFrames, previewSize, segmentFrames, STRIP_FRAMES, STRIP_HEIGHT, stripFrameWidth } from '@shared/segments';
import { rateString, sourceFrameIndex } from '@shared/timing';
import type { MediaItem } from '@shared/types';
import { decodeArgs, run, track, type VideoInfo } from './ffmpeg';

export type PreviewCodec = 'h264' | 'mjpeg';

/** A video as the preview code needs it. */
export interface VideoSource { path: string; info: VideoInfo; width: number; height: number; duration: number; previewFps: number; alpha: boolean; tables: string }

export function videoSource(item: MediaItem, info: VideoInfo, path: string, tables: string): VideoSource {
  return { path, info, tables, width: item.width!, height: item.height!, duration: item.duration!, previewFps: item.previewFps!, alpha: item.alpha };
}

/** JPEGs are BT.601 full range by definition; everything else here is BT.709 limited range. */
const TO_JPEG = 'scale=in_color_matrix=bt709:in_range=tv:out_color_matrix=bt601:out_range=pc,format=yuvj420p';
const JPEG_OUT = ['-c:v', 'mjpeg', '-q:v', '4', '-huffman', 'optimal', '-f', 'mjpeg', 'pipe:1'];

/** `decodeArgs(...)` with another filter at the end of its chain. */
function withFilter(args: string[], filter: string): string[] {
  const at = args.indexOf('-vf') + 1;
  return args.with(at, `${args[at]},${filter}`);
}

function encoderArgs(codec: PreviewCodec, fps: number): string[] {
  if (codec === 'mjpeg') return JPEG_OUT;
  const gop = String(gopFrames(fps));
  return [
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-profile:v', 'high', '-bf', '0', '-g', gop, '-keyint_min', gop, '-sc_threshold', '0',
    // Segments are not always a whole number of GOPs long, so their first frames are asked for explicitly.
    '-force_key_frames', `expr:not(mod(n,${segmentFrames(fps)}))`,
    '-x264-params', 'aud=1:repeat-headers=1:colorprim=bt709:transfer=bt709:colormatrix=bt709:range=tv', '-f', 'h264', 'pipe:1',
  ];
}

/** Cuts an endless stream of frames into segments of `perSegment` frames. */
export class SegmentCutter {
  private buffer: Buffer = Buffer.alloc(0);
  private searched = 0;
  private frames = 0;
  private readonly mark: Buffer;
  /** Where in the mark the new frame begins. */
  private readonly cut: number;

  constructor(codec: PreviewCodec, private readonly perSegment: number, private readonly emit: (segment: Buffer) => void) {
    // h264: the access-unit delimiter before each frame. mjpeg: end of one picture, start of the next.
    this.mark = codec === 'h264' ? Buffer.from([0, 0, 0, 1, 9]) : Buffer.from([0xff, 0xd9, 0xff, 0xd8]);
    this.cut = codec === 'h264' ? 0 : 2;
    if (codec === 'mjpeg') this.frames = 1;
  }

  push(chunk: Buffer) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    for (;;) {
      const at = this.buffer.indexOf(this.mark, this.searched);
      if (at < 0) break;
      this.searched = at + 1;
      if (++this.frames <= this.perSegment) continue;
      this.emit(this.buffer.subarray(0, at + this.cut));
      this.buffer = this.buffer.subarray(at + this.cut);
      this.searched = 1;
      this.frames = 1;
    }
    this.searched = Math.max(this.searched, this.buffer.length - this.mark.length + 1);
  }

  /** The last segment; returns how many frames it has. */
  finish(): number {
    if (!this.buffer.length) return 0;
    this.emit(this.buffer);
    return this.frames;
  }
}

export interface SegmentRun {
  source: VideoSource;
  codec: PreviewCodec;
  first: number; count: number;
  /** Runs with low priority. */
  background?: boolean;
  signal?: AbortSignal;
  /** Called in order; the next one waits until it has settled. */
  onSegment: (n: number, data: Buffer) => Promise<void>;
}

/** Makes segments [first, first + count). Rejects when one cannot be made; those before it have been delivered. */
export async function encodeSegments(job: SegmentRun): Promise<void> {
  let next = job.first;
  const onSegment = async (n: number, data: Buffer) => { await job.onSegment(n, data); next = n + 1; };
  const attempt = (software: boolean) => encodeOnce({ ...job, first: next, count: job.first + job.count - next, onSegment }, software);
  if (!job.source.info.heavy) return attempt(true);
  try { await attempt(false); } catch (e) {
    if (job.signal?.aborted || next === job.first + job.count) throw e;
    await attempt(true);
  }
}

async function encodeOnce({ source: s, codec, first, count, background, signal, onSegment }: SegmentRun, software: boolean): Promise<void> {
  const per = segmentFrames(s.previewFps);
  const from = first * per;
  const frames = Math.min(mediaFrames(s.duration, s.previewFps) - from, count * per);
  const decode = decodeArgs(s.path, s.info, {
    from, count: frames, rate: s.previewFps, ...previewSize(s.width, s.height, codec), format: 'yuv420p', stackAlpha: s.alpha, tables: s.tables, software,
  });
  const child = track(spawn('ffmpeg', ['-max_error_rate', '1', ...(codec === 'mjpeg' ? withFilter(decode, TO_JPEG) : decode), ...encoderArgs(codec, s.previewFps)], { stdio: ['ignore', 'pipe', 'pipe'] }));
  if (background && child.pid) try { setPriority(child.pid, constants.priority.PRIORITY_LOW); } catch { /* it has already ended */ }
  const kill = () => child.kill('SIGKILL');
  signal?.addEventListener('abort', kill, { once: true });
  let log = '';
  child.stderr.on('data', (b: Buffer) => { if (log.length < 10_000) log += b.toString(); });
  const closed = new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  closed.catch(() => {});

  const ready: Buffer[] = [];
  let n = first;
  const deliver = async () => { for (let data = ready.shift(); data; data = ready.shift()) await onSegment(n++, data); };
  const cutter = new SegmentCutter(codec, per, (data) => ready.push(data));
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) { cutter.push(chunk); if (ready.length) await deliver(); }
    const code = await closed;
    signal?.throwIfAborted();
    const made = (n - first) * per + cutter.finish();
    if (code !== 0 || made !== frames || (!software && /hardware accelerator failed/i.test(log))) {
      throw new Error(`ffmpeg made ${made} of ${frames} frames from frame ${from} of ${s.path} (exit code ${code}): ${log.trim().slice(0, 500)}`);
    }
    await deliver();
  } finally {
    signal?.removeEventListener('abort', kill);
    kill();
  }
}

// ---------------------------------------------------------------- filmstrips

/** The preview frames shown in filmstrip `n`, one per second. */
function stripFrames(s: Pick<VideoSource, 'duration' | 'previewFps'>, n: number): number[] {
  const last = mediaFrames(s.duration, s.previewFps) - 1;
  const seconds = Array.from({ length: STRIP_FRAMES }, (_, i) => n * STRIP_FRAMES + i).filter((t, i) => i === 0 || t < s.duration);
  return seconds.map((t) => Math.min(last, sourceFrameIndex(t, s.previewFps)));
}

/** The h264 segments filmstrip `n` is made from: [first, last]. */
export function stripSegments(s: Pick<VideoSource, 'duration' | 'previewFps'>, n: number): [number, number] {
  const frames = stripFrames(s, n), per = segmentFrames(s.previewFps);
  return [Math.floor(frames[0] / per), Math.floor(frames.at(-1)! / per)];
}

/** Ten pictures side by side, taken from finished h264 segments; places after the end stay black. */
export async function makeStrip(s: VideoSource, n: number, segmentPath: (segment: number) => string): Promise<Buffer> {
  const [a, b] = stripSegments(s, n);
  const start = a * segmentFrames(s.previewFps);
  const wanted = [...new Set(stripFrames(s, n))].map((f) => `eq(n,${f - start})`).join('+');
  const filter = [
    `select='${wanted}'`, ...(s.alpha ? ['crop=iw:ih/2:0:0'] : []),
    `scale=${stripFrameWidth(s.width, s.height)}:${STRIP_HEIGHT}:flags=area:in_color_matrix=bt709:in_range=tv:out_color_matrix=bt601:out_range=pc`, 'format=yuvj420p', 'setsar=1', `tile=${STRIP_FRAMES}x1`,
  ].join(',');
  const child = track(spawn('ffmpeg', ['-v', 'error', '-f', 'h264', '-framerate', rateString(s.previewFps), '-i', 'pipe:0', '-vf', filter, '-frames:v', '1', '-fps_mode', 'passthrough', ...JPEG_OUT], { stdio: ['pipe', 'pipe', 'pipe'] }));
  const out: Buffer[] = [];
  let log = '';
  child.stdout.on('data', (d: Buffer) => out.push(d));
  child.stderr.on('data', (d: Buffer) => { if (log.length < 10_000) log += d.toString(); });
  const closed = new Promise<void>((resolve, reject) => { child.once('error', reject); child.once('close', () => resolve()); });
  const feed = pipeline(Readable.from((async function* () { for (let i = a; i <= b; i++) yield await readFile(segmentPath(i)); })()), child.stdin)
    // ffmpeg closes its input once it has seen enough.
    .catch((e: NodeJS.ErrnoException) => { if (e.code !== 'EPIPE' && e.code !== 'ERR_STREAM_PREMATURE_CLOSE') { child.kill('SIGKILL'); throw e; } });
  await Promise.all([feed, closed]);
  if (!out.length) throw new Error(`no filmstrip ${n} from ${s.path}: ${log.trim().slice(0, 500)}`);
  return Buffer.concat(out);
}

// ---------------------------------------------------------------- single pictures

const POSTER_WIDTH = 320;

/** A small picture from the beginning, but not the very first one, which is often black. PNG with alpha, else JPEG. */
export async function posterFrame(s: VideoSource): Promise<Buffer> {
  const at = Math.min(1, s.duration / 3);
  const width = Math.min(POSTER_WIDTH, Math.max(2, s.width)), height = Math.max(2, Math.round((s.height * width) / s.width));
  const args = (software: boolean) => {
    const decode = decodeArgs(s.path, s.info, { from: sourceFrameIndex(at, s.info.fps), count: 1, rate: s.info.fps, width, height, format: s.alpha ? 'rgba' : 'yuv420p', tables: s.tables, software });
    return s.alpha ? [...decode, '-c:v', 'png', '-f', 'image2pipe', 'pipe:1'] : [...withFilter(decode, TO_JPEG), ...JPEG_OUT];
  };
  return onePicture(args, s.info.heavy);
}

/** The frame at source time `t` in full size, as PNG. */
export async function fullFrame(s: VideoSource, t: number): Promise<Buffer> {
  const from = Math.min(mediaFrames(s.duration, s.info.fps) - 1, sourceFrameIndex(t, s.info.fps));
  const args = (software: boolean) => [
    ...decodeArgs(s.path, s.info, { from, count: 1, rate: s.info.fps, width: s.width, height: s.height, format: 'rgba', tables: s.tables, software }),
    '-c:v', 'png', '-compression_level', '3', '-f', 'image2pipe', 'pipe:1',
  ];
  return onePicture(args, s.info.heavy);
}

async function onePicture(args: (software: boolean) => string[], tryHardware: boolean): Promise<Buffer> {
  const attempt = (software: boolean) => run('ffmpeg', args(software), { timeout: 60_000 });
  let r = await attempt(!tryHardware);
  if (!r.stdout.length && tryHardware) r = await attempt(true);
  if (!r.stdout.length) throw new Error(`ffmpeg cannot decode this frame: ${r.stderr.trim().slice(0, 500)}`);
  return r.stdout;
}
