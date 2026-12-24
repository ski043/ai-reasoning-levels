import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { MAX_UPLOAD, PORT, ROOT, TMP } from './config.ts';
import { db } from './db.ts';
import { ensurePcm, getMedia, grabFrame, ingest, listMedia, mediaDir, originalPath, publicMedia, removeMedia, resumeProcessing } from './media.ts';
import { imageProxyName } from './derive.ts';
import { Unusable } from './probe.ts';
import { cancelExport, createExport, exportFile, getExport, listExports, resumeExports, shutdownExports, type Quality } from './exports.ts';
import { getTranscript, speechAvailable, startTranscript } from './transcripts.ts';
import { killChildren } from './util.ts';
import { usedMedia, validateProject } from '../shared/validate.ts';
import { frameCount } from '../shared/timeline.ts';
import type { Project } from '../shared/types.ts';

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
const notFound = () => new HttpError(404, 'This was not found');

function send(res: ServerResponse, status: number, body?: unknown) {
  if (body === undefined) return void res.writeHead(status).end();
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': data.length, 'cache-control': 'no-store' }).end(data);
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf', '.json': 'application/json', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.tif': 'image/tiff', '.tiff': 'image/tiff', '.ico': 'image/x-icon',
};

/** Sends a file with range support. */
async function sendFile(req: IncomingMessage, res: ServerResponse, path: string, opts: { type?: string; download?: string; cache?: string } = {}) {
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw notFound();
  const size = info.size;
  const headers: Record<string, string | number> = {
    'content-type': opts.type ?? TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
    'accept-ranges': 'bytes',
    'cache-control': opts.cache ?? 'no-cache',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:",
    'last-modified': info.mtime.toUTCString(),
  };
  if (opts.download) headers['content-disposition'] = `attachment; filename="${opts.download.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(opts.download)}`;
  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    if (!range[1]) start = Math.max(0, size - Number(range[2]));
    else {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    }
    if (start >= size || start > end) {
      res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
      return;
    }
    status = 206;
    headers['content-range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['content-length'] = Math.max(0, end - start + 1);
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || size === 0) return void res.end();
  await pipeline(createReadStream(path, { start, end }), res).catch(() => {});
}

async function readJson(req: IncomingMessage, optional = false): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 30e6) throw new HttpError(400, 'The request is too large');
    chunks.push(c);
  }
  if (optional && size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request is not valid JSON');
  }
}

async function receiveUpload(req: IncomingMessage): Promise<string> {
  if (Number(req.headers['content-length']) > MAX_UPLOAD) throw new HttpError(400, 'The file is larger than 2 GB');
  const tmp = join(TMP, randomUUID());
  let size = 0;
  const limit = new Transform({
    transform(chunk, _enc, done) {
      size += chunk.length;
      done(size > MAX_UPLOAD ? new HttpError(400, 'The file is larger than 2 GB') : null, chunk);
    },
  });
  try {
    await pipeline(req, limit, createWriteStream(tmp));
  } catch (e) {
    await rm(tmp, { force: true });
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'The upload was interrupted');
  }
  if (size === 0) {
    await rm(tmp, { force: true });
    throw new HttpError(400, 'The file is empty');
  }
  return tmp;
}

/* ---------- projects ---------- */

const rowProject = (r: any): Project => ({ ...JSON.parse(r.json), id: r.id, version: r.version });

function findProject(id: string): Project {
  const r = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  if (!r) throw notFound();
  return rowProject(r);
}

const allProjects = () => (db.prepare('SELECT * FROM projects ORDER BY seq').all() as any[]).map(rowProject);

function checkedBody(body: any) {
  const problem = validateProject(body, getMedia);
  if (problem) throw new HttpError(400, problem);
  const { id, version, updatedAt, ...data } = body;
  return { ...data, updatedAt: Date.now() };
}

/* ---------- routes ---------- */

type Handler = (req: IncomingMessage, res: ServerResponse, params: string[], url: URL) => unknown;
const routes: [string, RegExp, Handler][] = [];
const route = (method: string, path: string, handler: Handler) =>
  routes.push([method, new RegExp('^' + path.replace(/:\w+/g, '([^/]+)') + '$'), handler]);

