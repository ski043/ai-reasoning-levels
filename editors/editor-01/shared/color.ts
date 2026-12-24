import type { ColorSettings } from './types.ts';
import { clamp, num } from './timeline.ts';

/** One colour model, written twice: here in TypeScript (the server turns it into a
 *  3D LUT) and in GLSL (the preview). Keep both in step. */
export interface Look { label: string; sat: number; con: number; lift: number[]; gamma: number[]; gain: number[] }
export const LOOKS: Record<string, Look> = {
  vivid: { label: 'Vivid', sat: 1.35, con: 1.12, lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1.02, 1.02, 1.02] },
  golden: { label: 'Golden hour', sat: 1.1, con: 1.04, lift: [0.02, 0.005, 0], gamma: [1.08, 1.02, 0.92], gain: [1.08, 1, 0.86] },
  teal: { label: 'Teal & orange', sat: 1.12, con: 1.1, lift: [-0.02, 0.015, 0.04], gamma: [1.02, 1, 0.98], gain: [1.1, 1, 0.88] },
  film: { label: 'Print film', sat: 0.88, con: 1.06, lift: [0.035, 0.03, 0.04], gamma: [1.02, 1, 0.98], gain: [0.98, 0.96, 0.9] },
  cold: { label: 'Cold morning', sat: 0.85, con: 1.05, lift: [0, 0.01, 0.03], gamma: [0.95, 1, 1.07], gain: [0.93, 1, 1.08] },
  noir: { label: 'Noir', sat: 0, con: 1.35, lift: [0, 0, 0], gamma: [0.96, 0.96, 0.96], gain: [1.04, 1.04, 1.04] },
  silver: { label: 'Silver', sat: 0, con: 1, lift: [0.04, 0.04, 0.045], gamma: [1.05, 1.05, 1.05], gain: [0.98, 0.98, 1] },
  sepia: { label: 'Old postcard', sat: 0.12, con: 0.95, lift: [0.06, 0.035, 0.01], gamma: [1.08, 1, 0.9], gain: [1.02, 0.92, 0.76] },
  faded: { label: 'Faded', sat: 0.7, con: 0.85, lift: [0.07, 0.07, 0.08], gamma: [1, 1, 1], gain: [0.97, 0.95, 0.93] },
  neon: { label: 'Neon night', sat: 1.3, con: 1.18, lift: [0.03, -0.01, 0.07], gamma: [1.02, 0.95, 1.08], gain: [1.04, 0.96, 1.1] },
  forest: { label: 'Forest', sat: 0.95, con: 1.06, lift: [0, 0.015, 0.005], gamma: [0.97, 1.05, 0.95], gain: [0.98, 1.02, 0.9] },
  bleach: { label: 'Bleach bypass', sat: 0.45, con: 1.3, lift: [0, 0, 0], gamma: [1.02, 1.02, 1.02], gain: [1, 1, 1] },
};
const NEUTRAL: Look = { label: '', sat: 1, con: 1, lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1] };

export function colorUniforms(c: ColorSettings = {}) {
  const L = (c.look && LOOKS[c.look]) || NEUTRAL;
  return {
    a: [num(c.exposure, 0), num(c.contrast, 0), num(c.saturation, 0), num(c.temperature, 0)],
    b: [num(c.tint, 0), num(c.highlights, 0), num(c.shadows, 0), num(c.fade, 0)],
    c: [num(c.hue, 0), L === NEUTRAL ? 0 : clamp(num(c.lookAmount, 1), 0, 1), L.sat, L.con],
    lift: L.lift, gamma: L.gamma, gain: L.gain,
  };
}
export type ColorUniforms = ReturnType<typeof colorUniforms>;

export const hasGrade = (c?: ColorSettings) => !!c && (['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows', 'fade', 'hue'] as const)
  .some((k) => Math.abs(num(c[k], 0)) > 1e-4) || !!(c && c.look && LOOKS[c.look] && num(c.lookAmount, 1) > 0);

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const c1 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export function applyColor(u: ColorUniforms, r: number, g: number, b: number): [number, number, number] {
  const [ex, con, sat, temp] = u.a, [tint, hi, sh, fade] = u.b, [hue, amt, ls, lc] = u.c;
  const e = Math.pow(2, ex * 1.5);
  r *= e * (1 + 0.25 * temp); g *= e * (1 - 0.2 * tint); b *= e * (1 - 0.25 * temp);
  let l = c1(luma(r, g, b));
  const lift = sh * 0.45 * l * (1 - l) * (1 - l) * 2.2 + hi * 0.45 * l * l * (1 - l) * 2.2;
  r += lift; g += lift; b += lift;
  const k = con >= 0 ? 1 + con : 1 + con * 0.8;
  r = (r - 0.5) * k + 0.5; g = (g - 0.5) * k + 0.5; b = (b - 0.5) * k + 0.5;
  if (hue !== 0) {
    const h = (hue * Math.PI) / 180, cs = Math.cos(h), sn = Math.sin(h);
    const nr = r * (0.213 + cs * 0.787 - sn * 0.213) + g * (0.715 - cs * 0.715 - sn * 0.715) + b * (0.072 - cs * 0.072 + sn * 0.928);
    const ng = r * (0.213 - cs * 0.213 + sn * 0.143) + g * (0.715 + cs * 0.285 + sn * 0.14) + b * (0.072 - cs * 0.072 - sn * 0.283);
    const nb = r * (0.213 - cs * 0.213 - sn * 0.787) + g * (0.715 - cs * 0.715 + sn * 0.715) + b * (0.072 + cs * 0.928 + sn * 0.072);
    r = nr; g = ng; b = nb;
  }
  l = luma(r, g, b);
  const s = 1 + sat;
  r = l + (r - l) * s; g = l + (g - l) * s; b = l + (b - l) * s;
  r = c1(r * (1 - 0.22 * fade) + 0.12 * fade); g = c1(g * (1 - 0.22 * fade) + 0.12 * fade); b = c1(b * (1 - 0.22 * fade) + 0.12 * fade);
  if (amt > 0) {
    l = luma(r, g, b);
    const f = (v: number, i: number) => {
      let x = ((l + (v - l) * ls) - 0.5) * lc + 0.5;
      x = c1(x * u.gain[i] + u.lift[i] * (1 - x));
      return v + (Math.pow(x, 1 / u.gamma[i]) - v) * amt;
    };
    const nr = f(r, 0), ng = f(g, 1), nb = f(b, 2);
    r = nr; g = ng; b = nb;
  }
  return [c1(r), c1(g), c1(b)];
}

