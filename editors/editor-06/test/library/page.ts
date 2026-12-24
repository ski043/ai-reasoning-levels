// The editor in a real browser for the tests of the library, with a server of its own and a few files in it.
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import type * as Store from '../../src/client/state/store';
import type { player as Player } from '../../src/client/engine/player';
import type { MediaItem, Project } from '../../src/shared/types';
import { dir as files, fixtures } from '../fixtures.mjs';
import { api, project as makeProject } from '../helpers/api';
import { startServer } from '../helpers/server';

declare global { var Rushes: typeof Store & { player: typeof Player } }
interface Fakes { hangs?: boolean; error?: string }
declare global { interface Window { fakeMic?: Fakes; /** Everything a microphone or camera has given so far, the newest last. */ fakeTracks: MediaStreamTrack[] } }

const root = fileURLToPath(new URL('../..', import.meta.url));
const NAMES = ['landscape.mp4', 'red.mp4', 'blue.mp4', 'voice.m4a', 'photo.jpg', 'surround.mkv', 'small25.mp4', 'garbage.mp4', 'empty.mp4'];

export interface World { media: Record<string, MediaItem>; /** For tests that change files: nobody else uses this copy. */ copy(name: string, as: string): Promise<MediaItem>; open(o?: OpenOptions): Promise<Editor>; stop(): Promise<void> }
interface OpenOptions {
  project?: Partial<Project>; size?: { width: number; height: number }; before?(page: Page): Promise<unknown>;
  /** A folder for a browser of its own that remembers what sites store, also when it is killed. */ profile?: string;
  /** Opens this project again instead of making a new one. */ id?: string;
}

export async function startWorld(): Promise<World> {
  fixtures(NAMES);
  const server = await startServer(), http = api(server.url), target = { target: server.url, changeOrigin: false };
  const vite: ViteDevServer = await createServer({
    configFile: `${root}vite.config.ts`, cacheDir: `${root}node_modules/.vite/library-test`, logLevel: 'error',
    server: { port: 0, host: '127.0.0.1', watch: null, hmr: false, proxy: { '/api': target, '/fonts': target } },
  });
  await vite.listen();
  const at = vite.httpServer!.address(), url = `http://127.0.0.1:${typeof at === 'object' && at ? at.port : 0}`;
  const start = { channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] };
  const browser: Browser = await chromium.launch(start);
  const media: Record<string, MediaItem> = {};
  await Promise.all(NAMES.slice(0, 6).map(async (name) => { const m = await http.upload(files + name); media[name] = await http.prepared(m.id); }));
  const open = async ({ project = example(media), size = { width: 1440, height: 900 }, before, profile, id }: OpenOptions = {}) => {
    const wanted = id ?? (await http.create(makeProject(project as Record<string, unknown>))).id, options = { viewport: size, permissions: ['microphone', 'camera'], acceptDownloads: true };
    const context: BrowserContext = profile ? await chromium.launchPersistentContext(profile, { ...start, ...options }) : await browser.newContext(options), page = await context.newPage();
    // Many tests share this computer.
    page.setDefaultTimeout(25_000);
    await page.addInitScript(fakeSound);
    await before?.(page);
    const e = new Editor(page);
    page.on('pageerror', (x) => e.problems.push(x.message));
    await page.goto(`${url}/?project=${wanted}`);
    await e.ready();
    return e;
  };
  // The first visit bundles the packages.
  await (await open()).close();
  return { media, open, copy: async (name, as) => http.prepared((await http.upload(files + name, as)).id), async stop() { await browser.close(); await vite.close(); await server.stop(); } };
}

/** Three clips of 4, 3 and 3 seconds, with speech below them. */
export function example(m: Record<string, MediaItem>): Partial<Project> {
  const clip = (id: string, name: string, start: number, end: number) => ({ id, mediaId: m[name].id, start, in: 0, out: end - start, volume: 1, fadeIn: 0, fadeOut: 0 });
  return { width: 1920, height: 1080, clips: [clip('a', 'landscape.mp4', 0, 4), clip('b', 'red.mp4', 4, 7), clip('c', 'blue.mp4', 7, 10)], audio: [{ ...clip('voice', 'voice.m4a', 0, 10), track: 1 }], titles: [] };
}

/**
 * Chrome's own fake microphone does not answer on every computer, so its sound comes from WebAudio. Its camera is fine.
 * Without a window there is nobody to choose what to share, so the screen is a canvas that changes all the time.
 */
