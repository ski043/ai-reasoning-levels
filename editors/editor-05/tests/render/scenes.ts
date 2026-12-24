import type { Adjustment, Clip, Follow, MediaItem, Project, Shape, Thing, Title } from '../../shared/model/types.ts';
import { EFFECTS, defaultParams } from '../../shared/render/shaders/effects.ts';
import { TRANSITIONS } from '../../shared/render/shaders/transitions.ts';
import { BLEND_MODES } from '../../shared/render/shaders/core.ts';
import { LOOKS } from '../../shared/render/looks.ts';
import { ENTRANCES } from '../../shared/render/animate.ts';
import { SHAPES } from '../../shared/text/shapes.ts';

/** Projects that together use every part of the renderer. */

export const SIZE = { width: 640, height: 360 };

export const MEDIA: MediaItem[] = [
  { id: 'm1', name: 'one', type: 'video', duration: 10, width: 640, height: 360, hasAudio: false, details: { size: 1, createdAt: 0, fpsNum: 30, fpsDen: 1, frames: 300 } },
  { id: 'm2', name: 'two', type: 'video', duration: 10, width: 360, height: 640, hasAudio: false, details: { size: 1, createdAt: 0, fpsNum: 25, fpsDen: 1, frames: 250 } },
  { id: 'm3', name: 'alpha', type: 'image', duration: null, width: 320, height: 320, hasAudio: false, details: { size: 1, createdAt: 0, alpha: true } },
];

/** A colourful test picture with fine and coarse detail. */
export function testPicture(id: string, frame: number): { width: number; height: number; pixels: Uint8Array } {
  const media = MEDIA.find((m) => m.id === id)!;
  const width = media.width!;
  const height = media.height!;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = x / width;
    const v = y / height;
    const o = (y * width + x) * 4;
    let r = u * 255;
    let g = v * 200 + 30;
    let b = (1 - u) * 180 + 40;
    let a = 255;
    if (id === 'm2') [r, g, b] = [220 - v * 160, 90 + u * 120, 60 + v * 150];
    const cx = u - 0.5 - 0.2 * Math.sin(frame / 9);
    const cy = (v - 0.5) * (height / width);
    if (cx * cx + cy * cy < 0.02) [r, g, b] = [250, 210, 70];
    if (((x >> 4) + (y >> 4)) % 2 === 0 && v > 0.7) [r, g, b] = [r * 0.4, g * 0.4, b * 0.4];
    if (x % 64 === 0 || y % 64 === 0) [r, g, b] = [255, 255, 255];
    if (u < 0.12 && v < 0.3) [r, g, b] = [20, 200, 60];
    if (id === 'm3') { const d = Math.hypot(u - 0.5, v - 0.5); a = d < 0.4 ? 255 : d < 0.48 ? 128 : 0; }
    pixels[o] = (r * a) / 255; pixels[o + 1] = (g * a) / 255; pixels[o + 2] = (b * a) / 255; pixels[o + 3] = a;
  }
  return { width, height, pixels };
}

/** The way of the round spot in the first test picture. It is said to turn and to come closer, so that both can be seen. */
const spot = (frame: number): Follow['at'] => [0.5 + 0.2 * Math.sin(frame / 9), 0.5, 0.5 + frame / 400, frame / 2];
const THINGS: Thing[] = [{ id: 'spot', mediaId: 'm1', ratio: 1, path: Array.from({ length: 121 }, (_, f) => [f, ...spot(f)]).flat() }];
/** Tied to the spot at the first picture. */
const follow = (more: Partial<Follow> = {}): Follow => ({ thing: 'spot', at: spot(0), grow: true, turn: true, ...more });

export interface Scene {
  name: string;
  project: Project;
  frame: number;
}

const base = (extra: Partial<Project>): Project => ({ id: 'p', version: 1, name: 'test', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...extra });
const clip = (extra: Partial<Clip> = {}): Clip => ({ id: 'c1', mediaId: 'm1', start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });
const title = (extra: Partial<Title> = {}): Title => ({ id: 't1', text: 'Hello World', start: 0, end: 4, x: 0.5, y: 0.5, size: 0.14, color: '#ffffff', ...extra });
const shape = (extra: Partial<Shape>): Shape => ({ id: 's1', kind: 'rect', start: 0, end: 4, x: 0.5, y: 0.5, w: 0.4, h: 0.3, fill: '#ffb224', ...extra });

