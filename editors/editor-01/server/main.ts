import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ProjectBody } from '../shared/types.ts';
import { InvalidProject, mediaIds, validateProject } from '../shared/validate.ts';
import { frameCount, projectDuration } from '../shared/timeline.ts';
import { exportDir, exportsDb, media, mediaDir, projects, publicExport, publicMedia, type ExportOptions, type MediaRow } from './db.ts';
import { killAll } from './ff.ts';
import { BadRequest, collectGarbage, enqueue, ensurePcm, grabFrame, ingestStream, libraryInfo, reversePart, startMedia, stopMedia } from './media.ts';
import { cancelExport, createExport, startExports, stopExports } from './exports.ts';
import { renderSound, SOUNDS } from './sounds.ts';

class HttpError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
const notFound = (what: string) => new HttpError(404, `This ${what} does not exist.`);
const DIST = join(import.meta.dirname, '../dist'), FONT_DIR = join(import.meta.dirname, '../assets/fonts');

function json(res: ServerResponse, status: number, body: unknown) {
  const s = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': s.length, 'cache-control': 'no-store' }); res.end(s);
}
async function readJson(req: IncomingMessage, optional = false): Promise<any> {
  const parts: Buffer[] = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 64e6) throw new BadRequest('The request is too large.'); parts.push(c); }
  if (!n && optional) return {};
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new BadRequest('The request body is not valid JSON.'); }
}

/** Send a file, with support for range requests. */
async function sendFile(req: IncomingMessage, res: ServerResponse, path: string, type: string, headers: Record<string, string> = {}) {
  let st; try { st = await stat(path); } catch { throw new HttpError(404, 'This file does not exist.'); }
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const h: Record<string, string | number> = { 'content-type': type, 'accept-ranges': 'bytes', etag, 'x-content-type-options': 'nosniff', ...headers };
  if (req.headers['if-none-match'] === etag && !req.headers.range) { res.writeHead(304, h); res.end(); return; }
  let a = 0, b = st.size - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  if (m && (m[1] || m[2]) && (!req.headers['if-range'] || req.headers['if-range'] === etag)) {
    if (m[1]) { a = Number(m[1]); if (m[2]) b = Math.min(b, Number(m[2])); } else a = Math.max(0, st.size - Number(m[2]));
    if (a > b || a >= st.size || (!m[1] && Number(m[2]) === 0)) { res.writeHead(416, { 'content-range': `bytes */${st.size}`, 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'This part is outside the file.' })); return; }
    // Browsers keep a connection open for every video they buffer, and allow only six. Short answers to
    // open-ended requests of video elements keep some free for everything else; the browser asks for more.
    if (m[1] && !m[2] && /^(video|audio)$/.test(String(req.headers['sec-fetch-dest']))) b = Math.min(b, a + 2 ** 21 - 1);
    status = 206; h['content-range'] = `bytes ${a}-${b}/${st.size}`;
  }
  h['content-length'] = b - a + 1; res.writeHead(status, h);
  if (req.method === 'HEAD' || st.size === 0) { res.end(); return; }
  await pipeline(createReadStream(path, { start: a, end: b, highWaterMark: 1 << 18 }), res).catch(() => {});
}

