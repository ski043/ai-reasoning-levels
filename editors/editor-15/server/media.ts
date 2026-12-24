import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { MAX_UPLOAD_BYTES, MEDIA_DIR, THUMBS_DIR, TMP_DIR, WAVEFORMS_DIR } from './config.js';
import { deleteMediaRow, getMediaById, insertMedia, isMediaUsedByAnyProject } from './db.js';
import type { MediaRow, MediaType } from './types.js';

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
    ROTATE?: string;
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
    size?: string;
  };
}

const IMAGE_FORMATS = new Set([
  'image2',
  'png_pipe',
  'jpeg_pipe',
  'mjpeg',
  'webp_pipe',
  'bmp_pipe',
  'tiff_pipe',
  'gif_pipe',
  'svg_pipe',
  'avif',
]);

const IMAGE_CODECS = new Set(['png', 'mjpeg', 'webp', 'bmp', 'tiff', 'gif', 'heic', 'avif']);

function guessMimeType(name: string, type: MediaType): string {
  const ext = path.extname(name).toLowerCase();
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.mkv': 'video/x-matroska',
    '.avi': 'video/x-msvideo',
    '.m4v': 'video/x-m4v',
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

function runCommand(cmd: string, args: string[], timeoutMs = 30000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const proc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        proc.kill('SIGKILL');
        resolve({ code: -1, stdout, stderr: stderr + '\nTimed out' });
      }
    }, timeoutMs);

    proc.stdout.on('data', (d: Buffer) => {
      stdout += d.toString('utf8');
    });
    proc.stderr.on('data', (d: Buffer) => {
      stderr += d.toString('utf8');
    });
    proc.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ code: -1, stdout, stderr: err.message });
      }
    });
    proc.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ code: code ?? -1, stdout, stderr });
      }
    });
  });
}

function getStreamRotation(stream: FFProbeStream): number {
  if (stream.tags?.rotate) {
    const r = Number.parseFloat(stream.tags.rotate);
    if (Number.isFinite(r)) return r;
  }
  if (stream.tags?.ROTATE) {
    const r = Number.parseFloat(stream.tags.ROTATE);
    if (Number.isFinite(r)) return r;
  }
  if (Array.isArray(stream.side_data_list)) {
    for (const sd of stream.side_data_list) {
      if (typeof sd.rotation === 'number' && Number.isFinite(sd.rotation)) {
        return sd.rotation;
      }
    }
  }
  return 0;
}

export async function probeMediaFile(filePath: string, originalName: string): Promise<
  | {
      ok: true;
      type: MediaType;
      duration: number | null;
      width: number | null;
      height: number | null;
      hasAudio: boolean;
    }
  | { ok: false; error: string }
