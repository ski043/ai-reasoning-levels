import type { Project } from '../model/types.ts';

/**
 * Looks are colour cubes calculated from a short recipe. The cube is identical
 * in the browser and on the server, and imported .cube files work the same way.
 */
export interface LookRecipe {
  id: string;
  label: string;
  group: 'Natural' | 'Cinema' | 'Film' | 'Vintage' | 'Mood' | 'Mono';
  warmth?: number;
  tint?: number;
  contrast?: number;
  saturation?: number;
  fade?: number;
  brightness?: number;
  shadows?: readonly [number, number, number];
  highlights?: readonly [number, number, number];
  /** Pulls blues and greens towards teal and skin towards orange. */
  teal?: number;
  /** Weights for black and white. */
  mono?: readonly [number, number, number];
  toned?: readonly [number, number, number];
  greens?: number;
}

export const LOOKS: readonly LookRecipe[] = [
  { id: 'clean', label: 'Clean', group: 'Natural', contrast: 0.18, saturation: 0.08, brightness: 0.03 },
  { id: 'daylight', label: 'Daylight', group: 'Natural', warmth: 0.12, contrast: 0.12, saturation: 0.12, brightness: 0.05 },
  { id: 'golden', label: 'Golden hour', group: 'Natural', warmth: 0.34, contrast: 0.12, saturation: 0.1, highlights: [0.06, 0.03, -0.05] },
  { id: 'fresh', label: 'Fresh', group: 'Natural', warmth: -0.1, contrast: 0.1, saturation: 0.18, brightness: 0.05, greens: 0.15 },
  { id: 'vivid', label: 'Vivid', group: 'Natural', contrast: 0.25, saturation: 0.38 },
  { id: 'soft', label: 'Soft skin', group: 'Natural', warmth: 0.07, contrast: -0.14, saturation: -0.04, fade: 0.12, brightness: 0.05 },
  { id: 'blockbuster', label: 'Blockbuster', group: 'Cinema', contrast: 0.32, saturation: 0.06, teal: 0.75, shadows: [-0.05, 0.01, 0.05] },
  { id: 'tealrust', label: 'Teal & rust', group: 'Cinema', contrast: 0.2, saturation: -0.05, teal: 1, shadows: [-0.04, 0.03, 0.05], highlights: [0.07, 0.02, -0.05] },
  { id: 'nightcity', label: 'Night city', group: 'Cinema', warmth: -0.25, contrast: 0.35, saturation: 0.1, shadows: [-0.02, 0, 0.08], teal: 0.4 },
  { id: 'thriller', label: 'Thriller', group: 'Cinema', warmth: -0.2, contrast: 0.3, saturation: -0.35, shadows: [-0.03, 0.02, 0.03] },
  { id: 'desert', label: 'Desert', group: 'Cinema', warmth: 0.38, contrast: 0.22, saturation: -0.12, shadows: [0.05, 0.02, -0.03] },
  { id: 'noon', label: 'High noon', group: 'Cinema', warmth: 0.2, contrast: 0.45, saturation: -0.2, brightness: 0.04 },
  { id: 'portra', label: 'Portrait film', group: 'Film', warmth: 0.12, contrast: 0.06, saturation: -0.03, fade: 0.14, shadows: [0, 0.015, 0.02], highlights: [0.04, 0.02, 0] },
  { id: 'chrome', label: 'Slide film', group: 'Film', contrast: 0.34, saturation: 0.24, warmth: 0.06, shadows: [0, -0.01, 0.03] },
  { id: 'greenfilm', label: 'Green film', group: 'Film', tint: -0.16, contrast: 0.12, fade: 0.16, shadows: [-0.01, 0.04, 0.02], greens: -0.2 },
  { id: 'instant', label: 'Instant', group: 'Film', warmth: 0.16, contrast: -0.04, fade: 0.32, saturation: -0.08, shadows: [0.03, 0.01, 0.06], highlights: [0.05, 0.04, -0.03] },
  { id: 'expired', label: 'Expired roll', group: 'Film', tint: 0.12, contrast: 0.1, fade: 0.28, shadows: [0.07, 0, 0.06], highlights: [0.03, 0.05, -0.06], saturation: -0.1 },
  { id: 'seventies', label: 'Seventies', group: 'Vintage', warmth: 0.32, contrast: 0.02, saturation: -0.16, fade: 0.3, shadows: [0.06, 0.03, -0.02] },
  { id: 'eighties', label: 'Eighties', group: 'Vintage', contrast: 0.2, saturation: 0.3, shadows: [0.05, -0.02, 0.09], highlights: [0.05, -0.01, 0.03] },
  { id: 'postcard', label: 'Postcard', group: 'Vintage', warmth: 0.1, contrast: -0.1, saturation: 0.12, fade: 0.26, highlights: [0.03, 0.03, -0.04] },
  { id: 'sepia', label: 'Sepia', group: 'Vintage', mono: [0.35, 0.5, 0.15], toned: [1.08, 0.94, 0.74], contrast: 0.08, fade: 0.12 },
  { id: 'dream', label: 'Dream', group: 'Mood', warmth: 0.06, tint: 0.14, contrast: -0.16, saturation: 0.05, fade: 0.2, brightness: 0.08, highlights: [0.04, 0, 0.06] },
  { id: 'moody', label: 'Moody', group: 'Mood', warmth: -0.06, contrast: 0.22, saturation: -0.28, brightness: -0.08, fade: 0.1, greens: -0.3 },
  { id: 'arctic', label: 'Arctic', group: 'Mood', warmth: -0.4, contrast: 0.12, saturation: -0.18, brightness: 0.06 },
  { id: 'neon', label: 'Neon', group: 'Mood', contrast: 0.4, saturation: 0.42, shadows: [0.05, -0.03, 0.12], highlights: [-0.03, 0.04, 0.06] },
  { id: 'forest', label: 'Forest', group: 'Mood', warmth: 0.02, contrast: 0.2, saturation: -0.12, greens: -0.35, shadows: [-0.01, 0.03, 0.01], brightness: -0.04 },
  { id: 'mono', label: 'Mono', group: 'Mono', mono: [0.3, 0.59, 0.11], contrast: 0.12 },
  { id: 'noir', label: 'Noir', group: 'Mono', mono: [0.45, 0.45, 0.1], contrast: 0.6, brightness: -0.04 },
  { id: 'silver', label: 'Silver', group: 'Mono', mono: [0.25, 0.6, 0.15], contrast: 0.05, fade: 0.2, toned: [0.98, 1, 1.04] },
  { id: 'redfilter', label: 'Red filter', group: 'Mono', mono: [0.8, 0.25, -0.05], contrast: 0.3 },
];

