/** The export queue. Jobs live in the database and survive restarts. */
import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rename, rm, readdir } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { EXPORT_DIR, ROOT, TMP_DIR, fsyncPath } from './config.ts';
import { exportStore, mediaStore, type ExportRecord, type MediaRecord } from './db.ts';
import { collectGarbage } from './media.ts';
import { projectDuration } from '../shared/timeline.ts';
import type { Project } from '../shared/types.ts';

export const exportPath = (id: string) => join(EXPORT_DIR, `${id}.mp4`);
const PARALLEL = Math.max(1, Math.min(3, Math.floor(availableParallelism() / 4)));
const running = new Map<string, ChildProcess>();

export function createExport(project: Project, quality: string): ExportRecord {
  const { id: projectId, version, createdAt, updatedAt, ...data } = project;
  const ids = new Set([...data.clips, ...data.audio, ...(data.overlays ?? [])].map((c) => c.mediaId));
  const media = [...ids].map((i) => mediaStore.get(i)).filter(Boolean) as MediaRecord[];
  const job: ExportRecord = {
    id: randomUUID(), projectId, status: 'queued', progress: 0, error: null, snapshot: data, media,
    quality, name: data.name, duration: projectDuration(data), attempts: 0, createdAt: Date.now(), finishedAt: null,
  };
  exportStore.insert(job);
  setImmediate(pump);
  return job;
}

export function cancelExport(id: string): boolean {
  const job = exportStore.get(id);
  if (!job || (job.status !== 'queued' && job.status !== 'running')) return false;
  exportStore.setStatus(id, 'cancelled');
  running.get(id)?.kill('SIGTERM');
  if (!running.has(id)) void collectGarbage();
  return true;
}

let stopping = false;
export function stopExports() {
  stopping = true;
  for (const c of running.values()) c.kill('SIGTERM');
}

function pump() {
  while (!stopping && running.size < PARALLEL) {
    const job = exportStore.nextQueued();
    if (!job) return;
    start(job);
  }
}

function start(job: ExportRecord) {
  const id = job.id;
  exportStore.setStatus(id, 'running');
  const tmp = join(TMP_DIR, `export-${id}-${randomUUID().slice(0, 8)}.mp4`);
  const child = fork(join(ROOT, 'server/render-worker.ts'), [id, tmp], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  running.set(id, child);
  let done = false, error = '';
  child.on('message', (msg: any) => {
    if (msg.progress !== undefined) exportStore.setProgress(id, Math.min(0.999, msg.progress));
    if (msg.done) done = true;
    if (msg.error) error = msg.error;
  });
  child.on('error', (e) => { error = e.message; });
  child.on('exit', async () => {
    try {
      if (stopping) return; // stays "running" and is picked up at the next start
      const now = exportStore.get(id);
      if (now?.status !== 'running') return;
      if (done) {
        fsyncPath(tmp);
        await rename(tmp, exportPath(id));
        fsyncPath(EXPORT_DIR);
        // a cancel may have arrived while the file was moved
        if (exportStore.get(id)?.status === 'running') exportStore.setStatus(id, 'done');
      } else if (!error && job.attempts < 2) {
        exportStore.countAttempt(id); // the worker died without a reason: try again
        exportStore.setStatus(id, 'queued');
      } else {
        exportStore.setStatus(id, 'failed', error || 'The export stopped unexpectedly.');
      }
    } catch (e) {
      exportStore.setStatus(id, 'failed', (e as Error).message);
    } finally {
      running.delete(id);
      await rm(tmp, { force: true });
      if (!stopping) { await collectGarbage(); pump(); }
    }
  });
}

/** Run at start: continue exports that were cut off. */
export async function recoverExports() {
  exportStore.requeueRunning();
  // files of exports that were moved into place but not yet marked as done are rendered again
  for (const f of await readdir(EXPORT_DIR)) {
    if (exportStore.get(f.replace(/\.mp4$/, ''))?.status !== 'done') await rm(join(EXPORT_DIR, f), { force: true });
  }
  pump();
}
