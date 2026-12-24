/** Ready-made titles and shapes. */
import type { Shape, Title } from '../../../shared/types.ts';
import * as ops from '../store/ops.ts';
import { edit, select, store, transport, seek } from '../store/editor.ts';

export interface TitlePreset { id: string; label: string; seconds: number; style: Partial<Title> & { text: string } }

const shadow = { color: 'rgba(0,0,0,0.55)', blur: 0.18, x: 0, y: 0.05 };

export const TITLE_PRESETS: TitlePreset[] = [
  { id: 'simple', label: 'Simple', seconds: 4, style: { text: 'Your title', size: 0.09, x: 0.5, y: 0.5, weight: 700, shadow, animIn: { type: 'fade', duration: 0.4 }, animOut: { type: 'fade', duration: 0.4 } } },
  { id: 'headline', label: 'Headline', seconds: 3, style: { text: 'BIG NEWS', size: 0.17, x: 0.5, y: 0.45, font: 'anton', weight: 400, uppercase: true, stroke: { color: '#000000', width: 0.05 }, shadow, animIn: { type: 'pop', duration: 0.45 } } },
  { id: 'lower', label: 'Lower third', seconds: 5, style: { text: 'Alex Rivera\nHost & creator', size: 0.05, x: 0.22, y: 0.82, align: 'left', weight: 700, font: 'poppins', box: { color: '#141418', opacity: 0.82, padding: 0.45, radius: 0.2 }, animIn: { type: 'slideRight', duration: 0.5 }, animOut: { type: 'fade', duration: 0.4 } } },
  { id: 'gradient', label: 'Sunset', seconds: 4, style: { text: 'Golden hour', size: 0.14, x: 0.5, y: 0.5, font: 'playfair', weight: 900, italic: true, color: '#ffe29a', gradient: '#ff6a5d', shadow, animIn: { type: 'blur', duration: 0.7 }, animOut: { type: 'blur', duration: 0.5 } } },
  { id: 'subscribe', label: 'Subscribe', seconds: 3, style: { text: 'SUBSCRIBE', size: 0.065, x: 0.5, y: 0.85, font: 'montserrat', weight: 900, box: { color: '#e5262b', opacity: 1, padding: 0.55, radius: 0.35 }, animIn: { type: 'pop', duration: 0.5 }, animOut: { type: 'pop', duration: 0.3 } } },
  { id: 'typing', label: 'Typewriter', seconds: 4, style: { text: '> loading the story…', size: 0.06, x: 0.5, y: 0.5, font: 'mono', weight: 700, color: '#4ef0a0', shadow, animIn: { type: 'typewriter', duration: 1.6 } } },
  { id: 'comic', label: 'Comic', seconds: 2.5, style: { text: 'WAIT, WHAT?!', size: 0.13, x: 0.5, y: 0.3, font: 'bangers', weight: 400, color: '#ffd83d', stroke: { color: '#1a1020', width: 0.09 }, rotation: -5, animIn: { type: 'zoom', duration: 0.35 } } },
  { id: 'note', label: 'Handwritten', seconds: 4, style: { text: 'look at this →', size: 0.085, x: 0.34, y: 0.34, font: 'caveat', weight: 700, rotation: -7, shadow, animIn: { type: 'wipe', duration: 0.8 } } },
  { id: 'minimal', label: 'Spaced', seconds: 4, style: { text: 'CHAPTER ONE', size: 0.05, x: 0.5, y: 0.5, font: 'bebas', weight: 400, letterSpacing: 0.35, shadow, animIn: { type: 'words', duration: 1 }, animOut: { type: 'fade', duration: 0.5 } } },
  { id: 'marker', label: 'Marker', seconds: 3, style: { text: 'Day 01', size: 0.11, x: 0.5, y: 0.5, font: 'marker', weight: 400, shadow: { color: '#ff6a3d', blur: 0, x: 0.06, y: 0.06 }, animIn: { type: 'rise', duration: 0.5 } } },
];

export function addTitlePreset(preset: TitlePreset, at = transport.time): void {
  const id = ops.uid('t');
  const title: Title = { id, start: at, end: at + preset.seconds, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', maxWidth: 0.9, ...preset.style };
  edit((p) => ops.addTitle(p, title));
  select([{ kind: 'title', id }]);
  // Go to where the entrance animation has finished, so the new title can be seen.
  if (!store.state.playing && title.animIn && at === transport.time) seek(at + Math.min(title.animIn.duration, preset.seconds / 2));
}

export const SHAPE_PRESETS: Array<{ id: string; label: string; shape: Omit<Shape, 'id' | 'start' | 'end'> }> = [
  { id: 'box', label: 'Frame', shape: { type: 'rect', x: 0.5, y: 0.5, w: 0.34, h: 0.34, color: '#ffd83d', fill: false, strokeWidth: 0.01, radius: 0.02, animIn: { type: 'pop', duration: 0.35 } } },
  { id: 'circle', label: 'Circle', shape: { type: 'ellipse', x: 0.5, y: 0.5, w: 0.2, h: 0.36, color: '#ff4d4d', fill: false, strokeWidth: 0.012, animIn: { type: 'pop', duration: 0.35 } } },
  { id: 'arrow', label: 'Arrow', shape: { type: 'arrow', x: 0.5, y: 0.5, w: 0.22, h: 0.1, color: '#ff4d4d', fill: true, strokeWidth: 0.022, rotation: 0, animIn: { type: 'wipe', duration: 0.4 } } },
  { id: 'highlight', label: 'Highlighter', shape: { type: 'rect', x: 0.5, y: 0.5, w: 0.4, h: 0.09, color: '#ffe600', fill: true, strokeWidth: 0, opacity: 0.4, animIn: { type: 'wipe', duration: 0.4 } } },
  { id: 'line', label: 'Underline', shape: { type: 'line', x: 0.5, y: 0.62, w: 0.4, h: 0.04, color: '#ffffff', fill: true, strokeWidth: 0.008, animIn: { type: 'wipe', duration: 0.5 } } },
  { id: 'card', label: 'Card', shape: { type: 'rect', x: 0.5, y: 0.5, w: 0.6, h: 0.4, color: '#141418', fill: true, strokeWidth: 0, radius: 0.03, opacity: 0.85, animIn: { type: 'rise', duration: 0.4 } } },
  { id: 'backdrop', label: 'Colour fill', shape: { type: 'rect', x: 0.5, y: 0.5, w: 1, h: 1, color: '#43b7ff', fill: true, strokeWidth: 0 } },
];

export function addShapePreset(preset: (typeof SHAPE_PRESETS)[number], at = transport.time): void {
  const id = ops.uid('s');
  const seconds = 3;
  edit((p) => ops.addShape(p, { ...preset.shape, id, start: at, end: at + seconds }));
  select([{ kind: 'shape', id }]);
  if (!store.state.playing && preset.shape.animIn && at === transport.time) seek(at + preset.shape.animIn.duration);
  store.set({ transitionClip: null });
}
