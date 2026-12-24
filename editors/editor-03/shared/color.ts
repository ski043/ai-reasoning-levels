import type { ChromaKey, ColorAdjust } from './model.ts';

// All colour work is baked into 3D lookup tables. The browser applies them in a
// WebGL shader and the server with ffmpeg's lut3d filter, both trilinear, so the
// preview and the export get the same colours.

export const LUT_SIZE = 33;
type RGB = [number, number, number];
const c01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => { const t = c01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export interface Look { id: string; name: string; fn: (c: RGB) => RGB }

function adj(a: ColorAdjust): (c: RGB) => RGB { return (c) => adjust(c, a); }
function split(shadow: RGB, high: RGB, amt: number) {
  return ([r, g, b]: RGB): RGB => {
    const l = lum(r, g, b), s = (1 - l) ** 2 * amt, h = l * l * amt;
    return [r + shadow[0] * s + high[0] * h, g + shadow[1] * s + high[1] * h, b + shadow[2] * s + high[2] * h];
  };
}
const chain = (...f: ((c: RGB) => RGB)[]) => (c: RGB): RGB => f.reduce((v, g) => g(v), c);
const mono = ([r, g, b]: RGB): RGB => { const l = lum(r, g, b); return [l, l, l]; };
const curve = (k: number) => ([r, g, b]: RGB): RGB => { const f = (v: number) => mix(v, smooth(0, 1, c01(v)), k); return [f(r), f(g), f(b)]; };

export const LOOKS: Look[] = [
  { id: 'daylight', name: 'Daylight', fn: chain(adj({ exposure: 12, contrast: 8, vibrance: 25, temperature: 8 }), curve(0.15)) },
  { id: 'ember', name: 'Ember', fn: chain(split([-0.03, 0.0, 0.05], [0.09, 0.03, -0.07], 1), adj({ saturation: 8 }), curve(0.35)) },
  { id: 'harbor', name: 'Harbor', fn: chain(split([-0.06, 0.03, 0.09], [0.08, 0.02, -0.05], 1.1), adj({ contrast: 10, saturation: -8 }), curve(0.25)) },
  { id: 'matte', name: 'Matte', fn: chain(adj({ fade: 45, contrast: -8, saturation: -14 }), split([0.02, 0.01, 0.03], [0.02, 0.01, -0.02], 1)) },
  { id: 'superpan', name: 'Slide film', fn: chain(adj({ saturation: 28, contrast: 16 }), split([0.0, -0.01, 0.03], [0.03, 0.01, -0.02], 1), curve(0.3)) },
  { id: 'faded70', name: 'Seventies', fn: chain(adj({ temperature: 28, fade: 32, saturation: -12 }), split([0.07, 0.01, -0.02], [0.04, 0.03, -0.09], 1)) },
  { id: 'nordic', name: 'Nordic', fn: chain(adj({ temperature: -18, saturation: -30, exposure: 6, contrast: 10 }), curve(0.2)) },
  { id: 'night', name: 'Night drive', fn: chain(adj({ exposure: -18, contrast: 14, saturation: 12 }), split([-0.02, 0.0, 0.12], [0.06, -0.02, 0.06], 1), curve(0.3)) },
  { id: 'blossom', name: 'Blossom', fn: chain(adj({ exposure: 10, contrast: -10, saturation: -4 }), split([0.05, 0.0, 0.04], [0.05, 0.0, 0.02], 1)) },
  { id: 'forest', name: 'Forest', fn: chain(adj({ saturation: -10 }), split([-0.02, 0.04, 0.0], [0.03, 0.05, -0.04], 1), curve(0.3)) },
  { id: 'mono', name: 'Mono', fn: chain(mono, curve(0.3)) },
  { id: 'noir', name: 'Noir', fn: chain(mono, adj({ contrast: 42, exposure: -8 }), curve(0.7)) },
  { id: 'sepia', name: 'Sepia', fn: chain(mono, ([r, g, b]) => [r * 1.07 + 0.02, g * 0.93 + 0.01, b * 0.74], curve(0.2)) },
  { id: 'bleach', name: 'Bleach', fn: chain((c) => { const l = lum(...c); const o = (v: number) => (l < 0.5 ? 2 * v * l : 1 - 2 * (1 - v) * (1 - l)); return [mix(c[0], o(c[0]), 0.7), mix(c[1], o(c[1]), 0.7), mix(c[2], o(c[2]), 0.7)]; }, adj({ saturation: -45 })) },
  { id: 'neon', name: 'Neon', fn: chain(adj({ saturation: 45, contrast: 20, hue: -6 }), split([0.03, -0.03, 0.12], [0.03, -0.02, 0.05], 1), curve(0.4)) },
];

/** Slider values run from -100 to 100, 0 is neutral. */
export function adjust([r, g, b]: RGB, a: ColorAdjust): RGB {
  if (a.exposure) { const m = 2 ** (a.exposure / 50); const f = (v: number) => c01(v) ** 2.2 * m; r = shoulder(f(r)); g = shoulder(f(g)); b = shoulder(f(b)); }
  if (a.temperature || a.tint) {
    const t = (a.temperature ?? 0) / 100, n = (a.tint ?? 0) / 100;
    const rr = 1 + 0.22 * t + 0.06 * n, gg = 1 - 0.12 * n, bb = 1 - 0.26 * t + 0.06 * n;
    const k = lum(r, g, b), k2 = lum(r * rr, g * gg, b * bb), s = k2 > 1e-5 ? k / k2 : 1;
    r *= rr * s; g *= gg * s; b *= bb * s;
  }
  if (a.contrast) { const k = a.contrast >= 0 ? 1 + a.contrast / 80 : 1 + a.contrast / 130; const f = (v: number) => (v - 0.46) * k + 0.46; r = f(r); g = f(g); b = f(b); }
  if (a.highlights || a.shadows || a.blacks) {
    const l = c01(lum(r, g, b));
    const d = ((a.highlights ?? 0) / 100) * 0.28 * smooth(0.35, 1, l) * (1.25 - l * 0.6)
      + ((a.shadows ?? 0) / 100) * 0.26 * (1 - smooth(0.05, 0.65, l)) * smooth(-0.05, 0.2, l)
      + ((a.blacks ?? 0) / 100) * 0.14 * (1 - smooth(0, 0.35, l));
    r += d; g += d; b += d;
  }
  if (a.hue) {
    const h = (a.hue / 100) * Math.PI, cs = Math.cos(h), sn = Math.sin(h);
    const y = lum(r, g, b), u = (b - y) / 1.8556, v = (r - y) / 1.5748, u2 = u * cs - v * sn, v2 = u * sn + v * cs;
    r = y + 1.5748 * v2; b = y + 1.8556 * u2; g = (y - 0.2126 * r - 0.0722 * b) / 0.7152;
  }
  if (a.saturation || a.vibrance) {
    const l = lum(r, g, b), mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const s = mx > 1e-4 ? (mx - mn) / mx : 0;
    let k = 1 + (a.saturation ?? 0) / 100;
    k *= 1 + ((a.vibrance ?? 0) / 100) * (1 - c01(s)) * 0.9;
    r = l + (r - l) * k; g = l + (g - l) * k; b = l + (b - l) * k;
  }
  if (a.fade) { const f = (a.fade / 100) * 0.22; r = f + r * (1 - f * 1.15); g = f + g * (1 - f * 1.15); b = f + b * (1 - f * 1.15); }
  return [c01(r), c01(g), c01(b)];
}
/** Linear light to display value, rolling off above 0.8 so that raising exposure does not clip hard. */
function shoulder(l: number): number { const v = l > 0.8 ? 0.8 + 0.2 * (1 - Math.exp(-(l - 0.8) / 0.2)) : l; return v ** (1 / 2.2); }

export function hexToRgb(hex: string): RGB {
  let h = hex.replace('#', '');
  if (h.length < 6) h = [...h].map((x) => x + x).join('');
  return [parseInt(h.slice(0, 2), 16) / 255 || 0, parseInt(h.slice(2, 4), 16) / 255 || 0, parseInt(h.slice(4, 6), 16) / 255 || 0];
}

const chroma = (r: number, g: number, b: number): [number, number] => { const y = lum(r, g, b); return [(b - y) / 1.8556, (r - y) / 1.5748]; };

function despill([r, g, b]: RGB, key: ChromaKey): RGB {
  const k = hexToRgb(key.color), s = key.spill;
  const i = k[1] >= k[0] && k[1] >= k[2] ? 1 : k[2] >= k[0] ? 2 : 0;
  const c: RGB = [r, g, b];
  const others = i === 1 ? Math.max(r, b) : i === 2 ? Math.max(r, g) : Math.max(g, b);
  if (c[i] > others) c[i] = mix(c[i], others, s);
  return c;
}

export function hasColor(c: { color?: ColorAdjust; look?: { id: string; amount: number }; key?: ChromaKey }): boolean {
  if (c.color) for (const v of Object.values(c.color)) if (v) return true;
  return !!(c.look && c.look.id !== 'none' && c.look.amount > 0) || !!c.key;
}
export function colorKey(c: { color?: ColorAdjust; look?: { id: string; amount: number }; key?: ChromaKey }): string {
  return hasColor(c) ? JSON.stringify([c.color ?? 0, c.look ?? 0, c.key ?? 0]) : '';
}

/** RGB triples, red changes fastest (the order of .cube files and of texImage3D). */
export function buildLut(c: { color?: ColorAdjust; look?: { id: string; amount: number }; key?: ChromaKey }): Float32Array {
  const n = LUT_SIZE, out = new Float32Array(n * n * n * 3);
  const look = c.look ? LOOKS.find((l) => l.id === c.look!.id) : undefined, amt = c01((c.look?.amount ?? 100) / 100);
  let i = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    let v: RGB = [r / (n - 1), g / (n - 1), b / (n - 1)];
    if (c.key) v = despill(v, c.key);
    if (c.color) v = adjust(v, c.color);
    if (look) { const w = look.fn(v); v = [mix(v[0], c01(w[0]), amt), mix(v[1], c01(w[1]), amt), mix(v[2], c01(w[2]), amt)]; }
    out[i++] = c01(v[0]); out[i++] = c01(v[1]); out[i++] = c01(v[2]);
  }
  return out;
}

