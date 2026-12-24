import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import type { ProjectBody } from '../shared/types.ts';
import { exactFps, fpsFraction, frameCount, arr } from '../shared/timeline.ts';
import { SR } from '../shared/audio.ts';
import { mediaIds } from '../shared/validate.ts';
import { exportDir, exportsDb, media, mediaDir, type ExportOptions, type ExportRow } from './db.ts';
import { ffmpeg } from './ff.ts';
import { collectGarbage, ensurePcm, fsyncPath } from './media.ts';
import type { Job, WorkerMedia } from './render-worker.ts';

/** Exports are cut into short pieces that several workers render side by side.
 *  Finished pieces stay on disk, so after a crash only the missing ones are redone. */
const WORKERS = Math.max(1, Math.min(5, Math.floor(availableParallelism() / 3)));
const MAX_ACTIVE = 3;

interface Task { job: Job; weight: number; tries: number }
interface Active { row: ExportRow; todo: Task[]; busy: Map<string, { task: Task; frames: number; w: Worker }>; doneWeight: number; total: number; finish: () => void; fail: (m: string) => void; dead: boolean; ac: AbortController; lastSave: number }
interface Worker { proc: ChildProcess; run: { a: Active; task: Task } | null }

const active: Active[] = [], waiting: string[] = [], workers: Worker[] = [];
let stopping = false, turn = 0;

function spawnWorker(): Worker {
  const w: Worker = { proc: fork(join(import.meta.dirname, 'render-worker.ts'), [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], execArgv: ['--disable-warning=ExperimentalWarning'] }), run: null };
  w.proc.on('message', (m: any) => {
    const r = w.run; if (!r || m.id !== r.task.job.id) return;
    if (m.frames) { const b = r.a.busy.get(m.id); if (b) b.frames = m.frames; report(r.a); return; }
    settle(w, m.done ? null : m.error);
  });
  w.proc.on('error', () => {});
  w.proc.on('exit', () => { const i = workers.indexOf(w); if (i >= 0) workers.splice(i, 1); if (w.run) settle(w, 'The render process stopped.'); if (!stopping) schedule(); });
  workers.push(w);
  return w;
}
function settle(w: Worker, error: string | null) {
  const { a, task } = w.run!; w.run = null; a.busy.delete(task.job.id);
  if (!a.dead) {
    if (!error) { a.doneWeight += task.weight; report(a); if (!a.todo.length && !a.busy.size) a.finish(); }
    else if (++task.tries < 3) a.todo.unshift(task);
    else a.fail(error);
  }
  schedule();
}
function report(a: Active) {
  let x = a.doneWeight; for (const b of a.busy.values()) x += b.task.job.kind === 'video' ? b.frames : 0;
  const now = Date.now(), p = Math.min(0.98, (0.98 * x) / a.total);
  if (now - a.lastSave < 250) return;
  a.lastSave = now; exportsDb.progress(a.row.id, p);
}
/** Give free workers something to do, taking turns between exports. */
function schedule() {
  if (stopping) return;
  while (active.length < MAX_ACTIVE && waiting.length) void begin(waiting.shift()!);
  for (;;) {
    const ready = active.filter((a) => !a.dead && a.todo.length); if (!ready.length) return;
    let w = workers.find((x) => !x.run); if (!w) { if (workers.length >= WORKERS) return; w = spawnWorker(); }
    const least = Math.min(...ready.map((a) => a.busy.size)), pool = ready.filter((a) => a.busy.size === least), a = pool[turn++ % pool.length], task = a.todo.shift()!;
    w.run = { a, task }; a.busy.set(task.job.id, { task, frames: 0, w });
    w.proc.send(task.job);
  }
}

