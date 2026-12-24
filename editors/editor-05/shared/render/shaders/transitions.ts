import type { ShaderDef } from '../../gpu/shader.ts';

/**
 * A transition mixes two complete pictures: `a` leaves, `b` arrives, and `p`
 * runs from 0 to 1. Both may be transparent, which overlays rely on.
 */
export interface TransitionDef {
  id: string;
  label: string;
  group: 'Basic' | 'Wipe' | 'Move' | 'Camera' | 'Creative';
  duration: number;
  shader: ShaderDef;
}

const make = (id: string, label: string, group: TransitionDef['group'], code: string, duration = 0.8): TransitionDef => ({
  id, label, group, duration,
  shader: { name: `t_${id}`, textures: ['a', 'b'], uniforms: { p: 'f32', aspect: 'f32' }, code: `${HELPERS}\n${code}` },
});

const HELPERS = /* wgsl */ `
fn soft(x: f32) -> f32 { return x * x * (3.0 - 2.0 * x); }
fn inside(u: vec2f) -> f32 { return step(0.0, u.x) * step(u.x, 1.0) * step(0.0, u.y) * step(u.y, 1.0); }
fn fold(u: vec2f) -> vec2f { return vec2f(1.0) - abs(vec2f(1.0) - abs(u)); }
fn aIn(u: vec2f) -> vec4f { return a(u) * inside(u); }
fn bIn(u: vec2f) -> vec4f { return b(u) * inside(u); }`;