export function scenes(): Scene[] {
  const list: Scene[] = [];
  const add = (name: string, extra: Partial<Project>, frame = 40) => list.push({ name, project: base(extra), frame });

  add('plain', { clips: [clip()] });
  add('portrait', { clips: [clip({ mediaId: 'm2' })] });
  add('fade', { clips: [clip({ fadeIn: 2 })] }, 20);
  add('backdrop', { clips: [clip({ mediaId: 'm2', backdrop: { kind: 'blur', amount: 0.6 } })] });
  add('pip', { clips: [clip()], overlays: [clip({ id: 'o1', mediaId: 'm2', scale: 0.5, x: 0.75, y: 0.6, rotation: 12, radius: 0.04, border: { width: 0.01, color: '#ffffff' }, shadow: { size: 0.05, opacity: 0.6 } })] });
  add('steady', { clips: [clip({ steady: 0.5 })] });
  add('steady cropped', { clips: [clip({ steady: 0.5, crop: { l: 0.1, t: 0.2, r: 0.3, b: 0.1 }, flipX: true, rotation: 8, scale: 0.8 })] });
  add('steady with effects', { clips: [clip({ steady: 0.5, color: { exposure: 0.2 }, look: { id: 'teal', amount: 0.7 }, effects: [{ id: 'e', type: 'vignette', p: {} }] })] });
  add('steady backdrop', { clips: [clip({ mediaId: 'm2', steady: 0.5, backdrop: { kind: 'blur', amount: 0.6 } })] });
  add('crop flip', { clips: [clip({ crop: { l: 0.1, t: 0.2, r: 0.3, b: 0.1 }, flipX: true, scale: 0.8 })] });
  for (const kind of ['rect', 'ellipse', 'linear', 'mirror', 'heart', 'star'] as const) {
    add(`mask ${kind}`, { clips: [clip({ mediaId: 'm2' })], overlays: [clip({ id: 'o1', mask: { shape: kind, x: 0.5, y: 0.5, w: 0.7, h: 0.6, rotation: 15, feather: 0.04, radius: 0.05 } })] });
  }
  add('chroma', { clips: [clip({ mediaId: 'm2' })], overlays: [clip({ id: 'o1', chroma: { color: '#14c83c', similarity: 0.3, smoothness: 0.15, spill: 0.5 } })] });
  add('alpha image', { clips: [clip()], overlays: [clip({ id: 'o1', mediaId: 'm3', scale: 0.7, x: 0.4 })] });
  add('grade', { clips: [clip({ color: { exposure: 0.2, contrast: 0.3, temperature: 0.3, tint: -0.2, saturation: 0.4, shadows: 0.4, highlights: -0.4, whites: 0.2, blacks: -0.3, vibrance: 0.3, hue: 0.1, fade: 0.2, sharpen: 0.4, lift: [0.1, 0, -0.1], gamma: [0, 0.1, 0], gain: [0, 0, 0.2] } })] });
  add('curves', { clips: [clip({ color: { curves: { m: [[0, 0], [0.3, 0.2], [0.7, 0.85], [1, 1]], r: [[0, 0.1], [1, 0.9]] } } })] });
  for (const mode of BLEND_MODES.slice(1)) add(`blend ${mode}`, { clips: [clip()], overlays: [clip({ id: 'o1', mediaId: 'm2', fit: 'fill', blend: mode, opacity: 0.8 })] });
  for (const look of LOOKS) add(`look ${look.id}`, { clips: [clip({ look: { id: look.id, amount: 1 } })] });
  for (const e of EFFECTS) add(`fx ${e.id}`, { clips: [clip({ effects: [{ id: 'e', type: e.id, p: defaultParams(e.id) as Record<string, number> }] })] });
  for (const t of TRANSITIONS) add(`tr ${t.id}`, { clips: [clip({ out: 1.5 }), clip({ id: 'c2', mediaId: 'm2', fit: 'fill', start: 1.5, out: 3, transition: { type: t.id, duration: 1 } })] }, 41);
  add('adjust region', { clips: [clip()], adjustments: [{ id: 'j', start: 0, end: 4, effects: [{ id: 'e', type: 'blur', p: { amount: 0.5 } }], color: { saturation: -1 }, region: { shape: 'ellipse', x: 0.4, y: 0.5, w: 0.6, h: 0.5, feather: 0.05 } }] });
  add('title', { clips: [clip()], titles: [title()] });
  add('title styled', { titles: [title({ text: 'Big News\nToday', font: 'Anton', gradient: { from: '#ffd166', to: '#ff4d6d', angle: 90 }, stroke: { color: '#000000', width: 0.06 }, shadow: { color: '#000000', x: 0.05, y: 0.08, blur: 0.1, opacity: 0.7 }, rotation: -6 })], background: '#336699' });
  add('title box', { clips: [clip()], titles: [title({ box: { color: '#101010', opacity: 0.8, padX: 0.4, padY: 0.2, radius: 0.2 }, glow: { color: '#ff44aa', size: 0.2 } })] });
  for (const id of Object.keys(ENTRANCES)) {
    add(`anim ${id}`, { clips: [clip({ mediaId: 'm2', fit: 'fill' })], titles: [title({ anim: { in: { type: id, duration: 1.2, by: 'char' } } })] }, 14);
  }
  add('clip anim', { clips: [clip()], overlays: [clip({ id: 'o1', mediaId: 'm3', anim: { in: { type: 'blur', duration: 1 }, loop: { type: 'wobble', duration: 1, amount: 1 } } })] }, 12);
  for (const s of SHAPES) add(`shape ${s.kind}`, { clips: [clip()], shapes: [shape({ ...s, id: 's1', stroke: s.stroke ?? { color: '#ffffff', width: 0.008 }, shadow: { size: 0.03, opacity: 0.5 } })] });
  for (const mode of ['none', 'color', 'box', 'pop', 'reveal'] as const) {
    add(`caption ${mode}`, { clips: [clip()], captions: { cues: [{ id: 'q', start: 0, end: 3, text: 'this is how captions look' }], style: { x: 0.5, y: 0.82, size: 0.075, color: '#ffffff', font: 'Montserrat', weight: 800, stroke: { color: '#000000', width: 0.06 }, highlight: { mode, color: '#ffb224' } } } });
  }
  add('scripts', { titles: [title({ text: 'こんにちは 안녕 你好\nمرحبا שלום 🎉🚀', size: 0.12 })] });
  const tied = (name: string, extra: Partial<Project>, frame = 12) => add(`follow ${name}`, { things: THINGS, ...extra }, frame);
  tied('title', { clips: [clip()], titles: [title({ y: 0.2, follow: follow({ grow: undefined, turn: undefined }) })] });
  tied('title that grows', { clips: [clip({ steady: 0.5, scale: 0.9 })], titles: [title({ y: 0.25, stroke: { color: '#000000', width: 0.06 }, follow: follow() })] }, 60);
  tied('shape', { clips: [clip({ flipX: true })], shapes: [shape({ kind: 'arrow', x: 0.3, w: 0.2, h: 0.12, follow: follow() })] }, 30);
  tied('clip on top', { clips: [clip()], overlays: [clip({ id: 'o1', mediaId: 'm3', scale: 0.4, follow: follow({ turn: undefined }) })] });
  tied('adjustment', { clips: [clip({ rotation: 10 })], adjustments: [{ id: 'j', start: 0, end: 4, color: { exposure: 0.6, saturation: -1 }, region: { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.6, h: 0.6, feather: 0.05 }, follow: follow() }] });
  tied('hidden', { clips: [clip({ steady: 0.5, crop: { l: 0.1, t: 0.05, r: 0.05, b: 0.1 }, flipX: true, effects: [{ id: 'e', type: 'pixelate', p: { amount: 0.5 }, area: { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.6, h: 0.6, feather: 0.02 }, follow: follow() }, { id: 'e2', type: 'blur', p: { amount: 0.5 }, area: { shape: 'rect', x: 0.1, y: 0.2, w: 0.3, h: 0.4, invert: true } }] })] });
  tied('camera', { width: 1080, height: 1920, clips: [clip({ crop: { l: 0.34, t: 0, r: 0.34, b: 0 }, hold: { thing: 'spot', calm: 0.2 } })] }, 15);
  tied('camera with more', { clips: [clip({ steady: 0.5, flipX: true, crop: { l: 0.25, t: 0.25, r: 0.25, b: 0.25 }, hold: { thing: 'spot', x: 0.4, y: 0.6 }, effects: [{ id: 'e', type: 'pixelate', p: { amount: 0.4 }, area: { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.7, h: 0.7 }, follow: follow({ at: [0.4, 0.6, 1, 0] }) }] })], titles: [title({ y: 0.2, follow: follow({ grow: undefined }) })] }, 24);
  tied('camera in a transition', { clips: [clip({ out: 1.5, crop: { l: 0.2, t: 0.2, r: 0.2, b: 0.2 }, hold: { thing: 'spot' } }), clip({ id: 'c2', in: 1.5, out: 3, start: 1.5, crop: { l: 0.25, t: 0.25, r: 0.25, b: 0.25 }, hold: { thing: 'spot', calm: 0 }, transition: { type: 'pushLeft', duration: 1 } })] }, 41);
  const zoom = (extra: Partial<Adjustment> = {}): Adjustment => ({ id: 'z1', start: 0, end: 4, lane: 9, fadeIn: 0.7, fadeOut: 0.7, zoom: { x: 0.35, y: 0.6, by: 2.5 }, ...extra });
  add('zoom', { clips: [clip()], adjustments: [zoom()] });
  add('zoom on its way', { clips: [clip()], adjustments: [zoom()] }, 9);
  add('zoom over everything', {
    clips: [clip({ mediaId: 'm2', backdrop: { kind: 'blur', amount: 0.6 }, effects: [{ id: 'e', type: 'vignette', p: defaultParams('vignette') as Record<string, number> }] })],
    overlays: [clip({ id: 'o1', mediaId: 'm3', scale: 0.4, x: 0.4, y: 0.7, lane: 1, border: { width: 0.01, color: '#ffffff' }, shadow: { size: 0.05, opacity: 0.6 } })],
    shapes: [shape({ x: 0.3, y: 0.5, w: 0.2, h: 0.12, lane: 2, radius: 0.03, stroke: { color: '#000000', width: 0.01 }, shadow: { size: 0.03, opacity: 0.5 } })],
    titles: [title({ x: 0.35, y: 0.6, size: 0.08, lane: 3, stroke: { color: '#000000', width: 0.06 }, glow: { color: '#ff44aa', size: 0.2 } }), title({ id: 't2', text: 'Stays', y: 0.9, size: 0.1, lane: 12 })],
    adjustments: [{ id: 'j', start: 0, end: 4, lane: 4, effects: [{ id: 'e', type: 'pixelate', p: { amount: 0.4 } }], region: { shape: 'ellipse', x: 0.42, y: 0.72, w: 0.2, h: 0.2, feather: 0.02 } }, zoom()],
  });
  add('zoom to zoom', { clips: [clip()], adjustments: [zoom({ end: 1.2 }), zoom({ id: 'z2', start: 1.2, zoom: { x: 0.7, y: 0.4, by: 4, move: 'quick' } })] }, 44);
  add('zoom in a transition', { clips: [clip({ out: 1.5 }), clip({ id: 'c2', mediaId: 'm2', fit: 'fill', start: 1.5, out: 3, transition: { type: 'dissolve', duration: 1 } })], adjustments: [zoom({ end: 1.5, fadeOut: 0 })] }, 41);
  tied('zoom', { clips: [clip()], adjustments: [zoom({ follow: follow(), zoom: { x: 0.5, y: 0.5, by: 2, calm: 0.2 } })] }, 40);
  add('keyframes', { clips: [clip({ keys: { scale: [{ t: 0, v: 0.5 }, { t: 2, v: 1.4 }], rotation: [{ t: 0, v: 0 }, { t: 2, v: 45 }] } })] }, 30);
  return list;
}
