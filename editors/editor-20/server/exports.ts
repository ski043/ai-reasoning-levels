/**
 * The export queue. An export keeps its own copy of the project, is rendered in
 * short pieces that are kept on disk, and carries on after a restart.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CPUS, EXPORT_DIR, TMP_DIR } from './config.ts';
import { q } from './db.ts';
import { bad, commitFile, conflict, exists, newId, notFound, semaphore } from './util.ts';
import { readJson, sendFile, sendJson, type Ctx } from './http.ts';
import { getProject } from './projects.ts';
import { collectGarbage, getRecord, type MediaRecord } from './store.ts';
import { normalizedImage, peaksFile, shuttingDown, variantPcm } from './assets.ts';
import { ffmpeg } from './ffmpeg.ts';
import { runWorker } from './render/jobs.ts';
import { audioSegments, SAMPLE_RATE, variantKey } from '../shared/audiomix.ts';
import { fpsRational, frameCount, mediaItems, projectDuration } from '../shared/timeline.ts';
import type { ExportJob, MediaInfo, Project } from '../shared/types.ts';

const SEGMENT_FRAMES = 150;
const MAX_EXPORTS = 4;
// A render worker with 4K sources needs a gigabyte or more, so a small computer gets fewer.
const workers = Math.max(1, Math.min(5, Math.floor(CPUS / 2), Math.floor(os.totalmem() / 3 / 2 ** 30)));
const renderSlot = semaphore(workers);
const running = new Map<string, AbortController>();

interface Row {
  id: string; project_id: string; status: ExportJob['status']; progress: number; error: string | null;
  snapshot: string; name: string; quality: string; duration: number; created: string;
}
interface Snapshot { project: Project }

const dirOf = (id: string) => path.join(EXPORT_DIR, id);
const fileOf = (id: string) => path.join(dirOf(id), 'video.mp4');

const getRow = (id: string): Row => {
  const row = q<Row>('SELECT * FROM exports WHERE id = ?').get(id);
  if (!row) throw notFound('This export does not exist');
  return row;
};

function api(row: Row): ExportJob {
  let size: number | null = null;
  if (row.status === 'done') { try { size = fs.statSync(fileOf(row.id)).size; } catch { /* removed */ } }
  return {
    id: row.id, projectId: row.project_id, status: row.status, progress: Math.round(row.progress * 10000) / 10000,
    error: row.error, name: row.name, createdAt: row.created, duration: row.duration, size, quality: row.quality,
  };
}

/** Progress is stored and only ever grows. */
function setProgress(id: string, p: number): void {
  q("UPDATE exports SET progress = MAX(progress, ?) WHERE id = ? AND status = 'running'").run(Math.min(0.999, p), id);
}

/** Every media record a project draws on, even ones deleted since the export started. */
export function recordsFor(project: Project): MediaRecord[] {
  const ids = new Set(mediaItems(project).map((c) => c.mediaId));
  return [...ids].map((id) => {
    const rec = getRecord(id, true);
    if (!rec) throw new Error('A file used by this project is missing');
    return rec;
  });
}

export const lookupFor = (records: MediaRecord[]) => {
  const map = new Map(records.map((r) => [r.id, r]));
  return (id: string): MediaInfo | undefined => {
    const r = map.get(id);
    return r && { id, type: r.type, width: r.info.width, height: r.info.height, duration: r.info.duration, hasAudio: r.info.hasAudio };
  };
};

/** Make sure every file a render reads exists. */
export async function prepare(project: Project, records: MediaRecord[]): Promise<void> {
  const byId = new Map(records.map((r) => [r.id, r]));
  for (const rec of records) if (rec.type === 'image') await normalizedImage(rec);
  const segments = audioSegments(project, lookupFor(records));
  const done = new Set<string>();
  for (const s of segments) {
    const key = `${s.mediaId}:${variantKey(s.variant)}`;
    if (done.has(key)) continue;
    done.add(key);
    await variantPcm(byId.get(s.mediaId)!, s.variant);
    if (segments.some((x) => x.duck)) await peaksFile(byId.get(s.mediaId)!);
  }
}

