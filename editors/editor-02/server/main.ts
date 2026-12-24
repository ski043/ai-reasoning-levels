import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, createWriteStream, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { gzipSync } from 'node:zlib';
import type { Media, Project } from '../shared/types.ts';
import { projectDuration, timecode } from '../shared/timing.ts';
import { DATA, db, dir, newId, tx } from './db.ts';
import * as M from './media.ts';
import * as E from './exports.ts';
import { Invalid, validateProject } from './validate.ts';
import { killAll } from './ff.ts';

const PORT = Number(process.env.PORT || 3000), MAX = 2 * 1024 ** 3;
const WEB = join(import.meta.dirname, '..', 'dist');
class Http extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status; } }
const missing = (what: string) => new Http(404, `This ${what} does not exist.`);

const send = (res: ServerResponse, status: number, body?: unknown) => {
  if (body === undefined) { res.writeHead(status).end(); return; }
  const s = Buffer.from(JSON.stringify(body)); res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': s.length, 'cache-control': 'no-store' }).end(s);
};
async function json(req: IncomingMessage, empty?: any): Promise<any> {
  const parts: Buffer[] = []; let n = 0;
  for await (const b of req) { n += b.length; if (n > 64 << 20) throw new Http(400, 'The request is too large.'); parts.push(b); }
  if (!n && empty !== undefined) return empty;
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new Http(400, 'The request is not valid JSON.'); }
}

