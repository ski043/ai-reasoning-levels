import type { ShaderDef, UniformType, UniformValue } from '../../gpu/shader.ts';
import type { Tex } from '../../gpu/types.ts';
import { parseColor } from '../../text/engine.ts';

/** Effects for clips and effect layers. Sizes are relative to the picture's height. */

export type EffectParam =
  | { key: string; label: string; kind: 'range'; min: number; max: number; step: number; value: number; unit?: '%' | '°' | '×' }
  | { key: string; label: string; kind: 'color'; value: string }
  | { key: string; label: string; kind: 'choice'; value: string; options: readonly (readonly [string, string])[] };

export type EffectGroup = 'Blur & focus' | 'Light' | 'Film & retro' | 'Glitch' | 'Distort' | 'Stylize';

export interface EffectContext {
  /** Runs a shader over the whole layer and returns a new texture. */
  pass(shader: ShaderDef, textures: readonly Tex[], uniforms?: Record<string, UniformValue>): Tex;
  /** Gaussian blur; sigma in parts of the picture's height. */
  blur(tex: Tex, sigma: number): Tex;
  /** Time in seconds inside the element, and the running frame number. */
  time: number;
  frame: number;
  /** Pixels per picture height, and the layer's shape. */
  unit: number;
  aspect: number;
}

type Values = Record<string, number | string | boolean>;

export interface EffectDef {
  id: string;
  label: string;
  group: EffectGroup;
  params: readonly EffectParam[];
  apply(ctx: EffectContext, input: Tex, p: { n(key: string): number; c(key: string): number[]; s(key: string): string }): Tex;
}

const pct = (key: string, label: string, value: number, min = 0, max = 1): EffectParam => ({ key, label, kind: 'range', min, max, step: 0.01, value, unit: '%' });
const num = (key: string, label: string, value: number, min: number, max: number, step = 0.01, unit?: '°' | '×'): EffectParam => ({ key, label, kind: 'range', min, max, step, value, unit });

const def = (name: string, uniforms: Record<string, UniformType>, code: string, textures: readonly string[] = ['src']): ShaderDef => ({ name, textures, uniforms, code });

const MOTION_BLUR = def('motionBlur', { step2: 'vec2f' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { var c: vec4f = vec4f(0.0); for (var i: i32 = 0; i < 25; i++) { c += src(uv + step2 * (f32(i) / 24.0 - 0.5)); } return c / 25.0; }`);

const ZOOM_BLUR = def('zoomBlur', { centre: 'vec2f', amount: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let d: vec2f = uv - centre; let j: f32 = hash2(uv * res) - 0.5; var c: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 24; i++) { c += src(centre + d * (1.0 - amount * (f32(i) + j) / 24.0)); }
  return c / 24.0;
}`);

const SPIN_BLUR = def('spinBlur', { centre: 'vec2f', amount: 'f32', aspect: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let d: vec2f = (uv - centre) * vec2f(aspect, 1.0); let j: f32 = hash2(uv * res) - 0.5; var c: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 24; i++) { c += src(centre + rotate2(d, amount * ((f32(i) + j) / 24.0 - 0.5)) / vec2f(aspect, 1.0)); }
  return c / 24.0;
}`);

const TILT = def('tilt', { centre: 'f32', band: 'f32', soft: 'f32', angle: 'f32', aspect: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let p: vec2f = rotate2((uv - vec2f(0.5, centre)) * vec2f(aspect, 1.0), -angle);
  return mix(src(uv), soft4(uv), smoothstep(band, band + soft, abs(p.y)));
}`, ['src', 'soft4']);

const PIXELATE = def('pixelate', { cell: 'vec2f' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let q: vec2f = (floor(uv / cell) + vec2f(0.5)) * cell;
  return (src(q + cell * vec2f(-0.25, -0.25)) + src(q + cell * vec2f(0.25, -0.25)) + src(q + cell * vec2f(-0.25, 0.25)) + src(q + cell * vec2f(0.25, 0.25))) * 0.25;
}`);

const SHARPEN = def('sharpenFx', { amount: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let s: vec4f = src(uv); let c: vec3f = s.rgb + (s.rgb - wide(uv).rgb) * amount; return vec4f(clamp(c, vec3f(0.0), vec3f(s.a)), s.a); }`, ['src', 'wide']);

const BRIGHT = def('bright', { level: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let s: vec4f = src(uv); let k: f32 = smoothstep(level, level + 0.25, luma(s.rgb)); return vec4f(s.rgb * k, s.a); }`);

const GLOW = def('glow', { amount: 'f32', tint: 'vec3f' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let s: vec4f = src(uv); let g: vec3f = clamp(halo(uv).rgb * tint * amount, vec3f(0.0), vec3f(1.0)); return vec4f(s.rgb + g * (vec3f(s.a) - s.rgb), s.a); }`, ['src', 'halo']);

