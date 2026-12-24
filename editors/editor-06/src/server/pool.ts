const aborted = () => new DOMException('Not needed any more', 'AbortError');

/** Runs at most `limit` jobs at once, in the order they were asked for; `first` jobs go before the others. */
export class Pool {
  private active = 0;
  private queue: { start: () => void; first: boolean; key?: string }[] = [];
  constructor(private readonly limit: number) {}

  async run<T>(job: () => Promise<T>, opts: { first?: boolean; signal?: AbortSignal; key?: string } = {}): Promise<T> {
    await this.enter(opts.first ?? false, opts.signal, opts.key);
    try { return await job(); } finally {
      this.active--;
      this.next();
    }
  }

  /** Moves a waiting job to the front. */
  hurry(key: string) {
    const at = this.queue.findIndex((q) => q.key === key);
    if (at > 0) this.queue.unshift(...this.queue.splice(at, 1));
  }

  private enter(first: boolean, signal?: AbortSignal, key?: string): Promise<void> {
    if (signal?.aborted) return Promise.reject(aborted());
    if (this.active < this.limit) { this.active++; return Promise.resolve(); }
    return new Promise((resolve, reject) => {
      const giveUp = () => { this.queue = this.queue.filter((q) => q !== entry); reject(aborted()); };
      const entry = { first, key, start: () => { signal?.removeEventListener('abort', giveUp); this.active++; resolve(); } };
      signal?.addEventListener('abort', giveUp, { once: true });
      const at = first ? this.queue.findIndex((q) => !q.first) : -1;
      if (at < 0) this.queue.push(entry); else this.queue.splice(at, 0, entry);
    });
  }

  private next() {
    if (this.active < this.limit) this.queue.shift()?.start();
  }
}

/** Lets everybody who asks for the same thing wait for one job. The job's signal fires once nobody waits any more. */
export class Shared<T> {
  private jobs = new Map<string, { promise: Promise<T>; waiting: number; stop: AbortController }>();

  get(key: string, signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (signal?.aborted) return Promise.reject(aborted());
    let job = this.jobs.get(key);
    if (!job) {
      const stop = new AbortController();
      const promise = work(stop.signal).finally(() => { if (this.jobs.get(key) === created) this.jobs.delete(key); });
      const created = { promise, waiting: 0, stop };
      promise.catch(() => {});
      this.jobs.set(key, created);
      job = created;
    }
    const joined = job;
    joined.waiting++;
    return new Promise<T>((resolve, reject) => {
      const leave = () => {
        if (--joined.waiting === 0) {
          // Whoever asks next must start afresh instead of joining a job that is being dropped.
          if (this.jobs.get(key) === joined) this.jobs.delete(key);
          joined.stop.abort();
        }
        reject(aborted());
      };
      signal?.addEventListener('abort', leave, { once: true });
      joined.promise.then(resolve, reject).finally(() => signal?.removeEventListener('abort', leave));
    });
  }
}
