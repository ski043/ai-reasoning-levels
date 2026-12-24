import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import type { MediaItem, MediaType, WaveformData } from '../shared/types.js';
import { CACHE_DIR, MAX_UPLOAD_BYTES, MEDIA_DIR, TMP_DIR } from './config.js';
import { getDb } from './db.js';

export interface MediaRow {
  id: string;
  name: string;
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  has_audio: number;
  mime_type: string;
  file_path: string;
  file_size: number;
  video_codec: string | null;
  audio_codec: string | null;
  created_at: number;
}

export function rowToMediaItem(row: MediaRow): MediaItem {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    duration: row.duration === null ? null : Number(row.duration),
    width: row.width === null ? null : Number(row.width),
    height: row.height === null ? null : Number(row.height),
    hasAudio: Boolean(row.has_audio),
  };
}

export function getAllMediaRows(): MediaRow[] {
  const db = getDb();
  return db
    .prepare('SELECT * FROM media ORDER BY created_at ASC, rowid ASC')
    .all() as unknown as MediaRow[];
}

export function getAllMediaItems(): MediaItem[] {
  return getAllMediaRows().map(rowToMediaItem);
}

export function getMediaRowById(id: string): MediaRow | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM media WHERE id = ?').get(id) as unknown as MediaRow | undefined;
  return row ?? null;
}

export function getMediaMap(): Map<string, MediaItem> {
  const map = new Map<string, MediaItem>();
  for (const row of getAllMediaRows()) {
    map.set(row.id, rowToMediaItem(row));
  }
  return map;
}

interface ExecResult {
  code: number | null;
  stdout: Buffer;
  stderr: string;
}

function runCommand(cmd: string, args: string[], timeoutMs = 30000): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (c: Buffer) => outChunks.push(c));
    child.stderr.on('data', (c: Buffer) => errChunks.push(c));
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        resolve({ code: -1, stdout: Buffer.concat(outChunks), stderr: 'Command timed out' });
        return;
      }
      resolve({
        code,
        stdout: Buffer.concat(outChunks),
        stderr: Buffer.concat(errChunks).toString('utf8'),
      });
    });
  });
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  duration?: string;
  nb_frames?: string;
  tags?: Record<string, string>;
  disposition?: Record<string, number>;
  side_data_list?: Array<{ side_data_type?: string; rotation?: number | string }>;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: {
    format_name?: string;
    duration?: string;
    size?: string;
  };
}

interface ProbeResult {
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  mimeType: string;
  videoCodec: string | null;
  audioCodec: string | null;
}

const IMAGE_CODECS = new Set([
  'png',
  'mjpeg',
  'jpeg2000',
  'webp',
  'bmp',
  'tiff',
  'ppm',
  'pgm',
  'pbm',
  'svg',
  'heic',
  'avif',
  'qoi',
]);

const IMAGE_FORMAT_HINTS = [
  'image2',
  'png_pipe',
  'jpeg_pipe',
  'mjpeg',
  'webp_pipe',
  'bmp_pipe',
  'tiff_pipe',
  'ppm_pipe',
  'qoi_pipe',
];

function extractRotationDegrees(stream: FfprobeStream): number {
  if (stream.tags?.rotate) {
    const r = Number.parseFloat(stream.tags.rotate);
    if (Number.isFinite(r)) return r;
  }
  if (Array.isArray(stream.side_data_list)) {
    for (const sd of stream.side_data_list) {
      if (sd.rotation !== undefined) {
        const r = Number.parseFloat(String(sd.rotation));
        if (Number.isFinite(r)) return r;
      }
    }
  }
  return 0;
}

