// Colour. Every grade becomes one 3D table; WebGL applies it in the preview and
// ffmpeg's lut3d applies the same table in the export.
import type { Chroma, Clip, Color, Project } from './types.ts';
import { clamp, num } from './timing.ts';

export const LUT_SIZE = 33;
type RGB = [number, number, number];
type Look = { name: string; c: Color; lo?: RGB; hi?: RGB; mono?: boolean };

export const LOOKS: Record<string, Look> = {
  tealamber: { name: 'Teal & amber', c: { contrast: 0.15, saturation: 0.08 }, lo: [-0.05, 0.01, 0.05], hi: [0.06, 0.02, -0.06] },
  golden: { name: 'Golden hour', c: { temperature: 0.35, exposure: 0.06, vibrance: 0.2 }, hi: [0.05, 0.02, -0.04] },
  crisp: { name: 'Crisp', c: { contrast: 0.22, vibrance: 0.25, whites: 0.1, blacks: -0.1 } },
  faded: { name: 'Faded print', c: { fade: 0.45, contrast: -0.1, saturation: -0.22, temperature: 0.08 } },
  coldmorning: { name: 'Cold morning', c: { temperature: -0.35, saturation: -0.15, contrast: 0.08 }, lo: [-0.02, 0, 0.05] },
  bleach: { name: 'Bleach', c: { saturation: -0.5, contrast: 0.38, whites: 0.1 } },
  velvet: { name: 'Velvet', c: { contrast: 0.12, shadows: -0.15 }, lo: [0.05, -0.02, 0.06], hi: [0.04, 0.01, -0.01] },
  forest: { name: 'Forest', c: { saturation: -0.12, contrast: 0.1 }, lo: [-0.03, 0.03, -0.01], hi: [0.02, 0.03, -0.05] },
  peach: { name: 'Peach', c: { exposure: 0.1, contrast: -0.08, fade: 0.12, temperature: 0.15 }, hi: [0.05, 0, 0] },
  neon: { name: 'Neon', c: { saturation: 0.35, contrast: 0.2 }, lo: [0.04, -0.03, 0.1], hi: [0.02, 0, 0.04] },
  night: { name: 'Day for night', c: { exposure: -0.35, temperature: -0.45, saturation: -0.3, contrast: 0.1 } },
  tape: { name: 'Camcorder', c: { saturation: 0.18, contrast: -0.12, fade: 0.2, tint: 0.08 }, lo: [0.02, 0, 0.03] },
  noir: { name: 'Noir', c: { contrast: 0.4, blacks: -0.15 }, mono: true },
  silver: { name: 'Silver', c: { contrast: 0.05, fade: 0.15, highlights: -0.1 }, mono: true },
  sepia: { name: 'Sepia', c: { fade: 0.1 }, mono: true, lo: [0.05, 0.02, -0.03], hi: [0.05, 0, -0.1] },
};

const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function grade(rgb: RGB, c: Color, look?: Look) {
  const k = (n: keyof Color) => num(c[n], 0, -1, 1);
  let [r, g, b] = rgb;
  const ex = Math.pow(2, k('exposure') * 2 / 2.2);
  const te = k('temperature') * 0.18, ti = k('tint') * 0.12;
  r *= ex * (1 + te); g *= ex * (1 - ti); b *= ex * (1 - te);
  const tone = (v: number) => {
    v += k('shadows') * 0.35 * v * (1 - smooth(0, 0.6, v)) * 1.6;
    v += k('highlights') * 0.3 * smooth(0.4, 1, v) * (1.15 - Math.min(1, v));
    v += k('whites') * 0.18 * v * v;
    v += k('blacks') * 0.12 * (1 - Math.min(1, v)) ** 3;
    const co = k('contrast');
    v = 0.5 + (v - 0.5) * (co >= 0 ? 1 + co * 1.2 : 1 + co * 0.8);
    const f = Math.max(0, k('fade'));
    return v * (1 - f * 0.22) + f * 0.14;
  };
  r = tone(r); g = tone(g); b = tone(b);
  const h = k('hue') * Math.PI;
  if (h) {
    const co = Math.cos(h), si = Math.sin(h), t = (1 - co) / 3, q = Math.sqrt(1 / 3) * si;
    [r, g, b] = [r * (co + t) + g * (t - q) + b * (t + q), r * (t + q) + g * (co + t) + b * (t - q), r * (t - q) + g * (t + q) + b * (co + t)];
  }
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let s = 1 + k('saturation') * (k('saturation') > 0 ? 1.2 : 1);
  s *= 1 + k('vibrance') * (1 - clamp(mx - mn, 0, 1)) * 0.9;
  if (look?.mono) s = 0;
  r = y + (r - y) * s; g = y + (g - y) * s; b = y + (b - y) * s;
  if (look?.lo || look?.hi) {
    const l = (1 - smooth(0, 0.65, y)), hh = smooth(0.35, 1, y);
    const lo = look.lo ?? [0, 0, 0], hi = look.hi ?? [0, 0, 0];
    r += lo[0] * l + hi[0] * hh; g += lo[1] * l + hi[1] * hh; b += lo[2] * l + hi[2] * hh;
  }
  rgb[0] = clamp(r, 0, 1); rgb[1] = clamp(g, 0, 1); rgb[2] = clamp(b, 0, 1);
}

