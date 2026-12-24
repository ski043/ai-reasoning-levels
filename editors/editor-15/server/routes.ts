import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { CLIENT_DIST_DIR } from './config.js';
import {
  deleteProjectRow,
  getExportById,
  getMediaById,
  getProjectById,
  insertProject,
  listExportsByProject,
  listMedia,
  listProjects,
  toPublicExport,
  toPublicMedia,
  updateProjectVersioned,
} from './db.js';
import { cancelExportJob, createExportJob } from './exporter.js';
import {
  deleteMediaWithCleanup,
  getOrCreateThumbnail,
  getOrCreateWaveform,
  handleMediaUpload,
  streamFileWithRange,
} from './media.js';
import { validateProjectPayload } from './validation.js';

const MAX_JSON_BYTES = 10 * 1024 * 1024; // 10 MB for project JSON

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendError(res: ServerResponse, status: number, message: string): void {
  sendJson(res, status, { error: message });
}

function readJsonBody(req: IncomingMessage): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let failed = false;

    req.on('data', (chunk: Buffer) => {
      if (failed) return;
      total += chunk.length;
      if (total > MAX_JSON_BYTES) {
        failed = true;
        resolve({ ok: false, error: 'Request JSON body is too large' });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', () => {
      if (!failed) {
        failed = true;
        resolve({ ok: false, error: 'Failed to read request body' });
      }
    });
    req.on('end', () => {
      if (failed) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) {
        resolve({ ok: false, error: 'Request body is empty' });
        return;
      }
      try {
        resolve({ ok: true, value: JSON.parse(raw) });
      } catch {
        resolve({ ok: false, error: 'Invalid JSON in request body' });
      }
    });
  });
}

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): void {
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let target = path.join(CLIENT_DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!target.startsWith(CLIENT_DIST_DIR)) {
    sendError(res, 404, 'Not found');
    return;
  }

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(CLIENT_DIST_DIR, 'index.html');
  }

  if (!fs.existsSync(target)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><body><h1>Cutline Editor</h1><p>Frontend not built yet. Run ./setup.sh</p></body></html>');
    return;
  }

  const ext = path.extname(target).toLowerCase();
  const mime = STATIC_MIME[ext] || 'application/octet-stream';
  const stat = fs.statSync(target);
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(target).pipe(res);
}

