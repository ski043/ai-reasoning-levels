import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, firefox, webkit, type Browser, type BrowserContext, type Locator, type Page } from 'playwright-core';
import type { MediaItem, Project } from '../../shared/model/types.ts';
import { App, clipOf, ROOT, sleep } from '../lib/app.ts';

/** Uses the editor like a person: with a real browser, pointer and keyboard. */

const SHOTS = process.env.TEST_SHOTS;

/** Takes the installed Chrome, CHROME=/path/to/browser, or with BROWSER=firefox or webkit the one of Playwright. */
function launch(): Promise<Browser> {
  const { BROWSER, CHROME } = process.env;
  if (BROWSER === 'firefox') return firefox.launch({ firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0 } });
  if (BROWSER === 'webkit') return webkit.launch();
  return chromium.launch({ ...(CHROME ? { executablePath: CHROME } : { channel: 'chrome' }), args: ['--autoplay-policy=no-user-gesture-required'] });
}

export interface Rect { x: number; y: number; width: number; height: number }

export class Editor {
  readonly app: App;
  readonly browser: Browser;
  readonly context: BrowserContext;
  readonly page: Page;
  readonly errors: string[] = [];

  private constructor(app: App, browser: Browser, context: BrowserContext, page: Page) {
    this.app = app;
    this.browser = browser;
    this.context = context;
    this.page = page;
    page.setDefaultTimeout(6000);
    page.on('pageerror', (e) => this.errors.push(`${e.message}\n${(e.stack ?? '').split('\n').slice(1, 4).join('\n')}`));
    // The second one is how WebKit reports a request that was cancelled by leaving the page.
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|due to access control checks/.test(m.text())) this.errors.push(m.text()); });
  }

  static async start(app: App, where = '/', size = { width: 1500, height: 950 }): Promise<Editor> {
    const browser = await launch();
    const context = await browser.newContext({ viewport: size, acceptDownloads: true });
    const editor = new Editor(app, browser, context, await context.newPage());
    await editor.go(where);
    return editor;
  }

  async go(where: string): Promise<void> {
    await this.page.goto(this.app.url + where);
    await this.ready();
  }

  async ready(): Promise<void> {
    await this.page.waitForFunction(() => (window as never as Kerf).kerf?.editor.store.get().phase === 'ready' && (window as never as Kerf).kerf.player.state.get().ready, null, { timeout: 20000 });
  }

  /** A second window of the same person or somebody else. */
  async another(where: string): Promise<Editor> {
    const context = await this.browser.newContext({ viewport: { width: 1300, height: 850 } });
    const editor = new Editor(this.app, this.browser, context, await context.newPage());
    await editor.go(where);
    return editor;
  }

  async close(): Promise<void> {
    await this.browser.close();
  }

  async shot(name: string): Promise<void> {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await this.page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  }

  // ---- looking inside ----
  doc(): Promise<Project> { return this.page.evaluate(() => (window as never as Kerf).kerf.editor.store.get().doc); }
  state<T>(read: string): Promise<T> { return this.page.evaluate(`(({ player, editor }) => { const s = editor.store.get(); return ${read}; })(window.kerf)`) as Promise<T>; }
  time(): Promise<number> { return this.state('player.time'); }
  async seek(time: number): Promise<void> { await this.page.evaluate((t) => { (window as never as Kerf).kerf.player.seek(t + 1e-4); }, time); await sleep(60); }
  select(...ids: string[]): Promise<void> { return this.page.evaluate((list) => (window as never as Kerf).kerf.editor.select(list), ids); }

  /** Waits until something is true in the project. */
  async until(what: string, test: (p: Project) => boolean, ms = 4000): Promise<Project> {
    const end = Date.now() + ms;
    let p = await this.doc();
    while (!test(p)) {
      if (Date.now() > end) { await this.shot('failed'); throw new Error(`Waited in vain for: ${what}\n${JSON.stringify(p).slice(0, 1500)}`); }
      await sleep(30);
      p = await this.doc();
    }
    return p;
  }

  async saved(): Promise<void> {
    await this.page.waitForFunction(() => { const s = (window as never as Kerf).kerf.editor.store.get(); return s.save === 'saved' || s.save === 'new'; }, null, { timeout: 8000 });
  }

  // ---- hands ----
  keys(...keys: string[]): Promise<void> { return keys.reduce((p, k) => p.then(() => this.page.keyboard.press(k)), Promise.resolve()); }
  clip(id: string): Locator { return this.page.locator(`[data-clip="${id}"]`); }
  async box(what: Locator | string): Promise<Rect> {
    const b = await (typeof what === 'string' ? this.page.locator(what) : what).first().boundingBox();
    assert.ok(b, `not on screen: ${String(what)}`);
    return b;
  }

  async drag(from: { x: number; y: number }, to: { x: number; y: number }, o: { hold?: string[]; steps?: number; drop?: boolean } = {}): Promise<void> {
    const { mouse, keyboard } = this.page;
    await mouse.move(from.x, from.y);
    await mouse.down();
    for (const k of o.hold ?? []) await keyboard.down(k);
    await mouse.move(from.x + Math.sign(to.x - from.x) * 5, from.y + Math.sign(to.y - from.y) * 5);
    await mouse.move(to.x, to.y, { steps: o.steps ?? 8 });
    if (o.drop === false) return;
    await sleep(30);
    await mouse.up();
    for (const k of o.hold ?? []) await keyboard.up(k);
    await sleep(30);
  }

  /** Place of a moment on the ruler. */
  async xOf(time: number): Promise<number> {
    const { zoom, left } = await this.page.evaluate(() => { const el = document.querySelector('.tl-scroll')!; return { zoom: (window as never as Kerf).kerf.editor.store.get().zoom, left: el.getBoundingClientRect().left - el.scrollLeft }; });
    return left + 132 + 14 + time * zoom;
  }
  async laneY(row: string): Promise<number> { const b = await this.box(`.lane[data-row="${row}"]`); return b.y + b.height / 2; }

  tab(name: string): Promise<void> { return this.page.click(`.inspector [role=tab]:has-text("${name}")`); }
  /** Opens a group of settings if it is folded. */
  async section(title: string): Promise<Locator> {
    const s = this.page.locator('.inspector .section', { has: this.page.locator(`header > button:first-child:text-is("${title}")`) });
    if (!(await s.getAttribute('class'))!.includes('open')) await s.locator('header > button').first().click();
    return s;
  }
  /** Moves a slider with the pointer to a part of its width. */
  async slide(label: string, part: number): Promise<void> {
    const input = this.page.locator(`input[type=range][aria-label="${label}"]`).first();
    await input.scrollIntoViewIfNeeded();
    const b = await this.box(input);
    const now = await input.evaluate((el: HTMLInputElement) => (Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min)));
    await this.drag({ x: b.x + 5.5 + (b.width - 11) * now, y: b.y + b.height / 2 }, { x: b.x + 5.5 + (b.width - 11) * part, y: b.y + b.height / 2 });
  }
  async type(label: string, value: string): Promise<void> {
    const input = this.page.locator(`input[aria-label="${label}"]`).first();
    await input.click();
    await input.fill(value);
    await input.press('Enter');
  }

  /** The picture of the project at a moment, as the preview draws it. */
  async picture(time: number, height = 360): Promise<Buffer> {
    const data = await this.page.evaluate(async ([t, h]) => {
      const blob = await (window as never as Kerf).kerf.player.still(t, h, 'image/png');
      const bytes = new Uint8Array(await blob!.arrayBuffer());
      let text = '';
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return btoa(text);
    }, [time, height] as const);
    return Buffer.from(data, 'base64');
  }

  clean(): void { assert.deepEqual(this.errors, [], 'The page reported errors'); }
}

interface Kerf {
  kerf: {
    editor: { store: { get: () => { doc: Project; phase: string; save: string; zoom: number; media: Map<string, MediaItem> } }; select: (ids: string[]) => void };
    player: { time: number; seek: (t: number) => void; state: { get: () => { ready: boolean } }; still: (t: number, h: number, mime: string) => Promise<Blob | null> };
  };
}

export const near = (a: number | undefined, b: number, by = 0.02, what = ''): void => assert.ok(a !== undefined && Math.abs(a - b) <= by, `${what} expected ${b}, got ${a}`);
export { App, clipOf, ROOT, sleep };