function b64(s: string): Uint8Array {
  const t = atob(s), a = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) a[i] = t.charCodeAt(i);
  return a;
}

/** Trilinear lookup. Table order: red changes fastest. */
export function sampleLut(l: Float32Array, n: number, r: number, g: number, b: number, o: RGB) {
  const m = n - 1, R = clamp(r, 0, 1) * m, G = clamp(g, 0, 1) * m, B = clamp(b, 0, 1) * m;
  const r0 = Math.min(m - 1, R | 0), g0 = Math.min(m - 1, G | 0), b0 = Math.min(m - 1, B | 0);
  const fr = R - r0, fg = G - g0, fb = B - b0;
  const i = (r0 + g0 * n + b0 * n * n) * 3, dg = n * 3, db = n * n * 3;
  for (let c = 0; c < 3; c++) {
    const j = i + c;
    const a = l[j] + (l[j + 3] - l[j]) * fr, d = l[j + dg] + (l[j + dg + 3] - l[j + dg]) * fr;
    const e = l[j + db] + (l[j + db + 3] - l[j + db]) * fr, f = l[j + db + dg] + (l[j + db + dg + 3] - l[j + db + dg]) * fr;
    const x = a + (d - a) * fg, y = e + (f - e) * fg;
    o[c] = x + (y - x) * fb;
  }
}

export function lutKey(c: Clip): string {
  const col = Object.entries(c.color ?? {}).filter(([, v]) => typeof v === 'number' && v !== 0).sort();
  const amount = num(c.lookAmount, 1, 0, 1);
  const look = c.look && c.look !== 'none' && amount > 0 ? `${c.look}@${amount}` : '';
  return !col.length && !look ? '' : JSON.stringify([col, look]);
}

const luts = new Map<string, Float32Array>();
/** The colour table of a clip, or null when it changes nothing. */
export function clipLut(c: Clip, p: Project): Float32Array | null {
  const key = lutKey(c);
  if (!key) return null;
  const hit = luts.get(key);
  if (hit) return hit;
  const n = LUT_SIZE, out = new Float32Array(n * n * n * 3);
  const amount = num(c.lookAmount, 1, 0, 1);
  const look = c.look ? (Object.hasOwn(LOOKS, c.look) ? LOOKS[c.look] : undefined) : undefined;
  let own: Float32Array | null = null, ownN = 0;
  if (c.look?.startsWith('lut:')) {
    const f = p.luts?.find((l) => 'lut:' + l.id === c.look);
    try {
      if (f && f.size >= 2 && f.size <= 65) {
        const d = b64(f.data);
        if (d.length === f.size ** 3 * 3) { own = Float32Array.from(d, (v) => v / 255); ownN = f.size; }
      }
    } catch { /* a damaged table is ignored */ }
  }
  const v: RGB = [0, 0, 0], w: RGB = [0, 0, 0];
  let i = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    v[0] = r / (n - 1); v[1] = g / (n - 1); v[2] = b / (n - 1);
    if (c.color) grade(v, c.color);
    if (look || own) {
      if (own) sampleLut(own, ownN, v[0], v[1], v[2], w);
      else { w[0] = v[0]; w[1] = v[1]; w[2] = v[2]; grade(w, look!.c, look); }
      for (let q = 0; q < 3; q++) v[q] += (w[q] - v[q]) * amount;
    }
    out[i++] = v[0]; out[i++] = v[1]; out[i++] = v[2];
  }
  if (luts.size > 60) luts.delete(luts.keys().next().value!);
  luts.set(key, out);
  return out;
}

export function cubeText(l: Float32Array, n = LUT_SIZE): string {
  const rows = [`LUT_3D_SIZE ${n}`];
  for (let i = 0; i < l.length; i += 3) rows.push(`${l[i].toFixed(6)} ${l[i + 1].toFixed(6)} ${l[i + 2].toFixed(6)}`);
  return rows.join('\n') + '\n';
}

