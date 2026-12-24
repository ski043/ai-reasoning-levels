import type { ShaderDef, UniformValue } from '../../gpu/shader.ts';
import type { ChromaKey, CurvePoint, Grade } from '../../model/types.ts';
import { parseColor } from '../../text/engine.ts';

export const GRADE: ShaderDef = {
  name: 'grade', textures: ['src'],
  uniforms: {
    balance: 'vec3f', sharpen: 'f32',
    /** Shadows, highlights, whites, blacks. */
    tone: 'vec4f',
    /** Contrast, saturation, vibrance, fade. */
    feel: 'vec4f',
    lift: 'vec3f', hue: 'f32', gammaInv: 'vec3f', gain: 'vec3f', detail: 'vec2f',
  },
  code: /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let s: vec4f = src(uv);
  if (s.a <= 0.0) { return s; }
  var c: vec3f = unpremul(s);
  if (abs(sharpen) > 0.001) {
    let n: vec3f = unpremul(src(uv + vec2f(detail.x, 0.0))) + unpremul(src(uv - vec2f(detail.x, 0.0))) + unpremul(src(uv + vec2f(0.0, detail.y))) + unpremul(src(uv - vec2f(0.0, detail.y)));
    c = c + (c - n * 0.25) * sharpen;
  }
  c = toGamma(toLinear(c) * balance);
  let l: f32 = clamp(luma(c), 0.0, 1.0);
  let dark: f32 = l * (1.0 - l) * (1.0 - l) * (1.0 - l); let bright: f32 = l * l * l * (1.0 - l);
  let moved: f32 = l + tone.x * 1.9 * dark + tone.y * 1.9 * bright;
  c = c * (max(moved, 0.0) / max(l, 0.004));
  c = c + vec3f(tone.z * 0.26 * l * l * l * l + tone.w * 0.2 * (1.0 - l) * (1.0 - l) * (1.0 - l) * (1.0 - l));
  if (feel.x > 0.0) { let x: vec3f = clamp(c, vec3f(0.0), vec3f(1.0)); c = mix(c, x * x * (vec3f(3.0) - 2.0 * x), feel.x * 0.95); }
  else { c = mix(c, vec3f(0.5) + (c - vec3f(0.5)) * 0.35, -feel.x); }
  c = pow(max(c * gain + lift * (vec3f(1.0) - c), vec3f(0.0)), gammaInv);
  let y: f32 = luma(c);
  let spread: f32 = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  c = mix(vec3f(y), c, max(0.0, 1.0 + feel.y + feel.z * (1.0 - clamp(spread * 1.4, 0.0, 1.0))));
  if (abs(hue) > 0.0001) {
    let cs: f32 = cos(hue); let sn: f32 = sin(hue); let axis: vec3f = vec3f(0.57735027);
    c = c * cs + cross(axis, c) * sn + axis * dot(axis, c) * (1.0 - cs);
  }
  c = c * (1.0 - 0.22 * feel.w) + vec3f(0.13 * feel.w);
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)) * s.a, s.a);
}`,
};

export const CURVES: ShaderDef = {
  name: 'curves', textures: ['src', 'curve'], uniforms: {},
  code: /* wgsl */ `
fn at(x: f32) -> vec2f { return vec2f((clamp(x, 0.0, 1.0) * 255.0 + 0.5) / 256.0, 0.5); }
fn fx(uv: vec2f) -> vec4f {
  let s: vec4f = src(uv); if (s.a <= 0.0) { return s; }
  let c: vec3f = unpremul(s);
  return vec4f(vec3f(curve(at(c.r)).r, curve(at(c.g)).g, curve(at(c.b)).b) * s.a, s.a);
}`,
};

/** Colour cube stored as a row of slices, sampled with full interpolation. */
export const LOOKUP: ShaderDef = {
  name: 'lookup', textures: ['src', 'cube'], uniforms: { size: 'f32', amount: 'f32' },
  code: /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let s: vec4f = src(uv); if (s.a <= 0.0) { return s; }
  let c: vec3f = clamp(unpremul(s), vec3f(0.0), vec3f(1.0)); let q: vec3f = c * (size - 1.0);
  let b0: f32 = floor(q.b); let b1: f32 = min(b0 + 1.0, size - 1.0);
  let y: f32 = (q.g + 0.5) / size; let w: f32 = size * size;
  let lo: vec3f = cube(vec2f((b0 * size + q.r + 0.5) / w, y)).rgb; let hi: vec3f = cube(vec2f((b1 * size + q.r + 0.5) / w, y)).rgb;
  return vec4f(mix(c, mix(lo, hi, q.b - b0), amount) * s.a, s.a);
}`,
};

