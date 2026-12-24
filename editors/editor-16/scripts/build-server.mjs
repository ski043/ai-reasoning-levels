import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

fs.mkdirSync(path.resolve('dist/server'), { recursive: true });

await esbuild.build({
  entryPoints: ['server/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'dist/server/index.mjs',
  sourcemap: true,
  packages: 'external',
  banner: {
    js: `import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);`,
  },
});

console.log('Server built to dist/server/index.mjs');
