// Taking hold of things on the picture like a person does, and asking the editor what became of it.
import type { Page } from 'playwright-core';
import type { AnyItem, Project } from '../../src/shared/types';
import type { Bench, Visit } from '../app/browser';
import { project } from '../helpers/api';

export interface At { x: number; y: number }
export interface Shown { id: string; kind: string; box: { cx: number; cy: number; w: number; h: number; rotation: number }; /** Its middle on the page. */ at: At; /** Page pixels per project pixel. */ k: number }

/** Runs in the page. As text, because the test runner would rewrite an import(). */
const ask = <T>(page: Page, code: string): Promise<T> => page.evaluate(`(async () => {
  const [store, seen, view, paint, { player }] = await Promise.all(['/state/store.ts', '/viewer/seen.ts', '/viewer/view.ts', '/viewer/paint.ts', '/engine/player.ts'].map((m) => import(m)));
  const stage = document.querySelector('[data-stage]').getBoundingClientRect(), editor = store.useEditor.getState();
  const onPage = (p) => ({ x: stage.left + p.x, y: stage.top + p.y });
  return (${code});
})()`);

export function stageOf({ page, problems }: Visit) {
  const shown = () => ask<Shown[]>(page, 'seen.seenNow().map((x) => { const r = view.pictureRect(), b = view.boxOnStage(r, x.box); return { id: x.id, kind: x.kind, box: x.box, at: onPage({ x: b.cx, y: b.cy }), k: r.k }; })');
  return {
    page, problems,
    shown,
    async one(id: string): Promise<Shown> {
      const x = (await shown()).find((s) => s.id === id);
      if (!x) throw new Error(`${id} is not in the picture`);
      return x;
    },
    project: () => ask<Project>(page, 'store.getProject()'),
    item: <T extends AnyItem>(id: string) => ask<T>(page, `[...store.getProject().clips, ...store.getProject().overlays ?? [], ...store.getProject().titles].find((x) => x.id === ${JSON.stringify(id)})`),
    selected: () => ask<string[]>(page, 'editor.selection.ids'),
    steps: () => ask<string[]>(page, 'editor.history.slice(1, editor.historyIndex + 1).map((x) => x.label)'),
    grips: () => ask<Record<string, At>>(page, 'Object.fromEntries((paint.handlesNow()?.set.handles ?? []).map((h) => [h.id, onPage(h.at)]))'),
    cropGrips: () => ask<Record<string, At>>(page, 'Object.fromEntries(paint.cropHandles(view.viewer().mode, view.viewer().area).handles.map((h) => [h.id, onPage(h.at)]))'),
    mode: () => ask<string>(page, 'view.viewer().mode.type'),
    zoom: () => ask<number>(page, 'view.zoomValue()'),
    frame: () => ask<number>(page, 'player.state.frame'),
    async seek(seconds: number): Promise<void> { await ask(page, `player.seek(Math.round(${seconds} * store.getProject().fps))`); },
    tell: (event: string, detail: string) => page.evaluate(`window.dispatchEvent(new CustomEvent('rushes:${event}', { detail: ${detail} }))`),
    /** Presses, moves in steps and releases. Keys are pressed once it moves, as people do. */
    async drag(from: At, to: At, o: { keys?: string[]; before?: () => Promise<unknown> } = {}): Promise<void> {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + (to.x - from.x) / 2, from.y + (to.y - from.y) / 2, { steps: 4 });
      for (const k of o.keys ?? []) await page.keyboard.down(k);
      await page.mouse.move(to.x, to.y, { steps: 4 });
      await o.before?.();
      await page.mouse.up();
      for (const k of o.keys ?? []) await page.keyboard.up(k);
    },
  };
}
export type StageOf = ReturnType<typeof stageOf>;

/** Opens a new project and waits until its picture is there. */
export async function openStage(bench: Bench, given: Parameters<typeof project>[0], size = { width: 1280, height: 800 }): Promise<StageOf> {
  const { id } = await bench.api.create(project({ width: 1920, height: 1080, ...given })), visit = await bench.visit(`/?project=${id}`, size), { page } = visit;
  await page.waitForFunction("document.querySelector('[data-stage] canvas')?.getBoundingClientRect().width > 100", null, { timeout: 60_000 });
  await page.evaluate("import('/engine/player.ts').then((m) => m.player.settled?.())");
  return stageOf(visit);
}
