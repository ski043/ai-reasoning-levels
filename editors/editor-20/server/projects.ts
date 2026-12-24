/** Project storage with versions, so that two people cannot silently overwrite each other. */
import { q } from './db.ts';
import { conflict, newId, notFound, bad } from './util.ts';
import { readJson, sendJson, type Ctx } from './http.ts';
import { validateProject } from './validate.ts';
import type { Project, ProjectData } from '../shared/types.ts';

interface Row { id: string; version: number; data: string; created: string; updated: string }

const toProject = (row: Row): Project => ({ id: row.id, version: row.version, ...(JSON.parse(row.data) as ProjectData) });

export function getProject(id: string): Project {
  const row = q<Row>('SELECT * FROM projects WHERE id = ?').get(id);
  if (!row) throw notFound('This project does not exist');
  return toProject(row);
}

/** Names of the projects that use a media file. */
export function projectsUsing(mediaId: string): string[] {
  const needle = JSON.stringify(mediaId);
  const rows = q<Row>('SELECT * FROM projects WHERE instr(data, ?) > 0').all(needle);
  return rows
    .map(toProject)
    .filter((p) => [...p.clips, ...p.audio, ...(p.overlays ?? [])].some((c) => c.mediaId === mediaId))
    .map((p) => p.name);
}

function strip(body: any): any {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('The project must be an object');
  const { id: _id, version: _version, ...rest } = body;
  return rest;
}

export async function create(ctx: Ctx): Promise<void> {
  const data = validateProject(strip(await readJson(ctx.req)));
  const id = newId();
  const now = new Date().toISOString();
  q('INSERT INTO projects (id, version, data, created, updated) VALUES (?, 1, ?, ?, ?)').run(id, JSON.stringify(data), now, now);
  sendJson(ctx.res, 201, getProject(id));
}

export function list(ctx: Ctx): void {
  const rows = q<Row>('SELECT * FROM projects ORDER BY seq').all();
  sendJson(ctx.res, 200, { projects: rows.map((r) => ({ ...toProject(r), updatedAt: r.updated })) });
}

export function get(ctx: Ctx): void {
  sendJson(ctx.res, 200, getProject(ctx.params[0]!));
}

export async function update(ctx: Ctx): Promise<void> {
  const id = ctx.params[0]!;
  getProject(id);
  const body = await readJson(ctx.req);
  // Everything from here to the update runs without pausing, so it cannot interleave with another save.
  const current = getProject(id);
  const data = strip(body);
  if (!Number.isInteger(body.version)) throw bad('Send the version the changes are based on');
  if (body.version !== current.version) throw conflict('The project was changed somewhere else in the meantime');
  delete data.updatedAt;
  const valid = validateProject(data);
  q('UPDATE projects SET version = ?, data = ?, updated = ? WHERE id = ? AND version = ?')
    .run(current.version + 1, JSON.stringify(valid), new Date().toISOString(), id, current.version);
  sendJson(ctx.res, 200, getProject(id));
}

export function remove(ctx: Ctx): void {
  getProject(ctx.params[0]!);
  q('DELETE FROM projects WHERE id = ?').run(ctx.params[0]!);
  ctx.res.writeHead(204).end();
}
