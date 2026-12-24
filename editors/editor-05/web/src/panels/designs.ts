import type { Title } from '../../../shared/model/types.ts';
import type { Design } from '../edit/designs.ts';

/** Ready-made titles. Every one is made of normal texts and shapes, so all of it can be changed. */

export interface DesignCard extends Design {
  id: string;
  label: string;
  group: 'Titles' | 'Lower thirds' | 'Call to action' | 'Reactions' | 'Openers & endings';
  /** Moment that is shown on the card, and the seconds that move while the pointer is on it. */
  show: number;
  seconds: number;
}

const text = (item: Partial<Title>, place: { dx?: number; dy?: number; from?: number; length?: number } = {}) => ({ list: 'titles' as const, item, ...place });
const YELLOW = '#ffb224';
const RED = '#f2412e';
const INK = '#141517';
const soft = { color: '#000000', x: 0, y: 0.05, blur: 0.25, opacity: 0.55 };
const MIDDLE = [0.5, 0.5] as const;
const LOWER = [0.07, 0.82] as const;

export const DESIGNS: readonly DesignCard[] = [
  { id: 'clean', label: 'Clean', group: 'Titles', at: MIDDLE, show: 1.5, seconds: 2.4, parts: [text({ text: 'Clean title', size: 0.13, weight: 800, tracking: -0.02, shadow: soft, anim: { in: { type: 'rise', duration: 0.6 }, out: { type: 'fade', duration: 0.4 } } })] },
  { id: 'headline', label: 'Headline', group: 'Titles', at: MIDDLE, show: 1.6, seconds: 2.4, parts: [text({ text: 'Big headline', font: 'Anton', weight: 400, upper: true, size: 0.24, boxWidth: 0.9, leading: 1.08, shadow: soft, anim: { in: { type: 'reveal', duration: 0.8, by: 'word' }, out: { type: 'fade', duration: 0.3 } } })] },
  { id: 'stacked', label: 'Stacked', group: 'Titles', at: MIDDLE, show: 1.6, seconds: 2.4, parts: [text({ text: 'Two lines\nof text', font: 'Bebas Neue', weight: 400, size: 0.24, leading: 0.88, align: 'left', anim: { in: { type: 'reveal', duration: 0.9, by: 'line' }, out: { type: 'fade', duration: 0.3 } } })] },
  { id: 'block', label: 'Block', group: 'Titles', at: MIDDLE, show: 1.4, seconds: 2.2, parts: [text({ text: 'In a block', font: 'Archivo Black', weight: 400, size: 0.13, color: INK, box: { color: YELLOW, opacity: 1, padX: 0.34, padY: 0.12, radius: 0.08 }, anim: { in: { type: 'wipeRight', duration: 0.5 }, out: { type: 'wipeRight', duration: 0.4 } } })] },
  { id: 'marker', label: 'Highlighter', group: 'Titles', at: MIDDLE, show: 1.6, seconds: 2.4, parts: [text({ text: 'Marked words\nline by line', weight: 800, size: 0.115, color: INK, align: 'left', leading: 1.34, box: { color: '#ffe14d', opacity: 1, padX: 0.18, padY: 0, radius: 0.05, perLine: true }, anim: { in: { type: 'wipeRight', duration: 0.7 }, out: { type: 'fade', duration: 0.3 } } })] },
  { id: 'elegant', label: 'Elegant', group: 'Titles', at: MIDDLE, show: 1.8, seconds: 2.6, parts: [text({ text: 'An elegant line', font: 'Playfair Display', weight: 500, italic: true, size: 0.14, shadow: soft, anim: { in: { type: 'blur', duration: 1, by: 'word' }, out: { type: 'blur', duration: 0.6 } } })] },
  { id: 'wide', label: 'Wide', group: 'Titles', at: MIDDLE, show: 1.8, seconds: 2.6, parts: [text({ text: 'Far apart', font: 'Montserrat', weight: 400, upper: true, tracking: 0.42, size: 0.075, shadow: soft, anim: { in: { type: 'spread', duration: 1.2 }, out: { type: 'fade', duration: 0.5 } } })] },
  { id: 'typed', label: 'Typewriter', group: 'Titles', at: MIDDLE, show: 2, seconds: 2.8, parts: [text({ text: 'It all began with a letter.', font: 'Courier Prime', size: 0.082, boxWidth: 0.86, shadow: soft, anim: { in: { type: 'type', duration: 1.6, by: 'char' } } })] },
  { id: 'handmade', label: 'Handwritten', group: 'Titles', at: MIDDLE, show: 1.6, seconds: 2.4, parts: [text({ text: 'Written by hand', font: 'Caveat', weight: 700, size: 0.19, rotation: -4, shadow: soft, anim: { in: { type: 'wipeRight', duration: 1.1 }, out: { type: 'fade', duration: 0.4 } } })] },
  { id: 'neon', label: 'Neon', group: 'Titles', at: MIDDLE, show: 1.4, seconds: 2.4, parts: [text({ text: 'Open late', font: 'Pacifico', weight: 400, size: 0.17, color: '#fff2fb', glow: { color: '#ff3fa4', size: 0.42 }, anim: { in: { type: 'glitch', duration: 0.7 }, loop: { type: 'pulse', duration: 1, amount: 0.35 }, out: { type: 'glitch', duration: 0.4 } } })] },
  { id: 'gradient', label: 'Gradient', group: 'Titles', at: MIDDLE, show: 1.4, seconds: 2.4, parts: [text({ text: 'Colour flow', font: 'Outfit', weight: 900, size: 0.18, tracking: -0.02, gradient: { from: '#ffb224', to: '#ff4d8d', angle: 20 }, anim: { in: { type: 'zoomIn', duration: 0.7, by: 'char' }, out: { type: 'zoomOut', duration: 0.4 } } })] },
  { id: 'glitch', label: 'Glitch', group: 'Titles', at: MIDDLE, show: 1.4, seconds: 2.2, parts: [text({ text: 'No signal', font: 'Audiowide', weight: 400, upper: true, size: 0.13, color: '#d8fff6', shadow: { color: '#ff2f6e', x: 0.035, y: 0, blur: 0, opacity: 1 }, anim: { in: { type: 'glitch', duration: 0.8, by: 'char' }, out: { type: 'glitch', duration: 0.5, by: 'char' } } })] },
  { id: 'arcade', label: 'Arcade', group: 'Titles', at: MIDDLE, show: 1.6, seconds: 2.4, parts: [text({ text: 'Level up!', font: 'Press Start 2P', weight: 400, size: 0.095, color: '#ffe14d', shadow: { color: '#e8347c', x: 0.09, y: 0.09, blur: 0, opacity: 1 }, anim: { in: { type: 'type', duration: 0.9, by: 'char' }, loop: { type: 'wave', duration: 1, amount: 1 } } })] },
  { id: 'retro', label: 'Retro', group: 'Titles', at: MIDDLE, show: 1.4, seconds: 2.4, parts: [text({ text: 'Sunny days', font: 'Shrikhand', weight: 400, size: 0.18, color: '#ffe8c2', stroke: { color: '#b5381f', width: 0.05 }, shadow: { color: '#5b1a10', x: 0.05, y: 0.06, blur: 0, opacity: 1 }, anim: { in: { type: 'pop', duration: 0.7 }, out: { type: 'drop', duration: 0.3 } } })] },
  { id: 'cinema', label: 'Cinema', group: 'Titles', at: MIDDLE, show: 2, seconds: 3, length: 5, parts: [text({ text: 'The long road', font: 'Barlow Condensed', weight: 500, upper: true, tracking: 0.6, size: 0.085, shadow: soft, anim: { in: { type: 'fade', duration: 1.4 }, loop: { type: 'zoomSlowIn', duration: 1, amount: 0.5 }, out: { type: 'fade', duration: 1 } } })] },
  {
    id: 'pair', label: 'Title & line', group: 'Titles', at: MIDDLE, show: 1.8, seconds: 2.6, parts: [
      text({ text: 'Main title', weight: 800, size: 0.15, tracking: -0.03, shadow: soft, anim: { in: { type: 'rise', duration: 0.6 }, out: { type: 'fade', duration: 0.4 } } }, { dy: -0.045 }),
      text({ text: 'and one more line', weight: 500, size: 0.055, color: '#ffd68a', shadow: soft, anim: { in: { type: 'rise', duration: 0.6 }, out: { type: 'fade', duration: 0.4 } } }, { dy: 0.075, from: 0.25 }),
    ],
  },
  {
    id: 'chapter', label: 'Chapter', group: 'Titles', at: MIDDLE, show: 1.8, seconds: 2.6, parts: [
      text({ text: 'Chapter 1', font: 'Instrument Sans', weight: 600, size: 0.044, color: YELLOW, anim: { in: { type: 'fade', duration: 0.4 }, out: { type: 'fade', duration: 0.4 } } }, { dy: -0.1 }),
      text({ text: 'How it started', font: 'Instrument Serif', weight: 400, size: 0.16, anim: { in: { type: 'reveal', duration: 0.9 }, out: { type: 'fade', duration: 0.4 } } }, { dy: 0.02, from: 0.15 }),
    ],
  },
  {
    id: 'quote', label: 'Quote', group: 'Titles', at: MIDDLE, show: 2, seconds: 2.8, length: 5, parts: [
      text({ text: '“Say it in your own words.”', font: 'Lora', weight: 500, italic: true, size: 0.092, boxWidth: 0.72, leading: 1.3, shadow: soft, anim: { in: { type: 'fade', duration: 1.1, by: 'word' }, out: { type: 'fade', duration: 0.5 } } }, { dy: -0.03 }),
      text({ text: 'Somebody wise', weight: 600, size: 0.038, color: '#ffd68a', shadow: soft, anim: { in: { type: 'fade', duration: 0.5 }, out: { type: 'fade', duration: 0.5 } } }, { dy: 0.16, from: 0.9 }),
    ],
  },
  {
    id: 'number', label: 'Big number', group: 'Titles', at: MIDDLE, show: 1.6, seconds: 2.4, parts: [
      text({ text: '87 %', font: 'League Spartan', weight: 900, size: 0.34, tracking: -0.04, color: YELLOW, shadow: soft, anim: { in: { type: 'pop', duration: 0.6 }, out: { type: 'zoomIn', duration: 0.3 } } }, { dy: -0.05 }),
      text({ text: 'of all people agree', weight: 600, size: 0.056, shadow: soft, anim: { in: { type: 'rise', duration: 0.5 }, out: { type: 'fade', duration: 0.3 } } }, { dy: 0.15, from: 0.3 }),
    ],
  },

  {
    id: 'nameplate', label: 'Name plate', group: 'Lower thirds', at: LOWER, show: 1.8, seconds: 2.6, length: 5, parts: [
      { list: 'shapes', item: { kind: 'rect', w: 0.009, h: 0.12, fill: YELLOW, radius: 0.004, anim: { in: { type: 'wipeDown', duration: 0.4 }, out: { type: 'wipeDown', duration: 0.3 } } } },
      text({ text: 'Alex Morgan', weight: 800, size: 0.066, align: 'left', anchor: 'left', tracking: -0.01, shadow: soft, anim: { in: { type: 'driftRight', duration: 0.5 }, out: { type: 'fade', duration: 0.3 } } }, { dx: 0.032, dy: -0.027, from: 0.15 }),
      text({ text: 'Filmmaker', weight: 500, size: 0.038, align: 'left', anchor: 'left', color: '#ffd68a', shadow: soft, anim: { in: { type: 'driftRight', duration: 0.5 }, out: { type: 'fade', duration: 0.3 } } }, { dx: 0.032, dy: 0.036, from: 0.25 }),
    ],
  },
  {
    id: 'twobox', label: 'Two boxes', group: 'Lower thirds', at: LOWER, show: 1.8, seconds: 2.6, length: 5, parts: [
      text({ text: 'Alex Morgan', weight: 800, size: 0.054, align: 'left', anchor: 'left', color: INK, box: { color: '#ffffff', opacity: 1, padX: 0.36, padY: 0.1, radius: 0 }, anim: { in: { type: 'wipeRight', duration: 0.45 }, out: { type: 'wipeLeft', duration: 0.35 } } }, { dx: 0.02, dy: -0.036 }),
      text({ text: 'Host of the show', weight: 600, size: 0.034, align: 'left', anchor: 'left', box: { color: RED, opacity: 1, padX: 0.57, padY: 0.16, radius: 0 }, anim: { in: { type: 'wipeRight', duration: 0.45 }, out: { type: 'wipeLeft', duration: 0.35 } } }, { dx: 0.02, dy: 0.0275, from: 0.18 }),
    ],
  },
  {
    id: 'thinline', label: 'Thin line', group: 'Lower thirds', at: LOWER, show: 1.8, seconds: 2.6, length: 5, parts: [
      text({ text: 'Alex Morgan', font: 'Montserrat', weight: 600, size: 0.056, align: 'left', anchor: 'left', shadow: soft, anim: { in: { type: 'reveal', duration: 0.6 }, out: { type: 'fade', duration: 0.3 } } }, { dy: -0.036, from: 0.2 }),
      { list: 'shapes', dx: 0.26, item: { kind: 'rect', w: 0.52, h: 0.0035, fill: '#ffffff', anim: { in: { type: 'wipeRight', duration: 0.6 }, out: { type: 'wipeRight', duration: 0.4 } } } },
      text({ text: 'Travel & food', font: 'Montserrat', weight: 400, size: 0.034, align: 'left', anchor: 'left', shadow: soft, anim: { in: { type: 'reveal', duration: 0.6 }, out: { type: 'fade', duration: 0.3 } } }, { dy: 0.034, from: 0.3 }),
    ],
  },
  { id: 'place', label: 'Place', group: 'Lower thirds', at: LOWER, show: 1.6, seconds: 2.4, length: 4, parts: [text({ text: '📍 Lisbon, Portugal', font: 'Outfit', weight: 600, size: 0.056, align: 'left', anchor: 'left', color: INK, box: { color: '#ffffff', opacity: 0.94, padX: 0.42, padY: 0.18, radius: 0.8 }, anim: { in: { type: 'slideRight', duration: 0.6 }, out: { type: 'slideRight', duration: 0.5 } } }, { dx: 0.02 })] },
  { id: 'handle', label: 'Handle', group: 'Lower thirds', at: LOWER, show: 1.6, seconds: 2.4, length: 4, parts: [text({ text: '@yourname', font: 'Space Grotesk', weight: 700, size: 0.055, align: 'left', anchor: 'left', box: { color: '#5a5ef0', opacity: 1, padX: 0.4, padY: 0.16, radius: 0.24 }, anim: { in: { type: 'rise', duration: 0.5 }, out: { type: 'fade', duration: 0.3 } } }, { dx: 0.02 })] },
  { id: 'news', label: 'News strip', group: 'Lower thirds', at: [0.5, 0.86], show: 1.6, seconds: 2.4, length: 5, parts: [
    { list: 'shapes', item: { kind: 'rect', w: 1.8, h: 0.105, fill: '#12233f', fillOpacity: 0.94, anim: { in: { type: 'wipeRight', duration: 0.5 }, out: { type: 'wipeRight', duration: 0.4 } } } },
    text({ text: 'Live', font: 'Barlow Condensed', weight: 700, upper: true, size: 0.052, box: { color: RED, opacity: 1, padX: 0.38, padY: 0.42, radius: 0 }, anchor: 'left', anim: { in: { type: 'fade', duration: 0.3 }, out: { type: 'fade', duration: 0.3 } } }, { dx: -0.8, from: 0.3 }),
    text({ text: 'What everybody talks about today', font: 'Barlow Condensed', weight: 700, size: 0.058, align: 'left', anchor: 'left', anim: { in: { type: 'driftLeft', duration: 0.5 }, out: { type: 'fade', duration: 0.3 } } }, { dx: -0.655, from: 0.4 }),
  ] },

  { id: 'subscribe', label: 'Subscribe', group: 'Call to action', at: [0.5, 0.8], show: 1.3, seconds: 2.6, length: 4, parts: [text({ text: '🔔 Subscribe', weight: 800, size: 0.07, box: { color: '#e62117', opacity: 1, padX: 0.5, padY: 0.26, radius: 0.9 }, anim: { in: { type: 'pop', duration: 0.5 }, loop: { type: 'heartbeat', duration: 1, amount: 0.5 }, out: { type: 'zoomIn', duration: 0.3 } } })] },
  { id: 'like', label: 'Like', group: 'Call to action', at: [0.5, 0.8], show: 1.3, seconds: 2.4, length: 3, parts: [text({ text: '👍 Like this video', weight: 800, size: 0.062, color: INK, box: { color: '#ffffff', opacity: 1, padX: 0.5, padY: 0.28, radius: 0.9 }, anim: { in: { type: 'bounce', duration: 0.8 }, out: { type: 'fade', duration: 0.3 } } })] },
  { id: 'link', label: 'Link below', group: 'Call to action', at: [0.5, 0.74], show: 1.3, seconds: 2.4, length: 4, parts: [
    text({ text: 'Link in the description', weight: 700, size: 0.06, shadow: soft, anim: { in: { type: 'rise', duration: 0.5 }, out: { type: 'fade', duration: 0.3 } } }),
    text({ text: '👇', size: 0.13, anim: { in: { type: 'pop', duration: 0.4 }, loop: { type: 'float', duration: 1, amount: 1.6 }, out: { type: 'fade', duration: 0.3 } } }, { dy: 0.13, from: 0.3 }),
  ] },
  { id: 'comment', label: 'Ask a question', group: 'Call to action', at: [0.5, 0.5], show: 1.5, seconds: 2.4, length: 4, parts: [
    { list: 'shapes', item: { kind: 'bubble', w: 0.92, h: 0.42, fill: '#ffffff', radius: 0.06, shadow: { size: 0.3, opacity: 0.35 }, anim: { in: { type: 'pop', duration: 0.5 }, out: { type: 'fade', duration: 0.3 } } } },
    text({ text: 'What would you do?\nTell me in the comments', weight: 700, size: 0.058, color: INK, leading: 1.3, anim: { in: { type: 'fade', duration: 0.4 }, out: { type: 'fade', duration: 0.3 } } }, { dy: -0.035, from: 0.3 }),
  ] },
  { id: 'follow', label: 'Follow', group: 'Call to action', at: [0.5, 0.8], show: 1.3, seconds: 2.4, length: 4, parts: [text({ text: 'Follow for more ✨', font: 'Poppins', weight: 600, size: 0.062, gradient: { from: '#ffffff', to: '#ffffff', angle: 0 }, box: { color: '#a24cf0', opacity: 1, padX: 0.52, padY: 0.24, radius: 0.9 }, anim: { in: { type: 'slideUp', duration: 0.7 }, out: { type: 'slideDown', duration: 0.5 } } })] },

  { id: 'wow', label: 'Wow', group: 'Reactions', at: MIDDLE, show: 0.9, seconds: 1.8, length: 1.6, parts: [
    { list: 'shapes', item: { kind: 'burst', w: 0.66, h: 0.5, fill: YELLOW, points: 16, rotation: -6, stroke: { color: INK, width: 0.012 }, anim: { in: { type: 'pop', duration: 0.35 }, out: { type: 'zoomIn', duration: 0.2 } } } },
    text({ text: 'WOW!', font: 'Bangers', weight: 400, size: 0.2, color: RED, stroke: { color: '#ffffff', width: 0.05 }, rotation: -6, anim: { in: { type: 'pop', duration: 0.35 }, loop: { type: 'shake', duration: 1, amount: 0.5 }, out: { type: 'zoomIn', duration: 0.2 } } }, { from: 0.08 }),
  ] },
  { id: 'comic', label: 'Comic', group: 'Reactions', at: MIDDLE, show: 0.9, seconds: 1.8, length: 2, parts: [text({ text: 'Oh no!', font: 'Luckiest Guy', weight: 400, size: 0.22, color: '#ffe14d', stroke: { color: '#111111', width: 0.07 }, shadow: { color: '#111111', x: 0.05, y: 0.07, blur: 0, opacity: 1 }, rotation: -5, anim: { in: { type: 'bounce', duration: 0.7, by: 'char' }, out: { type: 'zoomIn', duration: 0.2 } } })] },
  { id: 'meme', label: 'Top & bottom', group: 'Reactions', at: MIDDLE, show: 1, seconds: 0, length: 3, parts: [
    text({ text: 'When you press save', font: 'Anton', weight: 400, upper: true, size: 0.12, boxWidth: 0.92, leading: 1.1, stroke: { color: '#000000', width: 0.055 } }, { dy: -0.38 }),
    text({ text: 'And it was saved already', font: 'Anton', weight: 400, upper: true, size: 0.12, boxWidth: 0.92, leading: 1.1, stroke: { color: '#000000', width: 0.055 } }, { dy: 0.38 }),
  ] },
  { id: 'fact', label: 'Fun fact', group: 'Reactions', at: [0.93, 0.2], show: 1.4, seconds: 2.4, length: 4, parts: [text({ text: '💡 Did you know?', font: 'Fredoka', weight: 700, size: 0.06, color: INK, anchor: 'right', box: { color: '#ffe14d', opacity: 1, padX: 0.42, padY: 0.24, radius: 0.35 }, anim: { in: { type: 'slideLeft', duration: 0.6 }, loop: { type: 'wobble', duration: 1, amount: 0.25 }, out: { type: 'slideLeft', duration: 0.4 } } }, { dx: -0.02 })] },
  { id: 'later', label: 'A little later', group: 'Reactions', at: MIDDLE, show: 1.2, seconds: 2.2, length: 2.5, parts: [text({ text: 'Three hours later…', font: 'Pacifico', weight: 400, size: 0.14, color: '#ffe8c2', stroke: { color: '#1d3b6e', width: 0.06 }, shadow: { color: '#0d1f3f', x: 0.03, y: 0.05, blur: 0, opacity: 1 }, anim: { in: { type: 'zoomIn', duration: 0.5 }, loop: { type: 'float', duration: 1, amount: 0.7 }, out: { type: 'fade', duration: 0.3 } } })] },
  { id: 'price', label: 'Price tag', group: 'Reactions', at: [0.5, 0.55], show: 1, seconds: 2, length: 3, parts: [text({ text: '€ 49.99', font: 'League Spartan', weight: 900, size: 0.13, color: '#ffffff', box: { color: '#17945c', opacity: 1, padX: 0.32, padY: 0.14, radius: 0.16 }, rotation: -3, anim: { in: { type: 'swing', duration: 1 }, out: { type: 'fade', duration: 0.3 } } })] },

  {
    id: 'countdown', label: 'Countdown', group: 'Openers & endings', at: MIDDLE, show: 0.5, seconds: 3, length: 3, parts: ['3', '2', '1'].map((n, i) =>
      text({ text: n, font: 'Archivo Black', weight: 400, size: 0.55, shadow: soft, anim: { in: { type: 'zoomOut', duration: 0.35 }, out: { type: 'zoomIn', duration: 0.25 } } }, { from: i, length: 1 })),
  },
  {
    id: 'opener', label: 'Opener', group: 'Openers & endings', at: MIDDLE, show: 2, seconds: 3, length: 4, parts: [
      { list: 'shapes', item: { kind: 'rect', w: 0.3, h: 0.012, fill: YELLOW, anim: { in: { type: 'wipeRight', duration: 0.5 }, out: { type: 'wipeRight', duration: 0.4 } } }, dy: 0.11, from: 0.4 },
      text({ text: 'Your channel', font: 'Sora', weight: 800, size: 0.15, tracking: -0.03, anim: { in: { type: 'blur', duration: 0.9, by: 'char' }, out: { type: 'blur', duration: 0.5 } } }, { dy: -0.015 }),
      text({ text: 'Episode one', font: 'Sora', weight: 400, size: 0.05, color: '#ffd68a', anim: { in: { type: 'rise', duration: 0.5 }, out: { type: 'fade', duration: 0.4 } } }, { dy: 0.175, from: 0.7 }),
    ],
  },
  {
    id: 'ending', label: 'End screen', group: 'Openers & endings', at: MIDDLE, show: 2, seconds: 3, length: 10, parts: [
      text({ text: 'Thanks for watching', weight: 800, size: 0.09, tracking: -0.02, anim: { in: { type: 'rise', duration: 0.6 }, out: { type: 'fade', duration: 0.5 } } }, { dy: -0.33 }),
      { list: 'shapes', dx: -0.41, dy: 0.02, from: 0.3, item: { kind: 'frame', w: 0.72, h: 0.405, fill: '#000000', fillOpacity: 0.35, stroke: { color: '#ffffff', width: 0.008 }, radius: 0.02, anim: { in: { type: 'zoomIn', duration: 0.5 }, out: { type: 'fade', duration: 0.5 } } } },
      { list: 'shapes', dx: 0.41, dy: 0.02, from: 0.45, item: { kind: 'frame', w: 0.72, h: 0.405, fill: '#000000', fillOpacity: 0.35, stroke: { color: '#ffffff', width: 0.008 }, radius: 0.02, anim: { in: { type: 'zoomIn', duration: 0.5 }, out: { type: 'fade', duration: 0.5 } } } },
      text({ text: 'Watch next', weight: 600, size: 0.044, anim: { in: { type: 'fade', duration: 0.4 }, out: { type: 'fade', duration: 0.5 } } }, { dx: -0.41, dy: 0.28, from: 0.6 }),
      text({ text: 'Newest video', weight: 600, size: 0.044, anim: { in: { type: 'fade', duration: 0.4 }, out: { type: 'fade', duration: 0.5 } } }, { dx: 0.41, dy: 0.28, from: 0.75 }),
    ],
  },
  { id: 'credits', label: 'Credits', group: 'Openers & endings', at: MIDDLE, show: 3, seconds: 5, length: 12, parts: [text({ text: 'Directed by\nAlex Morgan\n\nCamera\nSam Rivera\n\nMusic\nNoa Lindberg\n\nThank you', font: 'Instrument Sans', weight: 600, size: 0.062, leading: 1.45, keys: { y: [{ t: 0, v: 1.45, e: 'linear' }, { t: 12, v: -0.45 }] } })] },
];