function guessMimeType(name: string, type: MediaType, formatName: string, videoCodec: string | null): string {
  const ext = path.extname(name).toLowerCase();
  const byExt: Record<string, string> = {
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
    '.oga': 'audio/ogg',
    '.opus': 'audio/opus',
    '.flac': 'audio/flac',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.avif': 'image/avif',
  };
  if (byExt[ext]) return byExt[ext];
  if (type === 'image') {
    if (videoCodec === 'png') return 'image/png';
    if (videoCodec === 'webp') return 'image/webp';
    if (videoCodec === 'gif') return 'image/gif';
    return 'image/jpeg';
  }
  if (type === 'audio') {
    if (formatName.includes('mp3')) return 'audio/mpeg';
    if (formatName.includes('wav')) return 'audio/wav';
    if (formatName.includes('ogg')) return 'audio/ogg';
    if (formatName.includes('flac')) return 'audio/flac';
    return 'audio/mp4';
  }
  if (formatName.includes('webm')) return 'video/webm';
  return 'video/mp4';
}

async function probeDurationFallback(filePath: string): Promise<number | null> {
  // Decode quickly to null and read duration from stderr "time=HH:MM:SS.xx"
  const res = await runCommand(
    'ffmpeg',
    ['-v', 'info', '-i', filePath, '-f', 'null', '-'],
    60000
  );
  const matches = [...res.stderr.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1];
  const hrs = Number.parseInt(last[1], 10);
  const mins = Number.parseInt(last[2], 10);
  const secs = Number.parseFloat(last[3]);
  const total = hrs * 3600 + mins * 60 + secs;
  return Number.isFinite(total) && total > 0 ? total : null;
}

