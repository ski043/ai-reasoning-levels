import { DATA_DIR, ensureDataDirectories, PORT } from './config.ts';
import { closeDb, getDb } from './db.ts';
import { recoverPendingExports, shutdownExports } from './exportService.ts';
import { registerServerFonts } from './fonts.ts';
import { createAppServer } from './http.ts';

ensureDataDirectories();
registerServerFonts();
getDb();
recoverPendingExports();

const server = createAppServer();

server.listen(PORT, () => {
  console.log(`Cutline video editor running at http://localhost:${PORT} (DATA_DIR=${DATA_DIR})`);
});

let shuttingDown = false;
function gracefulShutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down...`);
  shutdownExports();
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  // Force exit if keep-alive sockets linger past 3s
  setTimeout(() => {
    closeDb();
    process.exit(0);
  }, 3000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
