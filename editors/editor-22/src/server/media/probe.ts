// Checks an uploaded file and describes it. Broken or unsupported files are
// rejected here, before anything is stored in the database.
import fs from 'node:fs';
import path from 'node:path';
import { FfmpegError, runFfmpeg, runFfprobe, SAFE_INPUT, spawnPiped } from '../ffmpeg.ts';
import type { MediaRow, SourceInfo } from '../db.ts';

export class UnusableFile extends Error {}

export interface ProbeResult {
  type: MediaRow['type'];
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  info: SourceInfo;
}

interface Stream {
  index: number;
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  sample_aspect_ratio?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  duration?: string;
  start_time?: string;
  nb_frames?: string;
  nb_read_packets?: string;
  channels?: number;
  color_space?: string;
  color_transfer?: string;
  disposition?: Record<string, number>;
  tags?: Record<string, string>;
  side_data_list?: { rotation?: number }[];
}

interface Probe {
  streams?: Stream[];
  format?: { format_name?: string; duration?: string; start_time?: string; tags?: Record<string, string> };
  stream_groups?: { type?: string; components?: { width?: number; height?: number }[] }[];
}

const MAX_SIDE = 16384;
const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevm', 'hevs', 'mif1', 'msf1', 'avif', 'avis']);
const STILL_FORMATS = new Set(['image2', 'png_pipe', 'jpeg_pipe', 'webp_pipe', 'bmp_pipe', 'tiff_pipe', 'jpegls_pipe']);
/** Containers where jumping to a point is unreliable: the editor works from a re-wrapped copy. */
const SEEKS_BADLY = /^(mpegts|mpeg|mpegvideo|flv|live_flv|h264|hevc|m4v|mjpeg|rm|ogg)$/;
/** Sound formats whose header length is only a guess from the bit rate. */
const GUESSES_LENGTH = /^(mp3|aac|ac3|eac3|amr|loas|latm|tta)$/;
/** Frame rates that are stored as exact fractions. */
const COMMON_FPS: [number, number][] = [
  [24000, 1001], [24, 1], [25, 1], [30000, 1001], [30, 1], [48, 1], [50, 1], [60000, 1001], [60, 1],
];

function ratio(s: string | undefined): number {
  if (!s) return 0;
  const [a, b] = s.split(/[/:]/).map(Number);
  if (!Number.isFinite(a)) return 0;
  if (b === undefined) return a;
  return b ? a / b : 0;
}

export function pickFps(r: string | undefined, avg: string | undefined): number {
  const rv = ratio(r);
  const av = ratio(avg);
  let f = rv >= 1 && rv <= 61 ? rv : av >= 1 && av <= 240 ? Math.min(av, 60) : 30;
  if (f < 15) f = 30;
  for (const [n, d] of COMMON_FPS) if (Math.abs(f - n / d) / f < 0.0006) return n / d;
  return Math.round(f * 1000) / 1000;
}

/** Exact fraction string for ffmpeg. */
export function fpsFraction(fps: number): string {
  for (const [n, d] of COMMON_FPS) if (Math.abs(fps - n / d) < 0.002) return d === 1 ? String(n) : `${n}/${d}`;
  return Number.isInteger(fps) ? String(fps) : `${Math.round(fps * 1000)}/1000`;
}

async function probe(file: string): Promise<Probe> {
  try {
    const out = await runFfprobe([
      '-v', 'error', ...SAFE_INPUT, '-show_format', '-show_streams', '-show_stream_groups', '-of', 'json', file,
    ]);
    return JSON.parse(out) as Probe;
  } catch {
    throw new UnusableFile('This file could not be read. It is damaged or not a video, sound or image.');
  }
}

/** How many frames come out of decoding a short piece of the file. */
function countFrames(file: string, map: string, extra: { seek?: number; frames?: number } = {}): Promise<number> {
  return new Promise((resolve) => {
    const args = ['-v', 'error', '-nostdin', ...SAFE_INPUT];
    if (extra.seek !== undefined && extra.seek > 0) args.push('-ss', extra.seek.toFixed(3));
    args.push('-i', file, '-map', map);
    if (map.includes(':v')) args.push('-frames:v', String(extra.frames ?? 1));
    else args.push('-frames:a', String(extra.frames ?? 1));
    args.push('-f', 'framecrc', 'pipe:1');
    const child = spawnPiped(args, ['ignore', 'pipe', 'pipe']);
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', () => {});
    const timer = setTimeout(() => child.kill('SIGKILL'), 60_000);
    child.once('error', () => resolve(0));
    child.once('close', () => {
      clearTimeout(timer);
      resolve(out.split('\n').filter((l) => l && !l.startsWith('#')).length);
    });
  });
}

/** Seconds of a stream that actually decode, by decoding all of it. */
async function decodedSeconds(file: string, map: string): Promise<number> {
  let seconds = 0;
  try {
    await runFfmpeg(['-v', 'error', ...SAFE_INPUT, '-i', file, '-map', map, '-f', 'null', '-'], {
      onProgress: (s) => (seconds = Math.max(seconds, s)),
      timeoutMs: 900_000,
    });
  } catch (err) {
    if (!(err instanceof FfmpegError)) throw err;
  }
  return seconds;
}