async function probeAndValidateMedia(filePath: string, originalName: string): Promise<ProbeResult> {
  const probe = await runCommand('ffprobe', [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

  if (probe.code !== 0) {
    throw new Error('File is not a valid or readable video, audio, or image');
  }

  let parsed: FfprobeOutput;
  try {
    parsed = JSON.parse(probe.stdout.toString('utf8')) as FfprobeOutput;
  } catch {
    throw new Error('Failed to parse media metadata');
  }

  const streams = parsed.streams ?? [];
  const formatName = parsed.format?.format_name ?? '';
  if (streams.length === 0) {
    throw new Error('File contains no usable media streams');
  }

  // Filter out attached album-art cover streams (common in MP3/M4A files)
  const videoStreams = streams.filter(
    (s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic === 1)
  );
  const audioStreams = streams.filter((s) => s.codec_type === 'audio');

  if (videoStreams.length === 0 && audioStreams.length === 0) {
    throw new Error('File does not contain a usable video, audio, or image stream');
  }

  // Reject plain text / subtitle / data files that ffprobe sometimes mis-detects as tty/bin
  if (formatName === 'tty' || formatName === 'bin' || formatName === 'data') {
    throw new Error('File format is not supported');
  }

  const vStream = videoStreams[0];
  const aStream = audioStreams[0];

  const isSingleFrameImage = (() => {
    if (!vStream || audioStreams.length > 0) return false;
    const codec = (vStream.codec_name ?? '').toLowerCase();
    const ext = path.extname(originalName).toLowerCase();
    if (codec === 'gif') {
      const nbFrames = vStream.nb_frames ? Number.parseInt(vStream.nb_frames, 10) : NaN;
      const dur = Number.parseFloat(parsed.format?.duration ?? vStream.duration ?? '0');
      if ((Number.isFinite(nbFrames) && nbFrames > 1) || (Number.isFinite(dur) && dur > 0.2)) {
        return false; // Animated GIF -> treat as video!
      }
      return true;
    }
    if (IMAGE_CODECS.has(codec)) {
      if (IMAGE_FORMAT_HINTS.some((h) => formatName.includes(h))) return true;
      if (['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tif', '.tiff', '.avif', '.heic'].includes(ext)) {
        return true;
      }
      const dur = Number.parseFloat(parsed.format?.duration ?? vStream.duration ?? 'NaN');
      if (!Number.isFinite(dur) || dur <= 0.05) return true;
    }
    return false;
  })();

  let type: MediaType;
  if (isSingleFrameImage) {
    type = 'image';
  } else if (vStream) {
    type = 'video';
  } else {
    type = 'audio';
  }

  // Verify decodability so corrupt/broken files with valid headers are rejected as 400!
  if (type === 'image') {
    const dec = await runCommand(
      'ffmpeg',
      ['-v', 'error', '-i', filePath, '-frames:v', '1', '-f', 'null', '-'],
      15000
    );
    if (dec.code !== 0) {
      throw new Error('Image file is corrupted or cannot be decoded');
    }
  } else if (type === 'video') {
    const dec = await runCommand(
      'ffmpeg',
      ['-v', 'error', '-i', filePath, '-frames:v', '1', '-f', 'null', '-'],
      20000
    );
    if (dec.code !== 0) {
      throw new Error('Video file is corrupted or cannot be decoded');
    }
  } else {
    const dec = await runCommand(
      'ffmpeg',
      ['-v', 'error', '-i', filePath, '-t', '0.5', '-f', 'null', '-'],
      15000
    );
    if (dec.code !== 0) {
      throw new Error('Audio file is corrupted or cannot be decoded');
    }
  }

  // Compute display dimensions after rotation
  let width: number | null = null;
  let height: number | null = null;
  if (type === 'video' || type === 'image') {
    const rawW = Number(vStream?.width ?? 0);
    const rawH = Number(vStream?.height ?? 0);
    if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW <= 0 || rawH <= 0) {
      throw new Error('Media has invalid dimensions');
    }
    const rot = extractRotationDegrees(vStream!);
    const normRot = ((Math.round(rot) % 360) + 360) % 360;
    if (normRot === 90 || normRot === 270) {
      width = rawH;
      height = rawW;
    } else {
      width = rawW;
      height = rawH;
    }
  }

  // Compute duration
  let duration: number | null = null;
  if (type !== 'image') {
    const candidates = [
      parsed.format?.duration,
      vStream?.duration,
      aStream?.duration,
    ]
      .map((d) => (d !== undefined ? Number.parseFloat(d) : NaN))
      .filter((n) => Number.isFinite(n) && n > 0);

    duration = candidates.length > 0 ? candidates[0] : await probeDurationFallback(filePath);
    if (duration === null || !Number.isFinite(duration) || duration <= 0) {
      throw new Error('Could not determine a valid media duration');
    }
    // Round cleanly to 6 decimal places to prevent floating noise
    duration = Math.round(duration * 1_000_000) / 1_000_000;
  }

  const hasAudio = type === 'audio' || (type === 'video' && Boolean(aStream));
  const mimeType = guessMimeType(originalName, type, formatName, vStream?.codec_name ?? null);

  return {
    type,
    duration,
    width,
    height,
    hasAudio,
    mimeType,
    videoCodec: vStream?.codec_name ?? null,
    audioCodec: aStream?.codec_name ?? null,
  };
}

export async function handleMediaUpload(req: Request, res: Response): Promise<void> {
  const rawName = typeof req.query.name === 'string' && req.query.name.trim().length > 0
    ? path.basename(req.query.name.trim())
    : 'upload.bin';

  const id = crypto.randomUUID();
  const safeExt = path.extname(rawName).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
  const tmpPath = path.join(TMP_DIR, `upload_${id}${safeExt}`);

  const cleanupTmp = () => {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
  };

  let receivedBytes = 0;
  let aborted = false;

  try {
    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(tmpPath);
      ws.on('error', reject);
      ws.on('finish', resolve);

      req.on('data', (chunk: Buffer) => {
        receivedBytes += chunk.length;
        if (receivedBytes > MAX_UPLOAD_BYTES) {
          aborted = true;
          ws.destroy();
          req.resume();
          reject(new Error('File exceeds the 2 GB maximum upload size'));
        }
      });

      req.on('aborted', () => {
        aborted = true;
        ws.destroy();
        reject(new Error('Upload was aborted'));
      });

      req.on('error', (err) => {
        aborted = true;
        ws.destroy();
        reject(err);
      });

      req.pipe(ws);
    });
  } catch (err) {
    cleanupTmp();
    if (!res.headersSent) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed' });
    }
    return;
  }

  if (aborted || receivedBytes === 0) {
    cleanupTmp();
    res.status(400).json({ error: 'Uploaded file is empty' });
    return;
  }

  let probed: ProbeResult;
  try {
    probed = await probeAndValidateMedia(tmpPath, rawName);
  } catch (err) {
    cleanupTmp();
    res.status(400).json({
      error: err instanceof Error ? err.message : 'File is not a valid video, audio, or image',
    });
    return;
  }

  const finalPath = path.join(MEDIA_DIR, `${id}${safeExt}`);
  try {
    fs.renameSync(tmpPath, finalPath);
  } catch {
    fs.copyFileSync(tmpPath, finalPath);
    cleanupTmp();
  }

  const now = Date.now();
  const db = getDb();
  db.prepare(
    `INSERT INTO media (
      id, name, type, duration, width, height, has_audio, mime_type, file_path, file_size, video_codec, audio_codec, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    rawName,
    probed.type,
    probed.duration,
    probed.width,
    probed.height,
    probed.hasAudio ? 1 : 0,
    probed.mimeType,
    finalPath,
    receivedBytes,
    probed.videoCodec,
    probed.audioCodec,
    now
  );

  const item: MediaItem = {
    id,
    name: rawName,
    type: probed.type,
    duration: probed.duration,
    width: probed.width,
    height: probed.height,
    hasAudio: probed.hasAudio,
  };

  res.status(201).json(item);
}

export function streamFileWithRanges(
  req: Request,
  res: Response,
  filePath: string,
  mimeType: string,
  downloadFilename?: string,
  asAttachment = false
): void {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File not found on disk' });
    return;
  }
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const rangeHeader = req.headers.range;

  res.setHeader('Content-Type', mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  if (downloadFilename) {
    const safeName = downloadFilename.replace(/["\r\n]/g, '_');
    const disp = asAttachment ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disp}; filename="${safeName}"`);
  }

  if (!rangeHeader) {
    res.setHeader('Content-Length', total);
    res.status(200);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) {
    res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
    return;
  }

  let start: number;
  let end: number;
  if (match[1] === '' && match[2] === '') {
    res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
    return;
  } else if (match[1] === '') {
    const suffix = Number.parseInt(match[2], 10);
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number.parseInt(match[1], 10);
    end = match[2] === '' ? total - 1 : Number.parseInt(match[2], 10);
  }

  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
    res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
    return;
  }

  end = Math.min(end, total - 1);
  const chunkSize = end - start + 1;

  res.status(206);
  res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
  res.setHeader('Content-Length', chunkSize);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath, { start, end }).pipe(res);
}

