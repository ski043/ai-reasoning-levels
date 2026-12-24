// Entry point. PORT, HOST, DATA_DIR and ALLOWED_HOSTS come from the environment.
import { resolve } from 'node:path';
import { startApp, type App } from './app';
import { codeOf, logError } from './errors';
import { readHosts } from './hosts';

const port = process.env.PORT ? Number(process.env.PORT) : 3000;
const host = process.env.HOST || undefined;
const dataDir = resolve(process.env.DATA_DIR || 'data');

function giveUp(message: string): never {
  console.error(message);
  process.exit(1);
}
if (!Number.isInteger(port) || port < 0 || port > 65_535) giveUp(`PORT must be a number between 0 and 65535, not "${process.env.PORT}".`);

let app: App | undefined;
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  // Whatever hangs, a stopped server is gone in time.
  setTimeout(() => process.exit(0), 1500).unref();
  (app?.stop() ?? Promise.resolve()).catch((e) => logError('stopping', e)).finally(() => process.exit(0));
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, stop);

// Whoever reads what is printed here may go away, as in "./start.sh | head -1". Nobody needs to hear about that.
for (const output of [process.stdout, process.stderr]) output.on('error', () => {});

// One request that goes wrong must not take everybody's editor down.
process.on('uncaughtException', (e) => { if (!stopping) logError('unexpected error', e); });
process.on('unhandledRejection', (e) => { if (!stopping) logError('unexpected error', e); });

try {
  app = await startApp({ port, host, dataDir, allowedHosts: readHosts(process.env.ALLOWED_HOSTS) });
  console.log(`Rushes is running at http://${host && host !== '0.0.0.0' && host !== '::' ? (host.includes(':') ? `[${host}]` : host) : 'localhost'}:${app.port}`);
} catch (e) {
  if (codeOf(e) === 'EADDRINUSE') giveUp(`Port ${port} is already in use. Stop the other program, or start Rushes on another port: PORT=${port + 1} ./start.sh`);
  if (codeOf(e) === 'EACCES') giveUp(`Rushes may not use port ${port} or the folder ${dataDir}. Choose others with PORT and DATA_DIR.`);
  giveUp(`Rushes could not start: ${e instanceof Error ? e.message : String(e)}`);
}
