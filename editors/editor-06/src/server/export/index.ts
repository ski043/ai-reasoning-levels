// The export queue. Jobs and what they need live in the database, so a server that was killed goes on where it stopped.
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { StatementSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Subtitle } from '@shared/subtitles';
import { compileProject } from '@shared/timing';
import type { ExportJob, ExportOptions, Project } from '@shared/types';
import type { AppContext, ExportManager } from '../context';
import { transaction } from '../db';
import { HttpError, logError } from '../errors';
import { newId } from '../files';
import { captionsIn, chaptersIn } from './about';
import { Crew } from './crew';
import { chunksOf, frameRange, outputSize, secondsOf, stepOf } from './plan';
import { explain, exportFile, exportFolder, Production } from './production';
import type { FrameRange } from './protocol';
import { packSnapshot, scenarioOf, unpackSnapshot, type Snapshot } from './snapshot';
import { SpareChunks } from './spare';
import { Stills } from './still';

/** More exports than this wait for their turn. */
const RUNNING = 8;
/** How often progress is saved and told. */
const TICK = 250;
/** Progress of a file that is as good as finished. */
const ALMOST = 0.99;
const STOP_GRACE = 800;
const SAVE_AGAIN = 2000;
const SIGNAL_DELAY = 100;

interface Work {
  job: ExportJob;
  snapshot: Snapshot;
  production: Production | null;
  stop: AbortController;
  over: Promise<void>;
}

export const createExportManager = (ctx: AppContext): ExportManager => new Exports(ctx);

class Exports implements ExportManager {
  readonly #crew = new Crew();
  readonly #stills: Stills;
  readonly #spare: SpareChunks;
  /** Everything that has not ended, oldest first. */
  readonly #work = new Map<string, Work>();
  readonly #sql;
  #ticker: NodeJS.Timeout | undefined;
  #started = false;
  #stopping = false;

  constructor(private readonly ctx: AppContext) {
    const { db } = ctx;
    this.#stills = new Stills(ctx);
    this.#spare = new SpareChunks(ctx.dataDir);
    ctx.events.on('project-removed', ({ id }) => void this.#spare.forget(id));
    this.#sql = {
      insert: db.prepare('INSERT INTO exports (id, project_id, status, job, project, captions) VALUES (?, ?, ?, ?, ?, ?)'),
      about: db.prepare('UPDATE exports SET job = ?, captions = ? WHERE id = ?'),
      save: db.prepare('UPDATE exports SET status = ?, job = ? WHERE id = ?'),
      // The snapshot of a long project is large and of no use any more.
      end: db.prepare("UPDATE exports SET status = ?, job = ?, project = '' WHERE id = ?"),
      one: db.prepare('SELECT job FROM exports WHERE id = ?'),
      all: db.prepare('SELECT job FROM exports WHERE ?1 IS NULL OR project_id = ?1 ORDER BY seq DESC'),
      captions: db.prepare('SELECT captions FROM exports WHERE id = ?'),
      remove: db.prepare('DELETE FROM exports WHERE id = ?'),
    };
    const open = db.prepare("SELECT job, project, captions FROM exports WHERE status IN ('queued', 'running') ORDER BY seq").all() as { job: string; project: string; captions: string | null }[];
    for (const row of open) {
      const snapshot = unpackSnapshot(ctx.dataDir, row.project);
      let job = JSON.parse(row.job) as ExportJob;
      // Started by an older version, which did not write these down.
      if (row.captions === null) {
        const { captions, ...about } = aboutOf(snapshot.scenario.project, snapshot.range);
        job = { ...job, ...about };
        this.#sql.about.run(JSON.stringify(job), JSON.stringify(captions), job.id);
      }
      this.#add(job, snapshot);
    }
  }

  start(): void {
    this.#started = true;
    this.#removeLeftovers().catch((e) => logError('cleaning up exports', e));
    this.#next();
  }

  create(projectId: string, options: ExportOptions): ExportJob {
    const { ctx } = this, project = ctx.projects.get(projectId);
    if (!project) throw new HttpError(404, 'This project does not exist.');
    const format = options.format ?? 'mp4', range = frameRange(project, options.range), size = outputSize(project, options.height, format), step = stepOf(format, range, project.fps);
    const { captions, ...about } = aboutOf(project, range), scenario = scenarioOf(ctx, project, size);
    const job: ExportJob = {
      id: newId('e'), projectId, status: 'queued', progress: 0, error: null, name: options.name || project.name, createdAt: new Date().toISOString(), finishedAt: null,
      ...size, fps: project.fps / step, duration: secondsOf(range, project.fps), size: null, options, ...about,
    };
    const snapshot: Snapshot = { scenario, range, step, chunks: chunksOf(compileProject(project), range, (id) => scenario.media[id]?.item, step) };
    this.#sql.insert.run(job.id, projectId, job.status, JSON.stringify(job), packSnapshot(ctx.dataDir, snapshot), JSON.stringify(captions));
    this.#add(job, snapshot);
    ctx.events.emit('export', job);
    this.#next();
    return this.get(job.id)!;
  }

