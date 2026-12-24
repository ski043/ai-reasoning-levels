// The canvases that show the picture, and drawing into them.
import { renderFrame, type Ctx2D, type Picture } from '@shared/render/index';
import type { CompiledProject, FrameRequest, MediaLookup } from '@shared/timing';
import { createBrowserEnv, type BrowserEnv } from './browser-env';

interface Size { width: number; height: number }
export interface Source { media: MediaLookup; picture(r: FrameRequest): Picture | null }

/** `limit`: largest size of the picture relative to the project. `part`: size relative to what would be sharp on screen. `draft`: see RenderEnv. */
export interface Detail { part: number; limit: number; draft?: boolean }

interface View { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; /** Device pixels. */ room: Size }

const NOTHING: Source = { media: () => undefined, picture: () => null };

export class Stage {
  #views: View[] = [];
  #env: BrowserEnv | null = null;
  /** What the environment reads from while it draws. */
  #source: Source = NOTHING;
  #complained = '';

  /** `changed`: another size, or the picture is gone. `lost`: the graphics driver was restarted. */
  constructor(private readonly changed: () => void, private readonly lost: () => void) {}

  get views(): number { return this.#views.length; }

  attach(canvas: HTMLCanvasElement): () => void {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return () => {};
    const ratio = window.devicePixelRatio || 1;
    const view: View = { canvas, ctx, room: { width: Math.round(canvas.clientWidth * ratio), height: Math.round(canvas.clientHeight * ratio) } };
    const observer = new ResizeObserver(([entry]) => {
      const room = roomOf(entry);
      if (room.width === view.room.width && room.height === view.room.height) return;
      view.room = room;
      this.changed();
    });
    try { observer.observe(canvas, { box: 'device-pixel-content-box' }); } catch { observer.observe(canvas); }
    const restored = () => this.lost();
    canvas.addEventListener('contextrestored', restored);
    this.#views.push(view);
    this.changed();
    return () => {
      observer.disconnect();
      canvas.removeEventListener('contextrestored', restored);
      this.#views = this.#views.filter((v) => v !== view);
    };
  }

  /** Draws frame `n` into every canvas. */
  draw(cp: CompiledProject, n: number, source: Source, detail: Detail): void {
    const views = this.#views.filter((v) => v.room.width > 0 && v.room.height > 0).map((v) => ({ ...v, size: fit(v.room, cp.project, detail) }));
    if (!views.length) return;
    const [first, ...others] = views.sort((a, b) => b.size.width - a.size.width);
    resize(first.canvas, first.size);
    this.render(first.ctx, cp, n, source, first.size, detail.draft);
    for (const v of others) {
      resize(v.canvas, v.size);
      v.ctx.imageSmoothingQuality = 'high';
      v.ctx.drawImage(first.canvas, 0, 0, v.size.width, v.size.height);
    }
  }

  /** Draws one frame anywhere. */
  render(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, cp: CompiledProject, n: number, source: Source, size: Size, draft = false): void {
    this.#env ??= createBrowserEnv({ media: (id) => this.#source.media(id), picture: (r) => this.#source.picture(r) });
    this.#env.draft = draft;
    this.#source = source;
    try { renderFrame(ctx as Ctx2D, cp, n, this.#env, size); } catch (e) {
      // One item that cannot be drawn must not stop the player.
      ctx.reset();
      const what = String(e);
      if (what !== this.#complained) console.error('This frame could not be drawn', e);
      this.#complained = what;
    } finally { this.#source = NOTHING; }
  }
}

/** Device pixels of the box. The browser knows them exactly, but on simulated screens it forgets their density. */
function roomOf({ devicePixelContentBoxSize, contentRect }: ResizeObserverEntry): Size {
  const ratio = window.devicePixelRatio || 1, width = contentRect.width * ratio, height = contentRect.height * ratio;
  const exact = devicePixelContentBoxSize?.[0];
  if (exact && Math.abs(exact.inlineSize - width) < 2 && Math.abs(exact.blockSize - height) < 2) return { width: exact.inlineSize, height: exact.blockSize };
  return { width: Math.round(width), height: Math.round(height) };
}

/** Setting a size clears a canvas, even when it stays the same. */
function resize(canvas: HTMLCanvasElement, s: Size): void {
  if (canvas.width !== s.width) canvas.width = s.width;
  if (canvas.height !== s.height) canvas.height = s.height;
}

/** As large as the canvas on screen, but never larger than the project. */
export function fit(room: Size, project: Size, { part, limit }: Detail): Size {
  const k = Math.min(limit, room.width / project.width, room.height / project.height);
  const exact = { width: project.width * k, height: project.height * k };
  // Boxes on whole pixels are never quite in the project's shape. Then the box counts, or the picture would be blurred.
  const snug = k < limit && Math.abs(exact.width - room.width) < 2 && Math.abs(exact.height - room.height) < 2 ? room : exact;
  return { width: Math.max(1, Math.round(snug.width * part)), height: Math.max(1, Math.round(snug.height * part)) };
}