export function parseCube(text: string): { size: number; data: Uint8Array } {
  let size = 0; const v: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s[0] === '#') continue;
    const m = /^LUT_3D_SIZE\s+(\d+)/.exec(s);
    if (m) { size = +m[1]; continue; }
    if (/^[-\d.]/.test(s)) { const q = s.split(/\s+/).map(Number); if (q.length >= 3) v.push(q[0], q[1], q[2]); }
  }
  if (size < 2 || size > 129 || v.length !== size ** 3 * 3 || v.some((x) => !Number.isFinite(x))) throw new Error('This is not a 3D .cube file.');
  const src = Float32Array.from(v), n = Math.min(size, LUT_SIZE), data = new Uint8Array(n ** 3 * 3), o: RGB = [0, 0, 0];
  let i = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    sampleLut(src, size, r / (n - 1), g / (n - 1), b / (n - 1), o);
    for (const x of o) data[i++] = Math.round(clamp(x, 0, 1) * 255);
  }
  return { size: n, data };
}

/** HLG or PQ in BT.2020 to ordinary BT.709 video. */
export function hdrLut(transfer: 'hlg' | 'pq', n = 49): Float32Array {
  const out = new Float32Array(n * n * n * 3); let i = 0;
  const inv = (e: number) => {
    if (transfer === 'hlg') return e <= 0.5 ? (e * e) / 3 : (Math.exp((e - 0.55991073) / 0.17883277) + 0.28466892) / 12;
    const p = Math.pow(e, 1 / 78.84375);
    return Math.pow(Math.max(p - 0.8359375, 0) / (18.8515625 - 18.6875 * p), 1 / 0.1593017578125);
  };
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    let R = inv(r / (n - 1)), G = inv(g / (n - 1)), B = inv(b / (n - 1));
    let y = 0.2627 * R + 0.678 * G + 0.0593 * B;
    // to units where 1 is SDR white (203 nits)
    const k = transfer === 'hlg' ? (Math.pow(Math.max(y, 1e-6), 0.2) * 1000) / 203 : 10000 / 203;
    R *= k; G *= k; B *= k; y *= k;
    const L = Math.max(y, 1e-6), peak = 1000 / 203;
    const mapped = (L * (1 + L / (peak * peak))) / (1 + L * 0.62) * 1.12;
    const s = mapped / L;
    R *= s; G *= s; B *= s;
    const o = [1.6605 * R - 0.5876 * G - 0.0728 * B, -0.1246 * R + 1.1329 * G - 0.0083 * B, -0.0182 * R - 0.1006 * G + 1.1187 * B];
    for (const x of o) out[i++] = Math.pow(clamp(x, 0, 1), 1 / 2.2);
  }
  return out;
}

// ---- green screen. Keep in step with the shader in web/src/engine/gl.ts
export function hexRgb(h: string | undefined, d = '#000000'): RGB {
  let s = typeof h === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(h) ? h.slice(1) : d.slice(1);
  if (s.length === 3) s = [...s].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255) as RGB;
}
export function chromaParams(c: Chroma) {
  const [r, g, b] = hexRgb(c.color, '#00d000');
  const lo = 0.02 + num(c.similarity, 0.4, 0, 1) * 0.42;
  return {
    cb: -0.1146 * r - 0.3854 * g + 0.5 * b, cr: 0.5 * r - 0.4542 * g - 0.0458 * b,
    lo, hi: lo + 0.005 + num(c.smooth, 0.2, 0, 1) * 0.3, spill: num(c.spill, 0.5, 0, 1), green: g >= b,
  };
}
export function applyChroma(d: Uint8Array | Uint8ClampedArray, c: Chroma) {
  const k = chromaParams(c);
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const x = -0.1146 * r - 0.3854 * g + 0.5 * b - k.cb, y = 0.5 * r - 0.4542 * g - 0.0458 * b - k.cr;
    const t = clamp((Math.sqrt(x * x + y * y) - k.lo) / (k.hi - k.lo), 0, 1);
    d[i + 3] = d[i + 3] * t * t * (3 - 2 * t);
    if (k.green) { const m = Math.max(r, b); if (g > m) d[i + 1] = (g - (g - m) * k.spill) * 255; }
    else { const m = Math.max(r, g); if (b > m) d[i + 2] = (b - (b - m) * k.spill) * 255; }
  }
}
export function applyLut(d: Uint8Array | Uint8ClampedArray, l: Float32Array) {
  const o: RGB = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    sampleLut(l, LUT_SIZE, d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, o);
    d[i] = o[0] * 255 + 0.5; d[i + 1] = o[1] * 255 + 0.5; d[i + 2] = o[2] * 255 + 0.5;
  }
}
