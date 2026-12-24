// The first time a look, an effect or a transition appears, its colour table and its shader have to be made, which can
// take longer than a frame lasts. So upcoming scenes are drawn beforehand: tiny, and with a blank instead of the videos.
import { compileProject, sceneAt, type CompiledProject, type MediaLookup } from '@shared/timing';
import type { Stage } from './stage';

const SIZE = { width: 32, height: 18 };

export class Rehearsal {
  #seen = new WeakSet<object>();
  /** Titles need none of this, and what is kept of them is kept for one size only. */
  #untitled = new WeakMap<CompiledProject, CompiledProject>();
  #canvases: { ctx: CanvasRenderingContext2D; blank: HTMLCanvasElement } | null = null;

  constructor(private readonly stage: Stage) {}

  /** Draws the first of these frames that shows anything new. False when there is none. */
  next(cp: CompiledProject, frames: number[], media: MediaLookup): boolean {
    const plain = this.#withoutTitles(cp);
    for (const n of frames) {
      if (n >= plain.frames) continue;
      const { main, upper } = sceneAt(plain, n, media);
      const parts: object[] = upper.map((u) => u.active.item);
      if (main.type === 'clip') parts.push(main.clip.item);
      if (main.type === 'transition') parts.push(main.transition, main.to.item, ...(main.from ? [main.from.item] : []));
      if (parts.every((p) => this.#seen.has(p))) continue;
      for (const p of parts) this.#seen.add(p);
      const { ctx, blank } = this.#canvases ??= makeCanvases();
      this.stage.render(ctx, plain, n, { media, picture: () => ({ image: blank, width: blank.width, height: blank.height }) }, SIZE);
      return true;
    }
    return false;
  }

  #withoutTitles(cp: CompiledProject): CompiledProject {
    if (!cp.project.titles.length) return cp;
    let plain = this.#untitled.get(cp);
    if (!plain) this.#untitled.set(cp, (plain = compileProject({ ...cp.project, titles: [] })));
    return plain;
  }
}

function makeCanvases(): { ctx: CanvasRenderingContext2D; blank: HTMLCanvasElement } {
  const canvas = document.createElement('canvas'), blank = document.createElement('canvas');
  Object.assign(canvas, SIZE);
  Object.assign(blank, SIZE);
  const ink = blank.getContext('2d')!;
  ink.fillStyle = '#808080';
  ink.fillRect(0, 0, SIZE.width, SIZE.height);
  return { ctx: canvas.getContext('2d')!, blank };
}
