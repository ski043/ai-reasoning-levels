// Going through a file quickly: the exact frame as soon as it is there, and until then the picture of that second.
import type { MediaItem, Project } from '@shared/types';
import { drawStill } from '../../engine';
import { rateOf, startOf } from './frames';
import { drawSecond } from './strips';

/** Milliseconds the exact frame may take before something rougher is shown. */
const PATIENCE = 60;

/** What a picture that does not fill the tile stands on. */
let well = '';
const ground = () => (well ||= getComputedStyle(document.documentElement).getPropertyValue('--well').trim() || '#101211');

/** One file as a project in the size of the canvas, so its frames are drawn like those on the timeline. */
const asProject = (m: MediaItem, width: number, height: number): Project => ({
  id: 'skim', version: 1, name: '', width, height, fps: rateOf(m), audio: [], titles: [], background: ground(),
  clips: [{ id: m.id, mediaId: m.id, start: 0, in: 0, out: m.duration ?? 0, volume: 1, fadeIn: 0, fadeOut: 0, fit: 'contain' }],
});

export interface Skimmer { show(frame: number): void; close(): void }

/** Draws frames of a file into `canvas`, one at a time: while one is on its way, only the newest wish is kept. */
export function skimmer(canvas: HTMLCanvasElement, m: MediaItem, drawn: () => void): Skimmer {
  let project: Project | null = null, wanted: number | null = null, busy = false, closed = false;
  const fit = () => {
    const ratio = Math.min(2, window.devicePixelRatio || 1), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
    if (!w || !h) return false;
    if (project?.width !== w || project.height !== h) { canvas.width = w; canvas.height = h; project = asProject(m, w, h); }
    return true;
  };
  const next = async () => {
    if (busy || closed || wanted === null || !fit()) return;
    const frame = wanted;
    wanted = null;
    busy = true;
    let there = false;
    const rough = setTimeout(() => { void drawSecond(canvas, m.id, startOf(m, frame), () => !there && !closed).then(() => { if (!closed) drawn(); }, () => { /* the poster stays */ }); }, PATIENCE);
    try { await drawStill(canvas, project!, frame); there = true; if (!closed) drawn(); } catch { /* the rough picture stays */ }
    clearTimeout(rough);
    busy = false;
    void next();
  };
  return { show(frame) { wanted = frame; void next(); }, close() { closed = true; } };
}
