// Picking a colour from the picture, for the chroma key and the white balance. Anything can ask for it:
//
//   window.dispatchEvent(new CustomEvent('rushes:pick-colour', { detail: { label, onPick(hex), onCancel?, raw? } }))
//
// While it runs, the selected item is shown without its key, its looks and its effects. Warmth and tint stay, unless
// `raw: true` asks for the colour that is in the file. The same event without a detail ends it.
import { player } from '../engine/player';
import { begin, cancel, getPrimaryItem, update, useEditor } from '../state/store';
import { clamp, type Point } from './geometry';
import { pictureCanvas } from './picture';
import { forPicking } from './plain';
import { SELECT, pictureRect, setViewer, viewer, type PickState } from './view';

export interface PickRequest { label: string; onPick(hex: string): void; onCancel?(): void; raw?: boolean }

let forItem: string | null = null;
export function startPick(r: PickRequest): void {
  if (viewer().mode.type === 'pick') endPick();
  player.pause();
  const x = getPrimaryItem();
  forItem = x?.id ?? null;
  if (x) { begin(r.label, { temporary: true }); update((p) => forPicking(p, x.id, !!r.raw)); }
  setViewer({ mode: { type: 'pick', label: r.label, onPick: r.onPick, onCancel: r.onCancel } });
}

const pickMode = (): PickState | null => { const { mode } = viewer(); return mode.type === 'pick' ? mode : null; };
/** Ends it, with a colour or without. */
export function endPick(hex?: string): void {
  const mode = pickMode();
  if (!mode) return;
  setViewer({ mode: SELECT });
  if (useEditor.getState().gesture?.temporary) cancel();
  if (hex) mode.onPick(hex); else mode.onCancel?.();
}
/** Another item was selected: the question is no longer asked. */
export const watchPick = (): void => { if (pickMode() && (useEditor.getState().selection.primary ?? null) !== forItem) queueMicrotask(() => endPick()); };

// ---------------------------------------------------------------- reading the picture

/** Pixels around the pointer that the loupe shows, and the ones in its middle that make the colour. */
export const LOUPE = 11;
const MIXED = 3;
const patch = (): CanvasRenderingContext2D => { const c = document.createElement('canvas'); c.width = c.height = LOUPE; return c.getContext('2d', { willReadFrequently: true })!; };
let small: CanvasRenderingContext2D | null = null;

/** The picture around a point of the stage and the mean colour in the middle; null outside of the picture. */
export function look(at: Point): { hex: string; pixels: ImageData } | null {
  const source = pictureCanvas(), r = pictureRect(), x = (at.x - r.x) / r.w, y = (at.y - r.y) / r.h;
  if (!source || x < 0 || y < 0 || x >= 1 || y >= 1) return null;
  small ??= patch();
  const px = Math.floor(x * source.width) - (LOUPE >> 1), py = Math.floor(y * source.height) - (LOUPE >> 1);
  small.clearRect(0, 0, LOUPE, LOUPE);
  small.drawImage(source, px, py, LOUPE, LOUPE, 0, 0, LOUPE, LOUPE);
  const pixels = small.getImageData(0, 0, LOUPE, LOUPE), sum = [0, 0, 0], from = (LOUPE - MIXED) >> 1;
  let n = 0;
  for (let j = from; j < from + MIXED; j++) for (let i = from; i < from + MIXED; i++) {
    const k = 4 * (j * LOUPE + i);
    if (!pixels.data[k + 3]) continue;
    n++;
    for (let c = 0; c < 3; c++) sum[c] += pixels.data[k + c];
  }
  return { pixels, hex: n ? `#${sum.map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')}` : '#000000' };
}
export const insidePicture = (at: Point): Point => { const r = pictureRect(); return { x: clamp(at.x, r.x, r.x + r.w - 1), y: clamp(at.y, r.y, r.y + r.h - 1) }; };

/** Where the loupe is. The component listens, the stage tells. */
let point: Point | null = null;
const listeners = new Set<(p: Point | null) => void>();
export const loupe = {
  get: (): Point | null => point,
  move(p: Point | null): void { point = p; listeners.forEach((f) => f(p)); },
  subscribe(f: (p: Point | null) => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; },
};
