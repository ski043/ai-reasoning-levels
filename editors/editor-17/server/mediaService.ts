import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import type { FilmstripMeta, MediaItem, MediaType, WaveformData } from '../shared/types.ts';
import { CACHE_DIR, MAX_UPLOAD_BYTES, MEDIA_DIR, TMP_DIR } from './config.ts';
import {
  getDb,
  getMediaRecord,
  insertMediaRecord,
  isMediaUsedByAnyProject,
  listMediaRecords,
  type MediaRecord,
  toPublicMedia,
  withTransaction,
} from './db.ts';
import { HttpError } from './projectService.ts';

const execFileAsync = promisify(execFile);

const IMAGE_FORMAT_NAMES = new Set([
  'image2',
  'image2pipe',
  'png_pipe',
  'jpeg_pipe',
  'jpegls_pipe',
  'mjpeg',
  'webp_pipe',
  'bmp_pipe',
  'tiff_pipe',
  'gif_pipe',
  'svg_pipe',
  'psd_pipe',
  'qoi_pipe',
  'ppm_pipe',
  'pgm_pipe',
  'pbm_pipe',
  'pam_pipe',
  'ico',
  'heif',
  'avif',
]);

const IMAGE_CODECS = new Set([
  'png',
  'mjpeg',
  'webp',
  'bmp',
  'tiff',
  'gif',
  'ppm',
  'pgm',
  'pbm',
  'pam',
  'qoi',
  'svg',
  'hevc', // only if container is single-frame heic/avif
  'av1',
]);

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.bmp',
  '.tif',
  '.tiff',
  '.heic',
  '.heif',
  '.avif',
  '.ico',
]);

interface ProbeStream {
  index: number;
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  sample_aspect_ratio?: string;
  duration?: string;
  nb_frames?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  disposition?: {
    attached_pic?: number;
    timed_thumbnails?: number;
  };
  tags?: Record<string, string>;
  side_data_list?: Array<{
    side_data_type?: string;
    rotation?: number;
  }>;
}

interface ProbeOutput {
  streams?: ProbeStream[];
  format?: {
    format_name?: string;
    duration?: string;
    size?: string;
  };
}

function parseFraction(frac?: string): number | null {
  if (!frac) return null;
  const parts = frac.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0 && num > 0) {
      return num / den;
    }
  }
  const n = Number(frac);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseSar(sar?: string): number {
  if (!sar || sar === '0:1' || sar === '1:1' || sar === 'N/A') return 1;
  const parts = sar.split(':');
  if (parts.length !== 2) return 1;
  const num = Number(parts[0]);
  const den = Number(parts[1]);
  if (Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0) {
    return num / den;
  }
  return 1;
}

