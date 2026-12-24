import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer, { type Page } from 'puppeteer-core';
import { client, FX, sleep, startServer, TMP } from './lib.ts';

const CHROME = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && existsSync(p));
/** A fresh server and a browser that uses it like a person would. */
export async function open(name: string) {
  if (!CHROME) throw new Error('Set CHROME to the path of a Chrome or Chromium browser.');
  const data = join(TMP, 'ui-' + name), dl = join(data, 'downloads'); rmSync(data, { recursive: true, force: true }); mkdirSync(dl, { recursive: true });
  const srv = await startServer(data), browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], defaultViewport: { width: 1440, height: 900 } });
  await browser.defaultBrowserContext().overridePermissions(srv.url, ['microphone', 'camera']);
  const problems: string[] = [];
  const page = async (path = '/') => {
    const pg = await browser.newPage(); pg.on('pageerror', (e) => problems.push(String((e as Error).stack || e))); pg.on('console', (m) => m.type() === 'error' && !/status of 40[049]/.test(m.text()) && problems.push(m.text()));
    const cdp = await pg.createCDPSession(); await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl }); await pg.goto(srv.url + path); return ui(pg);
  };
  return { srv, dl, problems, page, api: client(srv.url), close: async () => { await browser.close(); await srv.stop(); rmSync(data, { recursive: true, force: true }); } };
}
export function ui(pg: Page) {
  const until = async (f: () => unknown, what: string, ms = 8000) => { const t0 = Date.now(); for (;;) { let v: any; try { v = await f(); } catch { v = null; } if (v) return v; if (Date.now() - t0 > ms) { await pg.screenshot({ path: join(TMP, `failed-${process.argv[2]}.png`) as any }); throw new Error('Timed out: ' + what); } await sleep(40); } };
  const btn = async (label: string, within = '') => { const s = `${within} [aria-label="${label}"]`.trim(); await until(() => pg.$(s), 'button ' + label); await pg.click(s); };
  const get = (): Promise<any> => pg.evaluate(() => { const { project, sel, save, uploads, library } = (window as any).__offcut.get(); return JSON.parse(JSON.stringify({ project, sel, save, uploads: uploads.map((u: any) => u.name), library })); });
  const time = () => pg.evaluate(() => (window as any).__player.time as number), seek = async (t: number) => { await pg.evaluate((t) => (window as any).__player.seek(t), t); await sleep(30); };
  const box = async (sel: string) => { const h = await until(() => pg.$(sel), sel); return (await h.boundingBox())!; };
  const dragBy = async (x: number, y: number, dx: number, dy: number, key?: 'Alt' | 'Shift' | 'Meta') => { if (key) await pg.keyboard.down(key); await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await pg.mouse.move(x + dx, y + dy, { steps: 6 }); await sleep(30); await pg.mouse.up(); if (key) await pg.keyboard.up(key); await sleep(40); };
  const pps = () => pg.evaluate(() => (window as any).__offcut.get().pps as number);
  const menu = async (l: string) => { const h = await until(async () => { for (const b of await pg.$$('.menu button')) if ((await b.evaluate((e) => e.querySelector('span')!.textContent)) === l) return b; }, 'menu ' + l); await h.click(); };
  const text = async (sel: string, l: string) => { const h = await until(async () => { for (const b of await pg.$$(sel)) if ((await b.evaluate((e) => e.textContent!.trim())).startsWith(l)) return b; }, `${sel} ${l}`); await h.click(); };
  const key = async (k: string, ...mods: ('Meta' | 'Shift' | 'Alt')[]) => { for (const m of mods) await pg.keyboard.down(m); await pg.keyboard.press(k as any); for (const m of mods.reverse()) await pg.keyboard.up(m); await sleep(40); };
  const value = async (label: string, v: string) => { await btn(label + ' value', '.inspector'); await sleep(30); await pg.keyboard.type(v); await pg.keyboard.press('Enter'); await sleep(40); };
  const pick = async (files: string[], open: () => Promise<unknown>) => { const [c] = await Promise.all([pg.waitForFileChooser(), open()]); await c.accept(files.map((f) => join(FX, f))); };
  const saved = () => until(async () => (await get()).save === 'saved', 'saved');
  return { pg, until, btn, get, time, seek, box, dragBy, pps, menu, text, key, value, pick, saved };
}
