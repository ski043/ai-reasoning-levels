// Builds the editor and the server into dist/.
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { build as bundle } from 'esbuild';
import { build as buildWeb, createLogger } from 'vite';

const root = path.resolve(import.meta.dirname, '..');
const only = process.argv[2];
const started = performance.now();

async function server() {
  await rm(path.join(root, 'dist/server'), { recursive: true, force: true });
  await bundle({
    entryPoints: {
      index: path.join(root, 'server/index.ts'),
      worker: path.join(root, 'server/exports/worker.ts'),
      speech: path.join(root, 'server/media/speech.process.ts'),
      motion: path.join(root, 'server/media/motion.worker.ts'),
      follow: path.join(root, 'server/media/follow/worker.ts'),
    },
    outdir: path.join(root, 'dist/server'),
    outExtension: { '.js': '.mjs' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    packages: 'external',
    sourcemap: true,
    logLevel: 'warning',
  });
}

async function web() {
  const logger = createLogger('warn');
  const { warn, warnOnce } = logger;
  const expected = (message) => /didn't resolve at build time|externalized for browser compatibility/.test(message);
  // Two things are meant to be like this: the server delivers the fonts, and CanvasKit asks for Node modules it never uses here.
  logger.warn = (message, options) => { if (!expected(message)) warn(message, options); };
  logger.warnOnce = (message, options) => { if (!expected(message)) warnOnce(message, options); };
  await buildWeb({ configFile: path.join(root, 'web/vite.config.ts'), logLevel: 'warn', customLogger: logger });
}

const jobs = { server, web };
await Promise.all((only ? [jobs[only]] : Object.values(jobs)).map((job) => job()));
console.log(`Built in ${((performance.now() - started) / 1000).toFixed(1)} s`);
