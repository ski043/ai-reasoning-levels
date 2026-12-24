// Draws the same scenes with the server's and the browser's GPU backend and
// compares them. Usage: node tests/render/run.mjs [output folder] [software]
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const root = path.resolve(import.meta.dirname, '../..');
const out = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'kerf-render'));
const software = process.argv.includes('software');
await mkdir(path.join(out, 'browser'), { recursive: true });

const node = new Promise((resolve) => {
  const child = spawn(process.execPath, ['tests/render/node.ts', path.join(out, 'node')], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let text = '';
  child.stdout.on('data', (d) => { text += d; });
  child.stderr.on('data', (d) => { text += d; });
  child.on('exit', (code) => resolve({ code, text }));
});

const page = async () => {
  const bundle = await build({ entryPoints: [path.join(root, 'tests/render/browser.ts')], bundle: true, write: false, format: 'iife', platform: 'browser', external: ['fs', 'path'], logLevel: 'error' });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/result') {
      const parts = [];
      for await (const part of req) parts.push(part);
      await writeFile(path.join(out, 'browser', `${url.searchParams.get('name')}.rgba`), Buffer.concat(parts));
      res.end();
      return;
    }
    const files = { '/ck/': 'node_modules/canvaskit-wasm/bin/', '/fonts/': 'assets/fonts/' };
    for (const [prefix, dir] of Object.entries(files)) {
      if (url.pathname.startsWith(prefix)) {
        res.setHeader('content-type', url.pathname.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
        res.end(await readFile(path.join(root, dir, path.basename(url.pathname))));
        return;
      }
    }
    res.setHeader('content-type', 'text/html');
    res.end(url.pathname === '/' ? `<script>${bundle.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>` : '');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = software
    ? await chromium.launch({ executablePath: path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell') })
    : await chromium.launch({ channel: 'chrome' });
  const tab = await browser.newPage();
  tab.on('pageerror', (e) => console.error('page:', e.message));
  await tab.goto(`http://127.0.0.1:${server.address().port}/`);
  const text = await tab.evaluate(() => window.run()).catch((e) => `browser failed: ${e.message.slice(0, 2500)}`);
  await browser.close();
  server.close();
  return text;
};

const [a, b] = await Promise.all([node, page()]);
console.log(a.text.trim());
console.log(b);
if (a.code !== 0 || b.startsWith('browser failed')) process.exit(1);

const { names, width, height } = JSON.parse(await readFile(path.join(out, 'node/names.json'), 'utf8'));
let bad = 0;
const rows = [];
for (const name of names) {
  const file = `${name.replaceAll(' ', '_')}.rgba`;
  const [x, y] = await Promise.all([readFile(path.join(out, 'node', file)), readFile(path.join(out, 'browser', file))]);
  let sum = 0;
  let far = 0;
  for (let i = 0; i < x.length; i++) {
    const d = Math.abs(x[i] - y[i]);
    sum += d;
    if (d > 24) far++;
  }
  rows.push({ name, mean: sum / x.length, far: far / x.length });
}
rows.sort((p, q) => q.mean - p.mean);
for (const r of rows) if (r.mean > 0.6 || r.far > 0.002) { bad++; console.log(`DIFFERS ${r.name}: mean ${r.mean.toFixed(3)}, ${(r.far * 100).toFixed(2)} % far`); }
console.log(`${names.length} scenes compared at ${width}x${height}, ${bad} differ. Largest: ${rows.slice(0, 3).map((r) => `${r.name} ${r.mean.toFixed(3)}`).join(', ')}`);
process.exit(bad ? 1 : 0);
