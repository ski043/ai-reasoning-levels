import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { mediaOf } from '../../shared/model/schema.ts';
import type { ExportDetails, ExportFormat, ExportQuality, ExportSettings, ExportStatus, Project } from '../../shared/model/types.ts';
import { measurementsOf } from '../../shared/render/steady.ts';
import { heardOf } from '../../shared/timeline/clip.ts';
import { compileProject } from '../../shared/timeline/compile.ts';
import { exactFps, fpsToRational } from '../../shared/timeline/time.ts';
import { config, dirs, log, warn } from '../config.ts';
import type { Database } from '../db.ts';
import { HttpError, notFound } from '../errors.ts';
import { ffmpeg, track } from '../ffmpeg.ts';
import { commitFile, flush, listDir, removeQuietly } from '../files.ts';
import { imageOf, readablePath, readableSource, soundOf } from '../media/derive.ts';
import { cacheDir, type Library, type StoredMedia } from '../media/library.ts';
import { motionOf } from '../media/motion.ts';
import { metadata, timescale } from './encode.ts';
import { extensionOf, isSoundOnly, pieceName, soundName, type FromWorker, type RenderJob, type RenderMedia, type ToWorker } from './protocol.ts';

/**
 * Exports are cut into pieces of a few seconds. Finished pieces stay on the
 * disk, so an export that was interrupted continues where it stopped.
 */

type ExportRow = {
  id: string; project_id: string; status: string; progress: number; error: string | null; name: string; doc: string; media: string; settings: string;
  width: number; height: number; duration: number; size: number | null; extension: string; created_at: number; finished_at: number | null;
};

interface Settings {
  format: ExportFormat;
  quality: ExportQuality;
  from: number;
  to: number;
}

interface Piece {
  from: number;
  to: number;
  state: 'todo' | 'busy' | 'done';
  tries: number;
}

interface Active {
  id: string;
  job: RenderJob;
  pieces: Piece[];
  sound: Piece;
  /** Pictures and seconds of sound that are ready. */
  pictures: number;
  seconds: number;
  progress: number;
  savedAt: number;
  prepared: boolean;
  ended: boolean;
  abort: AbortController;
  turn: number;
}

interface Task {
  active: Active;
  /** -1 is the sound. */
  index: number;
  made: number;
}

const FORMATS: ExportFormat[] = ['mp4', 'hevc', 'prores', 'gif', 'mp3', 'wav'];
const QUALITIES: ExportQuality[] = ['draft', 'standard', 'high'];
const MOST_ACTIVE = 6;
const POOL = Math.min(4, Math.max(2, Math.floor(config.cores / 3)));
const TRIES = 3;
const IDLE = 60_000;
const WORKER = path.join(import.meta.dirname, import.meta.filename.endsWith('.ts') ? 'worker.ts' : 'worker.mjs');
const DISK_FULL = 'The disk of the server is full.';

/** One render process and what it is doing. */
class Renderer {
  readonly child: ChildProcess;
  ready = false;
  task: Task | null = null;
  known: string[] = [];
  last: { id: string; index: number } | null = null;
  idle: NodeJS.Timeout | undefined;

  constructor(onMessage: (r: Renderer, m: FromWorker) => void, onExit: (r: Renderer) => void) {
    this.child = track(fork(WORKER, [], { serialization: 'advanced', stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }));
    this.child.on('message', (m) => onMessage(this, m as FromWorker));
    this.child.on('exit', () => onExit(this));
    this.child.on('error', (error) => warn('Render process:', error.message));
  }

  send(message: ToWorker): void {
    this.child.send(message, () => undefined);
  }
}

export class Exports {
  private db: Database;
  private library: Library;
  private active = new Map<string, Active>();
  private waiting: string[] = [];
  private pool: Renderer[] = [];
  private clock = 0;
  private closing = false;

  constructor(db: Database, library: Library) {
    this.db = db;
    this.library = library;
  }

  // ---- what the API needs ----------------------------------------------------

  private row(id: string): ExportRow {
    const row = this.db.get<ExportRow>('SELECT * FROM exports WHERE id = ?', id);
    if (!row) throw notFound('export');
    return row;
  }

