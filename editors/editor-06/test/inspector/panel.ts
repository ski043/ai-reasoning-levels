// The inspector in the real editor, with the busy example project of test/seed.mjs.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from 'playwright-core';
import type { AnyItem, Project } from '@shared/types';
import { ready, startBench, type Bench } from '../app/browser';

export interface Stand { bench: Bench; seed: Project }
export async function stand(name: string): Promise<Stand> {
  const bench = await startBench(name), seedScript = fileURLToPath(new URL('../seed.mjs', import.meta.url));
  const address = execFileSync(process.execPath, [seedScript, bench.server.url], { encoding: 'utf8' }).trim();
  const id = address.split('project=')[1];
  return { bench, seed: (await bench.api.get(`/api/projects/${id}`)).body as Project };
}

interface State { p: Project; steps: number; label: string; busy: boolean }
type StoreModule = typeof import('../../src/client/state/store');

export class Panel {
  readonly side: Locator;
  constructor(readonly page: Page, readonly problems: string[]) { this.side = page.getByRole('region', { name: 'Inspector' }); }

  /** Runs in the page with the store. As text, because the test runner would rewrite an import(). */
  store<T>(run: (s: StoreModule, arg: never) => T, arg?: unknown): Promise<Awaited<T>> {
    return this.page.evaluate(`import('/state/store.ts').then((s) => (${run.toString()})(s, ${JSON.stringify(arg) ?? 'undefined'}))`);
  }
  state(): Promise<State> {
    return this.store((s): State => { const e = s.useEditor.getState(); return { p: e.project!, steps: e.historyIndex, label: e.history[e.historyIndex].label, busy: !!e.gesture }; });
  }
  async project(): Promise<Project> { return (await this.state()).p; }
  async item<T = Record<string, any>>(id: string): Promise<T> {
    const p = await this.project();
    return [...p.clips, ...(p.overlays ?? []), ...p.titles, ...p.audio].find((i: AnyItem) => i.id === id) as T;
  }
  async select(...ids: string[]): Promise<void> {
    await this.store((s, list) => s.select(list, { linked: false }), ids);
    await this.side.getByRole('region', { name: 'Selected' }).waitFor();
  }
  seek(frame: number): Promise<unknown> { return this.page.evaluate(`import('/engine/player.ts').then(({ player }) => player.seek(${frame}))`); }
  frame(): Promise<number> { return this.page.evaluate("import('/engine/player.ts').then(({ player }) => player.state.frame)"); }
  async tab(name: string): Promise<void> { await this.side.getByRole('tab', { name }).click(); }
  row(name: string): Locator { return this.side.getByRole('group', { name, exact: true }); }
  button(name: string | RegExp): Locator { return this.side.getByRole('button', { name, exact: true }); }

  /** Opens every section of the tab. What is switched off is switched on; opening alone only lets people look at it. */
  async openAll(): Promise<void> {
    const off = this.side.locator('section section > header').getByRole('switch', { checked: false }), closed = this.side.locator('section section > header h3 button[aria-expanded=false]');
    while (await off.count()) await off.first().click();
    while (await closed.count()) await closed.first().click();
  }
}

export async function open({ bench, seed }: Stand, change: Partial<Project> = {}): Promise<Panel> {
  const { id: _id, version: _version, ...copy } = seed, mine = await bench.api.create({ ...copy, ...change });
  const { page, problems } = await bench.visit(`/?project=${mine.id}`, { width: 1440, height: 1000 });
  await ready(page);
  const panel = new Panel(page, problems);
  await panel.side.waitFor();
  return panel;
}

// ---------------------------------------------------------------- every control

const KINDS = ['slider', 'spinbutton', 'switch', 'radio'] as const;
const nameOf = (l: Locator) => l.evaluate((e) => `${e.closest('[role=group][aria-label]')?.getAttribute('aria-label') ?? ''} / ${e.getAttribute('aria-label') ?? e.textContent}`);

async function operate(page: Page, l: Locator, kind: (typeof KINDS)[number]): Promise<void> {
  if (kind === 'switch' || kind === 'radio') return l.click();
  const [now, min, max] = await Promise.all(['now', 'min', 'max'].map(async (k) => { const v = await l.getAttribute(`aria-value${k}`); return v === null ? NaN : Number(v); })), b = (await l.boundingBox())!;
  if (kind === 'slider') {
    const x = b.x + b.width * (now > (min + max) / 2 ? 0.3 : 0.8), y = b.y + b.height / 2;
    await page.mouse.move(x - 12, y);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 3 });
    return page.mouse.up();
  }
  const step = max - min < 15 ? 0.3 : 7, next = now + step > max ? Math.max(min, now - step) : now + step;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.keyboard.type(String(Number(next.toFixed(2))));
  await page.keyboard.press('Enter');
}

/** Operates every control that can be seen. Each has to change the project in one step that undo takes back completely. Returns what did not, and how many did. */
export async function everyControl(t: Panel, skip: RegExp[] = []): Promise<{ wrong: string[]; right: number }> {
  const wrong: string[] = [];
  let right = 0;
  for (const kind of KINDS) {
    const all = t.side.getByRole(kind), count = await all.count();
    for (let i = 0; i < count; i++) {
      const l = all.nth(i), name = `${kind} ${await nameOf(l)}`;
      if (skip.some((s) => s.test(name)) || (await l.getAttribute('aria-checked')) === 'true' && kind === 'radio' || await l.isDisabled()) continue;
      await l.scrollIntoViewIfNeeded();
      const before = await t.state();
      await operate(t.page, l, kind);
      const after = await t.state(), same = JSON.stringify(after.p) === JSON.stringify(before.p);
      if (after.steps !== before.steps + 1 || after.busy || same) wrong.push(`${name}: ${after.steps - before.steps} steps${after.busy ? ', still open' : ''}${same ? ', nothing changed' : ''}`);
      else right++;
      if (after.steps > before.steps) await t.store((s) => s.undo());
      if (JSON.stringify(await t.project()) !== JSON.stringify(before.p)) wrong.push(`${name}: undo leaves something behind`);
    }
  }
  return { wrong, right };
}