function fakeSound(): void {
  window.fakeTracks = [];
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (wanted) => {
    const { hangs, error } = window.fakeMic ?? {};
    if (wanted?.audio && hangs) return new Promise<MediaStream>(() => {});
    if (wanted?.audio && error) throw new DOMException('no', error);
    const out = new MediaStream(), parts: MediaStream[] = [];
    if (wanted?.video) parts.push(await real({ video: wanted.video }));
    if (wanted?.audio) {
      const ctx = new AudioContext(), tone = ctx.createOscillator(), level = ctx.createGain(), to = ctx.createMediaStreamDestination();
      level.gain.value = 0.3;
      tone.connect(level).connect(to);
      tone.start();
      parts.push(to.stream);
    }
    for (const t of parts.flatMap((s) => s.getTracks())) { out.addTrack(t); window.fakeTracks.push(t); }
    return out;
  };
  navigator.mediaDevices.getDisplayMedia = async () => {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    canvas.width = 1280; canvas.height = 720;
    setInterval(() => { ctx.fillStyle = `hsl(${(performance.now() / 10) % 360} 60% 50%)`; ctx.fillRect(0, 0, 1280, 720); }, 33);
    return canvas.captureStream(30);
  };
}

export class Editor {
  /** What the page complained about. */
  readonly problems: string[] = [];
  readonly lib: Locator;
  constructor(readonly page: Page) { this.lib = page.locator('[data-library]'); }
  async close(): Promise<void> { await this.page.context().close(); }
  /** Waits until the project is there. */
  async ready(): Promise<void> {
    // A string, because the test runner would rewrite import().
    await this.page.addScriptTag({ type: 'module', content: `import * as store from '/state/store.ts'; import { player } from '/engine/player.ts'; window.Rushes = { ...store, player };` });
    await this.page.waitForFunction(() => 'Rushes' in window && !!Rushes.getProject() && Rushes.useEditor.getState().mediaLoaded);
    await this.lib.waitFor();
  }
  async reload(): Promise<void> { await this.page.reload(); await this.ready(); }

  project(): Promise<Project> { return this.page.evaluate(() => Rushes.getProject()!); }
  files(): Promise<MediaItem[]> { return this.page.evaluate(() => Rushes.mediaList()); }
  /** Name of the last undo step, and how many there are. */
  step(): Promise<string> { return this.page.evaluate(() => { const s = Rushes.useEditor.getState(); return `${s.historyIndex} ${s.historyIndex ? s.history[s.historyIndex].label : ''}`.trim(); }); }
  undo(): Promise<void> { return this.page.evaluate(() => Rushes.undo()); }
  seek(time: number): Promise<void> { return this.page.evaluate((t) => Rushes.player.seek(Math.round(t * Rushes.getProject()!.fps)), time); }
  select(...ids: string[]): Promise<void> { return this.page.evaluate((x) => Rushes.select(x), ids); }

  /** Opens a panel by its number on the rail. */
  async panel(name: 'Media' | 'Record' | 'Titles' | 'Captions' | 'Transcript' | 'Audio' | 'Shapes' | 'Transitions' | 'Effects' | 'Templates'): Promise<void> {
    const button = this.page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name, exact: true });
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
    await this.lib.getByRole('heading', { name, exact: true }).waitFor();
  }
  button(name: string | RegExp): Locator { return this.lib.getByRole('button', { name, exact: true }); }
  view(name: string): Promise<void> { return this.lib.getByRole('radio', { name, exact: true }).click(); }
  search(words: string): Promise<void> { return this.lib.locator('input[type=search]').fill(words); }
  tile(name: string): Locator { return this.lib.locator('[data-media-id]').filter({ hasText: name }).first(); }
  menu(name: string): Promise<void> { return this.page.getByRole('menuitem', { name }).click(); }

  /** Chooses files for the button that opens the window for them. */
  async choose(button: Locator, ...paths: (string | { name: string; mimeType: string; buffer: Buffer })[]): Promise<void> {
    const chooser = this.page.waitForEvent('filechooser');
    await button.click();
    await (await chooser).setFiles(paths.map((p) => (typeof p === 'string' ? (p.startsWith('/') ? p : files + p) : p)) as never);
  }
  /** Drops files from outside onto the panel. */
  async dropFiles(...list: { name: string; text: string }[]): Promise<void> {
    const data = await this.page.evaluateHandle((x) => { const d = new DataTransfer(); for (const f of x) d.items.add(new File([f.text], f.name)); return d; }, list);
    for (const type of ['dragenter', 'dragover', 'drop']) await this.lib.dispatchEvent(type, { dataTransfer: data });
  }
  /** Drags with the real mouse. */
  async drag(from: Locator, x: number, y: number): Promise<void> {
    await from.scrollIntoViewIfNeeded();
    const b = (await from.boundingBox())!, sx = b.x + b.width / 2, sy = b.y + Math.min(30, b.height / 2);
    await this.page.mouse.move(sx, sy);
    await this.page.mouse.down();
    await this.page.mouse.move(sx + 14, sy + 6, { steps: 4 });
    await this.page.mouse.move(x, y, { steps: 12 });
    await this.page.waitForTimeout(120);
    await this.page.mouse.up();
  }
}
