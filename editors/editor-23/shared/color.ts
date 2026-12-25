// Colour grading as a 3D lookup table, so the preview and the export apply exactly
// the same mapping. Looks are presets of the same parameters plus split toning.
import type { ColorAdjust, Look } from './types.ts';

export interface LookPreset {
  id: string;
  label: string;
  adjust: ColorAdjust;
  mono?: number;
  /** colour offsets added to the shadows and to the highlights */
  shadowTone?: [number, number, number];
  highTone?: [number, number, number];
}

export const LOOKS: LookPreset[] = [
  { id: 'cinematic', label: 'Cinema', adjust: { contrast: 0.18, saturation: -0.06 }, shadowTone: [-0.05, 0.01, 0.07], highTone: [0.07, 0.02, -0.05] },
  { id: 'vivid', label: 'Vivid', adjust: { contrast: 0.14, saturation: 0.25, vibrance: 0.25 } },
  { id: 'warm', label: 'Warm', adjust: { temperature: 0.45, saturation: 0.05 }, highTone: [0.03, 0.01, -0.02] },
  { id: 'cool', label: 'Cool', adjust: { temperature: -0.45 }, shadowTone: [-0.02, 0, 0.04] },
  { id: 'golden', label: 'Golden hour', adjust: { temperature: 0.35, exposure: 0.06, fade: 0.12, saturation: 0.1 }, highTone: [0.08, 0.04, -0.06] },
  { id: 'arctic', label: 'Arctic', adjust: { temperature: -0.55, exposure: 0.08, saturation: -0.2, contrast: 0.08 } },
  { id: 'vintage', label: 'Vintage', adjust: { fade: 0.45, temperature: 0.2, saturation: -0.25, contrast: -0.05 }, shadowTone: [0.04, 0.01, -0.02] },
  { id: 'matte', label: 'Matte', adjust: { fade: 0.55, contrast: 0.08, saturation: -0.12 } },
  { id: 'punch', label: 'Punch', adjust: { contrast: 0.35, saturation: 0.12, shadows: -0.15, highlights: 0.1 } },
  { id: 'soft', label: 'Soft', adjust: { contrast: -0.18, exposure: 0.07, shadows: 0.25, saturation: -0.05 } },
  { id: 'bw', label: 'Mono', adjust: { contrast: 0.1 }, mono: 1 },
  { id: 'noir', label: 'Noir', adjust: { contrast: 0.5, exposure: -0.08, shadows: -0.2 }, mono: 1 },
];

