// The Kerf server: the API of SPEC.md, the editor's extra endpoints and the web app itself.

import fs from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import type { AudioFx, AudioPreset } from '../shared/model.ts';
import * as captions from './captions.ts';
import { captionsAvailable } from './captions-model.ts';
import { PORT, TMP_DIR, WEB_DIR, DATA_DIR } from './config.ts';
import { db } from './db.ts';
import * as exports_ from './exports.ts';
import { HttpError, notFound, sendFile, sendJson } from './http.ts';
import * as media from './media.ts';
import { mediaDir, originalPath, storedInfo } from './media-db.ts';
import { still } from './still.ts';
import { killAll } from './proc.ts';
import { enqueue, mediaFile, peaksOf, proxyIndex, resumeProcessing } from './processing.ts';
import * as projects from './projects.ts';
import { ensureVariant } from './variants.ts';

type Handler = (req: IncomingMessage, res: ServerResponse, args: string[], url: URL) => unknown;

const routes: [string, RegExp, Handler][] = [];
const route = (method: string, pattern: string, handler: Handler) => {
  const re = new RegExp(`^${pattern.replace(/:\w+/g, '([^/]+)')}/?$`);
  routes.push([method, re, handler]);
};

route('GET', '/api/status', (_req, res) => sendJson(res, 200, { ok: true, captions: captionsAvailable() }));

route('POST', '/api/media', (req, res, _a, url) => media.upload(req, res, url));
route('GET', '/api/media', (_req, res) => media.list(res));
route('GET', '/api/media/:id', (_req, res, [id]) => sendJson(res, 200, media.mediaJson(media.requireMedia(id!))));
route('DELETE', '/api/media/:id', (_req, res, [id]) => media.remove(res, id!));
route('GET', '/api/media/:id/file', (req, res, [id]) => {
  const row = media.requireMedia(id!);
  sendFile(req, res, originalPath(row), { type: media.originalType(row) });
});

// One frame at full size, for freeze frames.
route('GET', '/api/media/:id/frame', async (_req, res, [id], url) => {
  const png = await still(media.requireMedia(id!), Number(url.searchParams.get('t')) || 0);
  res.writeHead(200, { 'content-type': 'image/png', 'content-length': png.length, 'cache-control': 'no-store' });
  res.end(png);
});

route('GET', '/api/media/:id/index', (_req, res, [id], url) => {
  const row = media.requireMedia(id!);
  if (row.type !== 'video') throw notFound('A preview of this file');
  const index = proxyIndex(row.id);
  if (!index) {
    if (row.status === 'processing') enqueue(row.id);
    return sendJson(res, 200, { pending: true, failed: row.status === 'failed' });
  }
  const from = Math.max(0, Math.min(index.offsets.length - 1, Number(url.searchParams.get('from')) || 0));
  sendJson(res, 200, { ...index, from, offsets: index.offsets.slice(from), keys: index.keys.filter((k) => k >= from) });
});
route('GET', '/api/media/:id/proxy', (req, res, [id]) => {
  const row = media.requireMedia(id!);
  sendFile(req, res, mediaFile(row.id, 'proxy.h264'), { type: 'video/h264', cache: 'no-store' });
});

route('GET', '/api/media/:id/audio', async (req, res, [id], url) => {
  const row = media.requireMedia(id!);
  if (!row.has_audio) throw notFound('Sound in this file');
  const q = url.searchParams;
  const stretch = Math.min(16, Math.max(0.1, Number(q.get('stretch')) || 1));
  const fx: AudioFx = {
    denoise: Math.min(1, Math.max(0, Number(q.get('denoise')) || 0)),
    voice: q.get('voice') === '1',
    preset: (q.get('preset') as AudioPreset | null) ?? null,
  };
  const plain = stretch === 1 && !fx.denoise && !fx.voice && !fx.preset;
  const file = plain ? mediaFile(row.id, 'audio.pcm') : await ensureVariant({ mediaId: row.id, stretch, fx });
  if (!fs.existsSync(file)) {
    enqueue(row.id, true);
    throw notFound('The prepared sound');
  }
  res.setHeader('x-complete', row.status === 'ready' || !plain ? '1' : '0');
  // The player reads in one-second blocks and may ask past the end: that is silence, not an error.
  const from = /^bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1];
  if (from && Number(from) >= fs.statSync(file).size) {
    res.writeHead(204, { 'cache-control': 'no-store' });
    res.end();
    return;
  }
  sendFile(req, res, file, { type: 'application/octet-stream', cache: 'no-store' });
});

route('GET', '/api/media/:id/peaks', (_req, res, [id]) => {
  const row = media.requireMedia(id!);
  const data = peaksOf(row.id);
  res.writeHead(200, {
    'content-type': 'application/octet-stream',
    'content-length': data.length,
    'cache-control': 'no-store',
    'x-complete': row.status === 'ready' ? '1' : '0',
  });
  res.end(data);
});

