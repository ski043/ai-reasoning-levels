import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { CLIENT_DIST_DIR, ensureDataDirs, FONTS_DIR, PORT } from './config.js';
import { closeDb, getDb } from './db.js';
import {
  cancelExport,
  getExportById,
  getExportRowById,
  listExportsForProject,
  recoverInterruptedExports,
  shutdownExports,
  startExport,
} from './exports.js';
import {
  deleteMediaFilesAndCache,
  getAllMediaItems,
  getMediaRowById,
  getOrCreateFilmstrip,
  getOrCreatePreviewProxy,
  getOrCreateThumbnail,
  getOrCreateWaveform,
  handleMediaUpload,
  streamFileWithRanges,
} from './media.js';
import {
  createProject,
  deleteProject,
  getProjectById,
  isMediaUsedByAnyProject,
  listProjects,
  updateProject,
} from './projects.js';
import { registerServerFonts } from './renderer.js';

ensureDataDirs();
getDb();
registerServerFonts();

const app = express();
app.disable('x-powered-by');

// Parse JSON for non-upload routes (generous limit for large project timelines)
const jsonParser = express.json({ limit: '50mb' });

app.use((req: Request, res: Response, next: NextFunction) => {
  // Raw binary streaming upload endpoint MUST NOT run through express.json()
  if (req.method === 'POST' && req.path === '/api/media') {
    next();
    return;
  }
  jsonParser(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: 'Invalid JSON request body' });
      return;
    }
    next();
  });
});

function paramId(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? raw[0] : raw;
}

// =========================================================================
// MEDIA API (SPEC.md + derived preview assets)
// =========================================================================

app.post('/api/media', (req: Request, res: Response) => {
  void handleMediaUpload(req, res);
});

app.get('/api/media', (_req: Request, res: Response) => {
  res.status(200).json({ media: getAllMediaItems() });
});

app.get('/api/media/:id/file', (req: Request, res: Response) => {
  const row = getMediaRowById(paramId(req));
  if (!row) {
    res.status(404).json({ error: 'Media not found' });
    return;
  }
  streamFileWithRanges(req, res, row.file_path, row.mime_type, row.name);
});

app.get('/api/media/:id/preview', async (req: Request, res: Response) => {
  const row = getMediaRowById(paramId(req));
  if (!row) {
    res.status(404).json({ error: 'Media not found' });
    return;
  }
  try {
    const proxy = await getOrCreatePreviewProxy(row);
    streamFileWithRanges(req, res, proxy.path, proxy.mimeType, row.name);
  } catch {
    streamFileWithRanges(req, res, row.file_path, row.mime_type, row.name);
  }
});

app.get('/api/media/:id/thumbnail', async (req: Request, res: Response) => {
  const row = getMediaRowById(paramId(req));
  if (!row) {
    res.status(404).json({ error: 'Media not found' });
    return;
  }
  if (row.type === 'audio') {
    res.status(404).json({ error: 'Audio media does not have a video thumbnail' });
    return;
  }
  try {
    const thumbPath = await getOrCreateThumbnail(row);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    fs.createReadStream(thumbPath).pipe(res);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Thumbnail generation failed' });
  }
});

app.get('/api/media/:id/filmstrip', async (req: Request, res: Response) => {
  const row = getMediaRowById(paramId(req));
  if (!row) {
    res.status(404).json({ error: 'Media not found' });
    return;
  }
  if (row.type === 'audio') {
    res.status(404).json({ error: 'Audio media does not have a filmstrip' });
    return;
  }
  try {
    const info = await getOrCreateFilmstrip(row);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('X-Filmstrip-Count', String(info.count));
    res.setHeader('X-Filmstrip-Width', String(info.frameWidth));
    res.setHeader('X-Filmstrip-Height', String(info.frameHeight));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    fs.createReadStream(info.path).pipe(res);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Filmstrip generation failed' });
  }
});

app.get('/api/media/:id/waveform', async (req: Request, res: Response) => {
  const row = getMediaRowById(paramId(req));
  if (!row) {
    res.status(404).json({ error: 'Media not found' });
    return;
  }
  if (!row.has_audio) {
    res.status(200).json({ peaks: [], duration: row.duration ?? 0, sampleRate: 4000 });
    return;
  }
  try {
    const wave = await getOrCreateWaveform(row);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.status(200).json(wave);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Waveform extraction failed' });
  }
});