async function render(row: Row, signal: AbortSignal): Promise<void> {
  const { project } = JSON.parse(row.snapshot) as Snapshot;
  const dir = dirOf(row.id);
  await fsp.mkdir(dir, { recursive: true });
  const records = recordsFor(project);
  const check = () => { if (signal.aborted) throw new Error('cancelled'); };
  await prepare(project, records);
  check();
  setProgress(row.id, 0.01);

  const total = frameCount(project);
  const [num, den] = fpsRational(project.fps);
  const parts: Array<{ from: number; to: number; file: string }> = [];
  for (let from = 0; from < total; from += SEGMENT_FRAMES) {
    parts.push({ from, to: Math.min(total, from + SEGMENT_FRAMES), file: path.join(dir, `part-${String(parts.length).padStart(5, '0')}.mp4`) });
  }
  const frames = parts.map((p) => (exists(p.file) ? p.to - p.from : 0));
  const report = () => setProgress(row.id, 0.01 + 0.9 * (frames.reduce((a, b) => a + b, 0) / Math.max(1, total)));
  report();

  // Stop the other pieces as soon as one fails.
  const stop = new AbortController();
  const stopAll = () => stop.abort();
  signal.addEventListener('abort', stopAll, { once: true });
  let failure: Error | null = null;
  const renderPart = async (part: (typeof parts)[number], i: number) => {
    if (stop.signal.aborted) return;
    const tmp = `${part.file}.tmp`;
    for (let attempt = 0; ; attempt++) {
      try {
        await runWorker(
          { type: 'segment', project, media: records, from: part.from, to: part.to, out: tmp, quality: row.quality, threads: Math.max(2, Math.floor(CPUS / workers)) },
          stop.signal,
          (m) => { if (m.frames) { frames[i] = Math.max(frames[i]!, m.frames); report(); } },
        );
        await commitFile(tmp, part.file);
        frames[i] = part.to - part.from;
        report();
        return;
      } catch (err) {
        await fsp.rm(tmp, { force: true });
        if (attempt >= 1 || stop.signal.aborted || shuttingDown) {
          failure ??= err as Error;
          stop.abort();
          return;
        }
      }
    }
  };
  // Each export asks for one worker slot per lane at a time, so that several exports
  // take turns and a short one is not stuck behind a long one.
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < parts.length && !stop.signal.aborted) {
      const i = next++;
      if (!exists(parts[i]!.file)) await renderSlot(() => renderPart(parts[i]!, i));
    }
  }));
  signal.removeEventListener('abort', stopAll);
  check();
  if (failure) throw failure;

  const samples = Math.round((total * den * SAMPLE_RATE) / num);
  const pcm = path.join(dir, 'mix.pcm');
  await runWorker({ type: 'audio', project, media: records, samples, out: pcm }, signal, (m) => { if (m.part) setProgress(row.id, 0.91 + 0.03 * m.part); });
  check();
  setProgress(row.id, 0.94);

  const listFile = path.join(dir, 'parts.txt');
  await fsp.writeFile(listFile, parts.map((p) => `file '${path.basename(p.file)}'\nduration ${(((p.to - p.from) * den) / num).toFixed(6)}`).join('\n') + '\n');
  const tmp = path.join(dir, 'video.tmp.mp4');
  await ffmpeg([
    '-f', 'concat', '-safe', '0', '-i', listFile, '-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '2', '-i', pcm,
    '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
    '-video_track_timescale', String(num >= 1000 ? num : num * 1000), '-movflags', '+faststart', '-metadata', `title=${project.name}`, tmp,
  ], { duration: (total * den) / num, onProgress: (p) => setProgress(row.id, 0.94 + 0.059 * p) });
  check();
  await commitFile(tmp, fileOf(row.id));
  await Promise.all([...parts.map((p) => p.file), pcm, listFile].map((f) => fsp.rm(f, { force: true })));
}

async function runExport(id: string): Promise<void> {
  const controller = new AbortController();
  running.set(id, controller);
  try {
    q("UPDATE exports SET status = 'running', error = NULL WHERE id = ? AND status = 'queued'").run(id);
    const row = getRow(id);
    if (row.status !== 'running') return;
    await render(row, controller.signal);
    q("UPDATE exports SET status = 'done', progress = 1 WHERE id = ? AND status = 'running'").run(id);
  } catch (err) {
    // While shutting down the export stays unfinished and starts again next time.
    if (!shuttingDown && !controller.signal.aborted) {
      console.error(`Export ${id} failed:`, (err as Error).message);
      const message = /ENOSPC|No space left/i.test((err as Error).message) ? 'There is not enough disk space to export' : `Export failed: ${(err as Error).message.slice(0, 300)}`;
      q("UPDATE exports SET status = 'failed', error = ? WHERE id = ? AND status = 'running'").run(message, id);
    }
  } finally {
    running.delete(id);
    if (!shuttingDown) {
      const row = q<Row>('SELECT * FROM exports WHERE id = ?').get(id);
      if (row && (row.status === 'cancelled' || row.status === 'failed')) await fsp.rm(dirOf(id), { recursive: true, force: true });
      void collectGarbage();
      schedule();
    }
  }
}