/** Where the packets of a stream end, in seconds after `start` (the start of the file). */
async function packetSeconds(file: string, select: string, start = 0): Promise<number> {
  const out = await runFfprobe([
    '-v', 'error', ...SAFE_INPUT, '-select_streams', select, '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', file,
  ]).catch(() => '');
  let first = Infinity;
  let last = 0;
  for (const line of out.split('\n')) {
    const [pts, dur] = line.split(',').map(Number);
    if (!Number.isFinite(pts)) continue;
    first = Math.min(first, pts);
    last = Math.max(last, pts + (Number.isFinite(dur) ? dur : 0));
  }
  return Number.isFinite(first) ? Math.max(0, last - Math.min(start, first)) : 0;
}

/** "00:00:08.040000000", as Matroska and WebM note the end of a stream. */
function clockSeconds(text: string | undefined): number {
  const m = /^(\d+):(\d\d):(\d\d(?:\.\d+)?)$/.exec(text?.trim() ?? '');
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

function durationOf(p: Probe, s: Stream | undefined): number {
  const f = Number(p.format?.duration);
  if (Number.isFinite(f) && f > 0) return f;
  const d = Number(s?.duration);
  return Number.isFinite(d) && d > 0 ? d : 0;
}

function pngSize(file: string): [number, number] {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(24);
    fs.readSync(fd, head, 0, 24, 0);
    return [head.readUInt32BE(16), head.readUInt32BE(20)];
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Decodes a picture once, upright, into `full.png` (or JPEG-friendly pixels)
 * so that every later step works from the same image.
 */
async function normaliseImage(file: string, outDir: string, tiff: boolean): Promise<{ width: number; height: number }> {
  const out = path.join(outDir, 'full.png');
  // Strict decoding rejects damaged pictures. TIFF is left to fail on real errors
  // only, as "explode" also trips over ordinary tags such as the orientation.
  const strict = tiff ? ['-xerror'] : ['-xerror', '-err_detect', 'explode'];
  try {
    await runFfmpeg(
      ['-v', 'error', ...strict, ...SAFE_INPUT, '-i', file, '-frames:v', '1', '-update', '1', '-pix_fmt', 'rgba', '-y', out],
      { timeoutMs: 120_000 },
    );
  } catch (err) {
    if (!(err instanceof FfmpegError)) throw err;
    // Tiled HEIC images need ffmpeg to stitch the grid; retry without strictness.
    if (!/heic|heif|hevc|grid|tile/i.test(err.stderr)) throw new UnusableFile('This image is damaged and cannot be opened.');
    await runFfmpeg(['-v', 'error', ...SAFE_INPUT, '-i', file, '-frames:v', '1', '-update', '1', '-y', out], { timeoutMs: 120_000 }).catch(() => {
      throw new UnusableFile('This image is damaged and cannot be opened.');
    });
  }
  if (!fs.existsSync(out)) throw new UnusableFile('This image is damaged and cannot be opened.');
  const [width, height] = pngSize(out);
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || width * height > 120e6) {
    throw new UnusableFile('This image is too large to edit.');
  }
  return { width, height };
}

async function frameTotal(file: string, s: Stream): Promise<number> {
  const n = Number(s.nb_frames);
  if (Number.isFinite(n) && n > 0) return n;
  const out = await runFfprobe([
    '-v', 'error', ...SAFE_INPUT, '-select_streams', String(s.index), '-count_packets', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', file,
  ]).catch(() => '0');
  return Number(out.trim().split(/[\n,]/)[0]) || 0;
}

export async function probeUpload(file: string, fileName: string, outDir: string): Promise<ProbeResult> {
  if (fs.statSync(file).size === 0) throw new UnusableFile('This file is empty.');
  const p = await probe(file);
  const streams = p.streams ?? [];
  const format = p.format?.format_name ?? '';
  const brand = (p.format?.tags?.major_brand ?? '').trim().toLowerCase();
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = streams.find((s) => s.codec_type === 'audio' && (s.channels ?? 0) > 0);
  const info: SourceInfo = { format, file: path.basename(fileName) };

  const isHeif = format.startsWith('mov') && HEIF_BRANDS.has(brand);
  let isStill = isHeif || STILL_FORMATS.has(format);
  if (!isStill && video && (format === 'gif' || format === 'apng' || video.codec_name === 'webp')) {
    isStill = (await frameTotal(file, video)) <= 1;
  }

  if (isStill) {
    if (!video && !isHeif) throw new UnusableFile('This image could not be read.');
    const { width, height } = await normaliseImage(file, outDir, format === 'tiff_pipe' || video?.codec_name === 'tiff');
    info.vcodec = video?.codec_name;
    info.alpha = /^(yuva|rgba|bgra|argb|abgr|gbrap|ya|pal8)/.test(video?.pix_fmt ?? '');
    info.width = width;
    info.height = height;
    return { type: 'image', duration: null, width, height, hasAudio: false, info };
  }

  if (video) {
    if (!video.width || !video.height || video.width > MAX_SIDE || video.height > MAX_SIDE) {
      throw new UnusableFile('This video has an unsupported picture size.');
    }
    if ((await countFrames(file, '0:v:0', { frames: 3 })) === 0) {
      throw new UnusableFile('The picture in this video cannot be decoded. The file is damaged or uses an unsupported codec.');
    }
    // Where the picture ends, counted from the start of the file. It may start after
    // the sound, and end before or after it.
    const fileStart = Number(p.format?.start_time) || 0;
    const headerLength = Number(p.format?.duration) || 0;
    const late = Math.max(0, (Number(video.start_time) || 0) - fileStart);
    let videoDuration = Number(video.duration) > 0 ? late + Number(video.duration) : clockSeconds(video.tags?.DURATION);
    let counted = false;
    if (!videoDuration) {
      videoDuration = await packetSeconds(file, 'v:0', fileStart);
      counted = true;
    }
    let duration = durationOf(p, video) || videoDuration;
    if (!duration) duration = videoDuration = await decodedSeconds(file, '0:v:0');
    if (!(duration > 0.01)) throw new UnusableFile('This video has no length.');

    const incomplete = 'This video is incomplete: part of the file is missing.';
    if (counted && headerLength > videoDuration * 1.1 + 0.5) {
      // The header promises more than the picture holds: fine if the sound is longer.
      const sound = audio ? await packetSeconds(file, 'a:0', fileStart) : 0;
      if (sound < headerLength * 0.9 - 0.5) throw new UnusableFile(incomplete);
    }
    // A truncated file still has a full-length header; make sure the end is there.
    const end = videoDuration || duration;
    if (end > 2 && !SEEKS_BADLY.test(format) && (await countFrames(file, '0:v:0', { seek: end - 1.2 })) === 0) {
      const real = await decodedSeconds(file, '0:v:0');
      if (real < end * 0.9 - 0.5) throw new UnusableFile(incomplete);
      duration = Math.min(duration, real);
      videoDuration = real;
    }

    const sar = ratio(video.sample_aspect_ratio) || 1;
    let width = Math.max(1, Math.round(video.width * sar));
    let height = video.height;
    const rotation = video.side_data_list?.find((d) => typeof d.rotation === 'number')?.rotation ?? Number(video.tags?.rotate ?? 0);
    if (Math.abs(rotation) % 180 === 90) [width, height] = [height, width];

    info.vcodec = video.codec_name;
    info.acodec = audio?.codec_name;
    info.width = width;
    info.height = height;
    info.fps = pickFps(video.r_frame_rate, video.avg_frame_rate);
    info.videoDuration = videoDuration || duration;
    info.channels = audio?.channels;
    if (SEEKS_BADLY.test(format)) info.work = 'work.mkv';
    if (video.color_transfer === 'arib-std-b67') info.hdr = 'hlg';
    else if (video.color_transfer === 'smpte2084') info.hdr = 'pq';
    info.alpha = /^(yuva|rgba|bgra|argb|abgr|gbrap|ya|pal8)/.test(video.pix_fmt ?? '') || video.tags?.alpha_mode === '1';
    const isRgb = /^(rgb|bgr|gbr|pal8|gray|argb|abgr|ya|monob|monow)/.test(video.pix_fmt ?? '');
    if (!isRgb && (!video.color_space || video.color_space === 'unknown')) {
      info.matrix = video.width >= 1280 || video.height >= 720 ? 'bt709' : 'smpte170m';
    }

    let hasAudio = !!audio;
    if (hasAudio && (await countFrames(file, '0:a:0', { frames: 2 })) === 0) hasAudio = false;
    return { type: 'video', duration: round3(duration), width, height, hasAudio, info };
  }

  if (audio) {
    if ((await countFrames(file, '0:a:0', { frames: 4 })) === 0) {
      throw new UnusableFile('The sound in this file cannot be decoded. The file is damaged or uses an unsupported codec.');
    }
    const start = Number(p.format?.start_time) || 0;
    let duration = durationOf(p, audio);
    if (GUESSES_LENGTH.test(format)) {
      // The header may only be a guess from the bit rate. Keep it when the packets
      // agree: a proper one also leaves out the encoder's padding.
      const counted = await packetSeconds(file, 'a:0', start);
      if (counted && Math.abs(counted - duration) > 0.1) duration = counted;
    }
    if (!duration) duration = await packetSeconds(file, 'a:0', start);
    if (!duration) duration = await decodedSeconds(file, '0:a:0');
    if (!(duration > 0.01)) throw new UnusableFile('This sound file has no length.');
    if (duration > 3 && (await countFrames(file, '0:a:0', { seek: duration - 1 })) === 0) {
      const real = await decodedSeconds(file, '0:a:0');
      if (real < duration * 0.9 - 0.5) throw new UnusableFile('This sound file is incomplete: part of the file is missing.');
      duration = Math.min(duration, real);
    }
    info.acodec = audio.codec_name;
    info.channels = audio.channels;
    return { type: 'audio', duration: round3(duration), width: null, height: null, hasAudio: true, info };
  }

  throw new UnusableFile('This file contains no video, sound or image that can be used.');
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;