> {
  const probe = await runCommand('ffprobe', [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

  if (probe.code !== 0 || !probe.stdout.trim()) {
    return { ok: false, error: 'Unsupported or corrupted media file' };
  }

  let parsed: FFProbeOutput;
  try {
    parsed = JSON.parse(probe.stdout) as FFProbeOutput;
  } catch {
    return { ok: false, error: 'Failed to inspect media metadata' };
  }

  const streams = parsed.streams ?? [];
  const formatName = (parsed.format?.format_name ?? '').toLowerCase();
  const formatNames = formatName.split(',').map((s) => s.trim());

  // Ignore embedded album art (attached_pic) when identifying real video streams
  const videoStream = streams.find(
    (s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic === 1)
  );
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  if (!videoStream && !audioStream) {
    return { ok: false, error: 'File contains no usable video, audio, or image stream' };
  }

  // Audio-only file
  if (!videoStream && audioStream) {
    const dur = parseDuration(audioStream.duration, parsed.format?.duration);
    if (dur === null || dur <= 0) {
      return { ok: false, error: 'Audio file has invalid or zero duration' };
    }
    const verify = await runCommand('ffmpeg', ['-v', 'error', '-i', filePath, '-t', '0.1', '-f', 'null', '-']);
    if (verify.code !== 0) {
      return { ok: false, error: 'Audio file could not be decoded' };
    }
    return {
      ok: true,
      type: 'audio',
      duration: roundDuration(dur),
      width: null,
      height: null,
      hasAudio: true,
    };
  }

  // Video or Image
  const rawW = videoStream!.width ?? 0;
  const rawH = videoStream!.height ?? 0;
  if (rawW <= 0 || rawH <= 0) {
    return { ok: false, error: 'Media has invalid dimensions' };
  }

  const rotation = getStreamRotation(videoStream!);
  const normalizedRot = ((Math.round(rotation) % 360) + 360) % 360;
  const swapDims = normalizedRot === 90 || normalizedRot === 270;
  const width = swapDims ? rawH : rawW;
  const height = swapDims ? rawW : rawH;

  const codec = (videoStream!.codec_name ?? '').toLowerCase();
  const nbFrames = videoStream!.nb_frames ? Number.parseInt(videoStream!.nb_frames, 10) : NaN;
  const rawDur = parseDuration(videoStream!.duration, parsed.format?.duration);
  const ext = path.extname(originalName).toLowerCase();

  const looksLikeImageFormat = formatNames.some((f) => IMAGE_FORMATS.has(f));
  const looksLikeImageExt = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tiff', '.tif', '.avif'].includes(ext);
  const isSingleFrameImage =
    !audioStream &&
    (looksLikeImageFormat ||
      (IMAGE_CODECS.has(codec) && (Number.isNaN(nbFrames) ? rawDur === null || rawDur <= 0.05 || looksLikeImageExt : nbFrames <= 1)));

  // Decode at least 1 frame to reject broken/corrupted files
  const verify = await runCommand('ffmpeg', ['-v', 'error', '-i', filePath, '-frames:v', '1', '-f', 'null', '-']);
  if (verify.code !== 0) {
    return { ok: false, error: 'Media file is corrupted or cannot be decoded' };
  }

  if (isSingleFrameImage) {
    return {
      ok: true,
      type: 'image',
      duration: null,
      width,
      height,
      hasAudio: false,
    };
  }

  let duration = rawDur;
  if (duration === null || duration <= 0) {
    // Fallback: decode duration via ffmpeg null muxer for streams missing container duration
    duration = await measureDurationFallback(filePath);
  }
  if (duration === null || duration <= 0) {
    return { ok: false, error: 'Video file has invalid or zero duration' };
  }

  return {
    ok: true,
    type: 'video',
    duration: roundDuration(duration),
    width,
    height,
    hasAudio: Boolean(audioStream),
  };
}

function parseDuration(...candidates: Array<string | undefined>): number | null {
  for (const c of candidates) {
    if (!c) continue;
    const n = Number.parseFloat(c);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function roundDuration(d: number): number {
  return Math.round(d * 10000) / 10000;
}

async function measureDurationFallback(filePath: string): Promise<number | null> {
  const res = await runCommand('ffmpeg', ['-i', filePath, '-f', 'null', '-']);
  const matches = [...res.stderr.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1];
  const h = Number.parseInt(last[1], 10);
  const m = Number.parseInt(last[2], 10);
  const s = Number.parseFloat(last[3]);
  const total = h * 3600 + m * 60 + s;
  return total > 0 ? total : null;
}

export async function handleMediaUpload(req: IncomingMessage, originalName: string): Promise<
  | { ok: true; row: MediaRow }
  | { ok: false; status: number; error: string }
> {
  const safeName = path.basename(originalName || 'upload.bin').replace(/[\r\n\0]/g, '') || 'upload.bin';
  const id = crypto.randomUUID();
  const ext = path.extname(safeName).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
  const tmpPath = path.join(TMP_DIR, `upload-${id}${ext}`);

  let totalBytes = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(tmpPath);
      let aborted = false;

      const fail = (err: Error) => {
        if (aborted) return;
        aborted = true;
        ws.destroy();
        reject(err);
      };

      req.on('data', (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_UPLOAD_BYTES) {
          req.destroy();
          fail(new Error('FILE_TOO_LARGE'));
          return;
        }
        if (!ws.write(chunk)) {
          req.pause();
          ws.once('drain', () => req.resume());
        }
      });

      req.on('error', fail);
      ws.on('error', fail);
      req.on('end', () => {
        if (!aborted) ws.end();
      });
      ws.on('finish', () => {
        if (!aborted) resolve();
      });
    });
  } catch (err) {
    safeUnlink(tmpPath);
    if (err instanceof Error && err.message === 'FILE_TOO_LARGE') {
      return { ok: false, status: 400, error: 'File exceeds the 2 GB size limit' };
    }
    return { ok: false, status: 400, error: 'Upload failed or was interrupted' };
  }

  if (totalBytes === 0) {
    safeUnlink(tmpPath);
    return { ok: false, status: 400, error: 'Uploaded file is empty' };
  }

  const probe = await probeMediaFile(tmpPath, safeName);
  if (!probe.ok) {
    safeUnlink(tmpPath);
    return { ok: false, status: 400, error: probe.error };
  }

  const finalPath = path.join(MEDIA_DIR, `${id}${ext}`);
  fs.renameSync(tmpPath, finalPath);

  const row: MediaRow = {
    id,
    name: safeName,
    type: probe.type,
    duration: probe.duration,
    width: probe.width,
    height: probe.height,
    hasAudio: probe.hasAudio,
    filePath: finalPath,
    mimeType: guessMimeType(safeName, probe.type),
    size: totalBytes,
    createdAt: Date.now(),
  };

  insertMedia(row);
  return { ok: true, row };
}

