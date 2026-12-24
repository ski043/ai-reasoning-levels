// Colour grading. Every adjustment and look is a pure RGB -> RGB function, baked
// into a 3D LUT. The preview samples the LUT in a shader and the exporter hands
// the very same table to ffmpeg's lut3d, so both produce the same pixels.
import type { ColorAdjust, Look } from './model.ts';
import { clamp } from './time.ts';

type RGB = [number, number, number];

export const LUT_SIZE = 33;

const luma = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const sat = (c: RGB, amount: number): RGB => {
  const l = luma(c[0], c[1], c[2]);
  return [l + (c[0] - l) * amount, l + (c[1] - l) * amount, l + (c[2] - l) * amount];
};
const contrast = (v: number, k: number): number => (v - 0.5) * k + 0.5;
/** Smooth S-curve; `k` 0 = none. */
const scurve = (v: number, k: number): number => {
  v = clamp(v, 0, 1);
  const s = v * v * (3 - 2 * v);
  return v + (s - v) * k;
};
/** Lifts blacks and pulls whites, the "faded film" shape. */
const fade = (v: number, lift: number, top: number): number => lift + v * (top - lift);
const map = (c: RGB, f: (v: number) => number): RGB => [f(c[0]), f(c[1]), f(c[2])];
/** Split toning: tint shadows and highlights with different colours. */
const split = (c: RGB, shadow: RGB, highlight: RGB): RGB => {
  const l = clamp(luma(c[0], c[1], c[2]), 0, 1);
  const ws = (1 - l) * (1 - l);
  const wh = l * l;
  return [
    c[0] + shadow[0] * ws + highlight[0] * wh,
    c[1] + shadow[1] * ws + highlight[1] * wh,
    c[2] + shadow[2] * ws + highlight[2] * wh,
  ];
};

export interface LookPreset {
  id: string;
  name: string;
  apply: (c: RGB) => RGB;
}

