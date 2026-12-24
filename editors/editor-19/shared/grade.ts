// Colour grading. The same numbers drive a WebGL shader in the browser and a
// plain pixel loop on the server, so both produce the same picture.
import type { Chroma, Color, Visual } from './types.ts';

export const LOOKS: Record<string, { label: string; color: Color }> = {
  none: { label: 'Original', color: {} },
  punch: { label: 'Punch', color: { contrast: 0.22, saturation: 0.28, shadows: -0.1 } },
  warm: { label: 'Golden hour', color: { temperature: 0.55, saturation: 0.1, highlights: 0.12, tint: 0.08 } },
  cool: { label: 'Arctic', color: { temperature: -0.5, contrast: 0.08, saturation: -0.05 } },
  cinema: { label: 'Cinema', color: { contrast: 0.18, saturation: -0.12, temperature: 0.12, shadows: -0.15, highlights: -0.12, vignette: 0.35 } },
  matte: { label: 'Matte', color: { fade: 0.8, contrast: -0.05, saturation: -0.15 } },
  vintage: { label: 'Vintage', color: { fade: 0.55, temperature: 0.35, saturation: -0.3, vignette: 0.45, tint: -0.05 } },
  mono: { label: 'Monochrome', color: { saturation: -1, contrast: 0.15 } },
  noir: { label: 'Noir', color: { saturation: -1, contrast: 0.45, shadows: -0.3, vignette: 0.6 } },
  bright: { label: 'Bright', color: { exposure: 0.22, shadows: 0.35, saturation: 0.08 } },
  moody: { label: 'Moody', color: { exposure: -0.2, contrast: 0.2, saturation: -0.22, temperature: -0.15, vignette: 0.4 } },
  vivid: { label: 'Vivid', color: { saturation: 0.55, contrast: 0.1 } },
};

export interface GradeParams {
  /** 256 entries per channel, RGB interleaved. */
  lut: Uint8Array;
  saturation: number;
  vignette: number;
  chroma: { r: number; g: number; b: number; tolerance: number; softness: number } | null;
  signature: string;
}

export function parseHex(hex: string): [number, number, number] {
  let h = String(hex).replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const cache = new Map<string, GradeParams | null>();

export function gradeParams(v: Visual): GradeParams | null {
  const signature = JSON.stringify([v.look ?? '', v.lookAmount ?? 1, v.color ?? null, v.chroma ?? null]);
  let hit = cache.get(signature);
  if (hit !== undefined) return hit;
  hit = build(v, signature);
  if (cache.size > 500) cache.clear();
  cache.set(signature, hit);
  return hit;
}

function build(v: Visual, signature: string): GradeParams | null {
  const look = LOOKS[v.look ?? 'none']?.color ?? {};
  const amount = v.lookAmount ?? 1;
  const get = (k: keyof Color) => (look[k] ?? 0) * amount + (v.color?.[k] ?? 0);
  const exposure = get('exposure');
  const contrast = get('contrast');
  const saturation = Math.max(-1, get('saturation'));
  const temperature = get('temperature');
  const tint = get('tint');
  const highlights = get('highlights');
  const shadows = get('shadows');
  const fade = Math.max(0, get('fade'));
  const vignette = Math.min(1, Math.max(0, get('vignette')));
  const chroma: Chroma | null = v.chroma ?? null;
  if (!exposure && !contrast && !saturation && !temperature && !tint && !highlights && !shadows && !fade && !vignette && !chroma) return null;

  const gains = [1 + 0.18 * temperature + 0.04 * tint, 1 - 0.14 * tint, 1 - 0.18 * temperature + 0.04 * tint];
  const lut = new Uint8Array(256 * 3);
  const exp = Math.pow(2, exposure);
  for (let i = 0; i < 256; i++) {
    for (let c = 0; c < 3; c++) {
      let x = Math.min(1, Math.max(0, (i / 255) * exp * gains[c]));
      x += shadows * 1.4 * x * (1 - x) * (1 - x);
      x += highlights * 1.4 * x * x * (1 - x);
      x = (x - 0.5) * (1 + contrast) + 0.5;
      if (fade) x = fade * 0.14 + x * (1 - fade * 0.2);
      lut[i * 3 + c] = Math.round(255 * Math.min(1, Math.max(0, x)));
    }
  }
  let key: GradeParams['chroma'] = null;
  if (chroma) {
    const [r, g, b] = parseHex(chroma.color);
    key = { r, g, b, tolerance: chroma.tolerance ?? 0.25, softness: chroma.softness ?? 0.1 };
  }
  return { lut, saturation, vignette, chroma: key, signature };
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Grades straight (not premultiplied) RGBA pixels in place. */
export function gradePixels(data: Uint8ClampedArray, w: number, h: number, p: GradeParams): void {
  const { lut, saturation, vignette, chroma } = p;
  const sat = 1 + saturation;
  let kcb = 0, kcr = 0, dom = 1;
  if (chroma) {
    kcb = (-0.1146 * chroma.r - 0.3854 * chroma.g + 0.5 * chroma.b) / 255;
    kcr = (0.5 * chroma.r - 0.4542 * chroma.g - 0.0458 * chroma.b) / 255;
    dom = chroma.g >= chroma.r && chroma.g >= chroma.b ? 1 : chroma.b >= chroma.r ? 2 : 0;
  }
  let i = 0;
  for (let y = 0; y < h; y++) {
    const uy = ((y + 0.5) / h) * 2 - 1;
    for (let x = 0; x < w; x++, i += 4) {
      let r = data[i], g = data[i + 1], b = data[i + 2];
      if (chroma) {
        const cb = (-0.1146 * r - 0.3854 * g + 0.5 * b) / 255;
        const cr = (0.5 * r - 0.4542 * g - 0.0458 * b) / 255;
        const d = Math.hypot(cb - kcb, cr - kcr);
        const a = smoothstep(chroma.tolerance * 0.5, chroma.tolerance * 0.5 + chroma.softness * 0.5 + 0.001, d);
        data[i + 3] = data[i + 3] * a;
        // Remove the key colour that spills onto edges.
        if (dom === 1) g = Math.min(g, Math.max(r, b) + (g - Math.max(r, b)) * a * a);
        else if (dom === 2) b = Math.min(b, Math.max(r, g) + (b - Math.max(r, g)) * a * a);
        else r = Math.min(r, Math.max(g, b) + (r - Math.max(g, b)) * a * a);
      }
      r = lut[(r | 0) * 3];
      g = lut[(g | 0) * 3 + 1];
      b = lut[(b | 0) * 3 + 2];
      if (saturation !== 0) {
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = l + (r - l) * sat;
        g = l + (g - l) * sat;
        b = l + (b - l) * sat;
      }
      if (vignette !== 0) {
        const ux = ((x + 0.5) / w) * 2 - 1;
        const f = 1 - vignette * smoothstep(0.25, 1.05, Math.sqrt((ux * ux + uy * uy) / 2));
        r *= f;
        g *= f;
        b *= f;
      }
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }
  }
}
