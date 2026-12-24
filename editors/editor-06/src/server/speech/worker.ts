// The server's end of the speech worker process. It keeps the model in memory, so it is used again for the next file.
import { fork, type ChildProcess } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { fileURLToPath } from 'node:url';
import { track } from '../ffmpeg';
import type { FromSpeechWorker, SpeechJob } from './protocol';

/** Half a minute of sound takes a few seconds. A worker that says nothing for this many ticks hangs. Ticks instead of a clock, because a laptop may sleep in between. */
const TICK = 5000, SILENT_TICKS = 60;

export class SpeechWorker {
  readonly #child: ChildProcess;
  #gone = false;

  constructor() {
    const script = fileURLToPath(new URL('./speech-worker.js', import.meta.url));
    this.#child = track(fork(script, { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }));
    // Previews and exports go first, also while the worker is still loading.
    if (this.#child.pid) try { setPriority(this.#child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed here */ }
    const gone = () => { this.#gone = true; };
    this.#child.once('error', gone);
    this.#child.once('exit', gone);
  }

  get usable(): boolean { return !this.#gone && this.#child.connected; }

  /** Resolves when the whole file has been heard. When the signal fires, or `hear` throws, the worker is ended with its work. */
  async run(job: SpeechJob, signal: AbortSignal, hear: (m: Extract<FromSpeechWorker, { type: 'language' | 'heard' }>) => void): Promise<void> {
    signal.throwIfAborted();
    const child = this.#child;
    let silent = 0;
    const watch = setInterval(() => { if (++silent > SILENT_TICKS) this.kill(); }, TICK);
    const stop = new AbortController();
    try {
      await new Promise<void>((resolve, reject) => {
        const once = { signal: stop.signal };
        const fail = (e: unknown) => { this.kill(); reject(e); };
        signal.addEventListener('abort', () => fail(signal.reason), once);
        const onMessage = (m: FromSpeechWorker) => {
          silent = 0;
          if (m.type === 'done') resolve();
          else if (m.type === 'failed') reject(new Error(m.detail));
          else try { hear(m); } catch (e) { fail(e); }
        };
        const onExit = (code: number | null, signalName: string | null) => reject(new Error(`The speech worker ended unexpectedly (${signalName ?? code})`));
        child.on('message', onMessage).once('exit', onExit).once('error', reject);
        stop.signal.addEventListener('abort', () => { child.off('message', onMessage).off('exit', onExit).off('error', reject); });
        child.send(job, (e) => { if (e) reject(e); });
      });
    } finally {
      clearInterval(watch);
      stop.abort();
    }
  }

  kill(): void { this.#gone = true; this.#child.kill('SIGKILL'); }
}
