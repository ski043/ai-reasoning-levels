import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { PORT, ROOT, DATA_DIR, ensureDirs } from './config.ts';
import { exportStore, mediaStore, projectStore, publicExport, publicMedia, type MediaRecord } from './db.ts';
import { deleteMedia, recoverMedia, upload } from './media.ts';
import { BadFile } from './probe.ts';
import { validateProject } from './validate.ts';
import { cancelExport, createExport, exportPath, recoverExports, stopExports } from './exports.ts';
import { HttpError, json, notFound, readJson, sendFile } from './http.ts';
import { killChildren } from './ffmpeg.ts';
import { VARIANT_RE, makePeaks, makeProxy, makeThumbs, makeVariant, mediaDir, originalPath } from './derive.ts';
import { projectDuration } from '../shared/timeline.ts';
import type { Project, ProjectData } from '../shared/types.ts';
import { fontFiles } from '../shared/fonts.ts';

ensureDirs();

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic', '.bmp': 'image/bmp',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.map': 'application/json',
};

function cleanProject(body: any): ProjectData {
  const { id, version, createdAt, updatedAt, ...data } = body;
  return data;
}

function media(id: string): MediaRecord {
  const m = mediaStore.get(id);
  if (!m) throw notFound('That media item does not exist.');
  return m;
}
function project(id: string): Project {
  const p = projectStore.get(id);
  if (!p) throw notFound('That project does not exist.');
  return p;
}
function exportJob(id: string) {
  const e = exportStore.get(id);
  if (!e) throw notFound('That export does not exist.');
  return e;
}

function check(data: any) {
  const problem = validateProject(data, (id) => mediaStore.get(id));
  if (problem) throw new HttpError(400, problem);
}

type Handler = (req: IncomingMessage, res: ServerResponse, params: string[], url: URL) => unknown;
const routes: [string, RegExp, Handler][] = [];
const route = (method: string, pattern: string, handler: Handler) =>
  routes.push([method, new RegExp(`^${pattern.replace(/:\w+/g, '([^/]+)')}$`), handler]);

route('POST', '/api/media', async (req, res, _p, url) => {
  const name = url.searchParams.get('name');
  if (!name) { req.resume(); throw new HttpError(400, 'Give the file a name, like /api/media?name=clip.mp4.'); }
  try {
    json(res, 201, publicMedia(await upload(req, name)));
  } catch (e) {
    if (e instanceof BadFile) throw new HttpError(400, e.message);
    throw e;
  }
});
route('GET', '/api/media', (_q, res) => json(res, 200, { media: mediaStore.list().map(publicMedia) }));
route('GET', '/api/media/:id', (_q, res, [id]) => json(res, 200, publicMedia(media(id))));
route('DELETE', '/api/media/:id', (_q, res, [id]) => {
  const result = deleteMedia(id);
  if (result === 'missing') throw notFound('That media item does not exist.');
  if (result === 'used') throw new HttpError(409, 'This file is used in a project. Remove it from the project first.');
  res.writeHead(204); res.end();
});
route('GET', '/api/media/:id/file', (req, res, [id]) => {
  const m = media(id);
  return sendFile(req, res, originalPath(m), MIME[m.info.ext] ?? 'application/octet-stream', {
    'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(m.name)}`,
  });
});

// ---- files the editor uses for its preview ----
const CACHE = { 'cache-control': 'private, max-age=31536000, immutable' };
route('GET', '/api/media/:id/proxy.json', async (req, res, [id]) => {
  const m = media(id);
  if (m.type !== 'video' || m.status === 'processing') throw notFound('The preview is not ready yet.');
  await makeProxy(m);
  await sendFile(req, res, join(mediaDir(id), 'proxy.json'), 'application/json');
});
route('GET', '/api/media/:id/proxy', (req, res, [id]) => { media(id); return sendFile(req, res, join(mediaDir(id), 'proxy.h264'), 'video/h264', { ...CACHE }); });
route('GET', '/api/media/:id/image', (req, res, [id]) => { media(id); return sendFile(req, res, join(mediaDir(id), 'image.png'), 'image/png', { ...CACHE }); });
route('GET', '/api/media/:id/thumbs.jpg', async (req, res, [id]) => {
  const m = media(id);
  if (m.type === 'audio' || (m.type === 'video' && m.status === 'processing')) throw notFound('No thumbnails yet.');
  await makeThumbs(m);
  await sendFile(req, res, join(mediaDir(id), 'thumbs.jpg'), 'image/jpeg', { ...CACHE });
});
route('GET', '/api/media/:id/thumbs.json', (req, res, [id]) => { media(id); return sendFile(req, res, join(mediaDir(id), 'thumbs.json'), 'application/json'); });

async function sound(id: string, url: URL, make: typeof makeVariant): Promise<string> {
  const m = media(id);
  const variant = url.searchParams.get('v') ?? 's1-d0-e0';
  if (!m.hasAudio || !VARIANT_RE.test(variant)) throw notFound('There is no such sound.');
  try { return await make(m, variant); }
  catch (e) { console.error(e); throw new HttpError(400, 'The sound of this file could not be read.'); }
}
route('GET', '/api/media/:id/pcm', async (req, res, [id], url) => sendFile(req, res, await sound(id, url, makeVariant), 'application/octet-stream'));
route('GET', '/api/media/:id/peaks', async (req, res, [id], url) => sendFile(req, res, await sound(id, url, makePeaks), 'application/octet-stream'));

