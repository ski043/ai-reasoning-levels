// The export queue. Each export keeps its own copy (hard links) of the project
// and its media, so later edits or deletions cannot change it. Video is rendered
// in pieces; after a restart only the missing pieces are rendered again.
import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { db } from './db.ts';
import { EXPORTS, ROOT } from './config.ts';
import { getMedia, mediaDir, originalPath, type MediaRecord } from './media.ts';
import { imageProxyName, makePcm, makePeaks, pcmName } from './derive.ts';
import { commit, exists, ffmpeg, Pool } from './util.ts';
import { frameCount } from '../shared/timeline.ts';
import { audioSegments } from '../shared/audio.ts';
import { usedMedia } from '../shared/validate.ts';
import type { ExportJob, Project } from '../shared/types.ts';
import type { Snapshot, Task } from './render-worker.ts';

export type Quality = 'high' | 'medium' | 'small';
const CRF: Record<Quality, number> = { high: 17, medium: 21, small: 27 };

const exportDir = (id: string) => join(EXPORTS, id);
export const exportFile = (id: string) => join(exportDir(id), 'video.mp4');

const row2job = (r: any): ExportJob => ({
  id: r.id, projectId: r.project_id, status: r.status, progress: r.progress, error: r.error,
  name: r.name, createdAt: r.created, size: r.size ?? undefined,
});

export function getExport(id: string): ExportJob | null {
  const r = db.prepare('SELECT * FROM exports WHERE id = ?').get(id);
  return r ? row2job(r) : null;
}

export function listExports(projectId?: string): ExportJob[] {
  const rows = projectId
    ? db.prepare('SELECT * FROM exports WHERE project_id = ? ORDER BY seq').all(projectId)
    : db.prepare('SELECT * FROM exports ORDER BY seq').all();
  return rows.map(row2job);
}

export const publicExport = (j: ExportJob) => j;

function link(from: string, to: string) {
  if (!existsSync(from)) return;
  try {
    linkSync(from, to);
  } catch {
    copyFileSync(from, to);
  }
}

function durableWrite(path: string, data: string) {
  writeFileSync(path, data);
  const fd = openSync(path, 'r+');
  fsyncSync(fd);
  closeSync(fd);
}

/** Freezes the project and queues it. Synchronous, so nothing can change in between. */
export function createExport(project: Project, quality: Quality): ExportJob {
  const id = randomUUID();
  const dir = exportDir(id);
  mkdirSync(dir, { recursive: true });
  const media: MediaRecord[] = [];
  for (const mediaId of usedMedia(project)) {
    const m = getMedia(mediaId)!;
    media.push(structuredClone(m));
    mkdirSync(join(dir, mediaId), { recursive: true });
    if (m.type === 'image') link(join(mediaDir(mediaId), imageProxyName(m.source)), join(dir, `${mediaId}.image`));
    else link(originalPath(m), join(dir, `${mediaId}.media`));
    for (const f of ['audio.pcm', 'peaks.bin']) link(join(mediaDir(mediaId), f), join(dir, mediaId, f));
  }
  const snapshot: Snapshot = { project, media };
  durableWrite(join(dir, 'snapshot.json'), JSON.stringify(snapshot));
  db.prepare('INSERT INTO exports (id, project_id, status, progress, error, name, quality, created) VALUES (?, ?, ?, 0, NULL, ?, ?, ?)')
    .run(id, project.id, 'queued', project.name, quality, Date.now());
  schedule(id);
  return getExport(id)!;
}

const active = new Map<string, { abort: AbortController; workers: Set<ChildProcess> }>();
const queue = new Pool(2);
const cores = availableParallelism();
const renderers = new Pool(Math.max(1, Math.min(4, Math.floor(cores / 3))));

const setStatus = db.prepare("UPDATE exports SET status = ?, error = ? WHERE id = ? AND status IN ('queued','running')");
const setProgress = db.prepare("UPDATE exports SET progress = MAX(progress, ?) WHERE id = ? AND status = 'running'");

function cleanWork(id: string) {
  const dir = exportDir(id);
  return readdir(dir)
    .then((names) => Promise.all(names.filter((n) => n !== 'video.mp4').map((n) => rm(join(dir, n), { recursive: true, force: true }))))
    .catch(() => {});
}

export function cancelExport(id: string): ExportJob | null {
  setStatus.run('cancelled', null, id);
  const a = active.get(id);
  if (a) {
    a.abort.abort();
    for (const w of a.workers) w.kill('SIGTERM');
  } else rmSync(exportDir(id), { recursive: true, force: true });
  return getExport(id);
}

function schedule(id: string) {
  queue.run(() => runExport(id)).catch((e) => console.error('Export queue error', e));
}

function worker(task: Task, job: { abort: AbortController; workers: Set<ChildProcess> }, onFrames?: (n: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    if (job.abort.signal.aborted) return reject(new Error('cancelled'));
    const child = fork(join(ROOT, 'server/render-worker.ts'), [], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    job.workers.add(child);
    let error = '';
    let done = false;
    let log = '';
    child.stderr!.on('data', (d) => (log = (log + d).slice(-4000)));
    child.on('message', (m: any) => {
      if (m.frames) onFrames?.(m.frames);
      if (m.error) error = m.error;
      if (m.done) done = true;
    });
    child.on('error', reject);
    child.on('close', () => {
      job.workers.delete(child);
      if (done) resolve();
      else {
        if (!job.abort.signal.aborted) console.error('Render worker failed:', log);
        reject(new Error(error || 'The renderer stopped unexpectedly'));
      }
    });
    child.send(task);
  });
}

