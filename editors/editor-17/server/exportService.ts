import type { ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { collectProjectMediaIds, getProjectDuration } from '../shared/time.ts';
import type { ExportJob } from '../shared/types.ts';
import { EXPORT_CONCURRENCY, EXPORTS_DIR } from './config.ts';
import {
  type ExportRecord,
  getDb,
  rowToExportRecord,
  rowToMediaRecord,
  rowToProject,
  toPublicExport,
  toPublicMedia,
  withTransaction,
} from './db.ts';
import { type ExportSnapshot, renderProjectExport } from './exportRenderer.ts';
import { HttpError } from './projectService.ts';

interface ActiveJob {
  id: string;
  proc: ChildProcess | null;
  cancelled: boolean;
}

const activeJobs = new Map<string, ActiveJob>();
let shuttingDown = false;
let drainScheduled = false;

function linkOrCopyFile(src: string, dst: string): void {
  try {
    fs.linkSync(src, dst);
  } catch {
    fs.copyFileSync(src, dst);
  }
}

export function startExport(projectId: string): ExportJob {
  const job = withTransaction((db) => {
    const projRow = db
      .prepare('SELECT id, version, name, data_json, created_at, updated_at FROM projects WHERE id = ?')
      .get(projectId) as
      | {
          id: string;
          version: number;
          name: string;
          data_json: string;
          created_at: number;
          updated_at: number;
        }
      | undefined;

    if (!projRow) {
      throw new HttpError(404, `Project "${projectId}" not found`);
    }

    const project = rowToProject(projRow);
    const totalDuration = getProjectDuration(project);
    if (totalDuration <= 0) {
      throw new HttpError(400, 'Project has no clips, audio, or titles to export');
    }

    const exportId = `exp_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const exportDir = path.join(EXPORTS_DIR, exportId);
    const inputsDir = path.join(exportDir, 'inputs');
    fs.mkdirSync(inputsDir, { recursive: true });

    const mediaIds = collectProjectMediaIds(project);
    const mediaMap: ExportSnapshot['mediaMap'] = {};

    const mediaStmt = db.prepare('SELECT * FROM media WHERE id = ?');
    for (const mediaId of mediaIds) {
      const mRow = mediaStmt.get(mediaId) as Parameters<typeof rowToMediaRecord>[0] | undefined;
      if (!mRow) {
        fs.rmSync(exportDir, { recursive: true, force: true });
        throw new HttpError(400, `Project references missing media "${mediaId}"`);
      }
      const rec = rowToMediaRecord(mRow);
      if (!fs.existsSync(rec.filePath)) {
        fs.rmSync(exportDir, { recursive: true, force: true });
        throw new HttpError(400, `Source file for media "${mediaId}" is missing on disk`);
      }
      const ext = path.extname(rec.filePath) || '.bin';
      const inputFilename = `${mediaId}${ext}`;
      linkOrCopyFile(rec.filePath, path.join(inputsDir, inputFilename));
      mediaMap[mediaId] = {
        ...toPublicMedia(rec),
        inputFilename,
      };
    }

    const snapshot: ExportSnapshot = { project, mediaMap };
    const now = Date.now();

    db.prepare(`
      INSERT INTO exports (id, project_id, status, progress, error, snapshot_json, output_path, inputs_dir, created_at, updated_at)
      VALUES (?, ?, 'queued', 0, NULL, ?, NULL, ?, ?, ?)
    `).run(exportId, projectId, JSON.stringify(snapshot), inputsDir, now, now);

    return {
      id: exportId,
      projectId,
      status: 'queued' as const,
      progress: 0,
      error: null,
    };
  });

  scheduleDrain();
  return job;
}

export function getExportOrThrow(exportId: string): ExportRecord {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM exports WHERE id = ?')
    .get(exportId) as Parameters<typeof rowToExportRecord>[0] | undefined;
  if (!row) {
    throw new HttpError(404, `Export "${exportId}" not found`);
  }
  return rowToExportRecord(row);
}

export function listProjectExports(projectId: string): ExportJob[] {
  const db = getDb();
  const exists = db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId);
  if (!exists) {
    throw new HttpError(404, `Project "${projectId}" not found`);
  }
  const rows = db
    .prepare('SELECT * FROM exports WHERE project_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(projectId) as unknown as Array<Parameters<typeof rowToExportRecord>[0]>;
  return rows.map((r) => toPublicExport(rowToExportRecord(r)));
}

export function getExportFilePath(exportId: string): { filePath: string; downloadName: string } {
  const rec = getExportOrThrow(exportId);
  if (rec.status !== 'done' || !rec.outputPath || !fs.existsSync(rec.outputPath)) {
    throw new HttpError(409, `Export "${exportId}" is not done (current status: ${rec.status})`);
  }
  let downloadName = `${exportId}.mp4`;
  try {
    const snap = JSON.parse(rec.snapshotJson) as ExportSnapshot;
    const safeName = (snap.project?.name || 'export')
      .replace(/[^a-zA-Z0-9._ -]/g, '')
      .trim()
      .replace(/\s+/g, '_');
    if (safeName) downloadName = `${safeName}.mp4`;
  } catch {
    // fallback name
  }
  return { filePath: rec.outputPath, downloadName };
}

export function cancelExport(exportId: string): ExportJob {
  const updated = withTransaction((db) => {
    const row = db
      .prepare('SELECT * FROM exports WHERE id = ?')
      .get(exportId) as Parameters<typeof rowToExportRecord>[0] | undefined;
    if (!row) {
      throw new HttpError(404, `Export "${exportId}" not found`);
    }
    const rec = rowToExportRecord(row);
    if (rec.status === 'done' || rec.status === 'failed' || rec.status === 'cancelled') {
      throw new HttpError(409, `Export "${exportId}" has already ended with status "${rec.status}"`);
    }
    const now = Date.now();
    db.prepare(`UPDATE exports SET status = 'cancelled', error = NULL, updated_at = ? WHERE id = ?`).run(
      now,
      exportId
    );
    return {
      id: rec.id,
      projectId: rec.projectId,
      status: 'cancelled' as const,
      progress: rec.progress,
      error: null,
    };
  });

  const active = activeJobs.get(exportId);
  if (active) {
    active.cancelled = true;
    if (active.proc && !active.proc.killed) {
      try {
        active.proc.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  } else {
    cleanupExportWorkDir(exportId, true);
  }

  return updated;
}

function cleanupExportWorkDir(exportId: string, removeAll = false): void {
  const exportDir = path.join(EXPORTS_DIR, exportId);
  try {
    if (removeAll) {
      if (fs.existsSync(exportDir)) fs.rmSync(exportDir, { recursive: true, force: true });
      return;
    }
    for (const sub of ['inputs', 'work', 'output.part.mp4']) {
      const p = path.join(exportDir, sub);
      if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup errors
  }
}

export function recoverPendingExports(): void {
  shuttingDown = false;
  withTransaction((db) => {
    const now = Date.now();
    // Reset interrupted running jobs back to queued without reducing their progress!
    db.prepare(`UPDATE exports SET status = 'queued', updated_at = ? WHERE status = 'running'`).run(now);
  });
  scheduleDrain();
}

export function shutdownExports(): void {
  shuttingDown = true;
  // Kill active ffmpeg processes WITHOUT altering DB status so they automatically resume on next startup!
  for (const job of activeJobs.values()) {
    if (job.proc && !job.proc.killed) {
      try {
        job.proc.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  }
}

function scheduleDrain(): void {
  if (drainScheduled || shuttingDown) return;
  drainScheduled = true;
  setImmediate(() => {
    drainScheduled = false;
    drainQueue();
  });
}

function claimNextQueuedExport(): ExportRecord | null {
  return withTransaction((db) => {
    const row = db
      .prepare(`SELECT * FROM exports WHERE status = 'queued' ORDER BY created_at ASC, rowid ASC LIMIT 1`)
      .get() as Parameters<typeof rowToExportRecord>[0] | undefined;
    if (!row) return null;
    const now = Date.now();
    db.prepare(`UPDATE exports SET status = 'running', updated_at = ? WHERE id = ? AND status = 'queued'`).run(
      now,
      row.id
    );
    return {
      ...rowToExportRecord(row),
      status: 'running',
      updatedAt: now,
    };
  });
}

function drainQueue(): void {
  if (shuttingDown) return;
  while (activeJobs.size < EXPORT_CONCURRENCY && !shuttingDown) {
    const next = claimNextQueuedExport();
    if (!next) break;
    runExportJob(next);
  }
}

function runExportJob(rec: ExportRecord): void {
  const active: ActiveJob = { id: rec.id, proc: null, cancelled: false };
  activeJobs.set(rec.id, active);

  const exportDir = path.join(EXPORTS_DIR, rec.id);
  const inputsDir = rec.inputsDir || path.join(exportDir, 'inputs');
  const workDir = path.join(exportDir, 'work');
  const outputPartPath = path.join(exportDir, 'output.part.mp4');
  const outputFinalPath = path.join(exportDir, 'output.mp4');

  // Ensure clean work dir and remove stale partial output before rendering
  try {
    if (fs.existsSync(workDir)) fs.rmSync(workDir, { recursive: true, force: true });
    if (fs.existsSync(outputPartPath)) fs.unlinkSync(outputPartPath);
    fs.mkdirSync(workDir, { recursive: true });
  } catch {
    // handled below if fails
  }

  let highWaterProgress = rec.progress || 0;
  let lastProgressWrite = 0;

  const persistProgress = (nextProgress: number) => {
    if (shuttingDown || active.cancelled) return;
    const clamped = Math.min(0.99, Math.max(highWaterProgress, nextProgress));
    if (clamped <= highWaterProgress + 0.002) return;
    const now = Date.now();
    if (now - lastProgressWrite < 150) return;
    highWaterProgress = Math.round(clamped * 10000) / 10000;
    lastProgressWrite = now;
    try {
      getDb()
        .prepare(`UPDATE exports SET progress = ?, updated_at = ? WHERE id = ? AND status = 'running'`)
        .run(highWaterProgress, now, rec.id);
    } catch {
      // ignore transient progress write error
    }
  };

  (async () => {
    try {
      const snapshot = JSON.parse(rec.snapshotJson) as ExportSnapshot;
      await renderProjectExport(snapshot, inputsDir, workDir, outputPartPath, {
        onProcess: (proc) => {
          active.proc = proc;
        },
        onProgress: persistProgress,
        isCancelled: () => active.cancelled || shuttingDown,
      });

      if (shuttingDown) return;

      if (active.cancelled) {
        cleanupExportWorkDir(rec.id, true);
        return;
      }

      if (!fs.existsSync(outputPartPath)) {
        throw new Error('FFmpeg completed without writing output MP4');
      }

      fs.renameSync(outputPartPath, outputFinalPath);

      const finalized = withTransaction((db) => {
        const now = Date.now();
        const res = db
          .prepare(
            `UPDATE exports SET status = 'done', progress = 1, error = NULL, output_path = ?, updated_at = ? WHERE id = ? AND status = 'running'`
          )
          .run(outputFinalPath, now, rec.id);
        return res.changes > 0;
      });

      if (finalized) {
        cleanupExportWorkDir(rec.id, false);
      } else {
        // Was cancelled right at the finish line
        cleanupExportWorkDir(rec.id, true);
      }
    } catch (err) {
      if (shuttingDown) {
        // Leave DB row as 'running' so restart picks it up!
        try {
          if (fs.existsSync(outputPartPath)) fs.unlinkSync(outputPartPath);
        } catch {
          // ignore
        }
        return;
      }

      if (active.cancelled) {
        cleanupExportWorkDir(rec.id, true);
        return;
      }

      const message = err instanceof Error ? err.message : 'Export failed unexpectedly';
      withTransaction((db) => {
        const now = Date.now();
        db.prepare(
          `UPDATE exports SET status = 'failed', error = ?, updated_at = ? WHERE id = ? AND status = 'running'`
        ).run(message, now, rec.id);
      });
      cleanupExportWorkDir(rec.id, true);
    } finally {
      activeJobs.delete(rec.id);
      if (!shuttingDown) {
        scheduleDrain();
      }
    }
  })();
}
