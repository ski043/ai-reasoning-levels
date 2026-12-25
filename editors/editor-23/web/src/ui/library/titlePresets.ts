// Ready-made title styles. Each one is plain title data, so everything can be changed
// afterwards in the inspector.
import type { Title } from '../../../../shared/types.ts';

export type TitleCategory = 'Headlines' | 'Lower thirds' | 'Subtitles' | 'Social' | 'Creative';
export const TITLE_CATEGORIES: TitleCategory[] = ['Headlines', 'Lower thirds', 'Subtitles', 'Social', 'Creative'];

export interface TitlePreset {
  id: string;
  name: string;
  category: TitleCategory;
  title: Partial<Title>;
  /** sits low in the picture and has to keep clear of the captions */
  low?: boolean;
}

type Shadow = NonNullable<Title['shadow']>;
const soft: Shadow = { color: '#000000', blur: 0.25, x: 0, y: 0.05, opacity: 0.45 };
const strong: Shadow = { color: '#000000', blur: 0.14, x: 0, y: 0.05, opacity: 0.85 };
const hard = (color: string, d: number): Shadow => ({ color, blur: 0, x: d, y: d, opacity: 1 });
const glow = (color: string, blur = 0.45): Shadow => ({ color, blur, x: 0, y: 0, opacity: 1 });
const fade = { type: 'fade', duration: 0.3 } as const;

const preset = (id: string, name: string, category: TitleCategory, title: Partial<Title>, low = category === 'Lower thirds'): TitlePreset => ({
  id, name, category, low,
  // every look property is named, so that no default sneaks in when the title is added
  title: { x: 0.5, y: 0.5, size: 0.09, color: '#ffffff', font: 'Inter-800', shadow: null, stroke: null, box: null, animOut: fade, ...title },
});

/** a block on the left, above where the captions run */
const lower: Partial<Title> = { x: 0.27, y: 0.68, align: 'left', size: 0.048, animIn: { type: 'slideRight', duration: 0.45 }, animOut: { type: 'slideLeft', duration: 0.35 } };