const DREAM = def('dreamFx', { amount: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let s: vec4f = src(uv); let b: vec3f = wide(uv).rgb; let screen: vec3f = s.rgb + b - s.rgb * b;
  return vec4f(mix(s.rgb, mix(screen, screen * screen, 0.45), amount), s.a);
}`, ['src', 'wide']);

const VIGNETTE = def('vignette', { amount: 'f32', size: 'f32', soft: 'f32', aspect: 'f32', color: 'vec3f' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let s: vec4f = src(uv); let p: vec2f = (uv - vec2f(0.5)) * 2.0 * mix(vec2f(1.0), vec2f(max(aspect, 1.0), max(1.0 / aspect, 1.0)) / max(max(aspect, 1.0 / aspect), 1.0), 0.35);
  let k: f32 = smoothstep(size, size + soft, length(p)) * amount;
  return vec4f(mix(s.rgb, color * s.a, k), s.a);
}`);

const LEAK = def('lightLeak', { amount: 'f32', t: 'f32', hue: 'f32', aspect: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let s: vec4f = src(uv); let p: vec2f = vec2f(uv.x * aspect, uv.y);
  let a: f32 = exp(-3.0 * distance(p, vec2f(aspect * (0.5 + 0.62 * sin(t * 0.7)), 0.15 + 0.3 * sin(t * 0.43))));
  let b: f32 = exp(-3.6 * distance(p, vec2f(aspect * (0.5 - 0.7 * cos(t * 0.52)), 0.85 + 0.25 * cos(t * 0.61))));
  let c1: vec3f = hsvToRgb(vec3f(fract(hue + 0.02), 0.85, 1.0)); let c2: vec3f = hsvToRgb(vec3f(fract(hue + 0.12), 0.7, 1.0));
  let l: vec3f = clamp((c1 * a * 1.5 + c2 * b * 1.3) * (0.75 + 0.5 * fbm(p * 1.7 + vec2f(t * 0.2, 0.0))) * amount, vec3f(0.0), vec3f(1.0));
  return vec4f(s.rgb + l * (vec3f(s.a) - s.rgb), s.a);
}`);

const EXPOSE = def('expose', { gain: 'f32', add2: 'f32' }, 'fn fx(uv: vec2f) -> vec4f { let s: vec4f = src(uv); return vec4f(clamp(s.rgb * gain + vec3f(add2 * s.a), vec3f(0.0), vec3f(s.a)), s.a); }');

const SPOT = def('spotlight', { centre: 'vec2f', radius: 'f32', soft: 'f32', amount: 'f32', aspect: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let s: vec4f = src(uv); let d: f32 = length((uv - centre) * vec2f(aspect, 1.0)); return vec4f(s.rgb * (1.0 - amount * smoothstep(radius, radius + soft + 0.002, d)), s.a); }`);

const GRAIN = def('grain', { amount: 'f32', cell: 'f32', seed: 'f32', color: 'f32' }, /* wgsl */ `
fn g(p: vec2f, n: f32) -> f32 { return hash3(p, n) + hash3(p + vec2f(37.0, 11.0), n) - 1.0; }
fn fx(uv: vec2f) -> vec4f {
  let s: vec4f = src(uv); let p: vec2f = floor(uv * res / cell);
  let m: f32 = g(p, seed); let c: vec3f = mix(vec3f(m), vec3f(m, g(p, seed + 7.0), g(p, seed + 13.0)), color);
  let l: f32 = luma(s.rgb); let k: f32 = amount * (0.35 + 0.65 * (1.0 - abs(2.0 * l - 1.0)));
  return vec4f(clamp(s.rgb + c * k * 0.32 * s.a, vec3f(0.0), vec3f(s.a)), s.a);
}`);

const VHS = def('vhs', { amount: 'f32', t: 'f32', frame: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let lines: f32 = 270.0; let row: f32 = floor(uv.y * lines);
  let wob: f32 = (noise2(vec2f(uv.y * 18.0, t * 2.3)) - 0.5) * 0.006 + (hash3(vec2f(row, 0.0), frame) - 0.5) * 0.0022;
  let track: f32 = smoothstep(0.045, 0.0, abs(uv.y - fract(1.0 - t * 0.09))) ;
  var u: vec2f = uv + vec2f((wob + track * (hash3(vec2f(row, 3.0), frame) - 0.5) * 0.05) * amount, 0.0);
  let s: f32 = 0.0045 * amount;
  let r: vec4f = src(u + vec2f(s, 0.0)); let g: vec4f = src(u); let b: vec4f = src(u - vec2f(s * 1.3, 0.0));
  var c: vec3f = vec3f(r.r, g.g, b.b);
  var smear: vec3f = vec3f(0.0); for (var i: i32 = 0; i < 6; i++) { smear += src(u - vec2f(f32(i) * 0.0026 * amount, 0.0)).rgb; } smear = smear / 6.0;
  let y: f32 = luma(c); c = mix(c, vec3f(y) + (smear - vec3f(luma(smear))) * 1.25, 0.75 * amount);
  let n: f32 = hash3(vec2f(floor(uv.x * 420.0), row), frame);
  c += vec3f((n - 0.5) * 0.12 * amount + step(0.9975 - 0.02 * track, n) * 0.4 * amount);
  c *= 1.0 - 0.1 * amount * (0.5 + 0.5 * sin(uv.y * lines * PI * 2.0));
  return vec4f(clamp(c, vec3f(0.0), vec3f(g.a)), g.a);
}`);

const CRT = def('crt', { amount: 'f32', bend: 'f32', aspect: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  var p: vec2f = uv * 2.0 - vec2f(1.0); p = p * (vec2f(1.0) + bend * 0.12 * vec2f(p.y * p.y, p.x * p.x)); let q: vec2f = p * 0.5 + vec2f(0.5);
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) { return vec4f(0.0, 0.0, 0.0, src(uv).a); }
  let s: vec4f = src(q); let rows: f32 = 240.0; let beam: f32 = 0.5 + 0.5 * cos((q.y * rows) * PI * 2.0);
  let col: f32 = fmod(floor(q.x * rows * aspect * 1.5), 3.0);
  let m: vec3f = vec3f(select(0.72, 1.25, col < 0.5), select(0.72, 1.25, col > 0.5 && col < 1.5), select(0.72, 1.25, col > 1.5));
  let c: vec3f = s.rgb * mix(vec3f(1.0), m * (0.62 + 0.62 * beam), amount) * (1.0 - 0.25 * bend * dot(p, p) * 0.5);
  return vec4f(clamp(c, vec3f(0.0), vec3f(s.a)), s.a);
}`);

