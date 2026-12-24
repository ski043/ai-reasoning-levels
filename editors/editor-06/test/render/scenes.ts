// Scenes that together use every feature of the compositor. Drawn in Chrome and in Node and compared.
import type { Clip, Overlay, Project, Title } from '@shared/types';
import type { MediaLookup } from '@shared/timing';
import { BLEND_MODES, EFFECTS, LOOKS, MASKS, PICTURE_ANIMS, SHAPES, TEXT_ANIMS, TITLE_PRESETS, TRANSITIONS } from '@shared/render/index';
import { MEDIA } from './pictures';

export interface Scene { name: string; group: string; project: Project; frame: number }

export const media: MediaLookup = (id) => {
  const m = MEDIA[id];
  return m && { id, type: m.type, width: m.width, height: m.height, duration: m.type === 'video' ? 60 : null, fps: m.type === 'video' ? 30 : null, hasAudio: false };
};

const clip = (mediaId: string, extra: Partial<Clip> = {}): Clip => ({ id: `c-${mediaId}`, mediaId, start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });
const over = (extra: Partial<Overlay>): Overlay => ({ id: 'o1', kind: 'media', track: 1, start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });
const title = (text: string, extra: Partial<Title> = {}): Title => ({ id: 't1', text, start: 0, end: 4, x: 0.5, y: 0.5, size: 0.12, color: '#ffffff', ...extra });
const project = (p: Partial<Project>): Project => ({ id: 'p', version: 1, name: 'Test', width: 1920, height: 1080, fps: 30, clips: [clip('photo')], audio: [], titles: [], ...p });

const list: Scene[] = [];
const add = (group: string, name: string, p: Partial<Project>, frame = 45) => list.push({ group, name: `${group}/${name}`, project: project(p), frame });

add('base', 'plain clip', {});
add('base', 'portrait clip', { clips: [clip('portrait')] });
add('base', 'gap', { clips: [clip('photo', { start: 2 })] }, 10);
add('base', 'fade in', { clips: [clip('photo', { fadeIn: 1 })] }, 9);
add('base', 'title', { titles: [title('HELLO')] });
add('base', 'title on black', { clips: [], titles: [title('Hello world', { y: 0.8, size: 0.1 })] });

const boxed = { scale: 0.6, x: 0.55, y: 0.45 };
const clips: [string, Partial<Clip>][] = [
  ['crop', { crop: { l: 0.2, t: 0.1, r: 0.3, b: 0.2 } }], ['cover', { fit: 'cover' }], ['stretch', { fit: 'stretch' }],
  ['moved', { x: 0.3, y: 0.4, scale: 0.5, rotation: 12 }], ['flip', { flipX: true, flipY: true }], ['opacity', { opacity: 0.4 }],
  ['radius', { ...boxed, radius: 0.12 }], ['border', { ...boxed, border: { width: 0.012, color: '#ffd23f' }, radius: 0.1 }],
  ['shadow', { ...boxed, shadow: { blur: 0.08, x: 0.02, y: 0.03, color: '#ffffff', opacity: 0.7 } }],
  ['backdrop blur', { scale: 1, backdrop: { type: 'blur', amount: 0.6 } }], ['backdrop colour', { backdrop: { type: 'color', color: '#28536b' } }],
  ['backdrop of a cropped, flipped clip', { crop: { l: 0, t: 0.3, r: 0, b: 0.2 }, flipX: true, backdrop: { type: 'blur', amount: 0.3 } }],
  ['backdrop fade', { backdrop: { type: 'blur', amount: 0.3 }, fadeIn: 3 }],
  ['colour', { color: { exposure: 20, contrast: 30, highlights: -40, shadows: 30, temperature: 25, saturation: 20 } }],
  ['wheels', { color: { lift: [-0.1, 0, 0.2], gamma: [0.1, 0, -0.1], gain: [0.2, 0, -0.2], hue: 12, vibrance: 40, fade: 20 } }],
  ['blur keyframes', { keyframes: { blur: [{ t: 0, v: 0 }, { t: 3, v: 0.8 }] } }],
  ['move keyframes', { keyframes: { x: [{ t: 0, v: 0.2 }, { t: 3, v: 0.8, ease: 'easeInOut' }], scale: [{ t: 0, v: 0.4 }, { t: 2, v: 0.9 }], rotation: [{ t: 0, v: -20 }, { t: 3, v: 20 }] } }],
];
for (const [name, extra] of clips) add('clip', name, { clips: [clip(name.startsWith('backdrop') || name === 'cover' || name === 'stretch' ? 'portrait' : 'photo', extra)] });

