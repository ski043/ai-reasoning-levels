/** Per-pixel colour work. The browser runs the same maths in a WebGL shader (web/src/engine/gl.ts). */
import type { ChromaKey, ColorSettings } from './types.ts';
import { clamp } from './timeline.ts';

export interface Look {
  id: string;
  label: string;
  adjust: Omit<ColorSettings, 'look' | 'lookAmount' | 'blur'>;
  shadowTint?: [number, number, number];
  highlightTint?: [number, number, number];
}

export const LOOKS: Look[] = [
  { id: 'cinema', label: 'Cinema', adjust: { contrast: 0.14, saturation: -0.06 }, shadowTint: [-0.06, 0.02, 0.08], highlightTint: [0.08, 0.02, -0.07] },
  { id: 'vivid', label: 'Vivid', adjust: { contrast: 0.12, saturation: 0.35, exposure: 0.04 } },
  { id: 'golden', label: 'Golden', adjust: { temperature: 0.45, saturation: 0.1, fade: 0.12 }, highlightTint: [0.06, 0.03, -0.05] },
  { id: 'arctic', label: 'Arctic', adjust: { temperature: -0.45, contrast: 0.06, saturation: -0.08 }, shadowTint: [-0.02, 0.01, 0.07] },
  { id: 'vintage', label: 'Vintage', adjust: { fade: 0.55, saturation: -0.22, temperature: 0.2, contrast: -0.06, vignette: 0.3 }, shadowTint: [0.04, 0.02, -0.02] },
  { id: 'noir', label: 'Noir', adjust: { saturation: -1, contrast: 0.35, vignette: 0.45 } },
  { id: 'silver', label: 'Silver', adjust: { saturation: -1, contrast: 0.02, fade: 0.25, exposure: 0.05 } },
  { id: 'dreamy', label: 'Dreamy', adjust: { fade: 0.4, exposure: 0.1, contrast: -0.14, saturation: 0.06 }, highlightTint: [0.05, 0, 0.04] },
  { id: 'moody', label: 'Moody', adjust: { exposure: -0.12, contrast: 0.18, saturation: -0.28, shadows: -0.2 }, shadowTint: [-0.02, 0.03, 0.04] },
  { id: 'punch', label: 'Punch', adjust: { contrast: 0.28, saturation: 0.15, shadows: -0.12, highlights: 0.1 } },
  { id: 'sunset', label: 'Sunset', adjust: { temperature: 0.3, tint: 0.25, saturation: 0.18, contrast: 0.08 }, shadowTint: [0.05, -0.02, 0.06] },
  { id: 'bleach', label: 'Bleach', adjust: { contrast: 0.32, saturation: -0.55, exposure: 0.06, highlights: 0.12 } },
];

export interface KernelParams {
  lut: [Uint8Array, Uint8Array, Uint8Array] | null;
  saturation: number; // multiplier
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
  vignette: number;
  chroma: null | { cb: number; cr: number; near: number; far: number; spill: number; channel: 0 | 1 | 2 };
}

export function parseHex(hex: string): [number, number, number] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [0, 0, 0];
}

const cb = (r: number, g: number, b: number) => -0.1146 * r - 0.3854 * g + 0.5 * b;
const cr = (r: number, g: number, b: number) => 0.5 * r - 0.4542 * g - 0.0458 * b;

export function hasPixelWork(color?: ColorSettings, chroma?: ChromaKey | null): boolean {
  if (chroma) return true;
  if (!color) return false;
  if (color.look && (color.lookAmount ?? 1) > 0) return true;
  return (['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows', 'fade', 'vignette'] as const)
    .some((k) => (color[k] ?? 0) !== 0);
}

