// The editor with a small project in a real browser, and hands for it: places on items, drags, what the project looks like.
import { chromium, type Browser, type Page } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import type { Project } from '../../src/shared/types';
import { dir as files, fixtures } from '../fixtures.mjs';
import { startServer, type TestServer } from '../helpers/server';

const root = fileURLToPath(new URL('../..', import.meta.url));
/** Pixels per second in most tests, so distances are easy to read. */
export const PPS = 50;

export interface World { url: string; media: Record<string, string>; api: string; browser: Browser; stop(): Promise<void> }

const NAMES = ['landscape.mp4', 'red.mp4', 'blue.mp4', 'small25.mp4', 'beat.wav', 'voice.m4a', 'photo.jpg'];
export async function startWorld(): Promise<World> {
  fixtures(NAMES);
  const api: TestServer = await startServer();
  process.env.API_PORT = String(api.port);
  const vite: ViteDevServer = await createServer({ configFile: `${root}vite.config.ts`, cacheDir: `${root}node_modules/.vite/timeline-test`, logLevel: 'error', server: { port: 0, host: '127.0.0.1', watch: null, hmr: false } });
  await vite.listen();
  const at = vite.httpServer!.address(), url = `http://127.0.0.1:${typeof at === 'object' && at ? at.port : 0}`;
  const media: Record<string, string> = {};
  await Promise.all(NAMES.map(async (name) => {
    const r = await fetch(`${api.url}/api/media?name=${name}`, { method: 'POST', body: readFileSync(files + name) });
    media[name] = ((await r.json()) as { id: string }).id;
  }));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  return { url, media, api: api.url, browser, async stop() { await browser.close(); await vite.close(); await api.stop(); } };
}