const OLDFILM = def('oldFilm', { amount: 'f32', frame: 'f32', aspect: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let jump: vec2f = vec2f(hash1(frame) - 0.5, hash1(frame + 91.0) - 0.5) * vec2f(0.002, 0.006) * amount;
  let s: vec4f = src(uv + jump); let y: f32 = luma(s.rgb);
  var c: vec3f = mix(s.rgb, y * vec3f(1.06, 0.95, 0.76), amount);
  c *= 1.0 + (hash1(frame + 17.0) - 0.5) * 0.16 * amount;
  for (var i: i32 = 0; i < 3; i++) { let f: f32 = f32(i); let x: f32 = hash1(floor(frame / 5.0) + f * 31.0); let on: f32 = step(0.45, hash1(floor(frame / 5.0) + f * 57.0));
    c = mix(c, vec3f(0.88 * s.a), on * amount * 0.45 * smoothstep(0.0011, 0.0, abs(uv.x - x + 0.002 * sin(uv.y * 9.0)))); }
  for (var j: i32 = 0; j < 4; j++) { let f: f32 = f32(j); let at: vec2f = vec2f(hash1(frame * 3.0 + f * 13.0), hash1(frame * 3.0 + f * 29.0)); let r: f32 = 0.002 + 0.006 * hash1(frame + f * 7.0);
    let d: f32 = length((uv - at) * vec2f(aspect, 1.0)) + 0.004 * noise2(uv * 220.0); c = mix(c, vec3f(0.06 * s.a), amount * 0.85 * smoothstep(r, r * 0.6, d) * step(0.35, hash1(frame + f * 41.0))); }
  c += vec3f((hash3(floor(uv * res / 2.0), frame) - 0.5) * 0.14 * amount);
  c *= 1.0 - amount * 0.55 * smoothstep(0.55, 1.35, length((uv - vec2f(0.5)) * 2.0));
  return vec4f(clamp(c, vec3f(0.0), vec3f(s.a)), s.a);
}`);

const RGB_SPLIT = def('rgbSplit', { shift: 'vec2f' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let g: vec4f = src(uv); let r: vec4f = src(uv + shift); let b: vec4f = src(uv - shift); return vec4f(r.r, g.g, b.b, max(g.a, max(r.a, b.a))); }`);

const GLITCH = def('glitchFx', { amount: 'f32', tick: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let burst: f32 = step(0.32, hash1(tick * 1.0 + 5.0)); let k: f32 = amount * burst;
  let row: f32 = floor(uv.y * (6.0 + 26.0 * hash1(tick + 2.0))); let on: f32 = step(1.0 - 0.42 * k, hash3(vec2f(row, 1.0), tick));
  let x: f32 = (hash3(vec2f(row, 2.0), tick) - 0.5) * 0.3 * k * on;
  let block: vec2f = floor(uv * vec2f(14.0, 9.0)); let jump: f32 = step(1.0 - 0.09 * k, hash3(block, tick + 3.0));
  let u: vec2f = vec2f(fract(uv.x + x + jump * 0.12 + 1.0), uv.y);
  let s: f32 = (0.004 + 0.02 * on) * k;
  let g: vec4f = src(u); var c: vec3f = vec3f(src(u + vec2f(s, 0.0)).r, g.g, src(u - vec2f(s, 0.0)).b);
  c = mix(c, vec3f(g.a) - c, step(1.0 - 0.02 * k, hash3(block + vec2f(40.0, 0.0), tick)));
  c += vec3f((hash3(floor(uv * vec2f(320.0, 180.0)), tick) - 0.5) * 0.12 * k);
  return vec4f(clamp(c, vec3f(0.0), vec3f(g.a)), g.a);
}`);

const HALFTONE = def('halftone', { cell: 'f32', amount: 'f32' }, /* wgsl */ `
fn dots(uv: vec2f, a: f32, v: f32) -> f32 { let p: vec2f = rotate2(uv * res / cell, a); let d: f32 = length(fract(p) - vec2f(0.5)); return smoothstep(0.08, -0.08, d - sqrt(clamp(v, 0.0, 1.0)) * 0.72); }
fn fx(uv: vec2f) -> vec4f {
  let s: vec4f = src(uv); let c: vec3f = unpremul(s); let k: f32 = 1.0 - max(c.r, max(c.g, c.b)); let q: vec3f = (vec3f(1.0) - c - vec3f(k)) / max(1.0 - k, 0.001);
  let ink: vec3f = (vec3f(1.0) - vec3f(dots(uv, 0.26, q.x), dots(uv, 1.31, q.y), dots(uv, 0.0, q.z))) * (1.0 - dots(uv, 0.785, k));
  return vec4f(mix(c, ink, amount) * s.a, s.a);
}`);

const POSTER = def('posterize', { levels: 'f32', amount: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let s: vec4f = src(uv); let c: vec3f = unpremul(s); return vec4f(mix(c, floor(c * levels + vec3f(0.5)) / levels, amount) * s.a, s.a); }`);

