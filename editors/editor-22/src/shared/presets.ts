// Built-in styles offered by the editor.
import type { ExportQuality, Highlight, Keyframes, Title, TransitionType } from './model.ts';

export type TitleStyle = Omit<Title, 'id' | 'start' | 'end' | 'text'>;

export interface TitlePreset {
  id: string;
  name: string;
  sample: string;
  duration: number;
  style: TitleStyle;
}

const base = { x: 0.5, y: 0.5, color: '#ffffff', align: 'center' as const, maxWidth: 0.9 };

export const TITLE_PRESETS: TitlePreset[] = [
  {
    id: 'clean',
    name: 'Clean',
    sample: 'Your title',
    duration: 3,
    style: { ...base, size: 0.09, font: 'inter', weight: 700, shadow: { color: 'rgba(0,0,0,0.55)', blur: 0.18, x: 0, y: 0.04 }, animIn: { type: 'fade', duration: 0.35 }, animOut: { type: 'fade', duration: 0.3 } },
  },
  {
    id: 'headline',
    name: 'Headline',
    sample: 'BIG NEWS',
    duration: 3,
    style: { ...base, size: 0.16, font: 'anton', weight: 400, uppercase: true, letterSpacing: 0.01, shadow: { color: 'rgba(0,0,0,0.45)', blur: 0.1, x: 0, y: 0.05 }, animIn: { type: 'pop', duration: 0.45 }, animOut: { type: 'fade', duration: 0.2 } },
  },
  {
    id: 'outline',
    name: 'Outline Pop',
    sample: 'Watch this!',
    duration: 2.5,
    style: { ...base, size: 0.11, font: 'montserrat', weight: 900, color: '#ffe14a', stroke: { color: '#111111', width: 0.09 }, shadow: { color: 'rgba(0,0,0,0.5)', blur: 0.02, x: 0, y: 0.09 }, animIn: { type: 'pop', duration: 0.4 } },
  },
  {
    id: 'lower-third',
    name: 'Lower Third',
    sample: 'Alex Morgan\nProduct Designer',
    duration: 4,
    style: { ...base, x: 0.24, y: 0.8, size: 0.05, font: 'inter', weight: 600, align: 'left', lineHeight: 1.35, box: { color: 'rgba(12,14,18,0.82)', padding: 0.55, radius: 0.18 }, animIn: { type: 'slide-right', duration: 0.5 }, animOut: { type: 'fade', duration: 0.35 } },
  },
  {
    id: 'label',
    name: 'Label',
    sample: 'Step 1',
    duration: 3,
    style: { ...base, y: 0.14, size: 0.06, font: 'space-grotesk', weight: 700, color: '#101014', box: { color: '#ffd23f', padding: 0.45, radius: 0.55 }, animIn: { type: 'slide-down', duration: 0.4 } },
  },
  {
    id: 'subtitle',
    name: 'Subtitle',
    sample: 'This is what I mean.',
    duration: 3,
    style: { ...base, y: 0.86, size: 0.052, font: 'inter', weight: 600, box: { color: 'rgba(0,0,0,0.66)', padding: 0.3, radius: 0.22, perLine: true } },
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    sample: 'THE JOURNEY',
    duration: 4,
    style: { ...base, size: 0.075, font: 'montserrat', weight: 400, uppercase: true, letterSpacing: 0.42, animIn: { type: 'blur', duration: 1.1 }, animOut: { type: 'blur', duration: 0.8 } },
  },
  {
    id: 'elegant',
    name: 'Elegant',
    sample: 'A quiet morning',
    duration: 3.5,
    style: { ...base, size: 0.09, font: 'playfair', weight: 400, italic: true, shadow: { color: 'rgba(0,0,0,0.5)', blur: 0.25, x: 0, y: 0.02 }, animIn: { type: 'slide-up', duration: 0.8 }, animOut: { type: 'fade', duration: 0.5 } },
  },
  {
    id: 'neon',
    name: 'Neon',
    sample: 'Night mode',
    duration: 3,
    style: { ...base, size: 0.11, font: 'pacifico', weight: 400, color: '#ffd9fb', shadow: { color: '#ff2bd1', blur: 0.45, x: 0, y: 0 }, animIn: { type: 'blur', duration: 0.5 } },
  },
  {
    id: 'comic',
    name: 'Comic',
    sample: 'BOOM!',
    duration: 2,
    style: { ...base, size: 0.2, font: 'bangers', weight: 400, color: '#ff5a36', color2: '#ffc93c', stroke: { color: '#ffffff', width: 0.06 }, shadow: { color: 'rgba(0,0,0,0.6)', blur: 0, x: 0.05, y: 0.06 }, rotation: -6, animIn: { type: 'bounce', duration: 0.7 } },
  },
  {
    id: 'typewriter',
    name: 'Typewriter',
    sample: 'Once upon a time...',
    duration: 4,
    style: { ...base, size: 0.06, font: 'jetbrains', weight: 700, shadow: { color: 'rgba(0,0,0,0.6)', blur: 0.12, x: 0, y: 0.04 }, animIn: { type: 'typewriter', duration: 1.6 } },
  },
  {
    id: 'marker',
    name: 'Handwritten',
    sample: 'note to self',
    duration: 3,
    style: { ...base, size: 0.1, font: 'marker', weight: 400, color: '#ffffff', rotation: -3, shadow: { color: 'rgba(0,0,0,0.55)', blur: 0.08, x: 0.02, y: 0.04 }, animIn: { type: 'wipe', duration: 0.8 } },
  },
  {
    id: 'stat',
    name: 'Big Number',
    sample: '10,000',
    duration: 3,
    style: { ...base, size: 0.28, font: 'archivo-black', weight: 400, color: '#ffffff', color2: '#8fd3ff', shadow: { color: 'rgba(0,0,0,0.35)', blur: 0.1, x: 0, y: 0.04 }, animIn: { type: 'zoom', duration: 0.6 } },
  },
  {
    id: 'end-card',
    name: 'End Card',
    sample: 'Thanks for watching\nSubscribe for more',
    duration: 5,
    style: { ...base, size: 0.075, font: 'poppins', weight: 800, lineHeight: 1.45, box: { color: 'rgba(18,20,26,0.9)', padding: 0.8, radius: 0.3 }, animIn: { type: 'slide-up', duration: 0.6 } },
  },
];