export const CHROMA: ShaderDef = {
  name: 'chroma', textures: ['src'], uniforms: { key: 'vec3f', similarity: 'f32', smoothness: 'f32', spill: 'f32' },
  code: /* wgsl */ `
fn cc(c: vec3f) -> vec2f { return vec2f(-0.1146 * c.r - 0.3854 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4542 * c.g - 0.0458 * c.b); }
fn away(uv: vec2f, k: vec2f) -> f32 { return distance(cc(unpremul(src(uv))), k); }
fn fx(uv: vec2f) -> vec4f {
  let s: vec4f = src(uv); if (s.a <= 0.0) { return s; }
  let k: vec2f = cc(key); let px: vec2f = 1.0 / res;
  let d: f32 = away(uv, k) * 0.4 + 0.15 * (away(uv + vec2f(px.x, 0.0), k) + away(uv - vec2f(px.x, 0.0), k) + away(uv + vec2f(0.0, px.y), k) + away(uv - vec2f(0.0, px.y), k));
  let a: f32 = smoothstep(similarity, similarity + smoothness + 0.004, d);
  var c: vec3f = unpremul(s);
  let dir: vec2f = k / max(length(k), 0.0001);
  let along: f32 = max(dot(cc(c), dir), 0.0) * spill;
  let fix: vec2f = -dir * along;
  c = c + vec3f(1.5748 * fix.y, -0.1873 * fix.x - 0.4681 * fix.y, 1.8556 * fix.x);
  let oa: f32 = a * s.a;
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)) * oa, oa);
}`,
};

const small = (n: number | undefined) => Math.abs(n ?? 0) < 1e-4;

export function gradeIsNeutral(g: Grade | undefined): boolean {
  if (!g) return true;
  const flat = (rgb?: readonly number[]) => !rgb || rgb.every(small);
  return [g.exposure, g.contrast, g.highlights, g.shadows, g.whites, g.blacks, g.temperature, g.tint, g.saturation, g.vibrance, g.hue, g.fade, g.sharpen].every(small)
    && flat(g.lift) && flat(g.gamma) && flat(g.gain);
}

export function gradeUniforms(g: Grade, detailPx: number, width: number, height: number): Record<string, UniformValue> {
  const exposure = 2 ** ((g.exposure ?? 0) * 2);
  const t = g.temperature ?? 0;
  const m = g.tint ?? 0;
  const balance = [1 + 0.34 * t + 0.1 * m, 1 - 0.22 * m + 0.02 * t, 1 - 0.42 * t + 0.1 * m];
  const keep = 0.2126 * balance[0] + 0.7152 * balance[1] + 0.0722 * balance[2];
  const lift = g.lift ?? [0, 0, 0];
  const gamma = g.gamma ?? [0, 0, 0];
  const gain = g.gain ?? [0, 0, 0];
  return {
    balance: balance.map((b) => (b / keep) * exposure),
    sharpen: (g.sharpen ?? 0) * ((g.sharpen ?? 0) > 0 ? 2.2 : 0.9),
    tone: [g.shadows ?? 0, g.highlights ?? 0, g.whites ?? 0, g.blacks ?? 0],
    feel: [g.contrast ?? 0, g.saturation ?? 0, g.vibrance ?? 0, g.fade ?? 0],
    lift: lift.map((v) => v * 0.3),
    hue: (g.hue ?? 0) * Math.PI,
    gammaInv: gamma.map((v) => 1 / 2 ** (v * 1.2)),
    gain: gain.map((v) => 1 + v * 0.6),
    detail: [detailPx / width, detailPx / height],
  };
}

export function chromaUniforms(k: ChromaKey): Record<string, UniformValue> {
  return { key: parseColor(k.color).slice(0, 3), similarity: 0.02 + k.similarity * 0.5, smoothness: k.smoothness * 0.4, spill: k.spill };
}

/** Smooth curve through the points that never overshoots. */
export function curveTable(points: CurvePoint[] | undefined): (x: number) => number {
  if (!points || points.length < 2) return (x) => x;
  const p = [...points].sort((a, b) => a[0] - b[0]);
  const n = p.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-5, p[i + 1][0] - p[i][0]));
  const m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 0;
    while (x > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0];
    const t = (x - p[i][0]) / Math.max(1e-5, h);
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

export const curvesAreNeutral = (curves: Grade['curves']): boolean =>
  !curves || [curves.m, curves.r, curves.g, curves.b].every((c) => !c || c.length < 2 || c.every(([x, y]) => Math.abs(x - y) < 1e-3));

/** 256 × 1 pixels: the master curve followed by the one of each channel. */
export function curvePixels(curves: NonNullable<Grade['curves']>): Uint8Array {
  const master = curveTable(curves.m);
  const channels = [curveTable(curves.r), curveTable(curves.g), curveTable(curves.b)];
  const out = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const base = Math.min(1, Math.max(0, master(i / 255)));
    channels.forEach((c, k) => { out[i * 4 + k] = Math.round(Math.min(1, Math.max(0, c(base))) * 255); });
    out[i * 4 + 3] = 255;
  }
  return out;
}
