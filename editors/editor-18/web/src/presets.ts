import type { ColorSettings, Title, TransitionType } from '../../shared/types.ts';

export const TITLE_PRESETS: { name: string; preset: Partial<Title> }[] = [
  { name: 'Simple', preset: { text: 'Your title', font: 'Inter', weight: 800, size: 0.1, color: '#ffffff', x: 0.5, y: 0.5, shadow: { color: 'rgba(0,0,0,0.6)', blur: 0.18, x: 0, y: 0.04 }, animIn: 'fade', animOut: 'fade' } },
  { name: 'Big impact', preset: { text: 'BIG NEWS', font: 'Anton', weight: 400, size: 0.22, color: '#ffffff', x: 0.5, y: 0.5, uppercase: true, strokeColor: '#000000', strokeWidth: 0.08, animIn: 'pop' } },
  { name: 'Creator', preset: { text: 'WAIT FOR IT', font: 'Montserrat', weight: 900, size: 0.12, color: '#ffd02e', x: 0.5, y: 0.72, uppercase: true, strokeColor: '#000000', strokeWidth: 0.2, animIn: 'pop' } },
  { name: 'Lower third', preset: { text: 'Alex Morgan\nFilmmaker', font: 'Inter', weight: 800, size: 0.055, color: '#ffffff', x: 0.2, y: 0.83, align: 'left', bg: { color: '#111318', opacity: 0.85, pad: 0.35, radius: 0.18 }, animIn: 'slide-right', animOut: 'slide-left' } },
  { name: 'Label', preset: { text: 'Step 1', font: 'Poppins', weight: 600, size: 0.065, color: '#111318', x: 0.5, y: 0.14, bg: { color: '#ffffff', opacity: 1, pad: 0.3, radius: 0.6 }, animIn: 'slide-down', animOut: 'fade' } },
  { name: 'Elegant', preset: { text: 'A quiet morning', font: 'Playfair Display', weight: 700, italic: true, size: 0.1, color: '#fff6e6', x: 0.5, y: 0.5, shadow: { color: 'rgba(0,0,0,0.55)', blur: 0.3, x: 0, y: 0.03 }, animIn: 'blur', animOut: 'fade', animDur: 0.8 } },
  { name: 'Comic', preset: { text: 'BOOM!', font: 'Bangers', weight: 400, size: 0.2, color: '#ff5a36', x: 0.5, y: 0.4, rotation: -6, strokeColor: '#ffffff', strokeWidth: 0.14, shadow: { color: '#000000', blur: 0, x: 0.07, y: 0.07 }, animIn: 'zoom' } },
  { name: 'Handwritten', preset: { text: 'so good', font: 'Permanent Marker', weight: 400, size: 0.11, color: '#ffffff', x: 0.68, y: 0.3, rotation: -8, shadow: { color: 'rgba(0,0,0,0.6)', blur: 0.1, x: 0.02, y: 0.03 }, animIn: 'typewriter' } },
  { name: 'Typewriter', preset: { text: '> loading story...', font: 'JetBrains Mono', weight: 700, size: 0.065, color: '#2ee6a6', x: 0.5, y: 0.5, bg: { color: '#0a0f0c', opacity: 0.8, pad: 0.35, radius: 0.15 }, animIn: 'typewriter' } },
  { name: 'Headline', preset: { text: 'CHAPTER ONE', font: 'Bebas Neue', weight: 400, size: 0.17, color: '#ffffff', x: 0.5, y: 0.5, letterSpacing: 0.08, animIn: 'slide-up', animOut: 'fade' } },
  { name: 'Subscribe', preset: { text: 'SUBSCRIBE  ▶', font: 'Poppins', weight: 800, size: 0.06, color: '#ffffff', x: 0.82, y: 0.88, bg: { color: '#e62117', opacity: 1, pad: 0.35, radius: 0.3 }, animIn: 'pop', animOut: 'fade' } },
  { name: 'Sticker', preset: { text: '🔥', font: 'Inter', size: 0.2, color: '#ffffff', x: 0.75, y: 0.3, animIn: 'pop' } },
];
export const STICKERS = ['🔥', '😂', '😮', '❤️', '👍', '👀', '💯', '✨', '🎉', '⚠️', '✅', '❌', '👉', '👇', '💡', '🚀'];

export const TRANSITIONS: [TransitionType, string][] = [
  ['dissolve', 'Cross dissolve'], ['fade-black', 'Dip to black'], ['fade-white', 'Flash white'], ['wipe-left', 'Wipe left'],
  ['wipe-right', 'Wipe right'], ['wipe-up', 'Wipe up'], ['slide-left', 'Slide in'], ['slide-up', 'Slide up'],
  ['push-left', 'Push'], ['zoom', 'Zoom through'], ['circle', 'Circle open'], ['blur', 'Blur blend'],
];

export const LOOKS: { name: string; color: ColorSettings }[] = [
  { name: 'Original', color: {} },
  { name: 'Punchy', color: { contrast: 0.18, saturation: 0.25 } },
  { name: 'Warm', color: { temperature: 0.45, saturation: 0.08, contrast: 0.05 } },
  { name: 'Cool', color: { temperature: -0.45, contrast: 0.06 } },
  { name: 'Golden hour', color: { temperature: 0.6, tint: 0.15, brightness: 0.04, contrast: 0.08, fade: 0.12 } },
  { name: 'Teal night', color: { temperature: -0.35, tint: -0.3, contrast: 0.15, brightness: -0.06, vignette: 0.35 } },
  { name: 'Cinema', color: { contrast: 0.2, saturation: -0.12, temperature: 0.1, vignette: 0.45 } },
  { name: 'Film fade', color: { fade: 0.45, saturation: -0.15, temperature: 0.18 } },
  { name: 'Vivid', color: { saturation: 0.55, contrast: 0.1, brightness: 0.02 } },
  { name: 'Soft', color: { contrast: -0.15, brightness: 0.08, saturation: -0.05 } },
  { name: 'Black & white', color: { mono: 1, contrast: 0.12 } },
  { name: 'Noir', color: { mono: 1, contrast: 0.45, brightness: -0.04, vignette: 0.6 } },
  { name: 'Sepia', color: { sepia: 0.9, fade: 0.15, vignette: 0.25 } },
];