export const LOOKS: LookPreset[] = [
  { id: 'vivid', name: 'Vivid', apply: (c) => sat(map(c, (v) => scurve(v, 0.35)), 1.28) },
  {
    id: 'bright',
    name: 'Bright & Airy',
    apply: (c) => sat(map(c, (v) => fade(Math.pow(clamp(v, 0, 1), 0.82), 0.04, 1)), 0.95),
  },
  {
    id: 'golden',
    name: 'Golden Hour',
    apply: (c) => split(sat([c[0] * 1.08, c[1] * 1.0, c[2] * 0.86], 1.08), [0.03, 0.0, -0.01], [0.06, 0.02, -0.04]),
  },
  {
    id: 'teal-amber',
    name: 'Teal & Amber',
    apply: (c) => split(sat(map(c, (v) => scurve(v, 0.3)), 1.1), [-0.08, 0.02, 0.09], [0.09, 0.02, -0.08]),
  },
  {
    id: 'cool',
    name: 'Nordic',
    apply: (c) => split(sat([c[0] * 0.93, c[1] * 0.99, c[2] * 1.08], 0.85), [-0.02, 0.0, 0.03], [0, 0.01, 0.02]),
  },
  {
    id: 'moody',
    name: 'Moody',
    apply: (c) => split(sat(map(c, (v) => scurve(Math.pow(clamp(v, 0, 1), 1.18), 0.25)), 0.78), [-0.01, 0.01, 0.04], [0.02, 0.01, -0.02]),
  },
  {
    id: 'film',
    name: 'Faded Film',
    apply: (c) => split(sat(map(c, (v) => fade(scurve(v, 0.18), 0.09, 0.93)), 0.82), [0.0, 0.02, 0.03], [0.04, 0.02, -0.02]),
  },
  {
    id: 'vintage',
    name: 'Vintage',
    apply: (c) => {
      const s: RGB = [
        0.393 * c[0] + 0.769 * c[1] + 0.189 * c[2],
        0.349 * c[0] + 0.686 * c[1] + 0.168 * c[2],
        0.272 * c[0] + 0.534 * c[1] + 0.131 * c[2],
      ];
      return map([c[0] + (s[0] - c[0]) * 0.55, c[1] + (s[1] - c[1]) * 0.55, c[2] + (s[2] - c[2]) * 0.55], (v) =>
        fade(v, 0.07, 0.95),
      );
    },
  },
  {
    id: 'noir',
    name: 'Noir',
    apply: (c) => {
      const l = scurve(clamp(contrast(luma(c[0], c[1], c[2]), 1.22), 0, 1), 0.3);
      return [l, l, l];
    },
  },
  {
    id: 'mono',
    name: 'Soft Mono',
    apply: (c) => {
      const l = fade(luma(c[0], c[1], c[2]), 0.06, 0.95);
      return [l * 1.01, l, l * 0.985];
    },
  },
  {
    id: 'sepia',
    name: 'Sepia',
    apply: (c) => {
      const l = luma(c[0], c[1], c[2]);
      return [l * 1.08 + 0.02, l * 0.92 + 0.01, l * 0.72];
    },
  },
  {
    id: 'punch',
    name: 'Punchy',
    apply: (c) => sat(map(c, (v) => scurve(clamp(contrast(v, 1.12), 0, 1), 0.3)), 1.15),
  },
  {
    id: 'bleach',
    name: 'Bleach Bypass',
    apply: (c) => {
      const l = luma(c[0], c[1], c[2]);
      const mix = (v: number) => {
        const o = v < 0.5 ? 2 * v * l : 1 - 2 * (1 - v) * (1 - l);
        return v + (o - v) * 0.75;
      };
      return sat(map(c, mix), 0.7);
    },
  },
  {
    id: 'neon',
    name: 'Night Neon',
    apply: (c) => split(sat(map(c, (v) => scurve(v, 0.35)), 1.25), [0.02, -0.04, 0.1], [0.07, -0.03, 0.05]),
  },
  {
    id: 'forest',
    name: 'Forest',
    apply: (c) => split(sat([c[0] * 0.95, c[1] * 1.03, c[2] * 0.92], 0.92), [-0.02, 0.02, 0.01], [0.02, 0.01, -0.04]),
  },
  {
    id: 'blush',
    name: 'Blush',
    apply: (c) => split(sat(map(c, (v) => fade(v, 0.04, 0.99)), 0.95), [0.04, -0.005, 0.03], [0.04, -0.01, 0.0]),
  },
];

export function lookById(id: string | undefined): LookPreset | undefined {
  return LOOKS.find((l) => l.id === id);
}

const ADJUST_KEYS = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows', 'hue'] as const;

export function hasGrade(color: ColorAdjust | undefined, look: Look | undefined): boolean {
  if (look && look.amount > 0 && lookById(look.id)) return true;
  if (!color) return false;
  return ADJUST_KEYS.some((k) => Math.abs(color[k] ?? 0) > 1e-4);
}

/** Identifies one grade, for caching LUTs. */
export function gradeKey(color: ColorAdjust | undefined, look: Look | undefined): string {
  if (!hasGrade(color, look)) return '';
  const parts = ADJUST_KEYS.map((k) => (color?.[k] ?? 0).toFixed(3));
  const l = look && look.amount > 0 && lookById(look.id) ? `${look.id}${look.amount.toFixed(3)}` : '';
  return `${parts.join('_')}_${l}`;
}