  private view(row: ExportRow): ExportDetails {
    const settings = JSON.parse(row.settings) as Settings;
    return {
      id: row.id, projectId: row.project_id, status: row.status as ExportStatus, progress: this.active.get(row.id)?.progress ?? row.progress, error: row.error,
      name: row.name, format: settings.format, width: row.width, height: row.height, duration: row.duration, size: row.size, createdAt: row.created_at, finishedAt: row.finished_at,
    };
  }

  get(id: string): ExportDetails {
    return this.view(this.row(id));
  }

  list(projectId: string | null): ExportDetails[] {
    const rows = projectId === null
      ? this.db.all<ExportRow>('SELECT * FROM exports ORDER BY seq DESC')
      : this.db.all<ExportRow>('SELECT * FROM exports WHERE project_id = ? ORDER BY seq DESC', projectId);
    return rows.map((row) => this.view(row));
  }

  private finalPath(row: Pick<ExportRow, 'id' | 'extension'>): string {
    return path.join(dirs.exports, `${row.id}.${row.extension}`);
  }

  file(id: string): { file: string; name: string } {
    const row = this.row(id);
    if (row.status !== 'done') {
      const why = { queued: 'has not started yet', running: 'is still running', failed: 'failed', cancelled: 'was cancelled' }[row.status] ?? 'is not done';
      throw new HttpError(409, `There is no video to download, because this export ${why}.`);
    }
    return { file: this.finalPath(row), name: `${row.name.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Video'}.${row.extension}` };
  }