const mediaOr404 = (id: string) => {
  const m = getMedia(id);
  if (!m) throw notFound();
  return m;
};

route('POST', '/api/media', async (req, res, _p, url) => {
  const name = (url.searchParams.get('name') || 'upload').slice(0, 300);
  const tmp = await receiveUpload(req);
  try {
    send(res, 201, publicMedia(await ingest(tmp, name)));
  } catch (e) {
    if (e instanceof Unusable) throw new HttpError(400, e.message);
    throw e;
  } finally {
    await rm(tmp, { force: true });
  }
});
route('GET', '/api/media', (_req, res) => send(res, 200, { media: listMedia().map(publicMedia) }));
route('GET', '/api/media/:id', (_req, res, [id]) => send(res, 200, publicMedia(mediaOr404(id))));
route('GET', '/api/media/:id/file', (req, res, [id]) => {
  const m = mediaOr404(id);
  return sendFile(req, res, originalPath(m), { type: TYPES[extname(m.name).toLowerCase()] });
});
route('DELETE', '/api/media/:id', (_req, res, [id]) => {
  mediaOr404(id);
  const user = allProjects().find((p) => usedMedia(p).has(id));
  if (user) throw new HttpError(409, `This file is used in the project "${user.name}"`);
  removeMedia(id);
  send(res, 204);
});
route('GET', '/api/media/:id/proxy', (req, res, [id]) => {
  const m = mediaOr404(id);
  const file = m.type === 'video' ? 'proxy.mp4' : m.type === 'image' ? imageProxyName(m.source) : null;
  if (!file) throw notFound();
  return sendFile(req, res, join(mediaDir(id), file), { cache: 'private, max-age=31536000, immutable' });
});
route('GET', '/api/media/:id/thumbs', (req, res, [id]) => sendFile(req, res, join(mediaDir(mediaOr404(id).id), 'thumbs.jpg')));
route('GET', '/api/media/:id/peaks', (req, res, [id]) => sendFile(req, res, join(mediaDir(mediaOr404(id).id), 'peaks.bin')));
route('GET', '/api/media/:id/pcm', async (req, res, [id], url) => {
  const m = mediaOr404(id);
  const speed = Number(url.searchParams.get('speed') || 1);
  if (!m.hasAudio || !(speed >= 0.1 && speed <= 10)) throw notFound();
  const file = await ensurePcm(m, speed);
  // The player reads ahead; asking past the last sample is silence, not a mistake.
  const from = Number(/^bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
  if (from > 0 && from >= (await stat(file)).size) return void res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': 0 }).end();
  await sendFile(req, res, file, { type: 'application/octet-stream' });
});
route('POST', '/api/media/:id/frame', async (req, res, [id]) => {
  const m = mediaOr404(id);
  const { time } = await readJson(req);
  if (m.type !== 'video' || !(time >= 0)) throw new HttpError(400, 'A frame can only be taken from a video');
  const tmp = join(TMP, randomUUID() + '.png');
  try {
    send(res, 201, publicMedia(await grabFrame(m, time, tmp)));
  } finally {
    await rm(tmp, { force: true });
  }
});
route('GET', '/api/media/:id/transcript', (_req, res, [id]) => send(res, 200, getTranscript(mediaOr404(id))));
route('POST', '/api/media/:id/transcript', async (req, res, [id]) => {
  const m = mediaOr404(id);
  const body = await readJson(req, true);
  if (!m.hasAudio) throw new HttpError(400, 'This file has no sound');
  if (!speechAvailable()) throw new HttpError(409, 'The speech model is not installed. Run ./setup.sh with an internet connection.');
  const language = /^[a-z]{2,20}$/.test(body.language ?? '') ? body.language : 'english';
  send(res, 202, startTranscript(m, language));
});

route('GET', '/api/projects', (_req, res) => send(res, 200, { projects: allProjects() }));
route('POST', '/api/projects', async (req, res) => {
  const data = checkedBody(await readJson(req));
  const id = randomUUID();
  db.prepare('INSERT INTO projects (id, version, json) VALUES (?, 1, ?)').run(id, JSON.stringify(data));
  send(res, 201, findProject(id));
});
route('GET', '/api/projects/:id', (_req, res, [id]) => send(res, 200, findProject(id)));
route('PUT', '/api/projects/:id', async (req, res, [id]) => {
  findProject(id);
  const body = await readJson(req);
  // No await from here on: the version check and the write happen as one step.
  const current = findProject(id);
  if (body?.version !== current.version) throw new HttpError(409, 'The project was changed somewhere else. Reload to get the newest version.');
  const data = checkedBody(body);
  db.prepare('UPDATE projects SET version = version + 1, json = ? WHERE id = ? AND version = ?').run(JSON.stringify(data), id, current.version);
  send(res, 200, findProject(id));
});
route('DELETE', '/api/projects/:id', (_req, res, [id]) => {
  findProject(id);
  db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  send(res, 204);
});

route('POST', '/api/projects/:id/exports', async (req, res, [id]) => {
  findProject(id);
  const body = await readJson(req, true);
  const project = findProject(id);
  const problem = validateProject(project, getMedia);
  if (problem) throw new HttpError(400, problem);
  if (frameCount(project) < 1) throw new HttpError(400, 'The timeline is empty, so there is nothing to export');
  const quality: Quality = ['high', 'medium', 'small'].includes(body?.quality) ? body.quality : 'high';
  send(res, 202, createExport(project, quality));
});
route('GET', '/api/exports', (_req, res, _p, url) => send(res, 200, { exports: listExports(url.searchParams.get('projectId') ?? undefined) }));
const exportOr404 = (id: string) => {
  const j = getExport(id);
  if (!j) throw notFound();
  return j;
};
route('GET', '/api/exports/:id', (_req, res, [id]) => send(res, 200, exportOr404(id)));
route('GET', '/api/exports/:id/file', (req, res, [id]) => {
  const j = exportOr404(id);
  if (j.status !== 'done') throw new HttpError(409, 'This export is not finished');
  const name = (j.name || 'video').replace(/[\/\\:*?"<>|\x00-\x1f]/g, '_').slice(0, 100) || 'video';
  return sendFile(req, res, exportFile(id), { download: `${name}.mp4` });
});
route('DELETE', '/api/exports/:id', (_req, res, [id]) => {
  const j = exportOr404(id);
  if (j.status !== 'queued' && j.status !== 'running') throw new HttpError(409, 'This export has already ended');
  send(res, 200, cancelExport(id));
});

route('GET', '/api/features', (_req, res) => send(res, 200, { speech: speechAvailable() }));

/* ---------- static editor ---------- */

const DIST = join(ROOT, 'dist');

async function serveStatic(req: IncomingMessage, res: ServerResponse, path: string) {
  let file = normalize(join(DIST, path));
  if (!file.startsWith(DIST)) throw notFound();
  if (path === '/') file = join(DIST, 'index.html');
  await sendFile(req, res, file, { cache: path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      throw notFound();
    }
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    for (const [m, re, handler] of routes) {
      const match = m === method && re.exec(path);
      if (match) return void (await handler(req, res, match.slice(1), url));
    }
    if (path.startsWith('/api/') || path === '/api') throw notFound();
    if (method !== 'GET') throw notFound();
    await serveStatic(req, res, path);
  } catch (e: any) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    if (res.headersSent) return void res.destroy();
    // Swallow what is left of the request body so the client can read the answer.
    req.resume();
    send(res, status, { error: status === 500 ? 'Something went wrong on the server' : e.message });
  }
});

server.requestTimeout = 0;
server.headersTimeout = 60_000;

// Leftovers of interrupted uploads.
for (const f of readdirSync(TMP)) rmSync(join(TMP, f), { recursive: true, force: true });

server.listen(PORT, () => {
  console.log(`Cutline is running at http://localhost:${PORT}`);
  if (!existsSync(join(DIST, 'index.html'))) console.warn('The editor is not built yet: run ./setup.sh');
  resumeProcessing();
  resumeExports();
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  shutdownExports();
  killChildren();
  server.close();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('SIGHUP', stop);
