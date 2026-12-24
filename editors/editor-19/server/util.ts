import { spawn, type ChildProcess } from 'node:child_process';
import { open, rename, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

const children = new Set<ChildProcess>();

export function track(child: ChildProcess) {
  children.add(child);
  child.on('close', () => children.delete(child));
  return child;
}

export function killChildren() {
  for (const c of children) c.kill('SIGKILL');
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function run(cmd: string, args: string[], opts: { onStdout?: (s: string) => void; signal?: AbortSignal; keep?: boolean } = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = track(spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }));
    let stdout = '';
    let stderr = '';
    child.stdout!.setEncoding('utf8').on('data', (d: string) => {
      opts.onStdout?.(d);
      if (opts.keep !== false) stdout += d;
    });
    child.stderr!.setEncoding('utf8').on('data', (d: string) => {
      stderr = (stderr + d).slice(-4000);
    });
    opts.signal?.addEventListener('abort', () => child.kill('SIGKILL'));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

/** Common safety flags: never let a media file pull in other files or the network. */
export const SAFE = ['-hide_banner', '-nostdin', '-protocol_whitelist', 'file,pipe'];

export async function ffmpeg(args: string[], opts: { signal?: AbortSignal; onTime?: (seconds: number) => void } = {}): Promise<void> {
  const progress = opts.onTime ? ['-progress', 'pipe:1', '-nostats'] : [];
  const r = await run('ffmpeg', ['-v', 'error', '-y', ...progress, ...args], {
    signal: opts.signal,
    keep: false,
    onStdout: (d) => {
      const m = d.match(/out_time_us=(\d+)/g);
      if (m) opts.onTime?.(Number(m[m.length - 1].split('=')[1]) / 1e6);
    },
  });
  if (r.code !== 0) throw new Error(r.stderr.trim().split('\n').slice(-3).join(' ') || 'ffmpeg failed');
}

/** Makes a finished file durable and moves it into place in one step. */
export async function commit(tmp: string, final: string): Promise<void> {
  const h = await open(tmp, 'r+');
  try {
    await h.sync();
  } finally {
    await h.close();
  }
  await rename(tmp, final);
  const dir = await open(dirname(final), 'r');
  try {
    await dir.sync();
  } catch {
    // Not every filesystem can sync a directory.
  } finally {
    await dir.close();
  }
}

export const exists = (path: string) => stat(path).then(() => true, () => false);

export class Pool {
  private free: number;
  private waiting: (() => void)[] = [];
  constructor(size: number) {
    this.free = size;
  }
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.free > 0) this.free--;
    else await new Promise<void>((r) => this.waiting.push(r));
    try {
      return await fn();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.free++;
    }
  }
}