export interface GradeParams {
  exposure: number; contrast: number; saturation: number; vibrance: number; temperature: number;
  tint: number; highlights: number; shadows: number; fade: number; hue: number; mono: number;
  shadowTone: [number, number, number]; highTone: [number, number, number];
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Combined parameters of the clip's adjustments and its look, or null when neutral. */
export function gradeParams(color?: ColorAdjust, look?: Look): GradeParams | null {
  const preset = look ? LOOKS.find((l) => l.id === look.id) : undefined;
  const s = preset ? clamp01(look!.strength ?? 1) : 0;
  const mix = (k: keyof ColorAdjust) => (color?.[k] ?? 0) + (preset?.adjust[k] ?? 0) * s;
  const tone = (v?: [number, number, number]): [number, number, number] =>
    v ? [v[0] * s, v[1] * s, v[2] * s] : [0, 0, 0];
  const p: GradeParams = {
    exposure: mix('exposure'), contrast: mix('contrast'), saturation: mix('saturation'),
    vibrance: mix('vibrance'), temperature: mix('temperature'), tint: mix('tint'),
    highlights: mix('highlights'), shadows: mix('shadows'), fade: mix('fade'), hue: mix('hue'),
    mono: (preset?.mono ?? 0) * s,
    shadowTone: tone(preset?.shadowTone), highTone: tone(preset?.highTone),
  };
  const neutral = Object.values(p).every((v) => (Array.isArray(v) ? v.every((x) => Math.abs(x) < 1e-4) : Math.abs(v) < 1e-4));
  return neutral ? null : p;
}

export function gradeKey(p: GradeParams): string {
  return Object.values(p).flat().map((v) => (v as number).toFixed(3)).join(',');
}

export function gradePixel(p: GradeParams, r: number, g: number, b: number): [number, number, number] {
  const ex = 2 ** (p.exposure * 1.2);
  r *= ex; g *= ex; b *= ex;
  r *= 1 + 0.22 * p.temperature + 0.05 * p.tint;
  g *= 1 - 0.15 * p.tint + 0.02 * p.temperature;
  b *= 1 - 0.22 * p.temperature + 0.05 * p.tint;
  const c = p.contrast >= 0 ? 1 + p.contrast : 1 + p.contrast * 0.6;
  r = (r - 0.5) * c + 0.5; g = (g - 0.5) * c + 0.5; b = (b - 0.5) * c + 0.5;
  let lum = clamp01(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const lift = p.shadows * 0.3 * (1 - lum) ** 2 + p.highlights * 0.3 * lum ** 2;
  r += lift; g += lift; b += lift;
  if (p.hue) {
    const a = (p.hue * Math.PI) / 180;
    const cos = Math.cos(a), sin = Math.sin(a);
    const k = 1 / 3, q = Math.sqrt(k);
    const d = cos + (1 - cos) * k, e = k * (1 - cos) - q * sin, f = k * (1 - cos) + q * sin;
    [r, g, b] = [r * d + g * e + b * f, r * f + g * d + b * e, r * e + g * f + b * d];
  }
  lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const sat = clamp01(Math.max(r, g, b) - Math.min(r, g, b));
  const k = Math.max(0, 1 + p.saturation + p.vibrance * (1 - sat));
  r = lum + (r - lum) * k; g = lum + (g - lum) * k; b = lum + (b - lum) * k;
  if (p.mono > 0) {
    r += (lum - r) * p.mono; g += (lum - g) * p.mono; b += (lum - b) * p.mono;
  }
  const l2 = clamp01(lum);
  const sw = (1 - l2) ** 2, hw = l2 ** 2;
  r += p.shadowTone[0] * sw + p.highTone[0] * hw;
  g += p.shadowTone[1] * sw + p.highTone[1] * hw;
  b += p.shadowTone[2] * sw + p.highTone[2] * hw;
  if (p.fade > 0) {
    r = r * (1 - 0.22 * p.fade) + 0.15 * p.fade;
    g = g * (1 - 0.22 * p.fade) + 0.15 * p.fade;
    b = b * (1 - 0.22 * p.fade) + 0.15 * p.fade;
  }
  return [clamp01(r), clamp01(g), clamp01(b)];
}

export const LUT_SIZE = 33;

/** RGB float triplets, red changing fastest (the order of a .cube file). */
export function buildLut(p: GradeParams, size = LUT_SIZE): Float32Array {
  const lut = new Float32Array(size * size * size * 3);
  let o = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const v = gradePixel(p, r / (size - 1), g / (size - 1), b / (size - 1));
        lut[o++] = v[0]; lut[o++] = v[1]; lut[o++] = v[2];
      }
    }
  }
  return lut;
}

