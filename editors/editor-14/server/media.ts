import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { PATHS } from './config.js';
import type { MediaRecord } from './db.js';
import type { MediaType } from '../shared/types.js';

const execFileAsync = promisify(execFile);

const IMAGE_CODECS = new Set([
  'png',
  'mjpeg',
  'webp',
  'bmp',
  'tiff',
  'ppm',
  'pgm',
  'pbm',
  'pam',
  'pcx',
  'targa',
  'heic',
  'avif',
]);

const IMAGE_FORMAT_HINTS = ['image2', '_pipe', 'jpeg', 'png', 'webp', 'bmp', 'tiff', 'gif'];

export interface ProbeResult {
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  mimeType: string;
}

interface FFProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  duration?: string;
  nb_frames?: string;
  disposition?: {
    attached_pic?: number;
  };
  tags?: {
    rotate?: string;
  };
  side_data_list?: Array<{
    side_data_type?: string;
    rotation?: number;
  }>;
}

interface FFProbeOutput {
  streams?: FFProbeStream[];
  format?: {
    format_name?: string;
    duration?: string;
  };
}

function getStreamRotation(stream: FFProbeStream): number {
  if (stream.side_data_list) {
    for (const sd of stream.side_data_list) {
      if (typeof sd.rotation === 'number' && Number.isFinite(sd.rotation)) {
        return sd.rotation;
      }
    }
  }
  if (stream.tags?.rotate) {
    const parsed = Number(stream.tags.rotate);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function guessMimeType(name: string, type: MediaType): string {
  const ext = path.extname(name).toLowerCase();
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.mkv': 'video/x-matroska',
    '.avi': 'video/x-msvideo',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
  };
  if (map[ext]) return map[ext];
  if (type === 'video') return 'video/mp4';
  if (type === 'audio') return 'audio/mpeg';
  return 'image/png';
}

export async function probeMediaFile(filePath: string, originalName: string): Promise<ProbeResult> {
  let stdout: string;
  try {
    const res = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { maxBuffer: 10 * 1024 * 1024 }
    );
    stdout = res.stdout;
  } catch {
    throw new Error('File is not a valid or supported media file.');
  }

  let data: FFProbeOutput;
  try {
    data = JSON.parse(stdout) as FFProbeOutput;
  } catch {
    throw new Error('Failed to parse media metadata.');
  }

  const streams = data.streams || [];
  if (streams.length === 0) {
    throw new Error('File contains no usable video, audio, or image streams.');
  }

  const videoStreams = streams.filter(
    (s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic === 1)
  );
  const audioStreams = streams.filter((s) => s.codec_type === 'audio');

  const formatName = (data.format?.format_name || '').toLowerCase();
  const hasAudio = audioStreams.length > 0;

  if (videoStreams.length > 0) {
    const vs = videoStreams[0];
    const codec = (vs.codec_name || '').toLowerCase();
    const rawW = vs.width ?? 0;
    const rawH = vs.height ?? 0;
    if (rawW <= 0 || rawH <= 0) {
      throw new Error('Video or image stream has invalid dimensions.');
    }

    const rot = getStreamRotation(vs);
    const swapped = Math.abs(Math.round(rot)) % 180 === 90;
    const width = swapped ? rawH : rawW;
    const height = swapped ? rawW : rawH;

    const nbFrames = vs.nb_frames ? Number(vs.nb_frames) : NaN;
    const formatDuration = data.format?.duration ? Number(data.format.duration) : NaN;
    const streamDuration = vs.duration ? Number(vs.duration) : NaN;
    const durationVal = Number.isFinite(formatDuration) && formatDuration > 0
      ? formatDuration
      : Number.isFinite(streamDuration) && streamDuration > 0
        ? streamDuration
        : NaN;

    const isImageFormat =
      !hasAudio &&
      (IMAGE_CODECS.has(codec) ||
        IMAGE_FORMAT_HINTS.some((h) => formatName.includes(h))) &&
      (!Number.isFinite(nbFrames) || nbFrames <= 1) &&
      (!Number.isFinite(durationVal) || durationVal <= 0.1 || formatName.includes('pipe') || formatName.includes('image2'));

    if (isImageFormat) {
      return {
        type: 'image',
        duration: null,
        width,
        height,
        hasAudio: false,
        mimeType: guessMimeType(originalName, 'image'),
      };
    }

    if (!Number.isFinite(durationVal) || durationVal <= 0) {
      throw new Error('Video file has no readable duration.');
    }

    return {
      type: 'video',
      duration: Math.round(durationVal * 1000) / 1000,
      width,
      height,
      hasAudio,
      mimeType: guessMimeType(originalName, 'video'),
    };
  }

  if (audioStreams.length > 0) {
    const as = audioStreams[0];
    const formatDuration = data.format?.duration ? Number(data.format.duration) : NaN;
    const streamDuration = as.duration ? Number(as.duration) : NaN;
    const durationVal = Number.isFinite(formatDuration) && formatDuration > 0
      ? formatDuration
      : Number.isFinite(streamDuration) && streamDuration > 0
        ? streamDuration
        : NaN;

    if (!Number.isFinite(durationVal) || durationVal <= 0) {
      throw new Error('Audio file has no readable duration.');
    }

    return {
      type: 'audio',
      duration: Math.round(durationVal * 1000) / 1000,
      width: null,
      height: null,
      hasAudio: true,
      mimeType: guessMimeType(originalName, 'audio'),
    };
  }

  throw new Error('File is not a supported video, audio, or image.');
}