const DUOTONE = def('duotone', { dark: 'vec3f', light: 'vec3f', amount: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let s: vec4f = src(uv); let c: vec3f = unpremul(s); let y: f32 = luma(c); return vec4f(mix(c, mix(dark, light, smoothstep(0.02, 0.98, y)), amount) * s.a, s.a); }`);

const INVERT = def('invert', { amount: 'f32' }, 'fn fx(uv: vec2f) -> vec4f { let s: vec4f = src(uv); return vec4f(mix(s.rgb, vec3f(s.a) - s.rgb, amount), s.a); }');

const PALETTE = def('palette', { amount: 'f32', kind: 'f32', frame: 'f32' }, /* wgsl */ `
fn heat(x: f32) -> vec3f { let a: vec3f = mix(vec3f(0.02, 0.0, 0.18), vec3f(0.42, 0.0, 0.62), smoothstep(0.0, 0.28, x)); let b: vec3f = mix(a, vec3f(0.95, 0.25, 0.1), smoothstep(0.25, 0.55, x)); let c: vec3f = mix(b, vec3f(1.0, 0.85, 0.15), smoothstep(0.52, 0.8, x)); return mix(c, vec3f(1.0), smoothstep(0.82, 1.0, x)); }
fn fx(uv: vec2f) -> vec4f {
  let s: vec4f = src(uv); let c: vec3f = unpremul(s); let y: f32 = luma(c); var o: vec3f = heat(y);
  if (kind > 0.5) { let n: f32 = (hash3(floor(uv * res / 2.0), frame) - 0.5) * 0.22; o = vec3f(0.1, 1.0, 0.25) * clamp(pow(y, 0.7) * 1.25 + n, 0.0, 1.0) * (0.88 + 0.12 * sin(uv.y * res.y * 1.6)); o *= 1.0 - 0.75 * smoothstep(0.7, 1.35, length((uv - vec2f(0.5)) * 2.0)); }
  return vec4f(mix(c, o, amount) * s.a, s.a);
}`);

const SKETCH = def('sketch', { width: 'f32', amount: 'f32', keep: 'f32' }, /* wgsl */ `
fn y(uv: vec2f) -> f32 { return luma(src(uv).rgb); }
fn fx(uv: vec2f) -> vec4f {
  let s: vec4f = src(uv); let d: vec2f = width / res;
  let gx: f32 = y(uv + vec2f(d.x, -d.y)) + 2.0 * y(uv + vec2f(d.x, 0.0)) + y(uv + d) - y(uv - d) - 2.0 * y(uv - vec2f(d.x, 0.0)) - y(uv + vec2f(-d.x, d.y));
  let gy: f32 = y(uv + vec2f(-d.x, d.y)) + 2.0 * y(uv + vec2f(0.0, d.y)) + y(uv + d) - y(uv - d) - 2.0 * y(uv - vec2f(0.0, d.y)) - y(uv + vec2f(d.x, -d.y));
  let line: f32 = clamp(sqrt(gx * gx + gy * gy) * amount * 2.2, 0.0, 1.0); let c: vec3f = unpremul(s);
  let steps: vec3f = floor(c * 5.0 + vec3f(0.5)) / 5.0; let paper: vec3f = mix(vec3f(0.97, 0.96, 0.93), mix(c, steps, 0.7), keep);
  return vec4f(paper * (1.0 - line * 0.92) * s.a, s.a);
}`);

const MIRROR = def('mirror', { mode: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  var p: vec2f = uv;
  if (mode < 0.5) { p.x = 0.5 - abs(uv.x - 0.5); } else if (mode < 1.5) { p.x = 0.5 + abs(uv.x - 0.5); }
  else if (mode < 2.5) { p.y = 0.5 - abs(uv.y - 0.5); } else if (mode < 3.5) { p.y = 0.5 + abs(uv.y - 0.5); }
  else { p = vec2f(0.5) - abs(uv - vec2f(0.5)); }
  return src(p);
}`);

