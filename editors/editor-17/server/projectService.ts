import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { collectProjectMediaIds } from '../shared/time.ts';
import type { Project, ProjectData } from '../shared/types.ts';
import { validateProjectPayload } from '../shared/validation.ts';
import { getDb, getMediaMap, rowToProject, withTransaction } from './db.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function syncProjectMedia(db: DatabaseSync, projectId: string, projectData: ProjectData): void {
  db.prepare('DELETE FROM project_media WHERE project_id = ?').run(projectId);
  const mediaIds = collectProjectMediaIds(projectData);
  const stmt = db.prepare('INSERT INTO project_media (project_id, media_id) VALUES (?, ?)');
  for (const mediaId of mediaIds) {
    stmt.run(projectId, mediaId);
  }
}

function stripSystemFields(raw: Record<string, unknown>): ProjectData {
  const copy = { ...raw };
  delete copy.id;
  delete copy.version;
  return copy as unknown as ProjectData;
}

export function createProject(rawBody: unknown): Project {
  return withTransaction((db) => {
    const mediaMap = getMediaMap(db);
    const validation = validateProjectPayload(rawBody, mediaMap, { requireVersion: false });
    if (!validation.valid) {
      throw new HttpError(400, validation.error || 'Invalid project data');
    }

    const id = `proj_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const now = Date.now();
    const cleanData = stripSystemFields(rawBody as Record<string, unknown>);
    const dataJson = JSON.stringify(cleanData);

    db.prepare(`
      INSERT INTO projects (id, version, name, data_json, created_at, updated_at)
      VALUES (?, 1, ?, ?, ?, ?)
    `).run(id, cleanData.name, dataJson, now, now);

    syncProjectMedia(db, id, cleanData);

    return {
      ...cleanData,
      id,
      version: 1,
    };
  });
}

export function listProjects(): Project[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, version, name, data_json, created_at, updated_at FROM projects ORDER BY created_at ASC, rowid ASC')
    .all() as unknown as Array<{
      id: string;
      version: number;
      name: string;
      data_json: string;
      created_at: number;
      updated_at: number;
    }>;
  return rows.map(rowToProject);
}

export function getProject(id: string): Project {
  const db = getDb();
  const row = db
    .prepare('SELECT id, version, name, data_json, created_at, updated_at FROM projects WHERE id = ?')
    .get(id) as unknown as
    | {
        id: string;
        version: number;
        name: string;
        data_json: string;
        created_at: number;
        updated_at: number;
      }
    | undefined;
  if (!row) {
    throw new HttpError(404, `Project "${id}" not found`);
  }
  return rowToProject(row);
}

export function updateProject(id: string, rawBody: unknown): Project {
  return withTransaction((db) => {
    const existing = db
      .prepare('SELECT id, version FROM projects WHERE id = ?')
      .get(id) as { id: string; version: number } | undefined;
    if (!existing) {
      throw new HttpError(404, `Project "${id}" not found`);
    }

    const mediaMap = getMediaMap(db);
    const validation = validateProjectPayload(rawBody, mediaMap, { requireVersion: true });
    if (!validation.valid) {
      throw new HttpError(400, validation.error || 'Invalid project data');
    }

    const body = rawBody as Record<string, unknown>;
    const expectedVersion = body.version as number;
    if (existing.version !== expectedVersion) {
      throw new HttpError(
        409,
        `Version conflict: expected version ${expectedVersion}, but current version is ${existing.version}`
      );
    }

    const nextVersion = existing.version + 1;
    const now = Date.now();
    const cleanData = stripSystemFields(body);
    const dataJson = JSON.stringify(cleanData);

    const res = db
      .prepare('UPDATE projects SET version = ?, name = ?, data_json = ?, updated_at = ? WHERE id = ? AND version = ?')
      .run(nextVersion, cleanData.name, dataJson, now, id, expectedVersion);

    if (res.changes === 0) {
      throw new HttpError(409, 'Version conflict: project was modified concurrently');
    }

    syncProjectMedia(db, id, cleanData);

    return {
      ...cleanData,
      id,
      version: nextVersion,
    };
  });
}

export function deleteProject(id: string): void {
  withTransaction((db) => {
    const res = db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    if (res.changes === 0) {
      throw new HttpError(404, `Project "${id}" not found`);
    }
  });
}
