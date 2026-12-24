// The Chrome side of the comparison: a page that draws scenes with the browser environment and returns the pixels.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { chromium } from 'playwright-core';

export interface Chrome {
  /** Pixels as straight RGBA. `cpuOnly` leaves WebGL out. */
  draw(scene: string, width: number, height: number, cpuOnly?: boolean): Promise<Uint8Array>;
  /** Runs one of the functions page.ts puts on `window`. */
  call<T>(name: string, ...args: unknown[]): Promise<T>;
  close(): Promise<void>;
}

export async function openChrome(): Promise<Chrome> {
  const bundle = await build({
    entryPoints: [resolve('test/render/page.ts')], bundle: true, format: 'iife', target: 'chrome120', write: false, logLevel: 'error',
    alias: { '@shared': resolve('src/shared') },
  });
  const results = new Map<string, Uint8Array>();
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    if (url.pathname === '/result') {
      const parts: Buffer[] = [];
      req.on('data', (d: Buffer) => parts.push(d)).on('end', () => { results.set(url.searchParams.get('name')!, new Uint8Array(Buffer.concat(parts))); res.end('ok'); });
    } else if (url.pathname.startsWith('/fonts/')) {
      readFile(resolve('assets/fonts', basename(url.pathname))).then((b) => { res.setHeader('content-type', 'font/woff2'); res.end(b); }, () => { res.statusCode = 404; res.end(); });
    } else if (url.pathname === '/page.js') {
      res.setHeader('content-type', 'text/javascript');
      res.end(bundle.outputFiles[0].contents);
    } else { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><meta charset="utf-8"><script src="/page.js"></script>'); }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  await page.evaluate('window.ready');
  const call = <T>(name: string, ...args: unknown[]) => page.evaluate(([n, a]) => (window as unknown as Record<string, (...x: unknown[]) => unknown>)[n as string](...(a as unknown[])), [name, args]) as Promise<T>;
  return {
    call,
    async draw(scene, width, height, cpuOnly = false) {
      await call('draw', scene, width, height, cpuOnly);
      const px = results.get(scene)!;
      results.delete(scene);
      return px;
    },
    async close() { await browser.close(); server.closeAllConnections(); server.close(); },
  };
}