export const COLOR_GLSL = `
uniform vec4 ua, ub, uc; uniform vec3 uLift, uGamma, uGain;
const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
vec3 applyColor(vec3 c) {
  c *= exp2(ua.x * 1.5) * vec3(1.0 + 0.25*ua.w, 1.0 - 0.2*ub.x, 1.0 - 0.25*ua.w);
  float l = clamp(dot(c, LW), 0.0, 1.0);
  c += ub.z*0.45*l*(1.0-l)*(1.0-l)*2.2 + ub.y*0.45*l*l*(1.0-l)*2.2;
  c = (c - 0.5) * (ua.y >= 0.0 ? 1.0 + ua.y : 1.0 + ua.y*0.8) + 0.5;
  if (uc.x != 0.0) {
    float cs = cos(radians(uc.x)), sn = sin(radians(uc.x));
    c = vec3(
      dot(c, vec3(0.213+cs*0.787-sn*0.213, 0.715-cs*0.715-sn*0.715, 0.072-cs*0.072+sn*0.928)),
      dot(c, vec3(0.213-cs*0.213+sn*0.143, 0.715+cs*0.285+sn*0.14, 0.072-cs*0.072-sn*0.283)),
      dot(c, vec3(0.213-cs*0.213-sn*0.787, 0.715-cs*0.715+sn*0.715, 0.072+cs*0.928+sn*0.072)));
  }
  l = dot(c, LW);
  c = l + (c - l) * (1.0 + ua.z);
  c = clamp(c * (1.0 - 0.22*ub.w) + 0.12*ub.w, 0.0, 1.0);
  if (uc.y > 0.0) {
    l = dot(c, LW);
    vec3 x = ((l + (c - l)*uc.z) - 0.5)*uc.w + 0.5;
    x = clamp(x*uGain + uLift*(1.0 - x), 0.0, 1.0);
    c = mix(c, pow(x, 1.0/uGamma), uc.y);
  }
  return clamp(c, 0.0, 1.0);
}`;

export function hexRgb(h: string): [number, number, number] {
  let s = String(h || '#000').replace('#', '');
  if (s.length <= 4) s = s.split('').map((x) => x + x).join('');
  const n = parseInt(s.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgba = (h: string, a: number) => { const [r, g, b] = hexRgb(h); return `rgba(${r},${g},${b},${a})`; };

/** Chroma key in the Cb/Cr plane, on already graded pixels. */
export function chromaKey(px: Uint8Array | Uint8ClampedArray, color: string, similarity: number, smooth: number, spill: number) {
  const [kr, kg, kb] = hexRgb(color);
  const kcb = (-0.168736 * kr - 0.331264 * kg + 0.5 * kb) / 255, kcr = (0.5 * kr - 0.418688 * kg - 0.081312 * kb) / 255;
  const lo = similarity * 0.5, hi = lo + Math.max(0.005, smooth * 0.4);
  const dom = kg >= kr && kg >= kb ? 1 : kb >= kr ? 2 : 0, o1 = dom === 0 ? 1 : 0, o2 = dom === 2 ? 1 : 2;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const dcb = (-0.168736 * r - 0.331264 * g + 0.5 * b) / 255 - kcb, dcr = (0.5 * r - 0.418688 * g - 0.081312 * b) / 255 - kcr;
    const d = Math.sqrt(dcb * dcb + dcr * dcr);
    if (d < hi) { let x = d <= lo ? 0 : (d - lo) / (hi - lo); x = x * x * (3 - 2 * x); px[i + 3] = Math.round(px[i + 3] * x); }
    if (spill > 0) { const m = Math.max(px[i + o1], px[i + o2]); if (px[i + dom] > m) px[i + dom] = Math.round(px[i + dom] + (m - px[i + dom]) * spill); }
  }
}
