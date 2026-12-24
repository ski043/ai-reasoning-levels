import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import type { Project } from '../shared/model.ts';
import { usedMedia } from '../shared/model.ts';
import { validateProject } from '../shared/validate.ts';
import { openDb } from './db.ts';
import { MediaStore, UserError } from './media.ts';
import { Exporter, type ExportOptions } from './exports.ts';
import { FONT_DIR } from './canvas.ts';
import { killAll } from './ff.ts';

const ROOT = path.join(import.meta.dirname, '..'), WEB = path.join(ROOT, 'web', 'dist');
const PORT = Number(process.env.PORT) || 3000, DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const MAX_UPLOAD = 2 * 1024 ** 3 + (16 << 20), MAX_JSON = 64 << 20;

fs.mkdirSync(DATA, { recursive: true });
const db = openDb(DATA), media = new MediaStore(db, DATA), exporter = new Exporter(db, media, DATA);

// ---- live updates ----
const listeners = new Set<ServerResponse>();
function emit(type: string, data: unknown) { const s = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const l of listeners) l.write(s); }
setInterval(() => { for (const l of listeners) l.write(': ping\n\n'); }, 20000).unref();
media.onChange = (m) => emit('media', m); exporter.onChange = (e) => emit('export', e);

// ---- helpers ----
const notFound = (what: string) => new UserError(`This ${what} does not exist.`, 404);
function json(req: IncomingMessage, res: ServerResponse, status: number, body: unknown) {
  let b: Buffer = Buffer.from(JSON.stringify(body)); const h: Record<string, string | number> = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (b.length > 4096 && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) { b = zlib.gzipSync(b, { level: 4 }); h['content-encoding'] = 'gzip'; }
  h['content-length'] = b.length; res.writeHead(status, h); res.end(req.method === 'HEAD' ? undefined : b);
}
async function readJson(req: IncomingMessage, empty?: unknown): Promise<any> {
  const parts: Buffer[] = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_JSON) throw new UserError('The request is too large.', 413); parts.push(c); }
  if (!n && empty !== undefined) return empty;
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new UserError('The request is not valid JSON.'); }
}

async function sendFile(req: IncomingMessage, res: ServerResponse, file: string, type: string, extra: Record<string, string> = {}) {
  let st: fs.Stats; try { st = await fsp.stat(file); if (!st.isFile()) throw 0; } catch { throw notFound('file'); }
  const etag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
  const h: Record<string, string | number> = { 'content-type': type, 'accept-ranges': 'bytes', etag, 'last-modified': st.mtime.toUTCString(), 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache', ...extra };
  if (req.headers['if-none-match'] === etag && !req.headers.range) { res.writeHead(304, h); return void res.end(); }
  let a = 0, b = st.size - 1, status = 200; const r = req.headers.range, fresh = !req.headers['if-range'] || req.headers['if-range'] === etag || req.headers['if-range'] === h['last-modified'];
  const m = r && fresh ? /^bytes=(\d*)-(\d*)$/.exec(r.trim()) : null;
  if (m && (m[1] || m[2])) {
    if (m[1]) { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]); } else { a = Math.max(0, st.size - +m[2]); if (+m[2] === 0) a = st.size; }
    if (a >= st.size || a > b) { res.writeHead(416, { ...h, 'content-range': `bytes */${st.size}`, 'content-length': 0 }); return void res.end(); }
    status = 206; h['content-range'] = `bytes ${a}-${b}/${st.size}`;
  }
  h['content-length'] = st.size ? b - a + 1 : 0; res.writeHead(status, h);
  if (req.method === 'HEAD' || !st.size) return void res.end();
  try { await pipeline(fs.createReadStream(file, { start: a, end: b, highWaterMark: 256 << 10 }), res); } catch { res.destroy(); }
}
const disposition = (kind: 'inline' | 'attachment', name: string) => `${kind}; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`;