for (const m of MASKS) {
  add('mask', m.id, { clips: [clip('photo', { mask: m.mask })] });
  add('mask', `${m.id} soft`, { clips: [clip('photo', { mask: { ...m.mask, feather: 0.4, rotation: 20 } })] });
  add('mask', `${m.id} soft with border`, { clips: [clip('night')], overlays: [over({ mediaId: 'photo', scale: 0.8, mask: { ...m.mask, feather: 0.15 }, border: { width: 0.01, color: '#ffffff' }, shadow: { blur: 0.06, x: 0, y: 0.02, color: '#000000', opacity: 0.7 } })] });
  add('mask', `${m.id} inverted`, { clips: [clip('photo', { mask: { ...m.mask, feather: 0, invert: true }, scale: 0.8 })] });
}
for (const feather of [0, 0.3, 1]) add('mask', `hole with border, soft ${feather}`, { clips: [clip('night')], overlays: [over({ mediaId: 'photo', scale: 0.8, mask: { ...MASKS[0].mask, w: 0.4, h: 0.6, feather, invert: true }, border: { width: 0.01, color: '#ffffff' } })] });
add('mask', 'very soft with border', { clips: [clip('night')], overlays: [over({ mediaId: 'photo', scale: 0.8, mask: { ...MASKS[0].mask, feather: 0.8 }, border: { width: 0.01, color: '#ffffff' } })] });
add('mask', 'border and shadow', { clips: [clip('night')], overlays: [over({ mediaId: 'photo', scale: 0.7, mask: MASKS[3].mask, border: { width: 0.012, color: '#ffffff' }, shadow: { blur: 0.06, x: 0, y: 0.02, color: '#000000', opacity: 0.8 }, opacity: 0.9 })] });

for (const b of BLEND_MODES) add('blend', b.id, { overlays: [over({ mediaId: 'night', scale: 0.8, blend: b.id })] });

add('clip', 'tone curves', { clips: [clip('photo', { color: { curves: { rgb: [[0, 0.04], [0.25, 0.16], [0.7, 0.8], [1, 0.97]], r: [[0, 0], [0.5, 0.56], [1, 1]], b: [[0, 0.1], [1, 0.88]] } } })] });
const key = { color: '#2ea84a', similarity: 0.3, smoothness: 0.12, spill: 0.6 };
add('overlay', 'chroma key', { overlays: [over({ mediaId: 'green', chroma: key })] });
add('overlay', 'chroma key with look and shadow', { overlays: [over({ mediaId: 'green', chroma: key, look: { id: 'golden-400', amount: 1 }, scale: 0.8, shadow: { blur: 0.05, x: 0.02, y: 0.02, color: '#000000', opacity: 0.7 } })] });
add('overlay', 'chroma key, dark corner picked', { overlays: [over({ mediaId: 'green', chroma: { ...key, color: '#14441f' } })] });
for (const edge of [0.1, 0.5, 1]) add('overlay', `chroma key, edge ${edge}`, { overlays: [over({ mediaId: 'green', chroma: { ...key, edge }, look: { id: 'golden-400', amount: 1 } })] });
add('overlay', 'logo', { overlays: [over({ mediaId: 'logo', scale: 0.4, x: 0.8, y: 0.25, rotation: 8, shadow: { blur: 0.03, x: 0.01, y: 0.01, color: '#000000', opacity: 0.8 } })] });
add('overlay', 'logo sticker', { overlays: [over({ mediaId: 'logo', scale: 0.5, effects: [{ id: 'e', type: 'outline', params: { width: 14 } }] })] });
add('overlay', 'hidden blur', { overlays: [over({ kind: 'blur', y: 0.4, blur: { style: 'blur', amount: 0.5, shape: 'rect', w: 0.25, h: 0.4 }, rotation: 10 })] });
add('overlay', 'hidden pixels', { overlays: [over({ kind: 'blur', y: 0.4, blur: { style: 'pixelate', amount: 0.3, shape: 'ellipse', w: 0.25, h: 0.45 } })] });
add('overlay', 'adjustment', { overlays: [over({ mediaId: 'logo', scale: 0.4 }), over({ id: 'o2', kind: 'adjust', track: 2, look: { id: 'teal-orange', amount: 1 }, effects: [{ id: 'e', type: 'vignette' }], opacity: 0.8 })] });
add('overlay', 'adjustment with mask', { overlays: [over({ kind: 'adjust', color: { saturation: -100 }, mask: { type: 'ellipse', x: 0.5, y: 0.45, w: 0.4, h: 0.8, rotation: 0, feather: 0.3, invert: true } })] });

