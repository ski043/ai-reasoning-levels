import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Project } from '../shared/model.ts';
import { exactFps, totalFrames, usedMedia } from '../shared/model.ts';
import type { Db } from './db.ts';
import type { MediaRef } from './frames.ts';
import { UserError, moveSafe, type MediaStore } from './media.ts';
import type { Task } from './render-worker.ts';
import { children, run } from './ff.ts';

export interface ExportOptions { quality?: 'high' | 'balanced' | 'small'; height?: number; from?: number; to?: number }
export interface ExportItem { id: string; projectId: string; status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'; progress: number; error: string | null; createdAt: number; finishedAt: number | null; name: string; width: number; height: number; fps: number; duration: number; size: number | null; options: ExportOptions }
interface Piece { key: string; weight: number; progress: number; state: 'todo' | 'busy' | 'done'; tries: number; make: (out: string) => Task; file: string }
interface Active { id: string; pieces: Piece[]; procs: Set<ChildProcess>; total: number; shown: number; saved: number; over: boolean }

const QUALITY = { high: { crf: 17, preset: 'fast' }, balanced: { crf: 21, preset: 'veryfast' }, small: { crf: 26, preset: 'veryfast' } };
const ACTIVE = ['queued', 'running'];

/**
 * Exports are cut into pieces of a few seconds, rendered by a few processes at once and joined at the end.
 * Finished pieces stay on disk, so an export that was interrupted goes on where it stopped.
 */
export class Exporter {
  private db: Db; private media: MediaStore; private dir: string; private active = new Map<string, Active>(); private busy = 0; private stopping = false;
  private slots = Math.max(2, Math.min(6, Math.floor(os.cpus().length / 3))); private together = 4;
  onChange: (e: ExportItem) => void = () => {};

  constructor(db: Db, media: MediaStore, data: string) {
    this.db = db; this.media = media; this.dir = path.join(data, 'exports'); fs.mkdirSync(this.dir, { recursive: true });
    const known = new Set(db.all('SELECT id FROM exports').map((r) => r.id));
    for (const d of fs.readdirSync(this.dir)) if (!known.has(d)) fs.rmSync(path.join(this.dir, d), { recursive: true, force: true });
  }
  resume() { this.media.collect(this.needed()); this.pump(); }

  needed(): Set<string> {
    const s = new Set<string>();
    for (const r of this.db.all(`SELECT media FROM exports WHERE status IN ('queued','running')`)) for (const id of JSON.parse(r.media)) s.add(id);
    return s;
  }
  private item(r: any): ExportItem {
    const o: any = JSON.parse(r.options);
    return { id: r.id, projectId: r.project_id, status: r.status, progress: r.status === 'done' ? 1 : Math.max(r.progress, this.active.get(r.id)?.shown ?? 0), error: r.error ?? null, createdAt: r.created_at, finishedAt: r.finished_at ?? null, ...o.info, size: o.size ?? null, options: o.options };
  }
  get(id: string) { const r = this.db.get('SELECT * FROM exports WHERE id = ?', id); return r && this.item(r); }
  list(projectId?: string) { return (projectId ? this.db.all('SELECT * FROM exports WHERE project_id = ? ORDER BY seq DESC LIMIT 100', projectId) : this.db.all('SELECT * FROM exports ORDER BY seq DESC LIMIT 100')).map((r) => this.item(r)); }
  file(id: string) { return path.join(this.dir, id, 'video.mp4'); }

  static size(p: Project, height?: number): [number, number] {
    if (!height) return [p.width, p.height];
    const k = height / Math.min(p.width, p.height), ev = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2); return [ev(p.width), ev(p.height)];
  }

