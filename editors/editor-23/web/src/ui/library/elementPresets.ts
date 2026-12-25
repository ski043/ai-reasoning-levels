import type { Shape } from '../../../../shared/types.ts';

export interface ShapePreset {
  name: string;
  shape: Partial<Shape>;
}

const pop = { type: 'pop', duration: 0.35 } as const;
const fade = { type: 'fade', duration: 0.25 } as const;

// w and h are parts of the picture's width and height; squares need w = h * 9/16 on 16:9
export const SHAPES: ShapePreset[] = [
  { name: 'Rectangle', shape: { type: 'rect', w: 0.3, h: 0.3, fill: '#ff6a4d', radius: 0 } },
  { name: 'Rounded', shape: { type: 'rect', w: 0.3, h: 0.22, fill: '#ffffff', radius: 0.18 } },
  { name: 'Circle', shape: { type: 'ellipse', w: 0.18, h: 0.32, fill: '#38bdf8' } },
  { name: 'Triangle', shape: { type: 'triangle', w: 0.18, h: 0.28, fill: '#3ecf8e' } },
  { name: 'Star', shape: { type: 'star', w: 0.18, h: 0.32, fill: '#ffd83d', animIn: pop } },
  { name: 'Arrow', shape: { type: 'arrow', w: 0.24, h: 0.14, fill: '#ffffff' } },
  { name: 'Line', shape: { type: 'line', w: 0.4, h: 0.02, fill: null, stroke: '#ffffff', strokeWidth: 0.008 } },
  { name: 'Divider', shape: { type: 'rect', w: 0.5, h: 0.008, fill: '#ff6a4d', radius: 0.5 } },
];

export const ANNOTATIONS: ShapePreset[] = [
  { name: 'Circle it', shape: { type: 'ellipse', w: 0.2, h: 0.3, fill: null, stroke: '#ff3b5c', strokeWidth: 0.012, animIn: pop, animOut: fade } },
  { name: 'Box it', shape: { type: 'rect', w: 0.3, h: 0.25, fill: null, stroke: '#ffd83d', strokeWidth: 0.012, radius: 0.08, animIn: pop, animOut: fade } },
  { name: 'Red arrow', shape: { type: 'arrow', w: 0.2, h: 0.13, fill: '#ff3b5c', stroke: '#ffffff', strokeWidth: 0.006, animIn: { type: 'slideRight', duration: 0.35 }, animOut: fade } },
  { name: 'Highlighter', shape: { type: 'rect', w: 0.34, h: 0.075, fill: '#ffef5e66', radius: 0.1, animIn: { type: 'wipe', duration: 0.6 }, animOut: fade } },
  { name: 'Underline', shape: { type: 'rect', w: 0.3, h: 0.014, fill: '#ffd83d', radius: 0.5, animIn: { type: 'wipe', duration: 0.5 }, animOut: fade } },
  { name: 'Dim screen', shape: { type: 'rect', x: 0.5, y: 0.5, w: 1, h: 1, fill: '#000000a6', animIn: { type: 'fade', duration: 0.4 }, animOut: fade } },
  { name: 'Letterbox bar', shape: { type: 'rect', x: 0.5, y: 0.94, w: 1, h: 0.12, fill: '#000000' } },
  { name: 'Card', shape: { type: 'rect', w: 0.5, h: 0.4, fill: '#10131ae6', stroke: '#ffffff33', strokeWidth: 0.003, radius: 0.08, animIn: { type: 'rise', duration: 0.4 }, animOut: fade } },
];

/** a progress element fills up over its length */
export const PROGRESS: ShapePreset[] = [
  { name: 'Bottom bar', shape: { type: 'progress', x: 0.5, y: 0.975, w: 0.96, h: 0.014, fill: '#ff6a4d', stroke: '#ffffff40', radius: 0.5 } },
  { name: 'Top bar', shape: { type: 'progress', x: 0.5, y: 0.006, w: 1, h: 0.012, fill: '#ffd83d', stroke: '#00000000', radius: 0 } },
  { name: 'Loading', shape: { type: 'progress', x: 0.5, y: 0.6, w: 0.4, h: 0.04, fill: '#ffffff', stroke: '#ffffff33', radius: 0.5 } },
];

export const STICKERS = [
  '🔥', '✨', '🎉', '💯', '❤️', '👍', '👀', '😂', '😮', '🤯', '🥳', '😎', '🙌', '👇', '👉', '👆',
  '⭐', '⚡', '💡', '🚀', '🎯', '✅', '❌', '⚠️', '❓', '❗', '💬', '🔔', '📌', '🎵', '🎬', '📷',
  '💰', '📈', '🏆', '🎁', '☕', '🌍', '🌈', '☀️', '🌙', '❄️', '🍕', '🐶', '🐱', '🤖', '👑', '💪',
];

export const SOLIDS = ['#000000', '#ffffff', '#10131a', '#1f2a44', '#ff6a4d', '#e5173f', '#ffd83d', '#3ecf8e', '#2563eb', '#7c3aed', '#00b140', '#f4ede4'];

export const GRADIENTS: { name: string; color: string; color2: string; angle: number }[] = [
  { name: 'Sunset', color: '#ff7e5f', color2: '#feb47b', angle: 120 },
  { name: 'Dusk', color: '#41295a', color2: '#2f0743', angle: 90 },
  { name: 'Ocean', color: '#2193b0', color2: '#6dd5ed', angle: 135 },
  { name: 'Aurora', color: '#0f2027', color2: '#2c9a74', angle: 60 },
  { name: 'Candy', color: '#ff6fb5', color2: '#7c5cff', angle: 30 },
  { name: 'Midnight', color: '#0f172a', color2: '#1e3a8a', angle: 150 },
  { name: 'Ember', color: '#200122', color2: '#c0392b', angle: 45 },
  { name: 'Paper', color: '#f7f3ea', color2: '#d9d0c0', angle: 110 },
];