// In-flight deduplication for cached derived assets (thumbnails, waveforms, filmstrips, proxies)
const inflightAssets = new Map<string, Promise<string>>();

function dedupeAsset(key: string, builder: () => Promise<string>): Promise<string> {
  const existing = inflightAssets.get(key);
  if (existing) return existing;
  const p = builder().finally(() => inflightAssets.delete(key));
  inflightAssets.set(key, p);
  return p;
}

export async function getOrCreateThumbnail(media: MediaRow): Promise<string> {
  const thumbPath = path.join(CACHE_DIR, `${media.id}_thumb.jpg`);
  if (fs.existsSync(thumbPath)) return thumbPath;

  return dedupeAsset(`thumb:${media.id}`, async () => {
    if (fs.existsSync(thumbPath)) return thumbPath;
    const tmpThumb = `${thumbPath}.${process.pid}.${Date.now()}.tmp.jpg`;
    const seekTime = media.type === 'video' && media.duration ? Math.min(media.duration * 0.15, 2) : 0;
    const args =
      media.type === 'image'
        ? ['-y', '-v', 'error', '-i', media.file_path, '-vf', 'scale=320:-2:force_original_aspect_ratio=decrease', '-frames:v', '1', '-q:v', '4', tmpThumb]
        : ['-y', '-v', 'error', '-ss', seekTime.toFixed(3), '-i', media.file_path, '-vf', 'scale=320:-2:force_original_aspect_ratio=decrease', '-frames:v', '1', '-q:v', '4', tmpThumb];
    const res = await runCommand('ffmpeg', args, 20000);
    if (res.code !== 0 || !fs.existsSync(tmpThumb)) {
      // Fallback from 0s
      const res2 = await runCommand(
        'ffmpeg',
        ['-y', '-v', 'error', '-i', media.file_path, '-vf', 'scale=320:-2:force_original_aspect_ratio=decrease', '-frames:v', '1', '-q:v', '4', tmpThumb],
        20000
      );
      if (res2.code !== 0 || !fs.existsSync(tmpThumb)) {
        throw new Error('Could not generate thumbnail');
      }
    }
    fs.renameSync(tmpThumb, thumbPath);
    return thumbPath;
  });
}

