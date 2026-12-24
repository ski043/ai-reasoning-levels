import type { ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ExportJob, ExportStatus, Project } from '../shared/types.js';
import { extractReferencedMediaIds } from '../shared/validation.js';
import { EXPORTS_DIR } from './config.js';
import { getDb } from './db.js';
import { getMediaRowById, rowToMediaItem } from './media.js';
import { getProjectById } from './projects.js';
import { renderProjectToMp4, type SnapshotMediaEntry } from './renderer.js';

interface ExportRow {
  id: string;
  project_id: string;
  status: ExportStatus;
  progress: number;
  error: string | null;
  snapshot_json: string;
  media_manifest_json: string;
  output_path: string;
  created_at: number;
  updated_at: number;
}

function rowToExportJob(row: ExportRow): ExportJob {
  return {
    id: row.id,
    projectId: row.project_id,
    status: row.status,
    progress: Number(row.progress),
    error: row.error,
  };
}

const MAX_CONCURRENT_EXPORTS = 2;
const queue: string[] = [];
const runningProcesses = new Map<string, ChildProcess>();
const cancelledIds = new Set<string>();
let activeCount = 0;
let shuttingDown = false;

export function getExportRowById(id: string): ExportRow | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM exports WHERE id = ?')
    .get(id) as unknown as ExportRow | undefined;
  return row ?? null;
}

export function getExportById(id: string): ExportJob | null {
  const row = getExportRowById(id);
  return row ? rowToExportJob(row) : null;
}

export function listExportsForProject(projectId: string): ExportJob[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM exports WHERE project_id = ? ORDER BY created_at DESC')
    .all(projectId) as unknown as ExportRow[];
  return rows.map(rowToExportJob);
}

