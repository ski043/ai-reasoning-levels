// /api/exports, delegated to the export manager
import { badRequest, conflict, isObject, notFound, readJson, sendEmpty, sendFile, sendJson } from './http.ts';
import { referencedFonts, referencedMedia } from './projects.ts';
import { fileName } from './render/job.ts';
import { rangeFrames } from '../shared/timeline.ts';
import { asProject, checked, findProject } from './routes-projects.ts';
import type { Context, Route } from './routes.ts';
import type { ExportInfo, ExportOptions } from '../shared/types.ts';
import type { MediaRecord, UserFont } from './types.ts';

const QUALITIES = ['high', 'standard', 'small'] as const;

function parseOptions(body: unknown): ExportOptions {
  if (body === undefined || body === null) return {};
  if (!isObject(body)) throw badRequest('Export options must be a JSON object.');
  const options: ExportOptions = {};
  if (body.height !== undefined && body.height !== null) {
    const h = body.height;
    if (typeof h !== 'number' || !Number.isInteger(h) || h < 16 || h > 7680) throw badRequest('"height" must be a whole number from 16 to 7680.');
    options.height = h;
  }
  if (body.quality !== undefined && body.quality !== null) {
    if (!QUALITIES.includes(body.quality as never)) throw badRequest(`"quality" must be one of ${QUALITIES.join(', ')}.`);
    options.quality = body.quality as ExportOptions['quality'];
  }
  if (body.range !== undefined && body.range !== null) {
    const { start, end } = isObject(body.range) ? body.range : {};
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end)) {
      throw badRequest('"range" must be an object with "start" and "end" in seconds.');
    }
    if (start < 0 || end <= start) throw badRequest('"range" must start at 0 or later and end after its start.');
    options.range = { start, end };
  }
  if (body.name !== undefined && body.name !== null) {
    if (typeof body.name !== 'string') throw badRequest('"name" must be a string.');
    const name = fileName(body.name);
    if (name) options.name = name;
  }
  return options;
}

async function start(c: Context): Promise<void> {
  findProject(c);
  const options = parseOptions(await readJson(c.req, { limit: 64 * 1024, optional: true }));
  // the project exactly as it is now: nothing yields until the manager has taken it over
  const row = findProject(c);
  const project = asProject(row);
  checked(c.app, project);
  if (options.range && !rangeFrames(project, options.range).count) throw badRequest('There is nothing to export in this range.');
  const media = [...referencedMedia(row.data)]
    .map((id) => c.app.store.record(id))
    .filter((r): r is MediaRecord => !!r);
  // bundled fonts are not in the store: the export workers have them already
  const fonts = [...referencedFonts(row.data)]
    .map((key) => c.app.fonts.get(key))
    .filter((f): f is UserFont => !!f)
    .map((f) => ({ ...f, file: c.app.fonts.file(f) }));
  sendJson(c.res, 202, c.app.exports.create({ project, media, fonts, options }));
}

function find(c: Context): ExportInfo {
  const info = c.app.exports.get(c.params.id);
  if (!info) throw notFound('There is no export with this id.');
  return info;
}

/** every export says which video it is of, also when that one was deleted since */
function list(c: Context): void {
  const names = new Map<string, ReturnType<typeof c.app.projects.nameOf>>();
  const exports = c.app.exports.list(c.query.get('projectId') || undefined).map((info) => {
    if (!names.has(info.projectId)) names.set(info.projectId, c.app.projects.nameOf(info.projectId));
    const project = names.get(info.projectId);
    return { ...info, projectName: project?.name ?? null, projectDeleted: project ? project.deleted : true };
  });
  sendJson(c.res, 200, { exports });
}

export const exportRoutes: Route[] = [
  { method: 'POST', path: '/api/projects/:id/exports', run: start },
  { method: 'GET', path: '/api/exports', run: list },
  { method: 'GET', path: '/api/exports/:id', run: (c) => sendJson(c.res, 200, find(c)) },
  {
    method: 'DELETE', path: '/api/exports/:id', run: (c) => {
      const result = c.app.exports.cancel(c.params.id);
      if (result === null) throw notFound('There is no export with this id.');
      if (result === 'ended') throw conflict('This export has already ended.');
      sendJson(c.res, 200, result);
    },
  },
  {
    method: 'GET', path: '/api/exports/:id/file', run: async (c) => {
      const result = c.app.exports.file(c.params.id);
      if (result === null) throw notFound('There is no export with this id.');
      if (result === 'not-done') throw conflict('This export is not finished.');
      const wanted = fileName(c.query.get('name') ?? '');
      const name = wanted ? `${wanted}.mp4` : result.name;
      await sendFile(c.req, c.res, result.path, { type: 'video/mp4', filename: name, attachment: c.query.has('download') });
    },
  },
  {
    method: 'POST', path: '/api/exports/:id/remove', run: (c) => {
      const { status } = find(c);
      if (status === 'queued' || status === 'running') throw conflict('Cancel this export before removing it.');
      if (!c.app.exports.remove(c.params.id)) throw notFound('There is no export with this id.');
      sendEmpty(c.res);
    },
  },
];
