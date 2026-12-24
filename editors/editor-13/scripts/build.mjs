import { build } from 'esbuild'
await build({
  entryPoints: ['src/server/server.ts', 'src/server/render.ts'],
  bundle: true,
  packages: 'external',
  format: 'esm',
  platform: 'node',
  target: 'node22',
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  logLevel: 'info',
})
const { fontFiles } = await import('../src/shared/fonts.ts')
const { mkdirSync, copyFileSync } = await import('node:fs')
mkdirSync('dist/web/fonts', { recursive: true })
for (const { id, weight, alias, subset } of fontFiles) {
  const dir = 'node_modules/@fontsource/' + id
  copyFileSync(
    dir + '/files/' + id + '-' + subset + '-' + weight + '-normal.woff2',
    'dist/web/fonts/' + alias + '.woff2',
  )
  copyFileSync(dir + '/LICENSE', 'dist/web/fonts/' + id + '-LICENSE.txt')
}
