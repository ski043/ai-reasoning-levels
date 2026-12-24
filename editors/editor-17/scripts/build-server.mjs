import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

fs.mkdirSync(path.join(rootDir, 'dist/server'), { recursive: true });

await esbuild.build({
  entryPoints: [path.join(rootDir, 'server/index.ts')],
  outfile: path.join(rootDir, 'dist/server/index.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  external: ['@napi-rs/canvas', 'node:sqlite'],
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});

console.log('Server bundled to dist/server/index.mjs');
