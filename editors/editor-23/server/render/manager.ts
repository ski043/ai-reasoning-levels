// The export queue. create() takes a snapshot of the project and its files; the job then
// runs in segments on worker threads, survives a killed server and can be cancelled.
import { randomUUID } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ExportInfo, ExportOptions, ExportStatus } from '../../shared/types.ts';
import { frameCount, projectDuration, rangeFrames } from '../../shared/timeline.ts';
import { CPUS, EXPORT_DIR } from '../config.ts';
import { ffmpeg } from '../ffmpeg.ts';
import { MAX_SECONDS } from '../projects.ts';
import { freeBytes, isDiskFull, replenish, withSpace } from '../space.ts';
import type { ExportManager, ExportManagerDeps, ExportRequest, MediaRecord } from '../types.ts';
import { soundLength } from './audio.ts';
import { concatList, muxArgs } from './encode.ts';
import { fileName, paths, segmentCount } from './job.ts';
import type { Job, JobMedia, Quality } from './job.ts';
import { WorkerPool } from './pool.ts';
import type { Task } from './pool.ts';

const POOL_SIZE = Math.max(1, Math.min(8, Math.round(CPUS / 2)));
const ENCODER_THREADS = Math.max(2, Math.ceil(CPUS / POOL_SIZE));
/** exports working side by side; the pool shares its workers evenly between them */
const MAX_JOBS = Math.max(4, POOL_SIZE);
/** one 1080p segment (worker, decoders, encoder) needs about this much memory */
const UNIT_BYTES = 600 * 1024 * 1024;
const UNIT_PIXELS = 1920 * 1080;
/** how many such units may render at once: half of the computer's memory */
const CAPACITY = Math.max(1, Math.floor(os.totalmem() / 2 / UNIT_BYTES));
/** long films get longer segments, never more of them */
const MAX_SEGMENTS = 4000;
const MAX_FRAMES = MAX_SECONDS * 240;
/** shares of the progress bar */
const VIDEO_SHARE = 0.94;
const SOUND_SHARE = 0.04;

interface Row {
  seq: number;
  id: string;
  project_id: string;
  status: ExportStatus;
  progress: number;
  error: string | null;
  created_at: string;
  finished_at: string | null;
  name: string;
  width: number;
  height: number;
  duration: number;
  size: number | null;
  job: string | null;
}

interface Active {
  controller: AbortController;
  done: Promise<void>;
  progress: number;
  /** progress and time when this run started, for the estimate */
  from: number;
  since: number;
}

function outputSize(width: number, height: number, options: ExportOptions): { width: number; height: number } {
  const wanted = Number(options.height);
  if (!Number.isFinite(wanted) || wanted < 16 || wanted > 7680 || Math.round(wanted) === height) return { width, height };
  // even sizes play everywhere
  const even = (n: number) => Math.min(7680, Math.max(16, Math.round(n / 2) * 2));
  return { width: even((width * wanted) / height), height: even(wanted) };
}

