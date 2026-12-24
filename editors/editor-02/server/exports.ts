// Exports are cut into pieces that several processes render side by side. Finished
// pieces stay on disk, so a restart only repeats what was not finished.
import { fork, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import type { Project } from '../shared/types.ts';
import { compile, projectDuration, rate } from '../shared/timing.ts';
import { db, dir, newId, syncDir, syncFile, tx } from './db.ts';
import { anyRow, derived, hdrFile, mediaFile, soundFile, sweep, toMedia } from './media.ts';
import type { JobMedia, Task } from './worker.ts';

interface Row { id: string; projectId: string; status: string; progress: number; error: string | null; project: string; media: string; options: string; created: number; ended: number | null; size: number | null }
export interface Options { quality: string; from?: number; to?: number }
interface Run { row: Row; project: Project; media: JobMedia[]; frames: number; size: number; chunks: number; todo: number[]; busy: Map<Worker, number>; partial: Map<number, number>; done: number; tries: number; last: number; saved: number; sound: Promise<void> | null; soundDone: boolean; finishing: boolean; tail: number }
interface Worker { p: ChildProcess; job: number; run?: Run; settle?: (e: string | null) => void; progress?: (n: number) => void }

const Q = {
  add: db.prepare('INSERT INTO exports(id,projectId,status,progress,project,media,options,created) VALUES(?,?,?,0,?,?,?,?)'),
  use: db.prepare('INSERT OR IGNORE INTO export_media VALUES(?,?)'),
  get: db.prepare('SELECT * FROM exports WHERE id=?'),
  progress: db.prepare('UPDATE exports SET progress=?, status=? WHERE id=?'),
  end: db.prepare('UPDATE exports SET status=?, progress=?, error=?, ended=?, size=? WHERE id=?'),
};
export const getExport = (id: string) => Q.get.get(id) as unknown as Row | undefined;
export const exportFile = (id: string) => join(dir.exports, `${id}.mp4`);
const work = (id: string) => join(dir.exports, id);
const LIMIT = Math.max(1, Math.min(4, Math.floor(cpus().length / 3)));
const ACTIVE = 4;

const runs = new Map<string, Run>(), waiting: string[] = [], workers: Worker[] = [], stills: { task: any; ok: () => void; bad: (e: Error) => void }[] = [];
let jobs = 0, closing = false, turn = 0;

export function view(r: Row) {
  const run = runs.get(r.id);
  let progress = r.progress;
  if (run && run.last > progress) { progress = run.last; Q.progress.run(progress, 'running', r.id); } // never report less after a crash
  return { id: r.id, projectId: r.projectId, status: r.status, progress, error: r.error };
}

const jobMedia = (ids: Iterable<string>): JobMedia[] => [...ids].map((id) => { const r = anyRow(id)!; const meta = JSON.parse(r.meta); return { ...toMedia(r), file: mediaFile(id), derived: derived(id), meta, hdrFile: hdrFile(meta.hdr ?? '') }; });

/** Cuts a project down to a part of its timeline by moving everything to the left. */
function cutRange(p: Project, from: number, to: number): Project { return { ...p, range: { from, to } } as Project; }

export function createExport(project: Project, uses: Set<string>, o: Options) {
  const id = newId();
  if (o.from != null || o.to != null) project = cutRange(project, o.from ?? 0, o.to ?? projectDuration(project));
  tx(() => {
    Q.add.run(id, project.id, 'queued', JSON.stringify(project), JSON.stringify([...uses]), JSON.stringify(o), Date.now());
    for (const m of uses) Q.use.run(id, m);
  });
  waiting.push(id); setImmediate(pump);
  return view(getExport(id)!);
}

function begin(id: string) {
  const row = getExport(id); if (!row || !['queued', 'running'].includes(row.status)) return;
  try {
    const project = JSON.parse(row.project) as Project & { range?: { from: number; to: number } }, media = jobMedia(JSON.parse(row.media));
    const all = Math.max(1, compile(project, new Map(media.map((m) => [m.id, m]))).frames), fps = rate(project.fps).value;
    const first = project.range ? Math.min(all - 1, Math.round(project.range.from * fps)) : 0, last = project.range ? Math.min(all, Math.max(first + 1, Math.round(project.range.to * fps))) : all;
    const frames = last - first;
    if (first > 0) shift(project, first / fps);
    delete project.range;
    // the piece size must be the same after a restart, so it only depends on the project
    const size = Math.max(Math.round(fps * 2), Math.min(Math.round(fps * 10), Math.ceil(frames / 8))), chunks = Math.ceil(frames / size);
    mkdirSync(work(id), { recursive: true });
    const have = new Set(readdirSync(work(id))), todo: number[] = []; let done = 0;
    for (let i = 0; i < chunks; i++) if (have.has(`${i}.mp4`)) done += Math.min(size, frames - i * size); else todo.push(i);
    for (const f of have) if (/part|cube/.test(f)) rmSync(join(work(id), f), { force: true });
    const run: Run = { row, project, media, frames, size, chunks, todo, busy: new Map(), partial: new Map(), done, tries: 0, last: row.progress, saved: 0, sound: null, soundDone: false, finishing: false, tail: 0 };
    runs.set(id, run); Q.progress.run(run.last, 'running', id); row.status = 'running';
    const c = compile(project, new Map(media.map((m) => [m.id, m])));
    run.sound = Promise.all([...new Set(c.sounds.map((s) => s.media.id + '|' + s.key))].map((k) => { const [m, key] = k.split('|'); return soundFile(m, key); })).then(() => { run.soundDone = true; pump(); }, (e) => fail(run, `The sound could not be read: ${e.message}`));
  } catch (e) { console.error(e); Q.end.run('failed', row.progress, `The export could not start: ${(e as Error).message}`, Date.now(), null, id); }
}
function shift(p: Project, d: number) {
  for (const k of ['clips', 'audio', 'overlays'] as const) for (const c of p[k] ?? []) c.start -= d;
  for (const k of ['titles', 'shapes', 'captions'] as const) for (const c of p[k] ?? []) { c.start -= d; c.end -= d; }
}

function spawnWorker(): Worker {
  const w: Worker = { p: fork(join(import.meta.dirname, 'worker.ts'), [], { serialization: 'advanced', stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }), job: 0 };
  w.p.on('message', (m: any) => {
    if (m.job !== w.job) return;
    if (m.progress != null) { w.progress?.(m.progress); return; }
    const s = w.settle; w.settle = w.progress = undefined; w.run = undefined; w.job = 0;
    s?.(m.done ? null : m.error); pump();
  });
  w.p.on('exit', () => { workers.splice(workers.indexOf(w), 1); const s = w.settle; w.settle = undefined; if (!closing) { s?.('The render process stopped.'); pump(); } });
  w.p.on('error', () => {});
  workers.push(w); return w;
}
const idle = () => workers.find((w) => !w.settle) ?? (workers.length < LIMIT + 1 ? spawnWorker() : undefined);
function give(w: Worker, task: any, settle: (e: string | null) => void, progress?: (n: number) => void) {
  w.job = ++jobs; w.settle = settle; w.progress = progress; w.p.send({ ...task, job: w.job }, (e) => { if (e) w.p.kill('SIGKILL'); });
}

function update(r: Run) {
  let n = r.done; for (const v of r.partial.values()) n += v;
  const p = Math.min(0.999, 0.95 * (n / r.frames) + 0.05 * r.tail);
  if (p > r.last) r.last = p;
  if (Date.now() - r.saved > 1000 && r.last > r.row.progress) { r.saved = Date.now(); r.row.progress = r.last; Q.progress.run(r.last, 'running', r.row.id); }
}
function fail(r: Run, error: string) {
  if (!runs.delete(r.row.id)) return;
  Q.end.run('failed', r.last, error, Date.now(), null, r.row.id); clean(r); pump();
}
function clean(r: Run) {
  const ws = [...r.busy.keys()]; r.busy.clear();
  const wipe = () => { rmSync(work(r.row.id), { recursive: true, force: true }); sweep(); };
  for (const w of ws) { w.p.send({ type: 'cancel' }); }
  if (ws.length) setTimeout(wipe, 800); else wipe();
}

function step(r: Run, w: Worker): boolean {
  const base = { tmp: work(r.row.id), project: r.project, media: r.media, quality: (JSON.parse(r.row.options) as Options).quality };
  const id = r.row.id, alive = () => runs.get(id) === r;
  if (r.todo.length) {
    const i = r.todo.shift()!, a = i * r.size, b = Math.min(r.frames, a + r.size);
    r.busy.set(w, i); w.run = r;
    give(w, { ...base, type: 'chunk', a, b, out: join(work(id), `${i}.mp4`) }, (e) => {
      r.busy.delete(w); r.partial.delete(i); if (!alive()) return;
      if (e) { if (++r.tries > 3) return fail(r, e); console.error(`Export ${id}, piece ${i}: ${e}`); r.todo.unshift(i); }
      else { r.done += b - a; update(r); }
    }, (n) => { r.partial.set(i, n); update(r); });
    return true;
  }
  if (!r.busy.size && r.soundDone && !r.finishing) {
    r.finishing = true; r.busy.set(w, -1);
    give(w, { ...base, type: 'finish', dir: work(id), chunks: r.chunks, frames: r.frames, out: exportFile(id) }, (e) => {
      r.busy.delete(w); r.finishing = false; if (!alive()) return;
      if (e) { if (++r.tries > 3) return fail(r, e); console.error(`Export ${id}, finish: ${e}`); return; }
      try { syncFile(exportFile(id)); syncDir(dir.exports); } catch (x) { return fail(r, (x as Error).message); }
      Q.end.run('done', 1, null, Date.now(), statSync(exportFile(id)).size, id); runs.delete(id); clean(r);
    }, (n) => { r.tail = n; update(r); });
    return true;
  }
  return false;
}

function pump() {
  if (closing) return;
  while (stills.length) { const w = idle(); if (!w) break; const s = stills.shift()!; give(w, s.task, (e) => (e ? s.bad(new Error(e)) : s.ok())); }
  while (runs.size < ACTIVE && waiting.length) begin(waiting.shift()!);
  // everybody's export moves: pieces are handed out in turn
  for (let going = true; going;) {
    going = false; const list = [...runs.values()];
    for (let i = 0; i < list.length; i++) {
      if (workers.filter((w) => w.settle).length >= LIMIT) return;
      const r = list[(turn + i) % list.length]; if (!r.todo.length && (r.busy.size || !r.soundDone || r.finishing)) continue;
      const w = idle(); if (!w) return;
      if (step(r, w)) { going = true; turn = (turn + i + 1) % Math.max(1, list.length); break; }
    }
  }
}

export function cancelExport(id: string): 'ended' | ReturnType<typeof view> {
  const row = getExport(id)!; if (!['queued', 'running'].includes(row.status)) return 'ended';
  const r = runs.get(id), at = Math.max(row.progress, r?.last ?? 0);
  Q.end.run('cancelled', at, null, Date.now(), null, id);
  const q = waiting.indexOf(id); if (q >= 0) waiting.splice(q, 1);
  if (r) { runs.delete(id); clean(r); } else { rmSync(work(id), { recursive: true, force: true }); sweep(); }
  setImmediate(pump);
  return view(getExport(id)!);
}

export function still(project: Project, uses: Set<string>, time: number, out: string): Promise<void> {
  const media = jobMedia(uses), c = compile(project, new Map(media.map((m) => [m.id, m])));
  const frame = Math.max(0, Math.min(Math.max(0, c.frames - 1), Math.floor(time * c.fps + 0.01)));
  return new Promise((ok, bad) => { stills.push({ task: { type: 'still', frame, out, tmp: dir.tmp, project, media, quality: '' }, ok, bad }); pump(); });
}

export function resumeExports() {
  const rows = db.prepare(`SELECT id,status FROM exports WHERE status IN('queued','running') ORDER BY (status='queued'), seq`).all() as { id: string }[];
  waiting.push(...rows.map((r) => r.id));
  const keep = new Set((db.prepare(`SELECT id FROM exports WHERE status IN('queued','running','done')`).all() as { id: string }[]).map((r) => r.id));
  for (const f of readdirSync(dir.exports)) if (!keep.has(f.split('.')[0]) || /\.part\./.test(f)) rmSync(join(dir.exports, f), { recursive: true, force: true });
  for (const id of keep) if (existsSync(exportFile(id))) rmSync(work(id), { recursive: true, force: true });
  setImmediate(pump);
}
export function stopExports() { closing = true; for (const w of workers) w.p.kill('SIGTERM'); }
export type { Task };