  create(project: Project, wishes: ExportSettings): ExportDetails {
    const settings = wishes ?? {};
    const format = settings.format ?? 'mp4';
    const quality = settings.quality ?? 'standard';
    if (!FORMATS.includes(format)) throw new HttpError(400, `“format” must be one of ${FORMATS.join(', ')}.`);
    if (!QUALITIES.includes(quality)) throw new HttpError(400, `“quality” must be one of ${QUALITIES.join(', ')}.`);
    const compiled = compileProject(project, this.library.lookup);
    let from = 0;
    let to = compiled.frames;
    if (settings.range) {
      const { from: a, to: b } = settings.range;
      if (typeof a !== 'number' || typeof b !== 'number' || !(b > a) || a < 0) throw new HttpError(400, 'The range to export is not valid.');
      from = Math.min(to, Math.round(a * compiled.fps));
      to = Math.min(to, Math.round(b * compiled.fps));
    }
    if (to <= from) throw new HttpError(400, 'There is nothing to export yet. Add a clip, a sound or a title first.');
    let { width, height } = project;
    if (settings.height !== undefined) {
      if (!Number.isInteger(settings.height) || settings.height < 16 || settings.height > 8192) throw new HttpError(400, '“height” must be a whole number from 16 to 8192.');
      if (settings.height !== height) {
        width = Math.max(2, Math.round((width * settings.height) / height / 2) * 2);
        height = Math.max(2, Math.round(settings.height / 2) * 2);
        if (width > 8192) throw new HttpError(400, 'The picture would be too wide.');
      }
    }
    const id = randomUUID();
    const media = [...mediaOf(project)].map((m) => this.library.find(m)).filter((m): m is StoredMedia => !!m);
    const stored: Settings = { format, quality, from, to };
    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO exports (id, project_id, status, progress, error, name, doc, media, settings, width, height, duration, size, extension, created_at)
         VALUES (?, ?, 'queued', 0, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        id, project.id, project.name, JSON.stringify(project), JSON.stringify(media), JSON.stringify(stored), width, height, (to - from) / compiled.fps, extensionOf(format), Date.now(),
      );
      for (const m of media) this.db.run('INSERT INTO export_media (export_id, media_id) VALUES (?, ?)', id, m.id);
    });
    this.waiting.push(id);
    const answer = this.get(id);
    setImmediate(() => this.startWaiting());
    return answer;
  }

  async cancel(id: string): Promise<ExportDetails> {
    const changed = this.db.run("UPDATE exports SET status = 'cancelled', finished_at = ?, progress = MAX(progress, ?) WHERE id = ? AND status IN ('queued', 'running')", Date.now(), this.active.get(id)?.progress ?? 0, id);
    const row = this.row(id);
    if (changed === 0) throw new HttpError(409, `This export has already ended (${row.status}).`);
    this.waiting = this.waiting.filter((w) => w !== id);
    this.stop(id);
    void this.clean(id);
    return this.view(row);
  }

  /** Removes an ended export together with its file. */
  async discard(id: string): Promise<void> {
    const row = this.row(id);
    if (row.status === 'queued' || row.status === 'running') throw new HttpError(409, 'This export is still running. Cancel it first.');
    this.db.transaction(() => {
      this.db.run('DELETE FROM export_media WHERE export_id = ?', id);
      this.db.run('DELETE FROM exports WHERE id = ?', id);
    });
    await removeQuietly(this.finalPath(row));
  }

  // ---- life cycle --------------------------------------------------------------

  /** Continues what was not finished when the server stopped. */
  async resume(): Promise<void> {
    const open = this.db.all<ExportRow>("SELECT * FROM exports WHERE status IN ('queued', 'running') ORDER BY (status = 'queued'), seq");
    const ids = new Set(open.map((r) => r.id));
    const files = new Set(this.db.all<{ id: string; extension: string }>("SELECT id, extension FROM exports WHERE status = 'done'").map((r) => `${r.id}.${r.extension}`));
    for (const name of await listDir(dirs.exports)) {
      if (files.has(name) || (name.endsWith('.parts') && ids.has(name.slice(0, -6)))) continue;
      // A complete file whose last database entry is missing is still good.
      if (open.some((r) => name === `${r.id}.${r.extension}`)) continue;
      await removeQuietly(path.join(dirs.exports, name));
    }
    for (const row of open) this.waiting.push(row.id);
    if (open.length > 0) log(`Continuing ${open.length} export${open.length === 1 ? '' : 's'}`);
    this.startWaiting();
  }

  close(): void {
    this.closing = true;
    for (const a of this.active.values()) {
      a.abort.abort();
      this.saveProgress(a, true);
    }
    for (const r of this.pool) r.child.kill('SIGTERM');
  }

  private startWaiting(): void {
    while (!this.closing && this.active.size < MOST_ACTIVE && this.waiting.length > 0) {
      const id = this.waiting.shift()!;
      this.begin(id).catch((error: Error) => this.fail(id, error));
    }
  }

  private partsDir(id: string): string {
    return path.join(dirs.exports, `${id}.parts`);
  }

  private async begin(id: string): Promise<void> {
    const row = this.db.get<ExportRow>("SELECT * FROM exports WHERE id = ? AND status IN ('queued', 'running')", id);
    if (!row || this.active.has(id)) return;
    const settings = JSON.parse(row.settings) as Settings;
    const project = JSON.parse(row.doc) as Project;
    const job: RenderJob = { id, project, media: [], width: row.width, height: row.height, from: settings.from, to: settings.to, format: settings.format, quality: settings.quality, dir: this.partsDir(id) };
    const active: Active = {
      id, job, pieces: [], sound: { from: 0, to: 0, state: 'todo', tries: 0 }, pictures: 0, seconds: 0, progress: row.progress, savedAt: 0, prepared: false, ended: false, abort: new AbortController(), turn: 0,
    };
    this.active.set(id, active);
    this.db.run("UPDATE exports SET status = 'running' WHERE id = ?", id);
    if (existsSync(this.finalPath(row))) return this.complete(active, this.finalPath(row));

    await mkdir(job.dir, { recursive: true });
    for (const name of await listDir(job.dir)) if (name.startsWith('tmp-')) await removeQuietly(path.join(job.dir, name));
    const total = job.to - job.from;
    if (!isSoundOnly(job.format)) {
      const size = await this.pieceSize(job, total);
      for (let at = job.from, i = 0; at < job.to; at += size, i++) {
        const done = existsSync(path.join(job.dir, pieceName(i, job.format)));
        active.pieces.push({ from: at, to: Math.min(job.to, at + size), state: done ? 'done' : 'todo', tries: 0 });
        if (done) active.pictures += Math.min(size, job.to - at);
      }
    }
    if (existsSync(path.join(job.dir, soundName(job.format)))) {
      active.sound.state = 'done';
      active.seconds = row.duration;
    }
    // A GIF is silent.
    if (job.format === 'gif') active.sound.state = 'done';
    job.media = await this.prepareMedia(JSON.parse(row.media) as StoredMedia[], job);
    if (active.ended || this.closing) return;
    active.prepared = true;
    this.report(active);
    this.pump();
    await this.finishIfReady(active);
  }

  /** The cut into pieces is remembered, so it stays the same after a restart. */
  private async pieceSize(job: RenderJob, total: number): Promise<number> {
    const file = path.join(job.dir, 'pieces.json');
    if (existsSync(file)) {
      try { return (JSON.parse(await readFile(file, 'utf8')) as { size: number }).size; } catch { /* it was not written completely */ }
    }
    const fps = exactFps(job.project.fps);
    const size = Math.max(1, Math.round(Math.min(fps * 4, Math.max(fps * 1.5, total / (POOL * 2)))));
    await writeFile(`${file}.tmp`, JSON.stringify({ size }));
    await commitFile(`${file}.tmp`, file);
    return size;
  }

  private async prepareMedia(stored: StoredMedia[], { project, from, to, format }: RenderJob): Promise<RenderMedia[]> {
    const uses = [...project.clips, ...(project.overlays ?? []), ...project.audio].map(heardOf);
    const items = new Map(stored.map((s) => [s.id, this.library.item(this.library.find(s.id) ?? s)]));
    const { main, overlays, fps } = compileProject(project, (id) => items.get(id));
    const shots = isSoundOnly(format) ? [] : [...main, ...overlays];
    return Promise.all(stored.map(async (snapshot): Promise<RenderMedia> => {
      const media = this.library.find(snapshot.id) ?? snapshot;
      const mine = uses.filter((u) => u.mediaId === media.id);
      const file = media.type === 'image' ? '' : await readablePath(media);
      const sound = async (variant: 'plain' | 'clean'): Promise<string | null> => {
        if (!media.source.audio || !mine.some((u) => !u.muted && (variant === 'clean') === !!u.audio?.denoise)) return null;
        const job = soundOf(media, variant);
        await job.finished;
        return job.samples > 0 ? job.file : null;
      };
      const parts = [...new Set(shots.filter((c) => c.media.id === media.id).flatMap((c) => measurementsOf(c, from / fps, to / fps)))];
      const [plain, clean, image] = await Promise.all([
        sound('plain'), sound('clean'), media.type === 'image' ? imageOf(media) : null,
        ...parts.map((n) => motionOf(media, n).catch((error: Error) => { warn(`Movement of ${media.name}:`, error.message); return null; })),
      ]);
      return { item: items.get(media.id)!, source: media.type === 'image' ? media.source : readableSource(media, file), file, image, sound: plain, clean, motion: parts.length > 0 ? cacheDir(media.id) : null };
    }));
  }

  // ---- sharing work among the render processes -----------------------------------

  private pump(): void {
    if (this.closing) return;
    for (;;) {
      const wants = [...this.active.values()].filter((a) => a.prepared && !a.ended && this.hasWork(a));
      if (wants.length === 0) break;
      let renderer = this.pool.find((r) => r.ready && !r.task);
      if (!renderer) {
        // Processes that are starting will ask again when they are ready.
        const starting = this.pool.filter((r) => !r.ready).length;
        const open = wants.reduce((n, a) => n + this.openTasks(a), 0);
        for (let i = starting; this.pool.length < POOL && i < open; i++) this.pool.push(new Renderer(this.onMessage, this.onExit));
        break;
      }
      // Everybody gets the same share: the export with the fewest processes goes first.
      const share = (a: Active) => this.pool.filter((r) => r.task?.active === a).length;
      wants.sort((a, b) => share(a) - share(b) || a.turn - b.turn);
      const active = wants[0];
      // A process that already has the files open continues best.
      const next = this.pool.find((r) => r.ready && !r.task && r.last?.id === active.id && active.pieces[r.last.index + 1]?.state === 'todo');
      if (next) renderer = next;
      this.assign(renderer, active);
    }
  }

  private openTasks(a: Active): number {
    return a.pieces.filter((p) => p.state === 'todo').length + (a.sound.state === 'todo' ? 1 : 0);
  }

  private hasWork(a: Active): boolean {
    return a.sound.state === 'todo' || a.pieces.some((p) => p.state === 'todo');
  }

  private choose(renderer: Renderer, a: Active): number {
    if (a.sound.state === 'todo') return -1;
    if (renderer.last?.id === a.id && a.pieces[renderer.last.index + 1]?.state === 'todo') return renderer.last.index + 1;
    // Otherwise it starts in the longest open stretch, away from where others work.
    let best = { start: -1, length: 0 };
    for (let i = 0; i < a.pieces.length; i++) {
      if (a.pieces[i].state !== 'todo') continue;
      let j = i;
      while (j < a.pieces.length && a.pieces[j].state === 'todo') j++;
      if (j - i > best.length) best = { start: i, length: j - i };
      i = j;
    }
    const followed = best.start > 0 && a.pieces[best.start - 1].state === 'busy';
    return followed ? best.start + Math.floor(best.length / 2) : best.start;
  }

  private assign(renderer: Renderer, active: Active): void {
    const index = this.choose(renderer, active);
    const piece = index < 0 ? active.sound : active.pieces[index];
    piece.state = 'busy';
    active.turn = ++this.clock;
    clearTimeout(renderer.idle);
    renderer.task = { active, index, made: 0 };
    renderer.last = index < 0 ? null : { id: active.id, index };
    if (!renderer.known.includes(active.id)) {
      while (renderer.known.length >= 3) renderer.send({ type: 'forget', id: renderer.known.shift()! });
      renderer.send({ type: 'job', job: active.job });
    }
    renderer.known = [...renderer.known.filter((k) => k !== active.id), active.id];
    renderer.send(index < 0 ? { type: 'audio', id: active.id } : { type: 'video', id: active.id, index, from: piece.from, to: piece.to });
  }

  private onMessage = (renderer: Renderer, message: FromWorker): void => {
    if (message.type === 'ready') {
      renderer.ready = true;
      this.pump();
      return;
    }
    const { task } = renderer;
    if (!task) return;
    const { active, index } = task;
    if (message.type === 'progress') {
      task.made += message.amount;
      if (index < 0) active.seconds += message.amount;
      else active.pictures += message.amount;
      this.report(active);
      return;
    }
    renderer.task = null;
    const piece = index < 0 ? active.sound : active.pieces[index];
    if (message.type === 'done') {
      piece.state = 'done';
      void this.finishIfReady(active).catch((error: Error) => this.fail(active.id, error));
    } else this.retry(task, message.message);
    this.rest(renderer);
    this.pump();
  };

  private onExit = (renderer: Renderer): void => {
    clearTimeout(renderer.idle);
    this.pool = this.pool.filter((r) => r !== renderer);
    if (this.closing) return;
    if (renderer.task && !renderer.task.active.ended) {
      warn(`A render process ended unexpectedly (${renderer.child.exitCode ?? renderer.child.signalCode})`);
      this.retry(renderer.task, 'The render process ended unexpectedly.');
    }
    renderer.task = null;
    this.pump();
  };

  private rest(renderer: Renderer): void {
    clearTimeout(renderer.idle);
    renderer.idle = setTimeout(() => { if (!renderer.task) renderer.child.kill('SIGTERM'); }, IDLE);
    renderer.idle.unref();
  }

  private retry({ active, index, made }: Task, message: string): void {
    if (active.ended) return;
    const piece = index < 0 ? active.sound : active.pieces[index];
    if (index < 0) active.seconds -= made;
    else active.pictures -= made;
    piece.tries++;
    piece.state = 'todo';
    warn(`Export ${active.id}, ${index < 0 ? 'sound' : `piece ${index}`}, try ${piece.tries}:`, message);
    if (piece.tries >= TRIES || message === DISK_FULL) this.fail(active.id, new Error(message));
  }

  // ---- progress and endings ----------------------------------------------------------

  private report(a: Active): void {
    const { job } = a;
    const total = job.to - job.from;
    const video = isSoundOnly(job.format) ? 0 : 0.9;
    const seconds = total / exactFps(job.project.fps);
    const value = (a.prepared ? 0.02 : 0) + video * Math.min(1, a.pictures / total) + (0.96 - video) * Math.min(1, a.seconds / seconds);
    // It never moves back, also when a piece has to be made again.
    a.progress = Math.max(a.progress, Math.min(0.98, Math.round(value * 1000) / 1000));
    this.saveProgress(a, false);
  }

  private saveProgress(a: Active, now: boolean): void {
    if (!now && Date.now() - a.savedAt < 2000) return;
    a.savedAt = Date.now();
    this.db.run("UPDATE exports SET progress = MAX(progress, ?) WHERE id = ? AND status = 'running'", a.progress, a.id);
  }

  private async finishIfReady(a: Active): Promise<void> {
    if (a.ended || !a.prepared || a.sound.state !== 'done' || a.pieces.some((p) => p.state !== 'done')) return;
    // Only the first caller goes on.
    a.prepared = false;
    const { job } = a;
    const extension = extensionOf(job.format);
    const result = path.join(job.dir, `result.${extension}`);
    const sound = path.join(job.dir, soundName(job.format));
    const signal = a.abort.signal;
    if (isSoundOnly(job.format)) await ffmpeg(['-i', sound, '-c', 'copy', '-metadata', `title=${job.project.name}`, '-y', result], { signal });
    else {
      const fps = fpsToRational(job.project.fps);
      const at = (frame: number) => Math.round(((frame - job.from) * 1e6 * fps.den) / fps.num);
      const lines = ['ffconcat version 1.0'];
      a.pieces.forEach((p, i) => lines.push(`file '${pieceName(i, job.format)}'`, `duration ${((at(p.to) - at(p.from)) / 1e6).toFixed(6)}`));
      const seconds = at(job.to) / 1e6;
      await writeFile(path.join(job.dir, 'pieces.txt'), `${lines.join('\n')}\n`);
      await writeFile(path.join(job.dir, 'meta.txt'), metadata(job, seconds, job.from / exactFps(job.project.fps)));
      const pieces = ['-f', 'concat', '-safe', '0', '-i', path.join(job.dir, 'pieces.txt')];
      if (job.format === 'gif') {
        const rate = Math.min(20, exactFps(job.project.fps));
        await ffmpeg([...pieces, '-vf', `fps=${rate},split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle`, '-loop', '0', '-y', result], { signal });
      } else {
        await ffmpeg([
          ...pieces, '-i', sound, '-f', 'ffmetadata', '-i', path.join(job.dir, 'meta.txt'), '-map', '0:v:0', '-map', '1:a:0', '-map_metadata', '2', '-map_chapters', '2', '-c', 'copy',
          ...(job.format === 'hevc' ? ['-tag:v', 'hvc1'] : []), '-video_track_timescale', String(timescale(fps)), '-movflags', '+faststart', '-y', result,
        ], { signal });
      }
    }
    if (a.ended) return;
    const target = this.finalPath({ id: a.id, extension });
    await commitFile(result, target);
    await this.complete(a, target);
  }

  private async complete(a: Active, target: string): Promise<void> {
    await flush(dirs.exports);
    const changed = this.db.run("UPDATE exports SET status = 'done', progress = 1, error = NULL, size = ?, finished_at = ? WHERE id = ? AND status = 'running'", statSync(target).size, Date.now(), a.id);
    if (changed === 0) await removeQuietly(target);
    a.progress = 1;
    this.stop(a.id);
    void this.clean(a.id);
  }

  private fail(id: string, error: Error): void {
    const a = this.active.get(id);
    if (a?.ended || this.closing) return;
    warn(`Export ${id} failed:`, error.message);
    const message = error.message === DISK_FULL || /ENOSPC|no space left/i.test(error.message) ? DISK_FULL : `The video could not be made. ${error.message.slice(0, 300)}`;
    this.db.run("UPDATE exports SET status = 'failed', error = ?, finished_at = ?, progress = MAX(progress, ?) WHERE id = ? AND status IN ('queued', 'running')", message, Date.now(), a?.progress ?? 0, id);
    this.stop(id);
    void this.clean(id);
  }

  /** Lets go of an export. Processes that still work on it are replaced. */
  private stop(id: string): void {
    const a = this.active.get(id);
    if (!a) return;
    a.ended = true;
    a.abort.abort(new Error('The export was stopped'));
    this.active.delete(id);
    for (const r of this.pool) {
      if (r.task?.active === a) r.child.kill('SIGTERM');
      else if (r.known.includes(id)) {
        r.known = r.known.filter((k) => k !== id);
        r.send({ type: 'forget', id });
      }
    }
    this.startWaiting();
    this.pump();
  }

  private async clean(id: string): Promise<void> {
    await removeQuietly(this.partsDir(id));
    // An encoder that was just stopped may have written once more.
    setTimeout(() => void removeQuietly(this.partsDir(id)), 3000).unref();
    this.library.collect();
  }
}
