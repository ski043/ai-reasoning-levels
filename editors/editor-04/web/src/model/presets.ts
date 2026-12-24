import type { CaptionStyle, Shape, SpeedPoint, Title } from '../../../shared/types.ts'

export interface TextPreset { id: string; name: string; group: string; dur?: number; title: Partial<Title>; extra?: { kind: 'title' | 'shape'; item: Partial<Title> | Partial<Shape> }[] }

const IN = (type: string, duration = 0.5) => ({ type, duration })
export const TEXTS: TextPreset[] = [
  { id: 'plain', name: 'Plain', group: 'Titles', title: { text: 'Your text', size: 0.1 } },
  { id: 'big', name: 'Headline', group: 'Titles', title: { text: 'BIG NEWS', font: 'Archivo Black', size: 0.19, upper: true, letterSpacing: -0.02, animIn: IN('rise'), animOut: IN('fade', 0.3) } },
  { id: 'tall', name: 'Tall', group: 'Titles', title: { text: 'Chapter one', font: 'Bebas Neue', size: 0.22, upper: true, letterSpacing: 0.02, animIn: IN('letters', 0.8), animOut: IN('fade', 0.3) } },
  { id: 'serif', name: 'Film title', group: 'Titles', dur: 4, title: { text: 'The long way home', font: 'Playfair Display', weight: 700, size: 0.12, letterSpacing: 0.02, animIn: IN('blur', 1), animOut: IN('fade', 0.8) } },
  { id: 'wide', name: 'Wide', group: 'Titles', dur: 4, title: { text: 'Somewhere', font: 'Montserrat', weight: 400, size: 0.055, upper: true, letterSpacing: 0.55, animIn: IN('fade', 1), animOut: IN('fade', 0.8) } },
  { id: 'sticker', name: 'Sticker', group: 'Titles', title: { text: 'Wait, what?', font: 'Luckiest Guy', size: 0.14, color: '#ffe14d', strokeWidth: 0.16, strokeColor: '#1a1a1a', rotation: -5, animIn: IN('pop', 0.35), animLoop: { type: 'wiggle', duration: 1 } } },
  { id: 'hand', name: 'Handwritten', group: 'Titles', title: { text: 'made by hand', font: 'Caveat', weight: 700, size: 0.15, animIn: IN('wipe', 0.9) } },
  { id: 'marker', name: 'Marker', group: 'Titles', title: { text: 'Step 1', font: 'Permanent Marker', size: 0.14, color: '#ffffff', shadowOpacity: 0.6, animIn: IN('slam', 0.35) } },
  { id: 'comic', name: 'Comic', group: 'Titles', title: { text: 'Boom!', font: 'Bangers', size: 0.24, color: '#ffd21f', color2: '#ff5a1f', strokeWidth: 0.09, strokeColor: '#141414', rotation: -7, animIn: IN('slam', 0.3), animLoop: { type: 'pulse', duration: 0.8 } } },
  { id: 'neon', name: 'Neon', group: 'Titles', title: { text: 'Open late', font: 'Righteous', size: 0.14, color: '#ff7de9', glow: 1, animIn: IN('fade', 0.4), animLoop: { type: 'pulse', duration: 2 } } },
  { id: 'type', name: 'Typewriter', group: 'Titles', dur: 4, title: { text: 'It was a quiet day.', font: 'Special Elite', size: 0.07, animIn: IN('typewriter', 1.6) } },
  { id: 'pixel', name: 'Arcade', group: 'Titles', title: { text: 'Level up', font: 'Press Start 2P', size: 0.075, color: '#7dff8a', shadowOpacity: 1, shadowColor: '#0b3d16', shadowBlur: 0, shadowX: 0.12, shadowY: 0.12, animIn: IN('words', 0.6) } },
  { id: 'lower', name: 'Name', group: 'Lower thirds', dur: 4, title: { text: 'Alex Morgan', weight: 700, size: 0.055, x: 0.09, y: 0.8, align: 'left', width: 0.5, animIn: IN('fromLeft'), animOut: IN('fade', 0.3) }, extra: [{ kind: 'title', item: { text: 'Furniture maker', weight: 400, size: 0.032, x: 0.09, y: 0.865, align: 'left', width: 0.5, animIn: IN('fromLeft', 0.7), animOut: IN('fade', 0.3) } }, { kind: 'shape', item: { kind: 'rect', x: 0.075, y: 0.825, w: 0.004, h: 0.13, fill: '#ff5a36', animIn: IN('fade', 0.3), animOut: IN('fade', 0.3) } }] },
  { id: 'tag', name: 'Label', group: 'Lower thirds', dur: 4, title: { text: 'Lisbon, Portugal', weight: 700, size: 0.045, x: 0.5, y: 0.86, bgColor: '#ff5a36', bgOpacity: 1, bgPad: 0.5, bgRadius: 0.12, color: '#1a0803', animIn: IN('wipe', 0.5), animOut: IN('fade', 0.3) } },
  { id: 'news', name: 'News line', group: 'Lower thirds', dur: 5, title: { text: 'Live from the workshop', font: 'Oswald', weight: 700, size: 0.055, x: 0.5, y: 0.88, color: '#ffffff', upper: true, animIn: IN('rise', 0.5), animOut: IN('fade', 0.3) }, extra: [{ kind: 'shape', item: { kind: 'rect', x: 0.5, y: 0.88, w: 1, h: 0.12, fill: '#14213d', animIn: IN('wipe', 0.4), animOut: IN('fade', 0.3) } }] },
  { id: 'glass', name: 'Soft label', group: 'Lower thirds', dur: 4, title: { text: '@yourchannel', font: 'Space Grotesk', weight: 700, size: 0.04, x: 0.5, y: 0.9, bgColor: '#000000', bgOpacity: 0.55, bgPad: 0.6, bgRadius: 0.9, animIn: IN('fade', 0.4), animOut: IN('fade', 0.4) } },
  { id: 'sub', name: 'Subscribe', group: 'Channel', dur: 4, title: { text: 'Subscribe', font: 'Poppins', weight: 700, size: 0.05, x: 0.5, y: 0.82, color: '#ffffff', bgColor: '#e02d1b', bgOpacity: 1, bgPad: 0.65, bgRadius: 0.25, animIn: IN('pop', 0.4), animLoop: { type: 'pulse', duration: 1.2 }, animOut: IN('pop', 0.3) } },
  { id: 'count', name: 'Counter', group: 'Channel', dur: 4, title: { text: '{n} views', font: 'Montserrat', weight: 900, size: 0.13, counter: { from: 0, to: 100000, decimals: 0 }, animIn: IN('fade', 0.3) } },
  { id: 'quote', name: 'Quote', group: 'Channel', dur: 5, title: { text: '“Measure twice,\ncut once.”', font: 'DM Serif Display', size: 0.1, lineHeight: 1.15, animIn: IN('words', 1.2), animOut: IN('fade', 0.5) } },
  { id: 'list', name: 'List', group: 'Channel', dur: 5, title: { text: '1  Plan\n2  Film\n3  Cut', font: 'Space Grotesk', weight: 700, size: 0.085, align: 'left', lineHeight: 1.45, animIn: IN('words', 1.5) } },
  { id: 'end', name: 'Thanks', group: 'Channel', dur: 5, title: { text: 'Thanks for watching', font: 'Poppins', weight: 700, size: 0.1, y: 0.45, animIn: IN('wordPop', 0.9), animOut: IN('fade', 0.6) }, extra: [{ kind: 'title', item: { text: 'See you in the next one', font: 'Poppins', weight: 400, size: 0.045, y: 0.57, opacity: 0.8, animIn: IN('fade', 1.4), animOut: IN('fade', 0.6) } }] },
]

