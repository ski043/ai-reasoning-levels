// The export queue. Jobs live in the database, so they survive restarts.

import { type ChildProcess, fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { planAudio, variantKey } from '../shared/audio.ts';
import { type Project, frameCount } from '../shared/model.ts';
import { EXPORT_DIR, ROOT } from './config.ts';
import { commitFile, db } from './db.ts';
import { HttpError, notFound, readJson, sendFile, sendJson } from './http.ts';
import { collectDeleted } from './media.ts';
import { type MediaRow, getMediaRow, mediaDir, originalPath, storedInfo, toMediaInfo } from './media-db.ts';
import { track } from './proc.ts';
import { whenReady } from './processing.ts';
import { requireProject } from './projects.ts';
import type { Job, JobMedia } from './render/worker.ts';
import { ensureVariant } from './variants.ts';

type Status = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

interface Row {
  seq: number;
  id: string;
  project_id: string;
  status: Status;
  progress: number;
  error: string | null;
  snapshot: string;
  settings: string;
  attempts: number;
  size: number | null;
  created_at: string;
  finished_at: string | null;
}

interface Settings {
  quality: 'standard' | 'high' | 'max';
  name: string;
}

const QUALITY = {
  standard: { crf: 21, preset: 'fast' },
  high: { crf: 18, preset: 'medium' },
  max: { crf: 15, preset: 'slow' },
};

const CONCURRENCY = 2;
const active = new Map<string, { child: ChildProcess | null }>();
let stopping = false;

const dirOf = (id: string) => path.join(EXPORT_DIR, id);
const outputOf = (id: string) => path.join(dirOf(id), 'video.mp4');

function row(id: string): Row | undefined {
  return db.prepare('SELECT * FROM exports WHERE id = ?').get(id) as unknown as Row | undefined;
}

function requireRow(id: string): Row {
  const r = row(id);
  if (!r) throw notFound('The export');
  return r;
}

function toJson(r: Row) {
  const settings = JSON.parse(r.settings) as Settings;
  return {
    id: r.id,
    projectId: r.project_id,
    status: r.status,
    progress: r.progress,
    error: r.error,
    name: settings.name,
    quality: settings.quality,
    size: r.size,
    createdAt: r.created_at,
    finishedAt: r.finished_at,
  };
}

export async function create(req: IncomingMessage, res: ServerResponse, projectId: string): Promise<void> {
  requireProject(projectId);
  const body = ((await readJson(req, 100_000)) ?? {}) as { quality?: unknown; name?: unknown };
  const project = requireProject(projectId);
  if (!frameCount(project)) throw new HttpError(400, 'There is nothing on the timeline to export.');
  if (frameCount(project) > 60 * 60 * 6 * 60) throw new HttpError(400, 'The video is too long to export (more than 6 hours).');
  const quality = body.quality === 'standard' || body.quality === 'max' ? body.quality : 'high';
  const name = (typeof body.name === 'string' && body.name.trim()) || project.name.trim() || 'video';
  const id = randomUUID();
  db.prepare('INSERT INTO exports (id, project_id, status, progress, snapshot, settings, created_at) VALUES (?, ?, ?, 0, ?, ?, ?)').run(
    id,
    projectId,
    'queued',
    JSON.stringify(project),
    JSON.stringify({ quality, name: name.slice(0, 120) } satisfies Settings),
    new Date().toISOString(),
  );
  sendJson(res, 202, toJson(row(id)!));
  schedule();
}

export function get(res: ServerResponse, id: string): void {
  sendJson(res, 200, toJson(requireRow(id)));
}

export function listFor(res: ServerResponse, projectId: string): void {
  const rows = db.prepare('SELECT * FROM exports WHERE project_id = ? ORDER BY seq').all(projectId) as unknown as Row[];
  sendJson(res, 200, { exports: rows.map(toJson) });
}

export function file(req: IncomingMessage, res: ServerResponse, id: string): void {
  const r = requireRow(id);
  if (r.status !== 'done') {
    throw new HttpError(409, r.status === 'queued' || r.status === 'running' ? 'The export is not finished yet.' : `The export ${r.status === 'failed' ? 'failed' : 'was cancelled'}.`);
  }
  const { name } = JSON.parse(r.settings) as Settings;
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
  sendFile(req, res, outputOf(id), { type: 'video/mp4', download: `${safe}.mp4` });
}

export function cancel(res: ServerResponse, id: string): void {
  const r = requireRow(id);
  if (r.status !== 'queued' && r.status !== 'running') throw new HttpError(409, 'The export has already ended.');
  db.prepare("UPDATE exports SET status = 'cancelled', finished_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  const job = active.get(id);
  if (job?.child) {
    const child = job.child;
    child.kill('SIGTERM');
    setTimeout(() => child.kill('SIGKILL'), 1500).unref();
  } else {
    fs.rmSync(dirOf(id), { recursive: true, force: true });
    collectDeleted();
  }
  sendJson(res, 200, toJson(row(id)!));
}

export function resumeExports(): void {
  db.prepare("UPDATE exports SET status = 'queued' WHERE status = 'running'").run();
  schedule();
}

export function stopExports(): void {
  stopping = true;
  for (const job of active.values()) job.child?.kill('SIGKILL');
}

function schedule(): void {
  while (!stopping && active.size < CONCURRENCY) {
    const busy = [...active.keys()];
    const next = db
      .prepare(`SELECT * FROM exports WHERE status = 'queued' AND id NOT IN (${busy.map(() => '?').join(',') || "''"}) ORDER BY seq LIMIT 1`)
      .get(...busy) as unknown as Row | undefined;
    if (!next) return;
    const job = { child: null as ChildProcess | null };
    active.set(next.id, job);
    execute(next, job)
      .catch((e: Error) => {
        console.error(`Export ${next.id}:`, e.message);
        if (!stopping) finish(next.id, 'failed', e.message);
      })
      .finally(() => {
        active.delete(next.id);
        if (row(next.id)?.status !== 'queued' && !stopping) {
          collectDeleted();
          if (row(next.id)?.status === 'cancelled') fs.rmSync(dirOf(next.id), { recursive: true, force: true });
        }
        schedule();
      });
  }
}

function finish(id: string, status: 'done' | 'failed', error: string | null, size: number | null = null): void {
  db.prepare("UPDATE exports SET status = ?, error = ?, size = ?, progress = CASE WHEN ? = 'done' THEN 1 ELSE progress END, finished_at = ? WHERE id = ? AND status IN ('queued','running')").run(
    status,
    error,
    size,
    status,
    new Date().toISOString(),
    id,
  );
}

function setProgress(id: string, value: number): void {
  // Never goes down, also across restarts.
  db.prepare('UPDATE exports SET progress = ? WHERE id = ? AND progress < ?').run(value, id, value);
}

const cancelled = (id: string) => row(id)?.status === 'cancelled';

async function execute(r: Row, job: { child: ChildProcess | null }): Promise<void> {
  if (r.attempts >= 12) return finish(r.id, 'failed', 'The export was interrupted too many times.');
  db.prepare("UPDATE exports SET status = 'running', attempts = attempts + 1 WHERE id = ?").run(r.id);
  const project = JSON.parse(r.snapshot) as Project;
  const settings = JSON.parse(r.settings) as Settings;
  const out = outputOf(r.id);
  if (fs.existsSync(out)) return finish(r.id, 'done', null, fs.statSync(out).size);

  const ids = new Set([...project.clips, ...(project.overlays ?? []), ...project.audio].map((c) => c.mediaId));
  const rows = new Map<string, MediaRow>();
  for (const id of ids) {
    const m = getMediaRow(id);
    if (!m) throw new Error('A media file used by this export no longer exists.');
    await whenReady(id);
    rows.set(id, getMediaRow(id)!);
  }
  if (cancelled(r.id)) return;

  const media: Record<string, JobMedia> = {};
  for (const [id, m] of rows) {
    const info = storedInfo(m);
    const dir = mediaDir(id);
    media[id] = {
      ...toMediaInfo(m),
      file: originalPath(m),
      video: info.video,
      still: m.type === 'image' ? path.join(dir, 'full.png') : null,
      peaks: m.has_audio ? path.join(dir, 'peaks.bin') : null,
      pcm: {},
    };
  }
  for (const segment of planAudio(project, new Map(Object.entries(media))).segments) {
    media[segment.variant.mediaId]!.pcm[`${segment.variant.mediaId}:${variantKey(segment.variant)}`] = await ensureVariant(segment.variant);
    if (cancelled(r.id)) return;
  }

  const work = path.join(dirOf(r.id), 'work');
  fs.mkdirSync(work, { recursive: true });
  const spec: Job = { dir: work, project, media, ...QUALITY[settings.quality] };

  const result = await new Promise<{ file?: string; error?: string }>((resolve) => {
    const child = track(fork(path.join(ROOT, 'server', 'render', 'worker.ts'), [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }));
    job.child = child;
    let outcome: { file?: string; error?: string } = {};
    child.on('message', (m: { type: string; value?: number; file?: string; message?: string }) => {
      if (m.type === 'progress') setProgress(r.id, Math.min(0.99, m.value!));
      else if (m.type === 'done') outcome = { file: m.file };
      else if (m.type === 'error') outcome = { error: m.message };
    });
    child.once('error', (e) => resolve({ error: e.message }));
    child.once('exit', (code, signal) => {
      job.child = null;
      if (outcome.file || outcome.error) resolve(outcome);
      else resolve({ error: `The renderer stopped unexpectedly (${signal ?? code}).` });
    });
    child.send(spec);
  });

  if (stopping || cancelled(r.id)) return;
  if (result.file) {
    commitFile(result.file, out);
    fs.rmSync(work, { recursive: true, force: true });
    finish(r.id, 'done', null, fs.statSync(out).size);
    return;
  }
  // A crash gets another go (finished parts are kept); a reported error does not repeat differently.
  if (result.error?.startsWith('The renderer stopped unexpectedly') && r.attempts < 2) {
    db.prepare("UPDATE exports SET status = 'queued' WHERE id = ?").run(r.id);
    return;
  }
  finish(r.id, 'failed', result.error ?? 'The export failed.');
  fs.rmSync(work, { recursive: true, force: true });
}
