import type { CaptionStyle } from '../../../../shared/types.ts';

export interface CaptionPreset {
  id: string;
  name: string;
  style: CaptionStyle;
}

const outline = { color: '#000000', width: 0.09 };
const shade = { color: '#000000', blur: 0.18, x: 0, y: 0.06, opacity: 0.55 };
const base = { y: 0.82, size: 0.055, color: '#ffffff', uppercase: false, letterSpacing: 0, lineHeight: 1.2, box: null, stroke: null, shadow: null };

export const CAPTION_PRESETS: CaptionPreset[] = [
  { id: 'highlight', name: 'Highlight', style: { ...base, font: 'Montserrat-800', highlight: '#ffd83d', mode: 'highlight', stroke: outline, shadow: shade } },
  { id: 'clean', name: 'Clean', style: { ...base, font: 'Inter-600', size: 0.05, mode: 'block', shadow: { color: '#000000', blur: 0.16, x: 0, y: 0.05, opacity: 0.9 } } },
  { id: 'boxed', name: 'Boxed', style: { ...base, font: 'Inter-600', size: 0.047, y: 0.86, mode: 'block', box: { color: '#000000', opacity: 0.68, padding: 0.28, radius: 0.18 } } },
  { id: 'oneword', name: 'One word', style: { ...base, font: 'Anton-400', size: 0.075, y: 0.68, color: '#ffffff', mode: 'word', uppercase: true, stroke: { color: '#000000', width: 0.08 }, shadow: shade, highlight: '#ffd83d' } },
  { id: 'build', name: 'Build up', style: { ...base, font: 'Poppins-700', size: 0.058, mode: 'build', stroke: outline, highlight: '#ffd83d' } },
  { id: 'lime', name: 'Lime pop', style: { ...base, font: 'ArchivoBlack-400', size: 0.056, uppercase: true, mode: 'highlight', highlight: '#8dff5a', stroke: { color: '#10130f', width: 0.11 }, shadow: shade } },
  { id: 'tall', name: 'Tall caps', style: { ...base, font: 'BebasNeue-400', size: 0.078, uppercase: true, letterSpacing: 0.03, mode: 'highlight', highlight: '#ff6a4d', shadow: { color: '#000000', blur: 0.2, x: 0, y: 0.06, opacity: 0.85 } } },
  { id: 'comic', name: 'Comic', style: { ...base, font: 'Bangers-400', size: 0.07, mode: 'highlight', highlight: '#ff5d8f', stroke: { color: '#141414', width: 0.1 } } },
  { id: 'paper', name: 'Paper', style: { ...base, font: 'Lora-500', size: 0.048, color: '#1a1712', highlight: '#c2410c', mode: 'highlight', box: { color: '#f6efe2', opacity: 0.96, padding: 0.32, radius: 0.14 } } },
  { id: 'terminal', name: 'Terminal', style: { ...base, font: 'RobotoMono-500', size: 0.045, color: '#c9ffd8', highlight: '#ffffff', mode: 'build', box: { color: '#07120b', opacity: 0.88, padding: 0.35, radius: 0.1 } } },
];
