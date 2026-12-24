// Bundles the editor into dist/.
import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
await build({
  entryPoints: { app: 'web/src/main.tsx' },
  outdir: 'dist', bundle: true, format: 'esm', target: 'es2022', sourcemap: true, minify: true,
  jsx: 'automatic', jsxImportSource: 'preact', logLevel: 'warning',
});
await copyFile('web/index.html', 'dist/index.html');
await copyFile('web/styles.css', 'dist/app.css');
console.log('Built dist/');