route('GET', '/api/media/:id/thumbs', (_req, res, [id]) => {
  const row = media.requireMedia(id!);
  sendJson(res, 200, storedInfo(row).thumbs ?? { pending: row.status === 'processing' });
});
route('GET', '/api/media/:id/thumbs/:n', (req, res, [id, n]) => {
  const row = media.requireMedia(id!);
  if (!/^\d{1,5}$/.test(n!)) throw notFound('The thumbnail');
  sendFile(req, res, path.join(mediaDir(row.id), `thumbs-${n}.jpg`), { cache: 'max-age=31536000, immutable' });
});
route('GET', '/api/media/:id/preview', (req, res, [id]) => {
  const row = media.requireMedia(id!);
  if (row.type !== 'image') throw notFound('A preview of this file');
  sendFile(req, res, path.join(mediaDir(row.id), 'preview.png'));
});

route('POST', '/api/projects', (req, res) => projects.create(req, res));
route('GET', '/api/projects', (_req, res) => projects.list(res));
route('GET', '/api/projects/:id', (_req, res, [id]) => sendJson(res, 200, projects.requireProject(id!)));
route('PUT', '/api/projects/:id', (req, res, [id]) => projects.update(req, res, id!));
route('DELETE', '/api/projects/:id', (_req, res, [id]) => projects.remove(res, id!));

route('POST', '/api/projects/:id/exports', (req, res, [id]) => exports_.create(req, res, id!));
route('GET', '/api/projects/:id/exports', (_req, res, [id]) => exports_.listFor(res, id!));
route('GET', '/api/exports/:id', (_req, res, [id]) => exports_.get(res, id!));
route('GET', '/api/exports/:id/file', (req, res, [id]) => exports_.file(req, res, id!));
route('DELETE', '/api/exports/:id', (_req, res, [id]) => exports_.cancel(res, id!));

route('POST', '/api/projects/:id/transcribe', (req, res, [id]) => captions.create(req, res, id!));
route('GET', '/api/jobs/:id', (_req, res, [id]) => captions.get(res, id!));

function serveApp(req: IncomingMessage, res: ServerResponse, pathname: string): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw notFound('That address');
  const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = path.resolve(WEB_DIR, relative);
  if (!file.startsWith(WEB_DIR + path.sep)) throw notFound('That page');
  const hashed = relative.startsWith('assets/');
  sendFile(req, res, file, { cache: hashed ? 'max-age=31536000, immutable' : 'no-cache' });
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let pathname: string;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      throw new HttpError(400, 'The address is not valid.');
    }
    if (pathname.startsWith('/api/') || pathname === '/api') {
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      for (const [m, re, handler] of routes) {
        if (m !== method) continue;
        const match = re.exec(pathname);
        if (match) {
          await handler(req, res, match.slice(1), url);
          return;
        }
      }
      throw notFound('That address');
    }
    serveApp(req, res, pathname);
  } catch (e) {
    const known = e instanceof HttpError;
    if (!known) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ECONNRESET' || code === 'ERR_STREAM_PREMATURE_CLOSE') return void res.destroy();
      console.error(`${req.method} ${req.url}:`, e);
    }
    if (res.headersSent) return void res.destroy();
    const status = known ? e.status : (e as NodeJS.ErrnoException).code === 'ENOSPC' ? 507 : 500;
    // Let the client finish sending before answering, or it may never read the answer.
    req.resume();
    sendJson(res, status, { error: known ? e.message : status === 507 ? 'The disk is full.' : 'Something went wrong on the server.' });
  }
}

// Uploads that were cut off by a stop are useless.
for (const f of fs.readdirSync(TMP_DIR)) fs.rmSync(path.join(TMP_DIR, f), { recursive: true, force: true });

const server = createServer((req, res) => void handle(req, res));
server.requestTimeout = 0; // a 2 GB upload may take a while
server.headersTimeout = 60_000;

server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Set PORT to another number.` : e.message);
  process.exit(1);
});

server.listen(PORT, () => {
  console.log(`Kerf is running at http://localhost:${PORT}  (data in ${DATA_DIR})`);
  if (!fs.existsSync(path.join(WEB_DIR, 'index.html'))) console.log('The web app is not built yet; run ./setup.sh first.');
  resumeProcessing();
  media.collectDeleted();
  exports_.resumeExports();
});

let closing = false;
function shutdown(): void {
  if (closing) return;
  closing = true;
  exports_.stopExports();
  killAll();
  server.close();
  server.closeAllConnections();
  try {
    db.close();
  } catch {
    // already closed
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGHUP', shutdown);