// ---- media ----
async function upload(req: IncomingMessage, res: ServerResponse, url: URL) {
  const name = (url.searchParams.get('name') ?? '').split(/[/\\]/).pop()!.replace(/[\x00-\x1f]/g, '').trim().slice(0, 300) || 'Untitled';
  const len = Number(req.headers['content-length']); if (len > MAX_UPLOAD) { req.resume(); throw new UserError(`"${name}" is larger than 2 GB.`, 413); }
  const tmp = path.join(media.tmp, `${randomUUID()}.upload`); let n = 0;
  const count = new Transform({ transform(c, _e, cb) { n += c.length; if (n > MAX_UPLOAD) cb(new UserError(`"${name}" is larger than 2 GB.`, 413)); else cb(null, c); } });
  try { await pipeline(req, count, fs.createWriteStream(tmp, { highWaterMark: 1 << 20 })); }
  catch (e: any) { await fsp.rm(tmp, { force: true }); if (e?.code === 'ENOSPC') throw new UserError('The server has no space left for this file.', 507); throw e; }
  json(req, res, 201, await media.ingest(tmp, name));
}
function deleteMedia(id: string) {
  if (!media.info(id)) throw notFound('media');
  const by = db.get('SELECT p.doc FROM project_media m JOIN projects p ON p.id = m.project_id WHERE m.media_id = ? LIMIT 1', id);
  if (by) throw new UserError(`"${media.info(id)!.name}" is used in the project "${JSON.parse(by.doc).name}" and cannot be deleted.`, 409);
  media.remove(id, exporter.needed()); emit('media-deleted', { id });
}

// ---- projects ----
const parse = (r: any): Project => ({ ...JSON.parse(r.doc), id: r.id, version: r.version });
const project = (id: string) => { const r = db.get('SELECT * FROM projects WHERE id = ?', id); if (!r) throw notFound('project'); return r; };
function check(b: any): Project { const e = validateProject(b, media.info); if (e) throw new UserError(e); return b; }
function link(id: string, p: Project) { db.run('DELETE FROM project_media WHERE project_id = ?', id); for (const m of usedMedia(p)) db.run('INSERT INTO project_media (project_id, media_id) VALUES (?, ?)', id, m); }
const strip = (p: any) => { const { id: _i, version: _v, ...doc } = p; return JSON.stringify(doc); };

function createProject(b: any): Project {
  const p = check(b), id = randomUUID(), now = Date.now();
  db.tx(() => { db.run('INSERT INTO projects (id, version, doc, created_at, updated_at) VALUES (?, 1, ?, ?, ?)', id, strip(p), now, now); link(id, p); });
  emit('project', { id, version: 1 }); return parse(project(id));
}
const HISTORY_EVERY = 3 * 60_000, HISTORY_MAX = 60;
function saveProject(id: string, b: any): Project {
  const r = project(id);
  if (typeof b !== 'object' || b === null || Array.isArray(b)) throw new UserError('The project must be a JSON object.');
  if (!Number.isInteger(b.version)) throw new UserError('The project needs the "version" it is based on.');
  if (b.version !== r.version) throw new UserError(`The project was changed somewhere else: it is now at version ${r.version}, not ${b.version}.`, 409);
  const p = check(b), now = Date.now();
  db.tx(() => {
    const last = db.get('SELECT saved_at FROM history WHERE project_id = ? ORDER BY id DESC LIMIT 1', id);
    if (!last || now - last.saved_at > HISTORY_EVERY) {
      db.run('INSERT INTO history (project_id, version, doc, saved_at) VALUES (?, ?, ?, ?)', id, r.version, r.doc, now);
      db.run('DELETE FROM history WHERE project_id = ? AND id NOT IN (SELECT id FROM history WHERE project_id = ? ORDER BY id DESC LIMIT ?)', id, id, HISTORY_MAX);
    }
    db.run('UPDATE projects SET version = version + 1, doc = ?, updated_at = ? WHERE id = ?', strip(p), now, id); link(id, p);
  });
  emit('project', { id, version: r.version + 1 }); return parse(project(id));
}