async function begin(id: string) {
  const row = exportsDb.get(id);
  if (!row || (row.status !== 'queued' && row.status !== 'running')) return;
  const dir = exportDir(id), ac = new AbortController();
  let finish!: () => void, fail!: (m: string) => void;
  const rendered = new Promise<void>((res, rej) => { finish = res; fail = (m) => rej(new Error(m)); });
  rendered.catch(() => {});
  const a: Active = { row, todo: [], busy: new Map(), doneWeight: 0, total: 1, finish, fail, dead: false, ac, lastSave: 0 };
  active.push(a);
  try {
    exportsDb.setStatus(id, 'running');
    await mkdir(dir, { recursive: true });
    for (const f of await readdir(dir)) if (f.endsWith('.part')) await rm(join(dir, f), { force: true });
    const p = row.data, fps = exactFps(p.fps), frames = frameCount(p), k = row.options.height ? row.options.height / Math.min(p.width, p.height) : 1;
    const W = Math.max(2, Math.round((p.width * k) / 2) * 2), H = Math.max(2, Math.round((p.height * k) / 2) * 2);
    const table: Record<string, WorkerMedia> = {}, sounding = new Map<string, boolean>();
    for (const c of [...arr(p.clips), ...arr(p.overlays), ...arr(p.audio)]) sounding.set(c.mediaId, !!sounding.get(c.mediaId) || !!c.denoise);
    await Promise.all([...sounding].map(async ([mid, dn]) => {
      const m = media.getAny(mid); if (!m) throw new Error('A file of this project is missing.');
      const t: WorkerMedia = (table[mid] = { type: m.type, width: m.width || 0, height: m.height || 0, duration: m.duration || 0, meta: m.meta, dir: mediaDir(mid) });
      if (m.hasAudio) { t.pcm = await ensurePcm(mid); if (dn) t.pcmDn = await ensurePcm(mid, true); }
    }));
    if (a.dead) return;
    const len = Math.round(Math.max(fps, Math.min(fps * 8, Math.max(fps * 1.5, frames / (WORKERS * 1.5)))));
    const pieces: string[] = [];
    a.total = frames * 1.02;
    const add = (job: Job, weight: number) => { if (existsSync(job.out)) a.doneWeight += weight; else a.todo.push({ job, weight, tries: 0 }); };
    add({ kind: 'audio', id: randomUUID(), project: p, media: table, samples: Math.round((frames / fps) * SR), out: join(dir, 'sound.m4a'), quality: row.options.quality }, frames * 0.02);
    for (let f = 0, i = 0; f < frames; f += len, i++) {
      const to = Math.min(frames, f + len), name = `p${i}_${f}_${to}.mp4`; pieces.push(`file '${name}'\nduration ${((to - f) / fps).toFixed(9)}`);
      add({ kind: 'video', id: randomUUID(), project: p, media: table, from: f, to, W, H, quality: row.options.quality, out: join(dir, name), dir }, to - f);
    }
    if (a.todo.length) { schedule(); await rendered; }
    if (a.dead) return;
    await writeFile(join(dir, 'list.txt'), pieces.join('\n'));
    const [n, d] = fpsFraction(p.fps).split('/').map(Number); let ts = d ? n : n * 512; while (ts < 10000) ts *= 2;
    const r = await ffmpeg(['-f', 'concat', '-i', 'list.txt', '-i', 'sound.m4a', '-map', '0:v', '-map', '1:a', '-c', 'copy', '-video_track_timescale', String(ts), '-movflags', '+faststart', '-metadata', `title=${p.name}`, '-f', 'mp4', 'joined.part'], { cwd: dir, signal: ac.signal });
    if (a.dead) return;
    if (r.code !== 0) throw new Error('Joining the video failed: ' + r.err.trim().split('\n').pop());
    fsyncPath(join(dir, 'joined.part')); await rename(join(dir, 'joined.part'), join(dir, 'video.mp4')); fsyncPath(dir);
    exportsDb.setStatus(id, 'done');
    for (const f of await readdir(dir)) if (f !== 'video.mp4') await rm(join(dir, f), { force: true });
  } catch (e: any) {
    if (!a.dead && !stopping) { console.error(`export ${id}: ${e.message}`); a.dead = true; dropWork(a); exportsDb.setStatus(id, 'failed', friendly(String(e.message))); await rm(dir, { recursive: true, force: true }); }
  } finally {
    const i = active.indexOf(a); if (i >= 0) active.splice(i, 1);
    if (!stopping) { await collectGarbage().catch(() => {}); schedule(); }
  }
}
const friendly = (m: string) => (/No space left/i.test(m) ? 'The server has no free disk space.' : 'The export did not work. ' + m.trim().split('\n').pop()!.slice(0, 300));
function dropWork(a: Active) { a.todo = []; a.ac.abort(); for (const b of a.busy.values()) b.w.proc.kill('SIGTERM'); }

export function createExport(projectId: string, data: ProjectBody, options: ExportOptions): ExportRow {
  const id = randomUUID();
  exportsDb.insert(id, projectId, data, options, mediaIds(data));
  waiting.push(id); setImmediate(schedule);
  return exportsDb.get(id)!;
}
export function cancelExport(id: string): boolean {
  const row = exportsDb.get(id);
  if (!row || (row.status !== 'queued' && row.status !== 'running')) return false;
  exportsDb.setStatus(id, 'cancelled');
  const i = waiting.indexOf(id); if (i >= 0) waiting.splice(i, 1);
  const a = active.find((x) => x.row.id === id);
  if (a) { a.dead = true; dropWork(a); a.finish(); }
  void rm(exportDir(id), { recursive: true, force: true }).then(collectGarbage).catch(() => {});
  return true;
}
export function startExports() { for (const e of exportsDb.unfinished()) waiting.push(e.id); schedule(); }
export function stopExports() { stopping = true; for (const w of workers) w.proc.kill('SIGTERM'); }