export async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  // --- API ROUTES ---
  if (pathname.startsWith('/api/')) {
    try {
      // MEDIA
      if (pathname === '/api/media' && method === 'POST') {
        const name = url.searchParams.get('name') || 'upload.bin';
        const result = await handleMediaUpload(req, name);
        if (!result.ok) {
          sendError(res, result.status, result.error);
          return;
        }
        sendJson(res, 201, toPublicMedia(result.row));
        return;
      }

      if (pathname === '/api/media' && method === 'GET') {
        const rows = listMedia();
        sendJson(res, 200, { media: rows.map(toPublicMedia) });
        return;
      }

      const mediaFileMatch = /^\/api\/media\/([^/]+)\/file$/.exec(pathname);
      if (mediaFileMatch && (method === 'GET' || method === 'HEAD')) {
        const id = decodeURIComponent(mediaFileMatch[1]);
        const row = getMediaById(id);
        if (!row) {
          sendError(res, 404, 'Media not found');
          return;
        }
        streamFileWithRange(req, res, row.filePath, row.mimeType);
        return;
      }

      const mediaThumbMatch = /^\/api\/media\/([^/]+)\/thumbnail$/.exec(pathname);
      if (mediaThumbMatch && method === 'GET') {
        const id = decodeURIComponent(mediaThumbMatch[1]);
        const row = getMediaById(id);
        if (!row) {
          sendError(res, 404, 'Media not found');
          return;
        }
        const t = Number.parseFloat(url.searchParams.get('t') || '0') || 0;
        const w = Number.parseInt(url.searchParams.get('w') || '160', 10) || 160;
        const thumbPath = await getOrCreateThumbnail(row, t, w);
        if (!thumbPath) {
          sendError(res, 404, 'Thumbnail not available');
          return;
        }
        streamFileWithRange(req, res, thumbPath, 'image/jpeg');
        return;
      }

      const mediaWaveMatch = /^\/api\/media\/([^/]+)\/waveform$/.exec(pathname);
      if (mediaWaveMatch && method === 'GET') {
        const id = decodeURIComponent(mediaWaveMatch[1]);
        const row = getMediaById(id);
        if (!row) {
          sendError(res, 404, 'Media not found');
          return;
        }
        const peaks = await getOrCreateWaveform(row);
        sendJson(res, 200, { peaks });
        return;
      }

      const mediaIdMatch = /^\/api\/media\/([^/]+)$/.exec(pathname);
      if (mediaIdMatch && method === 'DELETE') {
        const id = decodeURIComponent(mediaIdMatch[1]);
        const result = deleteMediaWithCleanup(id);
        if (result.status === 204) {
          res.writeHead(204);
          res.end();
          return;
        }
        sendError(res, result.status, result.error);
        return;
      }

      // PROJECTS
      if (pathname === '/api/projects' && method === 'POST') {
        const body = await readJsonBody(req);
        if (!body.ok) {
          sendError(res, 400, body.error);
          return;
        }
        const validated = validateProjectPayload(body.value, false);
        if (!validated.ok) {
          sendError(res, 400, validated.error);
          return;
        }
        const id = crypto.randomUUID();
        const project = insertProject(id, validated.data);
        sendJson(res, 201, project);
        return;
      }

      if (pathname === '/api/projects' && method === 'GET') {
        const projects = listProjects();
        sendJson(res, 200, { projects });
        return;
      }

      const projectExportsMatch = /^\/api\/projects\/([^/]+)\/exports$/.exec(pathname);
      if (projectExportsMatch && method === 'POST') {
        const projectId = decodeURIComponent(projectExportsMatch[1]);
        const exportRow = createExportJob(projectId);
        if (!exportRow) {
          sendError(res, 404, 'Project not found');
          return;
        }
        sendJson(res, 202, toPublicExport(exportRow));
        return;
      }

      if (projectExportsMatch && method === 'GET') {
        const projectId = decodeURIComponent(projectExportsMatch[1]);
        const proj = getProjectById(projectId);
        if (!proj) {
          sendError(res, 404, 'Project not found');
          return;
        }
        const rows = listExportsByProject(projectId);
        sendJson(res, 200, { exports: rows.map(toPublicExport) });
        return;
      }

      const projectIdMatch = /^\/api\/projects\/([^/]+)$/.exec(pathname);
      if (projectIdMatch) {
        const id = decodeURIComponent(projectIdMatch[1]);

        if (method === 'GET') {
          const project = getProjectById(id);
          if (!project) {
            sendError(res, 404, 'Project not found');
            return;
          }
          sendJson(res, 200, project);
          return;
        }

        if (method === 'PUT') {
          const body = await readJsonBody(req);
          if (!body.ok) {
            sendError(res, 400, body.error);
            return;
          }
          const validated = validateProjectPayload(body.value, true);
          if (!validated.ok) {
            sendError(res, 400, validated.error);
            return;
          }
          const updated = updateProjectVersioned(id, validated.version!, validated.data);
          if (updated.status === 'not_found') {
            sendError(res, 404, 'Project not found');
            return;
          }
          if (updated.status === 'conflict') {
            sendError(res, 409, 'Version conflict: project has been modified by another request');
            return;
          }
          sendJson(res, 200, updated.project);
          return;
        }

        if (method === 'DELETE') {
          const deleted = deleteProjectRow(id);
          if (!deleted) {
            sendError(res, 404, 'Project not found');
            return;
          }
          res.writeHead(204);
          res.end();
          return;
        }
      }

      // EXPORTS
      const exportFileMatch = /^\/api\/exports\/([^/]+)\/file$/.exec(pathname);
      if (exportFileMatch && (method === 'GET' || method === 'HEAD')) {
        const id = decodeURIComponent(exportFileMatch[1]);
        const row = getExportById(id);
        if (!row) {
          sendError(res, 404, 'Export not found');
          return;
        }
        if (row.status !== 'done' || !row.outputPath || !fs.existsSync(row.outputPath)) {
          sendError(res, 409, `Export is not ready (status: ${row.status})`);
          return;
        }
        streamFileWithRange(req, res, row.outputPath, 'video/mp4', `export-${id.slice(0, 8)}.mp4`);
        return;
      }

      const exportIdMatch = /^\/api\/exports\/([^/]+)$/.exec(pathname);
      if (exportIdMatch) {
        const id = decodeURIComponent(exportIdMatch[1]);

        if (method === 'GET') {
          const row = getExportById(id);
          if (!row) {
            sendError(res, 404, 'Export not found');
            return;
          }
          sendJson(res, 200, toPublicExport(row));
          return;
        }

        if (method === 'DELETE') {
          const result = cancelExportJob(id);
          if (result.status === 200) {
            sendJson(res, 200, toPublicExport(result.export));
            return;
          }
          sendError(res, result.status, result.error);
          return;
        }
      }

      sendError(res, 404, 'API endpoint not found');
      return;
    } catch (err) {
      console.error('Unhandled API error:', err);
      if (!res.headersSent) {
        sendError(res, 500, 'Internal server error');
      }
      return;
    }
  }

  // --- FRONTEND STATIC FILES ---
  if (method === 'GET' || method === 'HEAD') {
    serveStatic(req, res, pathname);
    return;
  }

  sendError(res, 404, 'Not found');
}