export interface CaptionPreset {
  id: string;
  name: string;
  style: Partial<TitleStyle> & { highlight?: Highlight | null };
  /** Words per caption. */
  maxWords: number;
}

export const CAPTION_PRESETS: CaptionPreset[] = [
  {
    id: 'karaoke',
    name: 'Karaoke',
    maxWords: 5,
    style: { x: 0.5, y: 0.76, size: 0.066, color: '#ffffff', font: 'montserrat', weight: 900, uppercase: true, stroke: { color: '#0b0b0d', width: 0.09 }, shadow: { color: 'rgba(0,0,0,0.45)', blur: 0.05, x: 0, y: 0.08 }, highlight: { color: '#ffd60a', style: 'color' }, maxWidth: 0.86 },
  },
  {
    id: 'boxed',
    name: 'Highlight Box',
    maxWords: 4,
    style: { x: 0.5, y: 0.76, size: 0.064, color: '#ffffff', font: 'poppins', weight: 800, stroke: { color: '#14141a', width: 0.06 }, highlight: { color: '#7c3cff', style: 'box' }, maxWidth: 0.86 },
  },
  {
    id: 'pop',
    name: 'Word Pop',
    maxWords: 3,
    style: { x: 0.5, y: 0.7, size: 0.09, color: '#ffffff', font: 'anton', weight: 400, uppercase: true, stroke: { color: '#000000', width: 0.08 }, highlight: { color: '#3dff8b', style: 'grow' }, maxWidth: 0.86 },
  },
  {
    id: 'reveal',
    name: 'Reveal',
    maxWords: 6,
    style: { x: 0.5, y: 0.8, size: 0.058, color: '#ffffff', font: 'inter', weight: 700, shadow: { color: 'rgba(0,0,0,0.8)', blur: 0.16, x: 0, y: 0.03 }, highlight: { color: '#6ee7ff', style: 'reveal' }, maxWidth: 0.84 },
  },
  {
    id: 'classic',
    name: 'Classic',
    maxWords: 8,
    style: { x: 0.5, y: 0.87, size: 0.048, color: '#ffffff', font: 'inter', weight: 600, box: { color: 'rgba(0,0,0,0.68)', padding: 0.3, radius: 0.2, perLine: true }, highlight: null, maxWidth: 0.82 },
  },
];