export const LOOK_SIZE = 33;
const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);

export function applyLook(look: LookRecipe, r: number, g: number, b: number): [number, number, number] {
  const w = look.warmth ?? 0;
  const t = look.tint ?? 0;
  let c = [r * (1 + 0.22 * w + 0.06 * t), g * (1 + 0.02 * w - 0.14 * t), b * (1 - 0.3 * w + 0.06 * t)];
  const lum = (x: number[]) => 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2];
  if (look.brightness) c = c.map((x) => x + look.brightness! * 4 * x * (1 - x) * 0.6);
  if (look.contrast) {
    const k = look.contrast;
    c = c.map((x) => {
      const y = clamp01(x);
      return k > 0 ? x + (y * y * (3 - 2 * y) - x) * k : x + (0.5 + (x - 0.5) * 0.45 - x) * -k;
    });
  }
  if (look.mono) {
    const y = clamp01(look.mono[0] * c[0] + look.mono[1] * c[1] + look.mono[2] * c[2]);
    c = [y, y, y];
  }
  if (look.teal) {
    const y = lum(c);
    const warm = c[0] - c[2];
    const push = look.teal * (warm > 0 ? 0.16 : 0.2) * Math.min(1, Math.abs(warm) * 2.2);
    if (warm > 0) c = [c[0] + push * 0.5, c[1] + push * 0.04, c[2] - push * 0.5];
    else c = [c[0] - push * 0.6, c[1] + push * 0.18, c[2] + push * 0.18];
    const shift = y - lum(c);
    c = c.map((x) => x + shift * 0.6);
  }
  if (look.greens) {
    const green = Math.max(0, c[1] - Math.max(c[0], c[2]));
    c = [c[0] - green * look.greens * 0.4, c[1] + green * look.greens, c[2] - green * look.greens * 0.2];
  }
  if (look.shadows || look.highlights) {
    const y = clamp01(lum(c));
    const lo = (1 - y) ** 2;
    const hi = y ** 2;
    c = c.map((x, i) => x + (look.shadows?.[i] ?? 0) * lo + (look.highlights?.[i] ?? 0) * hi);
  }
  if (look.saturation) {
    const y = lum(c);
    c = c.map((x) => y + (x - y) * (1 + look.saturation!));
  }
  if (look.toned) c = c.map((x, i) => x * look.toned![i]);
  if (look.fade) c = c.map((x) => x * (1 - 0.24 * look.fade!) + 0.14 * look.fade!);
  return [clamp01(c[0]), clamp01(c[1]), clamp01(c[2])];
}