export const CAPTIONS: { id: string; name: string; style: CaptionStyle }[] = [
  { id: 'clear', name: 'Clear', style: { size: 0.052, weight: 700, color: '#ffffff', strokeWidth: 0.1, strokeColor: '#000000', shadowOpacity: 0.5, y: 0.87, mode: 'plain' } },
  { id: 'bar', name: 'Bar', style: { size: 0.045, weight: 700, color: '#ffffff', bgColor: '#000000', bgOpacity: 0.7, bgPad: 0.35, bgRadius: 0.15, bgMode: 'line', y: 0.88, mode: 'plain' } },
  { id: 'pop', name: 'Spoken word', style: { font: 'Montserrat', weight: 900, size: 0.07, upper: true, color: '#ffffff', active: '#ffe14d', strokeWidth: 0.14, strokeColor: '#000000', y: 0.74, mode: 'highlight' } },
  { id: 'box', name: 'Word box', style: { font: 'Poppins', weight: 700, size: 0.065, color: '#ffffff', active: '#ff5a36', strokeWidth: 0.08, strokeColor: '#000000', y: 0.76, mode: 'box' } },
  { id: 'karaoke', name: 'Build up', style: { font: 'Inter', weight: 900, size: 0.062, color: '#ffffff', active: '#7dffb0', shadowOpacity: 0.7, y: 0.78, mode: 'reveal' } },
  { id: 'single', name: 'One word', style: { font: 'Archivo Black', size: 0.12, upper: true, color: '#ffffff', active: '#ffffff', strokeWidth: 0.12, strokeColor: '#000000', y: 0.6, mode: 'word' } },
  { id: 'comic', name: 'Loud', style: { font: 'Luckiest Guy', size: 0.085, color: '#ffffff', active: '#ffd21f', strokeWidth: 0.16, strokeColor: '#17130d', y: 0.74, mode: 'highlight' } },
  { id: 'film', name: 'Film', style: { font: 'Inter', weight: 400, size: 0.042, color: '#fff7c9', shadowOpacity: 0.8, y: 0.92, mode: 'plain' } },
]

