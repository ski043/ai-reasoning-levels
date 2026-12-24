import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';

const children = new Set<ChildProcess>();

/** Every process we start is tracked so that it can be stopped with the server. */
export function track<T extends ChildProcess>(child: T): T {
  children.add(child);
  child.once('exit', () => children.delete(child));
  child.once('error', () => children.delete(child));
  return child;
}

export function killChildren(signal: NodeJS.Signals = 'SIGKILL'): void {
  for (const c of children) c.kill(signal);
}

export function spawnTracked(cmd: string, args: string[], options: SpawnOptions = {}): ChildProcess {
  return track(spawn(cmd, args, options));
}

export interface RunResult { code: number; stdout: string; stderr: string }

export function run(cmd: string, args: string[], opts: { onStdout?: (chunk: string) => void; maxOutput?: number } = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawnTracked(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let outSize = 0;
    let err = '';
    child.stdout!.on('data', (d: Buffer) => {
      if (opts.onStdout) opts.onStdout(d.toString());
      else if (outSize < (opts.maxOutput ?? 256e6)) { out.push(d); outSize += d.length; }
    });
    child.stderr!.on('data', (d: Buffer) => {
      err = (err + d.toString()).slice(-8000);
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? -1, stdout: Buffer.concat(out).toString(), stderr: err }));
  });
}

/** Run ffmpeg and fail with its own message if it fails. Reports 0..1 when a duration is given. */
export async function ffmpeg(args: string[], progress?: { duration: number; onProgress: (p: number) => void }): Promise<void> {
  const base = ['-hide_banner', '-nostdin', '-v', 'error', '-y'];
  let result: RunResult;
  if (progress && progress.duration > 0) {
    result = await run('ffmpeg', [...base, '-progress', 'pipe:1', ...args], {
      onStdout: (chunk) => {
        const m = [...chunk.matchAll(/out_time_us=(\d+)/g)].pop();
        if (m) progress.onProgress(Math.min(1, Number(m[1]) / 1e6 / progress.duration));
      },
    });
  } else result = await run('ffmpeg', [...base, ...args]);
  if (result.code !== 0) throw new Error(`ffmpeg failed: ${result.stderr.trim().split('\n').slice(-4).join(' | ')}`);
}