export function kernelParams(color?: ColorSettings, chroma?: ChromaKey | null): KernelParams {
  const look = LOOKS.find((l) => l.id === color?.look);
  const amount = look ? clamp(color?.lookAmount ?? 1, 0, 1) : 0;
  const get = (k: 'exposure' | 'contrast' | 'saturation' | 'temperature' | 'tint' | 'highlights' | 'shadows' | 'fade' | 'vignette') =>
    clamp((color?.[k] ?? 0) + (look?.adjust[k] ?? 0) * amount, -1, 1);
  const exposure = get('exposure');
  const contrast = get('contrast');
  const temperature = get('temperature');
  const tint = get('tint');
  const highlights = get('highlights');
  const shadows = get('shadows');
  const fade = Math.max(0, get('fade'));
  const gain = [1 + 0.22 * temperature + 0.06 * tint, 1 - 0.16 * tint, 1 - 0.22 * temperature + 0.06 * tint];
  const needLut = exposure || contrast || temperature || tint || highlights || shadows || fade;
  let lut: KernelParams['lut'] = null;
  if (needLut) {
    const k = contrast >= 0 ? 1 + contrast * 1.2 : 1 + contrast * 0.7;
    const make = (g: number) => {
      const t = new Uint8Array(256);
      for (let i = 0; i < 256; i++) {
        let v = (i / 255) * 2 ** (exposure * 1.4) * g;
        v = (v - 0.5) * k + 0.5;
        const c = clamp(v, 0, 1);
        v += shadows * 0.9 * c * (1 - c) ** 2 + highlights * 0.9 * c * c * (1 - c);
        v = fade * 0.16 + v * (1 - fade * 0.2);
        t[i] = Math.round(clamp(v, 0, 1) * 255);
      }
      return t;
    };
    lut = [make(gain[0]!), make(gain[1]!), make(gain[2]!)];
  }
  const scale3 = (v?: [number, number, number]): [number, number, number] =>
    v ? [v[0] * amount, v[1] * amount, v[2] * amount] : [0, 0, 0];
  let key: KernelParams['chroma'] = null;
  if (chroma) {
    const [r, g, b] = parseHex(chroma.color);
    const near = 0.04 + clamp(chroma.similarity, 0, 1) * 0.36;
    key = {
      cb: cb(r, g, b) / 255,
      cr: cr(r, g, b) / 255,
      near,
      far: near + 0.005 + clamp(chroma.smoothness, 0, 1) * 0.25,
      spill: clamp(chroma.spill, 0, 1),
      channel: g >= r && g >= b ? 1 : b >= r ? 2 : 0,
    };
  }
  return {
    lut,
    saturation: Math.max(0, 1 + get('saturation')),
    shadowTint: scale3(look?.shadowTint),
    highlightTint: scale3(look?.highlightTint),
    vignette: Math.max(0, get('vignette')),
    chroma: key,
  };
}

/** Apply to RGBA pixels, writing into `out` (may be the same array as `data`). */
export function applyKernel(data: Uint8Array | Uint8ClampedArray, out: Uint8Array | Uint8ClampedArray, w: number, h: number, p: KernelParams): void {
  const { lut, saturation: sat, vignette, chroma } = p;
  const st = p.shadowTint;
  const ht = p.highlightTint;
  const tinted = st.some((v) => v !== 0) || ht.some((v) => v !== 0);
  const needLum = tinted || sat !== 1;
  const aspect = w / h;
  const corner = Math.sqrt(aspect * aspect + 1) / 2;
  let i = 0;
  for (let y = 0; y < h; y++) {
    const dy = (y + 0.5) / h - 0.5;
    for (let x = 0; x < w; x++, i += 4) {
      let r = data[i]!;
      let g = data[i + 1]!;
      let b = data[i + 2]!;
      let a = data[i + 3]!;
      if (chroma) {
        const du = cb(r, g, b) / 255 - chroma.cb;
        const dv = cr(r, g, b) / 255 - chroma.cr;
        const d = Math.sqrt(du * du + dv * dv);
        let k = (d - chroma.near) / (chroma.far - chroma.near);
        k = k < 0 ? 0 : k > 1 ? 1 : k;
        a = Math.round(a * k * k * (3 - 2 * k));
        if (chroma.spill > 0) {
          const near = 1 - clamp((d - chroma.near) / 0.35, 0, 1);
          if (near > 0) {
            if (chroma.channel === 1) { const lim = Math.max(r, b); if (g > lim) g -= (g - lim) * chroma.spill * near; }
            else if (chroma.channel === 2) { const lim = Math.max(r, g); if (b > lim) b -= (b - lim) * chroma.spill * near; }
            else { const lim = Math.max(g, b); if (r > lim) r -= (r - lim) * chroma.spill * near; }
            g = Math.round(g); b = Math.round(b); r = Math.round(r);
          }
        }
      }
      if (lut) { r = lut[0][r]!; g = lut[1][g]!; b = lut[2][b]!; }
      if (needLum) {
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (sat !== 1) { r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat; }
        if (tinted) {
          const n = l / 255;
          const s = (1 - n) * (1 - n) * 255;
          const hi = n * n * 255;
          r += st[0] * s + ht[0] * hi;
          g += st[1] * s + ht[1] * hi;
          b += st[2] * s + ht[2] * hi;
        }
      }
      if (vignette > 0) {
        const dx = ((x + 0.5) / w - 0.5) * aspect;
        let k = (Math.sqrt(dx * dx + dy * dy) / corner - 0.35) / 0.65;
        k = k < 0 ? 0 : k > 1 ? 1 : k;
        const m = 1 - vignette * 0.85 * k * k * (3 - 2 * k);
        r *= m; g *= m; b *= m;
      }
      out[i] = r < 0 ? 0 : r > 255 ? 255 : (r + 0.5) | 0;
      out[i + 1] = g < 0 ? 0 : g > 255 ? 255 : (g + 0.5) | 0;
      out[i + 2] = b < 0 ? 0 : b > 255 ? 255 : (b + 0.5) | 0;
      out[i + 3] = a;
    }
  }
}
