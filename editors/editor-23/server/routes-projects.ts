// /api/projects, their version history, and /api/deleted-projects
import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { VERSION_REASONS } from './db.ts';
import type { ProjectRow, VersionReason } from './db.ts';
import { badRequest, conflict, HttpError, isObject, notFound, readJson, sendEmpty, sendJson } from './http.ts';
import { validateProject, wellFormed } from './projects.ts';
import { replenish, withSpace } from './space.ts';
import type { ProjectMedia } from './projects.ts';
import type { App, Context, Route } from './routes.ts';
import type { Project, ProjectData } from '../shared/types.ts';

export const asProject = (row: ProjectRow): Project => ({ ...row.data, id: row.id, version: row.version });

/** as a list shows it: with when it was made and last saved */
const listed = (row: ProjectRow) => ({ ...asProject(row), createdAt: row.createdAt, updatedAt: row.updatedAt });

/** which editor window is saving (the editor says; other clients do not) */
function windowOf(req: IncomingMessage): string | null {
  const id = req.headers['x-reelsmith-window'];
  return typeof id === 'string' && /^[\w-]{1,40}$/.test(id) ? id : null;
}

export function findProject({ app, params }: Context): ProjectRow {
  const row = app.projects.get(params.id);
  if (!row) throw notFound('There is no project with this id.');
  return row;
}

export function mediaLookup(app: App): (id: string) => ProjectMedia | null {
  const seen = new Map<string, ProjectMedia | null>();
  return (id) => {
    let found = seen.get(id);
    if (found === undefined) {
      const item = app.store.get(id)?.item;
      found = item ? { name: item.name, type: item.type, duration: item.duration, hasAudio: item.hasAudio } : null;
      seen.set(id, found);
    }
    return found;
  };
}

/** validation answers with a readable 400; nothing in a request may end in a 500 */
export function checked(app: App, body: unknown): ProjectData {
  try {
    const data = validateProject(body, mediaLookup(app));
    JSON.stringify(data);
    return data;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (e instanceof RangeError) throw badRequest('This project is nested too deeply.');
    throw e;
  }
}

// ---------------------------------------------------------------- version history

/** puts a state aside: the current one (with a name), or one the editor still holds */
async function keepVersion(c: Context): Promise<void> {
  const body = (await readJson(c.req, { optional: true })) ?? {};
  if (!isObject(body)) throw badRequest('Send a JSON object.');
  const reason = (body.reason ?? 'named') as VersionReason;
  if (!VERSION_REASONS.includes(reason)) throw badRequest(`"reason" must be one of ${VERSION_REASONS.join(', ')}.`);
  const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 200) : null;
  // files it uses may be gone meanwhile: it is kept as it was, not saved as the project
  const data = body.project === undefined ? findProject(c).data : wellFormed(body.project);
  const when = typeof body.savedAt === 'string' ? Date.parse(body.savedAt) : NaN;
  const savedAt = when > 0 && when <= Date.now() ? new Date(when).toISOString() : undefined;
  const kept = withSpace(() => c.app.projects.keepVersion(c.params.id, data, reason, savedAt, label));
  if (!kept) throw notFound('There is no project with this id.');
  sendJson(c.res, kept.added ? 201 : 200, kept);
}

export const projectRoutes: Route[] = [
  {
    method: 'GET', path: '/api/projects', run: (c) => sendJson(c.res, 200, { projects: c.app.projects.list().map(listed) }),
  },
  {
    method: 'POST', path: '/api/projects', run: async (c) => {
      const body = await readJson(c.req);
      const data = checked(c.app, body);
      sendJson(c.res, 201, asProject(c.app.projects.insert('p_' + randomBytes(10).toString('hex'), data, windowOf(c.req))));
    },
  },
  { method: 'GET', path: '/api/projects/:id', run: (c) => sendJson(c.res, 200, asProject(findProject(c))) },
  {
    method: 'PUT', path: '/api/projects/:id', run: async (c) => {
      findProject(c);
      const body = await readJson(c.req);
      // from here to the write nothing yields: of many saves on one version, one wins
      const current = findProject(c);
      if (!isObject(body) || typeof body.version !== 'number') throw badRequest('Send the whole project, including the "version" it is based on.');
      const stale = () => conflict('This project was changed somewhere else. Reload it before saving.');
      if (body.version !== current.version) throw stale();
      const saved = c.app.projects.update(current.id, current.version, checked(c.app, body), windowOf(c.req));
      if (!saved) throw stale();
      sendJson(c.res, 200, asProject(saved));
    },
  },
  {
    method: 'DELETE', path: '/api/projects/:id', run: (c) => {
      if (!withSpace(() => c.app.projects.remove(c.params.id))) throw notFound('There is no project with this id.');
      replenish();
      sendEmpty(c.res);
    },
  },
  {
    method: 'GET', path: '/api/projects/:id/versions', run: (c) => {
      findProject(c);
      sendJson(c.res, 200, { versions: c.app.projects.versions(c.params.id) });
    },
  },
  { method: 'POST', path: '/api/projects/:id/versions', run: keepVersion },
  {
    method: 'GET', path: '/api/projects/:id/versions/:version', run: (c) => {
      const current = findProject(c);
      const found = /^\d{1,15}$/.test(c.params.version) ? c.app.projects.version(current.id, Number(c.params.version)) : null;
      if (!found) throw notFound('There is no such version.');
      const { data, ...info } = found;
      sendJson(c.res, 200, { ...info, project: { ...data, id: current.id, version: current.version } });
    },
  },
  {
    method: 'GET', path: '/api/deleted-projects', run: (c) => sendJson(c.res, 200, {
      projects: c.app.projects.deleted().map((r) => ({ ...listed(r), deletedAt: r.deletedAt })),
    }),
  },
  {
    method: 'POST', path: '/api/deleted-projects/:id/restore', run: (c) => {
      const row = withSpace(() => c.app.projects.restore(c.params.id));
      if (!row) throw notFound('There is no deleted project with this id.');
      sendJson(c.res, 200, asProject(row));
    },
  },
  {
    method: 'DELETE', path: '/api/deleted-projects/:id', run: (c) => {
      if (!withSpace(() => c.app.projects.destroy(c.params.id))) throw notFound('There is no deleted project with this id.');
      replenish();
      sendEmpty(c.res);
    },
  },
];