/** forces a file, or the names inside a folder, to disk */
function syncPath(target: string): void {
  const fd = openSync(target, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** the same without holding up the server, for large files */
async function sync(target: string): Promise<void> {
  const handle = await open(target, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** hard link (instant, survives deletion of the source), or a copy across file systems */
function keep(from: string, to: string): void {
  try {
    linkSync(from, to);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw e;
    copyFileSync(from, to);
    syncPath(to);
  }
}

function snapshot(dir: string, records: MediaRecord[]): Record<string, JobMedia> {
  const out: Record<string, JobMedia> = {};
  records.forEach((record, i) => {
    const { item, meta } = record;
    const folder = path.join(paths.inputs(dir), `m${i}`);
    mkdirSync(folder, { recursive: true });
    const relative = (name: string) => path.join('inputs', `m${i}`, name);
    const take = (source: string, name: string): string | null => {
      if (!existsSync(source)) return null;
      keep(source, path.join(folder, name));
      return relative(name);
    };
    const original = `original${path.extname(record.file)}`;
    try {
      keep(record.file, path.join(folder, original));
    } catch (e) {
      throw new Error(`The file of "${item.name}" cannot be read any more.`, { cause: e });
    }
    // derived files are only complete once processing has finished
    const ready = item.status === 'ready';
    out[item.id] = {
      item,
      meta,
      file: relative(original),
      pcm: ready && meta.audio ? take(path.join(record.dir, 'audio.pcm'), 'audio.pcm') : null,
      analysis: ready && meta.audio ? take(path.join(record.dir, 'analysis.json'), 'analysis.json') : null,
      image: ready && item.type === 'image'
        ? take(path.join(record.dir, 'proxy.png'), 'proxy.png') ?? take(path.join(record.dir, 'proxy.jpg'), 'proxy.jpg')
        : null,
    };
    syncPath(folder);
  });
  return out;
}

/** an export keeps the fonts it was started with, even if they are deleted meanwhile */
function snapshotFonts(dir: string, fonts: NonNullable<ExportRequest['fonts']>): NonNullable<Job['fonts']> {
  if (!fonts.length) return [];
  const folder = path.join(paths.inputs(dir), 'fonts');
  mkdirSync(folder, { recursive: true });
  const out = fonts.map((font) => {
    const file = `${font.key}.${font.ext}`;
    try {
      keep(font.file, path.join(folder, file));
    } catch (e) {
      throw new Error(`The font "${font.name}" cannot be read any more.`, { cause: e });
    }
    return { key: font.key, name: font.name, cap: font.cap, file: path.join('inputs', 'fonts', file) };
  });
  syncPath(folder);
  return out;
}

function explain(error: Error): string {
  const message = error.message || String(error);
  if (isDiskFull(error) || /no space left|ENOSPC/i.test(message)) return 'The disk is full. Free some space and export again.';
  return message.length > 600 ? `${message.slice(0, 600)}…` : message;
}

/** a film that cannot fit is refused at once instead of filling the disk first */
function checkRoom(dir: string, job: Job, soundLeft: boolean, framesLeft: number): void {
  // the raw sound (float32 stereo) and a very modest guess at the pictures still to come
  const need = (soundLeft ? soundLength(job) * 8 : 0) + (framesLeft / job.project.fps) * 100_000;
  const free = freeBytes(dir);
  const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.ceil(n / 1e6)} MB`);
  if (need > free) throw new Error(`Not enough disk space: this export needs at least ${size(need)} and only ${size(free)} is free.`);
}

const EMPTY = 'The project is empty: add a clip, sound or title before exporting.';

export function createExportManager({ db }: ExportManagerDeps): ExportManager {
  db.exec(`CREATE TABLE IF NOT EXISTS render_exports (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL,
    status TEXT NOT NULL,
    progress REAL NOT NULL DEFAULT 0,
    error TEXT,
    created_at TEXT NOT NULL,
    finished_at TEXT,
    name TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    duration REAL NOT NULL,
    size INTEGER,
    job TEXT
  )`);
  const insert = db.prepare(`INSERT INTO render_exports (id, project_id, status, error, created_at, finished_at, name, width, height, duration, job)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const byId = db.prepare('SELECT * FROM render_exports WHERE id = ?');
  const all = db.prepare('SELECT * FROM render_exports ORDER BY seq DESC');
  const ofProject = db.prepare('SELECT * FROM render_exports WHERE project_id = ? ORDER BY seq DESC');
  const waiting = db.prepare("SELECT id FROM render_exports WHERE status = 'queued' ORDER BY seq");
  const setRunning = db.prepare("UPDATE render_exports SET status = 'running' WHERE id = ? AND status = 'queued'");
  const setProgress = db.prepare("UPDATE render_exports SET progress = max(progress, ?) WHERE id = ?");
  const setEnded = db.prepare(`UPDATE render_exports SET status = ?, error = ?, finished_at = ?, size = ?, progress = max(progress, ?), job = NULL
    WHERE id = ? AND status IN ('queued', 'running')`);

  const active = new Map<string, Active>();
  let pool = new WorkerPool(POOL_SIZE, CAPACITY);
  let stopped = false;

  const folder = (id: string) => path.join(EXPORT_DIR, id);
  const row = (id: string) => byId.get(id) as unknown as Row | undefined;

  const info = (r: Row): ExportInfo => {
    const run = active.get(r.id);
    const progress = Math.max(r.progress, run?.progress ?? 0);
    // whatever a client has seen must still be there after the server was killed
    if (progress > r.progress) record(r.id, progress);
    let eta: number | null = null;
    if (run && r.status === 'running') {
      const seconds = (Date.now() - run.since) / 1000;
      const gained = run.progress - run.from;
      if (seconds > 2 && gained > 0.01) eta = Math.round(((1 - progress) * seconds) / gained);
    }
    return {
      id: r.id, projectId: r.project_id, status: r.status, progress, error: r.error,
      createdAt: r.created_at, finishedAt: r.finished_at, name: r.name,
      width: r.width, height: r.height, duration: r.duration, size: r.size, eta,
    };
  };

  const record = (id: string, progress: number) => {
    try {
      setProgress.run(progress, id);
    } catch (e) {
      console.warn(`export ${id}: progress not saved: ${(e as Error).message}`);
    }
  };

  const end = (id: string, status: ExportStatus, error: string | null, size: number | null, progress: number) =>
    withSpace(() => setEnded.run(status, error, new Date().toISOString(), size, progress, id));

  const sweep = (dir: string) => rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  const discardWork = (id: string) => Promise.all([sweep(paths.inputs(folder(id))), sweep(paths.work(folder(id)))]);

  const fail = async (id: string, message: string) => {
    // the segments go first: on a full disk that makes room to record the failure
    await sweep(paths.work(folder(id)));
    try {
      end(id, 'failed', message, null, 0);
    } catch (e) {
      console.error(`export ${id}: could not record the failure:`, (e as Error).message);
      return;
    }
    await discardWork(id);
    replenish();
  };

  async function execute(id: string, job: Job, run: Active): Promise<void> {
    const dir = folder(id);
    const signal = run.controller.signal;
    mkdirSync(paths.work(dir), { recursive: true });
    // leftovers of an interrupted run
    for (const name of readdirSync(paths.work(dir))) if (name.endsWith('.tmp')) rmSync(path.join(paths.work(dir), name), { force: true });
    for (const m of Object.values(job.media)) {
      if (!existsSync(path.join(dir, m.file))) throw new Error(`The snapshot of "${m.item.name}" is missing. Start the export again.`);
    }

    const count = segmentCount(job);
    const length = (i: number) => Math.min(job.frames, (i + 1) * job.segmentFrames) - i * job.segmentFrames;
    const rendered = new Array<number>(count).fill(0);
    let frames = 0;
    let sound = 0;
    let saved = 0;
    const report = (extra = 0) => {
      const value = Math.min(0.999, (VIDEO_SHARE * frames) / job.frames + SOUND_SHARE * sound + extra);
      run.progress = Math.max(run.progress, value);
      if (Date.now() - saved > 250) {
        saved = Date.now();
        record(id, run.progress);
      }
    };
    const counted = (i: number, n: number) => {
      frames += n - rendered[i];
      rendered[i] = n;
    };

    const todo: { task: Task; priority: number; onProgress: (v: number) => void }[] = [];
    // older exports first, but every export gets its share of the workers (see the pool)
    const order = (row(id)?.seq ?? 0) * 1e7;
    const mix = paths.audio(dir);
    // the sound of an interrupted run is only kept when it is whole
    if (existsSync(mix) && statSync(mix).size !== soundLength(job) * 8) rmSync(mix, { force: true });
    if (existsSync(mix)) sound = 1;
    else todo.push({ task: { kind: 'audio', dir, job }, priority: order, onProgress: (v) => { sound = v; report(); } });
    for (let i = 0; i < count; i++) {
      if (existsSync(paths.segment(dir, i))) counted(i, length(i));
      else todo.push({ task: { kind: 'segment', dir, job, index: i, threads: ENCODER_THREADS }, priority: order + i + 1, onProgress: (v) => { counted(i, v); report(); } });
    }
    checkRoom(dir, job, !sound, job.frames - frames);
    report();
    run.from = run.progress;
    run.since = Date.now();

    // the first failure stops the other tasks of this job
    const group = new AbortController();
    const relay = () => group.abort();
    signal.addEventListener('abort', relay, { once: true });
    let failure: Error | null = null;
    const weight = Math.max(1, (job.width * job.height) / UNIT_PIXELS);
    let next = 0;
    // one export hands the pool only as many tasks as it could run, however long the film is
    const lane = async () => {
      while (next < todo.length && !group.signal.aborted) {
        const { task, priority, onProgress } = todo[next++];
        const options = { signal: group.signal, priority, group: id, weight, onProgress };
        try {
          try {
            await pool.run(task, options);
          } catch (first) {
            if (group.signal.aborted || isDiskFull(first) || /no space left/i.test((first as Error).message)) throw first;
            console.warn(`export ${id}: retrying after: ${(first as Error).message}`);
            await pool.run(task, options);
          }
        } catch (e) {
          if (!group.signal.aborted) {
            failure = e as Error;
            group.abort();
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(POOL_SIZE, todo.length) }, lane));
    signal.removeEventListener('abort', relay);
    if (failure) throw failure;
    if (signal.aborted) throw new Error('aborted');

    const list = path.join(paths.work(dir), 'list.txt');
    writeFileSync(list, concatList(Array.from({ length: count }, (_, i) => ({ file: paths.segment(dir, i), frames: length(i) })), job.project.fps));
    const tmp = path.join(paths.work(dir), `joined-${Math.random().toString(36).slice(2, 8)}.tmp`);
    report(0.01);
    await sync(mix);
    await ffmpeg(muxArgs({ list, audio: mix, fps: job.project.fps, quality: job.quality, out: tmp }), { signal });
    // "done" is only recorded once the film is really on the disk
    await sync(tmp);
    if (signal.aborted) throw new Error('aborted');
    renameSync(tmp, paths.output(dir));
    await sync(dir);
    if (signal.aborted) throw new Error('aborted');
    end(id, 'done', null, statSync(paths.output(dir)).size, 1);
  }

  async function launch(id: string, run: Active): Promise<void> {
    try {
      const r = row(id);
      if (!r?.job) throw new Error('The export has no snapshot. Start it again.');
      const job = JSON.parse(r.job) as Job;
      if (!job.frames) throw new Error(EMPTY);
      if (!(job.frames <= MAX_FRAMES)) throw new Error('This video is longer than the longest possible video (24 hours).');
      await execute(id, job, run);
      // cancelled between the last step and here: nothing is kept
      if (row(id)?.status === 'done') await discardWork(id);
      else await sweep(folder(id));
    } catch (e) {
      if (stopped) {
        record(id, run.progress);
      } else if (run.controller.signal.aborted) {
        await sweep(folder(id));
      } else {
        console.error(`export ${id} failed:`, (e as Error).message);
        await fail(id, explain(e as Error));
      }
    } finally {
      active.delete(id);
      kick();
    }
  }

  let scheduled = false;
  function kick(): void {
    if (scheduled || stopped) return;
    scheduled = true;
    setImmediate(() => {
      scheduled = false;
      if (stopped) return;
      for (const { id } of waiting.all() as unknown as { id: string }[]) {
        if (active.size >= MAX_JOBS) break;
        if (active.has(id)) continue;
        try {
          withSpace(() => setRunning.run(id));
        } catch (e) {
          console.error(`export ${id} cannot start yet:`, (e as Error).message);
          setTimeout(kick, 5000).unref();
          break;
        }
        const run: Active = { controller: new AbortController(), done: Promise.resolve(), progress: row(id)!.progress, from: 0, since: Date.now() };
        active.set(id, run);
        run.done = launch(id, run);
      }
    });
  }

  return {
    create(req: ExportRequest): ExportInfo {
      const { project, media, options } = req;
      const id = randomUUID();
      const dir = folder(id);
      const { width, height } = outputSize(project.width, project.height, options ?? {});
      const quality: Quality = options?.quality === 'standard' || options?.quality === 'small' ? options.quality : 'high';
      const part = options?.range ? rangeFrames(project, options.range) : null;
      const frames = part ? part.count : frameCount(project);
      const fps = project.fps;
      const duration = part ? frames / fps : projectDuration(project);
      const name = options?.name ?? project.name;
      // a few segments per worker, none so short that starting ffmpeg dominates
      const segmentFrames = Math.max(1, Math.ceil(frames / MAX_SEGMENTS),
        Math.min(Math.round(fps * 6), Math.max(Math.round(fps * 1.5), Math.ceil(frames / (POOL_SIZE * 2)))));
      let job: Job | null = null;
      let error: string | null = null;
      try {
        mkdirSync(paths.inputs(dir), { recursive: true });
        job = {
          project: structuredClone(project), media: snapshot(dir, media), width, height, quality, frames, segmentFrames,
          first: part?.first ?? 0, fonts: snapshotFonts(dir, req.fonts ?? []),
        };
        for (const folderName of [paths.inputs(dir), dir, EXPORT_DIR]) syncPath(folderName);
      } catch (e) {
        error = explain(e as Error);
        void sweep(dir);
      }
      const now = new Date().toISOString();
      try {
        insert.run(id, project.id, error ? 'failed' : 'queued', error, now, error ? now : null, name, width, height,
          duration, job ? JSON.stringify(job) : null);
      } catch (e) {
        void sweep(dir);
        throw e;
      }
      const created = info(row(id)!);
      kick();
      return created;
    },

    get(id) {
      const r = row(id);
      return r ? info(r) : null;
    },

    list(projectId) {
      const rows = (projectId ? ofProject.all(projectId) : all.all()) as unknown as Row[];
      return rows.map(info);
    },

    cancel(id) {
      const r = row(id);
      if (!r) return null;
      if (r.status !== 'queued' && r.status !== 'running') return 'ended';
      const run = active.get(id);
      end(id, 'cancelled', null, null, run?.progress ?? 0);
      if (run) run.controller.abort();
      else void sweep(folder(id)).then(replenish);
      return info(row(id)!);
    },

    file(id) {
      const r = row(id);
      if (!r) return null;
      if (r.status !== 'done') return 'not-done';
      const file = paths.output(folder(id));
      if (!existsSync(file)) return null;
      return { path: file, name: `${fileName(r.name) || 'video'}.mp4` };
    },

    remove(id) {
      const r = row(id);
      if (!r || r.status === 'queued' || r.status === 'running') return false;
      withSpace(() => db.prepare('DELETE FROM render_exports WHERE id = ?').run(id));
      void sweep(folder(id)).then(replenish);
      return true;
    },

    start() {
      if (stopped) pool = new WorkerPool(POOL_SIZE, CAPACITY);
      stopped = false;
      mkdirSync(EXPORT_DIR, { recursive: true });
      for (const r of all.all() as unknown as Row[]) {
        if (r.status === 'running' && !active.has(r.id)) db.prepare("UPDATE render_exports SET status = 'queued' WHERE id = ?").run(r.id);
        // the server may have stopped between ending an export and cleaning up
        if (r.status === 'failed' || r.status === 'cancelled' || r.status === 'done') void discardWork(r.id);
      }
      // folders of exports that never made it into the database
      for (const name of readdirSync(EXPORT_DIR)) {
        if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(name) && !row(name)) void sweep(folder(name));
      }
      kick();
    },

    async stop() {
      stopped = true;
      const runs = [...active.values()];
      for (const run of runs) run.controller.abort();
      await Promise.all(runs.map((run) => run.done));
      await pool.destroy();
    },
  };
}
