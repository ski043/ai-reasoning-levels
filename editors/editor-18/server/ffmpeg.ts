import { spawn, type ChildProcess } from 'node:child_process';

export const children = new Set<ChildProcess>();
export function killChildren(): void { for (const c of children) c.kill('SIGKILL'); }

export function track<T extends ChildProcess>(c: T): T {
  children.add(c);
  c.on('close', () => children.delete(c));
  c.on('error', () => children.delete(c));
  return c;
}

/** Runs a program and returns its standard output; rejects with the end of stderr. */
export function run(cmd: string, args: string[], onStdout?: (s: string) => void, timeoutMs = 0): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = track(spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }));
    let out = '', err = '';
    const timer = timeoutMs ? setTimeout(() => p.kill('SIGKILL'), timeoutMs) : null;
    p.stdout!.setEncoding('utf8');
    p.stderr!.setEncoding('utf8');
    p.stdout!.on('data', (d: string) => { if (onStdout) onStdout(d); else out += d; });
    p.stderr!.on('data', (d: string) => { err = (err + d).slice(-4000); });
    p.on('error', reject);
    p.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`${cmd} failed (${code}): ${err.trim().split('\n').slice(-4).join(' | ')}`));
    });
  });
}

export const ffmpeg = (args: string[], onStdout?: (s: string) => void, timeoutMs = 0) =>
  run('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-y', ...args], onStdout, timeoutMs);
