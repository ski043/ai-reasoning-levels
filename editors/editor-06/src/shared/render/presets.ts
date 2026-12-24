// Ready-made title styles. Applying one replaces a title's look and keeps its text and times.
import type { Title } from '../types';

export interface TitlePreset {
  id: string; name: string; category: 'Basics' | 'Headlines' | 'Lower thirds' | 'Captions' | 'Social' | 'Fun';
  /** Shown until people type their own. */
  text: string;
  style: Partial<Omit<Title, 'id' | 'text' | 'start' | 'end'>>;
}
type Style = TitlePreset['style'];

const shadow = (opacity = 0.5, blur = 0.3, y = 0.04): Style['shadow'] => ({ color: '#000000', opacity, blur, x: 0, y });
/** A shifted copy without blur, as in print. */
const print = (color: string, by = 0.07): Style['shadow'] => ({ color, opacity: 1, blur: 0, x: by, y: by });
const box = (color: string, opacity: number, padX: number, padY: number, radius: number, mode: 'block' | 'line' = 'block'): Style['box'] => ({ color, opacity, padX, padY, radius, mode });
const anim = (type: string, duration: number) => ({ type, duration });

const make = (category: TitlePreset['category'], shared: Style) => (id: string, name: string, text: string, style: Style): TitlePreset =>
  ({ id, name, category, text, style: { ...shared, ...style } });