function getMediaCacheDir(id: string): string {
  const dir = path.join(PATHS.cacheDir, id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export async function getOrGenerateThumbnail(rec: MediaRecord): Promise<string> {
  const cacheDir = getMediaCacheDir(rec.id);
  const thumbPath = path.join(cacheDir, 'thumb.jpg');
  if (fs.existsSync(thumbPath)) return thumbPath;

  const seekTime = rec.type === 'video' && rec.duration ? Math.min(1, rec.duration * 0.1) : 0;
  const args =
    rec.type === 'video'
      ? ['-y', '-ss', String(seekTime), '-i', rec.filePath, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '4', thumbPath]
      : ['-y', '-i', rec.filePath, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '4', thumbPath];

  await execFileAsync('ffmpeg', args);
  return thumbPath;
}

export async function getOrGenerateFilmstrip(rec: MediaRecord): Promise<string> {
  const cacheDir = getMediaCacheDir(rec.id);
  const stripPath = path.join(cacheDir, 'filmstrip.jpg');
  if (fs.existsSync(stripPath)) return stripPath;

  if (rec.type === 'image') {
    return getOrGenerateThumbnail(rec);
  }

  const dur = rec.duration || 1;
  const frameCount = 10;
  const fpsVal = Math.max(0.05, frameCount / dur);
  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    rec.filePath,
    '-vf',
    `fps=${fpsVal.toFixed(4)},scale=160:90:force_original_aspect_ratio=decrease,pad=160:90:(ow-iw)/2:(oh-ih)/2:black,tile=${frameCount}x1`,
    '-frames:v',
    '1',
    '-q:v',
    '5',
    stripPath,
  ]);
  return stripPath;
}

export async function getOrGenerateWaveform(rec: MediaRecord): Promise<number[]> {
  const cacheDir = getMediaCacheDir(rec.id);
  const wavePath = path.join(cacheDir, 'waveform.json');
  if (fs.existsSync(wavePath)) {
    return JSON.parse(fs.readFileSync(wavePath, 'utf8')) as number[];
  }

  if (!rec.hasAudio) {
    fs.writeFileSync(wavePath, '[]');
    return [];
  }

  const { stdout } = await execFileAsync(
    'ffmpeg',
    [
      '-i',
      rec.filePath,
      '-ac',
      '1',
      '-ar',
      '4000',
      '-f',
      's16le',
      '-vn',
      'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: 50 * 1024 * 1024 }
  );

  const sampleCount = Math.floor(stdout.length / 2);
  const bucketCount = 240;
  const peaks: number[] = [];

  if (sampleCount === 0) {
    fs.writeFileSync(wavePath, '[]');
    return [];
  }

  const samplesPerBucket = Math.max(1, Math.floor(sampleCount / bucketCount));
  for (let b = 0; b < bucketCount; b++) {
    const start = b * samplesPerBucket;
    const end = Math.min(sampleCount, start + samplesPerBucket);
    let maxVal = 0;
    for (let i = start; i < end; i++) {
      const s = Math.abs(stdout.readInt16LE(i * 2)) / 32768;
      if (s > maxVal) maxVal = s;
    }
    peaks.push(Math.round(maxVal * 1000) / 1000);
  }

  fs.writeFileSync(wavePath, JSON.stringify(peaks));
  return peaks;
}