function cleanupSnapshotMedia(exportId: string): void {
  const dir = path.join(EXPORTS_DIR, exportId);
  const mediaSnapDir = path.join(dir, 'media');
  const workDir = path.join(dir, 'work');
  try {
    fs.rmSync(mediaSnapDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
  try {
    fs.rmSync(workDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

export function startExport(
  projectId: string
): { ok: true; job: ExportJob } | { ok: false; status: number; error: string } {
  const project = getProjectById(projectId);
  if (!project) {
    return { ok: false, status: 404, error: 'Project not found' };
  }

  const exportId = crypto.randomUUID();
  const exportDir = path.join(EXPORTS_DIR, exportId);
  const snapMediaDir = path.join(exportDir, 'media');
  fs.mkdirSync(snapMediaDir, { recursive: true });

  // Snapshot every referenced media file via hardlink (fallback copy) so even if project AND media are deleted later, export still completes!
  const referencedIds = extractReferencedMediaIds(project);
  const mediaManifest: Record<string, SnapshotMediaEntry> = {};

  for (const mediaId of referencedIds) {
    const mediaRow = getMediaRowById(mediaId);
    if (!mediaRow || !fs.existsSync(mediaRow.file_path)) {
      fs.rmSync(exportDir, { recursive: true, force: true });
      return { ok: false, status: 400, error: `Referenced media "${mediaId}" is missing` };
    }
    const ext = path.extname(mediaRow.file_path);
    const snapPath = path.join(snapMediaDir, `${mediaId}${ext}`);
    try {
      fs.linkSync(mediaRow.file_path, snapPath);
    } catch {
      fs.copyFileSync(mediaRow.file_path, snapPath);
    }
    mediaManifest[mediaId] = {
      meta: rowToMediaItem(mediaRow),
      path: snapPath,
    };
  }

  const outputPath = path.join(exportDir, 'output.mp4');
  const now = Date.now();
  const db = getDb();
  db.prepare(
    `INSERT INTO exports (
      id, project_id, status, progress, error, snapshot_json, media_manifest_json, output_path, created_at, updated_at
    ) VALUES (?, ?, 'queued', 0, NULL, ?, ?, ?, ?, ?)`
  ).run(
    exportId,
    projectId,
    JSON.stringify(project),
    JSON.stringify(mediaManifest),
    outputPath,
    now,
    now
  );

  enqueueExport(exportId);

  return {
    ok: true,
    job: {
      id: exportId,
      projectId,
      status: 'queued',
      progress: 0,
      error: null,
    },
  };
}

export function cancelExport(
  id: string
): { ok: true; job: ExportJob } | { ok: false; status: number; error: string } {
  const row = getExportRowById(id);
  if (!row) {
    return { ok: false, status: 404, error: 'Export not found' };
  }
  if (row.status === 'done' || row.status === 'failed' || row.status === 'cancelled') {
    return { ok: false, status: 409, error: `Export has already ended with status "${row.status}"` };
  }

  cancelledIds.add(id);

  // Remove from pending queue if queued
  const qIdx = queue.indexOf(id);
  if (qIdx !== -1) queue.splice(qIdx, 1);

  // Kill running ffmpeg process if active
  const proc = runningProcesses.get(id);
  if (proc) {
    try {
      proc.kill('SIGTERM');
      setTimeout(() => {
        try {
          if (!proc.killed) proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, 1500);
    } catch {
      // ignore
    }
  }

  const now = Date.now();
  const db = getDb();
  db.prepare(`UPDATE exports SET status = 'cancelled', error = NULL, updated_at = ? WHERE id = ?`).run(
    now,
    id
  );
  cleanupSnapshotMedia(id);
  try {
    if (fs.existsSync(row.output_path)) fs.unlinkSync(row.output_path);
    if (fs.existsSync(`${row.output_path}.tmp.mp4`)) fs.unlinkSync(`${row.output_path}.tmp.mp4`);
  } catch {
    // ignore
  }

  const updated = getExportById(id)!;
  return { ok: true, job: updated };
}

function enqueueExport(id: string): void {
  if (!queue.includes(id)) {
    queue.push(id);
  }
  pumpQueue();
}

function pumpQueue(): void {
  if (shuttingDown) return;
  while (activeCount < MAX_CONCURRENT_EXPORTS && queue.length > 0) {
    const id = queue.shift()!;
    if (cancelledIds.has(id)) continue;
    activeCount++;
    void runExportWorker(id).finally(() => {
      activeCount--;
      runningProcesses.delete(id);
      pumpQueue();
    });
  }
}

async function runExportWorker(exportId: string): Promise<void> {
  const row = getExportRowById(exportId);
  if (!row || row.status === 'cancelled' || row.status === 'done' || cancelledIds.has(exportId)) {
    return;
  }

  const db = getDb();
  let lastProgress = Math.max(0, Number(row.progress) || 0);
  db.prepare(`UPDATE exports SET status = 'running', error = NULL, updated_at = ? WHERE id = ? AND status IN ('queued', 'running')`).run(
    Date.now(),
    exportId
  );

  const project = JSON.parse(row.snapshot_json) as Project;
  const mediaManifest = JSON.parse(row.media_manifest_json) as Record<string, SnapshotMediaEntry>;
  const workDir = path.join(EXPORTS_DIR, exportId, 'work');

  try {
    await renderProjectToMp4({
      project,
      mediaManifest,
      workDir,
      outputPath: row.output_path,
      onSpawn: (child) => {
        runningProcesses.set(exportId, child);
        if (cancelledIds.has(exportId) || shuttingDown) {
          try {
            child.kill('SIGTERM');
          } catch {
            // ignore
          }
        }
      },
      onProgress: (p) => {
        if (cancelledIds.has(exportId) || shuttingDown) return;
        const clamped = Math.max(lastProgress, Math.min(0.99, Math.round(p * 1000) / 1000));
        if (clamped > lastProgress) {
          lastProgress = clamped;
          try {
            db.prepare(`UPDATE exports SET progress = ?, updated_at = ? WHERE id = ? AND status = 'running'`).run(
              lastProgress,
              Date.now(),
              exportId
            );
          } catch {
            // ignore if shutting down
          }
        }
      },
      isCancelled: () => cancelledIds.has(exportId) || shuttingDown,
    });

    if (cancelledIds.has(exportId)) {
      cleanupSnapshotMedia(exportId);
      return;
    }

    if (shuttingDown) {
      // Leave status as 'running' in DB so next startup resumes cleanly!
      return;
    }

    db.prepare(`UPDATE exports SET status = 'done', progress = 1, error = NULL, updated_at = ? WHERE id = ? AND status = 'running'`).run(
      Date.now(),
      exportId
    );
    cleanupSnapshotMedia(exportId);
  } catch (err) {
    if (cancelledIds.has(exportId)) {
      cleanupSnapshotMedia(exportId);
      return;
    }
    if (shuttingDown) {
      // Server stopped mid-export: keep row as 'running' so next startup resumes and finishes it!
      return;
    }
    const message = err instanceof Error ? err.message : 'Export rendering failed';
    try {
      db.prepare(`UPDATE exports SET status = 'failed', error = ?, updated_at = ? WHERE id = ? AND status = 'running'`).run(
        message,
        Date.now(),
        exportId
      );
    } catch {
      // ignore
    }
    cleanupSnapshotMedia(exportId);
  }
}

/**
 * Called on server boot to resume any exports that were queued or running before a crash/restart.
 */
export function recoverInterruptedExports(): void {
  const db = getDb();
  const rows = db
    .prepare(`SELECT id, output_path FROM exports WHERE status IN ('queued', 'running') ORDER BY created_at ASC`)
    .all() as unknown as Array<{ id: string; output_path: string }>;

  for (const row of rows) {
    // Clean partial tmp output before re-running
    try {
      if (fs.existsSync(`${row.output_path}.tmp.mp4`)) {
        fs.unlinkSync(`${row.output_path}.tmp.mp4`);
      }
      const workDir = path.join(EXPORTS_DIR, row.id, 'work');
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    // Keep existing progress monotonically (or 0 if never started) and re-queue!
    db.prepare(`UPDATE exports SET status = 'queued', updated_at = ? WHERE id = ?`).run(Date.now(), row.id);
    enqueueExport(row.id);
  }
}

export function shutdownExports(): void {
  shuttingDown = true;
  queue.length = 0;
  for (const [, proc] of runningProcesses) {
    try {
      proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  runningProcesses.clear();
}
