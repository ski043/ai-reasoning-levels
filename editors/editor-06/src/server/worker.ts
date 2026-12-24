// Starts media-worker.ts for one task.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { track, type AudioInfo } from './ffmpeg';

export interface ImageTask { kind: 'image'; input: string; outFolder: string; maxSide: number }
/** width and height are the full upright size of the original. */
export interface ImageResult { width: number; height: number; alpha: boolean; ext: 'png' | 'jpg' }
export interface PosterTask { kind: 'poster'; input: string; output: string }
/** Writes the frames of an animated WebP as an animated PNG. */
export interface AnimationTask { kind: 'animation'; input: string; output: string }
export interface SoundTask { kind: 'sound'; input: string; audio: AudioInfo; frames: number; pcm: string; peaks: string }
export interface SoundResult { loudness: number | null; peak: number }
export type WorkerTask = ImageTask | PosterTask | AnimationTask | SoundTask;

type Result<T extends WorkerTask> = T extends ImageTask ? ImageResult : T extends SoundTask ? SoundResult : T extends AnimationTask ? { count: number } : null;
type Message = { result: unknown } | { error: string; code?: string } | { progress: number };

const script = fileURLToPath(new URL('./media-worker.js', import.meta.url));

/** Rejects when the task fails, the process dies, or it takes longer than `timeout` ms. */
export function runTask<T extends WorkerTask>(task: T, opts: { timeout: number; onProgress?: (part: number) => void }): Promise<Result<T>> {
  return new Promise((resolve, reject) => {
    const child = track(fork(script, [JSON.stringify(task)], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }));
    const timer = setTimeout(() => child.kill('SIGKILL'), opts.timeout);
    let error: NodeJS.ErrnoException = new Error('The helper process stopped unexpectedly');
    child.on('message', (m: Message) => {
      if ('progress' in m) opts.onProgress?.(m.progress);
      else if ('result' in m) resolve(m.result as Result<T>);
      else error = Object.assign(new Error(m.error), { code: m.code });
    });
    child.once('error', (e) => { error = e; });
    child.once('close', () => { clearTimeout(timer); reject(error); });
  });
}