const KALEIDO = def('kaleido', { sides: 'f32', turn: 'f32', aspect: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * vec2f(aspect, 1.0); let r: f32 = length(p); let w: f32 = PI / sides; let a: f32 = abs(fmod(atan2(p.y, p.x) + turn, 2.0 * w) - w) - turn;
  var q: vec2f = vec2f(cos(a), sin(a)) * r / vec2f(aspect, 1.0) + vec2f(0.5); q = vec2f(1.0) - abs(fract(q * 0.5) * 2.0 - vec2f(1.0)); return src(q);
}`);

const BULGE = def('bulge', { amount: 'f32', centre: 'vec2f', radius: 'f32', aspect: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let d: vec2f = (uv - centre) * vec2f(aspect, 1.0); let r: f32 = length(d) / radius; if (r >= 1.0) { return src(uv); } let k: f32 = pow(max(r, 0.0001), amount); return src(centre + d * k / vec2f(aspect, 1.0)); }`);

const SWIRL = def('swirl', { amount: 'f32', centre: 'vec2f', radius: 'f32', aspect: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let d: vec2f = (uv - centre) * vec2f(aspect, 1.0); let r: f32 = clamp(1.0 - length(d) / radius, 0.0, 1.0); return src(centre + rotate2(d, amount * r * r) / vec2f(aspect, 1.0)); }`);

const WAVE = def('waveFx', { amount: 'f32', count: 'f32', phase: 'f32', vertical: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let o: vec2f = select(vec2f(sin(uv.y * count * 2.0 * PI + phase) * amount, 0.0), vec2f(0.0, sin(uv.x * count * 2.0 * PI + phase) * amount), vertical > 0.5); let q: vec2f = uv + o; return src(vec2f(1.0) - abs(vec2f(1.0) - abs(q))); }`);

const RIPPLE = def('rippleFx', { amount: 'f32', centre: 'vec2f', phase: 'f32', aspect: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let d: vec2f = (uv - centre) * vec2f(aspect, 1.0); let r: f32 = length(d); let w: f32 = sin(r * 42.0 - phase) * amount * exp(-r * 2.2); return src(uv + d / max(r, 0.001) * w / vec2f(aspect, 1.0)); }`);

const TRANSFORM = def('moveFx', { shift: 'vec2f', zoom: 'f32', angle: 'f32', aspect: 'f32' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let p: vec2f = rotate2((uv - vec2f(0.5)) * vec2f(aspect, 1.0), -angle) / vec2f(aspect, 1.0) / zoom + vec2f(0.5) - shift; return src(vec2f(1.0) - abs(vec2f(1.0) - abs(p))); }`);

const TILES = def('tiles', { count: 'f32' }, 'fn fx(uv: vec2f) -> vec4f { return src(fract(uv * count)); }');

const BARS = def('bars', { size: 'f32', vertical: 'f32', color: 'vec3f' }, /* wgsl */ `
fn fx(uv: vec2f) -> vec4f { let s: vec4f = src(uv); let x: f32 = select(min(uv.y, 1.0 - uv.y), min(uv.x, 1.0 - uv.x), vertical > 0.5); let n: f32 = select(res.y, res.x, vertical > 0.5); let k: f32 = clamp((size - x) * n + 0.5, 0.0, 1.0); return mix(s, vec4f(color, 1.0), k * step(0.0001, size)); }`);

const seed = (ctx: EffectContext) => ctx.frame % 100000;
const wrap = (x: number) => x % 1000;

