// Running ffmpeg and ffprobe safely: tracked child processes, limited input
// formats, and clear errors.
import { spawn, execFile, type ChildProcess, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

export const FFMPEG = 'ffmpeg';
export const FFPROBE = 'ffprobe';

/**
 * Demuxers allowed for user files. Playlist formats (concat, HLS, DASH) are
 * left out on purpose: they could make ffmpeg read other files on this machine.
 */
export const FORMAT_WHITELIST = [
  'mov', 'matroska', 'webm', 'avi', 'flv', 'asf', 'mpeg', 'mpegts', 'mpegvideo', 'h264', 'hevc', 'ogg', 'wav', 'w64',
  'aiff', 'caf', 'mp3', 'aac', 'flac', 'ac3', 'eac3', 'amr', 'au', 'wv', 'ape', 'mpc', 'tta', 'oma', 'image2',
  'png_pipe', 'jpeg_pipe', 'webp_pipe', 'gif', 'bmp_pipe', 'tiff_pipe', 'apng', 'jpegls_pipe', 'mjpeg', 'm4v', 'rm',
  'mxf', 'nut', 'dv',
].join(',');

/** Options placed before `-i` for any file that came from a user. */
export const SAFE_INPUT = ['-protocol_whitelist', 'file,pipe', '-format_whitelist', FORMAT_WHITELIST];

const children = new Set<ChildProcess>();

export function track<T extends ChildProcess>(child: T): T {
  children.add(child);
  const done = () => children.delete(child);
  child.once('close', done);
  child.once('error', done);
  return child;
}

export function killAllChildren(): void {
  for (const c of children) c.kill('SIGKILL');
}

export class FfmpegError extends Error {
  stderr: string;
  constructor(message: string, stderr: string) {
    super(message);
    this.stderr = stderr;
  }
}

export interface RunOptions {
  signal?: AbortSignal;
  /** Called with seconds processed, parsed from `-progress`. */
  onProgress?: (seconds: number, frame: number) => void;
  timeoutMs?: number;
}

export function lastLines(s: string, n = 4): string {
  return s.trim().split('\n').slice(-n).join('\n');
}

/** Runs ffmpeg to completion. Stderr is kept for error messages. */
export function runFfmpeg(args: string[], opts: RunOptions = {}): Promise<{ stderr: string }> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new Error('aborted'));
    const full = ['-hide_banner', '-nostdin', ...(opts.onProgress ? ['-progress', 'pipe:1', '-nostats'] : []), ...args];
    const child = track(spawn(FFMPEG, full, { stdio: ['ignore', opts.onProgress ? 'pipe' : 'ignore', 'pipe'] }));
    let stderr = '';
    child.stderr!.on('data', (d: Buffer) => {
      stderr += d.toString();
      if (stderr.length > 64_000) stderr = stderr.slice(-32_000);
    });
    let pending = '';
    let frame = 0;
    child.stdout?.on('data', (d: Buffer) => {
      pending += d.toString();
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        const [k, v] = line.split('=');
        if (k === 'frame') frame = Number(v) || frame;
        if (k === 'out_time_us') {
          const s = Number(v) / 1e6;
          if (s >= 0) opts.onProgress!(s, frame);
        }
      }
    });
    const onAbort = () => child.kill('SIGKILL');
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = opts.timeoutMs ? setTimeout(() => child.kill('SIGKILL'), opts.timeoutMs) : null;
    child.once('error', reject);
    child.once('close', (code, sig) => {
      opts.signal?.removeEventListener('abort', onAbort);
      if (timer) clearTimeout(timer);
      if (opts.signal?.aborted) reject(new Error('aborted'));
      else if (code === 0) resolve({ stderr });
      else reject(new FfmpegError(`ffmpeg failed (${sig ?? code}): ${lastLines(stderr)}`, stderr));
    });
  });
}

export function runFfprobe(args: string[], timeoutMs = 120_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(FFPROBE, args, { maxBuffer: 256 * 1024 * 1024, timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) reject(new FfmpegError(`ffprobe failed: ${lastLines(String(stderr))}`, String(stderr)));
      else resolve(String(stdout));
    });
    track(child);
  });
}

/** ffmpeg with a writable stdin and readable stdout (frame piping). */
export function spawnPiped(args: string[], stdio: ['pipe' | 'ignore', 'pipe' | 'ignore', 'pipe']): ChildProcessByStdio<Writable, Readable, Readable> {
  return track(spawn(FFMPEG, ['-hide_banner', ...args], { stdio })) as ChildProcessByStdio<Writable, Readable, Readable>;
}
