// Reelsmith server: `node server/index.ts`. PORT (default 3000), DATA_DIR (default ./data) and
// HOST (default: this computer only, on 127.0.0.1 and ::1, so "localhost" always works).
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import path from 'node:path';
import { createTranscriber } from './captions/transcriber.ts';
import { CACHE_DIR, DATA_DIR, DB_PATH, EXPORT_DIR, MEDIA_DIR, PORT, UPLOAD_DIR, USER_FONT_DIR, WEB_DIST } from './config.ts';
import { createProjectRepo, openDatabase } from './db.ts';
import { killAllChildren, killOrphans } from './ffmpeg.ts';
import { createFontStore } from './fonts/store.ts';
import { refusal } from './guard.ts';
import { lockDataDir, unlockDataDir } from './lock.ts';
import { createIngest } from './media/ingest.ts';
import { createProcessor } from './media/process.ts';
import { createMediaStore } from './media/store.ts';
import { createExportManager } from './render/manager.ts';
import { createRouter } from './routes.ts';
import { freeBytes, initReserve, isDiskFull, withSpace } from './space.ts';

/** how long a deleted project can be brought back */
const DELETED_DAYS = 30;

/**
 * A step of starting up that writes to the disk. A full disk must not keep the editor from
 * starting: it is where files and exports are deleted to make room, and the reserve is given
 * up for that. Only when even that is not enough does it stop, saying so in plain words.
 */
function writing<T>(task: () => T): T {
  try {
    return withSpace(() => {
      try {
        return task();
      } catch (e) {
        // SQLite only says it "cannot open" the database when there is no room for the files beside it
        if (freeBytes(DATA_DIR) < 16 * 1024 * 1024) throw Object.assign(e as Error, { code: 'ENOSPC' });
        throw e;
      }
    });
  } catch (e) {
    if (!isDiskFull(e)) throw e;
    console.error(`The disk is full. Free some space on the disk that holds ${DATA_DIR}, then start Reelsmith again. Nothing is lost.`);
    process.exit(1);
  }
}

/** tidying up that can wait until there is room */
function tidy(task: () => void): void {
  try {
    withSpace(task);
  } catch (e) {
    if (!isDiskFull(e)) throw e;
    console.warn('The disk is full. Delete exports or unused files in the editor to make room.');
  }
}

writing(() => mkdirSync(DATA_DIR, { recursive: true }));
if (!lockDataDir(DATA_DIR)) {
  console.error(`Reelsmith is already running with the data folder ${DATA_DIR}. Stop it first, or set DATA_DIR to another folder.`);
  process.exit(1);
}
initReserve(DATA_DIR);
// this is the one server for this folder: leftovers of an earlier run can go
killOrphans(DATA_DIR);
for (const dir of [MEDIA_DIR, UPLOAD_DIR, EXPORT_DIR, CACHE_DIR, USER_FONT_DIR]) writing(() => mkdirSync(dir, { recursive: true }));
// the folder itself stays: on a full disk it could not be made again
tidy(() => {
  for (const name of readdirSync(UPLOAD_DIR)) rmSync(path.join(UPLOAD_DIR, name), { recursive: true, force: true });
});

const db = writing(() => openDatabase(DB_PATH));
const store = createMediaStore(db, MEDIA_DIR, UPLOAD_DIR);
const processor = createProcessor(store);
const ingest = createIngest({ store, uploadDir: UPLOAD_DIR, mediaDir: MEDIA_DIR, added: processor.add });
const exportManager = writing(() => createExportManager({ db }));
const transcriber = createTranscriber();
const fonts = writing(() => createFontStore(db, USER_FONT_DIR));
const projects = writing(() => createProjectRepo(db));
const route = createRouter({ projects, store, processor, ingest, exports: exportManager, transcriber, fonts });
tidy(() => store.sweep());
tidy(() => fonts.sweep());
const purge = () => tidy(() => void projects.purge(new Date(Date.now() - DELETED_DAYS * 86_400_000)));
purge();
setInterval(purge, 3_600_000).unref();

function newServer(): Server {
  const server = createServer(route);
  // large uploads over slow links take as long as they take
  server.requestTimeout = 0;
  server.headersTimeout = 60_000;
  // refuse a too large upload before the client sends it
  server.on('checkContinue', (req, res) => {
    if (!(Number(req.headers['content-length'] ?? 0) > 2 * 1024 ** 3) && !refusal(req)) res.writeContinue();
    route(req, res);
  });
  server.on('clientError', (error: NodeJS.ErrnoException, socket) => {
    // never write a second answer behind one that is already on its way
    const answering = (socket as { _httpMessage?: { headersSent: boolean } })._httpMessage?.headersSent;
    if (error.code === 'ECONNRESET' || !socket.writable || answering) return void socket.destroy();
    const body = JSON.stringify({ error: 'The request could not be understood.' });
    socket.end(`HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`);
  });
  return server;
}

const listen = (server: Server, host: string) =>
  new Promise<NodeJS.ErrnoException | null>((resolve) => {
    server.once('error', resolve);
    server.listen(PORT, host, () => {
      server.off('error', resolve);
      server.on('error', (e) => console.error(e));
      resolve(null);
    });
  });

const asked = process.env.HOST;
const hosts = asked && asked !== 'localhost' ? [asked] : ['127.0.0.1', '::1'];
const servers: Server[] = [];
for (const host of hosts) {
  const server = newServer();
  const error = await listen(server, host);
  if (!error) servers.push(server);
  // a computer without IPv6 has no ::1; anything else is a real problem
  else if (hosts.length > 1 && (error.code === 'EADDRNOTAVAIL' || error.code === 'EAFNOSUPPORT')) continue;
  else {
    console.error(error.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Set PORT to another number.` : error);
    process.exit(1);
  }
}
if (!servers.length) {
  console.error(`Could not listen on port ${PORT}.`);
  process.exit(1);
}
tidy(() => processor.resume());
tidy(() => exportManager.start());
console.log(`Reelsmith is running at http://localhost:${PORT}`);
console.log(`Data folder: ${DATA_DIR}`);
if (!existsSync(WEB_DIST)) console.log('The web app is not built yet: run ./setup.sh');

let closing = false;
async function shutdown(): Promise<void> {
  if (closing) process.exit(1);
  closing = true;
  setTimeout(() => process.exit(0), 3000).unref();
  for (const server of servers) {
    server.close();
    server.closeAllConnections();
  }
  const stopped = Promise.allSettled([processor.stop(), exportManager.stop(), transcriber.stop()]);
  await stopped;
  killAllChildren();
  try {
    db.close();
    unlockDataDir();
  } catch (e) {
    console.error(e);
  }
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => void shutdown());

// one broken request or job must not take the editor down
process.on('uncaughtException', (e) => console.error('unexpected error:', e));
process.on('unhandledRejection', (e) => console.error('unexpected rejection:', e));
