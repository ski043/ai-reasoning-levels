// Dragging things out of the library. The timeline and the viewer read the payload and call applyDrop() on a drop:
//
//   onDragOver={(e) => { const drag = currentDrag(e); if (drag) { e.preventDefault(); … describeDrag(drag) for the ghost } }}
//   onDrop={(e) => { const drag = readDrag(e); if (drag) void applyDrop(drag, { time, track }); }}
//
// While a drag is over a page the browser hides its data, so the payload is also at window.__rushesDrag.
import type { DragEvent as ReactDragEvent } from 'react';
import { EFFECTS, TRANSITIONS } from '@shared/render';
import { IMAGE_LENGTH, TITLE_LENGTH, type AddMedia } from '../edit/ops';
import { editCtx, getMedia, getProject, type Moment } from '../state/store';
import * as add from './add';
import { findLook } from './catalogue/looks';
import { LAYERS, SHAPE_CHOICES } from './catalogue/layers';
import { findSfx } from './catalogue/sfx';
import { findTemplate, hasClips, isSound, isUsable, templateLength } from './catalogue/templates';
import { findTitleStyle } from './catalogue/title-styles';
import css from './drag.module.css';

export const DRAG_TYPE = 'application/x-rushes';

export type LibraryDrag =
  /** `parts`: files of which only a part is wanted, in source seconds. */
  | { type: 'media'; ids: string[]; parts?: Readonly<Record<string, { in: number; out: number }>> }
  /** A built-in style, 'own:<id>' or 'emoji:<character>'. */
  | { type: 'title'; preset: string }
  | { type: 'shape'; shape: string }
  | { type: 'transition'; id: string }
  /** Looks: a built-in one, 'lut:<id>' or 'none'. Layers: 'adjust', 'blur', 'pixelate', 'matte'. */
  | { type: 'effect' | 'look' | 'layer'; id: string }
  /** Something people saved from a timeline, see data/templates.ts. */
  | { type: 'template'; id: string }
  | { type: 'sfx'; id: string };

/** Everything is optional: without a place things go where a click in the library puts them. */
export interface DropTarget {
  /** Seconds on the timeline. Default: the playhead; clips go to the end. */
  time?: number;
  /** 'main', 'v2', 'a1', … */
  track?: string;
  /** The item under the pointer. Effects and looks go onto it, a title style restyles a title. */
  itemId?: string;
  /** The clip that starts at the cut. */
  transitionOf?: string;
  /** For media, see AddMedia. 'replace' puts the file into the item `itemId`. */
  mode?: AddMedia['mode'] | 'replace';
  /** insert: split the clip under `time` instead of going to the nearest cut. */
  cut?: boolean;
  /** Centre in the picture, as parts of its width and height. */
  x?: number; y?: number;
  /** Files that had to be uploaded first: when they were dropped; see commit(). */
  late?: Moment;
}

declare global { interface Window { __rushesDrag?: LibraryDrag | null } }

