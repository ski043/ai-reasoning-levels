import { fork, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { track } from '../ffmpeg.ts';
import type { MediaRecord } from '../store.ts';
import type { Project } from '../../shared/types.ts';

export type RenderJob =
  | { type: 'segment'; project: Project; media: MediaRecord[]; from: number; to: number; out: string; quality: string; threads: number }
  | { type: 'audio'; project: Project; media: MediaRecord[]; samples: number; out: string }
  | { type: 'still'; project: Project; media: MediaRecord[]; frame: number; out: string };

const workerFile = fileURLToPath(new URL('./worker.ts', import.meta.url));

export function runWorker(job: RenderJob, signal?: AbortSignal, onMessage?: (m: { frames?: number; part?: number }) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('cancelled'));
    const child: ChildProcess = track(fork(workerFile, [], { stdio: ['ignore', 'inherit', 'pipe', 'ipc'] }));
    let done = false;
    let failure = '';
    let stderr = '';
    child.stderr!.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
    const abort = () => {
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 2000).unref();
    };
    signal?.addEventListener('abort', abort, { once: true });
    child.on('message', (m: any) => {
      if (m.done) done = true;
      else if (m.error) failure = m.error;
      else onMessage?.(m);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      signal?.removeEventListener('abort', abort);
      if (done) resolve();
      else reject(new Error(failure || stderr.trim().split('\n').slice(-3).join(' | ') || `The renderer stopped (${code})`));
    });
    child.send(job);
  });
}