export const SPEED_CURVES: { id: string; name: string; points: SpeedPoint[] }[] = [
  { id: 'dip', name: 'Slow moment', points: [{ x: 0, s: 1.6 }, { x: 0.35, s: 1.6 }, { x: 0.45, s: 0.35 }, { x: 0.6, s: 0.35 }, { x: 0.7, s: 1.6 }, { x: 1, s: 1.6 }] },
  { id: 'rush', name: 'Fast middle', points: [{ x: 0, s: 1 }, { x: 0.2, s: 1 }, { x: 0.35, s: 5 }, { x: 0.65, s: 5 }, { x: 0.8, s: 1 }, { x: 1, s: 1 }] },
  { id: 'start', name: 'Fast start', points: [{ x: 0, s: 5 }, { x: 0.45, s: 4 }, { x: 0.6, s: 1 }, { x: 1, s: 1 }] },
  { id: 'end', name: 'Fast end', points: [{ x: 0, s: 1 }, { x: 0.45, s: 1 }, { x: 0.6, s: 4 }, { x: 1, s: 5 }] },
  { id: 'pulse', name: 'Pulse', points: [{ x: 0, s: 0.6 }, { x: 0.2, s: 3 }, { x: 0.4, s: 0.6 }, { x: 0.6, s: 3 }, { x: 0.8, s: 0.6 }, { x: 1, s: 3 }] },
]

export const FORMATS: { id: string; name: string; hint: string; w: number; h: number }[] = [
  { id: 'wide', name: '16:9', hint: 'YouTube', w: 1920, h: 1080 }, { id: 'tall', name: '9:16', hint: 'Shorts, Reels', w: 1080, h: 1920 },
  { id: 'square', name: '1:1', hint: 'Feed', w: 1080, h: 1080 }, { id: 'portrait', name: '4:5', hint: 'Portrait feed', w: 1080, h: 1350 },
  { id: 'classic', name: '4:3', hint: 'Classic', w: 1440, h: 1080 }, { id: 'cinema', name: '21:9', hint: 'Cinema', w: 2560, h: 1080 },
  { id: 'wide4k', name: '4K', hint: 'YouTube', w: 3840, h: 2160 }, { id: 'hd', name: '720p', hint: 'Small', w: 1280, h: 720 },
]
export const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60]
export const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'lighten', 'darken', 'color-dodge', 'color-burn', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'lighter']
export const EMOJI = '😀😂🥹😍😎🤯😱😡🥳🤔🫡🙌👏👍👎👀💪🔥💯⭐️✨💥💡🎯🎉🏆🚀⏰📌📸🎬🎵🎧💰🛒🧠❤️💔✅❌⚠️❓❗️👉👆👇'
export const splitEmoji = () => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(EMOJI)].map((x) => x.segment)