  start(p: Project, options: ExportOptions): ExportItem {
    if (totalFrames(p) < 1) throw new UserError('There is nothing to export yet. Add a clip, a sound, or a title first.');
    const id = randomUUID(), [width, height] = Exporter.size(p, options.height), [a, b] = this.frames(p, options);
    if (b <= a) throw new UserError('The chosen part of the video is empty.');
    const info = { name: p.name, width, height, fps: p.fps, duration: (b - a) / exactFps(p.fps) };
    this.db.run('INSERT INTO exports (id, project_id, status, doc, media, options, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, p.id, 'queued', JSON.stringify(p), JSON.stringify([...usedMedia(p)]), JSON.stringify({ options, info }), Date.now());
    setImmediate(() => this.pump());
    return this.get(id)!;
  }
  private frames(p: Project, o: ExportOptions): [number, number] {
    const n = totalFrames(p), f = exactFps(p.fps); return [Math.max(0, Math.round((o.from ?? 0) * f)), Math.min(n, o.to === undefined ? n : Math.round(o.to * f))];
  }

  cancel(id: string): ExportItem {
    const e = this.get(id)!; if (!ACTIVE.includes(e.status)) throw new UserError(e.status === 'cancelled' ? 'This export is already cancelled.' : 'This export has already ended.', 409);
    this.finish(id, 'cancelled', null); return this.get(id)!;
  }

  private finish(id: string, status: 'done' | 'failed' | 'cancelled', error: string | null, size?: number) {
    const a = this.active.get(id), row = this.db.get('SELECT * FROM exports WHERE id = ?', id); if (!row || !ACTIVE.includes(row.status)) return;
    const o = JSON.parse(row.options); if (size) o.size = size;
    this.db.run('UPDATE exports SET status = ?, error = ?, progress = ?, options = ?, finished_at = ? WHERE id = ?', status, error, status === 'done' ? 1 : Math.max(row.progress, a?.shown ?? 0), JSON.stringify(o), Date.now(), id);
    if (a) { a.over = true; for (const p of a.procs) p.kill('SIGTERM'); this.active.delete(id); }
    fsp.rm(path.join(this.dir, id, 'parts'), { recursive: true, force: true }).catch(() => {}); if (status !== 'done') fsp.rm(path.join(this.dir, id), { recursive: true, force: true }).catch(() => {});
    this.media.collect(this.needed()); this.onChange(this.get(id)!); this.pump();
  }

  refs(p: Project): Record<string, MediaRef> {
    const out: Record<string, MediaRef> = {};
    for (const id of usedMedia(p)) { const r = this.media.raw(id); if (r) out[id] = r; }
    return out;
  }
  async prepare(p: Project) {
    for (const c of [...p.clips, ...(p.overlays ?? []), ...p.audio]) { const r = this.media.raw(c.mediaId); if (!r?.info.hasAudio) continue; await this.media.ensureSound(c.mediaId); if (c.audioFx?.denoise) await this.media.ensureClean(c.mediaId); }
  }

  private pump() {
    if (this.stopping) return;
    if (this.active.size < this.together) for (const r of this.db.all(`SELECT * FROM exports WHERE status IN ('queued','running') ORDER BY seq`)) {
      if (this.active.size >= this.together) break; if (!this.active.has(r.id)) this.begin(r);
    }
    while (this.busy < this.slots) { // the export with the fewest running pieces gets the next free process
      let best: Active | null = null; for (const a of this.active.values()) if (a.pieces.some((p) => p.state === 'todo') && (!best || a.procs.size < best.procs.size)) best = a;
      if (!best) break; this.launch(best, best.pieces.find((p) => p.state === 'todo')!);
    }
  }

  private async begin(r: any) {
    const id: string = r.id, p: Project = JSON.parse(r.doc), { options }: { options: ExportOptions } = JSON.parse(r.options), parts = path.join(this.dir, id, 'parts');
    const a: Active = { id, pieces: [], procs: new Set(), total: 0, shown: r.progress, saved: r.progress, over: false }; this.active.set(id, a);
    this.db.run(`UPDATE exports SET status = 'running' WHERE id = ?`, id); this.onChange(this.get(id)!);
    try {
      await fsp.mkdir(parts, { recursive: true }); await this.prepare(p); if (a.over) return;
      const [outW, outH] = Exporter.size(p, options.height), [f0, f1] = this.frames(p, options), fps = exactFps(p.fps), q = QUALITY[options.quality ?? 'high'] ?? QUALITY.high;
      const base = { project: p, media: this.refs(p), luts: this.media.luts, outW, outH }, step = Math.round(Math.max(fps * 3, Math.min(fps * 10, (f1 - f0) / (this.slots * 2))));
      const pieces: Piece[] = [{ key: 'sound', weight: (f1 - f0) * 0.03 + 1, file: path.join(parts, 'sound.m4a'), make: (out) => ({ ...base, kind: 'audio', from: f0, to: f1, out }), progress: 0, state: 'todo', tries: 0 }];
      for (let f = f0, i = 0; f < f1; i++) { const to = f1 - f < step * 1.4 ? f1 : f + step, from = f; pieces.push({ key: `part ${i + 1}`, weight: to - from, file: path.join(parts, `${String(i).padStart(5, '0')}.mp4`), make: (out) => ({ ...base, kind: 'video', from, to, ...q, out }), progress: 0, state: 'todo', tries: 0 }); f = to; }
      for (const x of pieces) if (fs.existsSync(x.file)) { x.state = 'done'; x.progress = 1; }
      a.total = pieces.reduce((s, x) => s + x.weight, 0); a.pieces = pieces;
      if (pieces.every((x) => x.state === 'done')) this.join(a); else this.pump();
    } catch (e: any) { if (!a.over && !this.stopping) this.finish(id, 'failed', `The export could not start: ${e.message}`); }
  }

  /** Runs one task in its own process. */
  spawnTask(t: Task, onProgress: (p: number) => void, procs?: Set<ChildProcess>): Promise<void> {
    return new Promise((res, rej) => {
      // Its own process group: Ctrl+C in the terminal reaches only the server, which then stops the workers itself.
      const p = fork(path.join(import.meta.dirname, 'render-worker.ts'), [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], detached: true, execArgv: [] });
      children.add(p); procs?.add(p); let err: string | null = null, ok = false;
      p.on('message', (m: any) => { if (m.progress !== undefined) onProgress(m.progress); if (m.done) ok = true; if (m.error) err = m.error; });
      p.on('error', (e) => { err ??= e.message; });
      p.on('exit', (code, sig) => { children.delete(p); procs?.delete(p); if (ok) res(); else rej(new Error(err ?? `the renderer stopped (${sig ?? code})`)); });
      p.send(t, () => {});
    });
  }