function file(req: IncomingMessage, res: ServerResponse, path: string, type: string, extra: Record<string, string> = {}) {
  let st; try { st = statSync(path); } catch { throw missing('file'); }
  const size = st.size, etag = `"${size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
  const h: Record<string, string | number> = { 'content-type': type, 'accept-ranges': 'bytes', etag, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=0, must-revalidate', ...extra };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, h).end(); return; }
  let a = 0, b = size - 1, status = 200; const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? ''), ir = req.headers['if-range'];
  if (r && (r[1] || r[2]) && (!ir || ir === etag)) {
    if (r[1]) { a = +r[1]; if (r[2]) b = Math.min(b, +r[2]); } else a = Math.max(0, size - +r[2]);
    if (a >= size || a > b || (!r[1] && !+r[2])) { res.writeHead(416, { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' }).end(); return; }
    status = 206; h['content-range'] = `bytes ${a}-${b}/${size}`;
  }
  h['content-length'] = Math.max(0, b - a + 1); res.writeHead(status, h);
  if (req.method === 'HEAD' || !size) { res.end(); return; }
  const s = createReadStream(path, { start: a, end: b, highWaterMark: 1 << 18 });
  s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res);
}

// ---- projects
interface PRow { id: string; version: number; data: string; created: number; updated: number }
const Q = {
  get: db.prepare('SELECT * FROM projects WHERE id=?'), list: db.prepare('SELECT * FROM projects ORDER BY seq'),
  add: db.prepare('INSERT INTO projects(id,version,data,created,updated) VALUES(?,1,?,?,?)'), put: db.prepare('UPDATE projects SET version=?,data=?,updated=? WHERE id=?'),
  del: db.prepare('DELETE FROM projects WHERE id=?'), unuse: db.prepare('DELETE FROM uses WHERE projectId=?'), use: db.prepare('INSERT INTO uses VALUES(?,?)'),
  lastHist: db.prepare('SELECT created FROM history WHERE projectId=? ORDER BY seq DESC LIMIT 1'), addHist: db.prepare('INSERT INTO history(projectId,version,data,created) VALUES(?,?,?,?)'),
  trim: db.prepare('DELETE FROM history WHERE projectId=? AND seq NOT IN (SELECT seq FROM history WHERE projectId=? ORDER BY seq DESC LIMIT 60)'),
};
const row = (id: string) => { const r = Q.get.get(id) as unknown as PRow | undefined; if (!r) throw missing('project'); return r; };
const full = (r: PRow): Project => { const { id: _i, version: _v, ...d } = JSON.parse(r.data); return { id: r.id, version: r.version, ...d }; };
const find = (id: string): Media | undefined => { const r = M.getRow(id); return r && M.toMedia(r); };
const check = (body: any) => { try { return validateProject(body, find); } catch (e) { if (e instanceof Invalid) throw new Http(400, e.message); throw e; } };
const strip = (body: any) => { const { id: _i, version: _v, ...d } = body; return JSON.stringify(d); };

async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
  const [, , kind, id, sub, name] = url.pathname.split('/').map((s) => { try { return decodeURIComponent(s); } catch { throw new Http(400, 'The address is not valid.'); } });
  const m = req.method === 'HEAD' ? 'GET' : req.method!, q = url.searchParams;
  const depth = url.pathname.replace(/\/$/, '').split('/').length - 2;

  if (kind === 'media') {
    if (depth === 1 && m === 'GET') return send(res, 200, { media: M.listRows().map(M.toMedia) });
    if (depth === 1 && m === 'POST') {
      const title = (q.get('name') ?? '').split(/[\\/]/).pop()!.trim().slice(0, 400) || 'Untitled', tmp = join(dir.tmp, `up-${newId()}`);
      if (Number(req.headers['content-length'] ?? 0) > MAX) { req.resume(); throw new Http(400, 'Files can be up to 2 GB.'); }
      let n = 0;
      const count = new Transform({ transform(b, _e, cb) { n += b.length; cb(n > MAX ? new Http(400, 'Files can be up to 2 GB.') : null, b); } });
      try { await pipeline(req, count, createWriteStream(tmp, { highWaterMark: 1 << 20 })); return send(res, 201, await M.ingest(tmp, title)); }
      catch (e) { if (e instanceof M.Unusable) throw new Http(400, e.message); throw e; } finally { rmSync(tmp, { force: true }); }
    }
    if (depth >= 2) {
      const r = M.getRow(id); if (!r) throw missing('media item');
      if (depth === 2 && m === 'GET') return send(res, 200, M.toMedia(r));
      if (depth === 2 && m === 'DELETE') {
        const x = M.remove(id); if (x === 'used') throw new Http(409, `“${r.name}” is used in a project. Remove it there first.`);
        return send(res, 204);
      }
      if (depth === 3 && m === 'GET') {
        if (sub === 'file') return file(req, res, M.mediaFile(id), r.mime, { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'content-disposition': `${q.has('download') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(r.name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}` });
        if (sub === 'sound') {
          if (!r.hasAudio) throw missing('sound');
          let p: string; try { p = await M.soundFile(id, q.get('key') ?? 'base'); } catch (e) { throw new Http(400, (e as Error).message); }
          return file(req, res, p, 'application/octet-stream');
        }
      }
      if (depth === 4 && sub === 'derived' && m === 'GET') {
        const types: Record<string, string> = { 'proxy.mp4': 'video/mp4', 'strip.jpg': 'image/jpeg', 'poster.jpg': 'image/jpeg', 'peaks.bin': 'application/octet-stream', 'image.jpg': 'image/jpeg', 'image.png': 'image/png' };
        const f = name === 'image' ? (existsSync(M.derived(id, 'image.png')) ? 'image.png' : 'image.jpg') : name;
        if (!Object.hasOwn(types, f)) throw missing('file'); return file(req, res, M.derived(id, f), types[f], { 'cache-control': 'private, max-age=86400' });
      }
      if (depth === 3 && sub === 'freeze' && m === 'POST') {
        if (r.type !== 'video') throw new Http(400, 'Only videos have a picture to freeze.');
        return send(res, 201, await M.freeze(id, +(await json(req, {})).t || 0));
      }
      if (depth === 3 && sub === 'reverse' && m === 'POST') {
        if (r.type === 'image') throw new Http(400, 'Images cannot be reversed.');
        const b = await json(req, {}), a = Math.max(0, +b.from || 0), z = Math.min(r.duration!, +b.to || r.duration!); if (!(z > a)) throw new Http(400, 'There is nothing to reverse.');
        return send(res, 201, await M.reverse(id, a, z));
      }
    }
  }
  if (kind === 'media-info' && depth === 1 && m === 'GET') return send(res, 200, { info: Object.fromEntries(M.listRows().map((r) => [r.id, { ...M.infoOf(r), size: r.size, created: r.created }])) });

  if (kind === 'projects') {
    if (depth === 1 && m === 'GET') return send(res, 200, { projects: (Q.list.all() as unknown as PRow[]).map(full) });
    if (depth === 1 && m === 'POST') {
      const b = await json(req);
      const nid = tx(() => { const uses = check(b), i = newId(), t = Date.now(); Q.add.run(i, strip(b), t, t); for (const u of uses) Q.use.run(i, u); return i; });
      return send(res, 201, full(row(nid)));
    }
    if (depth >= 2) {
      const r = row(id);
      if (depth === 2 && m === 'GET') return send(res, 200, full(r));
      if (depth === 2 && m === 'DELETE') { Q.del.run(id); return send(res, 204); }
      if (depth === 2 && m === 'PUT') {
        const b = await json(req);
        if (!b || typeof b !== 'object' || !Number.isInteger(b.version)) throw new Http(400, 'The project must contain the "version" it is based on.');
        tx(() => {
          const cur = row(id); if (cur.version !== b.version) throw new Http(409, `The project was changed in the meantime. The current version is ${cur.version}.`);
          const uses = check(b), t = Date.now(), last = (Q.lastHist.get(id) as any)?.created ?? 0;
          if (t - last > 120_000) { Q.addHist.run(id, cur.version, cur.data, t); Q.trim.run(id, id); }
          Q.put.run(cur.version + 1, strip(b), t, id); Q.unuse.run(id); for (const u of uses) Q.use.run(id, u);
        });
        return send(res, 200, full(row(id)));
      }
      if (sub === 'history' && m === 'GET') {
        if (depth === 3) return send(res, 200, { history: db.prepare('SELECT seq AS id, version, created FROM history WHERE projectId=? ORDER BY seq DESC').all(id) });
        const h = db.prepare('SELECT * FROM history WHERE projectId=? AND seq=?').get(id, Number(name) || 0) as any; if (!h) throw missing('version');
        return send(res, 200, { ...JSON.parse(h.data), id, version: r.version });
      }
      if (depth === 3 && sub === 'still' && m === 'GET') {
        const p = full(r), out = join(dir.tmp, `still-${newId()}.png`);
        try {
          await E.still(p, check(p), Math.max(0, Number(q.get('t')) || 0), out); const b = readFileSync(out);
          return void res.writeHead(200, { 'content-type': 'image/png', 'content-length': b.length, 'cache-control': 'no-store', ...(q.has('download') ? { 'content-disposition': `attachment; filename="frame-${timecode(Number(q.get('t')) || 0, p.fps).replaceAll(':', '-')}.png"` } : {}) }).end(b);
        } finally { rmSync(out, { force: true }); }
      }
      if (depth === 3 && sub === 'exports') {
        if (m === 'GET') return send(res, 200, { exports: (db.prepare('SELECT * FROM exports WHERE projectId=? ORDER BY seq DESC LIMIT 50').all(id) as any[]).map((e) => ({ ...E.view(e), created: e.created, ended: e.ended, size: e.size })) });
        if (m === 'POST') {
          const b = (await json(req, {})) ?? {}, cur = row(id), p = full(cur);
          const uses = check(p), d = projectDuration(p); if (!(d > 0)) throw new Http(400, 'The project is empty. Add a clip, a sound or a title first.');
          const quality = ['draft', 'standard', 'high'].includes(b.quality) ? b.quality : 'standard', num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
          let out = p;
          if (Number.isInteger(b.height) && b.height >= 144 && b.height <= 4320 && b.height !== p.height) { const h = Math.round(b.height / 2) * 2; out = { ...p, height: h, width: Math.max(16, Math.round((p.width * h) / p.height / 2) * 2) }; }
          const from = num(b.from), to = num(b.to); if (from != null && (from >= d || (to != null && to <= from))) throw new Http(400, 'The chosen range is empty.');
          return send(res, 202, E.createExport(out, uses, { quality, from, to }));
        }
      }
    }
  }
  if (kind === 'exports' && depth >= 2) {
    const e = E.getExport(id); if (!e) throw missing('export');
    if (depth === 2 && m === 'GET') return send(res, 200, E.view(e));
    if (depth === 2 && m === 'DELETE') { const x = E.cancelExport(id); if (x === 'ended') throw new Http(409, 'This export has already ended.'); return send(res, 200, x); }
    if (depth === 3 && sub === 'file' && m === 'GET') {
      if (e.status !== 'done') throw new Http(409, e.status === 'failed' ? 'This export failed.' : e.status === 'cancelled' ? 'This export was cancelled.' : 'This export is not finished yet.');
      const nm = (JSON.parse(e.project).name || 'video').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').slice(0, 120) + '.mp4';
      return file(req, res, E.exportFile(id), 'video/mp4', { 'content-disposition': `${q.has('download') ? 'attachment' : 'inline'}; filename="${nm.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(nm).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}` });
    }
  }
  throw new Http(404, 'This address does not exist.');
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.json': 'application/json', '.wasm': 'application/wasm' };
const zipped = new Map<string, Buffer>();
function web(req: IncomingMessage, res: ServerResponse, url: URL) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new Http(404, 'This address does not exist.');
  let p = normalize(decodeURIComponent(url.pathname)); if (p === '/' || p === '/index.html') p = '/index.html';
  const font = /^\/fonts\/([a-z0-9-]+)\/([a-z0-9-]+\.woff2)$/.exec(p);
  if (font) return file(req, res, join(import.meta.dirname, '..', 'node_modules', '@fontsource', font[1], 'files', font[2]), 'font/woff2', { 'cache-control': 'public, max-age=604800' });
  const f = join(WEB, p); if (!f.startsWith(WEB) || !existsSync(f) || !statSync(f).isFile()) throw new Http(404, 'This page does not exist.');
  const type = TYPES[extname(f)] ?? 'application/octet-stream', cache = p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  if (/text|json|svg/.test(type) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    let z = zipped.get(f); if (!z) zipped.set(f, (z = gzipSync(readFileSync(f))));
    return void res.writeHead(200, { 'content-type': type, 'content-encoding': 'gzip', 'content-length': z.length, 'cache-control': cache }).end(req.method === 'HEAD' ? undefined : z);
  }
  file(req, res, f, type, { 'cache-control': cache });
}