const basic = make('Basics', { x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' });
const headline = make('Headlines', { x: 0.5, y: 0.5, size: 0.16, color: '#ffffff' });
// Each x puts the left edge 6 % into a wide picture; see keepEdge() for other texts.
const lower = make('Lower thirds', { y: 0.82, size: 0.052, color: '#ffffff', align: 'left', width: 0.6 });
const caption = make('Captions', { x: 0.5, y: 0.86, size: 0.055, color: '#ffffff', width: 0.7, lineHeight: 1.3 });
const social = make('Social', { x: 0.5, y: 0.5, size: 0.08, color: '#ffffff' });
const fun = make('Fun', { x: 0.5, y: 0.5, size: 0.15, color: '#ffffff' });

export const TITLE_PRESETS: TitlePreset[] = [
  basic('plain', 'Plain', 'Your title', {}),
  basic('soft-shadow', 'Soft shadow', 'Easy to read', { weight: 600, shadow: shadow(0.6, 0.4, 0.03), animIn: anim('fade', 0.4), animOut: anim('fade', 0.4) }),
  basic('outlined', 'Outlined', 'Clear outline', { font: 'montserrat', weight: 800, stroke: { color: '#111111', width: 0.055 } }),
  basic('dark-box', 'On a dark box', 'Works on any picture', { size: 0.07, weight: 600, box: box('#0d0f12', 0.78, 0.6, 0.46, 0.22), animIn: anim('rise', 0.5), animOut: anim('fade', 0.3) }),
  basic('light-box', 'On a light box', 'Dark on light', { size: 0.07, weight: 600, color: '#15171a', box: box('#f6f4ee', 1, 0.6, 0.46, 0), animIn: anim('wipe', 0.5), animOut: anim('fade', 0.3) }),
  basic('airy', 'Light and airy', 'Slow morning', { font: 'outfit', weight: 400, size: 0.08, uppercase: true, letterSpacing: 0.28, shadow: shadow(0.5, 0.45, 0), animIn: anim('spacing', 1.2), animOut: anim('fade', 0.5) }),
  basic('classic', 'Classic serif', 'A classic title', { font: 'playfair-display', weight: 600, size: 0.115, shadow: shadow(0.4, 0.4, 0.02), animIn: anim('words-blur', 0.9), animOut: anim('fade', 0.4) }),

  headline('poster', 'Poster', 'Straight to\nthe point', { font: 'anton', uppercase: true, size: 0.23, lineHeight: 1.04, shadow: shadow(0.3, 0.25, 0.02), animIn: anim('lines-up', 0.8), animOut: anim('lines-up', 0.5) }),
  headline('yellow-tape', 'Yellow tape', 'We need\nto talk', { font: 'archivo-black', uppercase: true, size: 0.13, color: '#141414', lineHeight: 1.31, box: box('#ffd60a', 1, 0.22, 0.27, 0, 'line'), rotation: -3, animIn: anim('wipe', 0.45), animOut: anim('wipe', 0.35) }),
  headline('documentary', 'Documentary', 'The last\nlighthouse', { font: 'oswald', weight: 500, uppercase: true, letterSpacing: 0.12, size: 0.13, lineHeight: 1.3, shadow: shadow(0.45, 0.4, 0.02), animIn: anim('letters-fade', 1.4), animOut: anim('fade', 0.6) }),
  headline('film', 'Film title', 'Northbound', { font: 'lora', weight: 500, uppercase: true, letterSpacing: 0.42, size: 0.09, color: '#f9f1e2', shadow: shadow(0.6, 0.45, 0.02), animIn: anim('words-blur', 1.6), animOut: anim('fade', 1) }),
  headline('editorial', 'Editorial', 'Less, but\nbetter', { font: 'dm-serif-display', italic: true, size: 0.21, lineHeight: 0.98, color: '#fff6e6', shadow: shadow(0.35, 0.3, 0.02), animIn: anim('words-up', 0.9), animOut: anim('fade', 0.4) }),
  headline('steel', 'Steel', 'Full power', { font: 'bebas-neue', size: 0.27, letterSpacing: 0.02, gradient: { from: '#ffffff', to: '#a3b0c0', angle: 90 }, shadow: shadow(0.65, 0.2, 0.04), animIn: anim('stomp', 0.3), animOut: anim('zoom-in', 0.3) }),
  headline('sunset', 'Sunset', 'Golden hour', { font: 'montserrat', weight: 900, size: 0.17, letterSpacing: -0.02, gradient: { from: '#ffd15c', to: '#ff4d4d', angle: 70 }, shadow: shadow(0.5, 0.35, 0.03), animIn: anim('words-blur', 0.8), animOut: anim('blur', 0.5) }),
  headline('breaking', 'Breaking news', 'This just in', { font: 'barlow-condensed', weight: 800, italic: true, uppercase: true, size: 0.16, box: box('#d3121d', 1, 0.3, 0.26, 0, 'line'), animIn: anim('slide-left', 0.45), animOut: anim('slide-left', 0.35) }),
  headline('slab', 'Heavy slab', 'Built to last', { font: 'alfa-slab-one', size: 0.17, color: '#f5efe2', shadow: print('#b3391f', 0.055), animIn: anim('pop', 0.45), animOut: anim('fade', 0.3) }),
  headline('wide', 'Wide', 'Next level', { font: 'unbounded', weight: 800, size: 0.13, letterSpacing: -0.01, shadow: shadow(0.3, 0.3, 0.03), animIn: anim('letters-up', 0.8), animOut: anim('letters-up', 0.5) }),

  lower('name-tag', 'Name tag', 'Mia Fischer', { x: 0.172, size: 0.06, weight: 700, color: '#14161a', box: box('#ffffff', 1, 0.5, 0.4, 0.14), animIn: anim('slide-left', 0.5), animOut: anim('fade', 0.3) }),
  lower('name-and-role', 'Name and role', 'Mia Fischer\nCeramic artist', { x: 0.177, weight: 600, lineHeight: 1.36, box: box('#101317', 0.8, 0.6, 0.5, 0.2), animIn: anim('lines-up', 0.8), animOut: anim('fade', 0.3) }),
  lower('two-tapes', 'Two tapes', 'Mia Fischer\nCeramic artist', { x: 0.179, font: 'barlow-condensed', weight: 700, uppercase: true, size: 0.062, lineHeight: 1.32, letterSpacing: 0.02, box: box('#e4572e', 1, 0.34, 0.28, 0, 'line'), animIn: anim('wipe', 0.5), animOut: anim('wipe', 0.35) }),
  lower('quiet', 'Quiet', 'Lisbon, Portugal', { x: 0.178, font: 'outfit', weight: 500, size: 0.056, letterSpacing: 0.01, shadow: shadow(0.6, 0.4, 0.02), animIn: anim('words-blur', 0.8), animOut: anim('fade', 0.4) }),
  lower('place-and-time', 'Place and time', 'Harbour, 05:42', { x: 0.176, font: 'jetbrains-mono', weight: 500, size: 0.044, box: box('#0b0d0f', 0.72, 0.5, 0.5, 0.08), animIn: anim('typewriter-cursor', 1.1), animOut: anim('fade', 0.25) }),
  lower('interview', 'Interview', 'Prof. Daniel Osei', { x: 0.209, font: 'fraunces', weight: 600, size: 0.064, color: '#fff7ea', shadow: shadow(0.6, 0.35, 0.02), animIn: anim('rise', 0.6), animOut: anim('fade', 0.4) }),
  lower('step', 'Step', 'Step 2: Mix the dough', { x: 0.23, font: 'nunito', weight: 800, color: '#10231a', box: box('#8fe3b0', 1, 0.6, 0.42, 2), animIn: anim('pop', 0.4), animOut: anim('zoom-in', 0.3) }),

  caption('caption-clean', 'Clean', 'Good subtitles stay out of the way', { weight: 600, shadow: shadow(0.85, 0.22, 0.03) }),
  caption('caption-box', 'On a box', 'Readable on every background', { size: 0.05, weight: 500, lineHeight: 1.62, box: box('#000000', 0.74, 0.42, 0.44, 0.16, 'line') }),
  caption('caption-yellow', 'Yellow word', 'Every word lands right on time', { font: 'montserrat', weight: 900, uppercase: true, size: 0.088, y: 0.74, lineHeight: 1.18, stroke: { color: '#0a0a0a', width: 0.07 }, shadow: shadow(0.5, 0.2, 0.05), highlight: { mode: 'color', color: '#ffe11a' } }),
  caption('caption-marker', 'Marked word', 'Every word lands right on time', { font: 'poppins', weight: 800, size: 0.08, y: 0.74, lineHeight: 1.36, shadow: shadow(0.6, 0.25, 0.03), highlight: { mode: 'box', color: '#2563ff' } }),
  caption('caption-pop', 'Popping word', 'Every word lands right on time', { font: 'rubik', weight: 900, size: 0.088, y: 0.74, lineHeight: 1.24, letterSpacing: 0.01, stroke: { color: '#0a0a0a', width: 0.065 }, highlight: { mode: 'pop', color: '#4dff88' } }),
  caption('caption-reveal', 'As it is spoken', 'Words appear as you say them', { font: 'dm-sans', weight: 800, size: 0.078, y: 0.76, lineHeight: 1.22, shadow: shadow(0.75, 0.3, 0.03), highlight: { mode: 'reveal', color: '#ffffff' } }),
  caption('caption-story', 'Storyteller', 'Nobody had opened that door in years', { font: 'lora', weight: 500, italic: true, size: 0.06, color: '#fff3dc', shadow: shadow(0.85, 0.25, 0.02) }),

  social('hook', 'Hook', 'I tried this\nfor 30 days', { font: 'montserrat', weight: 800, size: 0.085, y: 0.28, lineHeight: 1.45, color: '#101010', box: box('#ffffff', 1, 0.34, 0.36, 0.22, 'line'), animIn: anim('pop', 0.35) }),
  social('subscribe', 'Subscribe', 'Subscribe', { weight: 700, size: 0.066, y: 0.8, box: box('#ff0033', 1, 0.75, 0.5, 2), animIn: anim('pop', 0.45), animOut: anim('pop', 0.3), animLoop: { type: 'heartbeat', duration: 1.4 } }),
  social('question', 'Question', 'Which one would\nyou pick?', { weight: 600, size: 0.062, color: '#17191c', lineHeight: 1.32, box: box('#ffffff', 1, 0.85, 0.75, 0.55), animIn: anim('zoom-in', 0.4), animOut: anim('fade', 0.25) }),
  social('handle', 'Your handle', '@yourname', { font: 'space-grotesk', weight: 600, size: 0.05, y: 0.88, box: box('#101214', 0.86, 0.7, 0.55, 2), animIn: anim('rise', 0.4), animOut: anim('fade', 0.25) }),
  social('chapter', 'Chapter', 'Part 1\nThe plan', { font: 'space-grotesk', weight: 700, size: 0.14, lineHeight: 1.12, letterSpacing: -0.03, align: 'left', color: '#f3f1ea', box: box('#1c3fe0', 1, 0.5, 0.52, 0), animIn: anim('lines-up', 0.7), animOut: anim('fade', 0.3) }),
  social('countdown', 'Number', '3', { font: 'anton', size: 0.62, animIn: anim('stomp', 0.25), animOut: anim('zoom-in', 0.2), shadow: shadow(0.45, 0.12, 0.02) }),
  social('sale', 'Price sticker', '-30%', { font: 'titan-one', size: 0.14, x: 0.8, y: 0.26, rotation: -9, color: '#1a1200', box: box('#ffd400', 1, 0.45, 0.42, 2), animIn: anim('pop', 0.4), animLoop: { type: 'wiggle', duration: 1.2 } }),
  social('link', 'Link below', 'Link in the description', { font: 'dm-sans', weight: 700, size: 0.06, y: 0.84, underline: true, shadow: shadow(0.7, 0.3, 0.02), animIn: anim('rise', 0.4), animLoop: { type: 'float', duration: 2.4 } }),

  fun('comic', 'Comic', 'Kaboom!', { font: 'bangers', size: 0.3, rotation: -6, letterSpacing: 0.02, gradient: { from: '#fff04a', to: '#ff9a1f', angle: 90 }, stroke: { color: '#171214', width: 0.05 }, shadow: print('#e02b3c', 0.09), animIn: anim('pop', 0.4) }),
  fun('neon', 'Neon sign', 'Open late', { font: 'pacifico', size: 0.22, color: '#ffe9f4', glow: { color: '#ff2d92', amount: 1 }, animLoop: { type: 'flicker', duration: 2.6 } }),
  fun('handwritten', 'Handwritten', 'dear diary,\nit worked', { font: 'caveat', weight: 700, size: 0.2, lineHeight: 0.95, rotation: -3, shadow: shadow(0.4, 0.2, 0.02), animIn: anim('typewriter', 1.2) }),
  fun('marker', 'Marker', 'Do not skip this', { font: 'permanent-marker', size: 0.14, color: '#ffffff', rotation: -2, shadow: shadow(0.55, 0.2, 0.03), animIn: anim('wipe', 0.7) }),
  fun('arcade', 'Arcade', 'Game over', { font: 'press-start-2p', size: 0.11, color: '#ffe44d', uppercase: true, stroke: { color: '#24102e', width: 0.05 }, shadow: print('#d4245c', 0.12), animIn: anim('typewriter', 0.7) }),
  fun('terminal', 'Terminal', '> access granted', { font: 'vt323', size: 0.14, color: '#8dffb0', glow: { color: '#17c45a', amount: 0.45 }, box: box('#06120b', 0.88, 0.5, 0.42, 0.08), animIn: anim('typewriter-cursor', 1.2) }),
  fun('typewriter', 'Typewriter', 'Chapter one.', { font: 'special-elite', size: 0.1, color: '#2a2521', box: box('#efe6d3', 1, 0.7, 0.65, 0.03), animIn: anim('typewriter', 1.1) }),
  fun('bubble-gum', 'Bubble gum', 'So sweet', { font: 'titan-one', size: 0.22, gradient: { from: '#ff8fc7', to: '#ff4f9a', angle: 90 }, stroke: { color: '#ffffff', width: 0.06 }, shadow: { color: '#7a1247', opacity: 0.45, blur: 0.1, x: 0, y: 0.09 }, animIn: anim('letter-pop', 0.8), animLoop: { type: 'wave', duration: 2 } }),
  fun('sticker', 'Sticker', 'Oh no', { font: 'luckiest-guy', size: 0.27, rotation: 5, color: '#2f6bff', stroke: { color: '#ffffff', width: 0.085 }, shadow: shadow(0.45, 0.14, 0.04), animIn: anim('stomp', 0.3), animLoop: { type: 'jitter', duration: 0.2 } }),
  fun('rainbow', 'Rainbow', 'Party time', { font: 'fredoka', weight: 700, size: 0.22, color: '#ff4d6d', stroke: { color: '#ffffff', width: 0.045 }, shadow: shadow(0.3, 0.15, 0.04), animIn: anim('letters-drop', 1.1), animLoop: { type: 'rainbow', duration: 3 } }),
  fun('disco', 'Disco', 'Saturday', { font: 'monoton', size: 0.24, gradient: { from: '#ffe29a', to: '#ff7fb2', angle: 90 }, shadow: { color: '#3a0826', opacity: 0.85, blur: 0.28, x: 0, y: 0.02 }, animIn: anim('letters-fade', 0.9) }),
];
