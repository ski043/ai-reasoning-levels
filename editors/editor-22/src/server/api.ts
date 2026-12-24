// The REST API from SPEC.md, plus the few extra routes the editor uses.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { once } from 'node:events';
import type { IncomingMessage } from 'node:http';
import { dirs, MAX_UPLOAD_BYTES, mediaDir, mediaFile } from './config.ts';
import { exportInfo, mediaItem, newId, type Database, type MediaRow } from './db.ts';
import type { Events } from './events.ts';
import { contentType, HttpError, readBody, readJson, Router, sendJson, serveFile } from './http.ts';
import { sourcePath, type Ingest } from './media/ingest.ts';
import { probeUpload, UnusableFile } from './media/probe.ts';
import type { ExportManager } from './export/manager.ts';
import type { Asr } from './asr/asr.ts';
import { findBeats } from './media/beats.ts';
import { decoderArgs, seekToFrame, sourceFilters } from './media/filters.ts';
import { runFfmpeg, SAFE_INPUT } from './ffmpeg.ts';
import { parseVariant, variantKey } from '../shared/audio.ts';
import { EXPORT_QUALITIES } from '../shared/presets.ts';
import { clamp, frameCount, sourceFrameAt } from '../shared/time.ts';
import { usedMedia, validateProject, ValidationError } from '../shared/validate.ts';
import type { ExportQuality, Project, ProjectData } from '../shared/model.ts';

export interface Services {
  db: Database;
  events: Events;
  ingest: Ingest;
  exports: ExportManager;
  asr: Asr;
  cleanupMedia: () => void;
}

const IMMUTABLE = 'private, max-age=604800';

function cleanName(raw: string | null): string {
  const base = (raw ?? '').replace(/\\/g, '/').split('/').pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const name = base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200).toWellFormed();
  return name || 'untitled';
}

/** The extension for the stored copy, trusting the content over the name for images. */
async function storedExtension(file: string, name: string): Promise<string> {
  const head = Buffer.alloc(16);
  const fd = await fsp.open(file, 'r');
  await fd.read(head, 0, 16, 0);
  await fd.close();
  if (head.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'png';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpg';
  if (head.toString('latin1', 0, 4) === 'GIF8') return 'gif';
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  const ext = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toLowerCase();
  return ext && !['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext) ? ext : 'bin';
}

async function receive(req: IncomingMessage, file: string): Promise<number> {
  const out = fs.createWriteStream(file);
  let size = 0;
  try {
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_UPLOAD_BYTES) throw new HttpError(400, 'This file is larger than 2 GB.');
      if (!out.write(chunk)) await once(out, 'drain');
    }
    if (!req.complete) throw new HttpError(400, 'The upload was interrupted.');
    out.end();
    await once(out, 'finish');
  } catch (err) {
    out.destroy();
    throw err;
  }
  const fd = await fsp.open(file, 'r+');
  await fd.sync();
  await fd.close();
  return size;
}

