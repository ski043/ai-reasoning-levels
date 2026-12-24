import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { FONTS_DIR, PUBLIC_DIR } from './config.ts';
import { toPublicExport } from './db.ts';
import {
  cancelExport,
  getExportFilePath,
  getExportOrThrow,
  listProjectExports,
  startExport,
} from './exportService.ts';
import {
  deleteMedia,
  getMediaFilmstrip,
  getMediaOrThrow,
  getMediaThumbnailPath,
  getMediaWaveform,
  getPlayableMediaFile,
  listAllMedia,
  uploadMedia,
} from './mediaService.ts';
import {
  createProject,
  deleteProject,
  getProject,
  HttpError,
  listProjects,
  updateProject,
} from './projectService.ts';

const MAX_JSON_BYTES = 16 * 1024 * 1024; // 16 MB for huge timelines

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendNoContent(res: http.ServerResponse): void {
  res.writeHead(204, { 'Cache-Control': 'no-store' });
  res.end();
}

function sendError(res: http.ServerResponse, status: number, message: string): void {
  if (res.headersSent) {
    try {
      res.end();
    } catch {
      // ignore
    }
    return;
  }
  sendJson(res, status, { error: message });
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_JSON_BYTES) {
        req.pause();
        reject(new HttpError(400, 'JSON request body is too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', (err) => reject(new HttpError(400, `Request error: ${err.message}`)));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) {
        reject(new HttpError(400, 'Request body must not be empty'));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'Request body is not valid JSON'));
      }
    });
  });
}