export function lutToCube(lut: Float32Array, size = LUT_SIZE): string {
  const lines = [`LUT_3D_SIZE ${size}`];
  for (let i = 0; i < lut.length; i += 3) lines.push(`${lut[i].toFixed(6)} ${lut[i + 1].toFixed(6)} ${lut[i + 2].toFixed(6)}`);
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------- written colours

// The server stores colours as text. The same reader serves the preview and the export, so
// whatever a browser would accept looks alike in both, and anything else gets the same
// visible stand-in in both (the two canvases do not agree on what they understand).

const NAMED = 'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 '
  + 'blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e '
  + 'coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b '
  + 'darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 '
  + 'darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f '
  + 'darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff '
  + 'firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 '
  + 'gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 '
  + 'khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 '
  + 'lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a '
  + 'lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 '
  + 'lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 '
  + 'mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc '
  + 'mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 '
  + 'oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 '
  + 'paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 '
  + 'purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 '
  + 'seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 '
  + 'snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee '
  + 'wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32';

/** red, green, blue and alpha, each from 0 to 1 */
export type Colour = [number, number, number, number];
type Triple = [number, number, number];

let names: Map<string, string> | null = null;

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/;

/** a number, or a percentage of `whole`; "none" counts as 0; NaN for anything else */
function amount(text: string | undefined, whole: number): number {
  if (text === 'none') return 0;
  const percent = text?.endsWith('%');
  const digits = percent ? text!.slice(0, -1) : text ?? '';
  return NUMBER.test(digits) ? Number(digits) * (percent ? whole / 100 : 1) : NaN;
}

/** degrees */
function angle(text: string): number {
  const m = /^(.*?)(deg|grad|rad|turn)?$/.exec(text)!;
  return amount(m[1], 360) * (m[2] === 'turn' ? 360 : m[2] === 'rad' ? 180 / Math.PI : m[2] === 'grad' ? 0.9 : 1);
}

const encode = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const times = (m: number[], [x, y, z]: Triple): Triple => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
const XYZ_TO_LINEAR = [3.2404542, -1.5371385, -0.4985314, -0.969266, 1.8760108, 0.041556, 0.0556434, -0.2040259, 1.0572252];
const D50_TO_D65 = [0.9554734, -0.0230985, 0.0632593, -0.0283697, 1.0099954, 0.0210414, 0.012314, -0.0205077, 1.3303659];
const P3_TO_LINEAR = [1.2249401, -0.2249404, 0, -0.0420569, 1.0420571, 0, -0.0196376, -0.0786361, 1.0982735];

function fromLab(L: number, a: number, b: number): Triple {
  const fy = (L + 16) / 116;
  const f = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
  const xyz: Triple = [0.96422 * f(fy + a / 500), f(fy), 0.82521 * f(fy - b / 200)];
  return times(XYZ_TO_LINEAR, times(D50_TO_D65, xyz)).map(encode) as Triple;
}

function fromOklab(L: number, a: number, b: number): Triple {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(encode) as Triple;
}

function fromHsl(h: number, s: number, l: number): Triple {
  const k = (n: number) => (n + h / 30 + 1200) % 12;
  const f = (n: number) => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
}

/** splits at the commas that are not inside brackets */
function arguments_(text: string): string[] {
  const out = [''];
  let depth = 0;
  for (const c of text) {
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (c === ',' && !depth) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((s) => s.trim());
}

/** color-mix(in <space>, a p%, b q%), mixed in sRGB */
function mix(body: string): Colour | null {
  const [space, ...stops] = arguments_(body);
  if (!/^in [a-z0-9-]+( [a-z]+ hue)?$/.test(space) || stops.length !== 2) return null;
  const parsed = stops.map((stop) => {
    const share = /(^|\s)([\d.]+)%(\s|$)/.exec(stop);
    return { colour: readColor(share ? stop.replace(share[0], ' ') : stop), share: share ? Number(share[2]) / 100 : null };
  });
  const [a, b] = parsed;
  if (!a.colour || !b.colour) return null;
  const p = a.share ?? (b.share === null ? 0.5 : 1 - b.share), q = b.share ?? 1 - p;
  if (!(p + q > 0)) return null;
  const alpha = (a.colour[3] * p + b.colour[3] * q) / (p + q);
  const channel = (i: number) => (alpha > 0 ? (a.colour![i] * a.colour![3] * p + b.colour![i] * b.colour![3] * q) / (p + q) / alpha : 0);
  return [channel(0), channel(1), channel(2), alpha * Math.min(1, p + q)];
}

/** a colour written in any CSS notation (hex, name, rgb, hsl, hwb, lab, lch, oklab, oklch, color, color-mix), or null */
export function readColor(value: unknown): Colour | null {
  if (typeof value !== 'string' || value.length > 200) return null;
  const text = value.trim().toLowerCase();
  if (text === 'transparent') return [0, 0, 0, 0];
  if (!names) {
    const words = NAMED.split(' ');
    names = new Map();
    for (let i = 0; i < words.length; i += 2) names.set(words[i], words[i + 1]);
  }
  const hex = names.get(text) ?? /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text)?.[1];
  if (hex) {
    const full = hex.length < 6 ? [...hex].map((c) => c + c).join('') : hex;
    const n = (i: number) => parseInt(full.slice(i, i + 2), 16) / 255;
    return [n(0), n(2), n(4), full.length === 8 ? n(6) : 1];
  }
  const call = /^([a-z-]+)\((.*)\)$/s.exec(text);
  if (!call) return null;
  const [, fn, body] = call;
  if (fn === 'color-mix') return mix(body.replace(/\s+/g, ' '));
  const legacy = body.includes(',');
  const [main, slash, extra] = body.split('/');
  if (extra !== undefined) return null;
  const parts = legacy ? main.split(',').map((s) => s.trim()) : main.trim().split(/\s+/);
  const space = fn === 'color' ? parts.shift() : '';
  const alphaText = slash?.trim() ?? (legacy && parts.length === 4 ? parts.pop() : undefined);
  if (parts.length !== 3) return null;
  const alpha = alphaText === undefined ? 1 : amount(alphaText, 1);
  const n = (i: number, whole: number) => amount(parts[i], whole);
  const unit = (v: number) => Math.max(0, Math.min(1, v));
  /** saturation and lightness are percentages, with or without the sign */
  const percent = (i: number) => unit(amount(parts[i].replace(/%$/, ''), 1) / 100);
  let rgb: Triple;
  if (fn === 'rgb' || fn === 'rgba') rgb = [n(0, 255) / 255, n(1, 255) / 255, n(2, 255) / 255];
  else if (fn === 'hsl' || fn === 'hsla') rgb = fromHsl(angle(parts[0]), percent(1), percent(2));
  else if (fn === 'hwb') {
    const white = percent(1), black = percent(2);
    const grey = white / (white + black);
    rgb = white + black >= 1 ? [grey, grey, grey] : (fromHsl(angle(parts[0]), 1, 0.5).map((v) => v * (1 - white - black) + white) as Triple);
  } else if (fn === 'lab') rgb = fromLab(n(0, 100), n(1, 125), n(2, 125));
  else if (fn === 'lch') rgb = fromLab(n(0, 100), n(1, 150) * Math.cos((angle(parts[2]) * Math.PI) / 180), n(1, 150) * Math.sin((angle(parts[2]) * Math.PI) / 180));
  else if (fn === 'oklab') rgb = fromOklab(n(0, 1), n(1, 0.4), n(2, 0.4));
  else if (fn === 'oklch') rgb = fromOklab(n(0, 1), n(1, 0.4) * Math.cos((angle(parts[2]) * Math.PI) / 180), n(1, 0.4) * Math.sin((angle(parts[2]) * Math.PI) / 180));
  else if (fn === 'color') {
    const c: Triple = [n(0, 1), n(1, 1), n(2, 1)];
    if (space === 'srgb') rgb = c;
    else if (space === 'srgb-linear') rgb = c.map(encode) as Triple;
    else if (space === 'display-p3') rgb = times(P3_TO_LINEAR, c.map(decode) as Triple).map(encode) as Triple;
    else if (space === 'xyz' || space === 'xyz-d65') rgb = times(XYZ_TO_LINEAR, c).map(encode) as Triple;
    else if (space === 'xyz-d50') rgb = times(XYZ_TO_LINEAR, times(D50_TO_D65, c)).map(encode) as Triple;
    else return null;
  } else return null;
  const out: Colour = [...rgb, alpha];
  return out.every(Number.isFinite) ? (out.map(unit) as Colour) : null;
}

const byte = (v: number) => Math.round(v * 255);
/** "#rrggbb" of the first three of `c` */
export const toHex = (c: number[]) => `#${c.slice(0, 3).map((v) => byte(v).toString(16).padStart(2, '0')).join('')}`;

/** `value` as "#rrggbb", or "rgba()" when see-through; `fallback` when it is not a colour */
export function cssColor(value: unknown, fallback: string): string {
  const c = readColor(value);
  if (!c) return fallback;
  return c[3] >= 1 ? toHex(c) : `rgba(${byte(c[0])},${byte(c[1])},${byte(c[2])},${Math.round(c[3] * 1000) / 1000})`;
}

/** `value` as an opaque "#rrggbb" for a background: what shows of it over black */
export function solidColor(value: unknown, fallback: string): string {
  const c = readColor(value);
  return c ? toHex([c[0] * c[3], c[1] * c[3], c[2] * c[3]]) : fallback;
}
