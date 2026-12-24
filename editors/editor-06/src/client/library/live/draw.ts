// Draws small pictures of titles, effects and transitions with the engine's compositor. Only one picture is drawn per
// idle moment, so typing and playback always come first.
import type { Picture } from '@shared/render';
import type { Project } from '@shared/types';
import { drawStill as draw } from '../../engine';
import { player } from '../../engine/player';
import { paintSample, SAMPLE_HEIGHT, SAMPLE_WIDTH, type SampleName } from './samples';

/** Pictures by the media id that tile projects use for them. */
const pictures = new Map<string, Picture>();
const KEPT = 16;
/** Makes a picture usable in tile projects under this id. The oldest ones are forgotten. */
export function registerPicture(id: string, picture: Picture): void {
  pictures.delete(id);
  pictures.set(id, picture);
  for (const old of pictures.keys()) if (pictures.size > KEPT && !old.startsWith('sample:')) pictures.delete(old);
}
export const hasPicture = (id: string): boolean => pictures.has(id);

export const SAMPLE_A = 'sample:a', SAMPLE_B = 'sample:b', SAMPLE_CLOSE = 'sample:close';
const SAMPLES: Readonly<Record<string, SampleName>> = { [SAMPLE_A]: 'shore', [SAMPLE_B]: 'forest', [SAMPLE_CLOSE]: 'portrait' };
function pictureOf(id: string): Picture | undefined {
  const sample = SAMPLES[id];
  if (sample && !pictures.has(id)) pictures.set(id, { image: paintSample(sample), width: SAMPLE_WIDTH, height: SAMPLE_HEIGHT });
  return pictures.get(id);
}

/** Draws frame `frame` of a tile project over the whole canvas: at once, unless a font has to be loaded first. */
export function drawStill(canvas: HTMLCanvasElement, project: Project, frame: number): Promise<void> {
  const own: Record<string, Picture> = {};
  for (const { mediaId } of [...project.clips, ...(project.overlays ?? [])]) { const p = mediaId && pictureOf(mediaId); if (p) own[mediaId] = p; }
  return draw(canvas, project, frame, { pictures: own });
}

interface Area { x: number; y: number; w: number; h: number }
/** How much larger something small may get on a tile, and how much air stays around it. */
const CLOSER = 3, AIR = 1.24;
const contents = new WeakMap<Project, Area>();

/**
 * Like drawStill(), but for projects of any shape: the whole picture, or with `close` what there is to see on its plain
 * background, large enough to be recognised.
 */
export async function drawFramed(canvas: HTMLCanvasElement, project: Project, frame: number, close: boolean): Promise<void> {
  const { width: W, height: H } = canvas, fit = Math.min(W / project.width, H / project.height), k = fit * (close ? CLOSER : 1), picture = document.createElement('canvas');
  picture.width = Math.max(2, Math.round(project.width * k));
  picture.height = Math.max(2, Math.round(project.height * k));
  await drawStill(picture, project, frame);
  if (close && !contents.has(project)) contents.set(project, contentOf(picture));
  const { width: w, height: h } = picture, at = close ? contents.get(project)! : { x: 0, y: 0, w, h };
  // The part of the picture that fills the tile, in the shape of the tile.
  const part = Math.max(1, (at.w / W) * (close ? AIR : 1), (at.h / H) * (close ? AIR : 1)), pw = Math.min(W * part, Math.max(w, h * (W / H))), ph = pw * (H / W);
  const from = (middle: number, size: number, all: number) => (size >= all ? (all - size) / 2 : Math.min(all - size, Math.max(0, middle - size / 2)));
  const c = canvas.getContext('2d')!, scale = W / pw;
  c.fillStyle = project.background ?? '#000000';
  c.fillRect(0, 0, W, H);
  c.imageSmoothingQuality = 'high';
  c.drawImage(picture, -from(at.x + at.w / 2, pw, w) * scale, -from(at.y + at.h / 2, ph, h) * scale, w * scale, h * scale);
}

/** The box around everything that differs from the first corner, in pixels; the whole picture when nothing does. */
function contentOf(canvas: HTMLCanvasElement): Area {
  const k = Math.min(1, 160 / Math.max(canvas.width, canvas.height)), w = Math.max(1, Math.round(canvas.width * k)), h = Math.max(1, Math.round(canvas.height * k)), small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const c = small.getContext('2d', { willReadFrequently: true })!;
  c.drawImage(canvas, 0, 0, w, h);
  const { data } = c.getImageData(0, 0, w, h);
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) < 24) continue;
    const x = (i / 4) % w, y = Math.floor(i / 4 / w);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
  }
  return x1 > x0 ? { x: x0 / k, y: y0 / k, w: (x1 - x0) / k, h: (y1 - y0) / k } : { x: 0, y: 0, w: canvas.width, h: canvas.height };
}

// ---------------------------------------------------------------- one at a time

const queue = new Set<() => void>();
let waiting = false;

/** Runs `job` in an idle moment. Returns a function that takes it back. */
export function whenIdle(job: () => void): () => void {
  queue.add(job);
  schedule();
  return () => { queue.delete(job); };
}

function schedule(): void {
  if (waiting || !queue.size) return;
  waiting = true;
  const run = () => {
    waiting = false;
    const [job] = queue;
    if (!job) return;
    queue.delete(job);
    try { job(); } finally { schedule(); }
  };
  // While the video plays, tiles wait for real gaps; otherwise a busy page only delays them.
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: player.state.playing ? 1500 : 200 }); else setTimeout(run, 30);
}
