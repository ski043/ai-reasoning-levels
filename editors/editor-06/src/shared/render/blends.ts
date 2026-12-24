import type { BlendMode } from '../types';

export interface BlendInfo { id: BlendMode; name: string; category: string }
export const BLEND_MODES: BlendInfo[] = [
  { id: 'normal', name: 'Normal', category: 'Normal' },
  { id: 'darken', name: 'Darken', category: 'Darker' },
  { id: 'multiply', name: 'Multiply', category: 'Darker' },
  { id: 'color-burn', name: 'Colour burn', category: 'Darker' },
  { id: 'lighten', name: 'Lighten', category: 'Lighter' },
  { id: 'screen', name: 'Screen', category: 'Lighter' },
  { id: 'color-dodge', name: 'Colour dodge', category: 'Lighter' },
  { id: 'add', name: 'Add', category: 'Lighter' },
  { id: 'overlay', name: 'Overlay', category: 'Contrast' },
  { id: 'soft-light', name: 'Soft light', category: 'Contrast' },
  { id: 'hard-light', name: 'Hard light', category: 'Contrast' },
  { id: 'difference', name: 'Difference', category: 'Difference' },
  { id: 'exclusion', name: 'Exclusion', category: 'Difference' },
  { id: 'hue', name: 'Hue', category: 'Colour' },
  { id: 'saturation', name: 'Saturation', category: 'Colour' },
  { id: 'color', name: 'Colour', category: 'Colour' },
  { id: 'luminosity', name: 'Brightness', category: 'Colour' },
];
