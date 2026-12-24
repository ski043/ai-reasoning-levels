import { spawn, type ChildProcess, type ChildProcessByStdio } from 'node:child_process';
import os from 'node:os';
import type { Readable, Writable } from 'node:stream';

/**
 * Uploaded files are untrusted. Only real media containers may be opened, so a
 * playlist or script that points at other files is refused.
 */
const FORMATS = [
  'mov', 'matroska', 'webm', 'avi', 'flv', 'mpegts', 'mpeg', 'mpegvideo', 'm4v', 'h264', 'hevc', 'av1', 'obu', 'ivf', 'asf', 'mxf', 'dv', 'rm', 'mjpeg', 'nut',
  'wav', 'w64', 'aiff', 'mp3', 'aac', 'ac3', 'eac3', 'flac', 'ogg', 'caf', 'amr', 'au', 'dts', 'truehd', 'tta', 'wv', 'ape', 'voc',
  'gif', 'apng', 'image2', 'png_pipe', 'jpeg_pipe', 'webp_pipe', 'bmp_pipe', 'tiff_pipe', 'jpegxl_pipe', 'jpegls_pipe', 'j2k_pipe', 'psd_pipe', 'dds_pipe', 'exr_pipe',
  'qoi_pipe', 'ico', 'tga_pipe', 'pam_pipe', 'ppm_pipe', 'pgm_pipe', 'hdr_pipe',
].join(',');

export const SAFE = ['-protocol_whitelist', 'file,pipe,fd', '-format_whitelist', FORMATS];

const running = new Set<ChildProcess>();

/** Nothing we started may outlive the server. */
export function killAll(): void {
  for (const child of running) child.kill('SIGKILL');
}
process.on('exit', killAll);

export function track<T extends ChildProcess>(child: T): T {
  running.add(child);
  child.on('close', () => running.delete(child));
  child.on('error', () => running.delete(child));
  return child;
}

export interface RunOptions {
  signal?: AbortSignal;
  timeout?: number;
  cwd?: string;
  /** Gives way to everything the user is waiting for. */
  low?: boolean;
  onStdout?: (chunk: Buffer) => void;
}

export interface RunResult {
  code: number;
  stdout: Buffer;
  stderr: string;
}

export class ProcessError extends Error {
  readonly stderr: string;
  constructor(tool: string, code: number | null, stderr: string) {
    super(`${tool} ended with ${code}: ${stderr.trim().split('\n').slice(-3).join(' | ').slice(0, 600)}`);
    this.stderr = stderr;
  }
}

export function startProcess(tool: string, args: readonly string[], options: { cwd?: string; low?: boolean; stdin?: 'pipe' | 'ignore' } = {}): ChildProcessByStdio<Writable | null, Readable, Readable> {
  const child = track(spawn(tool, args, { cwd: options.cwd, stdio: [options.stdin ?? 'ignore', 'pipe', 'pipe'] })) as ChildProcessByStdio<Writable | null, Readable, Readable>;
  if (options.low && child.pid) {
    try { os.setPriority(child.pid, 10); } catch { /* it has already ended */ }
  }
  return child;
}

/** Runs a tool to its end. A non-zero result is returned, not thrown. */
export function run(tool: 'ffmpeg' | 'ffprobe', args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(options.signal.reason as Error);
      return;
    }
    const child = startProcess(tool, args, options);
    const parts: Buffer[] = [];
    let stderr = '';
    let timer: NodeJS.Timeout | undefined;
    const abort = () => child.kill('SIGKILL');
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.timeout) timer = setTimeout(abort, options.timeout);
    child.stdout.on('data', (chunk: Buffer) => (options.onStdout ? options.onStdout(chunk) : parts.push(chunk)));
    child.stderr.on('data', (chunk: Buffer) => { if (stderr.length < 20000) stderr += chunk.toString(); });
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
      if (options.signal?.aborted) reject(options.signal.reason as Error);
      else resolve({ code: code ?? 1, stdout: Buffer.concat(parts), stderr });
    });
  });
}

export async function ffmpeg(args: readonly string[], options: RunOptions = {}): Promise<Buffer> {
  const result = await run('ffmpeg', ['-nostdin', '-hide_banner', '-v', 'error', ...args], options);
  if (result.code !== 0) throw new ProcessError('ffmpeg', result.code, result.stderr);
  return result.stdout;
}

/** Limits how many heavy jobs run at once. More urgent ones go first. */
export class Gate {
  private free: number;
  private queue: { priority: number; start: () => void }[] = [];
  constructor(size: number) { this.free = size; }

  async run<T>(priority: number, work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (this.free > 0) this.free--;
    else {
      await new Promise<void>((resolve, reject) => {
        const entry = { priority, start: () => { signal?.removeEventListener('abort', leave); resolve(); } };
        const leave = () => {
          const at = this.queue.indexOf(entry);
          if (at >= 0) this.queue.splice(at, 1);
          reject(signal!.reason as Error);
        };
        if (signal?.aborted) return leave();
        signal?.addEventListener('abort', leave, { once: true });
        const at = this.queue.findIndex((e) => e.priority > priority);
        if (at < 0) this.queue.push(entry);
        else this.queue.splice(at, 0, entry);
      });
    }
    try {
      return await work();
    } finally {
      const next = this.queue.shift();
      if (next) next.start();
      else this.free++;
    }
  }
}