/** Same layout, holds the opacity (0 = keyed out) in all three channels. */
export function buildKeyLut(key: ChromaKey): Float32Array {
  const n = LUT_SIZE, out = new Float32Array(n * n * n * 3);
  const k = chroma(...hexToRgb(key.color)), tol = 0.02 + key.tolerance * 0.45, soft = 0.01 + key.softness * 0.3;
  let i = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const c = chroma(r / (n - 1), g / (n - 1), b / (n - 1));
    const a = smooth(tol, tol + soft, Math.hypot(c[0] - k[0], c[1] - k[1]));
    out[i++] = a; out[i++] = a; out[i++] = a;
  }
  return out;
}

export function lutToCube(lut: Float32Array, size = LUT_SIZE): string {
  const lines = [`LUT_3D_SIZE ${size}`];
  for (let i = 0; i < lut.length; i += 3) lines.push(`${lut[i].toFixed(6)} ${lut[i + 1].toFixed(6)} ${lut[i + 2].toFixed(6)}`);
  return lines.join('\n') + '\n';
}

/** HLG or PQ BT.2020 (display code values) to SDR BT.709. Used when phone HDR video is imported and exported. */
export function buildHdrLut(transfer: 'hlg' | 'pq', n = 65): Float32Array {
  const out = new Float32Array(n * n * n * 3);
  const inv = transfer === 'hlg'
    ? (v: number) => (v <= 0.5 ? (v * v) / 3 : (Math.exp((v - 0.55991073) / 0.17883277) + 0.28466892) / 12)
    : (v: number) => { const p = v ** (1 / 78.84375); return (Math.max(p - 0.8359375, 0) / (18.8515625 - 18.6875 * p)) ** (1 / 0.1593017578125); };
  const table = Float64Array.from({ length: n }, (_, i) => inv(i / (n - 1)));
  const oetf = (l: number) => c01(l) ** (1 / 2.2);
  let i = 0;
  for (let bi = 0; bi < n; bi++) for (let gi = 0; gi < n; gi++) for (let ri = 0; ri < n; ri++) {
    let r = table[ri], g = table[gi], b = table[bi];
    if (transfer === 'hlg') { // scene to display light for a 1000 nit screen, in units of 203 nits (diffuse white)
      const y = 0.2627 * r + 0.678 * g + 0.0593 * b, k = (y > 0 ? y ** 0.2 : 0) * (1000 / 203); r *= k; g *= k; b *= k;
    } else { const k = 10000 / 203; r *= k; g *= k; b *= k; }
    const R = 1.6605 * r - 0.5876 * g - 0.0728 * b, G = -0.1246 * r + 1.1329 * g - 0.0083 * b, B = -0.0182 * r - 0.1006 * g + 1.1187 * b;
    // roll off by the brightest channel to keep hues
    const m = Math.max(R, G, B, 1e-6), knee = 0.75, peak = 4.93;
    const t = m <= knee ? m : knee + (1 - knee) * (1 - Math.exp(-(m - knee) / (1 - knee))) / (1 - Math.exp(-(peak - knee) / (1 - knee)));
    const s = Math.min(t, 1) / m;
    out[i++] = oetf(Math.max(R * s, 0)); out[i++] = oetf(Math.max(G * s, 0)); out[i++] = oetf(Math.max(B * s, 0));
  }
  return out;
}