const server = createServer({ highWaterMark: 1 << 18 }, async (req, res) => {
  try { const url = new URL(req.url ?? '/', 'http://x'); if (url.pathname.startsWith('/api/') || url.pathname === '/api') await api(req, res, url); else web(req, res, url); }
  catch (e) {
    const status = e instanceof Http ? e.status : e instanceof URIError ? 400 : 500;
    if (status === 500 && !req.destroyed && !res.destroyed) console.error(e);
    if (res.headersSent || res.destroyed) { res.destroy(); return; }
    if (!req.complete) { res.setHeader('connection', 'close'); req.resume(); }
    send(res, status, { error: status === 500 ? ((e as any).code === 'ENOSPC' ? 'The disk is full.' : 'Something went wrong on the server.') : (e as Error).message });
  }
});
server.requestTimeout = 0; server.headersTimeout = 60000; server.keepAliveTimeout = 30000;
server.on('error', (e: any) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Set PORT to another one.` : e.message); process.exit(1); });
server.listen(PORT, () => { M.resume(); E.resumeExports(); console.log(`Offcut is running at http://localhost:${PORT} (data in ${DATA})`); });

let stopping = false;
const stop = () => { if (stopping) return; stopping = true; E.stopExports(); killAll(); server.close(); server.closeAllConnections(); setTimeout(() => { try { db.close(); } catch { /* already closed */ } process.exit(0); }, 150); };
process.on('SIGTERM', stop); process.on('SIGINT', stop); process.on('SIGHUP', stop);
process.on('uncaughtException', (e) => console.error('Unexpected:', e)); process.on('unhandledRejection', (e) => console.error('Unexpected:', e));
