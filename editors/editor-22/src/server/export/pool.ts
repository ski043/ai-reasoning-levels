// A small pool of render workers, shared fairly between exports.
import { Worker } from 'node:worker_threads';
import type { Reply, Task } from './worker.ts';

interface Pending {
  job: string;
  task: Task;
  urgent: boolean;
  onProgress?: (frames: number) => void;
  resolve: () => void;
  reject: (err: Error) => void;
}

interface Slot {
  worker: Worker;
  current: Pending | null;
}

export class WorkerPool {
  private slots: Slot[] = [];
  private queue: Pending[] = [];
  private size: number;
  private script: URL;
  private closed = false;

  constructor(script: URL, size: number) {
    this.script = script;
    this.size = size;
  }

  run(job: string, task: Task, onProgress?: (frames: number) => void, urgent = false): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new Error('server is stopping'));
      this.queue.push({ job, task, urgent, onProgress, resolve, reject });
      this.pump();
    });
  }

  /** Drops waiting tasks of a job and stops the running ones. */
  abort(job: string): void {
    this.queue = this.queue.filter((p) => {
      if (p.job !== job) return true;
      p.reject(new Error('aborted'));
      return false;
    });
    for (const s of this.slots) {
      if (s.current?.job === job) s.worker.postMessage({ type: 'abort', id: s.current.task.id });
    }
  }

  private spawn(): Slot {
    const slot: Slot = { worker: new Worker(this.script), current: null };
    slot.worker.on('message', (msg: Reply) => {
      const p = slot.current;
      if (!p || p.task.id !== msg.id) return;
      if (msg.type === 'progress') p.onProgress?.(msg.frames);
      else {
        slot.current = null;
        if (msg.type === 'done') p.resolve();
        else p.reject(new Error(msg.message));
        this.pump();
      }
    });
    const died = (err?: Error) => {
      const i = this.slots.indexOf(slot);
      if (i >= 0) this.slots.splice(i, 1);
      slot.current?.reject(new Error(`render worker stopped${err ? `: ${err.message}` : ''}`));
      slot.current = null;
      if (!this.closed) this.pump();
    };
    slot.worker.on('error', died);
    slot.worker.on('exit', () => died());
    this.slots.push(slot);
    return slot;
  }

  /** The next task: urgent ones first, then the job with the fewest running. */
  private take(): Pending | undefined {
    if (!this.queue.length) return undefined;
    const running = new Map<string, number>();
    for (const s of this.slots) if (s.current) running.set(s.current.job, (running.get(s.current.job) ?? 0) + 1);
    let best = 0;
    let bestScore = Infinity;
    this.queue.forEach((p, i) => {
      const score = (p.urgent ? -1000 : 0) + (running.get(p.job) ?? 0);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    return this.queue.splice(best, 1)[0];
  }

  private pump(): void {
    while (this.queue.length && !this.closed) {
      let slot = this.slots.find((s) => !s.current);
      if (!slot && this.slots.length < this.size) slot = this.spawn();
      if (!slot) return;
      const next = this.take()!;
      slot.current = next;
      slot.worker.postMessage(next.task);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const p of this.queue) p.reject(new Error('server is stopping'));
    this.queue = [];
    for (const s of this.slots) if (s.current) s.worker.postMessage({ type: 'abort', id: s.current.task.id });
    // Give workers a moment to stop their ffmpeg processes.
    const started = Date.now();
    while (this.slots.some((s) => s.current) && Date.now() - started < 1500) await new Promise((r) => setTimeout(r, 50));
    await Promise.all(this.slots.map((s) => s.worker.terminate()));
  }
}
