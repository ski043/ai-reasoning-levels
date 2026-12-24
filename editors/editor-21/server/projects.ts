// Projects: saved as whole JSON documents with a version number.

import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Project } from '../shared/model.ts';
import { validateProject } from '../shared/validate.ts';
import { db } from './db.ts';
import { HttpError, notFound, readJson, sendEmpty, sendJson } from './http.ts';
import { liveMediaMap } from './media-db.ts';

interface Row {
  id: string;
  version: number;
  data: string;
}

export function getProject(id: string): Project | undefined {
  const row = db.prepare('SELECT id, version, data FROM projects WHERE id = ?').get(id) as unknown as Row | undefined;
  return row ? (JSON.parse(row.data) as Project) : undefined;
}

export function requireProject(id: string): Project {
  const p = getProject(id);
  if (!p) throw notFound('The project');
  return p;
}

export function list(res: ServerResponse): void {
  const rows = db.prepare('SELECT data FROM projects ORDER BY seq').all() as { data: string }[];
  sendJson(res, 200, { projects: rows.map((r) => JSON.parse(r.data)) });
}

function check(body: unknown): asserts body is Record<string, unknown> {
  const problem = validateProject(body, liveMediaMap());
  if (problem) throw new HttpError(400, problem);
}

export async function create(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJson(req);
  check(body);
  const id = randomUUID();
  const now = new Date().toISOString();
  const project = { ...(body as object), id, version: 1, createdAt: now, updatedAt: now } as unknown as Project;
  db.prepare('INSERT INTO projects (id, version, data) VALUES (?, 1, ?)').run(id, JSON.stringify(project));
  sendJson(res, 201, project);
}

export async function update(req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
  requireProject(id);
  const body = await readJson(req);
  // Everything from here to the write runs without yielding, so two saves cannot interleave.
  const current = requireProject(id);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new HttpError(400, 'The project must be a JSON object.');
  const version = (body as { version?: unknown }).version;
  if (typeof version !== 'number') throw new HttpError(400, 'Send the "version" the change is based on.');
  if (version !== current.version) {
    throw new HttpError(409, `The project was changed elsewhere (it is at version ${current.version}, yours is based on ${version}).`);
  }
  check(body);
  const project = {
    ...(body as object),
    id,
    version: current.version + 1,
    createdAt: current.createdAt,
    updatedAt: new Date().toISOString(),
  } as unknown as Project;
  db.prepare('UPDATE projects SET version = ?, data = ? WHERE id = ?').run(project.version, JSON.stringify(project), id);
  sendJson(res, 200, project);
}

export function remove(res: ServerResponse, id: string): void {
  requireProject(id);
  db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  sendEmpty(res);
}