function getStreamRotation(stream: ProbeStream): number {
  if (Array.isArray(stream.side_data_list)) {
    for (const sd of stream.side_data_list) {
      if (typeof sd.rotation === 'number' && Number.isFinite(sd.rotation)) {
        return sd.rotation;
      }
    }
  }
  const tagRotate = stream.tags?.rotate ?? stream.tags?.ROTATE;
  if (tagRotate !== undefined) {
    const parsed = Number(tagRotate);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function computeDisplayDimensions(stream: ProbeStream): { width: number; height: number } {
  const codedW = stream.width ?? 0;
  const codedH = stream.height ?? 0;
  const sar = parseSar(stream.sample_aspect_ratio);
  let displayW = Math.round(codedW * sar);
  let displayH = codedH;

  const rotation = getStreamRotation(stream);
  const normRot = ((Math.round(rotation) % 360) + 360) % 360;
  if (normRot === 90 || normRot === 270) {
    const tmp = displayW;
    displayW = displayH;
    displayH = tmp;
  }
  return { width: displayW, height: displayH };
}

function sanitizeExtension(filename: string, type: MediaType, formatName: string): string {
  const rawExt = path.extname(filename).toLowerCase().replace(/[^a-z0-9.]/g, '');
  if (rawExt.length >= 2 && rawExt.length <= 8) {
    return rawExt;
  }
  if (type === 'image') {
    if (formatName.includes('png')) return '.png';
    if (formatName.includes('webp')) return '.webp';
    return '.jpg';
  }
  if (type === 'audio') {
    if (formatName.includes('wav')) return '.wav';
    if (formatName.includes('ogg')) return '.ogg';
    if (formatName.includes('flac')) return '.flac';
    return '.mp3';
  }
  if (formatName.includes('webm') || formatName.includes('matroska')) return '.webm';
  return '.mp4';
}

function guessMimeType(ext: string, type: MediaType, formatName: string): string {
  const e = ext.toLowerCase();
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.mkv': 'video/x-matroska',
    '.avi': 'video/x-msvideo',
    '.ogv': 'video/ogg',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.oga': 'audio/ogg',
    '.opus': 'audio/opus',
    '.flac': 'audio/flac',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.tif': 'image/tiff',
    '.tiff': 'image/tiff',
    '.avif': 'image/avif',
    '.heic': 'image/heic',
    '.heif': 'image/heif',
  };
  if (map[e]) return map[e];
  if (type === 'image') {
    if (formatName.includes('png')) return 'image/png';
    if (formatName.includes('webp')) return 'image/webp';
    return 'image/jpeg';
  }
  if (type === 'audio') return 'audio/mpeg';
  return 'video/mp4';
}

function isBrowserNative(
  type: MediaType,
  ext: string,
  formatName: string,
  videoCodec: string | null,
  audioCodec: string | null
): boolean {
  if (type === 'image') {
    return ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif'].includes(ext) ||
      formatName.includes('png') ||
      formatName.includes('jpeg') ||
      formatName.includes('mjpeg') ||
      formatName.includes('webp') ||
      formatName.includes('gif');
  }
  if (type === 'audio') {
    const okAudio = new Set(['mp3', 'aac', 'opus', 'vorbis', 'flac', 'pcm_s16le', 'pcm_s24le', 'pcm_f32le', 'pcm_u8']);
    return audioCodec ? okAudio.has(audioCodec) : true;
  }
  // Video
  const okContainers = ['mp4', 'mov', 'webm', 'm4v'];
  const containerOk = okContainers.some((c) => formatName.includes(c));
  const okVideo = new Set(['h264', 'vp8', 'vp9', 'av1']);
  const okAudio = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']);
  const vOk = videoCodec ? okVideo.has(videoCodec) : false;
  const aOk = !audioCodec || okAudio.has(audioCodec);
  return containerOk && vOk && aOk;
}

async function probeFile(filePath: string): Promise<ProbeOutput> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath,
      ],
      { maxBuffer: 10 * 1024 * 1024, timeout: 30000 }
    );
    return JSON.parse(stdout) as ProbeOutput;
  } catch {
    throw new HttpError(400, 'File could not be read as a valid video, audio, or image file');
  }
}

async function probeDurationFallback(filePath: string): Promise<number | null> {
  return new Promise((resolve) => {
    const proc = spawn('ffmpeg', ['-hide_banner', '-i', filePath, '-f', 'null', '-'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      resolve(null);
    }, 30000);

    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 64000) stderr = stderr.slice(-32000);
    });
    proc.on('close', () => {
      clearTimeout(timer);
      const matches = [...stderr.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
      if (matches.length === 0) {
        resolve(null);
        return;
      }
      const last = matches[matches.length - 1];
      const hrs = Number(last[1]);
      const mins = Number(last[2]);
      const secs = Number(last[3]);
      const total = hrs * 3600 + mins * 60 + secs;
      resolve(Number.isFinite(total) && total > 0 ? total : null);
    });
    proc.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}

async function verifyDecodable(
  filePath: string,
  type: MediaType,
  videoStreamIndex: number | null,
  audioStreamIndex: number | null
): Promise<void> {
  try {
    if (type === 'image') {
      await execFileAsync(
        'ffmpeg',
        ['-v', 'error', '-i', filePath, '-frames:v', '1', '-f', 'null', '-'],
        { timeout: 20000 }
      );
      return;
    }
    if (type === 'video' && videoStreamIndex !== null) {
      await execFileAsync(
        'ffmpeg',
        ['-v', 'error', '-i', filePath, '-map', `0:${videoStreamIndex}`, '-frames:v', '1', '-f', 'null', '-'],
        { timeout: 20000 }
      );
      if (audioStreamIndex !== null) {
        await execFileAsync(
          'ffmpeg',
          ['-v', 'error', '-i', filePath, '-map', `0:${audioStreamIndex}`, '-t', '0.25', '-f', 'null', '-'],
          { timeout: 20000 }
        );
      }
      return;
    }
    if (type === 'audio' && audioStreamIndex !== null) {
      await execFileAsync(
        'ffmpeg',
        ['-v', 'error', '-i', filePath, '-map', `0:${audioStreamIndex}`, '-t', '0.5', '-f', 'null', '-'],
        { timeout: 20000 }
      );
      return;
    }
    throw new HttpError(400, 'File has no decodable media streams');
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'File is corrupt or uses an unsupported codec that cannot be decoded');
  }
}