export async function getOrCreateFilmstrip(media: MediaRow): Promise<{ path: string; count: number; frameWidth: number; frameHeight: number }> {
  const frameWidth = 160;
  const frameHeight = 90;
  const dur = media.duration ?? 1;
  const count = media.type === 'image' ? 1 : Math.max(2, Math.min(36, Math.ceil(dur / Math.max(0.5, dur / 24))));
  const stripPath = path.join(CACHE_DIR, `${media.id}_strip_${count}.jpg`);
  if (fs.existsSync(stripPath)) {
    return { path: stripPath, count, frameWidth, frameHeight };
  }

  await dedupeAsset(`strip:${media.id}`, async () => {
    if (fs.existsSync(stripPath)) return stripPath;
    const tmpStrip = `${stripPath}.${Date.now()}.tmp.jpg`;
    const fps = Math.max(0.05, count / Math.max(0.1, dur));
    const vf =
      media.type === 'image'
        ? `scale=${frameWidth}:${frameHeight}:force_original_aspect_ratio=increase,crop=${frameWidth}:${frameHeight}`
        : `fps=${fps.toFixed(4)},scale=${frameWidth}:${frameHeight}:force_original_aspect_ratio=increase,crop=${frameWidth}:${frameHeight},tile=${count}x1`;

    const res = await runCommand(
      'ffmpeg',
      ['-y', '-v', 'error', '-i', media.file_path, '-vf', vf, '-frames:v', '1', '-q:v', '5', tmpStrip],
      45000
    );
    if (res.code !== 0 || !fs.existsSync(tmpStrip)) {
      // Fallback: single thumbnail
      const fallback = await getOrCreateThumbnail(media);
      fs.copyFileSync(fallback, tmpStrip);
    }
    fs.renameSync(tmpStrip, stripPath);
    return stripPath;
  });

  return { path: stripPath, count, frameWidth, frameHeight };
}