async function runExport(id: string) {
  const state = getExport(id);
  if (!state || (state.status !== 'queued' && state.status !== 'running')) return;
  const quality = (db.prepare('SELECT quality FROM exports WHERE id = ?').get(id) as any).quality as Quality;
  const job = { abort: new AbortController(), workers: new Set<ChildProcess>() };
  active.set(id, job);
  const dir = exportDir(id);
  try {
    setStatus.run('running', null, id);
    const final = exportFile(id);
    if (!(await exists(final))) {
      const snap = JSON.parse(readFileSync(join(dir, 'snapshot.json'), 'utf8')) as Snapshot;
      const p = snap.project;
      const frames = frameCount(p);
      const media = new Map(snap.media.map((m) => [m.id, m]));

      // Sound of every used source at every used speed.
      const segments = audioSegments(p, (i) => media.get(i));
      const wanted = new Map(segments.map((s) => [`${s.mediaId}@${s.speed}`, s]));
      let prepared = 0;
      for (const s of wanted.values()) {
        const m = media.get(s.mediaId)!;
        const md = join(dir, m.id);
        const shared = join(mediaDir(m.id), pcmName(s.speed));
        if (!(await exists(join(md, pcmName(s.speed))))) {
          link(shared, join(md, pcmName(s.speed)));
          await makePcm(join(dir, `${m.id}.media`), m.source, md, s.speed, job.abort.signal);
        }
        if (s.duck === 0 && segments.some((x) => x.duck > 0) && !(await exists(join(md, 'peaks.bin')))) {
          await makePcm(join(dir, `${m.id}.media`), m.source, md, 1, job.abort.signal);
          await makePeaks(md);
        }
        setProgress.run((0.05 * ++prepared) / wanted.size, id);
      }

      const mixFile = join(dir, 'mix.f32');
      if (!(await exists(mixFile))) {
        await worker({ kind: 'audio', dir, from: 0, to: 0, frames, out: mixFile + '.part', crf: 0 }, job);
        await commit(mixFile + '.part', mixFile);
      }
      setProgress.run(0.07, id);

      const size = Math.max(30, Math.round(p.fps * 3));
      const chunks = Array.from({ length: Math.ceil(frames / size) }, (_, i) => ({ i, from: i * size, to: Math.min(frames, (i + 1) * size), file: join(dir, `part-${String(i).padStart(5, '0')}.mp4`) }));
      const counts = chunks.map(() => 0);
      let lastReport = 0;
      const report = (force = false) => {
        if (!force && Date.now() - lastReport < 250) return;
        lastReport = Date.now();
        setProgress.run(0.07 + 0.89 * (counts.reduce((a, b) => a + b, 0) / frames), id);
      };
      await Promise.all(chunks.map(async (c) => {
        if (await exists(c.file)) {
          counts[c.i] = c.to - c.from;
          return report();
        }
        await renderers.run(async () => {
          await worker({ kind: 'video', dir, from: c.from, to: c.to, frames, out: c.file + '.part', crf: CRF[quality] }, job, (n) => {
            counts[c.i] = n;
            report();
          });
          await commit(c.file + '.part', c.file);
        });
      }).map((pr) => pr.catch((e) => {
        job.abort.abort();
        for (const w of job.workers) w.kill('SIGTERM');
        throw e;
      })));
      report(true);

      const list = join(dir, 'parts.txt');
      writeFileSync(list, chunks.map((c) => `file '${c.file.split('/').pop()}'\nduration ${((c.to - c.from) / p.fps).toFixed(9)}`).join('\n') + '\n');
      const tmp = final + '.part';
      await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', mixFile,
        '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', quality === 'small' ? '128k' : '256k',
        '-movflags', '+faststart', '-f', 'mp4', tmp], { signal: job.abort.signal });
      await commit(tmp, final);
    }
    db.prepare("UPDATE exports SET status = 'done', progress = 1, size = ?, error = NULL WHERE id = ? AND status = 'running'").run(statSync(final).size, id);
    await cleanWork(id);
  } catch (e: any) {
    if (getExport(id)?.status === 'cancelled') await rm(dir, { recursive: true, force: true });
    else {
      // While the server is shutting down the job stays "running" and resumes later.
      if (shuttingDown) return;
      console.error(`Export ${id} failed:`, e.message);
      setStatus.run('failed', /ENOSPC|No space/.test(e.message) ? 'The disk is full' : `The export failed: ${String(e.message).slice(0, 300)}`, id);
      await cleanWork(id);
    }
  } finally {
    active.delete(id);
  }
}

let shuttingDown = false;
export function shutdownExports() {
  shuttingDown = true;
  for (const a of active.values()) {
    for (const w of a.workers) w.kill('SIGKILL');
  }
}

export async function resumeExports() {
  for (const j of listExports()) {
    if (j.status === 'queued' || j.status === 'running') {
      // Drop half-written pieces.
      const dir = exportDir(j.id);
      for (const n of await readdir(dir).catch(() => [] as string[])) if (n.endsWith('.part')) await rm(join(dir, n), { force: true });
      schedule(j.id);
    }
  }
}