// ---- routes ----
async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
  const seg = url.pathname.split('/').slice(2).map((s) => { try { return decodeURIComponent(s); } catch { return s; } }); if (seg.at(-1) === '') seg.pop();
  const M = req.method === 'HEAD' ? 'GET' : req.method!, [root, id, sub, sub2] = seg, n = seg.length;
  const nope = () => { throw new UserError('This request is not supported here.', 405); };

  if (root === 'media') {
    if (n === 1) { if (M === 'GET') return json(req, res, 200, { media: media.list() }); if (M === 'POST') return upload(req, res, url); return nope(); }
    const m = media.info(id); if (!m) throw notFound('media');
    if (n === 2) {
      if (M === 'GET') return json(req, res, 200, m);
      if (M === 'DELETE') { deleteMedia(id); res.writeHead(204); return void res.end(); }
      if (M === 'PATCH') { const b = await readJson(req); if (typeof b?.name !== 'string' || !b.name.trim()) throw new UserError('The media needs a name.'); media.rename(id, b.name.trim().slice(0, 300)); return json(req, res, 200, media.info(id)); }
      return nope();
    }
    if (n === 3 && sub === 'still') { if (M !== 'POST') nope(); return json(req, res, 201, await media.still(id, Number(url.searchParams.get('t')) || 0)); }
    if (n !== 3) throw notFound('address'); if (M !== 'GET') nope();
    const keep = { 'cache-control': 'public, max-age=31536000, immutable' };
    switch (sub) {
      case 'file': return sendFile(req, res, media.file(id, 'original'), media.tech(id)!.mime, { 'content-disposition': disposition(url.searchParams.has('download') ? 'attachment' : 'inline', m.name), 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
      case 'proxy': return sendFile(req, res, media.file(id, 'proxy.mp4'), 'video/mp4', keep);
      case 'index': return sendFile(req, res, media.file(id, 'proxy.idx'), 'application/octet-stream', keep);
      case 'thumbs': return sendFile(req, res, media.file(id, 'thumbs.jpg'), 'image/jpeg', keep);
      case 'poster': return sendFile(req, res, media.file(id, m.type === 'image' ? (m.hasAlpha ? 'picture.png' : 'picture.jpg') : 'poster.jpg'), m.type === 'image' && m.hasAlpha ? 'image/png' : 'image/jpeg', keep);
      case 'peaks': if (m.hasAudio) await media.ensureSound(id); return sendFile(req, res, media.file(id, 'peaks.bin'), 'application/octet-stream', keep);
      case 'pcm': { if (!m.hasAudio) throw notFound('sound'); await media.ensureSound(id); const clean = url.searchParams.get('v') === 'clean'; if (clean) await media.ensureClean(id); return sendFile(req, res, media.file(id, clean ? 'clean.pcm' : 'sound.pcm'), 'application/octet-stream', keep); }
    }
    throw notFound('address');
  }

  if (root === 'projects') {
    if (n === 1) {
      if (M === 'GET') return json(req, res, 200, { projects: db.all('SELECT * FROM projects ORDER BY seq').map((r) => (url.searchParams.has('summary') ? { ...summary(r) } : parse(r))) });
      if (M === 'POST') return json(req, res, 201, createProject(await readJson(req))); return nope();
    }
    if (n === 2) {
      if (M === 'GET') return json(req, res, 200, parse(project(id)));
      if (M === 'PUT') { project(id); return json(req, res, 200, saveProject(id, await readJson(req))); }
      if (M === 'DELETE') { project(id); db.run('DELETE FROM projects WHERE id = ?', id); emit('project-deleted', { id }); res.writeHead(204); return void res.end(); }
      return nope();
    }
    if (n === 3 && sub === 'exports') {
      if (M === 'POST') { const o = await readJson(req, {}); const p = parse(project(id)); return json(req, res, 202, exporter.start(p, options(o))); }
      if (M === 'GET') { project(id); return json(req, res, 200, { exports: exporter.list(id) }); } return nope();
    }
    if (n === 3 && sub === 'history' && M === 'GET') { project(id); return json(req, res, 200, { versions: db.all('SELECT id, version, saved_at AS savedAt FROM history WHERE project_id = ? ORDER BY id DESC', id) }); }
    if (n === 4 && sub === 'history' && M === 'GET') { const h = db.get('SELECT * FROM history WHERE project_id = ? AND id = ?', id, sub2); if (!h) throw notFound('version'); return json(req, res, 200, { ...JSON.parse(h.doc), id, version: h.version }); }
    if (n === 3 && sub === 'frame' && M === 'GET') {
      const b = await exporter.still(parse(project(id)), Math.max(0, Number(url.searchParams.get('t')) || 0)); res.writeHead(200, { 'content-type': 'image/png', 'content-length': b.length, 'cache-control': 'no-store' }); return void res.end(b);
    }
    throw notFound('address');
  }

  if (root === 'exports') {
    if (n === 1 && M === 'GET') return json(req, res, 200, { exports: exporter.list() });
    const e = id ? exporter.get(id) : undefined; if (!e) throw notFound('export');
    if (n === 2) { if (M === 'GET') return json(req, res, 200, e); if (M === 'DELETE') return json(req, res, 200, exporter.cancel(id)); return nope(); }
    if (n === 3 && sub === 'file' && M === 'GET') {
      if (e.status !== 'done') throw new UserError(e.status === 'failed' || e.status === 'cancelled' ? `This export has no video, it ${e.status === 'failed' ? 'failed' : 'was cancelled'}.` : 'The export is not finished yet.', 409);
      return sendFile(req, res, exporter.file(id), 'video/mp4', { 'content-disposition': disposition(url.searchParams.has('download') ? 'attachment' : 'inline', `${e.name.replace(/[/\\:*?"<>|]/g, '-') || 'video'}.mp4`) });
    }
    throw notFound('address');
  }

  if (root === 'events' && n === 1 && M === 'GET') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' }); res.write('retry: 1000\n\n'); listeners.add(res); res.on('close', () => listeners.delete(res)); return;
  }
  throw notFound('address');
}
function summary(r: any) { const p = JSON.parse(r.doc); return { id: r.id, version: r.version, name: p.name, width: p.width, height: p.height, fps: p.fps, createdAt: r.created_at, updatedAt: r.updated_at, poster: p.clips?.[0]?.mediaId ?? p.overlays?.[0]?.mediaId ?? null, duration: Math.max(0, ...[...(p.clips ?? []), ...(p.overlays ?? []), ...(p.audio ?? [])].map((c: any) => c.start + (c.out - c.in) / (c.speed || 1)), ...[...(p.titles ?? []), ...(p.graphics ?? [])].map((t: any) => t.end)), items: (p.clips?.length ?? 0) + (p.audio?.length ?? 0) + (p.titles?.length ?? 0) }; }
function options(o: any): ExportOptions {
  const out: ExportOptions = {}; if (typeof o !== 'object' || o === null) return out;
  if (o.quality !== undefined) { if (!['high', 'balanced', 'small'].includes(o.quality)) throw new UserError('"quality" must be high, balanced, or small.'); out.quality = o.quality; }
  if (o.height !== undefined) { if (!Number.isInteger(o.height) || o.height < 144 || o.height > 4320) throw new UserError('"height" must be from 144 to 4320.'); out.height = o.height; }
  for (const k of ['from', 'to'] as const) if (o[k] !== undefined) { if (typeof o[k] !== 'number' || !(o[k] >= 0)) throw new UserError(`"${k}" must be a time in seconds.`); out[k] = o[k]; }
  return out;
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8' };
async function page(req: IncomingMessage, res: ServerResponse, url: URL) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new UserError('This request is not supported here.', 405);
  let p = path.posix.normalize(decodeURIComponent(url.pathname)); const font = p.startsWith('/fonts/'), base = font ? FONT_DIR : WEB; if (font) p = p.slice(6); if (p === '/') p = '/index.html';
  const f = path.join(base, p); if (!f.startsWith(base + path.sep)) throw notFound('page');
  if (!fs.existsSync(f)) { if (p === '/index.html') throw new UserError('The editor is not built yet. Run ./setup.sh first.', 500); throw notFound('page'); }
  return sendFile(req, res, f, TYPES[path.extname(f)] ?? 'application/octet-stream', font || p.startsWith('/assets/') ? { 'cache-control': 'public, max-age=31536000, immutable' } : {});
}

