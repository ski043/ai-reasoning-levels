import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { addRoutes } from './api.ts';
import { config, log, prepareDirs, warn } from './config.ts';
import { openDatabase } from './db.ts';
import { HttpError } from './errors.ts';
import { Exports } from './exports/manager.ts';
import { sendFile } from './http/reply.ts';
import { Router, type Call } from './http/router.ts';
import { forget, warmUp } from './media/derive.ts';
import { Library } from './media/library.ts';
import { forgetSpeech } from './media/speech.ts';
import { Projects } from './projects.ts';
import { SavedStyles } from './saved.ts';

process.on('unhandledRejection', (error) => warn('Unhandled:', error));
process.on('uncaughtException', (error) => {
  warn('Unexpected:', error);
  // A port that is taken will not become free by waiting.
  if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') process.exit(1);
});

prepareDirs();
const db = openDatabase();
const library = new Library(db);
library.onAdded = warmUp;
library.onRemoved = (id) => { forget(id); forgetSpeech(id); };
const projects = new Projects(db, library);
const exports = new Exports(db, library);

/** The editor itself: one page and its files. */
function editor({ req, res, url }: Call): Promise<void> {
  const name = path.posix.normalize(decodeURIComponent(url.pathname)).replace(/^\/+/, '');
  if (name.startsWith('fonts/')) return sendFile(req, res, path.join(config.fontsDir, path.basename(name)), { cache: 'public, max-age=31536000, immutable' });
  const file = path.join(config.webDir, name || 'index.html');
  if (!file.startsWith(config.webDir)) throw new HttpError(404, 'This page does not exist.');
  const known = name !== '' && existsSync(file);
  if (!known && path.extname(name) && name !== 'index.html') throw new HttpError(404, 'This page does not exist.');
  const lasting = known && name.startsWith('assets/');
  return sendFile(req, res, known ? file : path.join(config.webDir, 'index.html'), { cache: lasting ? 'public, max-age=31536000, immutable' : 'no-cache' });
}

const router = new Router(editor);
addRoutes(router, { library, projects, exports, saved: new SavedStyles(db, library) });

const server = createServer({ keepAliveTimeout: 65_000 }, router.handle);
// Large files over slow connections may take hours.
server.requestTimeout = 0;
server.headersTimeout = 60_000;

let stopping = false;
function stop(): void {
  if (stopping) return;
  stopping = true;
  log('Stopping');
  exports.close();
  server.close();
  server.closeAllConnections();
  // Everything that matters is already saved, so there is nothing to wait for.
  setTimeout(() => {
    try { db.close(); } catch { /* it is closing anyway */ }
    process.exit(0);
  }, 50);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('SIGHUP', stop);

await library.tidy();
server.listen(config.port, () => {
  log(`Kerf is ready: http://localhost:${config.port}  (data in ${config.dataDir})`);
  void exports.resume();
});
