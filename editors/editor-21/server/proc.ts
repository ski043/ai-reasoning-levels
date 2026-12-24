// Child processes. Every one we start is tracked so that stopping the server stops them too.

import { type ChildProcess, type SpawnOptions, spawn } from 'node:child_process';

const children = new Set<ChildProcess>();

export function track<T extends ChildProcess>(child: T): T {
  children.add(child);
  const done = () => children.delete(child);
  child.once('exit', done);
  child.once('error', done);
  return child;
}

export function start(command: string, args: string[], options: SpawnOptions = {}): ChildProcess {
  return track(spawn(command, args, options));
}

export function killAll(): void {
  for (const c of children) c.kill('SIGKILL');
  children.clear();
}

export interface RunResult {
  code: number;
  stdout: Buffer;
  stderr: string;
}

/** Run a program to the end and collect what it printed. */
export function run(command: string, args: string[], timeoutMs = 0): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = start(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    child.stdout!.on('data', (d: Buffer) => out.push(d));
    child.stderr!.on('data', (d: Buffer) => {
      if (err.length < 8000) err += d.toString();
    });
    const timer = timeoutMs ? setTimeout(() => child.kill('SIGKILL'), timeoutMs) : null;
    child.once('error', reject);
    child.once('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? -1, stdout: Buffer.concat(out), stderr: err });
    });
  });
}

/** Run ffmpeg and fail loudly if it does. */
export async function ffmpeg(args: string[]): Promise<Buffer> {
  const r = await run('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', ...args]);
  if (r.code !== 0) throw new Error(`ffmpeg failed (${r.code}): ${r.stderr.trim().split('\n').slice(-4).join(' | ')}`);
  return r.stdout;
}
