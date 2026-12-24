// Builds the server bundles with esbuild and the editor with Vite.
import { build as esbuild } from 'esbuild';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const only = process.argv.includes('--server') ? 'server' : process.argv.includes('--client') ? 'client' : 'all';

if (only !== 'client') {
  const entries = {
    index: 'src/server/index.ts',
    'media-worker': 'src/server/media-worker.ts',
    'render-worker': 'src/server/export/render-worker.ts',
    'audio-worker': 'src/server/export/audio-worker.ts',
    'speech-worker': 'src/server/speech/speech-worker.ts',
  };
  const present = Object.fromEntries(Object.entries(entries).filter(([, f]) => existsSync(root + f)).map(([k, f]) => [k, root + f]));
  await esbuild({
    entryPoints: present,
    outdir: process.argv.find((a) => a.startsWith('--outdir='))?.slice(9) ?? root + 'dist/server',
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    packages: 'external',
    sourcemap: 'linked',
    alias: { '@shared': root + 'src/shared' },
    logLevel: 'warning',
  });
  console.log('server built');
}
if (only !== 'server') {
  const { build } = await import('vite');
  await build({ configFile: root + 'vite.config.ts', logLevel: 'warn' });
  console.log('editor built');
}
