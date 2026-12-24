// Small scenes for tiles, drawn by the playback engine, and measurements of items in the real picture.
import { itemBox, measureContext, type Ctx2D } from '@shared/render';
import { isTitle, type CompiledProject } from '@shared/timing';
import type { AnyItem, Clip, Overlay, Project, Title } from '@shared/types';
import { drawStill as draw } from '../../engine';
import { createBrowserEnv, type BrowserEnv } from '../../engine/browser-env';
import { player } from '../../engine/player';
import { mediaLookup } from '../../state/store';
import { pictureOf, type PictureId } from './pictures';

let env: BrowserEnv | null = null;
const environment = () => (env ??= createBrowserEnv({ media: mediaLookup, picture: () => null }));

/** For measuring text the way it is drawn. */
export const measure = (): Ctx2D => measureContext(environment());
/** Where an item of the real project lies at `local` seconds after its start, in project pixels. */
export const boxOf = (p: Project, item: Clip | Overlay | Title, local: number) => itemBox({ project: p } as CompiledProject, item, local, environment());

/** Draws one frame of a tile project over the whole canvas. */
export function drawStill(canvas: HTMLCanvasElement, project: Project, frame: number): void {
  const own = [...project.clips, ...(project.overlays ?? [])].flatMap(({ mediaId: id }) => { const p = id && pictureOf(id); return p ? [[id, p] as const] : []; });
  draw(canvas, project, frame, { pictures: Object.fromEntries(own) }).catch(() => { /* the tile stays empty and is drawn again when something changes */ });
}

/** Animated tiles run at this rate. */
export const TILE_FPS = 30;

/** Tiles have this shape whatever the shape of the video, or they would be too small to see anything in tall ones. */
export const TILE = { width: 1920, height: 1080 };

/** A project with nothing but one item in it, from 0 on, that shows `picture`. */
export function tileProject(p: Project, item: AnyItem, picture: PictureId | null, seconds: number, size = TILE): Project {
  const base: Project = { id: 'tile', version: 0, name: '', ...size, fps: TILE_FPS, clips: [], audio: [], titles: [], background: '#1f2322', luts: p.luts };
  if (isTitle(item)) return { ...base, titles: [{ ...(item as Title), start: 0, end: seconds, track: 1 }] };
  const { speed: _s, speedCurve: _c, slowMotion: _m, reverse: _r, transition: _t, group: _g, ...rest } = item as Clip;
  const still = { ...rest, start: 0, in: 0, out: seconds, fadeIn: 0, fadeOut: 0, ...(picture ? { mediaId: picture } : {}) };
  return 'kind' in item ? { ...base, overlays: [{ ...(still as unknown as Overlay), track: 1 }] } : { ...base, clips: picture ? [still as Clip] : [] };
}

// ---------------------------------------------------------------- one at a time

const queue = new Set<() => void>();
let waiting = false;

/** Runs `job` when the page has a moment. Returns a function that takes it back. */
export function whenIdle(job: () => void): () => void {
  queue.add(job);
  next();
  return () => { queue.delete(job); };
}
function next(): void {
  if (waiting || !queue.size) return;
  waiting = true;
  const run = () => {
    waiting = false;
    const [job] = queue;
    if (!job) return;
    queue.delete(job);
    try { job(); } finally { next(); }
  };
  // While the video plays, tiles wait for real gaps; otherwise a busy page only delays them.
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: player.state.playing ? 1500 : 150 }); else setTimeout(run, 20);
}
