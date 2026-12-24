import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { PATHS, PORT, ensureDataDirs } from './config.js';
import {
  closeDb,
  deleteMediaById,
  deleteProjectById,
  getDb,
  getExportById,
  getMediaById,
  getProjectById,
  insertMedia,
  insertProject,
  isMediaUsedByAnyProject,
  listMedia,
  listProjects,
  toPublicExport,
  toPublicMedia,
  updateProjectWithVersion,
} from './db.js';
import { cancelExport, enqueueExport, initExportWorker, stopAllExports } from './exporter.js';
import {
  getOrGenerateFilmstrip,
  getOrGenerateThumbnail,
  getOrGenerateWaveform,
  probeMediaFile,
} from './media.js';
import { validateProjectBody } from './validation.js';

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDistDir = path.resolve(__dirname, '../../dist/client');

ensureDataDirs();
getDb();
initExportWorker();

const app = express();

// Only parse JSON for non-upload routes
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'POST' && req.path === '/api/media') {
    return next();
  }
  return express.json({ limit: '10mb' })(req, res, next);
});

// Handle malformed JSON bodies cleanly
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON in request body.' });
    return;
  }
  next(err);
});

function sendFileWithRange(req: Request, res: Response, filePath: string, contentType: string, downloadName?: string): void {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File not found on disk.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  if (downloadName) {
    res.setHeader('Content-Disposition', `inline; filename="${downloadName.replace(/"/g, '')}"`);
  }

  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const startStr = match[1];
    const endStr = match[2];
    let start = startStr ? parseInt(startStr, 10) : 0;
    let end = endStr ? parseInt(endStr, 10) : fileSize - 1;
    if (!startStr && endStr) {
      const suffix = parseInt(endStr, 10);
      start = Math.max(0, fileSize - suffix);
      end = fileSize - 1;
    }
    if (start >= fileSize || end >= fileSize || start > end || Number.isNaN(start) || Number.isNaN(end)) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(chunkSize));
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.status(200);
    res.setHeader('Content-Length', String(fileSize));
    fs.createReadStream(filePath).pipe(res);
  }
}

// ==================== MEDIA API ====================

app.post('/api/media', async (req: Request, res: Response) => {
  const rawName = typeof req.query.name === 'string' && req.query.name.trim() ? req.query.name.trim() : 'upload.bin';
  const safeName = path.basename(rawName);
  const ext = path.extname(safeName).slice(0, 12);
  const id = randomUUID();
  const tmpPath = path.join(PATHS.tmpDir, `${id}${ext}`);

  let totalBytes = 0;
  let exceeded = false;

  try {
    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(tmpPath);
      req.on('data', (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_UPLOAD_BYTES) {
          exceeded = true;
          ws.destroy();
          req.destroy();
          reject(new Error('File exceeds maximum size of 2 GB.'));
        }
      });
      req.on('error', (err) => {
        ws.destroy();
        reject(err);
      });
      ws.on('error', (err) => reject(err));
      ws.on('finish', () => resolve());
      req.pipe(ws);
    });
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    res.status(400).json({ error: exceeded ? 'File exceeds maximum size of 2 GB.' : (err as Error).message });
    return;
  }

  if (totalBytes === 0) {
    fs.rmSync(tmpPath, { force: true });
    res.status(400).json({ error: 'Uploaded file is empty.' });
    return;
  }

  try {
    const probed = await probeMediaFile(tmpPath, safeName);
    const finalPath = path.join(PATHS.mediaDir, `${id}${ext}`);
    fs.renameSync(tmpPath, finalPath);

    const rec = {
      id,
      name: safeName,
      type: probed.type,
      duration: probed.duration,
      width: probed.width,
      height: probed.height,
      hasAudio: probed.hasAudio,
      filePath: finalPath,
      mimeType: probed.mimeType,
      sizeBytes: totalBytes,
    };
    insertMedia(rec);
    res.status(201).json(toPublicMedia(rec));
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    res.status(400).json({ error: (err as Error).message || 'Invalid media file.' });
  }
});

app.get('/api/media', (_req: Request, res: Response) => {
  const items = listMedia().map(toPublicMedia);
  res.status(200).json({ media: items });
});

app.get('/api/media/:id/file', (req: Request, res: Response) => {
  const rec = getMediaById(String(req.params.id));
  if (!rec) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }
  sendFileWithRange(req, res, rec.filePath, rec.mimeType, rec.name);
});

app.get('/api/media/:id/thumbnail', async (req: Request, res: Response) => {
  const rec = getMediaById(String(req.params.id));
  if (!rec) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }
  if (rec.type === 'audio') {
    res.status(404).json({ error: 'Audio files do not have video thumbnails.' });
    return;
  }
  try {
    const thumbPath = await getOrGenerateThumbnail(rec);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(thumbPath);
  } catch {
    res.status(500).json({ error: 'Failed to generate thumbnail.' });
  }
});

