/** Per-pixel colour grading and green screen. The same code runs in the preview and the export. */
import type { Chroma, ColorSettings } from './types.ts';

export interface PixelOps { color?: ColorSettings; chroma?: Chroma | null }

export function hasPixelOps(o: PixelOps): boolean {
  if (o.chroma) return true;
  const c = o.color;
  if (!c) return false;
  return !!(c.brightness || c.contrast || c.saturation || c.temperature || c.tint || c.hue || c.fade || c.vignette || c.mono || c.sepia);
}

export const opsKey = (o: PixelOps): string => (hasPixelOps(o) ? JSON.stringify([o.color, o.chroma]) : '');

type Mat = number[]; // 3x4 row major
function mul(a: Mat, b: Mat): Mat {
  const r = new Array(12).fill(0);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 4; j++) {
      for (let k = 0; k < 3; k++) r[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j];
      if (j === 3) r[i * 4 + 3] += a[i * 4 + 3];
    }
  }
  return r;
}
const LR = 0.2126, LG = 0.7152, LB = 0.0722;
function satMat(s: number): Mat {
  return [
    LR * (1 - s) + s, LG * (1 - s), LB * (1 - s), 0,
    LR * (1 - s), LG * (1 - s) + s, LB * (1 - s), 0,
    LR * (1 - s), LG * (1 - s), LB * (1 - s) + s, 0,
  ];
}

function buildMatrix(c: ColorSettings): Mat {
  let m: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  const temp = c.temperature ?? 0, tint = c.tint ?? 0;
  if (temp || tint) m = mul([1 + 0.22 * temp + 0.08 * tint, 0, 0, 0, 0, 1 - 0.16 * tint, 0, 0, 0, 0, 1 - 0.22 * temp + 0.08 * tint, 0], m);
  if (c.hue) {
    const a = (c.hue * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    m = mul([
      0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928, 0,
      0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.14, 0.072 - cos * 0.072 - sin * 0.283, 0,
      0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072, 0,
    ], m);
  }
  if (c.saturation) m = mul(satMat(1 + c.saturation), m);
  if (c.mono) m = mul(satMat(1 - c.mono), m);
  if (c.sepia) {
    const s = c.sepia, i = 1 - s;
    m = mul([
      i + s * 0.393, s * 0.769, s * 0.189, 0,
      s * 0.349, i + s * 0.686, s * 0.168, 0,
      s * 0.272, s * 0.534, i + s * 0.131, 0,
    ], m);
  }
  const k = 1 + (c.contrast ?? 0);
  if (k !== 1) m = mul([k, 0, 0, 127.5 * (1 - k), 0, k, 0, 127.5 * (1 - k), 0, 0, k, 127.5 * (1 - k)], m);
  const br = (c.brightness ?? 0) * 110;
  if (br) m = mul([1, 0, 0, br, 0, 1, 0, br, 0, 0, 1, br], m);
  const f = c.fade ?? 0;
  if (f) m = mul([1 - 0.3 * f, 0, 0, 55 * f, 0, 1 - 0.3 * f, 0, 55 * f, 0, 0, 1 - 0.3 * f, 55 * f], m);
  return m;
}

export function hexToRgb(hex: string): [number, number, number] {
  let h = (hex || '#000000').replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Changes RGBA pixel data in place. */
export function applyPixelOps(d: Uint8ClampedArray, w: number, h: number, ops: PixelOps): void {
  const chroma = ops.chroma;
  if (chroma) {
    const [kr, kg, kb] = hexToRgb(chroma.color);
    const kcb = -0.1146 * kr - 0.3854 * kg + 0.5 * kb;
    const kcr = 0.5 * kr - 0.4542 * kg - 0.0458 * kb;
    const lo = chroma.similarity * 180, range = Math.max(1, chroma.smoothness * 120);
    const green = kg >= kr && kg >= kb, blue = kb > kg && kb >= kr;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const cb = -0.1146 * r - 0.3854 * g + 0.5 * b - kcb;
      const cr = 0.5 * r - 0.4542 * g - 0.0458 * b - kcr;
      const dist = Math.sqrt(cb * cb + cr * cr);
      if (dist < lo + range) {
        d[i + 3] = dist <= lo ? 0 : (d[i + 3] * (dist - lo)) / range;
      }
      if (dist < lo + range * 2.5) {
        // remove colour spill on the edges
        if (green && g > (r + b) / 2) d[i + 1] = (r + b) / 2;
        else if (blue && b > (r + g) / 2) d[i + 2] = (r + g) / 2;
      }
    }
  }
  const c = ops.color;
  if (!c || !hasPixelOps({ color: c })) return;
  const m = buildMatrix(c);
  const m0 = (m[0] * 4096) | 0, m1 = (m[1] * 4096) | 0, m2 = (m[2] * 4096) | 0, m3 = (m[3] * 4096) | 0;
  const m4 = (m[4] * 4096) | 0, m5 = (m[5] * 4096) | 0, m6 = (m[6] * 4096) | 0, m7 = (m[7] * 4096) | 0;
  const m8 = (m[8] * 4096) | 0, m9 = (m[9] * 4096) | 0, m10 = (m[10] * 4096) | 0, m11 = (m[11] * 4096) | 0;
  const vig = c.vignette ?? 0;
  let vx: Float32Array | null = null;
  if (vig) {
    vx = new Float32Array(w);
    for (let x = 0; x < w; x++) { const u = (x + 0.5) / w * 2 - 1; vx[x] = u * u; }
  }
  for (let y = 0, i = 0; y < h; y++) {
    const v = (y + 0.5) / h * 2 - 1, v2 = v * v;
    for (let x = 0; x < w; x++, i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      let nr = (m0 * r + m1 * g + m2 * b + m3 + 2048) >> 12;
      let ng = (m4 * r + m5 * g + m6 * b + m7 + 2048) >> 12;
      let nb = (m8 * r + m9 * g + m10 * b + m11 + 2048) >> 12;
      if (vx) {
        const q = (vx[x] + v2) / 2; // 0 centre, 1 corner
        if (q > 0.12) {
          const k = 1 - vig * Math.min(1, (q - 0.12) / 0.75);
          nr *= k; ng *= k; nb *= k;
        }
      }
      d[i] = nr; d[i + 1] = ng; d[i + 2] = nb;
    }
  }
}
