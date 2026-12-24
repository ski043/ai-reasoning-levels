// Single finished frames for thumbnails and posters. They have their own worker, so they never wait for an export.
import { compileProject, rateValue } from '@shared/timing';
import type { Project } from '@shared/types';
import type { AppContext } from '../context';
import { newId } from '../files';
import { Pool } from '../pool';
import { outputSize } from './plan';
import { scenarioOf } from './snapshot';
import { RenderWorker } from './worker';

const IDLE = 30_000;

export class Stills {
  #worker: RenderWorker | null = null;
  #idle: NodeJS.Timeout | undefined;
  readonly #queue = new Pool(1);
  #closed = false;

  constructor(private readonly ctx: Pick<AppContext, 'dataDir' | 'media'>) {}

  render(project: Project, t: number, height: number): Promise<Buffer> {
    const scenario = scenarioOf(this.ctx, project, outputSize(project, height)), { frames } = compileProject(project);
    // The frame on screen at that time, although times are often rounded down a little.
    const n = Math.max(0, Math.min(frames - 1, Math.floor(t * rateValue(project.fps) + 0.02)));
    return this.#queue.run(async () => {
      if (this.#closed) throw new Error('The server is stopping');
      clearTimeout(this.#idle);
      if (!this.#worker?.free) this.#worker = new RenderWorker(0, () => {});
      const worker = this.#worker, id = newId('f');
      try { return Buffer.from((await worker.run(scenario, { type: 'frame', id, n }))!); } finally {
        worker.forget(id);
        this.#idle = setTimeout(() => worker.dismiss(), IDLE).unref();
      }
    });
  }

  close(): void {
    this.#closed = true;
    clearTimeout(this.#idle);
    this.#worker?.kill();
  }
}