async function countVideoFramesQuick(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-count_packets',
        '-show_entries',
        'stream=nb_read_packets',
        '-of',
        'default=nw=1:nk=1',
        filePath,
      ],
      { timeout: 15000 }
    );
    const n = Number.parseInt(stdout.trim(), 10);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

async function streamUploadToTemp(req: http.IncomingMessage, tempPath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(tempPath);
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      out.destroy();
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
      reject(err);
    };

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_UPLOAD_BYTES) {
        req.pause();
        fail(new HttpError(400, 'File exceeds the 2 GB size limit'));
        return;
      }
      if (!out.write(chunk)) {
        req.pause();
        out.once('drain', () => {
          if (!settled) req.resume();
        });
      }
    });

    req.on('aborted', () => {
      fail(new HttpError(400, 'Upload aborted before completion'));
    });

    req.on('error', (err) => {
      fail(new HttpError(400, `Upload stream error: ${err.message}`));
    });

    out.on('error', (err) => {
      fail(new HttpError(500, `Failed to write upload: ${err.message}`));
    });

    req.on('end', () => {
      if (settled) return;
      out.end(() => {
        if (settled) return;
        settled = true;
        resolve(totalBytes);
      });
    });
  });
}

export async function uploadMedia(req: http.IncomingMessage, rawName: string | null): Promise<MediaItem> {
  const id = `med_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const displayName = rawName && rawName.trim().length > 0 ? rawName.trim() : `${id}.bin`;
  const tempPath = path.join(TMP_DIR, `${id}.upload`);

  const fileSize = await streamUploadToTemp(req, tempPath);

  if (fileSize === 0) {
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // ignore
    }
    throw new HttpError(400, 'Uploaded file is empty');
  }

  try {
    const probe = await probeFile(tempPath);
    const streams = probe.streams ?? [];
    const formatName = (probe.format?.format_name ?? '').toLowerCase();
    const formatTokens = formatName.split(',').map((s) => s.trim());

    // Real video stream excludes attached album cover art (attached_pic)
    const videoStream = streams.find(
      (s) =>
        s.codec_type === 'video' &&
        s.disposition?.attached_pic !== 1 &&
        s.disposition?.timed_thumbnails !== 1
    );
    const audioStream = streams.find((s) => s.codec_type === 'audio');

    if (!videoStream && !audioStream) {
      throw new HttpError(400, 'File does not contain any usable video, audio, or image stream');
    }

    const rawExt = path.extname(displayName).toLowerCase();
    let type: MediaType;

    if (!videoStream && audioStream) {
      type = 'audio';
    } else if (videoStream) {
      const formatIsImage = formatTokens.some((tok) => IMAGE_FORMAT_NAMES.has(tok));
      const isGif = formatTokens.includes('gif');
      const isHeifSingle =
        (IMAGE_EXTENSIONS.has(rawExt) && (formatName.includes('mov') || formatName.includes('mp4') || formatName.includes('heif') || formatName.includes('avif'))) &&
        !audioStream &&
        (videoStream.nb_frames === '1' || !probe.format?.duration || Number(probe.format.duration) <= 0.05);

      let isStillImage = false;
      if (formatIsImage && !audioStream) {
        isStillImage = true;
      } else if (isGif && !audioStream) {
        const frameCount = await countVideoFramesQuick(tempPath);
        isStillImage = frameCount !== null && frameCount <= 1;
      } else if (isHeifSingle) {
        isStillImage = true;
      } else if (
        !audioStream &&
        videoStream.codec_name &&
        IMAGE_CODECS.has(videoStream.codec_name) &&
        IMAGE_EXTENSIONS.has(rawExt) &&
        (!probe.format?.duration || videoStream.nb_frames === '1')
      ) {
        isStillImage = true;
      }

      type = isStillImage ? 'image' : 'video';
    } else {
      throw new HttpError(400, 'Unsupported media file');
    }

    let width: number | null = null;
    let height: number | null = null;
    let duration: number | null = null;
    const hasAudio = Boolean(audioStream) && type !== 'image';

    if (type === 'video' || type === 'image') {
      const dims = computeDisplayDimensions(videoStream!);
      if (dims.width <= 0 || dims.height <= 0) {
        throw new HttpError(400, 'Media file has invalid video/image dimensions');
      }
      width = dims.width;
      height = dims.height;
    }

    if (type === 'video' || type === 'audio') {
      const candidates = [
        Number(probe.format?.duration),
        Number(videoStream?.duration),
        Number(audioStream?.duration),
      ];
      let foundDur = candidates.find((d) => Number.isFinite(d) && d > 0) ?? null;
      if (foundDur === null) {
        foundDur = await probeDurationFallback(tempPath);
      }
      if (foundDur === null || !Number.isFinite(foundDur) || foundDur <= 0) {
        throw new HttpError(400, 'Could not determine valid duration for media file');
      }
      duration = Math.round(foundDur * 1000000) / 1000000;
    }

    // Actually verify ffmpeg can decode frames / samples (catches corrupt/broken files)
    await verifyDecodable(
      tempPath,
      type,
      videoStream ? videoStream.index : null,
      audioStream ? audioStream.index : null
    );

    const ext = sanitizeExtension(displayName, type, formatName);
    const finalPath = path.join(MEDIA_DIR, `${id}${ext}`);
    fs.renameSync(tempPath, finalPath);

    const videoCodec = videoStream?.codec_name ?? null;
    const audioCodec = audioStream?.codec_name ?? null;
    const fps =
      type === 'video'
        ? parseFraction(videoStream?.avg_frame_rate) ?? parseFraction(videoStream?.r_frame_rate)
        : null;

    const record: MediaRecord = {
      id,
      name: displayName,
      type,
      duration,
      width,
      height,
      hasAudio,
      filePath: finalPath,
      mimeType: guessMimeType(ext, type, formatName),
      fileSize,
      createdAt: Date.now(),
      videoCodec,
      audioCodec,
      fps,
      browserNative: isBrowserNative(type, ext, formatName, videoCodec, audioCodec),
    };

    insertMediaRecord(record);
    return toPublicMedia(record);
  } catch (err) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // ignore
    }
    throw err;
  }
}

export function listAllMedia(): MediaItem[] {
  return listMediaRecords().map(toPublicMedia);
}

export function getMediaOrThrow(id: string): MediaRecord {
  const rec = getMediaRecord(id);
  if (!rec) {
    throw new HttpError(404, `Media "${id}" not found`);
  }
  return rec;
}

export function deleteMedia(id: string): void {
  const deletedFile = withTransaction((db) => {
    const row = db.prepare('SELECT id, file_path FROM media WHERE id = ?').get(id) as
      | { id: string; file_path: string }
      | undefined;
    if (!row) {
      throw new HttpError(404, `Media "${id}" not found`);
    }
    if (isMediaUsedByAnyProject(db, id)) {
      throw new HttpError(409, `Media "${id}" is currently used by one or more projects`);
    }
    db.prepare('DELETE FROM media WHERE id = ?').run(id);
    return row.file_path;
  });

  // Remove original file and cached derived assets outside transaction
  try {
    if (fs.existsSync(deletedFile)) fs.unlinkSync(deletedFile);
  } catch {
    // ignore
  }
  try {
    const cacheDir = path.join(CACHE_DIR, id);
    if (fs.existsSync(cacheDir)) fs.rmSync(cacheDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

// =========================================================================
// Editor Helper Assets (Thumbnails, Filmstrip, Waveform, Browser Proxy)
// =========================================================================

const inflightTasks = new Map<string, Promise<unknown>>();

function deduplicate<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inflightTasks.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const p = fn().finally(() => {
    inflightTasks.delete(key);
  });
  inflightTasks.set(key, p);
  return p;
}

function ensureMediaCacheDir(mediaId: string): string {
  const dir = path.join(CACHE_DIR, mediaId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export async function getMediaThumbnailPath(id: string): Promise<string> {
  const media = getMediaOrThrow(id);
  if (media.type === 'audio') {
    throw new HttpError(404, 'Audio media does not have a visual thumbnail');
  }
  const cacheDir = ensureMediaCacheDir(id);
  const thumbPath = path.join(cacheDir, 'thumb.jpg');
  if (fs.existsSync(thumbPath)) return thumbPath;

  return deduplicate(`thumb:${id}`, async () => {
    if (fs.existsSync(thumbPath)) return thumbPath;
    const tmpOut = `${thumbPath}.${Date.now()}.tmp.jpg`;
    const seekTime = media.type === 'video' && media.duration ? Math.min(media.duration * 0.15, 2) : 0;
    const args =
      media.type === 'video'
        ? [
            '-v',
            'error',
            '-ss',
            String(seekTime),
            '-i',
            media.filePath,
            '-frames:v',
            '1',
            '-vf',
            'scale=320:-2:force_original_aspect_ratio=decrease',
            '-q:v',
            '4',
            '-y',
            tmpOut,
          ]
        : [
            '-v',
            'error',
            '-i',
            media.filePath,
            '-frames:v',
            '1',
            '-vf',
            'scale=320:-2:force_original_aspect_ratio=decrease',
            '-q:v',
            '4',
            '-y',
            tmpOut,
          ];
    try {
      await execFileAsync('ffmpeg', args, { timeout: 25000 });
      fs.renameSync(tmpOut, thumbPath);
      return thumbPath;
    } catch {
      try {
        if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
      } catch {
        // ignore
      }
      // Fallback at t=0
      await execFileAsync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-i',
          media.filePath,
          '-frames:v',
          '1',
          '-vf',
          'scale=320:-2:force_original_aspect_ratio=decrease',
          '-q:v',
          '4',
          '-y',
          tmpOut,
        ],
        { timeout: 25000 }
      );
      fs.renameSync(tmpOut, thumbPath);
      return thumbPath;
    }
  });
}

export async function getMediaFilmstrip(id: string): Promise<{ imagePath: string; meta: FilmstripMeta }> {
  const media = getMediaOrThrow(id);
  if (media.type !== 'video') {
    throw new HttpError(404, 'Filmstrip is only available for video media');
  }
  const cacheDir = ensureMediaCacheDir(id);
  const imgPath = path.join(cacheDir, 'filmstrip.jpg');
  const metaPath = path.join(cacheDir, 'filmstrip.json');

  if (fs.existsSync(imgPath) && fs.existsSync(metaPath)) {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as FilmstripMeta;
    return { imagePath: imgPath, meta };
  }

  return deduplicate(`filmstrip:${id}`, async () => {
    if (fs.existsSync(imgPath) && fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as FilmstripMeta;
      return { imagePath: imgPath, meta };
    }
    const dur = Math.max(0.1, media.duration ?? 1);
    const targetCount = Math.max(4, Math.min(40, Math.ceil(dur * 1.5)));
    const frameWidth = 160;
    const frameHeight = 90;
    const sampleFps = targetCount / dur;
    const tmpOut = `${imgPath}.${Date.now()}.tmp.jpg`;

    await execFileAsync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        media.filePath,
        '-vf',
        `fps=${sampleFps.toFixed(6)},scale=${frameWidth}:${frameHeight}:force_original_aspect_ratio=decrease,pad=${frameWidth}:${frameHeight}:(ow-iw)/2:(oh-ih)/2:color=black,tile=${targetCount}x1`,
        '-frames:v',
        '1',
        '-q:v',
        '5',
        '-y',
        tmpOut,
      ],
      { timeout: 60000 }
    );

    fs.renameSync(tmpOut, imgPath);
    const meta: FilmstripMeta = {
      cols: targetCount,
      frameWidth,
      frameHeight,
      count: targetCount,
      duration: dur,
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta));
    return { imagePath: imgPath, meta };
  });
}

export async function getMediaWaveform(id: string): Promise<WaveformData> {
  const media = getMediaOrThrow(id);
  if (!media.hasAudio) {
    return { peaks: [], duration: media.duration ?? 0 };
  }
  const cacheDir = ensureMediaCacheDir(id);
  const wavePath = path.join(cacheDir, 'waveform.json');
  if (fs.existsSync(wavePath)) {
    return JSON.parse(fs.readFileSync(wavePath, 'utf8')) as WaveformData;
  }

  return deduplicate(`waveform:${id}`, async () => {
    if (fs.existsSync(wavePath)) {
      return JSON.parse(fs.readFileSync(wavePath, 'utf8')) as WaveformData;
    }

    const dur = Math.max(0.05, media.duration ?? 1);
    const sampleRate = 8000;
    const bucketCount = Math.max(120, Math.min(2400, Math.ceil(dur * 30)));

    const peaks = await new Promise<number[]>((resolve, reject) => {
      const proc = spawn(
        'ffmpeg',
        [
          '-v',
          'error',
          '-i',
          media.filePath,
          '-vn',
          '-ac',
          '1',
          '-ar',
          String(sampleRate),
          '-f',
          'f32le',
          'pipe:1',
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      );

      const expectedSamples = Math.max(1, Math.ceil(dur * sampleRate));
      const samplesPerBucket = Math.max(1, expectedSamples / bucketCount);
      const buckets = new Float32Array(bucketCount);
      let sampleIdx = 0;
      let leftover: Buffer = Buffer.alloc(0);

      proc.stdout.on('data', (chunk: Buffer) => {
        const buf = leftover.length > 0 ? Buffer.concat([leftover, chunk]) : chunk;
        const usableBytes = Math.floor(buf.length / 4) * 4;
        leftover = usableBytes < buf.length ? buf.subarray(usableBytes) : Buffer.alloc(0);

        for (let offset = 0; offset < usableBytes; offset += 4) {
          const val = Math.abs(buf.readFloatLE(offset));
          const b = Math.min(bucketCount - 1, Math.floor(sampleIdx / samplesPerBucket));
          if (val > buckets[b]) buckets[b] = val;
          sampleIdx++;
        }
      });

      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code !== 0 && sampleIdx === 0) {
          resolve(new Array(bucketCount).fill(0));
          return;
        }
        // Normalize lightly if very quiet or keep true amplitude clamped 0..1
        const out: number[] = new Array(bucketCount);
        for (let i = 0; i < bucketCount; i++) {
          out[i] = Math.round(Math.min(1, buckets[i]) * 1000) / 1000;
        }
        resolve(out);
      });
    });

    const data: WaveformData = { peaks, duration: dur };
    fs.writeFileSync(wavePath, JSON.stringify(data));
    return data;
  });
}

export async function getPlayableMediaFile(id: string): Promise<{ filePath: string; mimeType: string }> {
  const media = getMediaOrThrow(id);
  if (media.browserNative !== false) {
    return { filePath: media.filePath, mimeType: media.mimeType };
  }

  const cacheDir = ensureMediaCacheDir(id);
  if (media.type === 'image') {
    const pngPath = path.join(cacheDir, 'proxy.png');
    if (fs.existsSync(pngPath)) return { filePath: pngPath, mimeType: 'image/png' };
    return deduplicate(`proxy:${id}`, async () => {
      if (!fs.existsSync(pngPath)) {
        const tmpOut = `${pngPath}.${Date.now()}.tmp.png`;
        await execFileAsync('ffmpeg', ['-v', 'error', '-i', media.filePath, '-frames:v', '1', '-y', tmpOut], {
          timeout: 30000,
        });
        fs.renameSync(tmpOut, pngPath);
      }
      return { filePath: pngPath, mimeType: 'image/png' };
    });
  }

  if (media.type === 'audio') {
    const m4aPath = path.join(cacheDir, 'proxy.m4a');
    if (fs.existsSync(m4aPath)) return { filePath: m4aPath, mimeType: 'audio/mp4' };
    return deduplicate(`proxy:${id}`, async () => {
      if (!fs.existsSync(m4aPath)) {
        const tmpOut = `${m4aPath}.${Date.now()}.tmp.m4a`;
        await execFileAsync(
          'ffmpeg',
          ['-v', 'error', '-i', media.filePath, '-vn', '-c:a', 'aac', '-b:a', '192k', '-y', tmpOut],
          { timeout: 120000 }
        );
        fs.renameSync(tmpOut, m4aPath);
      }
      return { filePath: m4aPath, mimeType: 'audio/mp4' };
    });
  }

  // Video proxy
  const mp4Path = path.join(cacheDir, 'proxy.mp4');
  if (fs.existsSync(mp4Path)) return { filePath: mp4Path, mimeType: 'video/mp4' };
  return deduplicate(`proxy:${id}`, async () => {
    if (!fs.existsSync(mp4Path)) {
      const tmpOut = `${mp4Path}.${Date.now()}.tmp.mp4`;
      const args = [
        '-v',
        'error',
        '-i',
        media.filePath,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
      ];
      if (media.hasAudio) {
        args.push('-c:a', 'aac', '-b:a', '160k');
      } else {
        args.push('-an');
      }
      args.push('-y', tmpOut);
      await execFileAsync('ffmpeg', args, { timeout: 300000 });
      fs.renameSync(tmpOut, mp4Path);
    }
    return { filePath: mp4Path, mimeType: 'video/mp4' };
  });
}

// Keep unused reference check happy if needed
void getDb;
