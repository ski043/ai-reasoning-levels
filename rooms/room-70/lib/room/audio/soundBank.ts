import { CATALOGUE, type SoundName } from "./catalogue";
import { renderSteps, type Recording, type RenderJob } from "./render";

const SLICE_MS = 5; // longest stretch of rendering on the main thread, if there is no worker

interface QueuedJob extends RenderJob {
  done: (recording: Recording) => void;
}

/**
 * Renders every sound once, when it is first wanted or when there is time, and keeps the result.
 * The work is done in a worker. Where workers are not allowed (some sandboxed frames), it falls back to
 * small slices on the main thread.
 */
export class SoundBank {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly pending = new Map<string, Promise<AudioBuffer>>();
  private readonly queue: QueuedJob[] = [];
  private active: QueuedJob | null = null;
  private worker: Worker | null = null;
  private workerFailed = false;
  private disposed = false;

  constructor(private readonly rate: number) {}

  /** A finished take, or undefined while it is still being made. */
  get(name: SoundName, take = 0) {
    return this.buffers.get(`${name}/${take}`);
  }

  /** Urgent requests overtake all others. */
  load(name: SoundName, take = 0, urgent = false): Promise<AudioBuffer> {
    const key = `${name}/${take}`;
    const ready = this.buffers.get(key);
    if (ready) return Promise.resolve(ready);
    if (urgent) this.promote(name, take);
    let promise = this.pending.get(key);
    if (!promise) {
      promise = new Promise<Recording>((done) => {
        const job = { name, take, rate: this.rate, done };
        if (urgent) this.queue.unshift(job);
        else this.queue.push(job);
        this.startNext();
      }).then((recording) => {
        const buffer = toAudioBuffer(recording);
        this.buffers.set(key, buffer);
        this.pending.delete(key);
        return buffer;
      });
      this.pending.set(key, promise);
    }
    return promise;
  }

  /** Loads all takes of the given sounds. */
  loadAll(names: readonly SoundName[]) {
    return Promise.all(names.flatMap((name) => Array.from({ length: CATALOGUE[name].takes ?? 1 }, (_, take) => this.load(name, take))));
  }

  get bytes() {
    let sum = 0;
    for (const buffer of this.buffers.values()) sum += buffer.length * buffer.numberOfChannels * 4;
    return sum;
  }

  dispose() {
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
    this.queue.length = 0;
    this.buffers.clear();
  }

  private promote(name: SoundName, take: number) {
    const index = this.queue.findIndex((job) => job.name === name && job.take === take);
    if (index > 0) this.queue.unshift(...this.queue.splice(index, 1));
  }

  private startNext() {
    if (this.active || this.disposed) return;
    const job = this.queue.shift();
    if (!job) return;
    this.active = job;
    const worker = this.openWorker();
    if (worker) worker.postMessage({ name: job.name, take: job.take, rate: job.rate } satisfies RenderJob);
    else this.renderInSlices(job);
  }

  private finish(recording: Recording) {
    const job = this.active;
    this.active = null;
    if (this.disposed || !job) return;
    job.done(recording);
    this.startNext();
  }

  private openWorker() {
    if (this.worker || this.workerFailed || typeof Worker === "undefined") return this.worker;
    try {
      this.worker = new Worker(new URL("./render.worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = (event: MessageEvent<Recording>) => this.finish(event.data);
      this.worker.onerror = (event) => {
        event.preventDefault();
        this.workerFailed = true;
        this.worker?.terminate();
        this.worker = null;
        if (this.active) this.renderInSlices(this.active);
      };
    } catch {
      this.workerFailed = true;
    }
    return this.worker;
  }

  private renderInSlices(job: QueuedJob) {
    const steps = renderSteps(job);
    const slice = () => {
      if (this.disposed) return;
      const until = performance.now() + SLICE_MS;
      for (;;) {
        const step = steps.next();
        if (step.done) return this.finish(step.value);
        if (performance.now() >= until) break;
      }
      setTimeout(slice, 8);
    };
    setTimeout(slice, 0);
  }
}

function toAudioBuffer({ channels, rate }: Recording) {
  const buffer = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate: rate });
  channels.forEach((samples, i) => buffer.copyToChannel(samples, i));
  return buffer;
}
