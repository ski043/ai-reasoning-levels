// Opens the engine test page in a browser: the real source through Vite, with /api from a running server.
import { homedir } from 'node:os';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

const html = '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>body{margin:0;background:#0f1110}canvas{display:block;width:960px;height:540px}</style><canvas></canvas><script type="module" src="/@fs/PAGE"></script>'
  .replace('PAGE', resolve('test/engine/page.ts').slice(1));

export interface Harness { url: string; close(): Promise<void> }

/** Serves the page. Nothing reloads while other files of the project change. */
export async function serveEngine(api: string, port = 0): Promise<Harness> {
  const target = { target: api, changeOrigin: false }, cacheDir = resolve(`.tmp/engine-vite-${process.pid}`);
  const vite: ViteDevServer = await createServer({
    configFile: resolve('vite.config.ts'), logLevel: 'error', clearScreen: false, cacheDir,
    server: { host: '127.0.0.1', port, strictPort: false, hmr: false, watch: null, proxy: { '/api': target, '/fonts': target }, fs: { allow: [resolve('.')] }, allowedHosts: true },
    plugins: [{ name: 'engine-test-page', configureServer(s) { s.middlewares.use('/engine-test', (_, res) => { res.setHeader('Content-Type', 'text/html'); res.end(html); }); } }],
  });
  await vite.listen();
  const address = vite.httpServer!.address() as { port: number };
  return { url: `http://127.0.0.1:${address.port}/engine-test`, close: async () => { await vite.close(); rmSync(cacheDir, { recursive: true, force: true }); } };
}

export const launchChrome = (args: string[] = []): Promise<Browser> => chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required', ...args] });

/** The small Chromium that draws everything on the processor. null when it is not installed. */
export async function launchShell(args: string[] = []): Promise<Browser | null> {
  const root = join(homedir(), 'Library/Caches/ms-playwright');
  const paths = existsSync(root) ? readdirSync(root).filter((d) => d.startsWith('chromium_headless_shell')).sort().reverse().map((d) => join(root, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell')) : [];
  const executablePath = paths.find(existsSync);
  return executablePath ? chromium.launch({ executablePath, headless: true, args: ['--autoplay-policy=no-user-gesture-required', ...args] }) : null;
}

/** `before`: what to change about the page before anything of it runs. */
export async function openEngine(browser: Browser, url: string, projectId?: string, { density = 1, ...size }: { width: number; height: number; density?: number } = { width: 1280, height: 800 }, before?: (page: Page) => Promise<unknown>): Promise<Page> {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: density });
  await before?.(page);
  page.on('pageerror', (e) => console.error('page error:', e.stack ?? e.message));
  page.on('console', (m) => { if (m.type() === 'error' || process.env.VERBOSE) console.log(`page ${m.type()}: ${m.text()}`); });
  await page.goto(url);
  await page.waitForFunction('window.ready', null, { timeout: 60_000 });
  await page.evaluate('window.detach = player.attach(canvas)');
  if (projectId) await page.evaluate(`session.openProject(${JSON.stringify(projectId)}).then(() => player.settled())`);
  return page;
}