  private launch(a: Active, x: Piece) {
    this.busy++; x.state = 'busy'; x.tries++; const tmp = x.file.replace(/(\.\w+)$/, `.tmp$1`);
    this.spawnTask(x.make(tmp), (p) => { if (p > x.progress) { x.progress = p; this.show(a); } }, a.procs)
      .then(async () => { await moveSafe(tmp, x.file); x.state = 'done'; x.progress = 1; this.show(a); })
      .catch(async (e) => {
        if (a.over || this.stopping) return;
        console.error(`[export ${a.id}] ${x.key}: ${e.message}`);
        if (x.tries >= 3) return this.finish(a.id, 'failed', `The video could not be made: ${e.message}`);
        await new Promise((r) => setTimeout(r, 500 * x.tries)); x.state = 'todo';
      })
      .finally(() => { this.busy--; if (!a.over && !this.stopping && a.pieces.every((y) => y.state === 'done')) this.join(a); this.pump(); });
  }

  private show(a: Active) {
    if (a.over || this.stopping) return;
    const p = Math.min(0.99, (a.pieces.reduce((s, x) => s + x.weight * x.progress, 0) / a.total) * 0.98); if (p <= a.shown) return;
    const step = p - a.saved > 0.02; a.shown = p; if (step) { a.saved = p; this.db.run('UPDATE exports SET progress = ? WHERE id = ?', p, a.id); }
    this.onChange(this.get(a.id)!);
  }

  private async join(a: Active) {
    const parts = path.join(this.dir, a.id, 'parts'), tmp = path.join(this.dir, a.id, 'video.tmp.mp4'), list = path.join(parts, 'list.txt');
    try {
      const vids = a.pieces.slice(1).map((x) => x.file);
      await fsp.writeFile(list, vids.map((f) => `file ${path.basename(f)}`).join('\n'));
      await run('ffmpeg', ['-nostdin', '-v', 'error', ...(vids.length > 1 ? ['-f', 'concat', '-i', list] : ['-i', vids[0]]), '-i', a.pieces[0].file, '-map', '0:v', '-map', '1:a', '-c', 'copy', '-movflags', '+faststart', '-y', tmp]);
      if (a.over || this.stopping) return;
      await moveSafe(tmp, this.file(a.id)); this.finish(a.id, 'done', null, (await fsp.stat(this.file(a.id))).size);
    } catch (e: any) {
      if (a.over || this.stopping) return; console.error(`[export ${a.id}] join: ${e.message}`);
      await fsp.rm(parts, { recursive: true, force: true }).catch(() => {}); this.finish(a.id, 'failed', `The finished parts could not be joined: ${e.message}`);
    }
  }

  /** One finished picture of a project in full size, as PNG. */
  async still(p: Project, time: number): Promise<Buffer> {
    const out = path.join(this.media.tmp, `${randomUUID()}.png`);
    await this.spawnTask({ project: p, media: this.refs(p), luts: this.media.luts, outW: p.width, outH: p.height, kind: 'still', frame: Math.floor(time * exactFps(p.fps) + 1e-3), out }, () => {});
    const b = await fsp.readFile(out); fsp.rm(out, { force: true }).catch(() => {}); return b;
  }
  /** Leaves everything as it is on disk; resume() continues after the next start. */
  stop() { this.stopping = true; for (const a of this.active.values()) for (const p of a.procs) p.kill('SIGTERM'); }
}
