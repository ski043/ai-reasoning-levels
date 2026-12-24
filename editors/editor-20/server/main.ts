/** Entry point: the HTTP server. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, FONT_DIR, MEDIA_DIR, PORT, ROOT, TMP_DIR, ensureDirs } from './config.ts';
import { HttpError, notFound } from './util.ts';
import { mimeFor, sendError, sendFile, type Ctx } from './http.ts';
import * as media from './media.ts';
import * as projects from './projects.ts';
import * as exports_ from './exports.ts';
import * as library from './library.ts';
import * as transcribe from './transcribe.ts';
import { beginShutdown, resumeProcessing } from './assets.ts';
import { collectGarbage } from './store.ts';
import { killChildren } from './ffmpeg.ts';
import { fontFiles } from '../shared/fonts.ts';

type Handler = (ctx: Ctx) => void | Promise<void>;
const ID = '([A-Za-z0-9_.-]+)';
const routes: Array<[string, RegExp, Handler]> = [];
const route = (method: string, pattern: string, handler: Handler) =>
  routes.push([method, new RegExp(`^${pattern.replace(/:id/g, ID)}/?$`), handler]);

route('POST', '/api/media', media.upload);
route('GET', '/api/media', media.list);
route('GET', '/api/media/:id', media.get);
route('DELETE', '/api/media/:id', media.remove);
route('GET', '/api/media/:id/file', media.original);
route('GET', '/api/media/:id/proxy', media.proxy);
route('GET', '/api/media/:id/thumbs', media.thumbs);
route('GET', '/api/media/:id/thumbs.json', media.thumbsMeta);
route('GET', '/api/media/:id/peaks', media.peaks);
route('GET', '/api/media/:id/pcm', media.pcm);
route('GET', '/api/media/:id/sound', media.sound);
route('POST', '/api/media/:id/freeze', media.freeze);
route('GET', '/api/media/:id/transcript', transcribe.get);
route('POST', '/api/media/:id/transcript', transcribe.start);
route('GET', '/api/speech', transcribe.status);

route('POST', '/api/projects', projects.create);
route('GET', '/api/projects', projects.list);
route('GET', '/api/projects/:id', projects.get);
route('PUT', '/api/projects/:id', projects.update);
route('DELETE', '/api/projects/:id', projects.remove);
route('POST', '/api/projects/:id/exports', exports_.create);
route('GET', '/api/projects/:id/exports', exports_.list);
route('GET', '/api/projects/:id/still', exports_.still);

route('GET', '/api/exports', exports_.list);
route('GET', '/api/exports/:id', exports_.get);
route('GET', '/api/exports/:id/file', exports_.file);
route('DELETE', '/api/exports/:id', exports_.cancel);

route('GET', '/api/library', library.list);
route('GET', '/api/library/:id/audio', library.preview);
route('POST', '/api/library/:id', library.add);

const DIST = path.join(ROOT, 'dist');
const fonts = new Map(fontFiles().map((f) => [f.url, path.join(FONT_DIR, f.file)]));

async function serveApp(ctx: Ctx): Promise<void> {
  const { pathname } = ctx.url;
  const font = fonts.get(pathname);
  if (font) return sendFile(ctx, font, { type: 'font/ttf', cache: 'public, max-age=31536000, immutable' });
  if (pathname === '/') return sendFile(ctx, path.join(DIST, 'index.html'), { type: 'text/html; charset=utf-8' });
  const file = path.join(DIST, path.normalize(decodeURIComponent(pathname)));
  if (!file.startsWith(DIST + path.sep)) throw notFound();
  const hashed = pathname.startsWith('/assets/');
  await sendFile(ctx, file, { type: mimeFor(path.extname(file)), cache: hashed ? 'public, max-age=31536000, immutable' : 'no-cache' });
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL((req.url ?? '/').replace(/^\/+/, '/'), 'http://localhost');
  const method = req.method === 'HEAD' ? 'GET' : req.method ?? 'GET';
  const ctx: Ctx = { req, res, url, params: [] };
  if (!url.pathname.startsWith('/api')) {
    if (method !== 'GET') throw notFound();
    return serveApp(ctx);
  }
  let pathExists = false;
  for (const [m, pattern, handler] of routes) {
    const match = pattern.exec(url.pathname);
    if (!match) continue;
    pathExists = true;
    if (m !== method) continue;
    ctx.params = match.slice(1);
    return handler(ctx);
  }
  throw pathExists ? new HttpError(405, 'That action is not possible here') : notFound('There is nothing at this address');
}

/** Half-finished uploads and files that were being made when the server was stopped. */
function removeLeftovers(): void {
  for (const f of fs.readdirSync(TMP_DIR)) fs.rmSync(path.join(TMP_DIR, f), { recursive: true, force: true });
  for (const f of fs.readdirSync(MEDIA_DIR, { recursive: true, encoding: 'utf8' })) {
    if (/\.tmp(\.[a-z0-9]+)?$/.test(f)) fs.rmSync(path.join(MEDIA_DIR, f), { force: true });
  }
}

async function start(): Promise<void> {
  ensureDirs();
  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      sendError(res, err);
      req.resume(); // drain what the client is still sending
    });
  });
  server.requestTimeout = 0; // large uploads may take a long time
  server.headersTimeout = 60_000;
  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Set PORT to another number.` : err.message);
    process.exit(1);
  });

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    beginShutdown();
    exports_.stopExports();
    server.close();
    server.closeAllConnections();
    killChildren('SIGTERM');
    setTimeout(() => { killChildren('SIGKILL'); process.exit(0); }, 300);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, shutdown);

  server.listen(PORT, () => {
    // Only now, so that a second copy started by mistake removes nothing. Synchronous, so no
    // request can be creating files in between.
    removeLeftovers();
    console.log(`Kerf is running on http://localhost:${PORT}  (data in ${DATA_DIR})`);
    resumeProcessing();
    exports_.resumeExports();
    void collectGarbage();
  });
}

void start();
