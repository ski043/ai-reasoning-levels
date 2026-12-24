// Every address of the server. SPEC.md and docs/ARCHITECTURE.md describe them.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { toSrt, toVtt } from '@shared/subtitles';
import type { DeletedThings, ExportOptions, Project } from '@shared/types';
import { checkExportOptions } from '@shared/validate';
import type { AppContext } from './context';
import { HttpError, isMissing } from './errors';
import { downloadName, formatOf, FORMATS } from './export/formats';
import { isOwnHost } from './hosts';
import { contentDisposition, mediaContentType, readJson, sendError, sendFile, sendJson, sendText, type FileOptions } from './http';
import type { Media } from './media';
import { receivePackage, sendPackage } from './package';
import type { Presence } from './presence';
import type { Projects } from './projects';
import { isLanguage } from './speech/languages';
import { sendEditor, sendFont } from './static';
import type { Storage } from './storage';

/** The context with everything the routes use. */
export type ServerContext = AppContext & {
  storage: Storage; media: Media; projects: Projects; presence: Presence;
  /** Names besides its own that this server answers to, see hosts.ts. */
  allowedHosts: string[];
};

interface Call {
  ctx: ServerContext;
  req: IncomingMessage; res: ServerResponse;
  /** The `:name` parts of the address. */
  p: Record<string, string>;
  query: URLSearchParams;
  /** Fires when the client goes away before the answer is complete. */
  signal: AbortSignal;
  /** Tells a client that asks before it sends a body (Expect: 100-continue) to go on. */
  accept: () => void;
}
type Handler = (c: Call) => Promise<void> | void;
interface Route { method: string; parts: string[]; run: Handler; /** 'large': the handler calls `accept` itself, once it knows that there is room. */ body?: 'large' }

const routes: Route[] = [];
const on = (method: string, path: string, run: Handler, body?: 'large') => { routes.push({ method, parts: path.split('/').slice(1), run, body }); };

// ---------------------------------------------------------------- media

on('GET', '/api/media', ({ ctx, res }) => sendJson(res, 200, { media: ctx.media.list() }));
on('POST', '/api/media', async ({ ctx, req, res, query, accept }) => {
  const project = query.get('project');
  // A project that was deleted in the meantime is no reason to refuse the file.
  sendJson(res, 201, await ctx.media.upload(req, { name: query.get('name') ?? '', project: project && ctx.projects.exists(project) ? project : null, accept }));
}, 'large');
on('GET', '/api/media/:id', ({ ctx, res, p }) => sendJson(res, 200, ctx.media.need(p.id)));
on('PATCH', '/api/media/:id', async ({ ctx, req, res, p }) => {
  ctx.media.need(p.id);
  const body = await readJson(req) as { name?: unknown } | null;
  sendJson(res, 200, ctx.media.rename(p.id, body?.name));
});
on('DELETE', '/api/media/:id', async ({ ctx, res, p }) => { await ctx.media.remove(p.id); noContent(res); });
on('POST', '/api/media/:id/restore', ({ ctx, res, p }) => sendJson(res, 200, ctx.media.restore(p.id)));
on('POST', '/api/media/:id/still', async ({ ctx, res, p, query }) => sendJson(res, 201, await ctx.media.still(p.id, numberParam(query, 't'))));

