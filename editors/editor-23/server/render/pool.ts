// A small pool of export worker threads. It also remembers every ffmpeg a worker started,
// so nothing survives a cancel, a crashed worker or the end of the process.
import { Worker } from 'node:worker_threads';
import type { AudioTask } from './audio.ts';
import type { SegmentTask } from './segment.ts';

export type Task = ({ kind: 'segment' } & SegmentTask) | ({ kind: 'audio' } & AudioTask);
export type ToWorker = { type: 'run'; task: Task } | { type: 'abort' };
export type FromWorker =
  | { type: 'progress'; value: number }
  | { type: 'spawn'; pid: number }
  | { type: 'exit'; pid: number }
  | { type: 'done' }
  | { type: 'failed'; message: string };

export interface RunOptions {
  signal: AbortSignal;
  /** lower runs first */
  priority: number;
  /** workers are shared evenly between the groups that are waiting, one group per export */
  group?: string;
  /** how much memory the task needs, in units of the pool's capacity */
  weight?: number;
  onProgress: (value: number) => void;
}

interface Pending extends RunOptions {
  task: Task;
  resolve: () => void;
  reject: (e: Error) => void;
}

interface Member {
  worker: Worker;
  job: Pending | null;
  pids: Set<number>;
  idle: NodeJS.Timeout | null;
  kill: NodeJS.Timeout | null;
}

const live = new Set<Member>();
function killProcesses(m: Member): void {
  for (const pid of m.pids) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
  m.pids.clear();
}
process.on('exit', () => {
  for (const m of live) killProcesses(m);
});

export class WorkerPool {
  readonly size: number;
  /** total weight that may run at once; a single heavier task still runs, alone */
  private capacity: number;
  private members: Member[] = [];
  private queue: Pending[] = [];
  private closed = false;

  constructor(size: number, capacity = Infinity) {
    this.size = size;
    this.capacity = capacity;
  }

  run(task: Task, options: RunOptions): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.closed || options.signal.aborted) return reject(new Error('aborted'));
      const onAbort = () => this.abort(pending);
      // the listener goes with the task: a signal shared by thousands must not collect them
      const settled = () => options.signal.removeEventListener('abort', onAbort);
      const pending: Pending = {
        ...options, task,
        resolve: () => { settled(); resolve(); },
        reject: (e) => { settled(); reject(e); },
      };
      this.queue.push(pending);
      options.signal.addEventListener('abort', onAbort, { once: true });
      this.dispatch();
    });
  }

  /** the waiting task whose group has the fewest workers; among equals the lowest priority */
  private next(): number {
    const busy = new Map<string | undefined, number>();
    for (const m of this.members) if (m.job) busy.set(m.job.group, (busy.get(m.job.group) ?? 0) + 1);
    let best = 0;
    for (let i = 1; i < this.queue.length; i++) {
      const a = this.queue[i], b = this.queue[best];
      const fewer = (busy.get(a.group) ?? 0) - (busy.get(b.group) ?? 0);
      if (fewer < 0 || (fewer === 0 && a.priority < b.priority)) best = i;
    }
    return best;
  }

  private abort(pending: Pending): void {
    const queued = this.queue.indexOf(pending);
    if (queued >= 0) {
      this.queue.splice(queued, 1);
      pending.reject(new Error('aborted'));
      return;
    }
    const m = this.members.find((x) => x.job === pending);
    if (!m) return;
    m.worker.postMessage({ type: 'abort' } satisfies ToWorker);
    // a worker that does not answer is stopped by force
    m.kill = setTimeout(() => this.drop(m, 'aborted'), 4000);
  }

  private dispatch(): void {
    while (this.queue.length && !this.closed) {
      let m = this.members.find((x) => !x.job);
      if (!m && this.members.length >= this.size) return;
      const at = this.next();
      let load = 0;
      for (const x of this.members) if (x.job) load += x.job.weight ?? 1;
      if (load > 0 && load + (this.queue[at].weight ?? 1) > this.capacity) return;
      m ??= this.spawn();
      const [pending] = this.queue.splice(at, 1);
      if (m.idle) clearTimeout(m.idle);
      m.idle = null;
      m.job = pending;
      m.worker.postMessage({ type: 'run', task: pending.task } satisfies ToWorker);
    }
  }

  private spawn(): Member {
    const worker = new Worker(new URL('./worker.ts', import.meta.url));
    const m: Member = { worker, job: null, pids: new Set(), idle: null, kill: null };
    worker.on('message', (message: FromWorker) => {
      if (message.type === 'spawn') m.pids.add(message.pid);
      else if (message.type === 'exit') m.pids.delete(message.pid);
      else if (message.type === 'progress') m.job?.onProgress(message.value);
      else this.settle(m, message.type === 'done' ? null : message.message);
    });
    worker.on('error', (e: Error) => this.drop(m, `The render worker crashed: ${e.message}`));
    worker.on('exit', () => this.drop(m, 'The render worker stopped unexpectedly.'));
    this.members.push(m);
    live.add(m);
    return m;
  }

  private settle(m: Member, failure: string | null): void {
    const job = m.job;
    m.job = null;
    if (m.kill) clearTimeout(m.kill);
    m.kill = null;
    if (job) {
      if (job.signal.aborted) job.reject(new Error('aborted'));
      else if (failure) job.reject(new Error(failure));
      else job.resolve();
    }
    // give memory back when there has been nothing to do for a while
    m.idle = setTimeout(() => this.drop(m, 'idle'), 30_000);
    m.idle.unref();
    this.dispatch();
  }

  private drop(m: Member, reason: string): void {
    const at = this.members.indexOf(m);
    if (at < 0) return;
    this.members.splice(at, 1);
    live.delete(m);
    if (m.idle) clearTimeout(m.idle);
    if (m.kill) clearTimeout(m.kill);
    killProcesses(m);
    void m.worker.terminate();
    const job = m.job;
    m.job = null;
    if (job) job.reject(new Error(job.signal.aborted ? 'aborted' : reason));
    this.dispatch();
  }

  async destroy(): Promise<void> {
    this.closed = true;
    for (const p of this.queue.splice(0)) p.reject(new Error('aborted'));
    const members = this.members.splice(0);
    await Promise.all(
      members.map(async (m) => {
        live.delete(m);
        if (m.idle) clearTimeout(m.idle);
        if (m.kill) clearTimeout(m.kill);
        killProcesses(m);
        const job = m.job;
        m.job = null;
        job?.reject(new Error('aborted'));
        await m.worker.terminate();
      }),
    );
  }
}