export function schedule(): void {
  if (shuttingDown) return;
  const queued = q<Row>("SELECT id FROM exports WHERE status = 'queued' ORDER BY seq").all();
  for (const { id } of queued) {
    if (running.size >= MAX_EXPORTS) break;
    if (!running.has(id)) void runExport(id);
  }
}

export function resumeExports(): void {
  q("UPDATE exports SET status = 'queued' WHERE status = 'running'").run();
  schedule();
}

export function stopExports(): void {
  for (const c of running.values()) c.abort();
}

export async function create(ctx: Ctx): Promise<void> {
  const body = await readJson(ctx.req).catch(() => ({}));
  const project = getProject(ctx.params[0]!);
  const duration = projectDuration(project);
  if (!(duration > 0) || frameCount(project) === 0) throw bad('The project is empty, so there is nothing to export');
  if (duration > 6 * 3600) throw bad('The project is too long to export');
  const quality = ['high', 'standard', 'small'].includes(body?.quality) ? body.quality : 'standard';
  const id = newId();
  q('INSERT INTO exports (id, project_id, status, progress, snapshot, name, quality, duration, created) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)')
    .run(id, project.id, 'queued', JSON.stringify({ project } satisfies Snapshot), project.name, quality, duration, new Date().toISOString());
  const response = api(getRow(id));
  setImmediate(schedule);
  sendJson(ctx.res, 202, response);
}

export function get(ctx: Ctx): void {
  sendJson(ctx.res, 200, api(getRow(ctx.params[0]!)));
}

export function list(ctx: Ctx): void {
  const projectId = ctx.params[0] ?? ctx.url.searchParams.get('projectId');
  const rows = projectId
    ? q<Row>('SELECT * FROM exports WHERE project_id = ? ORDER BY seq').all(projectId)
    : q<Row>('SELECT * FROM exports ORDER BY seq').all();
  sendJson(ctx.res, 200, { exports: rows.map(api) });
}

export async function cancel(ctx: Ctx): Promise<void> {
  const row = getRow(ctx.params[0]!);
  if (row.status !== 'queued' && row.status !== 'running') throw conflict('This export has already ended');
  q("UPDATE exports SET status = 'cancelled' WHERE id = ?").run(row.id);
  running.get(row.id)?.abort();
  if (!running.has(row.id)) {
    await fsp.rm(dirOf(row.id), { recursive: true, force: true });
    void collectGarbage();
  }
  sendJson(ctx.res, 200, api(getRow(row.id)));
}

export async function file(ctx: Ctx): Promise<void> {
  const row = getRow(ctx.params[0]!);
  if (row.status !== 'done') throw conflict('This export is not finished');
  const safe = row.name.replace(/[\u0000-\u001f"\\/:*?<>|]/g, ' ').trim() || 'video';
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_');
  const how = ctx.url.searchParams.has('inline') ? 'inline' : 'attachment';
  await sendFile(ctx, fileOf(row.id), { type: 'video/mp4', disposition: `${how}; filename="${ascii}.mp4"; filename*=UTF-8''${encodeURIComponent(safe)}.mp4` });
}

/** One frame of a project at full quality, for thumbnails. */
export async function still(ctx: Ctx): Promise<void> {
  const project = getProject(ctx.params[0]!);
  const t = Number(ctx.url.searchParams.get('t') ?? 0);
  if (!(t >= 0 && t <= 6 * 3600)) throw bad('That moment is outside the project');
  const records = recordsFor(project);
  await prepare(project, records);
  const out = path.join(TMP_DIR, `still-${newId()}.png`);
  try {
    const frame = Math.max(0, Math.min(Math.round(t * project.fps), frameCount(project) - 1));
    await renderSlot(() => runWorker({ type: 'still', project, media: records, frame, out }));
    await sendFile(ctx, out, { type: 'image/png', disposition: `attachment; filename="frame.png"` });
  } finally {
    await fsp.rm(out, { force: true });
  }
}