function serveFileWithRange(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  filePath: string,
  mimeType: string,
  options: { downloadName?: string; cacheControl?: string } = {}
): void {
  if (!fs.existsSync(filePath)) {
    sendError(res, 404, 'File not found');
    return;
  }
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const isHead = req.method === 'HEAD';

  const baseHeaders: Record<string, string | number> = {
    'Content-Type': mimeType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': options.cacheControl ?? 'private, max-age=3600',
  };
  if (options.downloadName) {
    baseHeaders['Content-Disposition'] = `attachment; filename="${options.downloadName.replace(/"/g, '')}"`;
  }

  const rangeHeader = req.headers.range;
  if (!rangeHeader) {
    res.writeHead(200, {
      ...baseHeaders,
      'Content-Length': fileSize,
    });
    if (isHead) {
      res.end();
      return;
    }
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) sendError(res, 500, 'Error reading file');
      else res.destroy();
    });
    stream.pipe(res);
    return;
  }

  // Parse single HTTP byte range (bytes=start-end | bytes=start- | bytes=-suffix)
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) {
    res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
    res.end();
    return;
  }

  let start: number;
  let end: number;
  if (match[1] === '' && match[2] !== '') {
    // Suffix range: last N bytes
    const suffix = Number.parseInt(match[2], 10);
    if (!Number.isFinite(suffix) || suffix <= 0) {
      res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
      res.end();
      return;
    }
    start = Math.max(0, fileSize - suffix);
    end = fileSize - 1;
  } else {
    start = Number.parseInt(match[1], 10);
    end = match[2] !== '' ? Number.parseInt(match[2], 10) : fileSize - 1;
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= fileSize ||
    end < start
  ) {
    res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
    res.end();
    return;
  }

  end = Math.min(end, fileSize - 1);
  const chunkSize = end - start + 1;

  res.writeHead(206, {
    ...baseHeaders,
    'Content-Range': `bytes ${start}-${end}/${fileSize}`,
    'Content-Length': chunkSize,
  });

  if (isHead) {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath, { start, end });
  stream.on('error', () => {
    if (!res.headersSent) sendError(res, 500, 'Error reading file range');
    else res.destroy();
  });
  stream.pipe(res);
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): void {
  // Serve bundled local fonts from /fonts/*
  if (pathname.startsWith('/fonts/')) {
    const fontName = path.basename(pathname);
    const fontPath = path.join(FONTS_DIR, fontName);
    if (fs.existsSync(fontPath) && fs.statSync(fontPath).isFile()) {
      const ext = path.extname(fontPath).toLowerCase();
      serveFileWithRange(req, res, fontPath, STATIC_MIME[ext] || 'application/octet-stream', {
        cacheControl: 'public, max-age=31536000, immutable',
      });
      return;
    }
  }

  const safeRel = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let targetPath = path.join(PUBLIC_DIR, safeRel === '/' ? 'index.html' : safeRel);

  if (!targetPath.startsWith(PUBLIC_DIR)) {
    sendError(res, 404, 'Not found');
    return;
  }

  if (fs.existsSync(targetPath) && fs.statSync(targetPath).isFile()) {
    const ext = path.extname(targetPath).toLowerCase();
    const isHashedAsset = pathname.startsWith('/assets/');
    serveFileWithRange(req, res, targetPath, STATIC_MIME[ext] || 'application/octet-stream', {
      cacheControl: isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    return;
  }

  // SPA fallback for `/` and client routes (not `/api/*`)
  targetPath = path.join(PUBLIC_DIR, 'index.html');
  if (fs.existsSync(targetPath)) {
    serveFileWithRange(req, res, targetPath, 'text/html; charset=utf-8', {
      cacheControl: 'no-cache',
    });
    return;
  }

  sendError(res, 404, 'Frontend build not found. Run ./setup.sh first.');
}

async function handleApi(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  method: string,
  pathname: string,
  url: URL
): Promise<void> {
  // ---------------- MEDIA ----------------
  if (pathname === '/api/media' && method === 'POST') {
    const name = url.searchParams.get('name');
    const media = await uploadMedia(req, name);
    sendJson(res, 201, media);
    return;
  }

  if (pathname === '/api/media' && method === 'GET') {
    sendJson(res, 200, { media: listAllMedia() });
    return;
  }

  let m = /^\/api\/media\/([^/]+)\/file$/.exec(pathname);
  if (m && (method === 'GET' || method === 'HEAD')) {
    const id = decodeURIComponent(m[1]);
    const rec = getMediaOrThrow(id);
    serveFileWithRange(req, res, rec.filePath, rec.mimeType);
    return;
  }

  m = /^\/api\/media\/([^/]+)\/playable$/.exec(pathname);
  if (m && (method === 'GET' || method === 'HEAD')) {
    const id = decodeURIComponent(m[1]);
    const { filePath, mimeType } = await getPlayableMediaFile(id);
    serveFileWithRange(req, res, filePath, mimeType);
    return;
  }

  m = /^\/api\/media\/([^/]+)\/thumbnail$/.exec(pathname);
  if (m && (method === 'GET' || method === 'HEAD')) {
    const id = decodeURIComponent(m[1]);
    const thumbPath = await getMediaThumbnailPath(id);
    serveFileWithRange(req, res, thumbPath, 'image/jpeg', { cacheControl: 'public, max-age=86400' });
    return;
  }

  m = /^\/api\/media\/([^/]+)\/filmstrip\.json$/.exec(pathname);
  if (m && method === 'GET') {
    const id = decodeURIComponent(m[1]);
    const { meta } = await getMediaFilmstrip(id);
    sendJson(res, 200, meta);
    return;
  }

  m = /^\/api\/media\/([^/]+)\/filmstrip$/.exec(pathname);
  if (m && (method === 'GET' || method === 'HEAD')) {
    const id = decodeURIComponent(m[1]);
    const { imagePath } = await getMediaFilmstrip(id);
    serveFileWithRange(req, res, imagePath, 'image/jpeg', { cacheControl: 'public, max-age=86400' });
    return;
  }

  m = /^\/api\/media\/([^/]+)\/waveform$/.exec(pathname);
  if (m && method === 'GET') {
    const id = decodeURIComponent(m[1]);
    const wave = await getMediaWaveform(id);
    sendJson(res, 200, wave);
    return;
  }

  m = /^\/api\/media\/([^/]+)$/.exec(pathname);
  if (m && method === 'DELETE') {
    const id = decodeURIComponent(m[1]);
    deleteMedia(id);
    sendNoContent(res);
    return;
  }

  // ---------------- PROJECTS ----------------
  if (pathname === '/api/projects' && method === 'POST') {
    const body = await readJsonBody(req);
    const project = createProject(body);
    sendJson(res, 201, project);
    return;
  }

  if (pathname === '/api/projects' && method === 'GET') {
    sendJson(res, 200, { projects: listProjects() });
    return;
  }

  m = /^\/api\/projects\/([^/]+)\/exports$/.exec(pathname);
  if (m && method === 'POST') {
    const id = decodeURIComponent(m[1]);
    const job = startExport(id);
    sendJson(res, 202, job);
    return;
  }

  if (m && method === 'GET') {
    const id = decodeURIComponent(m[1]);
    sendJson(res, 200, { exports: listProjectExports(id) });
    return;
  }

  m = /^\/api\/projects\/([^/]+)$/.exec(pathname);
  if (m && method === 'GET') {
    const id = decodeURIComponent(m[1]);
    sendJson(res, 200, getProject(id));
    return;
  }

  if (m && method === 'PUT') {
    const id = decodeURIComponent(m[1]);
    const body = await readJsonBody(req);
    sendJson(res, 200, updateProject(id, body));
    return;
  }

  if (m && method === 'DELETE') {
    const id = decodeURIComponent(m[1]);
    deleteProject(id);
    sendNoContent(res);
    return;
  }

  // ---------------- EXPORTS ----------------
  m = /^\/api\/exports\/([^/]+)\/file$/.exec(pathname);
  if (m && (method === 'GET' || method === 'HEAD')) {
    const id = decodeURIComponent(m[1]);
    const { filePath, downloadName } = getExportFilePath(id);
    serveFileWithRange(req, res, filePath, 'video/mp4', {
      downloadName,
      cacheControl: 'private, max-age=3600',
    });
    return;
  }

  m = /^\/api\/exports\/([^/]+)$/.exec(pathname);
  if (m && method === 'GET') {
    const id = decodeURIComponent(m[1]);
    sendJson(res, 200, toPublicExport(getExportOrThrow(id)));
    return;
  }

  if (m && method === 'DELETE') {
    const id = decodeURIComponent(m[1]);
    sendJson(res, 200, cancelExport(id));
    return;
  }

  throw new HttpError(404, `API endpoint ${method} ${pathname} not found`);
}

export function createAppServer(): http.Server {
  const server = http.createServer((req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const rawUrl = req.url || '/';

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
    } catch {
      sendError(res, 400, 'Malformed request URL');
      return;
    }

    const pathname = parsedUrl.pathname;

    if (pathname.startsWith('/api/')) {
      handleApi(req, res, method, pathname, parsedUrl).catch((err: unknown) => {
        if (err instanceof HttpError) {
          sendError(res, err.status, err.message);
        } else {
          const msg = err instanceof Error ? err.message : 'Internal server error';
          console.error('[API Error]', method, pathname, err);
          sendError(res, 500, msg);
        }
      });
      return;
    }

    if (method === 'GET' || method === 'HEAD') {
      serveStatic(req, res, pathname);
      return;
    }

    sendError(res, 404, 'Not found');
  });

  // Allow long-running 2 GB uploads without premature timeouts
  server.requestTimeout = 0;
  server.headersTimeout = 60_000;
  server.keepAliveTimeout = 65_000;

  return server;
}