export function gradePixel(r: number, g: number, b: number, color: ColorAdjust | undefined, look: Look | undefined): RGB {
  const a = color ?? {};
  let c: RGB = [r, g, b];
  const exposure = a.exposure ?? 0;
  if (exposure) {
    // In linear light, up to +/- 2 stops.
    const k = Math.pow(2, exposure * 2);
    c = map(c, (v) => Math.pow(Math.pow(clamp(v, 0, 1), 2.2) * k, 1 / 2.2));
  }
  const temperature = a.temperature ?? 0;
  const tint = a.tint ?? 0;
  if (temperature || tint) {
    c = [
      c[0] * (1 + 0.16 * temperature + 0.06 * tint),
      c[1] * (1 + 0.02 * temperature - 0.12 * tint),
      c[2] * (1 - 0.2 * temperature + 0.06 * tint),
    ];
  }
  const shadows = a.shadows ?? 0;
  const highlights = a.highlights ?? 0;
  if (shadows || highlights) {
    const l = clamp(luma(c[0], c[1], c[2]), 0, 1);
    const ws = Math.pow(1 - l, 2) * Math.min(1, l * 6 + 0.25);
    const wh = Math.pow(l, 2) * Math.min(1, (1 - l) * 6 + 0.25);
    const d = shadows * 0.45 * ws + highlights * 0.4 * wh;
    c = [c[0] + d, c[1] + d, c[2] + d];
  }
  const con = a.contrast ?? 0;
  if (con) {
    if (con > 0) c = map(c, (v) => scurve(clamp(contrast(v, 1 + con * 0.5), 0, 1), con * 0.5));
    else c = map(c, (v) => contrast(v, 1 + con * 0.6));
  }
  const s = a.saturation ?? 0;
  if (s) c = sat(c, 1 + s);
  const hue = a.hue ?? 0;
  if (hue) {
    const rad = (hue * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const [x, y, z] = c;
    c = [
      x * (0.213 + cos * 0.787 - sin * 0.213) + y * (0.715 - cos * 0.715 - sin * 0.715) + z * (0.072 - cos * 0.072 + sin * 0.928),
      x * (0.213 - cos * 0.213 + sin * 0.143) + y * (0.715 + cos * 0.285 + sin * 0.14) + z * (0.072 - cos * 0.072 - sin * 0.283),
      x * (0.213 - cos * 0.213 - sin * 0.787) + y * (0.715 - cos * 0.715 + sin * 0.715) + z * (0.072 + cos * 0.928 + sin * 0.072),
    ];
  }
  c = map(c, (v) => clamp(v, 0, 1));
  const preset = look && look.amount > 0 ? lookById(look.id) : undefined;
  if (preset && look) {
    const t = preset.apply(c);
    const k = clamp(look.amount, 0, 1);
    c = [c[0] + (t[0] - c[0]) * k, c[1] + (t[1] - c[1]) * k, c[2] + (t[2] - c[2]) * k];
  }
  return map(c, (v) => clamp(v, 0, 1));
}

/** RGB triples, red index changing fastest (the order of a .cube file). */
export function buildLut(color: ColorAdjust | undefined, look: Look | undefined, size = LUT_SIZE): Float32Array {
  const lut = new Float32Array(size * size * size * 3);
  let i = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const c = gradePixel(r / (size - 1), g / (size - 1), b / (size - 1), color, look);
        lut[i++] = c[0];
        lut[i++] = c[1];
        lut[i++] = c[2];
      }
    }
  }
  return lut;
}

export function lutToCube(lut: Float32Array, size = LUT_SIZE): string {
  const lines = [`LUT_3D_SIZE ${size}`];
  for (let i = 0; i < lut.length; i += 3) {
    lines.push(`${lut[i].toFixed(6)} ${lut[i + 1].toFixed(6)} ${lut[i + 2].toFixed(6)}`);
  }
  return lines.join('\n') + '\n';
}

/** Parses "#rgb", "#rrggbb" or "#rrggbbaa" into 0..1 channels. */
export function parseHex(hex: string): [number, number, number, number] {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3 || h.length === 4) h = [...h].map((ch) => ch + ch).join('');
  const n = (i: number, d = 255) => (h.length >= i + 2 ? parseInt(h.slice(i, i + 2), 16) : d) / 255;
  return [n(0, 0), n(2, 0), n(4, 0), n(6)];
}
