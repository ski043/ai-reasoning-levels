// The server's end of one render worker process. A worker does one thing at a time and is used again and again.
import type { ChildProcess } from 'node:child_process';
import { killHelper, startHelper } from './helpers';
import type { FromWorker, Scenario, ToWorker, WorkerError } from './protocol';

/** A worker that says nothing for this many ticks hangs. Ticks instead of a clock, because a laptop may sleep in between. */
const TICK = 5000, SILENT_TICKS = 36;
/** How long a worker may take to stop what it is doing. */
const STOP_GRACE = 2000;

export class WorkerFailure extends Error {
  constructor(readonly error: WorkerError) { super(error.detail); }
}
export const cancelled = () => new DOMException('The export was stopped', 'AbortError');

type Order = Extract<ToWorker, { type: 'chunk' | 'frame' }>;
interface Job { resolve(png: Uint8Array | undefined): void; reject(e: Error): void; onFrames?: (frames: number) => void }

export class RenderWorker {
  readonly #child: ChildProcess;
  readonly #opened = new Set<string>();
  #job: Job | null = null;
  #silent = 0;
  #gone = false;

  /** `nice`: how far this worker stands back behind other programs. */
  constructor(nice: number, onGone: () => void) {
    this.#child = startHelper('render-worker', [String(nice)]);
    this.#child.on('message', (m: FromWorker) => this.#hear(m));
    let problem = 'The render process ended unexpectedly';
    this.#child.once('error', (e) => { problem = e.message; });
    const end = (code: number | null, signal: string | null) => {
      if (this.#gone) return;
      this.#gone = true;
      // Decoders and encoders of a worker that crashed.
      this.kill();
      this.#settle((job) => job.reject(new WorkerFailure({ detail: `${problem} (${signal ?? code})` })));
      onGone();
    };
    this.#child.once('exit', end);
    this.#child.once('error', () => end(null, null));
  }

  /** Has nothing to do and can be used. */
  get free(): boolean { return !this.#job && this.#child.connected && !this.#gone; }

  /** Rejects with a WorkerFailure when it does not work, or an AbortError after `signal`. */
  async run(scenario: Scenario, order: Order, opts: { signal?: AbortSignal; onFrames?: (frames: number) => void } = {}): Promise<Uint8Array | undefined> {
    const { signal } = opts;
    if (signal?.aborted) throw cancelled();
    if (!this.#opened.has(order.id)) {
      this.#opened.add(order.id);
      this.#send({ type: 'open', id: order.id, scenario });
    }
    const result = new Promise<Uint8Array | undefined>((resolve, reject) => { this.#job = { resolve, reject, onFrames: opts.onFrames }; });
    let late: NodeJS.Timeout | undefined;
    const stop = () => { this.#send({ type: 'stop' }); late = setTimeout(() => this.kill(), STOP_GRACE); };
    signal?.addEventListener('abort', stop, { once: true });
    this.#silent = 0;
    const watch = setInterval(() => { if (++this.#silent > SILENT_TICKS) this.kill(); }, TICK);
    this.#send(order);
    try { return await result; } catch (e) { throw signal?.aborted ? cancelled() : e; } finally {
      clearInterval(watch);
      clearTimeout(late);
      signal?.removeEventListener('abort', stop);
    }
  }

  /** The scenario is not needed any more. */
  forget(id: string): void { if (this.#opened.delete(id)) this.#send({ type: 'close', id }); }

  /** Ends the worker and everything it has started, now. */
  kill(): void { killHelper(this.#child); }
  /** A worker with nothing to do ends by itself. */
  dismiss(): void { if (this.#child.connected) this.#child.disconnect(); }

  // A worker that has just died cannot be told anything; its end is handled above.
  #send(m: ToWorker): void { if (this.#child.connected) this.#child.send(m, () => {}); }

  #hear(m: FromWorker): void {
    this.#silent = 0;
    switch (m.type) {
      case 'progress': this.#job?.onFrames?.(m.frames); break;
      case 'done': this.#settle((job) => job.resolve(m.png)); break;
      case 'stopped': this.#settle((job) => job.reject(cancelled())); break;
      case 'failed': this.#settle((job) => job.reject(new WorkerFailure(m.error)));
    }
  }

  #settle(how: (job: Job) => void): void {
    const job = this.#job;
    this.#job = null;
    if (job) how(job);
  }
}