export const EFFECTS: readonly EffectDef[] = [
  { id: 'blur', label: 'Blur', group: 'Blur & focus', params: [pct('amount', 'Amount', 0.3)], apply: (c, t, p) => c.blur(t, p.n('amount') ** 1.6 * 0.09) },
  {
    id: 'motionBlur', label: 'Motion blur', group: 'Blur & focus', params: [pct('amount', 'Amount', 0.35), num('angle', 'Angle', 0, -180, 180, 1, '°')],
    apply: (c, t, p) => { const a = (p.n('angle') * Math.PI) / 180; const l = p.n('amount') * 0.22; return c.pass(MOTION_BLUR, [t], { step2: [(Math.cos(a) * l) / c.aspect, Math.sin(a) * l] }); },
  },
  { id: 'zoomBlur', label: 'Zoom blur', group: 'Blur & focus', params: [pct('amount', 'Amount', 0.35), pct('x', 'Centre X', 0.5), pct('y', 'Centre Y', 0.5)], apply: (c, t, p) => c.pass(ZOOM_BLUR, [t], { centre: [p.n('x'), p.n('y')], amount: p.n('amount') * 0.5 }) },
  { id: 'spinBlur', label: 'Spin blur', group: 'Blur & focus', params: [pct('amount', 'Amount', 0.35), pct('x', 'Centre X', 0.5), pct('y', 'Centre Y', 0.5)], apply: (c, t, p) => c.pass(SPIN_BLUR, [t], { centre: [p.n('x'), p.n('y')], amount: p.n('amount') * 0.9, aspect: c.aspect }) },
  {
    id: 'tiltShift', label: 'Tilt shift', group: 'Blur & focus', params: [pct('amount', 'Blur', 0.5), pct('centre', 'Position', 0.5), pct('band', 'Sharp area', 0.12, 0, 0.5), pct('soft', 'Softness', 0.25, 0.01, 0.6), num('angle', 'Angle', 0, -90, 90, 1, '°')],
    apply: (c, t, p) => c.pass(TILT, [t, c.blur(t, p.n('amount') * 0.022)], { centre: p.n('centre'), band: p.n('band'), soft: p.n('soft'), angle: (p.n('angle') * Math.PI) / 180, aspect: c.aspect }),
  },
  { id: 'sharpen', label: 'Sharpen', group: 'Blur & focus', params: [pct('amount', 'Amount', 0.4)], apply: (c, t, p) => c.pass(SHARPEN, [t, c.blur(t, 0.0018)], { amount: p.n('amount') * 2.4 }) },
  { id: 'dream', label: 'Dreamy', group: 'Blur & focus', params: [pct('amount', 'Amount', 0.6), pct('size', 'Softness', 0.4)], apply: (c, t, p) => c.pass(DREAM, [t, c.blur(t, 0.004 + p.n('size') * 0.04)], { amount: p.n('amount') }) },

  {
    id: 'glow', label: 'Glow', group: 'Light', params: [pct('amount', 'Strength', 0.6), pct('size', 'Size', 0.4), pct('level', 'From brightness', 0.55), { key: 'color', label: 'Colour', kind: 'color', value: '#ffffff' }],
    apply: (c, t, p) => c.pass(GLOW, [t, c.blur(c.pass(BRIGHT, [t], { level: p.n('level') * 0.85 }), 0.006 + p.n('size') * 0.06)], { amount: p.n('amount') * 1.8, tint: p.c('color') }),
  },
  { id: 'vignette', label: 'Vignette', group: 'Light', params: [pct('amount', 'Strength', 0.55), pct('size', 'Size', 0.55), pct('soft', 'Softness', 0.6, 0.02, 1), { key: 'color', label: 'Colour', kind: 'color', value: '#000000' }], apply: (c, t, p) => c.pass(VIGNETTE, [t], { amount: p.n('amount'), size: p.n('size') * 1.25, soft: p.n('soft') * 1.2, aspect: c.aspect, color: p.c('color') }) },
  { id: 'lightLeak', label: 'Light leak', group: 'Light', params: [pct('amount', 'Strength', 0.6), num('speed', 'Speed', 1, 0, 4, 0.05, '×'), pct('hue', 'Hue', 0.04)], apply: (c, t, p) => c.pass(LEAK, [t], { amount: p.n('amount'), t: 3 + c.time * p.n('speed'), hue: p.n('hue'), aspect: c.aspect }) },
  { id: 'strobe', label: 'Strobe', group: 'Light', params: [pct('amount', 'Strength', 0.7), num('rate', 'Flashes per second', 4, 0.5, 15, 0.5)], apply: (c, t, p) => { const x = (c.time * p.n('rate')) % 1; const k = Math.max(0, 1 - x * 3.2) * p.n('amount'); return c.pass(EXPOSE, [t], { gain: 1 + k, add2: k * 0.55 }); } },
  { id: 'flicker', label: 'Flicker', group: 'Light', params: [pct('amount', 'Strength', 0.4), num('rate', 'Changes per second', 12, 1, 30, 1)], apply: (c, t, p) => { const n = Math.sin(Math.floor(c.time * p.n('rate')) * 12.9898) * 43758.5453; return c.pass(EXPOSE, [t], { gain: 1 - (n - Math.floor(n)) * p.n('amount') * 0.7, add2: 0 }); } },
  { id: 'spotlight', label: 'Spotlight', group: 'Light', params: [pct('amount', 'Darkness', 0.75), pct('x', 'Centre X', 0.5), pct('y', 'Centre Y', 0.5), pct('radius', 'Size', 0.25, 0.02, 1), pct('soft', 'Softness', 0.15, 0, 0.8)], apply: (c, t, p) => c.pass(SPOT, [t], { centre: [p.n('x'), p.n('y')], radius: p.n('radius'), soft: p.n('soft'), amount: p.n('amount'), aspect: c.aspect }) },

  { id: 'grain', label: 'Film grain', group: 'Film & retro', params: [pct('amount', 'Strength', 0.35), num('size', 'Grain size', 1.4, 1, 5, 0.1), pct('color', 'Colour noise', 0)], apply: (c, t, p) => c.pass(GRAIN, [t], { amount: p.n('amount'), cell: Math.max(1, (p.n('size') * c.unit) / 1080), seed: seed(c), color: p.n('color') }) },
  { id: 'vhs', label: 'Video tape', group: 'Film & retro', params: [pct('amount', 'Wear', 0.7)], apply: (c, t, p) => c.pass(VHS, [t], { amount: p.n('amount'), t: wrap(c.time), frame: seed(c) }) },
  { id: 'crt', label: 'Tube TV', group: 'Film & retro', params: [pct('amount', 'Lines', 0.6), pct('bend', 'Curve', 0.5)], apply: (c, t, p) => c.pass(CRT, [t], { amount: p.n('amount'), bend: p.n('bend'), aspect: c.aspect }) },
  { id: 'oldFilm', label: 'Silent film', group: 'Film & retro', params: [pct('amount', 'Age', 0.8)], apply: (c, t, p) => c.pass(OLDFILM, [t], { amount: p.n('amount'), frame: Math.floor(c.time * 16) % 100000, aspect: c.aspect }) },
  { id: 'bars', label: 'Cinema bars', group: 'Film & retro', params: [{ key: 'ratio', label: 'Format', kind: 'choice', value: '2.39', options: [['1.85', '1.85 : 1'], ['2', '2 : 1'], ['2.39', '2.39 : 1'], ['2.76', '2.76 : 1'], ['1', '1 : 1'], ['0.5625', '9 : 16']] }, { key: 'color', label: 'Colour', kind: 'color', value: '#000000' }], apply: (c, t, p) => { const r = Number(p.s('ratio')) || 2.39; const wide = r > c.aspect; return c.pass(BARS, [t], { size: Math.max(0, (1 - (wide ? c.aspect / r : r / c.aspect)) / 2), vertical: wide ? 0 : 1, color: p.c('color') }); } },

  { id: 'rgbSplit', label: 'Colour split', group: 'Glitch', params: [pct('amount', 'Distance', 0.3), num('angle', 'Angle', 0, -180, 180, 1, '°')], apply: (c, t, p) => { const a = (p.n('angle') * Math.PI) / 180; const l = p.n('amount') * 0.045; return c.pass(RGB_SPLIT, [t], { shift: [(Math.cos(a) * l) / c.aspect, Math.sin(a) * l] }); } },
  { id: 'glitch', label: 'Glitch', group: 'Glitch', params: [pct('amount', 'Strength', 0.6), num('rate', 'Changes per second', 12, 2, 30, 1)], apply: (c, t, p) => c.pass(GLITCH, [t], { amount: p.n('amount'), tick: Math.floor(c.time * p.n('rate')) % 10000 }) },
  { id: 'pixelate', label: 'Pixelate', group: 'Glitch', params: [pct('amount', 'Size', 0.3)], apply: (c, t, p) => { const s = 0.004 + p.n('amount') ** 1.7 * 0.16; return c.pass(PIXELATE, [t], { cell: [s / c.aspect, s] }); } },

  { id: 'shake', label: 'Camera shake', group: 'Distort', params: [pct('amount', 'Strength', 0.35), num('rate', 'Speed', 14, 2, 30, 1)], apply: (c, t, p) => { const k = c.time * p.n('rate'); const a = p.n('amount'); const w = (o: number) => Math.sin(k * 1.7 + o) * 0.6 + Math.sin(k * 2.9 + o * 2.3) * 0.4; return c.pass(TRANSFORM, [t], { shift: [(w(0) * a * 0.03) / c.aspect, w(4) * a * 0.03], zoom: 1 + a * 0.075, angle: w(9) * a * 0.025, aspect: c.aspect }); } },
  { id: 'pulse', label: 'Beat zoom', group: 'Distort', params: [pct('amount', 'Strength', 0.4), num('bpm', 'Beats per minute', 120, 40, 200, 1)], apply: (c, t, p) => { const x = (c.time * p.n('bpm')) / 60 % 1; return c.pass(TRANSFORM, [t], { shift: [0, 0], zoom: 1 + p.n('amount') * 0.25 * Math.exp(-x * 5), angle: 0, aspect: c.aspect }); } },
  { id: 'mirror', label: 'Mirror', group: 'Distort', params: [{ key: 'mode', label: 'Side', kind: 'choice', value: '0', options: [['0', 'Left'], ['1', 'Right'], ['2', 'Top'], ['3', 'Bottom'], ['4', 'All four']] }], apply: (c, t, p) => c.pass(MIRROR, [t], { mode: Number(p.s('mode')) || 0 }) },
  { id: 'kaleidoscope', label: 'Kaleidoscope', group: 'Distort', params: [num('sides', 'Sides', 6, 2, 16, 1), num('speed', 'Rotation', 0.2, -2, 2, 0.05, '×')], apply: (c, t, p) => c.pass(KALEIDO, [t], { sides: p.n('sides'), turn: c.time * p.n('speed') * 0.6, aspect: c.aspect }) },
  { id: 'bulge', label: 'Lens', group: 'Distort', params: [num('amount', 'Strength', 0.4, -0.7, 1.5), pct('x', 'Centre X', 0.5), pct('y', 'Centre Y', 0.5), pct('radius', 'Size', 0.7, 0.05, 1.5)], apply: (c, t, p) => c.pass(BULGE, [t], { amount: p.n('amount'), centre: [p.n('x'), p.n('y')], radius: p.n('radius'), aspect: c.aspect }) },
  { id: 'swirl', label: 'Swirl', group: 'Distort', params: [num('amount', 'Strength', 0.5, -1, 1), pct('x', 'Centre X', 0.5), pct('y', 'Centre Y', 0.5), pct('radius', 'Size', 0.6, 0.05, 1.5)], apply: (c, t, p) => c.pass(SWIRL, [t], { amount: p.n('amount') * 8, centre: [p.n('x'), p.n('y')], radius: p.n('radius'), aspect: c.aspect }) },
  { id: 'wave', label: 'Waves', group: 'Distort', params: [pct('amount', 'Strength', 0.3), num('count', 'Waves', 4, 1, 30, 0.5), num('speed', 'Speed', 1, 0, 5, 0.05, '×'), { key: 'dir', label: 'Direction', kind: 'choice', value: 'h', options: [['h', 'Horizontal'], ['v', 'Vertical']] }], apply: (c, t, p) => c.pass(WAVE, [t], { amount: p.n('amount') * 0.06, count: p.n('count'), phase: wrap(c.time * p.n('speed') * 4), vertical: p.s('dir') === 'v' ? 1 : 0 }) },
  { id: 'ripple', label: 'Ripple', group: 'Distort', params: [pct('amount', 'Strength', 0.4), num('speed', 'Speed', 1, 0, 5, 0.05, '×'), pct('x', 'Centre X', 0.5), pct('y', 'Centre Y', 0.5)], apply: (c, t, p) => c.pass(RIPPLE, [t], { amount: p.n('amount') * 0.035, centre: [p.n('x'), p.n('y')], phase: wrap(c.time * p.n('speed') * 8), aspect: c.aspect }) },
  { id: 'tiles', label: 'Video wall', group: 'Distort', params: [num('count', 'Per row', 3, 2, 8, 1)], apply: (c, t, p) => c.pass(TILES, [t], { count: Math.round(p.n('count')) }) },

  { id: 'duotone', label: 'Duotone', group: 'Stylize', params: [pct('amount', 'Strength', 1), { key: 'dark', label: 'Shadows', kind: 'color', value: '#1b1464' }, { key: 'light', label: 'Highlights', kind: 'color', value: '#ffd166' }], apply: (c, t, p) => c.pass(DUOTONE, [t], { amount: p.n('amount'), dark: p.c('dark'), light: p.c('light') }) },
  { id: 'halftone', label: 'Print dots', group: 'Stylize', params: [pct('amount', 'Strength', 1), pct('size', 'Dot size', 0.3, 0.05, 1)], apply: (c, t, p) => c.pass(HALFTONE, [t], { amount: p.n('amount'), cell: Math.max(2, (4 + p.n('size') * 26) * (c.unit / 1080)) }) },
  { id: 'posterize', label: 'Poster', group: 'Stylize', params: [pct('amount', 'Strength', 1), num('levels', 'Levels', 4, 2, 12, 1)], apply: (c, t, p) => c.pass(POSTER, [t], { amount: p.n('amount'), levels: p.n('levels') }) },
  { id: 'comic', label: 'Comic', group: 'Stylize', params: [pct('amount', 'Lines', 0.7), pct('keep', 'Colour', 1), num('width', 'Line width', 1.6, 0.5, 5, 0.1)], apply: (c, t, p) => c.pass(SKETCH, [t], { amount: p.n('amount'), keep: p.n('keep'), width: Math.max(0.75, (p.n('width') * c.unit) / 1080) }) },
  { id: 'invert', label: 'Negative', group: 'Stylize', params: [pct('amount', 'Strength', 1)], apply: (c, t, p) => c.pass(INVERT, [t], { amount: p.n('amount') }) },
  { id: 'thermal', label: 'Heat camera', group: 'Stylize', params: [pct('amount', 'Strength', 1)], apply: (c, t, p) => c.pass(PALETTE, [t], { amount: p.n('amount'), kind: 0, frame: 0 }) },
  { id: 'nightVision', label: 'Night vision', group: 'Stylize', params: [pct('amount', 'Strength', 1)], apply: (c, t, p) => c.pass(PALETTE, [t], { amount: p.n('amount'), kind: 1, frame: seed(c) }) },
];

