// The whole editor in a real browser: the source through Vite, with /api from a server of its own.
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { api } from '../helpers/api';
import { startServer, type TestServer } from '../helpers/server';

const root = fileURLToPath(new URL('../../', import.meta.url));

export interface Bench {
  server: TestServer;
  api: ReturnType<typeof api>;
  url: string;
  /** A new visitor: nothing is stored in the browser yet. */
  visit(path?: string, size?: { width: number; height: number }): Promise<Visit>;
  close(): Promise<void>;
}
export interface Visit {
  context: BrowserContext;
  page: Page;
  /** What the page complained about. */
  problems: string[];
  /** Another tab of the same visitor. */
  tab(path?: string): Promise<Page>;
}

/** `name` keeps test files that run at the same time out of each other's way. */
export async function startBench(name: string): Promise<Bench> {
  const server = await startServer(), target = { target: server.url, changeOrigin: false };
  const vite: ViteDevServer = await createServer({
    configFile: `${root}vite.config.ts`, cacheDir: `${root}node_modules/.vite/app-test-${name}`, logLevel: 'silent',
    server: { port: 0, host: '127.0.0.1', watch: null, hmr: false, proxy: { '/api': target, '/fonts': target } },
  });
  await vite.listen();
  const at = vite.httpServer!.address(), url = `http://127.0.0.1:${typeof at === 'object' && at ? at.port : 0}`;
  const browser: Browser = await chromium.launch({ channel: 'chrome', headless: true });
  // The first visit bundles the packages and may load twice. It uses the page of the design system, so it leaves nothing behind.
  const first = await browser.newPage();
  await first.goto(`${url}/?gallery`);
  await first.locator('[data-part="frames"]').waitFor({ timeout: 90_000 });
  // As text, because the test runner would rewrite an import().
  await first.evaluate("import('/app/App.tsx')");
  await first.close();

  return {
    server, api: api(server.url), url,
    async visit(path = '/', size = { width: 1280, height: 720 }) {
      const context = await browser.newContext({ viewport: size, permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true }), problems: string[] = [];
      context.setDefaultTimeout(20_000);
      const tab = async (to = '/') => {
        const page = await context.newPage();
        page.on('pageerror', (e) => problems.push(e.message));
        await page.goto(url + to, { timeout: 60_000 });
        return page;
      };
      return { context, page: await tab(path), problems, tab };
    },
    async close() {
      await browser.close();
      await vite.close();
      await server.stop();
    },
  };
}

/** Waits until the editor stands there with its project. */
export async function ready(page: Page): Promise<void> {
  await page.getByRole('textbox', { name: 'Project name' }).waitFor();
  await page.waitForFunction(() => /project=/.test(location.search));
}
export const nameField = (page: Page) => page.getByRole('textbox', { name: 'Project name' });
export const idOf = (page: Page): string => new URL(page.url()).searchParams.get('project') ?? '';
/** Runs a command the way people do who know the keyboard. `awaited`: a result that is only there once the server has answered. */
export async function command(page: Page, words: string, awaited?: RegExp): Promise<void> {
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Search commands, effects, settings and files' }).fill(words);
  if (awaited) await page.getByRole('option', { name: awaited }).waitFor();
  await page.keyboard.press('Enter');
}
/** What has the focus, by its name. */
export const focused = (page: Page): Promise<string> => page.evaluate(() => {
  const a = document.activeElement;
  return !a || a === document.body ? 'nothing' : a.getAttribute('aria-label') ?? (a.textContent?.trim().slice(0, 60) || a.tagName);
});
/** Changes the store of the page directly, for states that are hard to bring about. */
export const putJob = (page: Page, job: object): Promise<void> => page.evaluate(`import('/state/store.ts').then((m) => m.putExport(${JSON.stringify(job)}))`);
