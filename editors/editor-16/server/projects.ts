import crypto from 'node:crypto';
import type { Project, ProjectData } from '../shared/types.js';
import { extractReferencedMediaIds, validateProjectData } from '../shared/validation.js';
import { getDb, runInTransaction } from './db.js';
import { getMediaMap } from './media.js';

interface ProjectRow {
  id: string;
  version: number;
  name: string;
  data_json: string;
  created_at: number;
  updated_at: number;
}

function rowToProject(row: ProjectRow): Project {
  const data = JSON.parse(row.data_json) as ProjectData;
  return {
    ...data,
    id: row.id,
    version: row.version,
    name: row.name,
  };
}

export function listProjects(): Project[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM projects ORDER BY created_at ASC, rowid ASC')
    .all() as unknown as ProjectRow[];
  return rows.map(rowToProject);
}

export function getProjectById(id: string): Project | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM projects WHERE id = ?')
    .get(id) as unknown as ProjectRow | undefined;
  return row ? rowToProject(row) : null;
}

export function isMediaUsedByAnyProject(mediaId: string): boolean {
  const projects = listProjects();
  for (const p of projects) {
    if (extractReferencedMediaIds(p).has(mediaId)) {
      return true;
    }
  }
  return false;
}

export function createProject(
  body: unknown
): { ok: true; project: Project } | { ok: false; status: number; error: string } {
  const mediaMap = getMediaMap();
  const validation = validateProjectData(body, mediaMap);
  if (!validation.ok) {
    return { ok: false, status: 400, error: validation.error };
  }

  // Strip id/version if caller accidentally included them in POST
  const cleanData = { ...validation.value } as Record<string, unknown>;
  delete cleanData.id;
  delete cleanData.version;

  const id = crypto.randomUUID();
  const now = Date.now();
  const db = getDb();
  db.prepare(
    `INSERT INTO projects (id, version, name, data_json, created_at, updated_at)
     VALUES (?, 1, ?, ?, ?, ?)`
  ).run(id, validation.value.name, JSON.stringify(cleanData), now, now);

  return {
    ok: true,
    project: {
      ...(cleanData as unknown as ProjectData),
      id,
      version: 1,
    },
  };
}

export function updateProject(
  id: string,
  body: unknown
): { ok: true; project: Project } | { ok: false; status: number; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: 'Request body must be a JSON object' };
  }

  const raw = body as Record<string, unknown>;
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) {
    return { ok: false, status: 400, error: 'Project version must be a positive integer' };
  }
  const expectedVersion = raw.version;

  const mediaMap = getMediaMap();
  const validation = validateProjectData(body, mediaMap);
  if (!validation.ok) {
    return { ok: false, status: 400, error: validation.error };
  }

  const cleanData = { ...validation.value } as Record<string, unknown>;
  delete cleanData.id;
  delete cleanData.version;

  return runInTransaction((db) => {
    const existing = db
      .prepare('SELECT id, version FROM projects WHERE id = ?')
      .get(id) as unknown as { id: string; version: number } | undefined;

    if (!existing) {
      return { ok: false as const, status: 404, error: 'Project not found' };
    }
    if (existing.version !== expectedVersion) {
      return {
        ok: false as const,
        status: 409,
        error: `Version conflict: expected version ${existing.version}, got ${expectedVersion}`,
      };
    }

    const nextVersion = existing.version + 1;
    const now = Date.now();
    const res = db
      .prepare(
        `UPDATE projects
         SET version = ?, name = ?, data_json = ?, updated_at = ?
         WHERE id = ? AND version = ?`
      )
      .run(nextVersion, validation.value.name, JSON.stringify(cleanData), now, id, expectedVersion);

    if (res.changes === 0) {
      return {
        ok: false as const,
        status: 409,
        error: 'Project was modified concurrently',
      };
    }

    return {
      ok: true as const,
      project: {
        ...(cleanData as unknown as ProjectData),
        id,
        version: nextVersion,
      },
    };
  });
}

export function deleteProject(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  return res.changes > 0;
}