const byId = new Map(EFFECTS.map((e) => [e.id, e]));
export const effectDef = (id: string): EffectDef | undefined => byId.get(id);

export function defaultParams(id: string): Values {
  return Object.fromEntries((effectDef(id)?.params ?? []).map((p) => [p.key, p.value]));
}

export function effectReader(effect: EffectDef, values: Values) {
  const find = (key: string) => effect.params.find((p) => p.key === key);
  return {
    n(key: string): number {
      const param = find(key);
      const raw = Number(values[key] ?? param?.value ?? 0);
      const value = Number.isFinite(raw) ? raw : Number(param?.value ?? 0);
      return param?.kind === 'range' ? Math.min(param.max, Math.max(param.min, value)) : value;
    },
    c: (key: string): number[] => parseColor(String(values[key] ?? find(key)?.value ?? '#ffffff')).slice(0, 3),
    s: (key: string): string => String(values[key] ?? find(key)?.value ?? ''),
  };
}

export const EFFECT_SHADERS: readonly ShaderDef[] = [
  MOTION_BLUR, ZOOM_BLUR, SPIN_BLUR, TILT, PIXELATE, SHARPEN, BRIGHT, GLOW, DREAM, VIGNETTE, LEAK, EXPOSE, SPOT, GRAIN, VHS, CRT, OLDFILM, RGB_SPLIT, GLITCH,
  HALFTONE, POSTER, DUOTONE, INVERT, PALETTE, SKETCH, MIRROR, KALEIDO, BULGE, SWIRL, WAVE, RIPPLE, TRANSFORM, TILES, BARS,
];