export function createApi(s: Services): Router {
  const { db, events, ingest, exports, asr } = s;
  const router = new Router();

  const requireMedia = (id: string): MediaRow => {
    const m = db.media(id);
    if (!m) throw new HttpError(404, 'That media file does not exist.');
    return m;
  };
  const requireProject = (id: string): Project => {
    const p = db.project(id);
    if (!p) throw new HttpError(404, 'That project does not exist.');
    return p;
  };
  const requireExport = (id: string) => {
    const e = db.export_(id);
    if (!e) throw new HttpError(404, 'That export does not exist.');
    return e;
  };

  const validate = (body: unknown): ProjectData => {
    try {
      return validateProject(body, (id) => db.media(id));
    } catch (err) {
      if (err instanceof ValidationError) throw new HttpError(400, err.message);
      throw err;
    }
  };

  const stripIdentity = (body: unknown): ProjectData => {
    const { id: _id, version: _version, ...data } = body as Project;
    return data;
  };

  router.add('GET', '/api/health', ({ res }) => sendJson(res, 200, { ok: true }));
  router.add('GET', '/api/events', ({ req, res }) => events.connect(req, res));

  // ---- media ----

  router.add('POST', '/api/media', async ({ req, res, url }) => {
    const length = Number(req.headers['content-length'] ?? 0);
    if (length > MAX_UPLOAD_BYTES) {
      res.setHeader('Connection', 'close');
      throw new HttpError(400, 'This file is larger than 2 GB.');
    }
    const name = cleanName(url.searchParams.get('name'));
    const id = newId('m');
    const workDir = path.join(dirs.uploads, id);
    await fsp.mkdir(workDir, { recursive: true });
    let row: MediaRow;
    try {
      let file = path.join(workDir, 'upload');
      const size = await receive(req, file);
      if (size === 0) throw new HttpError(400, 'This file is empty.');
      const stored = `source.${await storedExtension(file, name)}`;
      const renamed = path.join(workDir, stored);
      await fsp.rename(file, renamed);
      file = renamed;
      let probe;
      try {
        probe = await probeUpload(file, file, workDir);
      } catch (err) {
        if (err instanceof UnusableFile) throw new HttpError(400, err.message);
        throw err;
      }
      probe.info.file = stored;
      await fsp.rename(workDir, mediaDir(id));
      row = {
        id,
        name,
        type: probe.type,
        duration: probe.duration,
        width: probe.width,
        height: probe.height,
        hasAudio: probe.hasAudio,
        size,
        info: probe.info,
        status: 'processing',
        progress: 0,
        error: null,
        ready: {},
        loudness: null,
        createdAt: new Date().toISOString(),
        deleted: false,
      };
      db.insertMedia(row);
    } catch (err) {
      await fsp.rm(workDir, { recursive: true, force: true });
      await fsp.rm(mediaDir(id), { recursive: true, force: true });
      throw err;
    }
    sendJson(res, 201, mediaItem(row));
    events.send('media', mediaItem(row));
    ingest.enqueue(id);
  });

  router.add('GET', '/api/media', ({ res }) => sendJson(res, 200, { media: db.listMedia().map(mediaItem) }));

  router.add('GET', '/api/media/:id', ({ res, params }) => sendJson(res, 200, mediaItem(requireMedia(params[0]))));

  router.add('GET', '/api/media/:id/file', ({ req, res, params }) => {
    const m = requireMedia(params[0]);
    serveFile(req, res, mediaFile(m.id, m.info.file), { type: contentType(m.info.file === 'source.bin' ? m.name : m.info.file), cache: IMMUTABLE });
  });

  router.add('DELETE', '/api/media/:id', ({ res, params }) => {
    const m = requireMedia(params[0]);
    const users = db.listProjects().filter((p) => usedMedia(p).has(m.id));
    if (users.length) {
      const names = users.slice(0, 3).map((p) => `"${p.name}"`).join(', ');
      throw new HttpError(409, `"${m.name}" is used in ${users.length === 1 ? 'the project' : 'these projects:'} ${names}. Remove it from the timeline first.`);
    }
    db.updateMedia(m.id, { deleted: true });
    s.cleanupMedia();
    events.send('media-removed', { id: m.id });
    res.writeHead(204).end();
  });

  const artifact = (route: string, file: (m: MediaRow) => string | null, type: string) => {
    router.add('GET', `/api/media/:id/${route}`, ({ req, res, params }) => {
      const m = requireMedia(params[0]);
      const name = file(m);
      if (!name || !fs.existsSync(mediaFile(m.id, name))) throw new HttpError(404, 'Not ready yet.');
      serveFile(req, res, mediaFile(m.id, name), { type: name.endsWith('.png') ? 'image/png' : type, cache: IMMUTABLE });
    });
  };
  artifact('poster', () => 'poster.jpg', 'image/jpeg');
  artifact('thumbs', () => 'thumbs.json', 'application/json');
  artifact('thumbs.jpg', () => 'thumbs.jpg', 'image/jpeg');
  artifact('proxy', () => 'proxy.mp4', 'video/mp4');
  artifact('proxy-index', () => 'proxy.idx.json', 'application/json');
  artifact('preview', (m) => (m.type === 'image' ? (m.info.alpha ? 'preview.png' : 'preview.jpg') : null), 'image/jpeg');
  artifact('peaks', () => 'peaks.bin', 'application/octet-stream');

  router.add('GET', '/api/media/:id/pcm', async ({ req, res, url, params }) => {
    const m = requireMedia(params[0]);
    if (!m.hasAudio) throw new HttpError(404, 'This file has no sound.');
    const variant = variantKey(parseVariant(url.searchParams.get('fx') ?? ''));
    const file = await ingest.pcm(m.id, variant);
    serveFile(req, res, file, { type: 'application/octet-stream', cache: IMMUTABLE });
  });

  router.add('GET', '/api/media/:id/beats', async ({ res, params }) => {
    const m = requireMedia(params[0]);
    if (!m.hasAudio) throw new HttpError(404, 'This file has no sound.');
    const file = await ingest.pcm(m.id, '');
    sendJson(res, 200, { beats: await findBeats(file) });
  });

  // One source frame at full resolution, for freeze frames.
  router.add('GET', '/api/media/:id/still', async ({ req, res, url, params }) => {
    const m = requireMedia(params[0]);
    if (m.type !== 'video') throw new HttpError(400, 'Only videos have frames to take a still from.');
    const t = clamp(Number(url.searchParams.get('t') ?? 0) || 0, 0, m.duration ?? 0);
    const fps = m.info.fps ?? 30;
    const frame = Math.max(0, Math.min(sourceFrameAt(t, fps), Math.ceil((m.info.videoDuration ?? m.duration ?? 0) * fps) - 1));
    const out = path.join(dirs.tmp, `${newId('still')}.png`);
    if (m.info.work) await ingest.step(m.id, 'work');
    const grab = (k: number, one: boolean) => {
      const seek = seekToFrame(k, fps);
      return runFfmpeg([
        '-v', 'error', ...SAFE_INPUT, ...seek.input, ...decoderArgs(m.info), '-i', sourcePath(m), '-map', '0:v:0',
        '-vf', sourceFilters(m.info, m.width!, m.height!, { fps, start: seek.start, rgb: true }),
        '-fps_mode', 'passthrough', ...(one ? ['-frames:v', '1'] : []), '-update', '1', '-y', out,
      ]);
    };
    await grab(frame, true).catch(() => {});
    // Past the last picture: run up to the end and keep what comes last.
    if (!fs.existsSync(out)) await grab(Math.max(0, frame - Math.ceil(fps * 3)), false);
    res.once('close', () => void fsp.rm(out, { force: true }));
    serveFile(req, res, out, { type: 'image/png', cache: 'no-store' });
  });

  router.add('POST', '/api/media/:id/transcribe', async ({ req, res, params }) => {
    const m = requireMedia(params[0]);
    if (!m.hasAudio) throw new HttpError(400, 'This file has no sound to transcribe.');
    const raw = await readBody(req, 10_000);
    let language = 'auto';
    try {
      if (raw.length) language = String((JSON.parse(raw.toString()) as { language?: string }).language ?? 'auto');
    } catch {
      throw new HttpError(400, 'The request body is not valid JSON.');
    }
    if (!/^[a-z]{2,4}$/.test(language)) throw new HttpError(400, 'Unknown language.');
    if (!asr.available()) throw new HttpError(409, 'Speech recognition is not installed. Run ./setup.sh with an internet connection.');
    sendJson(res, 202, asr.start(m.id, language));
  });

  router.add('GET', '/api/media/:id/transcript', ({ res, url, params }) => {
    const m = requireMedia(params[0]);
    sendJson(res, 200, asr.status(m.id, url.searchParams.get('language') ?? 'auto'));
  });

  // ---- projects ----

  router.add('POST', '/api/projects', async ({ req, res }) => {
    const data = stripIdentity(validate(await readJson(req)));
    const project = db.transaction(() => db.insertProject(data));
    events.send('project', { id: project.id, version: project.version, client: req.headers['x-client-id'] ?? null });
    sendJson(res, 201, project);
  });

  router.add('GET', '/api/projects', ({ res }) => sendJson(res, 200, { projects: db.listProjects() }));

  router.add('GET', '/api/project-dates', ({ res }) => sendJson(res, 200, Object.fromEntries(db.projectDates())));

  router.add('GET', '/api/projects/:id', ({ res, params }) => sendJson(res, 200, requireProject(params[0])));

  router.add('PUT', '/api/projects/:id', async ({ req, res, params }) => {
    requireProject(params[0]);
    const body = (await readJson(req)) as Project;
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new HttpError(400, 'The project must be a JSON object.');
    if (!Number.isInteger(body.version)) throw new HttpError(400, '"version" is required: send the version the change is based on.');
    const current = requireProject(params[0]);
    if (body.version !== current.version) {
      throw new HttpError(409, `The project has changed since version ${body.version}; it is now version ${current.version}.`);
    }
    const data = stripIdentity(validate(body));
    const saved = db.transaction(() => {
      const now = requireProject(params[0]);
      if (now.version !== body.version) throw new HttpError(409, 'The project was changed by someone else.');
      db.updateProject(now.id, now.version + 1, data);
      return { id: now.id, version: now.version + 1, ...data };
    });
    events.send('project', { id: saved.id, version: saved.version, client: req.headers['x-client-id'] ?? null });
    sendJson(res, 200, saved);
  });

  router.add('DELETE', '/api/projects/:id', ({ req, res, params }) => {
    if (!db.deleteProject(params[0])) throw new HttpError(404, 'That project does not exist.');
    events.send('project-removed', { id: params[0], client: req.headers['x-client-id'] ?? null });
    res.writeHead(204).end();
  });

  router.add('GET', '/api/projects/:id/frame', async ({ req, res, url, params }) => {
    const p = requireProject(params[0]);
    const total = frameCount(p);
    const t = Number(url.searchParams.get('t') ?? 0);
    const frame = url.searchParams.has('frame') ? Number(url.searchParams.get('frame')) : Math.floor((Number.isFinite(t) ? t : 0) * p.fps + 1e-6);
    const width = clamp(Math.round(Number(url.searchParams.get('w') ?? p.width)) || p.width, 16, p.width);
    const file = await exports.renderFrame(p, clamp(Math.round(frame) || 0, 0, Math.max(0, total - 1)), width);
    res.once('close', () => void fsp.rm(file, { force: true }));
    serveFile(req, res, file, {
      type: 'image/png',
      downloadName: url.searchParams.has('download') ? `${p.name || 'frame'}.png` : undefined,
      cache: 'no-store',
    });
  });

  // ---- exports ----

  router.add('POST', '/api/projects/:id/exports', async ({ req, res, params }) => {
    const p = requireProject(params[0]);
    const raw = await readBody(req, 100_000);
    let quality: ExportQuality | undefined;
    if (raw.length) {
      try {
        const q = (JSON.parse(raw.toString()) as { quality?: string })?.quality;
        if (q && q in EXPORT_QUALITIES) quality = q as ExportQuality;
      } catch {
        throw new HttpError(400, 'The request body is not valid JSON.');
      }
    }
    if (frameCount(p) <= 0) throw new HttpError(400, 'The timeline is empty. Add a clip, sound or title before exporting.');
    sendJson(res, 202, exports.create(p, quality));
  });

  router.add('GET', '/api/projects/:id/exports', ({ res, params }) =>
    sendJson(res, 200, { exports: db.exportsOf(params[0]).map(exportInfo) }),
  );

  router.add('GET', '/api/exports/:id', ({ res, params }) => sendJson(res, 200, exportInfo(requireExport(params[0]))));

  router.add('GET', '/api/exports/:id/file', ({ req, res, params }) => {
    const e = requireExport(params[0]);
    if (e.status !== 'done') throw new HttpError(409, `The export is not finished yet (${e.status}).`);
    const name = (exportInfo(e).name || 'video').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'video';
    serveFile(req, res, exports.file(e.id), { type: 'video/mp4', downloadName: `${name}.mp4`, cache: IMMUTABLE });
  });

  router.add('DELETE', '/api/exports/:id', ({ res, params }) => {
    const result = exports.cancel(params[0]);
    if (result === 'missing') throw new HttpError(404, 'That export does not exist.');
    if (result === 'ended') throw new HttpError(409, 'That export has already ended.');
    sendJson(res, 200, result);
  });

  return router;
}