export function deleteMediaWithCleanup(id: string): { status: 204 } | { status: 404 | 409; error: string } {
  const row = getMediaById(id);
  if (!row) {
    return { status: 404, error: 'Media not found' };
  }
  if (isMediaUsedByAnyProject(id)) {
    return { status: 409, error: 'Media is currently used by a project and cannot be deleted' };
  }
  deleteMediaRow(id);
  safeUnlink(row.filePath);
  safeRmDir(path.join(THUMBS_DIR, id));
  safeUnlink(path.join(WAVEFORMS_DIR, `${id}.json`));
  return { status: 204 };
}

export function streamFileWithRange(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  mimeType: string,
  downloadName?: string
): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'File not found on disk' }));
    return;
  }

  const fileSize = stat.size;
  const headers: Record<string, string | number> = {
    'Content-Type': mimeType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=3600',
  };
  if (downloadName) {
    const clean = downloadName.replace(/["\\\r\n]/g, '_');
    headers['Content-Disposition'] = `attachment; filename="${clean}"`;
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
      res.end();
      return;
    }

    let start = match[1] ? Number.parseInt(match[1], 10) : 0;
    let end = match[2] ? Number.parseInt(match[2], 10) : fileSize - 1;

    if (!match[1] && match[2]) {
      // Suffix range: bytes=-500
      const suffix = Number.parseInt(match[2], 10);
      start = Math.max(0, fileSize - suffix);
      end = fileSize - 1;
    }

    if (start >= fileSize || end >= fileSize || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
      res.end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Content-Length': chunkSize,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => res.destroy());
    stream.pipe(res);
    return;
  }

  res.writeHead(200, {
    ...headers,
    'Content-Length': fileSize,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

const thumbInFlight = new Map<string, Promise<string | null>>();

export async function getOrCreateThumbnail(media: MediaRow, timeSec: number, width = 160): Promise<string | null> {
  if (media.type === 'audio') return null;

  const clampedW = Math.max(40, Math.min(640, Math.round(width)));
  const clampedT =
    media.type === 'image'
      ? 0
      : Math.max(0, Math.min(Math.max(0, (media.duration ?? 0) - 0.05), Math.round(timeSec * 10) / 10));

  const dir = path.join(THUMBS_DIR, media.id);
  fs.mkdirSync(dir, { recursive: true });
  const key = `${clampedW}_${clampedT.toFixed(1)}`;
  const outPath = path.join(dir, `${key}.jpg`);

  if (fs.existsSync(outPath)) return outPath;

  const flightKey = `${media.id}:${key}`;
  const existing = thumbInFlight.get(flightKey);
  if (existing) return existing;

  const promise = (async () => {
    const tmpOut = `${outPath}.${crypto.randomBytes(4).toString('hex')}.jpg`;
    const args =
      media.type === 'image'
        ? ['-v', 'error', '-y', '-i', media.filePath, '-vf', `scale=${clampedW}:-2:force_original_aspect_ratio=decrease`, '-frames:v', '1', '-q:v', '5', tmpOut]
        : [
            '-v',
            'error',
            '-y',
            '-ss',
            clampedT.toFixed(3),
            '-i',
            media.filePath,
            '-vf',
            `scale=${clampedW}:-2:force_original_aspect_ratio=decrease`,
            '-frames:v',
            '1',
            '-q:v',
            '5',
            tmpOut,
          ];
    const res = await runCommand('ffmpeg', args, 15000);
    if (res.code === 0 && fs.existsSync(tmpOut)) {
      fs.renameSync(tmpOut, outPath);
      return outPath;
    }
    safeUnlink(tmpOut);
    return null;
  })().finally(() => {
    thumbInFlight.delete(flightKey);
  });

  thumbInFlight.set(flightKey, promise);
  return promise;
}

const waveformInFlight = new Map<string, Promise<number[]>>();

export async function getOrCreateWaveform(media: MediaRow): Promise<number[]> {
  if (!media.hasAudio || !media.duration) return [];

  const cachePath = path.join(WAVEFORMS_DIR, `${media.id}.json`);
  if (fs.existsSync(cachePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as { peaks: number[] };
      if (Array.isArray(parsed.peaks)) return parsed.peaks;
    } catch {
      // regenerate
    }
  }

  const existing = waveformInFlight.get(media.id);
  if (existing) return existing;

  const promise = (async () => {
    const numPeaks = Math.max(80, Math.min(1200, Math.round((media.duration ?? 1) * 25)));
    const sampleRate = 4000;
    const peaks = await new Promise<number[]>((resolve) => {
      const proc = spawn(
        'ffmpeg',
        ['-v', 'error', '-i', media.filePath, '-vn', '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', 'pipe:1'],
        { stdio: ['ignore', 'pipe', 'ignore'] }
      );
      const chunks: Buffer[] = [];
      proc.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      proc.on('error', () => resolve([]));
      proc.on('close', (code) => {
        if (code !== 0 || chunks.length === 0) {
          resolve([]);
          return;
        }
        const buf = Buffer.concat(chunks);
        const totalSamples = Math.floor(buf.length / 4);
        if (totalSamples === 0) {
          resolve([]);
          return;
        }
        const samplesPerPeak = Math.max(1, totalSamples / numPeaks);
        const out: number[] = [];
        for (let i = 0; i < numPeaks; i++) {
          const start = Math.floor(i * samplesPerPeak);
          const end = Math.min(totalSamples, Math.floor((i + 1) * samplesPerPeak));
          let maxVal = 0;
          for (let j = start; j < end; j++) {
            const v = Math.abs(buf.readFloatLE(j * 4));
            if (v > maxVal) maxVal = v;
          }
          out.push(Math.round(Math.min(1, maxVal) * 1000) / 1000);
        }
        resolve(out);
      });
    });

    try {
      fs.writeFileSync(cachePath, JSON.stringify({ peaks }));
    } catch {
      // ignore cache write failure
    }
    return peaks;
  })().finally(() => {
    waveformInFlight.delete(media.id);
  });

  waveformInFlight.set(media.id, promise);
  return promise;
}

export function safeUnlink(p: string): void {
  try {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {
    // ignore
  }
}

export function safeRmDir(p: string): void {
  try {
    if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
  } catch {
    // ignore
  }
}
