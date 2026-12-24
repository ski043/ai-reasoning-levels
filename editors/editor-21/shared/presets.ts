// Ready-made titles, caption styles and canvas formats.

import type { CaptionStyle, Title } from './model.ts';

export type TitlePreset = Omit<Title, 'id' | 'start' | 'end'>;

export const TITLE_PRESETS: { id: string; name: string; seconds: number; title: TitlePreset }[] = [
  { id: 'plain', name: 'Title', seconds: 3, title: { text: 'Your title', x: 0.5, y: 0.5, size: 0.11, color: '#ffffff', font: 'inter', weight: 700, shadow: { color: 'rgba(0,0,0,0.45)', blur: 0.18, x: 0, y: 0.05 }, animIn: 'fade', animOut: 'fade' } },
  { id: 'impact', name: 'Big hit', seconds: 2.5, title: { text: 'WAIT FOR IT', x: 0.5, y: 0.5, size: 0.19, color: '#ffffff', font: 'anton', weight: 400, uppercase: true, stroke: { color: '#111111', width: 0.09 }, animIn: 'pop', animDuration: 0.35 } },
  { id: 'lower', name: 'Lower third', seconds: 4, title: { text: 'Name Surname\nWhat they do', x: 0.24, y: 0.82, size: 0.052, color: '#ffffff', font: 'inter', weight: 700, align: 'left', background: { color: '#141518', opacity: 0.86, padding: 0.45, radius: 0.18 }, animIn: 'slide-right', animOut: 'fade' } },
  { id: 'tag', name: 'Highlight tag', seconds: 3, title: { text: 'NEW', x: 0.5, y: 0.2, size: 0.08, color: '#16130f', font: 'montserrat', weight: 900, background: { color: '#ffd23f', opacity: 1, padding: 0.32, radius: 0.14 }, rotation: -4, animIn: 'pop' } },
  { id: 'subtitle', name: 'Subtitle line', seconds: 3, title: { text: 'Say something here', x: 0.5, y: 0.86, size: 0.055, color: '#ffffff', font: 'poppins', weight: 700, stroke: { color: '#000000', width: 0.11 } } },
  { id: 'marker', name: 'Marker note', seconds: 3, title: { text: 'look at this!', x: 0.62, y: 0.3, size: 0.09, color: '#ff6b57', font: 'permanent-marker', weight: 400, rotation: -7, stroke: { color: '#ffffff', width: 0.1 }, animIn: 'wipe', animDuration: 0.6 } },
  { id: 'type', name: 'Typewriter', seconds: 4, title: { text: '> starting the experiment_', x: 0.5, y: 0.5, size: 0.065, color: '#7dffa8', font: 'jetbrains-mono', weight: 700, animIn: 'typewriter', background: { color: '#0b0d0c', opacity: 0.82, padding: 0.5, radius: 0.2 } } },
  { id: 'elegant', name: 'Elegant', seconds: 4, title: { text: 'A quiet morning', x: 0.5, y: 0.5, size: 0.1, color: '#fbf5ea', font: 'playfair-display', weight: 400, italic: true, letterSpacing: 0.02, shadow: { color: 'rgba(0,0,0,0.5)', blur: 0.3, x: 0, y: 0.04 }, animIn: 'blur', animOut: 'blur', animDuration: 0.9 } },
  { id: 'comic', name: 'Comic', seconds: 2.5, title: { text: 'BOOM!', x: 0.5, y: 0.45, size: 0.2, color: '#ffd23f', font: 'bangers', weight: 400, stroke: { color: '#1a1030', width: 0.1 }, shadow: { color: '#1a1030', blur: 0, x: 0.08, y: 0.08 }, rotation: -6, animIn: 'zoom', animDuration: 0.25 } },
  { id: 'kinetic', name: 'Word by word', seconds: 3, title: { text: 'one word at a time', x: 0.5, y: 0.5, size: 0.12, color: '#ffffff', font: 'montserrat', weight: 900, uppercase: true, maxWidth: 0.7, stroke: { color: '#000000', width: 0.08 }, animIn: 'words', animDuration: 1.6 } },
  { id: 'chapter', name: 'Chapter card', seconds: 3, title: { text: 'PART ONE\nTHE BEGINNING', x: 0.5, y: 0.5, size: 0.085, color: '#ffffff', font: 'space-grotesk', weight: 700, letterSpacing: 0.12, lineHeight: 1.5, animIn: 'rise', animOut: 'fade' } },
  { id: 'subscribe', name: 'Subscribe', seconds: 3, title: { text: '▶  SUBSCRIBE', x: 0.82, y: 0.9, size: 0.05, color: '#ffffff', font: 'inter', weight: 900, background: { color: '#e5322d', opacity: 1, padding: 0.55, radius: 0.3 }, animIn: 'rise', animOut: 'drop' } },
];

export const CAPTION_STYLES: { id: string; name: string; style: CaptionStyle }[] = [
  { id: 'clean', name: 'Clean', style: { size: 0.052, color: '#ffffff', y: 0.87, font: 'inter', weight: 700, mode: 'block', stroke: { color: '#000000', width: 0.11 } } },
  { id: 'boxed', name: 'Boxed', style: { size: 0.046, color: '#ffffff', y: 0.86, font: 'inter', weight: 700, mode: 'block', background: { color: '#000000', opacity: 0.72, padding: 0.35, radius: 0.18, perLine: true } } },
  { id: 'karaoke', name: 'Karaoke', style: { size: 0.07, color: '#ffffff', y: 0.74, font: 'montserrat', weight: 900, mode: 'karaoke', highlight: '#ffd23f', uppercase: true, maxWidth: 0.72, stroke: { color: '#000000', width: 0.12 } } },
  { id: 'punch', name: 'One word', style: { size: 0.11, color: '#ffffff', y: 0.68, font: 'anton', weight: 400, mode: 'word', uppercase: true, stroke: { color: '#111111', width: 0.1 } } },
  { id: 'soft', name: 'Soft', style: { size: 0.05, color: '#16130f', y: 0.86, font: 'poppins', weight: 700, mode: 'karaoke', highlight: '#d9480f', background: { color: '#ffffff', opacity: 0.94, padding: 0.4, radius: 0.35 } } },
];

export const FORMATS = [
  { id: '16:9', name: 'YouTube 16:9', width: 1920, height: 1080 },
  { id: '4k', name: '4K 16:9', width: 3840, height: 2160 },
  { id: '720', name: 'HD 720p', width: 1280, height: 720 },
  { id: '9:16', name: 'Shorts 9:16', width: 1080, height: 1920 },
  { id: '1:1', name: 'Square 1:1', width: 1080, height: 1080 },
  { id: '4:5', name: 'Portrait 4:5', width: 1080, height: 1350 },
  { id: '21:9', name: 'Cinema 21:9', width: 2560, height: 1080 },
];

export const FRAME_RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];

export const STICKERS = ['👍', '🔥', '😂', '😮', '❤️', '✨', '🎉', '👉', '👆', '👇', '❓', '❗', '✅', '❌', '💡', '🚀', '⭐', '💯', '👀', '🤔', '😎', '🥳', '📌', '🔔'];
