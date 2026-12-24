// Builds the server (esbuild), the editor (Vite), the title fonts and the
// built-in sound effects into dist/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { allFaces } from '../src/shared/fonts.ts';
import { writeSoundEffects } from './sfx.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const only = process.argv.slice(2);
const want = (flag) => only.length === 0 || only.includes(flag);
const at = (...p) => path.join(root, ...p);

if (want('--fonts')) {
  fs.mkdirSync(at('dist/fonts'), { recursive: true });
  for (const face of allFaces()) {
    fs.copyFileSync(at('node_modules/@expo-google-fonts', face.source), at('dist/fonts', face.file));
  }
  console.log(`fonts: ${allFaces().length} files`);
}

if (want('--server')) {
  await esbuild.build({
    entryPoints: {
      main: at('src/server/main.ts'),
      'render-worker': at('src/server/export/worker.ts'),
      'asr-worker': at('src/server/asr/worker.ts'),
    },
    outdir: at('dist/server'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    sourcemap: true,
    logLevel: 'warning',
    external: ['@napi-rs/canvas', '@huggingface/transformers', 'onnxruntime-node', 'sharp'],
  });
  console.log('server: built');
}

if (want('--web')) {
  const { build } = await import('vite');
  await build({ configFile: at('vite.config.ts'), logLevel: 'warn' });
  writeSoundEffects(at('dist/web/sfx'));
  console.log('web: built');
}
