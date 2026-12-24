// Named looks. Each is a short recipe; colorTable() bakes it into the item's table.
import type { ColorAdjust } from '../types';
import { parseHex } from './env';
import { adjustFunction, clamp01, curveThrough, luma, mix, type ColorFn, type Point, type Rgb } from './grading';

interface Recipe {
  /** Sliders, -100..100 as in the inspector. */
  adjust?: ColorAdjust;
  /** Greyscale with these channel weights, before everything else. */
  mono?: Rgb;
  /** Per colour range: [centre, reach] in degrees of hue, then turn (degrees), saturation and brightness factors. */
  hues?: { at: [number, number]; turn?: number; sat?: number; light?: number }[];
  /** Turns leaves and grass into this colour. */
  foliage?: string;
  /** Tone curves through these points. */
  curve?: Point[]; red?: Point[]; green?: Point[]; blue?: Point[];
  /** Washes of colour in dark, middle and bright parts: [colour, strength 0..1]. */
  dark?: [string, number]; middle?: [string, number]; bright?: [string, number];
}

function toHsl([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (d < 1e-6) return [0, 0, l];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}
function fromHsl([h, s, l]: Rgb): Rgb {
  const a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}

function shiftHues(ranges: NonNullable<Recipe['hues']>): ColorFn {
  return (c) => {
    const [h, s, l] = toHsl(c.map(clamp01) as Rgb);
    if (s <= 0) return c;
    // Next to white and black a trace of colour counts as saturated; it must not get the full change, or edges appear there.
    const colourful = Math.min(1, s * 3, s * (1 - Math.abs(2 * l - 1)) * 6);
    let turn = 0, sat = 1, light = 1;
    for (const r of ranges) {
      const away = Math.abs(((h - r.at[0] + 540) % 360) - 180) / r.at[1];
      if (away >= 1) continue;
      const w = (1 - away * away) ** 2 * colourful;
      turn += (r.turn ?? 0) * w; sat *= mix(1, r.sat ?? 1, w); light *= mix(1, r.light ?? 1, w);
    }
    return fromHsl([(h + turn + 360) % 360, Math.min(1, s * sat), clamp01(l * light)]);
  };
}

function recolourFoliage(hex: string): ColorFn {
  const tint = parseHex(hex).map((v) => v / 255) as Rgb, k = 1.3 / luma(tint);
  return (c) => {
    const green = clamp01((c[1] - Math.max(0.7 * c[0] + 0.3 * c[2], 0.92 * c[2])) * 2.6), y = luma(c) * k;
    return c.map((v, i) => mix(v, clamp01(y * tint[i]), green)) as Rgb;
  };
}

function wash(dark: Recipe['dark'], middle: Recipe['middle'], bright: Recipe['bright']): ColorFn {
  const shift = (w: [string, number] | undefined): Rgb => {
    if (!w) return [0, 0, 0];
    const c = parseHex(w[0]).map((v) => v / 255) as Rgb, y = luma(c);
    return c.map((v) => (v - y) * w[1]) as Rgb;
  };
  const d = shift(dark), m = shift(middle), b = shift(bright);
  return (c) => {
    const y = clamp01(luma(c)), wd = (1 - y) ** 2, wb = y * y, wm = 4 * y * (1 - y);
    return c.map((v, i) => v + d[i] * wd + m[i] * wm + b[i] * wb) as Rgb;
  };
}

function compile(r: Recipe): ColorFn {
  const steps: ColorFn[] = [];
  if (r.mono) { const w = r.mono; steps.push((c) => { const y = c[0] * w[0] + c[1] * w[1] + c[2] * w[2]; return [y, y, y]; }); }
  if (r.foliage) steps.push(recolourFoliage(r.foliage));
  if (r.hues) steps.push(shiftHues(r.hues));
  const adjust = adjustFunction(r.adjust);
  if (adjust) steps.push(adjust);
  const all = r.curve && curveThrough(r.curve);
  if (all) steps.push((c) => c.map(all) as Rgb);
  if (r.red || r.green || r.blue) {
    const same = (x: number) => x, [cr, cg, cb] = [r.red, r.green, r.blue].map((p) => (p ? curveThrough(p) : same));
    steps.push((c) => [cr(c[0]), cg(c[1]), cb(c[2])]);
  }
  if (r.dark || r.middle || r.bright) steps.push(wash(r.dark, r.middle, r.bright));
  return (c) => steps.reduce((v, f) => f(v), c);
}

const SKIN: [number, number] = [24, 26];

const recipes: { id: string; name: string; category: string; recipe: Recipe }[] = [
  // Clean: better, but still looks like the same camera
  { id: 'crisp', name: 'Crisp', category: 'Clean', recipe: { adjust: { contrast: 24, vibrance: 22, blacks: -14, whites: 12 } } },
  { id: 'airy', name: 'Bright and airy', category: 'Clean', recipe: { adjust: { exposure: 13, shadows: 32, highlights: -12, contrast: -12, vibrance: 12, temperature: 5 }, bright: ['#fff0dc', 0.3] } },
  { id: 'vivid', name: 'Vivid', category: 'Clean', recipe: { adjust: { contrast: 18, saturation: 16, vibrance: 38, shadows: 10 }, hues: [{ at: SKIN, sat: 0.86 }] } },
  { id: 'warm-home', name: 'Warm home', category: 'Clean', recipe: { adjust: { temperature: 20, contrast: 10, shadows: 16, vibrance: 10 }, bright: ['#ffdba0', 0.22] } },
  { id: 'clean-cool', name: 'Cool studio', category: 'Clean', recipe: { adjust: { temperature: -14, contrast: 16, vibrance: 8, whites: 10 }, hues: [{ at: SKIN, sat: 1.08 }], dark: ['#28405e', 0.16] } },
  // Film stocks
  { id: 'portrait-160', name: 'Portrait 160', category: 'Film', recipe: { adjust: { exposure: 5, saturation: -10, vibrance: 14 }, curve: [[0, 0.035], [0.2, 0.2], [0.5, 0.53], [0.8, 0.84], [1, 0.975]], hues: [{ at: SKIN, turn: 3, light: 1.04 }, { at: [120, 60], sat: 0.72, turn: -8 }, { at: [215, 50], sat: 0.82, turn: -6 }], dark: ['#2f4f4a', 0.22], bright: ['#ffe2c0', 0.3] } },
  { id: 'golden-400', name: 'Golden 400', category: 'Film', recipe: { adjust: { temperature: 16, contrast: 14, saturation: 6 }, red: [[0, 0.03], [0.5, 0.55], [1, 1]], blue: [[0, 0.06], [0.5, 0.46], [1, 0.9]], hues: [{ at: [105, 55], turn: -20, sat: 0.86 }], bright: ['#ffcf7a', 0.2] } },
  { id: 'street-800', name: 'Street 800', category: 'Film', recipe: { adjust: { contrast: 26, saturation: -8 }, green: [[0, 0.05], [0.5, 0.51], [1, 0.98]], red: [[0, 0.01], [0.5, 0.5], [1, 1]], blue: [[0, 0.055], [0.5, 0.49], [1, 0.93]], dark: ['#1f5a4c', 0.24], bright: ['#ffd9a8', 0.26] } },
  { id: 'slide-50', name: 'Slide 50', category: 'Film', recipe: { adjust: { contrast: 32, saturation: 22, blacks: -10 }, hues: [{ at: [120, 55], sat: 1.12, light: 0.9 }, { at: [215, 50], sat: 1.16, light: 0.88, turn: 4 }, { at: SKIN, sat: 0.88 }] } },
  { id: 'soft-negative', name: 'Soft negative', category: 'Film', recipe: { adjust: { contrast: -22, saturation: -16, shadows: 14 }, curve: [[0, 0.075], [0.25, 0.28], [0.7, 0.74], [1, 0.95]], dark: ['#3d4a66', 0.24], bright: ['#ffeccb', 0.28] } },
  { id: 'cross', name: 'Cross process', category: 'Film', recipe: { adjust: { contrast: 18, saturation: 6 }, red: [[0, 0], [0.25, 0.17], [0.75, 0.86], [1, 1]], green: [[0, 0.02], [0.3, 0.28], [0.7, 0.77], [1, 0.98]], blue: [[0, 0.17], [0.5, 0.47], [1, 0.78]] } },
  // Cinema
  { id: 'teal-orange', name: 'Teal and orange', category: 'Cinema', recipe: { adjust: { contrast: 20, vibrance: 10 }, hues: [{ at: [205, 75], turn: -14, sat: 1.05 }, { at: [115, 50], turn: 28, sat: 0.62 }, { at: SKIN, sat: 1.1, light: 1.02 }], dark: ['#00616e', 0.42], bright: ['#ffb66b', 0.3] } },
  { id: 'blockbuster', name: 'Blockbuster', category: 'Cinema', recipe: { adjust: { contrast: 38, saturation: -14, blacks: -8 }, dark: ['#0a4d6e', 0.36], middle: ['#4a6a78', 0.1], bright: ['#ffd29a', 0.32] } },
  { id: 'drama', name: 'Drama', category: 'Cinema', recipe: { adjust: { exposure: -8, contrast: 42, saturation: -30, highlights: -10 }, dark: ['#22303c', 0.3], hues: [{ at: SKIN, sat: 1.18 }] } },
  { id: 'bleach', name: 'Bleach bypass', category: 'Cinema', recipe: { adjust: { contrast: 52, saturation: -56, whites: 14 }, dark: ['#2c3a40', 0.18] } },
  { id: 'nordic', name: 'Nordic', category: 'Cinema', recipe: { adjust: { temperature: -20, saturation: -34, contrast: 14 }, curve: [[0, 0.03], [0.5, 0.49], [1, 0.97]], dark: ['#274257', 0.34], hues: [{ at: SKIN, sat: 1.2 }] } },
  { id: 'desert', name: 'Desert', category: 'Cinema', recipe: { adjust: { temperature: 30, contrast: 22, saturation: -12 }, hues: [{ at: [210, 60], turn: 5, sat: 0.6, light: 1.1 }, { at: [110, 55], turn: -34, sat: 0.7 }], bright: ['#ffcc80', 0.34], dark: ['#4a2f1c', 0.22] } },
  { id: 'moonlight', name: 'Moonlight', category: 'Cinema', recipe: { adjust: { exposure: -26, temperature: -34, saturation: -38, contrast: 12, highlights: -14 }, dark: ['#132a5c', 0.42], middle: ['#33568f', 0.2] } },
  { id: 'neon-city', name: 'Neon city', category: 'Cinema', recipe: { adjust: { contrast: 28, saturation: 18, blacks: -6 }, hues: [{ at: [55, 45], turn: -22 }, { at: [120, 50], turn: 46, sat: 0.9 }], dark: ['#2a1470', 0.46], middle: ['#a02c9c', 0.13], bright: ['#7df0ff', 0.26] } },
  { id: 'code', name: 'Green code', category: 'Cinema', recipe: { adjust: { contrast: 30, saturation: -36 }, dark: ['#0b4a24', 0.42], middle: ['#4c8f58', 0.2], bright: ['#dcffd6', 0.3] } },
  { id: 'romance', name: 'Romance', category: 'Cinema', recipe: { adjust: { exposure: 6, contrast: -10, saturation: -4, tint: 7 }, curve: [[0, 0.045], [0.5, 0.53], [1, 0.98]], middle: ['#e8879c', 0.13], bright: ['#ffd8d0', 0.36], dark: ['#5a3458', 0.2] } },
  // Vintage
  { id: 'faded-summer', name: 'Faded summer', category: 'Vintage', recipe: { adjust: { temperature: 14, saturation: -18, contrast: -8 }, curve: [[0, 0.11], [0.3, 0.33], [0.7, 0.73], [1, 0.94]], dark: ['#4b3a6b', 0.2], bright: ['#ffe39c', 0.34] } },
  { id: 'super-8', name: 'Super 8', category: 'Vintage', recipe: { adjust: { temperature: 24, contrast: 20, saturation: 4 }, red: [[0, 0.06], [0.5, 0.57], [1, 1]], green: [[0, 0.03], [0.5, 0.5], [1, 0.95]], blue: [[0, 0.07], [0.5, 0.41], [1, 0.76]] } },
  { id: 'instant', name: 'Instant photo', category: 'Vintage', recipe: { adjust: { contrast: 8, saturation: -14, exposure: 5 }, red: [[0, 0.09], [0.5, 0.54], [1, 0.97]], green: [[0, 0.08], [0.5, 0.53], [1, 0.97]], blue: [[0, 0.15], [0.5, 0.52], [1, 0.86]], dark: ['#23506a', 0.18] } },
  { id: 'seventies', name: 'Seventies', category: 'Vintage', recipe: { adjust: { temperature: 20, saturation: -10, contrast: 6 }, curve: [[0, 0.06], [0.5, 0.5], [1, 0.95]], hues: [{ at: [210, 60], turn: 4, sat: 0.58, light: 1.08 }, { at: [115, 55], turn: -30, sat: 0.85 }], middle: ['#c27a34', 0.13], bright: ['#ffdf9e', 0.3] } },
  { id: 'sepia', name: 'Sepia', category: 'Vintage', recipe: { mono: [0.35, 0.55, 0.1], adjust: { contrast: 8 }, curve: [[0, 0.04], [0.5, 0.51], [1, 0.97]], dark: ['#4a2c12', 0.4], middle: ['#a06a34', 0.36], bright: ['#ffe2b0', 0.42] } },
  // Black and white
  { id: 'silver', name: 'Silver', category: 'Black and white', recipe: { mono: [0.3, 0.56, 0.14], adjust: { contrast: 14, whites: 8 } } },
  { id: 'noir', name: 'Noir', category: 'Black and white', recipe: { mono: [0.42, 0.46, 0.12], adjust: { contrast: 72, exposure: -5, blacks: -18 } } },
  { id: 'matte-mono', name: 'Matte mono', category: 'Black and white', recipe: { mono: [0.33, 0.52, 0.15], curve: [[0, 0.12], [0.3, 0.31], [0.7, 0.71], [1, 0.92]], dark: ['#2e3a4a', 0.16] } },
  { id: 'red-filter', name: 'Red filter', category: 'Black and white', recipe: { mono: [0.92, 0.16, -0.08], adjust: { contrast: 34 } } },
  // Creative
  { id: 'autumn', name: 'Autumn', category: 'Creative', recipe: { adjust: { temperature: 10, contrast: 14 }, hues: [{ at: [95, 62], turn: -52, sat: 1.12 }, { at: [205, 55], sat: 0.7 }], bright: ['#ffd6a0', 0.2] } },
  { id: 'mint', name: 'Mint', category: 'Creative', recipe: { adjust: { exposure: 6, contrast: -8, saturation: -12 }, curve: [[0, 0.05], [0.5, 0.54], [1, 0.98]], middle: ['#4fc4a8', 0.15], bright: ['#e2fff4', 0.4], dark: ['#1d5a60', 0.22] } },
  { id: 'berry', name: 'Berry', category: 'Creative', recipe: { adjust: { contrast: 18, saturation: 4, tint: 10 }, dark: ['#4a0f52', 0.4], middle: ['#b04a7c', 0.1], bright: ['#ffd0c0', 0.26] } },
  { id: 'cyber', name: 'Cyber', category: 'Creative', recipe: { adjust: { contrast: 34, saturation: -20 }, dark: ['#001f7a', 0.55], middle: ['#0aa7c8', 0.2], bright: ['#ff9adf', 0.34] } },
  { id: 'infrared', name: 'Infrared', category: 'Creative', recipe: { adjust: { contrast: 12, saturation: 6 }, foliage: '#ff6f9c', hues: [{ at: [205, 45], turn: 6, light: 0.82 }], bright: ['#ffe6f2', 0.2] } },
];

export interface LookInfo { id: string; name: string; category: string }
export const LOOKS: LookInfo[] = recipes.map(({ id, name, category }) => ({ id, name, category }));
export const LOOK_FUNCTIONS: Record<string, ColorFn> = Object.fromEntries(recipes.map((r) => [r.id, compile(r.recipe)]));