// ---- projects ----
route('POST', '/api/projects', async (req, res) => {
  const body = await readJson(req);
  const data = body && typeof body === 'object' && !Array.isArray(body) ? cleanProject(body) : body;
  check(data);
  json(res, 201, projectStore.insert(randomUUID(), data));
});
route('GET', '/api/projects', (_q, res) => json(res, 200, { projects: projectStore.list() }));
route('GET', '/api/projects/:id', (_q, res, [id]) => json(res, 200, project(id)));
route('PUT', '/api/projects/:id', async (req, res, [id]) => {
  const body = await readJson(req);
  const current = project(id);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'The project must be a JSON object.');
  if (!Number.isInteger(body.version)) throw new HttpError(400, 'Send the "version" the change is based on.');
  const conflict = () => new HttpError(409, 'The project was changed somewhere else. Load the newest version first.');
  if (body.version !== current.version) throw conflict();
  const data = cleanProject(body);
  check(data);
  const saved = projectStore.update(id, body.version, data);
  if (!saved) throw conflict();
  json(res, 200, saved);
});
route('DELETE', '/api/projects/:id', (_q, res, [id]) => {
  if (!projectStore.delete(id)) throw notFound('That project does not exist.');
  res.writeHead(204); res.end();
});

// ---- exports ----
route('POST', '/api/projects/:id/exports', async (req, res, [id]) => {
  const body = await readJson(req, true);
  const p = project(id);
  if (!(projectDuration(p) > 0)) throw new HttpError(400, 'There is nothing to export yet. Add something to the timeline.');
  const quality = ['high', 'standard', 'small'].includes(body?.quality) ? body.quality : 'standard';
  json(res, 202, publicExport(createExport(p, quality)));
});
route('GET', '/api/projects/:id/exports', (_q, res, [id]) => { project(id); json(res, 200, { exports: exportStore.list(id).map(publicExport) }); });
route('GET', '/api/exports', (_q, res) => json(res, 200, { exports: exportStore.list().map(publicExport) }));
route('GET', '/api/exports/:id', (_q, res, [id]) => json(res, 200, publicExport(exportJob(id))));
route('DELETE', '/api/exports/:id', (_q, res, [id]) => {
  exportJob(id);
  if (!cancelExport(id)) throw new HttpError(409, 'This export has already ended.');
  json(res, 200, publicExport(exportJob(id)));
});
route('GET', '/api/exports/:id/file', (req, res, [id]) => {
  const e = exportJob(id);
  if (e.status !== 'done') throw new HttpError(409, 'The export is not finished.');
  const name = `${e.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'video'}.mp4`;
  return sendFile(req, res, exportPath(id), 'video/mp4', {
    'content-disposition': `attachment; filename="video.mp4"; filename*=UTF-8''${encodeURIComponent(name)}`,
  });
});

// ---- the editor ----
const WEB = join(ROOT, 'dist');
const fontPaths = new Map(fontFiles().map((f) => [f.file.split('/').pop()!, join(ROOT, 'node_modules/@fontsource', f.file)]));

async function statics(req: IncomingMessage, res: ServerResponse, path: string) {
  if (path.startsWith('/fonts/')) {
    const file = fontPaths.get(path.slice(7));
    if (!file) throw notFound();
    return sendFile(req, res, file, 'font/woff2', { ...CACHE });
  }
  const name = path === '/' || path === '/index.html' ? 'index.html' : path.slice(1);
  if (!/^[\w.-]+$/.test(name)) throw notFound();
  return sendFile(req, res, join(WEB, name), MIME[extname(name)] ?? 'application/octet-stream', { 'cache-control': 'no-cache' });
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : url.pathname;
    const method = req.method === 'HEAD' ? 'GET' : req.method!;
    for (const [m, re, handler] of routes) {
      if (m !== method) continue;
      const match = re.exec(path);
      if (match) return await handler(req, res, match.slice(1).map(decodeURIComponent), url);
    }
    if (method === 'GET' && !path.startsWith('/api/')) return await statics(req, res, path);
    req.resume();
    throw notFound('There is nothing at this address.');
  } catch (e) {
    if (res.headersSent) return res.destroy();
    if (e instanceof HttpError) return json(res, e.status, { error: e.message });
    if (e instanceof URIError) return json(res, 404, { error: 'There is nothing at this address.' });
    console.error(e);
    json(res, 500, { error: 'Something went wrong on the server.' });
  }
});
server.requestTimeout = 0; // large uploads can take long
server.headersTimeout = 60_000;

let closing = false;
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(sig, () => {
    if (closing) return;
    closing = true;
    stopExports();
    killChildren();
    server.close();
    setTimeout(() => process.exit(0), 300);
  });
}

await recoverMedia();
server.on('error', (e) => { console.error(`Cannot listen on port ${PORT}: ${e.message}`); process.exit(1); });
server.listen(PORT, async () => {
  console.log(`Cutroom is running at http://localhost:${PORT}  (data in ${DATA_DIR})`);
  await recoverExports(); // only once this process owns the port
});
