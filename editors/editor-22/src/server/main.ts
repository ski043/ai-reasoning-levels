// Cutwright server: serves the editor and the API, processes media and renders exports.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, dirs, ensureDirs, FONTS_DIR, HOST, mediaDir, PORT, WEB_DIR } from './config.ts';
import { Database } from './db.ts';
import { Events } from './events.ts';
import { killAllChildren } from './ffmpeg.ts';
import { contentType, HttpError, sendError, serveFile } from './http.ts';
import { Ingest } from './media/ingest.ts';
import { ExportManager } from './export/manager.ts';
import { Asr } from './asr/asr.ts';
import { createApi } from './api.ts';

/**
 * Only one server may work on a data folder, or one would clean away what the
 * other is doing. The lock goes away with the process, however it ends.
 */
function lockDataDir(): DatabaseSync {
  const lock = new DatabaseSync(path.join(DATA_DIR, 'server.lock'));
  // A server that is just shutting down gets a moment to let go.
  for (let tries = 0; ; tries++) {
    try {
      lock.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;');
      return lock;
    } catch {
      if (tries >= 30) {
        console.error(`Another Cutwright server is already using ${DATA_DIR}.`);
        process.exit(1);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

/** ffmpeg processes left behind by a crashed server still write into DATA_DIR. */
function killOrphans(): void {
  try {
    const out = execFileSync('ps', ['-axo', 'pid=,ppid=,command=']).toString();
    for (const line of out.split('\n')) {
      const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
      if (!m) continue;
      const [, pid, ppid, command] = m;
      if (ppid === '1' && /ffmpeg|ffprobe/.test(command) && command.includes(DATA_DIR + path.sep)) {
        process.kill(Number(pid), 'SIGKILL');
      }
    }
  } catch {
    // Cleaning up is best effort.
  }
}

function emptyDir(dir: string): void {
  for (const name of fs.readdirSync(dir)) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
}

/** Half-written results (always named with the writer's process id) of a server that was stopped mid-work. */
function removeHalfWritten(dir: string): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) removeHalfWritten(file);
    else if (/^\.\d+-|\.\d+(-[0-9a-f]+)?\.tmp(\.[a-z0-9]+)?$/.test(entry.name)) fs.rmSync(file, { force: true });
  }
}

function main(): void {
  ensureDirs();
  const lock = lockDataDir();
  killOrphans();
  emptyDir(dirs.uploads);
  emptyDir(dirs.tmp);
  for (const dir of [dirs.media, dirs.exports, dirs.luts]) removeHalfWritten(dir);

  const db = new Database();
  const events = new Events();
  const ingest = new Ingest(db, events);
  let exports: ExportManager;

  const cleanupMedia = () => {
    const needed = exports.mediaInUse();
    for (const m of db.deletedMedia()) {
      if (needed.has(m.id)) continue;
      void fsp.rm(mediaDir(m.id), { recursive: true, force: true }).then(() => db.removeMediaRow(m.id));
    }
  };
  exports = new ExportManager(db, events, ingest, cleanupMedia);
  const asr = new Asr(events, ingest);

  // Directories without a database row are uploads that never completed.
  const known = db.allMediaIds();
  for (const name of fs.readdirSync(dirs.media)) {
    if (!known.has(name)) fs.rmSync(path.join(dirs.media, name), { recursive: true, force: true });
  }

  const api = createApi({ db, events, ingest, exports, asr, cleanupMedia });

  const staticFile = (req: IncomingMessage, res: ServerResponse, pathname: string): void => {
    let root = WEB_DIR;
    let rel = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (rel.startsWith('fonts/')) {
      root = FONTS_DIR;
      rel = rel.slice('fonts/'.length);
    }
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep)) throw new HttpError(404, 'Not found.');
    const immutable = rel.startsWith('assets/');
    serveFile(req, res, file, {
      type: contentType(file),
      cache: immutable ? 'public, max-age=31536000, immutable' : rel.startsWith('sfx/') || root === FONTS_DIR ? 'public, max-age=86400' : 'no-cache',
    });
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    let pathname = '/';
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      pathname = url.pathname;
      const method = req.method ?? 'GET';
      // Other websites must not be able to change things on this local server.
      const origin = req.headers.origin;
      // "null" (a sandboxed page or a file) is another website, too.
      if (origin && method !== 'GET' && method !== 'HEAD' && (URL.canParse(origin) ? new URL(origin).host : '') !== req.headers.host) {
        throw new HttpError(403, 'Requests from other websites are not allowed.');
      }
      if (pathname.startsWith('/api/')) {
        const match = api.find(method, pathname);
        if (!match) throw new HttpError(404, 'There is nothing at this address.');
        await match.handler({ req, res, url, params: match.params });
      } else {
        if (method !== 'GET' && method !== 'HEAD') throw new HttpError(404, 'There is nothing at this address.');
        let decoded: string;
        try {
          decoded = decodeURIComponent(pathname);
        } catch {
          throw new HttpError(404, 'There is nothing at this address.');
        }
        staticFile(req, res, decoded);
      }
    } catch (err) {
      if (req.destroyed && !req.complete) return;
      if (err instanceof HttpError) {
        sendError(res, err.status, err.message);
      } else {
        console.error(`${req.method} ${pathname}:`, err);
        sendError(res, 500, 'Something went wrong on the server.');
      }
      // Drain what is left of a rejected upload so the client can read the answer.
      if (!req.complete) req.resume();
    }
  };

  // Listen on both loopback addresses, so "localhost" works however it resolves.
  const hosts = HOST ? [HOST] : ['127.0.0.1', '::1'];
  const servers = hosts.map((host) => {
    const server = http.createServer((req, res) => void handle(req, res));
    server.requestTimeout = 0;
    server.headersTimeout = 60_000;
    server.on('error', (err: NodeJS.ErrnoException) => {
      if (host === '::1' && (err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT')) return;
      console.error(`Cannot listen on port ${PORT}: ${err.message}`);
      process.exit(1);
    });
    server.listen(PORT, host);
    return server;
  });

  servers[0].once('listening', () => {
    console.log(`Cutwright is running at http://localhost:${PORT}  (data in ${DATA_DIR})`);
    ingest.resume();
    exports.resume();
    cleanupMedia();
  });

  let closing = false;
  const shutdown = async () => {
    if (closing) process.exit(1);
    closing = true;
    console.log('Stopping...');
    for (const s of servers) {
      s.close();
      s.closeAllConnections();
    }
    events.close();
    ingest.stop();
    const timeout = setTimeout(() => process.exit(0), 4000);
    await exports.stop();
    await asr.close();
    killAllChildren();
    db.close();
    lock.close();
    clearTimeout(timeout);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGHUP', () => void shutdown());
  process.on('unhandledRejection', (err) => console.error('Unhandled:', err));
}

main();
