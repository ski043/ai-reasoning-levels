import type { ColorGrade } from './types.ts';

export interface ColorPreset {
  id: string;
  name: string;
  swatch: [string, string];
  grade: ColorGrade;
}

export const COLOR_PRESETS: ColorPreset[] = [
  {
    id: 'natural',
    name: 'Natural',
    swatch: ['#525866', '#9aa3b5'],
    grade: {
      preset: 'natural',
      brightness: 0,
      contrast: 1,
      saturation: 1,
      temperature: 0,
      blur: 0,
      vignette: 0,
    },
  },
  {
    id: 'crisp-youtube',
    name: 'Crisp Studio',
    swatch: ['#2563eb', '#f59e0b'],
    grade: {
      preset: 'crisp-youtube',
      brightness: 0.03,
      contrast: 1.12,
      saturation: 1.18,
      temperature: 0.08,
      blur: 0,
      vignette: 0.15,
    },
  },
  {
    id: 'cinematic-teal',
    name: 'Cinematic',
    swatch: ['#0f766e', '#ea580c'],
    grade: {
      preset: 'cinematic-teal',
      brightness: -0.02,
      contrast: 1.18,
      saturation: 1.08,
      temperature: -0.18,
      blur: 0,
      vignette: 0.35,
    },
  },
  {
    id: 'warm-golden',
    name: 'Golden Hour',
    swatch: ['#d97706', '#fde68a'],
    grade: {
      preset: 'warm-golden',
      brightness: 0.04,
      contrast: 1.08,
      saturation: 1.22,
      temperature: 0.38,
      blur: 0,
      vignette: 0.2,
    },
  },
  {
    id: 'moody-dark',
    name: 'Moody',
    swatch: ['#1e293b', '#64748b'],
    grade: {
      preset: 'moody-dark',
      brightness: -0.08,
      contrast: 1.28,
      saturation: 0.78,
      temperature: -0.12,
      blur: 0,
      vignette: 0.45,
    },
  },
  {
    id: 'bw-film',
    name: 'B&W Film',
    swatch: ['#18181b', '#e4e4e7'],
    grade: {
      preset: 'bw-film',
      brightness: 0,
      contrast: 1.25,
      saturation: 0,
      temperature: 0,
      blur: 0,
      vignette: 0.3,
    },
  },
  {
    id: 'vintage-fade',
    name: 'Vintage',
    swatch: ['#92400e', '#d6d3d1'],
    grade: {
      preset: 'vintage-fade',
      brightness: 0.05,
      contrast: 0.9,
      saturation: 0.72,
      temperature: 0.25,
      blur: 0,
      vignette: 0.38,
    },
  },
  {
    id: 'cool-tech',
    name: 'Cool Tech',
    swatch: ['#0284c7', '#38bdf8'],
    grade: {
      preset: 'cool-tech',
      brightness: 0.01,
      contrast: 1.15,
      saturation: 1.12,
      temperature: -0.35,
      blur: 0,
      vignette: 0.18,
    },
  },
];

export function hasActiveColorGrade(grade?: ColorGrade | null): boolean {
  if (!grade) return false;
  return (
    Math.abs(grade.brightness ?? 0) > 1e-4 ||
    Math.abs((grade.contrast ?? 1) - 1) > 1e-4 ||
    Math.abs((grade.saturation ?? 1) - 1) > 1e-4 ||
    Math.abs(grade.temperature ?? 0) > 1e-4 ||
    (grade.blur ?? 0) > 1e-4 ||
    (grade.vignette ?? 0) > 1e-4
  );
}