const getMedia = (id: string) => { const m = media.get(id); if (!m) throw notFound('media item'); return m; };
const lookup = () => { const c = new Map<string, MediaRow | undefined>(); return (id: string) => { if (!c.has(id)) c.set(id, media.get(id)); return c.get(id); }; };
function body(p: any): ProjectBody { validateProject(p, lookup()); const { id: _i, version: _v, ...rest } = p as any; return rest; }
const attachment = (name: string) => { const n = name.replace(/[\r\n"\\/]/g, '_') || 'video'; return `attachment; filename="${n.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(n).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`; };

async function api(req: IncomingMessage, res: ServerResponse, url: URL, parts: string[]) {
  const M = req.method === 'HEAD' ? 'GET' : req.method!, [root, id, sub, extra] = parts, n = parts.length;
  if (root === 'media') {
    if (n === 1 && M === 'GET') return json(res, 200, { media: media.list().map(publicMedia) });
    if (n === 1 && M === 'POST') {
      if (Number(req.headers['content-length']) > 2 * 1024 ** 3) throw new BadRequest('The file is larger than 2 GB.');
      const name = (url.searchParams.get('name') || 'Untitled').slice(0, 300);
      return json(res, 201, publicMedia(await ingestStream(req, name)));
    }
    if (n < 2) throw new HttpError(405, 'This method is not supported here.');
    const m = getMedia(id), dir = mediaDir(id), forever = { 'cache-control': 'private, max-age=31536000, immutable' };
    if (n === 2 && M === 'GET') return json(res, 200, publicMedia(m));
    if (n === 2 && M === 'PATCH') { const b = await readJson(req); if (typeof b?.name !== 'string' || !b.name.trim()) throw new BadRequest('A name is needed.'); media.rename(id, b.name.trim().slice(0, 300)); return json(res, 200, publicMedia(getMedia(id))); }
    if (n === 2 && M === 'DELETE') {
      const user = media.usedBy(id); if (user) throw new HttpError(409, `“${m.name}” is used in the project “${JSON.parse(user.data).name}”. Remove it there first.`);
      media.markDeleted(id); void collectGarbage().catch(() => {}); res.writeHead(204); res.end(); return;
    }
    if (n === 3 && M === 'GET') switch (sub) {
      case 'file': return sendFile(req, res, join(dir, 'original'), m.meta.mime || 'application/octet-stream', url.searchParams.has('download') ? { 'content-disposition': attachment(m.name) } : {});
      case 'proxy': return sendFile(req, res, join(dir, 'proxy.mp4'), 'video/mp4', forever);
      case 'image': return sendFile(req, res, join(dir, 'image.png'), 'image/png', forever);
      case 'thumbs': return sendFile(req, res, join(dir, 'thumbs.jpg'), 'image/jpeg', forever);
      case 'peaks': return sendFile(req, res, join(dir, 'peaks.bin'), 'application/octet-stream', forever);
      case 'pcm': { if (!m.hasAudio) throw new HttpError(404, 'This file has no sound.'); return sendFile(req, res, await ensurePcm(id, url.searchParams.get('denoise') === '1'), 'application/octet-stream', { 'cache-control': 'private, max-age=86400' }); }
    }
    if (n === 3 && M === 'POST' && m.type === 'video') {
      const b = await readJson(req, true), t = (v: any, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(m.duration!, v)) : d);
      if (sub === 'frame') return json(res, 201, publicMedia(await grabFrame(m, t(b.time, 0))));
      if (sub === 'reverse') { const a = t(b.in, 0), z = t(b.out, m.duration!); if (z - a < 0.03) throw new BadRequest('This part is too short.'); if (z - a > 300) throw new BadRequest('Only parts up to 5 minutes can be reversed.'); return json(res, 201, publicMedia(await reversePart(m, a, z))); }
    }
  }
  if (root === 'library' && n === 1 && M === 'GET') return json(res, 200, { media: media.list().map((m) => ({ ...publicMedia(m), info: libraryInfo(m) })) });
  if (root === 'sounds') {
    if (n === 1 && M === 'GET') return json(res, 200, { sounds: Object.entries(SOUNDS).map(([k, s]) => ({ id: k, label: s.label, kind: s.kind, duration: s.dur })) });
    if (n === 2) {
      if (!Object.hasOwn(SOUNDS, id)) throw notFound('sound');
      if (M === 'GET') { const w = renderSound(id)!; res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': w.length, 'cache-control': 'max-age=86400' }); res.end(w); return; }
      if (M === 'POST') { const old = media.list().find((x) => x.meta.sound === id); return old ? json(res, 200, publicMedia(old)) : json(res, 201, publicMedia(await ingestStream(Readable.from([renderSound(id)!]), SOUNDS[id].label + '.wav', { sound: id }))); }
    }
  }
  if (root === 'projects') {
    if (n === 1 && M === 'GET') {
      if (url.searchParams.get('view') === 'summary') return json(res, 200, { projects: projects.summaries().map(({ p, createdAt, updatedAt }) => ({ id: p.id, name: p.name, width: p.width, height: p.height, duration: projectDuration(p), cover: p.clips[0]?.mediaId ?? null, coverTime: p.clips[0]?.in ?? 0, createdAt, updatedAt })) });
      return json(res, 200, { projects: projects.list() });
    }
    if (n === 1 && M === 'POST') { const b = body(await readJson(req)), pid = randomUUID(); projects.insert(pid, b, mediaIds(b)); return json(res, 201, projects.get(pid)); }
    if (n < 2) throw new HttpError(405, 'This method is not supported here.');
    const version = projects.version(id); if (version === undefined) throw notFound('project');
    if (n === 2) {
      if (M === 'GET') return json(res, 200, projects.get(id));
      if (M === 'DELETE') { projects.remove(id); res.writeHead(204); res.end(); return; }
      if (M === 'PUT') {
        const raw = await readJson(req);
        if (!raw || !Number.isInteger(raw.version)) throw new BadRequest('The project needs the version it is based on.');
        const stale = () => { const now = projects.version(id); if (now === undefined) throw notFound('project'); if (now !== raw.version) throw new HttpError(409, `This project was changed somewhere else. Your copy is based on version ${raw.version}, the current one is ${now}.`); };
        stale(); const b = body(raw);
        if (!projects.save(id, raw.version, b, mediaIds(b))) stale();
        return json(res, 200, projects.get(id));
      }
    }
    if (sub === 'exports' && n === 3) {
      if (M === 'GET') return json(res, 200, { exports: exportsDb.ofProject(id).map((e) => ({ ...publicExport(e), createdAt: e.createdAt, finishedAt: e.finishedAt, name: e.data.name, options: e.options })) });
      if (M === 'POST') {
        const o = await readJson(req, true).catch(() => ({})), q = ['small', 'standard', 'high'].includes(o?.quality) ? o.quality : 'standard';
        const p = projects.get(id); if (!p) throw notFound('project');
        const { id: _i, version: _v, ...data } = p; if (!frameCount(data)) throw new BadRequest('This project is empty. Add something to the timeline first.');
        const height = [480, 720, 1080, 1440, 2160].includes(o?.height) ? o.height : null;
        return json(res, 202, publicExport(createExport(id, data, { quality: q, height } as ExportOptions)));
      }
    }
    if (sub === 'history' && M === 'GET') {
      if (n === 3) return json(res, 200, { history: projects.history(id) });
      const h = projects.historyGet(id, Number(extra)); if (!h) throw notFound('version'); return json(res, 200, h);
    }
  }
  if (root === 'exports' && n >= 2) {
    const e = exportsDb.get(id); if (!e) throw notFound('export');
    if (n === 2 && M === 'GET') return json(res, 200, publicExport(e));
    if (n === 2 && M === 'DELETE') { if (!cancelExport(id)) throw new HttpError(409, 'This export has already ended.'); return json(res, 200, publicExport(exportsDb.get(id)!)); }
    if (n === 3 && sub === 'file' && M === 'GET') {
      if (e.status !== 'done') throw new HttpError(409, e.status === 'failed' ? 'This export failed, so there is no video.' : e.status === 'cancelled' ? 'This export was cancelled.' : 'This export is not finished yet.');
      return sendFile(req, res, join(exportDir(id), 'video.mp4'), 'video/mp4', { 'content-disposition': url.searchParams.has('view') ? 'inline' : attachment(e.data.name + '.mp4') });
    }
  }
  throw new HttpError(404, 'This address does not exist.');
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.json': 'application/json', '.map': 'application/json' };
async function page(req: IncomingMessage, res: ServerResponse, path: string) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'This method is not supported here.');
  const rel = normalize(path).replace(/^([/\\]|\.\.)+/, '');
  if (rel.startsWith('fonts/')) return sendFile(req, res, join(FONT_DIR, rel.slice(6)), 'font/ttf', { 'cache-control': 'public, max-age=604800' });
  const f = !rel || rel === '.' ? 'index.html' : rel;
  if (!existsSync(join(DIST, 'index.html'))) throw new HttpError(503, 'The editor is not built yet. Run ./setup.sh first.');
  return sendFile(req, res, join(DIST, f), TYPES[extname(f)] || 'application/octet-stream', { 'cache-control': f.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
}

const server = http.createServer({ requestTimeout: 0, headersTimeout: 60000, keepAliveTimeout: 65000 }, async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://x'); let path; try { path = decodeURIComponent(url.pathname); } catch { throw new BadRequest('This address is not valid.'); }
    if (path === '/api' || path.startsWith('/api/')) await api(req, res, url, path.slice(5).split('/').filter(Boolean)); else await page(req, res, path);
  } catch (e: any) {
    const status = e instanceof HttpError ? e.status : e instanceof BadRequest || e instanceof InvalidProject ? 400 : 500;
    if (req.destroyed && !req.complete) return void res.destroy();
    if (status === 500) console.error(e);
    if (res.headersSent) return void res.destroy();
    if (!req.complete) { res.setHeader('connection', 'close'); req.resume(); } // let the client finish sending, so it can read the answer
    json(res, status, { error: status === 500 ? (e?.code === 'ENOSPC' ? 'The server has no free disk space.' : 'Something went wrong on the server. ' + (e?.message || '')) : e.message });
  }
});

let closing = false;
function stop() { if (closing) return; closing = true; stopMedia(); stopExports(); killAll(); server.close(); server.closeAllConnections(); setTimeout(() => process.exit(0), 100); }
process.on('SIGTERM', stop); process.on('SIGINT', stop); process.on('SIGHUP', stop);
process.on('unhandledRejection', (e) => console.error('unhandled', e));

await startMedia();
startExports();
const port = Number(process.env.PORT) || 3000;
server.on('error', (e: any) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Choose another one with PORT=…` : e); process.exit(1); });
server.listen(port, () => console.log(`Offcut is running on http://localhost:${port}`));
void enqueue;
