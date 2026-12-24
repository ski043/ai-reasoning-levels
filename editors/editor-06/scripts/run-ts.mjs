// Dev helper: `node scripts/run-ts.mjs file.ts [args]` bundles one TypeScript file and runs it.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const [file, ...args] = process.argv.slice(2);
mkdirSync(root + '.tmp', { recursive: true });
const out = `${root}.tmp/run-${process.pid}.mjs`;
await build({ entryPoints: [file], outfile: out, bundle: true, platform: 'node', format: 'esm', packages: 'external', alias: { '@shared': root + 'src/shared' }, logLevel: 'error', sourcemap: 'inline' });
const r = spawnSync(process.execPath, ['--enable-source-maps', '--disable-warning=ExperimentalWarning', out, ...args], { stdio: 'inherit' });
rmSync(out, { force: true });
process.exit(r.status ?? 1);