export const TRANSITIONS: { type: TransitionType; name: string }[] = [
  { type: 'crossfade', name: 'Cross Dissolve' },
  { type: 'dip-black', name: 'Dip to Black' },
  { type: 'dip-white', name: 'Dip to White' },
  { type: 'flash', name: 'Flash' },
  { type: 'blur', name: 'Blur' },
  { type: 'zoom-in', name: 'Zoom In' },
  { type: 'zoom-out', name: 'Zoom Out' },
  { type: 'wipe-left', name: 'Wipe Left' },
  { type: 'wipe-right', name: 'Wipe Right' },
  { type: 'wipe-up', name: 'Wipe Up' },
  { type: 'wipe-down', name: 'Wipe Down' },
  { type: 'slide-left', name: 'Slide Left' },
  { type: 'slide-right', name: 'Slide Right' },
  { type: 'slide-up', name: 'Slide Up' },
  { type: 'push-left', name: 'Push Left' },
  { type: 'push-up', name: 'Push Up' },
  { type: 'circle', name: 'Circle Reveal' },
  { type: 'spin', name: 'Spin' },
];

export const SIZE_PRESETS: { id: string; name: string; width: number; height: number; hint: string }[] = [
  { id: '1080p', name: 'Landscape 16:9', width: 1920, height: 1080, hint: 'YouTube' },
  { id: '2160p', name: '4K 16:9', width: 3840, height: 2160, hint: 'YouTube 4K' },
  { id: '720p', name: 'HD 16:9', width: 1280, height: 720, hint: 'Small files' },
  { id: '1440p', name: 'QHD 16:9', width: 2560, height: 1440, hint: 'Sharp' },
  { id: 'vertical', name: 'Vertical 9:16', width: 1080, height: 1920, hint: 'Shorts, Reels' },
  { id: 'square', name: 'Square 1:1', width: 1080, height: 1080, hint: 'Feed' },
  { id: 'portrait', name: 'Portrait 4:5', width: 1080, height: 1350, hint: 'Feed' },
  { id: 'classic', name: 'Classic 4:3', width: 1440, height: 1080, hint: 'Retro' },
  { id: 'cinema', name: 'Cinema 21:9', width: 2560, height: 1080, hint: 'Wide' },
];

export const FPS_PRESETS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];

export const EXPORT_QUALITIES: Record<ExportQuality, { label: string; hint: string; crf: number; preset: string; audioKbps: number }> = {
  draft: { label: 'Draft', hint: 'Fast, small file', crf: 27, preset: 'veryfast', audioKbps: 128 },
  standard: { label: 'Standard', hint: 'Good quality, moderate size', crf: 21, preset: 'fast', audioKbps: 192 },
  high: { label: 'High', hint: 'Recommended for YouTube', crf: 18, preset: 'medium', audioKbps: 256 },
  max: { label: 'Maximum', hint: 'Near lossless, large file', crf: 15, preset: 'slow', audioKbps: 320 },
};

export const DEFAULT_QUALITY: ExportQuality = 'high';

/** Camera moves applied as keyframes over a clip of `duration` seconds. */
export const MOTION_PRESETS: { id: string; name: string; make: (duration: number) => Keyframes }[] = [
  { id: 'push-in', name: 'Slow Push In', make: (d) => ({ scale: [{ t: 0, v: 1 }, { t: d, v: 1.16 }] }) },
  { id: 'pull-out', name: 'Slow Pull Out', make: (d) => ({ scale: [{ t: 0, v: 1.18 }, { t: d, v: 1 }] }) },
  { id: 'punch-in', name: 'Punch In', make: (d) => ({ scale: [{ t: 0, v: 1, e: 'out' }, { t: Math.min(0.25, d / 2), v: 1.22 }] }) },
  { id: 'pan-left', name: 'Pan Left', make: (d) => ({ scale: [{ t: 0, v: 1.2 }], x: [{ t: 0, v: 0.08, e: 'inout' }, { t: d, v: -0.08 }] }) },
  { id: 'pan-right', name: 'Pan Right', make: (d) => ({ scale: [{ t: 0, v: 1.2 }], x: [{ t: 0, v: -0.08, e: 'inout' }, { t: d, v: 0.08 }] }) },
  { id: 'rise', name: 'Rise', make: (d) => ({ scale: [{ t: 0, v: 1.2 }], y: [{ t: 0, v: 0.07, e: 'out' }, { t: d, v: -0.04 }] }) },
  { id: 'shake', name: 'Handheld Shake', make: (d) => shake(d) },
];

function shake(d: number): Keyframes {
  const x: { t: number; v: number }[] = [];
  const y: { t: number; v: number }[] = [];
  const n = Math.min(120, Math.ceil(d * 8));
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * d;
    // Deterministic pseudo-random wobble.
    x.push({ t, v: Math.sin(i * 12.9898) * 0.006 });
    y.push({ t, v: Math.sin(i * 78.233 + 1.3) * 0.006 });
  }
  return { scale: [{ t: 0, v: 1.06 }], x, y };
}