export const TITLE_PRESETS: TitlePreset[] = [
  preset('big', 'Big title', 'Headlines', { text: 'Big title', size: 0.14, shadow: soft, animIn: { type: 'rise', duration: 0.5 } }),
  preset('poster', 'Poster', 'Headlines', { text: 'The big day', font: 'Anton-400', size: 0.17, uppercase: true, letterSpacing: 0.01, shadow: soft, animIn: { type: 'zoomOut', duration: 0.4 } }),
  preset('outline', 'Outline', 'Headlines', { text: 'Outline', font: 'ArchivoBlack-400', size: 0.14, uppercase: true, color: '#ffffff00', stroke: { color: '#ffffff', width: 0.028 }, animIn: { type: 'zoomIn', duration: 0.45 } }),
  preset('cinema', 'Cinematic', 'Headlines', { text: 'A quiet journey', font: 'PlayfairDisplay-600', size: 0.07, uppercase: true, letterSpacing: 0.18, shadow: soft, animIn: { type: 'blur', duration: 0.9 }, animOut: { type: 'blur', duration: 0.7 } }),
  preset('elegant', 'Elegant serif', 'Headlines', { text: 'Golden mornings', font: 'PlayfairDisplay-800', size: 0.1, color: '#f6efe2', shadow: soft, animIn: { type: 'fade', duration: 0.8 }, animOut: { type: 'fade', duration: 0.6 } }),
  preset('chapter', 'Chapter', 'Headlines', { text: 'Chapter 01', font: 'BebasNeue-400', size: 0.12, letterSpacing: 0.12, box: { color: '#0b0d12', opacity: 0.82, padding: 0.3, radius: 0.08 }, animIn: { type: 'wipe', duration: 0.55 } }),
  preset('endcard', 'Thanks for watching', 'Headlines', { text: 'Thanks for watching!', font: 'Poppins-700', size: 0.09, shadow: soft, animIn: { type: 'pop', duration: 0.5 } }),

  preset('nametag', 'Name tag', 'Lower thirds', { ...lower, text: 'Alex Rivers · Designer', font: 'Inter-600', color: '#111318', box: { color: '#ffffff', opacity: 0.96, padding: 0.45, radius: 0.22 } }),
  preset('accent', 'Accent bar', 'Lower thirds', { ...lower, text: 'Sam Okafor', font: 'Montserrat-800', size: 0.056, box: { color: '#ff6a4d', opacity: 1, padding: 0.4, radius: 0.08 } }),
  preset('glass', 'Dark glass', 'Lower thirds', { ...lower, text: 'Studio visit, part two', font: 'Poppins-500', box: { color: '#0b0d12', opacity: 0.68, padding: 0.55, radius: 0.6 }, animIn: { type: 'rise', duration: 0.45 }, animOut: fade }),
  preset('news', 'News banner', 'Lower thirds', { ...lower, text: 'Breaking news', font: 'Oswald-600', size: 0.06, uppercase: true, letterSpacing: 0.03, box: { color: '#d7263d', opacity: 1, padding: 0.34, radius: 0 }, animIn: { type: 'wipe', duration: 0.45 }, animOut: fade }),
  preset('place', 'Location', 'Lower thirds', { ...lower, text: '📍 Lisbon, Portugal', font: 'Inter-600', size: 0.042, color: '#14161b', box: { color: '#ffffff', opacity: 0.92, padding: 0.45, radius: 0.9 }, animIn: { type: 'pop', duration: 0.4 }, animOut: fade }),
  preset('minimal', 'Minimal line', 'Lower thirds', { ...lower, text: 'Mira Chen — Ceramics', font: 'Montserrat-500', size: 0.046, shadow: strong }),

  preset('sub', 'Subtitle', 'Subtitles', { text: 'This is what was said.', font: 'Inter-600', size: 0.048, y: 0.88, box: { color: '#000000', opacity: 0.62, padding: 0.25, radius: 0.18 }, animOut: null }),
  preset('subsoft', 'Soft subtitle', 'Subtitles', { text: 'A line without a box', font: 'Inter-600', size: 0.052, y: 0.88, shadow: strong, animOut: null }),
  preset('subyellow', 'Yellow subtitle', 'Subtitles', { text: 'Easy to read anywhere', font: 'Poppins-700', size: 0.052, y: 0.88, color: '#ffe14d', stroke: { color: '#000000', width: 0.07 }, animOut: null }),

  preset('subscribe', 'Subscribe', 'Social', { text: 'Subscribe', font: 'Inter-800', size: 0.055, uppercase: true, letterSpacing: 0.04, y: 0.67, box: { color: '#e5173f', opacity: 1, padding: 0.5, radius: 0.3 }, animIn: { type: 'pop', duration: 0.45 } }, true),
  preset('like', 'Like and follow', 'Social', { text: '👍 Like and follow', font: 'Poppins-700', size: 0.05, y: 0.68, color: '#14161b', box: { color: '#ffffff', opacity: 1, padding: 0.5, radius: 0.9 }, animIn: { type: 'pop', duration: 0.45 } }, true),
  preset('handle', 'Channel handle', 'Social', { text: '@yourchannel', font: 'Poppins-500', size: 0.04, x: 0.86, y: 0.08, shadow: strong, animIn: { type: 'fade', duration: 0.5 } }),
  preset('shorts', 'Shorts bold', 'Social', { text: 'Wait for it', font: 'Montserrat-800', size: 0.085, uppercase: true, color: '#ffd83d', stroke: { color: '#000000', width: 0.11 }, shadow: soft, y: 0.68, animIn: { type: 'pop', duration: 0.35 } }),
  preset('sticker', 'Sticker', 'Social', { text: 'New!', font: 'ArchivoBlack-400', size: 0.09, color: '#111111', rotation: -7, box: { color: '#ffd83d', opacity: 1, padding: 0.34, radius: 0.34 }, shadow: null, animIn: { type: 'spin', duration: 0.5 } }),

  preset('neon', 'Neon', 'Creative', { text: 'Night drive', font: 'Pacifico-400', size: 0.12, color: '#ffffff', stroke: { color: '#8df6ff', width: 0.018 }, shadow: glow('#18d8ff'), animIn: { type: 'fade', duration: 0.6 } }),
  preset('neonpink', 'Pink neon', 'Creative', { text: 'After hours', font: 'Montserrat-800', size: 0.11, uppercase: true, letterSpacing: 0.05, color: '#ffe6f6', shadow: glow('#ff2fa0', 0.6), animIn: { type: 'blur', duration: 0.6 } }),
  preset('typewriter', 'Typewriter', 'Creative', { text: 'It started with an idea_', font: 'RobotoMono-500', size: 0.055, color: '#d9ffe3', box: { color: '#08130d', opacity: 0.86, padding: 0.4, radius: 0.12 }, animIn: { type: 'typewriter', duration: 1.5 } }),
  preset('comic', 'Comic pop', 'Creative', { text: 'BOOM!', font: 'Bangers-400', size: 0.17, color: '#ffdd33', stroke: { color: '#161616', width: 0.07 }, shadow: hard('#161616', 0.07), rotation: -4, animIn: { type: 'pop', duration: 0.4 } }),
  preset('retro', 'Retro', 'Creative', { text: 'Summer ’86', font: 'ArchivoBlack-400', size: 0.12, color: '#ffe9c7', shadow: hard('#e2543e', 0.07), animIn: { type: 'slideUp', duration: 0.5 } }),
  preset('handwritten', 'Handwritten', 'Creative', { text: 'our little secret', font: 'Caveat-700', size: 0.13, shadow: strong, animIn: { type: 'wipe', duration: 1.1 } }),
  preset('callout', 'Callout', 'Creative', { text: 'Look here!', font: 'Caveat-700', size: 0.085, color: '#161616', rotation: -3, box: { color: '#ffef5e', opacity: 1, padding: 0.22, radius: 0.16 }, animIn: { type: 'zoomIn', duration: 0.35 } }),
  preset('quote', 'Quote', 'Creative', { text: '“Start small,\nbut start today.”', font: 'Lora-500', size: 0.07, lineHeight: 1.4, shadow: strong, animIn: { type: 'rise', duration: 0.7 } }),
  preset('glitch', 'Signal', 'Creative', { text: 'No signal', font: 'Oswald-600', size: 0.14, uppercase: true, letterSpacing: 0.06, shadow: { color: '#ff2d6f', blur: 0, x: -0.05, y: 0.01, opacity: 0.95 }, stroke: { color: '#19e6ff', width: 0.012 }, animIn: { type: 'slideLeft', duration: 0.25 } }),
  preset('count', 'Big number', 'Creative', { text: '3', font: 'BebasNeue-400', size: 0.4, shadow: soft, animIn: { type: 'zoomOut', duration: 0.5 } }),
];