app.get('/api/media/:id/filmstrip', async (req: Request, res: Response) => {
  const rec = getMediaById(String(req.params.id));
  if (!rec) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }
  if (rec.type === 'audio') {
    res.status(404).json({ error: 'Audio files do not have filmstrips.' });
    return;
  }
  try {
    const stripPath = await getOrGenerateFilmstrip(rec);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(stripPath);
  } catch {
    res.status(500).json({ error: 'Failed to generate filmstrip.' });
  }
});

app.get('/api/media/:id/waveform', async (req: Request, res: Response) => {
  const rec = getMediaById(String(req.params.id));
  if (!rec) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }
  try {
    const peaks = await getOrGenerateWaveform(rec);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.status(200).json({ peaks });
  } catch {
    res.status(500).json({ error: 'Failed to generate waveform.' });
  }
});

app.delete('/api/media/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const rec = getMediaById(id);
  if (!rec) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }
  if (isMediaUsedByAnyProject(id)) {
    res.status(409).json({ error: 'Cannot delete media because it is used by a project.' });
    return;
  }
  deleteMediaById(id);
  fs.rmSync(rec.filePath, { force: true });
  fs.rmSync(path.join(PATHS.cacheDir, id), { recursive: true, force: true });
  res.status(204).end();
});

// ==================== PROJECTS API ====================

app.post('/api/projects', (req: Request, res: Response) => {
  const result = validateProjectBody(req.body, false);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const id = randomUUID();
  const project = insertProject(id, result.base);
  res.status(201).json(project);
});

app.get('/api/projects', (_req: Request, res: Response) => {
  const projects = listProjects();
  res.status(200).json({ projects });
});

app.get('/api/projects/:id', (req: Request, res: Response) => {
  const project = getProjectById(String(req.params.id));
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.status(200).json(project);
});

app.put('/api/projects/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = getProjectById(id);
  if (!existing) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const result = validateProjectBody(req.body, true);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const updated = updateProjectWithVersion(id, result.version!, result.base);
  if (updated.status === 'not_found') {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  if (updated.status === 'conflict') {
    res.status(409).json({ error: 'Project version conflict. Reload and try again.' });
    return;
  }
  res.status(200).json(updated.project);
});

app.delete('/api/projects/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const deleted = deleteProjectById(id);
  if (!deleted) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.status(204).end();
});

// ==================== EXPORTS API ====================

app.post('/api/projects/:id/exports', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const project = getProjectById(id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  try {
    const exportId = randomUUID();
    const record = enqueueExport(exportId, project);
    res.status(202).json(toPublicExport(record));
  } catch (err) {
    res.status(400).json({ error: (err as Error).message || 'Failed to start export.' });
  }
});

app.get('/api/exports/:id', (req: Request, res: Response) => {
  const rec = getExportById(String(req.params.id));
  if (!rec) {
    res.status(404).json({ error: 'Export not found.' });
    return;
  }
  res.status(200).json(toPublicExport(rec));
});

app.get('/api/exports/:id/file', (req: Request, res: Response) => {
  const rec = getExportById(String(req.params.id));
  if (!rec) {
    res.status(404).json({ error: 'Export not found.' });
    return;
  }
  if (rec.status !== 'done') {
    res.status(409).json({ error: `Export is not finished (current status: ${rec.status}).` });
    return;
  }
  const safeProjName = rec.projectSnapshot.name.replace(/[^a-zA-Z0-9._-]/g, '_') || 'export';
  sendFileWithRange(req, res, rec.outputPath, 'video/mp4', `${safeProjName}.mp4`);
});

app.delete('/api/exports/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const rec = getExportById(id);
  if (!rec) {
    res.status(404).json({ error: 'Export not found.' });
    return;
  }
  if (rec.status === 'done' || rec.status === 'failed' || rec.status === 'cancelled') {
    res.status(409).json({ error: `Export has already ended with status "${rec.status}".` });
    return;
  }
  const cancelled = cancelExport(id);
  if (!cancelled) {
    res.status(409).json({ error: 'Export could not be cancelled.' });
    return;
  }
  res.status(200).json(toPublicExport(cancelled));
});

// Unknown API route -> 404 JSON
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ==================== STATIC CLIENT ====================

if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get('/{*splat}', (_req: Request, res: Response) => {
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
} else {
  app.get('/', (_req: Request, res: Response) => {
    res.status(200).send('Cutline server running. Build the client with npm run build.');
  });
}

const server = app.listen(PORT, () => {
  console.log(`Cutline server listening on http://localhost:${PORT} (DATA_DIR=${PATHS.dataDir})`);
});

function shutdown() {
  stopAllExports();
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => {
    closeDb();
    process.exit(0);
  }, 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