on('GET', '/api/media/:id/file', async ({ ctx, req, res, p, query }) => {
  const item = ctx.media.need(p.id);
  await ctx.media.needOriginal(p.id);
  await sendFile(req, res, ctx.media.originalPath(p.id), {
    // Not cached blindly: the name can change.
    type: mediaContentType(ctx.media.extension(p.id), item.type), cache: 'check', name: item.name, download: query.get('download') === '1',
    // An SVG or anything else opened on its own must not run scripts with access to this server.
    headers: { 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'" },
  });
});

/** Sends a file made from an upload; if somebody deleted it, it is made again once. */
async function sendMade(c: Call, path: string, type: string, make: () => Promise<unknown>, more: Partial<FileOptions> = {}) {
  const opts: FileOptions = { type, cache: 'forever', ...more };
  try { await sendFile(c.req, c.res, path, opts); } catch (e) {
    if (!isMissing(e)) throw e;
    try { await make(); } catch (why) { await c.ctx.media.needOriginal(c.p.id); throw why; }
    await sendFile(c.req, c.res, path, opts);
  }
}

on('GET', '/api/media/:id/image', (c) => {
  const { media } = c.ctx;
  media.need(c.p.id);
  const path = media.imagePath(c.p.id);
  return sendMade(c, path, path.endsWith('.png') ? 'image/png' : 'image/jpeg', () => media.derive.ensureImage(c.p.id, path, c.signal));
});
on('GET', '/api/media/:id/poster', (c) => {
  const { media } = c.ctx;
  const item = media.need(c.p.id);
  if (item.type === 'audio') throw new HttpError(404, `${item.name} is a sound and has no picture.`);
  return sendMade(c, media.derive.posterPath(c.p.id), 'image/jpeg', () => media.derive.poster(c.p.id, c.signal));
});

const sendSound = (path: (media: Media, id: string) => string): Handler => async ({ ctx, req, res, p }) => {
  const item = ctx.media.need(p.id);
  if (!item.hasAudio) throw new HttpError(404, `${item.name} has no sound.`);
  if (item.derived.audio === 'failed') throw new HttpError(409, `The sound of ${item.name} could not be read.`);
  const pending = () => new HttpError(409, `The sound of ${item.name} is still being prepared.`);
  if (item.derived.audio !== 'ready') throw pending();
  try { await sendFile(req, res, path(ctx.media, p.id), { type: 'application/octet-stream', cache: 'forever' }); } catch (e) {
    if (!isMissing(e)) throw e;
    void ctx.media.derive.enqueue(p.id);
    throw pending();
  }
};
on('GET', '/api/media/:id/audio', sendSound((media, id) => media.pcmPath(id)));
on('GET', '/api/media/:id/peaks', sendSound((media, id) => media.derive.peaksPath(id)));

on('GET', '/api/media/:id/preview/:codec/:n', (c) => {
  const { media } = c.ctx, { id, codec } = c.p;
  media.need(id);
  if (codec !== 'h264' && codec !== 'mjpeg') throw new HttpError(404, 'Previews are made as h264 or mjpeg.');
  const n = indexParam(c.p.n);
  return sendMade(c, media.derive.segmentPath(id, codec, n), codec === 'h264' ? 'video/h264' : 'video/x-motion-jpeg', () => media.derive.segment(id, codec, n, c.signal));
});
on('GET', '/api/media/:id/strips/:n', (c) => {
  const { media } = c.ctx;
  media.need(c.p.id);
  const n = indexParam(c.p.n);
  return sendMade(c, media.derive.stripPath(c.p.id, n), 'image/jpeg', () => media.derive.strip(c.p.id, n, c.signal));
});

// ---------------------------------------------------------------- speech

on('GET', '/api/speech', ({ ctx, res }) => sendJson(res, 200, ctx.speech.info()));
on('GET', '/api/transcripts', ({ ctx, res }) => sendJson(res, 200, ctx.speech.list()));
on('GET', '/api/media/:id/transcript', ({ ctx, res, p }) => {
  const item = ctx.media.need(p.id), transcript = ctx.speech.get(p.id);
  if (!transcript) throw new HttpError(404, `${item.name} has no transcript yet.`);
  sendJson(res, 200, transcript);
});
on('POST', '/api/media/:id/transcript', async ({ ctx, req, res, p }) => {
  ctx.media.need(p.id);
  const { language = 'auto', again = false } = ((await readJson(req, true)) ?? {}) as { language?: unknown; again?: unknown };
  if (typeof language !== 'string' || (language !== 'auto' && !isLanguage(language))) throw new HttpError(400, '"language" must be "auto" or one of the codes from /api/speech.');
  if (typeof again !== 'boolean') throw new HttpError(400, '"again" must be true or false.');
  const { transcript, started } = ctx.speech.request(p.id, language, again);
  sendJson(res, started ? 202 : 200, transcript);
});
on('DELETE', '/api/media/:id/transcript', ({ ctx, res, p }) => {
  const item = ctx.media.need(p.id);
  if (!ctx.speech.remove(p.id)) throw new HttpError(404, `${item.name} has no transcript.`);
  noContent(res);
});

// ---------------------------------------------------------------- projects

on('GET', '/api/projects', ({ ctx, res }) => sendText(res, 200, ctx.projects.listText()));
on('POST', '/api/projects', async ({ ctx, req, res }) => sendText(res, 201, await ctx.projects.create(await readJson(req))));
on('GET', '/api/projects/:id', ({ ctx, res, p }) => sendText(res, 200, ctx.projects.text(p.id)));
on('PUT', '/api/projects/:id', async ({ ctx, req, res, p }) => {
  ctx.projects.text(p.id);
  sendText(res, 200, await ctx.projects.replace(p.id, await readJson(req)));
});
on('DELETE', '/api/projects/:id', async ({ ctx, res, p }) => { await ctx.projects.remove(p.id); noContent(res); });
on('POST', '/api/projects/:id/restore', async ({ ctx, res, p }) => sendText(res, 200, await ctx.projects.restore(p.id)));
on('GET', '/api/projects/:id/versions', ({ ctx, res, p }) => sendJson(res, 200, { versions: ctx.projects.versions(p.id) }));
on('GET', '/api/projects/:id/versions/:v', async ({ ctx, res, p }) => sendText(res, 200, await ctx.projects.versionText(p.id, indexParam(p.v))));
/** `v` in the address names the present version: the picture there never changes, so the browser can keep it. */
on('GET', '/api/projects/:id/frame', async ({ ctx, res, p, query }) => {
  const project = needProject(ctx, p.id);
  const t = query.has('t') ? numberParam(query, 't') : 0, height = query.has('h') ? numberParam(query, 'h') : project.height;
  if (t < 0) throw new HttpError(400, 'The time "t" must be 0 or more.');
  if (!Number.isInteger(height) || height < 16 || height > 7680) throw new HttpError(400, 'The height "h" must be a whole number between 16 and 7680.');
  const png = await ctx.exports.renderFrame(project, t, height);
  res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': query.get('v') === String(project.version) ? 'private, max-age=31536000, immutable' : 'no-store' }).end(png);
});

/** The client names itself with any text that no other editor has. */
async function clientOf(req: IncomingMessage): Promise<string> {
  const { client } = ((await readJson(req)) ?? {}) as { client?: unknown };
  if (typeof client !== 'string' || !client || client.length > 100) throw new HttpError(400, 'The editor must name itself in "client", with 1 to 100 characters.');
  return client;
}
on('POST', '/api/projects/:id/presence', async ({ ctx, req, res, p }) => {
  const client = await clientOf(req);
  if (!ctx.projects.exists(p.id)) throw noProject();
  sendJson(res, 200, { others: ctx.presence.here(p.id, client) });
});
on('DELETE', '/api/projects/:id/presence', async ({ ctx, req, res, p }) => { ctx.presence.left(p.id, await clientOf(req)); noContent(res); });

on('POST', '/api/projects/package', async ({ ctx, req, res, accept }) => sendText(res, 201, await receivePackage(ctx, req, accept)), 'large');
on('GET', '/api/projects/:id/package', ({ ctx, req, res, p }) => sendPackage(ctx, req, res, needProject(ctx, p.id)));
on('GET', '/api/overview', ({ ctx, res }) => sendJson(res, 200, { projects: ctx.projects.overview() }));

// ---------------------------------------------------------------- exports

on('POST', '/api/projects/:id/exports', async ({ ctx, req, res, p }) => {
  needProject(ctx, p.id);
  const options = (await readJson(req, true)) ?? {};
  const problem = checkExportOptions(options);
  if (problem) throw new HttpError(400, `${problem}.`);
  sendJson(res, 202, ctx.exports.create(p.id, options as ExportOptions));
});
on('GET', '/api/exports', ({ ctx, res, query }) => sendJson(res, 200, { exports: ctx.exports.list(query.get('projectId') ?? undefined) }));
on('GET', '/api/exports/:id', ({ ctx, res, p }) => sendJson(res, 200, needExport(ctx, p.id)));
on('DELETE', '/api/exports/:id', ({ ctx, res, p }) => {
  const job = needExport(ctx, p.id);
  const cancelled = ctx.exports.cancel(p.id);
  if (!cancelled) throw new HttpError(409, `This export has already ended (${job.status}), so it cannot be cancelled.`);
  sendJson(res, 200, cancelled);
});
on('POST', '/api/exports/:id/remove', async ({ ctx, res, p }) => {
  needExport(ctx, p.id);
  if (!(await ctx.exports.remove(p.id))) throw new HttpError(409, 'This export has not ended yet. Cancel it first.');
  noContent(res);
});
on('GET', '/api/exports/:id/file', async ({ ctx, req, res, p, query }) => {
  const job = needExport(ctx, p.id);
  const path = ctx.exports.filePath(p.id);
  if (!path) throw new HttpError(409, { queued: 'This export has not started yet.', running: 'This export is not finished yet.', cancelled: 'This export was cancelled.', failed: `This export failed: ${job.error}`, done: 'The file of this export is no longer there. Export the project again.' }[job.status]);
  await sendFile(req, res, path, { type: FORMATS[formatOf(job)].type, cache: 'forever', name: downloadName(job), download: query.get('download') === '1' });
});
on('GET', '/api/exports/:id/captions', ({ ctx, res, p, query }) => {
  const job = needExport(ctx, p.id), format = query.get('format') ?? 'srt';
  if (format !== 'srt' && format !== 'vtt') throw new HttpError(400, 'Captions can be had as "srt" or "vtt".');
  const captions = ctx.exports.captions(p.id);
  if (!captions.length) throw new HttpError(404, 'This export has no captions.');
  const srt = format === 'srt', text = srt ? toSrt(captions) : toVtt(captions);
  res.writeHead(200, {
    'Content-Type': `${srt ? 'application/x-subrip' : 'text/vtt'}; charset=utf-8`, 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-cache',
    'Content-Disposition': contentDisposition('attachment', downloadName(job, format)),
  }).end(text);
});

// ---------------------------------------------------------------- the rest

on('GET', '/api/deleted', ({ ctx, res }) => sendJson(res, 200, { projects: ctx.projects.recentlyDeleted(), media: ctx.media.recentlyDeleted() } satisfies DeletedThings));
on('GET', '/api/storage', async ({ ctx, res }) => sendJson(res, 200, await ctx.storage.info()));
on('POST', '/api/storage/empty-trash', async ({ ctx, res }) => {
  await ctx.media.emptyTrash();
  sendJson(res, 200, await ctx.storage.info());
});
on('GET', '/api/events', ({ ctx, req, res }) => ctx.events.connect(req, res));
on('GET', '/fonts/:name', ({ req, res, p }) => sendFont(req, res, p.name));

// ---------------------------------------------------------------- helpers

const noContent = (res: ServerResponse) => { res.writeHead(204, { 'Cache-Control': 'no-store' }).end(); };

const noProject = () => new HttpError(404, 'This project does not exist. It may have been deleted.');
function needProject(ctx: ServerContext, id: string) {
  const project = ctx.projects.get(id);
  if (!project) throw noProject();
  return project;
}
function needExport(ctx: ServerContext, id: string) {
  const job = ctx.exports.get(id);
  if (!job) throw new HttpError(404, 'This export does not exist.');
  return job;
}
function numberParam(query: URLSearchParams, name: string): number {
  const text = query.get(name), value = Number(text);
  if (!text?.trim() || !Number.isFinite(value)) throw new HttpError(400, `The address needs "${name}" as a number.`);
  return value;
}
/** A number in the path; anything else is an address that does not exist. */
function indexParam(text: string): number {
  if (!/^\d{1,9}$/.test(text)) throw new HttpError(404, 'There is nothing at this address.');
  return Number(text);
}

/** A page that has taken a name for this computer must not even read anything. */
function refuseOtherNames({ headers: { host } }: IncomingMessage, allowed: string[]) {
  if (isOwnHost(host, allowed)) return;
  const name = host!.replace(/:\d*$/, '');
  throw new HttpError(403, `Rushes does not answer to the name ${name}. Open it with localhost or the IP address of its computer, or start it with ALLOWED_HOSTS=${name} to allow this name.`);
}

/** A page from another address must not change anything here. Browsers name the page's address with every write. */
function refuseOtherSites(req: IncomingMessage) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
  const { origin, host } = req.headers;
  const own = origin === undefined ? req.headers['sec-fetch-site'] !== 'cross-site' : URL.parse(origin)?.host === host?.toLowerCase();
  if (!own) throw new HttpError(403, 'Requests from other websites are not allowed.');
}