for (const s of SHAPES) add('shape', s.id, { clips: [clip('blue')], overlays: [over({ kind: 'shape', shape: s.shape, rotation: s.id === 'star' ? 15 : 0 })] });
add('shape', 'outlined', { overlays: [over({ kind: 'shape', shape: { type: 'bubble', w: 0.6, h: 0.4, fill: '#ffffff', stroke: '#111111', strokeWidth: 0.012, radius: 0.3 }, shadow: { blur: 0.04, x: 0, y: 0.02, color: '#000000', opacity: 0.6 } })] });
add('shape', 'with effects', { overlays: [over({ kind: 'shape', shape: { type: 'star', w: 0.6, h: 0.6, fill: '#ffd23f' }, effects: [{ id: 'e', type: 'glow' }], keyframes: { blur: [{ t: 0, v: 0.1 }] } })] });

for (const l of LOOKS) add('look', l.id, { clips: [clip('photo', { look: { id: l.id, amount: 1 } })] });
for (const e of EFFECTS) add('effect', e.id, { clips: [clip(e.id === 'glow' || e.id === 'soft-focus' ? 'night' : 'photo', { effects: [{ id: 'fx1', type: e.id }] })] });
add('effect', 'stack on a small picture', { clips: [clip('night')], overlays: [over({ mediaId: 'photo', scale: 0.5, rotation: -8, radius: 0.08, effects: [{ id: 'a', type: 'vhs' }, { id: 'b', type: 'vignette' }], border: { width: 0.008, color: '#ffffff' } })] });

for (const t of TRANSITIONS) for (const [i, at] of [0.2, 0.5, 0.8].entries()) {
  add('transition', `${t.id} ${i + 1}`, { clips: [clip('photo'), clip('night', { start: 4, transition: { type: t.id, duration: 1 } })] }, Math.floor(105 + at * 30));
}
add('transition', 'from black', { clips: [clip('photo', { transition: { type: 'wipe', duration: 1 } })] }, 14);
add('transition', 'mixed sizes', { clips: [clip('portrait'), clip('photo', { start: 4, scale: 0.7, transition: { type: 'dissolve', duration: 1 } })] }, 118);

for (const a of PICTURE_ANIMS) {
  const extra: Partial<Overlay> = a.category === 'in' ? { animIn: { type: a.id, duration: 1 } } : a.category === 'out' ? { animOut: { type: a.id, duration: 1 } } : { animLoop: { type: a.id, duration: a.duration } };
  const shape = a.id === 'draw' ? { kind: 'shape' as const, shape: SHAPES.find((s) => s.id === 'curvedArrow')!.shape } : { mediaId: 'photo', scale: 0.5 };
  add('move', `${a.category} ${a.id}`, { clips: [clip('night')], overlays: [over({ ...shape, ...extra })] }, a.category === 'out' ? 108 : a.category === 'in' ? 10 : 70);
}

const sample = 'Make it move\nright now';
for (const a of TEXT_ANIMS) {
  const extra: Partial<Title> = a.category === 'in' ? { animIn: { type: a.id, duration: 1 } } : a.category === 'out' ? { animOut: { type: a.id, duration: 1 } } : { animLoop: { type: a.id, duration: a.duration } };
  add('text move', `${a.category} ${a.id}`, { clips: [clip('blue')], titles: [title(sample, extra)] }, a.category === 'out' ? 106 : a.category === 'in' ? 12 : 41);
}

