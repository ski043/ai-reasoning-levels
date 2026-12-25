// Every ffmpeg/ffprobe child goes through here so that shutdown can stop them all.
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import path from 'node:path';

const children = new Set<ChildProcess>();

export function spawnTracked(cmd: string, args: string[], options: SpawnOptions = {}): ChildProcess {
  const child = spawn(cmd, args, options);
  children.add(child);
  const done = () => children.delete(child);
  child.once('exit', done);
  child.once('error', done);
  return child;
}

export function killAllChildren(): void {
  for (const c of children) c.kill('SIGKILL');
  children.clear();
}
process.on('exit', killAllChildren);

/**
 * A server that was killed leaves its encoders running, writing into files nobody will read.
 * Stops the orphaned ones that work inside this data folder. Only call while holding its lock.
 */
export function killOrphans(dataDir: string): void {
  let list = '';
  try {
    list = execFileSync('ps', ['-axww', '-o', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 10_000 });
  } catch {
    return; // no ps: the orphans end by themselves when their work is done
  }
  for (const line of list.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+1\s+(.*)$/);
    if (!m || !/^(\S*\/)?ff(mpeg|probe) /.test(m[2]) || !m[2].includes(dataDir + path.sep)) continue;
    try {
      process.kill(Number(m[1]), 'SIGKILL');
    } catch {
      /* already gone, or not ours to stop */
    }
  }
}

export const FF_QUIET = ['-hide_banner', '-loglevel', 'error', '-nostdin'];

export interface RunResult {
  code: number;
  stdout: Buffer;
  stderr: string;
}

export function run(cmd: string, args: string[], opts: { signal?: AbortSignal; timeoutMs?: number; onStderr?: (s: string) => void; maxStdout?: number } = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawnTracked(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let outBytes = 0;
    let err = '';
    const max = opts.maxStdout ?? 64 * 1024 * 1024;
    child.stdout!.on('data', (d: Buffer) => {
      outBytes += d.length;
      if (outBytes > max) child.kill('SIGKILL');
      else out.push(d);
    });
    child.stderr!.on('data', (d: Buffer) => {
      const s = d.toString();
      opts.onStderr?.(s);
      err = (err + s).slice(-20000);
    });
    const abort = () => child.kill('SIGKILL');
    opts.signal?.addEventListener('abort', abort, { once: true });
    const timer = opts.timeoutMs ? setTimeout(abort, opts.timeoutMs) : null;
    child.on('error', reject);
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', abort);
      if (opts.signal?.aborted) reject(new Error('aborted'));
      else resolve({ code: code ?? -1, stdout: Buffer.concat(out), stderr: err });
    });
  });
}

/** run ffmpeg and throw with its message when it fails */
export async function ffmpeg(args: string[], opts: Parameters<typeof run>[2] = {}): Promise<RunResult> {
  const r = await run('ffmpeg', [...FF_QUIET, ...args], opts);
  if (r.code !== 0) throw new Error(`ffmpeg failed (${r.code}): ${r.stderr.trim().split('\n').slice(-4).join(' | ')}`);
  return r;
}
