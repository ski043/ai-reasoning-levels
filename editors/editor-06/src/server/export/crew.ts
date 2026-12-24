// Shares a few render workers between all running exports.
import { rename } from 'node:fs/promises';
import { availableParallelism, totalmem } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { codeOf, isDiskFull, logError } from '../errors';
import { newId, syncPath } from '../files';
import type { ChunkStyle, FrameRange, Scenario } from './protocol';
import { cancelled, RenderWorker, WorkerFailure } from './worker';

export interface Chunk extends FrameRange {
  out: string;
  done: boolean;
  /** Finished pictures, for the progress. */
  frames: number;
}
export interface PictureJob {
  id: string;
  scenario: Scenario;
  style: ChunkStyle;
  chunks: Chunk[];
  signal: AbortSignal;
  /** `usual`: made without a detour, so that making it again would give the same file. */
  onDone(chunk: Chunk, usual: boolean): void;
}

/** Pictures in a chunk. */
export const picturesIn = (r: FrameRange, step: number): number => Math.ceil((r.f1 - r.f0) / step);

/** A chunk that fails is tried again, the last time without the hardware decoder. */
const TRIES = 3;
const PAUSE = 300;
/** A worker with nothing to do gives its memory back after a while. */
const IDLE = 60_000;
/** Previews and everything else on this computer go first. */
const NICE = 5;

const CORES = availableParallelism();
/** Each worker keeps its own drawing, a decoder or two and an encoder busy, and needs about 1.3 GB for all that in 4K. RENDER_WORKERS overrides the number. */
export const CREW_SIZE = Number(process.env.RENDER_WORKERS) || Math.max(1, Math.min(Math.round(CORES * 0.67), Math.floor(totalmem() / 2e9)));

interface Piece { chunk: Chunk; tries: number; software: boolean; stop: AbortController }
interface Order {
  job: PictureJob;
  /** In the order of the video, except that pieces to be tried again come first. */
  waiting: Piece[];
  active: Set<Piece>;
  /** Nothing from frame `from` on is made any more. */
  failure: { error: unknown; from: number } | null;
  finish(): void;
}

export class Crew {
  #workers: RenderWorker[] = [];
  /** Whoever was served last stands at the end. */
  #orders: Order[] = [];
  readonly #idle = new Map<RenderWorker, NodeJS.Timeout>();
  #closed = false;

  /** Makes all chunks that are not done yet. Once this has settled, no worker touches the files any more. */
  async render(job: PictureJob): Promise<void> {
    const waiting = job.chunks.filter((c) => !c.done).map((chunk) => ({ chunk, tries: 0, software: false, stop: new AbortController() }));
    if (!waiting.length) return;
    if (job.signal.aborted) throw cancelled();
    await new Promise<void>((resolve, reject) => {
      const order: Order = {
        job, waiting, active: new Set(), failure: null,
        finish: () => {
          job.signal.removeEventListener('abort', abort);
          this.#orders = this.#orders.filter((o) => o !== order);
          for (const w of this.#workers) w.forget(job.id);
          if (order.failure) reject(order.failure.error); else resolve();
        },
      };
      const abort = () => this.#giveUp(order, cancelled(), -1);
      job.signal.addEventListener('abort', abort, { once: true });
      this.#orders.push(order);
      this.#fill();
    });
  }

  /** Nobody starts again after this. */
  close(): void {
    this.#closed = true;
    for (const t of this.#idle.values()) clearTimeout(t);
    for (const w of this.#workers) w.kill();
  }

  /** Every free worker gets a chunk of the export that has the fewest workers right now. */
  #fill(): void {
    while (!this.#closed) {
      const open = this.#orders.filter((o) => o.waiting.length);
      if (!open.length) return;
      const worker = this.#freeWorker();
      if (!worker) return;
      const order = open.reduce((a, b) => (b.active.size < a.active.size ? b : a));
      this.#orders = [...this.#orders.filter((o) => o !== order), order];
      void this.#serve(worker, order, order.waiting.shift()!);
    }
  }

  async #serve(worker: RenderWorker, order: Order, piece: Piece): Promise<void> {
    const { job } = order, { chunk, software } = piece, { f0, f1 } = chunk, temp = `${chunk.out}.${newId('')}.tmp`;
    order.active.add(piece);
    try {
      const task = { ...job.style, f0, f1, out: temp, threads: this.#threads(), software };
      await worker.run(job.scenario, { type: 'chunk', id: job.id, task }, { signal: piece.stop.signal, onFrames: (n) => { chunk.frames = n; } });
      // The disk can take its time while the worker goes on with the next one.
      this.#rest(worker);
      this.#fill();
      await syncPath(temp);
      await rename(temp, chunk.out);
      chunk.done = true;
      chunk.frames = picturesIn(chunk, job.style.step);
      job.onDone(chunk, !software);
    } catch (e) {
      if (!piece.stop.signal.aborted) await this.#tryAgain(order, piece, e);
    } finally {
      order.active.delete(piece);
      if (!order.active.size && !order.waiting.length) order.finish();
      this.#rest(worker);
      this.#fill();
    }
  }

  async #tryAgain(order: Order, piece: Piece, e: unknown): Promise<void> {
    const { code, message } = e instanceof WorkerFailure ? e.error : { code: codeOf(e) }, { f0, f1 } = piece.chunk;
    logError(`export ${order.job.id}, frames ${f0} to ${f1}`, e);
    // The same file will be just as unreadable the next time, unless only the hardware decoder has trouble with it.
    // People should hear of the first place that is broken, so what lies before it is still made.
    if (message && piece.software) { this.#giveUp(order, e, f0); return; }
    if (++piece.tries >= TRIES || isDiskFull({ code })) { this.#giveUp(order, e, message ? f0 : 0); return; }
    piece.software ||= piece.tries === TRIES - 1 || code === 'HARDWARE' || !!message;
    await sleep(PAUSE * piece.tries, undefined, { signal: piece.stop.signal }).catch(() => {});
    if (!piece.stop.signal.aborted) order.waiting.unshift(piece);
  }

  /** Stops everything from frame `from` on. */
  #giveUp(order: Order, error: unknown, from: number): void {
    if (order.failure && order.failure.from <= from) return;
    order.failure = { error, from };
    order.waiting = order.waiting.filter((p) => p.chunk.f0 < from);
    for (const p of order.active) if (p.chunk.f0 >= from) p.stop.abort();
    if (!order.active.size && !order.waiting.length) order.finish();
  }

  /** Towards the end, when fewer chunks than workers are left, each encoder may use more cores. */
  #threads(): number {
    const busy = this.#orders.reduce((sum, o) => sum + o.active.size + o.waiting.length, 0);
    return Math.max(2, Math.min(6, Math.floor(CORES / Math.min(CREW_SIZE, busy))));
  }

  #freeWorker(): RenderWorker | null {
    const free = this.#workers.find((w) => w.free);
    if (free) { clearTimeout(this.#idle.get(free)); this.#idle.delete(free); return free; }
    if (this.#workers.length >= CREW_SIZE) return null;
    const worker: RenderWorker = new RenderWorker(NICE, () => {
      clearTimeout(this.#idle.get(worker));
      this.#idle.delete(worker);
      this.#workers = this.#workers.filter((w) => w !== worker);
    });
    this.#workers.push(worker);
    return worker;
  }

  #rest(worker: RenderWorker): void {
    if (!worker.free || this.#closed || this.#idle.has(worker)) return;
    this.#idle.set(worker, setTimeout(() => worker.dismiss(), IDLE).unref());
  }
}