type AnyDragEvent = DragEvent | ReactDragEvent;
const isOurs = (e: AnyDragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes(DRAG_TYPE);

/** The payload while something from the library is dragged over an element; null for files and other things. */
export const currentDrag = (e?: AnyDragEvent): LibraryDrag | null => (!e || isOurs(e) ? window.__rushesDrag ?? null : null);

/** The payload in a drop event. Also works for a drag that comes from another tab with the same project. */
export function readDrag(e: AnyDragEvent): LibraryDrag | null {
  if (!isOurs(e)) return null;
  if (window.__rushesDrag) return window.__rushesDrag;
  try {
    const drag = JSON.parse(e.dataTransfer!.getData(DRAG_TYPE)) as LibraryDrag;
    return describeDrag(drag) ? drag : null;
  } catch { return null; }
}

/** What a payload is, for ghosts and for deciding where it can go. */
export interface DragInfo {
  label: string;
  /**
   * clip: pictures, for the main track or above. sound: for audio tracks. upper: titles, shapes, layers.
   * cut: goes between two clips. style: goes onto an item.
   */
  lane: 'clip' | 'sound' | 'upper' | 'cut' | 'style';
  /** Seconds it will take on the timeline. */
  length: number;
}

export function describeDrag(d: LibraryDrag): DragInfo | null {
  switch (d.type) {
    case 'media': {
      const files = d.ids.map(getMedia).filter((m) => m !== undefined);
      if (!files.length) return null;
      const pictures = files.filter((m) => m.type !== 'audio');
      const still = editCtx().imageLength ?? IMAGE_LENGTH;
      const lengthOf = (m: (typeof files)[number]) => { const part = d.parts?.[m.id]; return m.type === 'image' ? still : part ? Math.min(part.out, m.duration ?? 0) - part.in : m.duration ?? 0; };
      return { label: files.length === 1 ? files[0].name : `${files.length} files`, lane: pictures.length ? 'clip' : 'sound', length: (pictures.length ? pictures : files).reduce((s, m) => s + lengthOf(m), 0) };
    }
    case 'title': { const s = findTitleStyle(d.preset); return s ? { label: s.name, lane: 'upper', length: TITLE_LENGTH } : null; }
    case 'shape': { const s = SHAPE_CHOICES.find((x) => x.id === d.shape); return s ? { label: s.name, lane: 'upper', length: TITLE_LENGTH } : null; }
    case 'layer': { const l = LAYERS.find((x) => x.id === d.id); return l ? { label: l.name, lane: 'upper', length: TITLE_LENGTH } : null; }
    case 'template': { const t = findTemplate(d.id); return t && isUsable(t, getMedia) ? { label: t.name, lane: hasClips(t) ? 'clip' : isSound(t) ? 'sound' : 'upper', length: templateLength(t) } : null; }
    case 'transition': { const t = TRANSITIONS.find((x) => x.id === d.id); return t ? { label: t.name, lane: 'cut', length: add.transitionLengthFor(t) } : null; }
    case 'effect': { const f = EFFECTS.find((x) => x.id === d.id); return f ? { label: f.name, lane: 'style', length: TITLE_LENGTH } : null; }
    case 'look': { const l = findLook(d.id, getProject()); return l ? { label: l.name, lane: 'style', length: TITLE_LENGTH } : null; }
    case 'sfx': { const s = findSfx(d.id); return s ? { label: s.name, lane: 'sound', length: s.seconds } : null; }
  }
}

/** Does the edit for a payload, as one undo step, and selects the result. Resolves to false when nothing changed. */
export async function applyDrop(d: LibraryDrag, target: DropTarget = {}): Promise<boolean> {
  switch (d.type) {
    case 'media': return add.addMedia(d.ids, { ...target, parts: d.parts });
    case 'title': return add.addTitle(d.preset, target);
    case 'shape': return add.addShape(d.shape, target);
    case 'layer': return add.addLayer(d.id, target);
    case 'template': return add.addTemplate(d.id, target);
    case 'transition': return add.addTransition(d.id, target);
    case 'effect': return add.addEffect(d.id, target);
    case 'look': return add.applyLook(d.id, target);
    case 'sfx': return add.addSfx(d.id, target);
  }
}

// ---------------------------------------------------------------- starting a drag

/** Call from onDragStart of a draggable element. Its picture, if there is one in it, comes along with the pointer. */
export function startLibraryDrag(e: AnyDragEvent, payload: LibraryDrag): void {
  const info = describeDrag(payload), data = e.dataTransfer;
  if (!info || !data) { e.preventDefault(); return; }
  window.__rushesDrag = payload;
  data.setData(DRAG_TYPE, JSON.stringify(payload));
  // With Command held, macOS only lets a drop through that moves. The timeline replaces a clip that way.
  data.effectAllowed = 'copyMove';
  const image = dragImage(info.label, payload.type === 'media' ? payload.ids.length : 1, e.currentTarget as HTMLElement);
  data.setDragImage(image, 14, 14);
  // The browser takes its picture of the element after this handler.
  requestAnimationFrame(() => image.remove());
  // Once, for every way a drag can end: a drop, Escape, or the tile being taken out of the page.
  const over = () => { window.__rushesDrag = null; for (const type of ENDS) window.removeEventListener(type, over, true); };
  for (const type of ENDS) window.addEventListener(type, over, true);
}
const ENDS = ['dragend', 'pointerdown'] as const;

function dragImage(label: string, count: number, tile: HTMLElement): HTMLElement {
  const box = document.createElement('div');
  box.className = css.image;
  const picture = pictureOf(tile);
  if (picture) box.append(picture);
  const name = document.createElement('span');
  name.textContent = label;
  box.append(name);
  if (count > 1) box.classList.add(css.many);
  document.body.append(box);
  return box;
}

const PICTURE_HEIGHT = 27;
function pictureOf(tile: HTMLElement): HTMLCanvasElement | null {
  const from = tile.querySelector<HTMLImageElement | HTMLCanvasElement>('img, canvas');
  const w = from instanceof HTMLImageElement ? from.naturalWidth : from?.width ?? 0, h = from instanceof HTMLImageElement ? from.naturalHeight : from?.height ?? 0;
  if (!from || !w || !h) return null;
  const c = document.createElement('canvas');
  c.height = PICTURE_HEIGHT * 2;
  c.width = Math.min(96, Math.round((c.height * w) / h));
  c.style.cssText = `width:${c.width / 2}px;height:${PICTURE_HEIGHT}px`;
  // Covers the box, cut in the middle.
  const s = Math.max(c.width / w, c.height / h);
  c.getContext('2d')!.drawImage(from, (c.width - w * s) / 2, (c.height - h * s) / 2, w * s, h * s);
  return c;
}