const shadow = { color: '#000000', opacity: 0.7, blur: 0.2, x: 0.03, y: 0.06 };
const styles: [string, string, Partial<Title>][] = [
  ['multi-line', 'First line\nand a much longer second line\nthree', { size: 0.09 }],
  ['wrap left', 'This sentence is long enough to be wrapped into several lines by the width of its box.', { size: 0.08, width: 0.5, align: 'left', lineHeight: 1.3 }],
  ['wrap right', 'This sentence is long enough to be wrapped into several lines.', { size: 0.08, width: 0.4, align: 'right' }],
  ['spacing', 'W I D E letters', { letterSpacing: 0.18, weight: 300 }], ['tight', 'Tight Letters AVAWA', { letterSpacing: -0.05, weight: 900 }],
  ['uppercase', 'straße und öl', { uppercase: true }], ['italic', 'Real italics', { italic: true }], ['slanted', 'Slanted Oswald', { font: 'oswald', italic: true }],
  ['underline', 'Under the line\nagain', { underline: true }], ['gradient', 'Gradient fill', { gradient: { from: '#ff5f6d', to: '#ffc371', angle: 90 }, weight: 900, size: 0.18 }],
  ['stroke', 'Outside stroke', { stroke: { color: '#000000', width: 0.09 }, weight: 900 }], ['shadow', 'Soft shadow', { shadow }], ['glow', 'Neon glow', { glow: { color: '#ff2bd1', amount: 0.9 } }],
  ['box block', 'In a box\nof two lines', { box: { color: '#111111', opacity: 0.7, padX: 0.4, padY: 0.3, radius: 0.2, mode: 'block' } }],
  ['box lines', 'Each line has\nits own', { box: { color: '#ffd23f', opacity: 1, padX: 0.3, padY: 0.25, radius: 0.1, mode: 'line' }, color: '#111111', lineHeight: 1.5 }],
  ['everything', 'All at once', { rotation: -8, scale: 1.2, opacity: 0.9, stroke: { color: '#5b2be0', width: 0.06 }, shadow, glow: { color: '#5b2be0', amount: 0.5 }, gradient: { from: '#ffffff', to: '#c9b8ff', angle: 90 }, weight: 900 }],
  ['blend', 'Overlay blend', { blend: 'overlay', weight: 900, size: 0.2 }],
  ['emoji', 'Yes 🎉👍🏽 no 🚀', {}], ['chinese', '你好，世界。视频剪辑', {}], ['japanese', 'こんにちは世界、日本語', {}], ['korean', '안녕하세요', {}],
  ['symbols', '✓ Done → ✗ ★ ♥ ● ▶ ☎\n½ ™ № ∞ ≠ ≤ ⌘ ⏎ ⇧ ①', {}], ['symbols in a serif', '✓ 5 × 3 ≈ 15 ➜ ☆', { font: 'playfair-display', weight: 400 }],
  ['arabic', 'مرحبا بالعالم', { font: 'rubik' }], ['hebrew', 'שלום עולם', { font: 'rubik' }], ['cyrillic', 'Привет, мир', {}], ['greek', 'Γειά σου Κόσμε', {}], ['vietnamese', 'Xin chào thế giới', { font: 'oswald' }], ['polish', 'Zażółć gęślą jaźń', { font: 'montserrat' }],
  ['highlight colour', 'Say every single word out loud', { highlight: { mode: 'color', color: '#ffe14d' }, stroke: { color: '#000000', width: 0.06 } }],
  ['highlight box', 'Say every single word out loud', { highlight: { mode: 'box', color: '#7c3aed' } }],
  ['highlight pop', 'Say every single word out loud', { highlight: { mode: 'pop', color: '#38ef7d' }, shadow }],
  ['highlight reveal', 'Say every single word out loud', { highlight: { mode: 'reveal', color: '#ff8a3d' } }],
  ['size keyframes', 'Growing', { keyframes: { size: [{ t: 0, v: 0.05 }, { t: 3, v: 0.25 }], rotation: [{ t: 0, v: 0 }, { t: 3, v: 30 }] } }],
];
for (const [name, text, extra] of styles) add('text', name, { titles: [title(text, extra)] });
for (const p of TITLE_PRESETS) add('preset', p.id, { titles: [title(p.text, p.style)] });

export const SCENES = list;
