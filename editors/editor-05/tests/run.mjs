// Runs the tests: node tests/run.mjs [unit] [api] [e2e] [render]
// Missing test files are made with ffmpeg first.
import { spawn } from 'node:child_process';
import { existsSync, globSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const wanted = process.argv.slice(2);
const kinds = wanted.length ? wanted : ['unit', 'api', 'e2e', 'render'];
const run = (args) => new Promise((resolve) => spawn(process.execPath, args, { cwd: root, stdio: 'inherit' }).on('exit', resolve));

if (kinds.some((k) => k !== 'unit')) {
  if (!existsSync(path.join(root, 'dist/server/index.mjs'))) {
    console.error('Please run ./setup.sh first.');
    process.exit(1);
  }
  // Files that exist already are kept.
  if (await run(['tests/media/make.mjs', process.env.TEST_MEDIA ?? path.join(root, 'tests/.media')])) process.exit(1);
}

let failed = 0;
const files = kinds.filter((k) => k !== 'render').flatMap((k) => globSync(`tests/${k}/*.test.ts`, { cwd: root }).sort());
// Every file starts a server of its own and some also a browser, so only a few run at a time.
if (files.length) failed = await run(['--test', '--test-concurrency=3', ...files]);
if (kinds.includes('render')) failed = (await run(['tests/render/run.mjs'])) || failed;
process.exit(failed ? 1 : 0);
