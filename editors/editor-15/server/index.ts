import http from 'node:http';
import { ensureDataDirs, PORT } from './config.js';
import { closeDb, getDb } from './db.js';
import { resumePendingExports, stopAllExportsForShutdown } from './exporter.js';
import { handleRequest } from './routes.js';

ensureDataDirs();
getDb();

const server = http.createServer((req, res) => {
  void handleRequest(req, res);
});

// Allow long-running 2 GB uploads without timing out
server.requestTimeout = 0;
server.headersTimeout = 60_000;
server.keepAliveTimeout = 65_000;

server.listen(PORT, () => {
  console.log(`Cutline server listening on http://localhost:${PORT}`);
  resumePendingExports();
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down...`);
  stopAllExportsForShutdown();
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => {
    closeDb();
    process.exit(0);
  }, 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