export async function getOrCreateWaveform(media: MediaRow): Promise<WaveformData> {
  const wavePath = path.join(CACHE_DIR, `${media.id}_wave.json`);
  if (fs.existsSync(wavePath)) {
    return JSON.parse(fs.readFileSync(wavePath, 'utf8')) as WaveformData;
  }

  await dedupeAsset(`wave:${media.id}`, async () => {
    if (fs.existsSync(wavePath)) return wavePath;
    const sampleRate = 4000;
    const res = await runCommand(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        media.file_path,
        '-vn',
        '-ac',
        '1',
        '-ar',
        String(sampleRate),
        '-f',
        's16le',
        'pipe:1',
      ],
      30000
    );

    const buf = res.stdout;
    const totalSamples = Math.floor(buf.length / 2);
    const numBuckets = Math.min(800, Math.max(60, Math.ceil((media.duration ?? 1) * 20)));
    const peaks: number[] = [];

    if (totalSamples > 0) {
      const samplesPerBucket = Math.max(1, totalSamples / numBuckets);
      let globalMax = 0.001;
      for (let b = 0; b < numBuckets; b++) {
        const start = Math.floor(b * samplesPerBucket);
        const end = Math.min(totalSamples, Math.floor((b + 1) * samplesPerBucket));
        let maxAbs = 0;
        for (let i = start; i < end; i++) {
          const val = Math.abs(buf.readInt16LE(i * 2)) / 32768;
          if (val > maxAbs) maxAbs = val;
        }
        if (maxAbs > globalMax) globalMax = maxAbs;
        peaks.push(Math.round(maxAbs * 1000) / 1000);
      }
      // Gentle soft-normalization only if very quiet so silent tracks stay visibly quiet
      if (globalMax > 0.05 && globalMax < 0.85) {
        const boost = Math.min(1.5, 0.9 / globalMax);
        for (let i = 0; i < peaks.length; i++) {
          peaks[i] = Math.min(1, Math.round(peaks[i] * boost * 1000) / 1000);
        }
      }
    }

    const data: WaveformData = {
      peaks,
      duration: media.duration ?? 0,
      sampleRate,
    };
    const tmpWave = `${wavePath}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpWave, JSON.stringify(data));
    fs.renameSync(tmpWave, wavePath);
    return wavePath;
  });

  return JSON.parse(fs.readFileSync(wavePath, 'utf8')) as WaveformData;
}

const BROWSER_SAFE_VIDEO_CODECS = new Set(['h264', 'vp8', 'vp9', 'av1']);
const BROWSER_SAFE_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'vorbis', 'pcm_s16le', 'flac', null]);

export function needsBrowserPreviewProxy(media: MediaRow): boolean {
  if (media.type === 'image') return false;
  if (media.type === 'audio') {
    const ext = path.extname(media.name).toLowerCase();
    return !['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.flac', '.webm'].includes(ext);
  }
  const ext = path.extname(media.name).toLowerCase();
  const containerOk = ['.mp4', '.m4v', '.webm', '.mov'].includes(ext);
  const vOk = media.video_codec ? BROWSER_SAFE_VIDEO_CODECS.has(media.video_codec) : false;
  const aOk = BROWSER_SAFE_AUDIO_CODECS.has(media.audio_codec);
  return !(containerOk && vOk && aOk);
}

export async function getOrCreatePreviewProxy(media: MediaRow): Promise<{ path: string; mimeType: string }> {
  if (!needsBrowserPreviewProxy(media)) {
    return { path: media.file_path, mimeType: media.mime_type };
  }
  const ext = media.type === 'audio' ? '.m4a' : '.mp4';
  const mime = media.type === 'audio' ? 'audio/mp4' : 'video/mp4';
  const proxyPath = path.join(CACHE_DIR, `${media.id}_proxy${ext}`);
  if (fs.existsSync(proxyPath)) {
    return { path: proxyPath, mimeType: mime };
  }

  await dedupeAsset(`proxy:${media.id}`, async () => {
    if (fs.existsSync(proxyPath)) return proxyPath;
    const tmpProxy = `${proxyPath}.${Date.now()}.tmp${ext}`;
    const args =
      media.type === 'audio'
        ? ['-y', '-v', 'error', '-i', media.file_path, '-vn', '-c:a', 'aac', '-b:a', '160k', tmpProxy]
        : [
            '-y',
            '-v',
            'error',
            '-i',
            media.file_path,
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '22',
            '-pix_fmt',
            'yuv420p',
            '-vf',
            'scale=min(1280\\,iw):-2',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-movflags',
            '+faststart',
            tmpProxy,
          ];
    const res = await runCommand('ffmpeg', args, 180000);
    if (res.code !== 0 || !fs.existsSync(tmpProxy)) {
      return media.file_path;
    }
    fs.renameSync(tmpProxy, proxyPath);
    return proxyPath;
  });

  return fs.existsSync(proxyPath)
    ? { path: proxyPath, mimeType: mime }
    : { path: media.file_path, mimeType: media.mime_type };
}

export function deleteMediaFilesAndCache(media: MediaRow): void {
  try {
    if (fs.existsSync(media.file_path)) fs.unlinkSync(media.file_path);
  } catch {
    // ignore
  }
  try {
    const entries = fs.readdirSync(CACHE_DIR);
    for (const entry of entries) {
      if (entry.startsWith(`${media.id}_`)) {
        fs.unlinkSync(path.join(CACHE_DIR, entry));
      }
    }
  } catch {
    // ignore
  }
}