app.delete('/api/media/:id', (req: Request, res: Response) => {
  const row = getMediaRowById(paramId(req));
  if (!row) {
    res.status(404).json({ error: 'Media not found' });
    return;
  }
  if (isMediaUsedByAnyProject(row.id)) {
    res.status(409).json({ error: 'Media is currently used by a project and cannot be deleted' });
    return;
  }
  const db = getDb();
  db.prepare('DELETE FROM media WHERE id = ?').run(row.id);
  deleteMediaFilesAndCache(row);
  res.status(204).end();
});

// =========================================================================
// PROJECTS API (SPEC.md)
// =========================================================================

app.post('/api/projects', (req: Request, res: Response) => {
  const result = createProject(req.body);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json(result.project);
});

app.get('/api/projects', (_req: Request, res: Response) => {
  res.status(200).json({ projects: listProjects() });
});

app.get('/api/projects/:id', (req: Request, res: Response) => {
  const project = getProjectById(paramId(req));
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  res.status(200).json(project);
});

app.put('/api/projects/:id', (req: Request, res: Response) => {
  const result = updateProject(paramId(req), req.body);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(200).json(result.project);
});

app.delete('/api/projects/:id', (req: Request, res: Response) => {
  const deleted = deleteProject(paramId(req));
  if (!deleted) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  res.status(204).end();
});

// =========================================================================
// EXPORTS API (SPEC.md)
// =========================================================================

app.post('/api/projects/:id/exports', (req: Request, res: Response) => {
  const result = startExport(paramId(req));
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(202).json(result.job);
});

app.get('/api/projects/:id/exports', (req: Request, res: Response) => {
  const id = paramId(req);
  const project = getProjectById(id);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  res.status(200).json({ exports: listExportsForProject(id) });
});

app.get('/api/exports/:id', (req: Request, res: Response) => {
  const job = getExportById(paramId(req));
  if (!job) {
    res.status(404).json({ error: 'Export not found' });
    return;
  }
  res.status(200).json(job);
});

app.get('/api/exports/:id/file', (req: Request, res: Response) => {
  const row = getExportRowById(paramId(req));
  if (!row) {
    res.status(404).json({ error: 'Export not found' });
    return;
  }
  if (row.status !== 'done') {
    res.status(409).json({ error: `Export is not done (current status: ${row.status})` });
    return;
  }
  if (!fs.existsSync(row.output_path)) {
    res.status(404).json({ error: 'Exported video file is missing' });
    return;
  }
  const project = JSON.parse(row.snapshot_json) as { name?: string };
  const safeBase = (project.name || 'export').replace(/[^a-zA-Z0-9._ -]/g, '_').trim() || 'export';
  const asAttachment = req.query.download === '1';
  streamFileWithRanges(req, res, row.output_path, 'video/mp4', `${safeBase}.mp4`, asAttachment);
});

app.delete('/api/exports/:id', (req: Request, res: Response) => {
  const result = cancelExport(paramId(req));
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(200).json(result.job);
});

// Unknown API routes -> 404 JSON
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// =========================================================================
// STATIC FRONTEND & FONTS
// =========================================================================

if (fs.existsSync(FONTS_DIR)) {
  app.use('/fonts', express.static(FONTS_DIR, { maxAge: '1y', immutable: true }));
}

if (fs.existsSync(CLIENT_DIST_DIR)) {
  app.use(express.static(CLIENT_DIST_DIR, { index: 'index.html' }));
  app.get('/{*splat}', (_req: Request, res: Response) => {
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
}

// Generic error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled server error:', err);
  if (!res.headersSent) {
    res.status(500).json({ error: err.message || 'Internal server error' });
  }
});

// =========================================================================
// SERVER STARTUP & GRACEFUL SHUTDOWN
// =========================================================================

const server = http.createServer(app);
// Allow large 2GB uploads without timing out prematurely
server.requestTimeout = 0;
server.headersTimeout = 120_000;

server.listen(PORT, () => {
  console.log(`Cutline server listening on http://localhost:${PORT}`);
  recoverInterruptedExports();
});

let exiting = false;
function gracefulShutdown(signal: string): void {
  if (exiting) return;
  exiting = true;
  console.log(`Received ${signal}, shutting down cleanly...`);
  shutdownExports();
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => {
    closeDb();
    process.exit(0);
  }, 3000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