/** Four clips on the main track (a 0–4, b 4–7, c 7–10, d 10–14), a small one and a shape above, titles, two sounds. */
export function example(m: Record<string, string>): Omit<Project, 'id' | 'version'> {
  const clip = (id: string, name: string, start: number, from: number, to: number, more = {}) => ({ id, mediaId: m[name], start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
  const title = (id: string, text: string, start: number, end: number) => ({ id, text, start, end, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', track: 2 });
  return {
    name: 'Timeline', width: 1920, height: 1080, fps: 30,
    clips: [clip('a', 'landscape.mp4', 0, 1, 5), clip('b', 'red.mp4', 4, 1, 4), clip('c', 'blue.mp4', 7, 1, 4), clip('d', 'landscape.mp4', 10, 6, 10, { transition: { type: 'dissolve', duration: 0.6 } })],
    overlays: [{ ...clip('o', 'small25.mp4', 4.5, 1, 4), kind: 'media', track: 1 }, { id: 'shape', kind: 'shape', start: 11, in: 0, out: 2, track: 1, volume: 1, fadeIn: 0, fadeOut: 0, shape: { type: 'rect', w: 0.2, h: 0.2, fill: '#ff0000' } }],
    titles: [title('t', 'Hello', 1, 3), title('u', 'Bye', 8.2, 10)],
    audio: [clip('music', 'beat.wav', 0, 0, 12, { track: 1 }), clip('voice', 'voice.m4a', 5, 0, 7, { track: 2 })],
    markers: [{ id: 'm', t: 2, name: 'Start' }, { id: 'n', t: 7, name: 'Middle', chapter: true }],
  } as unknown as Omit<Project, 'id' | 'version'>;
}

export type Where = { x: number; y: number };
interface DragOptions { hold?: string[]; /** Runs while the button is still down. */ before?: () => Promise<unknown>; drop?: boolean; steps?: number }

export class Editor {
  constructor(readonly page: Page) {}

  static async open(w: World, project = example(w.media), size = { width: 1440, height: 900 }): Promise<Editor> {
    const made = (await (await fetch(`${w.api}/api/projects`, { method: 'POST', body: JSON.stringify(project) })).json()) as { id: string };
    const context = await w.browser.newContext({ viewport: size }), page = await context.newPage();
    page.setDefaultTimeout(20_000);
    await page.goto(`${w.url}/?project=${made.id}`);
    const e = new Editor(page);
    await e.ready();
    await e.zoom(PPS);
    return e;
  }
  /** After the page was loaded: gives the tests a way in. */
  async ready(): Promise<void> {
    const { page } = this;
    await page.locator('[data-timeline-scroller]').waitFor();
    // A string, because the test runner would rewrite import().
    await page.addScriptTag({ type: 'module', content: `
      import * as store from '/state/store.ts'; import { player } from '/engine/player.ts'; import { view } from '/timeline/view.ts';
      import { isPainted } from '/timeline/paint.ts'; import { waveformOf } from '/timeline/peaks.ts'; import { runCommand } from '/edit/commands.ts';
      window.R = { ...store, player, view, isPainted, waveformOf, runCommand };` });
    await page.waitForFunction(() => 'R' in window && !!R.getProject() && R.useEditor.getState().mediaLoaded);
  }
  async close(): Promise<void> { await this.page.context().close(); }

  async zoom(pps: number, left = 0): Promise<void> {
    await this.page.evaluate(([z, x]) => { R.view.zoomTo(z); R.view.scrollTo(x); }, [pps, left] as const);
    await this.settle();
  }
  /** Until items have reached their places. */
  async settle(): Promise<void> { await this.page.waitForTimeout(260); }

  /** A place on an item: parts of its size (0..1), or pixels from its left/top edge, negative from the right/bottom. */
  at(id: string, fx = 0.5, fy = 0.5): Promise<Where> {
    return this.page.evaluate(([id, fx, fy]) => {
      const r = document.querySelector(`[data-item-id="${id}"]`)!.getBoundingClientRect();
      const on = (f: number, from: number, size: number) => (f > 1 ? from + f : f < 0 ? from + size + f : from + size * f);
      return { x: on(fx, r.left, r.width), y: on(fy, r.top, r.height) };
    }, [id, fx, fy] as const);
  }
  /** A moment on a track. */
  lane(key: string, t: number): Promise<Where> {
    return this.page.evaluate(([key, t]) => { const r = document.querySelector(`[data-lane="${key}"]`)!.getBoundingClientRect(); return { x: R.view.clientX(t), y: r.top + r.height / 2 }; }, [key, t] as const);
  }
  ruler(t: number, y = 10): Promise<Where> {
    return this.page.evaluate(([t, y]) => ({ x: R.view.clientX(t), y: document.querySelector('[data-ruler]')!.getBoundingClientRect().top + y }), [t, y] as const);
  }
  async drag(from: Where, dx: number, dy = 0, o: DragOptions = {}): Promise<void> {
    const { mouse, keyboard } = this.page;
    for (const k of o.hold ?? []) await keyboard.down(k);
    await mouse.move(from.x, from.y);
    await mouse.down();
    await mouse.move(from.x + dx, from.y + dy, { steps: o.steps ?? 6 });
    await this.page.waitForTimeout(50);
    await o.before?.();
    if (o.drop !== false) await mouse.up();
    for (const k of o.hold ?? []) await keyboard.up(k);
    await this.settle();
  }
  async click(at: Where, o: Parameters<Page['mouse']['click']>[2] & { hold?: string[] } = {}): Promise<void> {
    for (const k of o.hold ?? []) await this.page.keyboard.down(k);
    await this.page.mouse.click(at.x, at.y, o);
    for (const k of o.hold ?? []) await this.page.keyboard.up(k);
    await this.page.waitForTimeout(30);
  }

  project(): Promise<Project> { return this.page.evaluate(() => R.getProject()!); }
  /** "a 0-4 [1-5]" for every item, in order of time; titles and layers without the part of a file. */
  async items(only?: string[]): Promise<string[]> {
    const p = await this.project(), n = (v: number) => String(Math.round(v * 100) / 100);
    const all = [
      ...p.clips.map((c) => ({ c, key: '' })), ...(p.overlays ?? []).map((c) => ({ c, key: ` v${c.track}` })), ...p.audio.map((c) => ({ c, key: ` a${c.track ?? 1}` })),
    ].map(({ c, key }) => ({ id: c.id, start: c.start, text: `${n(c.start)}-${n(c.start + (c.out - c.in) / (c.speed ?? 1))}${key} [${n(c.in)}-${n(c.out)}]` }));
    const titles = p.titles.map((t) => ({ id: t.id, start: t.start, text: `${n(t.start)}-${n(t.end)} v${t.track}` }));
    return [...all, ...titles].filter((x) => !only || only.includes(x.id)).sort((x, y) => x.start - y.start).map((x) => `${x.id} ${x.text}`);
  }
  editor() {
    return this.page.evaluate(() => {
      const s = R.useEditor.getState();
      return { selected: s.selection.ids, transition: s.selection.transition, marker: s.selection.marker, edge: s.selection.edge, keyframe: s.selection.keyframe, range: s.range, steps: s.historyIndex, label: s.history[s.historyIndex].label, dragging: !!s.gesture, zoom: s.ui.zoom, left: R.view.left, top: R.view.top, frame: R.player.state.frame, playing: R.player.state.playing };
    });
  }
  /** Mark or bubble that is shown while dragging. */
  bubble(): Promise<string> { return this.page.evaluate(() => { const e = document.querySelector<HTMLElement>('[class*="_bubble_"]')!; return e.hidden ? '' : e.innerText.replace(/\s+/g, ' '); }); }
  /** The mouse pointer at a place. */
  async cursor(at: Where): Promise<string> { await this.page.mouse.move(at.x, at.y); await this.page.waitForTimeout(90); return this.page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, at); }
  run(command: string): Promise<unknown> { return this.page.evaluate((id) => R.runCommand(id), command); }
  snapLine(): Promise<number | null> { return this.page.evaluate(() => { const e = document.querySelector<HTMLElement>('[class*="_snap_"]')!; return e.hidden ? null : Math.round(R.view.timeAt(e.getBoundingClientRect().left + 0.5) * 100) / 100; }); }

  /** Takes back the one step that was made since `steps`, and makes sure that it was one and that everything is as before. */
  async undone(before: string[], steps: number): Promise<{ steps: number; same: boolean }> {
    const made = (await this.editor()).steps - steps;
    await this.page.keyboard.press('ControlOrMeta+z');
    await this.page.mouse.move(5, 5);
    await this.page.evaluate(() => { R.clearSelection(); R.setTool('select'); R.setUi({ magnet: true, snapping: true }); R.view.scrollTo(0, 0); });
    await this.settle();
    return { steps: made, same: JSON.stringify(await this.items()) === JSON.stringify(before) };
  }
}

declare global {
  /** What the page gives to the tests. */
  const R: typeof import('../../src/client/state/store') & {
    player: typeof import('../../src/client/engine/player').player; view: typeof import('../../src/client/timeline/view').view;
    isPainted: typeof import('../../src/client/timeline/paint').isPainted; waveformOf: typeof import('../../src/client/timeline/peaks').waveformOf;
    runCommand: typeof import('../../src/client/edit/commands').runCommand;
  };
}