  get(id: string): ExportJob | undefined {
    const row = this.#sql.one.get(id) as { job: string } | undefined;
    return row && (JSON.parse(row.job) as ExportJob);
  }
  list(projectId?: string): ExportJob[] {
    return (this.#sql.all.all(projectId ?? null) as { job: string }[]).map((r) => JSON.parse(r.job) as ExportJob);
  }
  filePath(id: string): string | null {
    const job = this.get(id), path = job?.status === 'done' ? exportFile(this.ctx.dataDir, job) : null;
    return path && existsSync(path) ? path : null;
  }
  captions(id: string): Subtitle[] {
    const row = this.#sql.captions.get(id) as { captions: string | null } | undefined;
    return row?.captions ? (JSON.parse(row.captions) as Subtitle[]) : [];
  }
  usesMedia(mediaId: string): boolean {
    return [...this.#work.values()].some((w) => mediaId in w.snapshot.scenario.media);
  }
  renderFrame(project: Project, t: number, height: number): Promise<Buffer> { return this.#stills.render(project, t, height); }

  cancel(id: string): ExportJob | null {
    const work = this.#work.get(id);
    if (!work) return null;
    this.#end(work, { status: 'cancelled' });
    work.stop.abort();
    void work.over.then(() => this.#removeFolder(id)).then(() => this.#trim());
    this.#next();
    return work.job;
  }

  async remove(id: string): Promise<boolean> {
    if (this.#work.has(id)) return false;
    // First the list: a file that nobody knows any more is put aside by the next start and goes away later.
    this.#sql.remove.run(id);
    this.ctx.events.emit('export-removed', { id });
    await this.#removeFolder(id);
    return true;
  }

  dropSpare(): Promise<boolean> { return this.#spare.drop(); }
  spareBytes(): Promise<number> { return this.#spare.bytes(); }

  async stop(): Promise<void> {
    this.#stopping = true;
    clearInterval(this.#ticker);
    this.#saveProgress();
    this.#stills.close();
    this.#crew.close();
    for (const w of this.#work.values()) w.stop.abort();
    await Promise.race([Promise.all([...this.#work.values()].map((w) => w.over)), sleep(STOP_GRACE, undefined, { ref: false })]);
  }

  // -------------------------------------------------------------- the queue

  #add(job: ExportJob, snapshot: Snapshot): void {
    this.#work.set(job.id, { job, snapshot, production: null, stop: new AbortController(), over: Promise.resolve() });
  }

  #next(): void {
    if (!this.#started || this.#stopping) return;
    let free = RUNNING;
    for (const w of this.#work.values()) {
      if (free-- <= 0) break;
      if (!w.production) w.over = this.#produce(w);
    }
    if (this.#work.size) this.#ticker ??= setInterval(() => this.#saveProgress(), TICK);
    else { clearInterval(this.#ticker); this.#ticker = undefined; }
  }

  async #produce(work: Work): Promise<void> {
    const production = work.production = new Production(this.ctx, this.#crew, this.#spare, work.job, work.snapshot);
    try {
      if (work.job.status !== 'running') this.#save(work, this.#sql.save, { status: 'running' });
      const size = await production.run(work.stop.signal);
      await this.#finish(work, { status: 'done', progress: 1, size });
    } catch (e) {
      // Ctrl+C in a terminal ends ffmpeg too, and maybe before this server has noticed it.
      await sleep(SIGNAL_DELAY, undefined, { signal: work.stop.signal }).catch(() => {});
      if (work.stop.signal.aborted) return;
      logError(`export ${work.job.id} failed`, e);
      // First the files: with a full disk there would be no room to write anything down.
      await this.#removeFolder(work.job.id);
      await this.#finish(work, { status: 'failed', error: explain(e) });
    }
    void this.#trim();
    this.#next();
  }

  /** The result must not get lost because the disk happens to be full right now. */
  async #finish(work: Work, patch: Partial<ExportJob>): Promise<void> {
    while (!work.stop.signal.aborted) {
      try { this.#end(work, patch); return; } catch (e) { logError(`saving the end of export ${work.job.id}`, e); }
      await sleep(SAVE_AGAIN, undefined, { signal: work.stop.signal }).catch(() => {});
    }
  }

  /** In one transaction, because each one waits for the disk. */
  #saveProgress(): void {
    const changed: Work[] = [];
    for (const w of this.#work.values()) {
      const progress = Math.min(ALMOST, Math.round((w.production?.progress ?? 0) * 1000) / 1000);
      if (progress > w.job.progress) { w.job = { ...w.job, progress }; changed.push(w); }
    }
    if (!changed.length) return;
    try {
      transaction(this.ctx.db, () => { for (const { job } of changed) this.#sql.save.run(job.status, JSON.stringify(job), job.id); });
    } catch (e) { logError('saving the progress of exports', e); }
    for (const { job } of changed) this.ctx.events.emit('export', job);
  }

  #end(work: Work, patch: Partial<ExportJob>): void {
    this.#save(work, this.#sql.end, { ...patch, finishedAt: new Date().toISOString() });
    this.#work.delete(work.job.id);
  }

  #save(work: Work, statement: StatementSync, patch: Partial<ExportJob>): void {
    const job = { ...work.job, ...patch };
    statement.run(job.status, JSON.stringify(job), job.id);
    work.job = job;
    this.ctx.events.emit('export', job);
  }

  // -------------------------------------------------------------- files

  #removeFolder(id: string): Promise<void> {
    return rm(exportFolder(this.ctx.dataDir, id), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch((e) => logError(`deleting files of export ${id}`, e));
  }

  #trim(): Promise<void> { return this.#spare.trim().catch((e) => logError('deleting spare chunks', e)); }

  /** Of exports that were cancelled or failed right before the server was killed. Finished exports are never touched, and folders without a job are the business of found.ts. */
  async #removeLeftovers(): Promise<void> {
    for (const id of await readdir(join(this.ctx.dataDir, 'exports'))) {
      const status = this.get(id)?.status;
      if (status === 'cancelled' || status === 'failed') await this.#removeFolder(id);
    }
    await this.#trim();
  }
}

/** What is kept of the project for as long as the export is there. */
function aboutOf(project: Project, range: FrameRange) {
  const captions = captionsIn(project.titles, range, project.fps);
  return { captions, captionCount: captions.length, chapters: chaptersIn(project.markers, range, project.fps), projectName: project.name };
}