function match(route: Route, parts: string[]): Record<string, string> | null {
  if (route.parts.length !== parts.length) return null;
  const p: Record<string, string> = {};
  for (let i = 0; i < parts.length; i++) {
    const want = route.parts[i];
    if (want.startsWith(':')) { if (!parts[i]) return null; p[want.slice(1)] = parts[i]; } else if (want !== parts[i]) return null;
  }
  return p;
}

/** Answers one request. Never rejects. */
export async function handle(ctx: ServerContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    refuseOtherNames(req, ctx.allowedHosts);
    refuseOtherSites(req);
    const [path, search = ''] = req.url!.split(/\?(.*)/s);
    let parts: string[];
    try { parts = path.split('/').slice(1).map(decodeURIComponent); } catch { throw new HttpError(400, 'This address is not written correctly.'); }
    const found = routes.flatMap((route) => { const p = match(route, parts); return p ? [{ route, p }] : []; });
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const hit = found.find((f) => f.route.method === method);
    if (hit) {
      const gone = new AbortController();
      res.once('close', () => { if (!res.writableFinished) gone.abort(); });
      const accept = () => { if (/100-continue/i.test(req.headers.expect ?? '')) res.writeContinue(); };
      if (hit.route.body !== 'large') accept();
      await hit.route.run({ ctx, req, res, p: hit.p, query: new URLSearchParams(search), signal: gone.signal, accept });
      return;
    }
    if (found.length) return refuseMethod(req, res, found.flatMap((f) => (f.route.method === 'GET' ? ['GET', 'HEAD'] : [f.route.method])));
    if (parts[0] === 'api' || parts[0] === 'fonts') throw new HttpError(404, 'There is nothing at this address.');
    if (method !== 'GET') return refuseMethod(req, res, ['GET', 'HEAD']);
    await sendEditor(req, res, parts.length === 1 && (parts[0] === '' || parts[0] === 'index.html') ? [] : parts);
  } catch (e) {
    sendError(req, res, e);
  }
}

function refuseMethod(req: IncomingMessage, res: ServerResponse, allowed: string[]) {
  res.setHeader('Allow', [...allowed, 'OPTIONS'].join(', '));
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
  sendError(req, res, new HttpError(405, `${req.method} is not possible here, only ${allowed.join(', ')}.`));
}