export interface Cube {
  size: number;
  /** size² × size RGBA pixels, one blue slice next to the other. */
  pixels: Uint8Array;
}

export function buildCube(size: number, at: (r: number, g: number, b: number) => readonly [number, number, number]): Cube {
  const pixels = new Uint8Array(size * size * size * 4);
  const top = size - 1;
  for (let g = 0; g < size; g++) {
    for (let b = 0; b < size; b++) {
      for (let r = 0; r < size; r++) {
        const [x, y, z] = at(r / top, g / top, b / top);
        const o = (g * size * size + b * size + r) * 4;
        pixels[o] = Math.round(x * 255);
        pixels[o + 1] = Math.round(y * 255);
        pixels[o + 2] = Math.round(z * 255);
        pixels[o + 3] = 255;
      }
    }
  }
  return { size, pixels };
}

const recipes = new Map(LOOKS.map((l) => [l.id, l]));

export function lookCube(id: string, luts: Project['luts']): Cube | null {
  const recipe = recipes.get(id);
  if (recipe) return buildCube(LOOK_SIZE, (r, g, b) => applyLook(recipe, r, g, b));
  const lut = luts?.find((l) => l.id === id);
  if (!lut) return null;
  const { size } = lut;
  const raw = Uint8Array.from(atob(lut.data), (c) => c.charCodeAt(0));
  if (!(size >= 2 && size <= 65) || raw.length < size ** 3 * 3) return null;
  return buildCube(size, (r, g, b) => {
    const top = size - 1;
    const o = (Math.round(b * top) * size * size + Math.round(g * top) * size + Math.round(r * top)) * 3;
    return [raw[o] / 255, raw[o + 1] / 255, raw[o + 2] / 255];
  });
}

/** Reads an Adobe/Resolve .cube file. */
export function parseCubeFile(text: string): { size: number; data: string } {
  let size = 0;
  let min = [0, 0, 0];
  let max = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^LUT_3D_SIZE/i.test(line)) size = Number(line.split(/\s+/)[1]);
    else if (/^LUT_1D_SIZE/i.test(line)) throw new Error('This file has a one-dimensional table. Please use a 3D .cube file.');
    else if (/^DOMAIN_MIN/i.test(line)) min = line.split(/\s+/).slice(1, 4).map(Number);
    else if (/^DOMAIN_MAX/i.test(line)) max = line.split(/\s+/).slice(1, 4).map(Number);
    else if (/^[-\d.]/.test(line)) values.push(...line.split(/\s+/).slice(0, 3).map(Number));
  }
  if (!Number.isInteger(size) || size < 2 || size > 65 || values.length !== size ** 3 * 3 || values.some((v) => !Number.isFinite(v))) {
    throw new Error('This is not a valid 3D .cube file.');
  }
  // Large cubes are thinned out so that projects stay small.
  const target = Math.min(size, 33);
  const bytes = new Uint8Array(target ** 3 * 3);
  const at = (r: number, g: number, b: number, k: number) => values[(b * size * size + g * size + r) * 3 + k];
  for (let b = 0; b < target; b++) for (let g = 0; g < target; g++) for (let r = 0; r < target; r++) {
    const f = [r, g, b].map((n) => (n / (target - 1)) * (size - 1));
    const lo = f.map(Math.floor);
    const hi = lo.map((n) => Math.min(size - 1, n + 1));
    const w = f.map((n, i) => n - lo[i]);
    for (let k = 0; k < 3; k++) {
      let sum = 0;
      for (let corner = 0; corner < 8; corner++) {
        const pick = [corner & 1, (corner >> 1) & 1, (corner >> 2) & 1];
        const weight = pick.reduce((p, on, i) => p * (on ? w[i] : 1 - w[i]), 1);
        if (weight > 0) sum += weight * at(pick[0] ? hi[0] : lo[0], pick[1] ? hi[1] : lo[1], pick[2] ? hi[2] : lo[2], k);
      }
      const scaled = (sum - min[k]) / Math.max(1e-6, max[k] - min[k]);
      bytes[(b * target * target + g * target + r) * 3 + k] = Math.round(clamp01(scaled) * 255);
    }
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { size: target, data: btoa(binary) };
}