const wipe = (id: string, label: string, axis: string) => make(id, label, 'Wipe', `fn fx(uv: vec2f) -> vec4f { let x: f32 = ${axis}; let e: f32 = 0.012; return mix(a(uv), b(uv), 1.0 - smoothstep(p * (1.0 + e) - e, p * (1.0 + e), x)); }`);
const slide = (id: string, label: string, dir: string) => make(id, label, 'Move', `fn fx(uv: vec2f) -> vec4f { let k: f32 = 1.0 - soft(p); let u: vec2f = uv - ${dir} * k; let f: vec4f = bIn(u); return f + a(uv) * (1.0 - 0.35 * soft(p)) * (1.0 - inside(u)); }`, 0.7);
const push = (id: string, label: string, dir: string) => make(id, label, 'Move', `fn fx(uv: vec2f) -> vec4f { let k: f32 = soft(p); return aIn(uv + ${dir} * k) + bIn(uv - ${dir} * (1.0 - k)); }`, 0.7);
const whip = (id: string, label: string, dir: string) => make(id, label, 'Camera', /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let k: f32 = p * p * p * (p * (p * 6.0 - 15.0) + 10.0); let v: f32 = 0.42 * sin(p * PI) * sin(p * PI);
  var c: vec4f = vec4f(0.0);
  let turn: f32 = select(0.0, 1.0, dot(${dir}, vec2f(1.0)) < 0.0);
  for (var i: i32 = 0; i < 16; i++) {
    let u: vec2f = uv + ${dir} * (k * 2.0 + v * (f32(i) / 15.0 - 0.5));
    let q: vec2f = fold(vec2f(fmod(u.x, 2.0), fmod(u.y, 2.0)));
    c += select(a(q), b(q), dot(u, ${dir}) + turn >= 1.5);
  }
  return c / 16.0;
}`, 0.6);

export const TRANSITIONS: readonly TransitionDef[] = [
  make('dissolve', 'Dissolve', 'Basic', 'fn fx(uv: vec2f) -> vec4f { return mix(a(uv), b(uv), p); }'),
  make('film', 'Film dissolve', 'Basic', 'fn fx(uv: vec2f) -> vec4f { let x: vec4f = a(uv); let y: vec4f = b(uv); return vec4f(toGamma(mix(toLinear(x.rgb), toLinear(y.rgb), p)), mix(x.a, y.a, p)); }'),
  make('black', 'Through black', 'Basic', 'fn fx(uv: vec2f) -> vec4f { let k: f32 = abs(p * 2.0 - 1.0); let c: vec4f = select(a(uv), b(uv), p >= 0.5); return vec4f(c.rgb * k, c.a); }', 1),
  make('white', 'Through white', 'Basic', 'fn fx(uv: vec2f) -> vec4f { let k: f32 = abs(p * 2.0 - 1.0); let c: vec4f = select(a(uv), b(uv), p >= 0.5); return vec4f(mix(vec3f(c.a), c.rgb, k), c.a); }', 1),
  make('blur', 'Blur', 'Basic', /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let r: f32 = sin(p * PI) * 0.06; var x: vec4f = vec4f(0.0); var y: vec4f = vec4f(0.0); let j: f32 = hash2(uv * res) * 6.2831;
  for (var i: i32 = 0; i < 20; i++) { let g: f32 = f32(i) * 2.39996 + j; let o: vec2f = vec2f(cos(g) / aspect, sin(g)) * r * sqrt((f32(i) + 0.5) / 20.0); x += a(uv + o); y += b(uv + o); }
  return mix(x, y, soft(clamp(p * 1.6 - 0.3, 0.0, 1.0))) / 20.0;
}`),

  wipe('wipeRight', 'Wipe right', 'uv.x'),
  wipe('wipeLeft', 'Wipe left', '1.0 - uv.x'),
  wipe('wipeDown', 'Wipe down', 'uv.y'),
  wipe('wipeUp', 'Wipe up', '1.0 - uv.y'),
  wipe('diagonal', 'Diagonal', '(uv.x + uv.y) * 0.5'),
  make('iris', 'Circle', 'Wipe', 'fn fx(uv: vec2f) -> vec4f { let r: f32 = length((uv - vec2f(0.5)) * vec2f(aspect, 1.0)); let m: f32 = soft(p) * (length(vec2f(aspect, 1.0)) * 0.5 + 0.02); return mix(b(uv), a(uv), smoothstep(m - 0.015, m, r) * step(0.0001, 1.0 - p)); }'),
  make('clock', 'Clock', 'Wipe', 'fn fx(uv: vec2f) -> vec4f { let d: vec2f = (uv - vec2f(0.5)) * vec2f(aspect, 1.0); let t: f32 = fract(atan2(d.x, -d.y) / (2.0 * PI) + 1.0); return mix(a(uv), b(uv), 1.0 - smoothstep(p * 1.01 - 0.01, p * 1.01, t)); }'),
  make('blinds', 'Blinds', 'Wipe', 'fn fx(uv: vec2f) -> vec4f { let x: f32 = fract(uv.x * 10.0); return mix(a(uv), b(uv), 1.0 - smoothstep(p * 1.08 - 0.08, p * 1.08, x)); }'),
  make('split', 'Doors', 'Wipe', 'fn fx(uv: vec2f) -> vec4f { let k: f32 = soft(p) * 0.5; let s: f32 = select(1.0, -1.0, uv.x < 0.5); let u: vec2f = vec2f(uv.x - s * k, uv.y); let open: f32 = step(abs(uv.x - 0.5), k); return mix(a(u), b(uv), open); }'),
  make('stripes', 'Stripes', 'Wipe', 'fn fx(uv: vec2f) -> vec4f { let n: f32 = floor(uv.y * 7.0); let up: f32 = fmod(n, 2.0); let t: f32 = clamp(p * 1.5 - n / 7.0 * 0.5, 0.0, 1.0); let x: f32 = select(uv.x, 1.0 - uv.x, up > 0.5); return mix(a(uv), b(uv), step(x, soft(t) * 1.001)); }'),

  slide('slideLeft', 'Slide left', 'vec2f(1.0, 0.0)'),
  slide('slideRight', 'Slide right', 'vec2f(-1.0, 0.0)'),
  slide('slideUp', 'Slide up', 'vec2f(0.0, 1.0)'),
  slide('slideDown', 'Slide down', 'vec2f(0.0, -1.0)'),
  push('pushLeft', 'Push left', 'vec2f(1.0, 0.0)'),
  push('pushRight', 'Push right', 'vec2f(-1.0, 0.0)'),
  push('pushUp', 'Push up', 'vec2f(0.0, 1.0)'),
  push('pushDown', 'Push down', 'vec2f(0.0, -1.0)'),

  make('zoomIn', 'Zoom through', 'Camera', /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let k: f32 = soft(p); let za: f32 = 1.0 + k * 1.6; let zb: f32 = 0.45 + 0.55 * k; let v: f32 = sin(p * PI) * 0.16; let d: vec2f = uv - vec2f(0.5); var x: vec4f = vec4f(0.0); var y: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 12; i++) { let s: f32 = 1.0 - v * f32(i) / 11.0; x += a(vec2f(0.5) + d * s / za); y += b(fold(vec2f(0.5) + d * s / zb)); }
  return mix(x, y, smoothstep(0.35, 0.65, p)) / 12.0;
}`, 0.7),
  make('zoomOut', 'Pull back', 'Camera', /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let k: f32 = soft(p); let za: f32 = 1.0 - 0.5 * k; let zb: f32 = 2.4 - 1.4 * k; let v: f32 = sin(p * PI) * 0.16; let d: vec2f = uv - vec2f(0.5); var x: vec4f = vec4f(0.0); var y: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 12; i++) { let s: f32 = 1.0 - v * f32(i) / 11.0; x += a(fold(vec2f(0.5) + d * s / za)); y += b(vec2f(0.5) + d * s / zb); }
  return mix(x, y, smoothstep(0.35, 0.65, p)) / 12.0;
}`, 0.7),
  whip('whipLeft', 'Whip left', 'vec2f(1.0, 0.0)'),
  whip('whipRight', 'Whip right', 'vec2f(-1.0, 0.0)'),
  whip('whipUp', 'Whip up', 'vec2f(0.0, 1.0)'),
  make('spin', 'Spin', 'Camera', /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let k: f32 = soft(p); let d: vec2f = (uv - vec2f(0.5)) * vec2f(aspect, 1.0); let v: f32 = sin(p * PI) * 0.7; let z: f32 = 1.0 + 0.5 * sin(p * PI); var c: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 14; i++) { let g: f32 = (k - select(0.0, 1.0, p >= 0.5)) * PI + v * (f32(i) / 13.0 - 0.5); let u: vec2f = fold(rotate2(d, -g) / z / vec2f(aspect, 1.0) + vec2f(0.5)); c += select(a(u), b(u), p >= 0.5); }
  return c / 14.0;
}`, 0.7),

  make('flash', 'Flash', 'Creative', 'fn fx(uv: vec2f) -> vec4f { let k: f32 = pow(max(sin(p * PI), 0.0), 1.5); let c: vec4f = mix(a(uv), b(uv), smoothstep(0.4, 0.6, p)); return vec4f(mix(c.rgb * (1.0 + k * 1.6), vec3f(c.a), k * 0.85), c.a); }', 0.5),
  make('burn', 'Burn', 'Creative', /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let n: f32 = fbm(vec2f(uv.x * aspect, uv.y) * 4.0) * 0.75 + 0.25 * noise2(vec2f(uv.x * aspect, uv.y) * 26.0); let t: f32 = p * 1.3 - 0.15; let d: f32 = n - t;
  let c: vec4f = mix(b(uv), a(uv), step(0.0, d)); let g: f32 = exp(-abs(d) * 34.0) * smoothstep(0.0, 0.06, p) * smoothstep(1.0, 0.94, p);
  return vec4f(clamp(c.rgb + vec3f(1.0, 0.45, 0.1) * g * 1.3 * c.a, vec3f(0.0), vec3f(1.0)), c.a);
}`, 1),
  make('ink', 'Ink', 'Creative', 'fn fx(uv: vec2f) -> vec4f { let q: vec2f = vec2f(uv.x * aspect, uv.y); let n: f32 = fbm(q * 3.0 + vec2f(fbm(q * 5.0), fbm(q * 5.0 + vec2f(9.0, 3.0))) * 1.2); let r: f32 = length((uv - vec2f(0.5)) * vec2f(aspect, 1.0)) / (0.5 * length(vec2f(aspect, 1.0))); let v: f32 = n * 0.55 + r * 0.45; let t: f32 = p * 1.24 - 0.12; return mix(b(uv), a(uv), smoothstep(t - 0.05, t + 0.05, v)); }', 1.2),
  make('glitch', 'Glitch', 'Creative', /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let tick: f32 = floor(p * 14.0); let k: f32 = sin(p * PI); let row: f32 = floor(uv.y * (5.0 + 24.0 * hash1(tick + 3.0))); let on: f32 = step(1.0 - 0.7 * k, hash3(vec2f(row, 4.0), tick)); let o: f32 = (hash3(vec2f(row, 1.0), tick) - 0.5) * 0.5 * k * on; let s: f32 = 0.03 * k;
  let useB: bool = hash3(vec2f(row, 2.0), tick) < soft(p); let u: vec2f = vec2f(fract(uv.x + o + 1.0), uv.y);
  let r: vec4f = select(a(u + vec2f(s, 0.0)), b(u + vec2f(s, 0.0)), useB); let g: vec4f = select(a(u), b(u), useB); let l: vec4f = select(a(u - vec2f(s, 0.0)), b(u - vec2f(s, 0.0)), useB);
  return vec4f(r.r, g.g, l.b, g.a);
}`, 0.6),
  make('pixels', 'Pixels', 'Creative', 'fn fx(uv: vec2f) -> vec4f { let s: f32 = 0.0015 + 0.075 * pow(sin(p * PI), 2.0); let q: vec2f = vec2f(s / aspect, s); let u: vec2f = select((floor(uv / q) + vec2f(0.5)) * q, uv, s < 0.002); return mix(a(u), b(u), step(0.5, p)); }'),
  make('ripple', 'Ripple', 'Creative', 'fn fx(uv: vec2f) -> vec4f { let d: vec2f = (uv - vec2f(0.5)) * vec2f(aspect, 1.0); let r: f32 = length(d); let k: f32 = sin(p * PI) * 0.035 * sin(r * 36.0 - p * 22.0); let u: vec2f = uv + d / max(r, 0.001) * k / vec2f(aspect, 1.0); return mix(a(u), b(u), soft(p)); }', 1),
  make('mosaic', 'Mosaic', 'Creative', 'fn fx(uv: vec2f) -> vec4f { let n: vec2f = vec2f(ceil(9.0 * aspect), 9.0); let c: vec2f = floor(uv * n); let t: f32 = clamp(p * 1.6 - 0.6 * hash2(c), 0.0, 1.0); return mix(a(uv), b(uv), soft(t)); }', 1),
];

const byId = new Map(TRANSITIONS.map((t) => [t.id, t]));
export const transitionDef = (id: string): TransitionDef => byId.get(id) ?? TRANSITIONS[0];