const server = http.createServer(async (req, res) => {
  try { const url = new URL(req.url ?? '/', 'http://x'); if (url.pathname === '/api' || url.pathname.startsWith('/api/')) await api(req, res, url); else await page(req, res, url); }
  catch (e: any) {
    if (res.headersSent || res.destroyed) return void res.destroy();
    if (req.destroyed && !req.complete) return void res.destroy();
    const known = e instanceof UserError; if (!known) console.error(`${req.method} ${req.url}:`, e);
    if (!req.complete) { req.resume(); res.setHeader('connection', 'close'); }
    json(req, res, known ? e.status : e instanceof URIError ? 400 : 500, { error: known ? e.message : 'Something went wrong on the server.' });
  }
});
server.requestTimeout = 0; server.timeout = 0; server.keepAliveTimeout = 30_000;
server.on('error', (e: any) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Set PORT to another one.` : e); process.exit(1); });
server.listen(PORT, () => { console.log(`Offcut is ready at http://localhost:${PORT}  (data: ${DATA})`); media.resume(); exporter.resume(); });

let stopping = false;
function stop() {
  if (stopping) return; stopping = true; exporter.stop(); killAll(); server.close(); server.closeAllConnections();
  setTimeout(() => { try { db.raw.close(); } catch {} process.exit(0); }, 150);
}
process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('SIGHUP', stop);
process.on('uncaughtException', (e) => console.error('unexpected error:', e)); process.on('unhandledRejection', (e) => console.error('unexpected error:', e));
