import type { ShaderDef } from '../../gpu/shader.ts';
import type { BlendMode, Mask } from '../../model/types.ts';

export const COPY: ShaderDef = {
  name: 'copy', textures: ['src'], uniforms: { amount: 'f32' },
  code: 'fn fx(uv: vec2f) -> vec4f { return src(uv) * amount; }',
};

export const SOLID: ShaderDef = {
  name: 'solid', textures: [], uniforms: { color: 'vec4f', ext: 'vec2f', radius: 'f32' },
  code: 'fn fx(uv: vec2f) -> vec4f { let p: vec2f = (uv - vec2f(0.5)) * 2.0 * ext; return color * clamp(0.5 - sdBox(p, ext, radius), 0.0, 1.0); }',
};

export const MASK_SHAPES: Mask['shape'][] = ['rect', 'ellipse', 'linear', 'mirror', 'heart', 'star'];

const MASK_FN = /* wgsl */ `
fn dot2(v: vec2f) -> f32 { return dot(v, v); }
fn sdHeart(q: vec2f) -> f32 {
  let p: vec2f = vec2f(abs(q.x), q.y);
  if (p.y + p.x > 1.0) { return sqrt(dot2(p - vec2f(0.25, 0.75))) - 0.35355339; }
  let m: f32 = 0.5 * max(p.x + p.y, 0.0);
  return sqrt(min(dot2(p - vec2f(0.0, 1.0)), dot2(p - vec2f(m)))) * sign(p.x - p.y);
}
fn sdStar(q: vec2f) -> f32 {
  let k1: vec2f = vec2f(0.809016994, -0.587785252); let k2: vec2f = vec2f(-0.809016994, -0.587785252);
  var p: vec2f = vec2f(abs(q.x), -q.y);
  p = p - 2.0 * max(dot(k1, p), 0.0) * k1; p = p - 2.0 * max(dot(k2, p), 0.0) * k2;
  p = vec2f(abs(p.x), p.y - 1.0);
  let ba: vec2f = 0.45 * vec2f(0.587785252, 0.809016994) - vec2f(0.0, 1.0);
  let h: f32 = clamp(dot(p, ba) / dot(ba, ba), 0.0, 1.0);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
fn maskCover(p: vec2f, kind: f32, box: vec4f, rot: f32, feather: f32, radius: f32, invert: f32) -> f32 {
  let q: vec2f = rotate2(p - box.xy, -rot);
  let b: vec2f = max(box.zw, vec2f(0.5));
  var d: f32 = 0.0;
  if (kind < 1.5) { d = sdBox(q, b, min(radius, min(b.x, b.y))); }
  else if (kind < 2.5) { let k0: f32 = length(q / b); d = k0 * (k0 - 1.0) / max(length(q / (b * b)), 0.000001); }
  else if (kind < 3.5) { d = q.y; }
  else if (kind < 4.5) { d = abs(q.y) - b.y; }
  else if (kind < 5.5) { d = sdHeart(vec2f(q.x / b.x * 0.62, 0.52 - q.y / b.y * 0.58)) * min(b.x, b.y) * 1.7; }
  else { d = sdStar(q / b) * min(b.x, b.y); }
  let soft: f32 = max(feather, 1.0);
  let m: f32 = 1.0 - smoothstep(-0.5 * soft, 0.5 * soft, d);
  return select(m, 1.0 - m, invert > 0.5);
}`;

/** Places one picture: crop, flip, rounded corners, border, mask, fades. */
export const LAYER: ShaderDef = {
  name: 'layer', textures: ['src'],
  uniforms: {
    srcMin: 'vec2f', srcMax: 'vec2f', guard: 'vec2f', ext: 'vec2f', cut: 'vec4f',
    /** Corner radius, border width, opacity, brightness (fades to black). */
    edge: 'vec4f', border: 'vec4f', maskBox: 'vec4f',
    /** Kind (0 = none), feather, radius, inverted. */
    maskInfo: 'vec4f', maskRot: 'f32', taps: 'f32',
    /** Stabilised shots: where in the whole source picture each place comes from. */
    warp: 'vec4f', drift: 'vec2f', steady: 'f32',
  },
  code: /* wgsl */ `${MASK_FN}
fn fetch(p: vec2f) -> vec4f {
  if (steady > 0.5) {
    let q: vec2f = mix(srcMin, srcMax, p) - vec2f(0.5);
    return src(clamp(vec2f(dot(warp.xy, q), dot(warp.zw, q)) + vec2f(0.5) + drift, guard, vec2f(1.0) - guard));
  }
  let lo: vec2f = min(srcMin, srcMax) + guard; let hi: vec2f = max(srcMin, srcMax) - guard;
  return src(clamp(mix(srcMin, srcMax, p), lo, hi));
}
fn fx(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * 2.0 * ext;
  let d: f32 = sdBox(p, ext, edge.x);
  var cover: f32 = clamp(0.5 - d, 0.0, 1.0);
  if (cut.x + cut.y + cut.z + cut.w > 0.0001) {
    let lo: vec2f = (cut.xy - vec2f(0.5)) * 2.0 * ext; let hi: vec2f = (vec2f(0.5) - cut.zw) * 2.0 * ext;
    cover *= clamp(p.x - lo.x + 0.5, 0.0, 1.0) * clamp(p.y - lo.y + 0.5, 0.0, 1.0) * clamp(hi.x - p.x + 0.5, 0.0, 1.0) * clamp(hi.y - p.y + 0.5, 0.0, 1.0);
  }
  if (maskInfo.x > 0.5) { cover *= maskCover(p, maskInfo.x, maskBox, maskRot, maskInfo.y, maskInfo.z, maskInfo.w); }
  if (cover <= 0.0) { return vec4f(0.0); }
  var c: vec4f = vec4f(0.0);
  if (taps < 1.5) { c = fetch(uv); }
  else {
    let n: i32 = i32(taps);
    for (var y: i32 = 0; y < n; y++) { for (var x: i32 = 0; x < n; x++) {
      let o: vec2f = (vec2f(f32(x), f32(y)) + vec2f(0.5)) / taps - vec2f(0.5);
      c += fetch(uv + o * 0.5 / ext);
    } }
    c = c / (taps * taps);
  }
  if (edge.y > 0.0) { c = mix(c, border, clamp(d + edge.y + 0.5, 0.0, 1.0)); }
  return vec4f(c.rgb * edge.w, c.a) * (cover * edge.z);
}`,
};

/** Soft shadow of a rounded box. */
export const SHADOW: ShaderDef = {
  name: 'shadow', textures: [], uniforms: { ext: 'vec2f', pad: 'vec2f', radius: 'f32', blur: 'f32', opacity: 'f32' },
  code: /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * 2.0 * (ext + pad);
  let d: f32 = sdBox(p, ext, radius);
  let k: f32 = 1.0 - smoothstep(-blur, blur, d);
  return vec4f(0.0, 0.0, 0.0, k * k * (3.0 - 2.0 * k) * opacity);
}`,
};

export const BLEND_MODES: BlendMode[] = [
  'normal', 'multiply', 'screen', 'overlay', 'softlight', 'hardlight', 'darken', 'lighten', 'add', 'difference', 'exclusion', 'colordodge', 'colorburn', 'luminosity', 'color',
];

export const BLEND: ShaderDef = {
  name: 'blend', textures: ['base', 'src'], uniforms: { mode: 'f32' },
  code: /* wgsl */ `
fn softOne(b: f32, s: f32) -> f32 {
  if (s <= 0.5) { return b - (1.0 - 2.0 * s) * b * (1.0 - b); }
  let g: f32 = select(sqrt(b), ((16.0 * b - 12.0) * b + 4.0) * b, b <= 0.25);
  return b + (2.0 * s - 1.0) * (g - b);
}
fn clipColor(c: vec3f) -> vec3f {
  let l: f32 = luma(c); let n: f32 = min(c.r, min(c.g, c.b)); let x: f32 = max(c.r, max(c.g, c.b)); var o: vec3f = c;
  if (n < 0.0) { o = vec3f(l) + (o - vec3f(l)) * l / max(l - n, 0.0001); }
  if (x > 1.0) { o = vec3f(l) + (o - vec3f(l)) * (1.0 - l) / max(x - l, 0.0001); }
  return o;
}
fn hardOne(b: f32, s: f32) -> f32 { return select(1.0 - 2.0 * (1.0 - b) * (1.0 - s), 2.0 * b * s, s < 0.5); }
fn mixed(b: vec3f, s: vec3f) -> vec3f {
  let one: vec3f = vec3f(1.0);
  if (mode < 1.5) { return b * s; }
  if (mode < 2.5) { return b + s - b * s; }
  if (mode < 3.5) { return vec3f(hardOne(s.r, b.r), hardOne(s.g, b.g), hardOne(s.b, b.b)); }
  if (mode < 4.5) { return vec3f(softOne(b.r, s.r), softOne(b.g, s.g), softOne(b.b, s.b)); }
  if (mode < 5.5) { return vec3f(hardOne(b.r, s.r), hardOne(b.g, s.g), hardOne(b.b, s.b)); }
  if (mode < 6.5) { return min(b, s); }
  if (mode < 7.5) { return max(b, s); }
  if (mode < 8.5) { return min(b + s, one); }
  if (mode < 9.5) { return abs(b - s); }
  if (mode < 10.5) { return b + s - 2.0 * b * s; }
  if (mode < 11.5) { return min(b / max(one - s, vec3f(0.001)), one); }
  if (mode < 12.5) { return one - min((one - b) / max(s, vec3f(0.001)), one); }
  if (mode < 13.5) { return clipColor(b + vec3f(luma(s) - luma(b))); }
  return clipColor(s + vec3f(luma(b) - luma(s)));
}
fn fx(uv: vec2f) -> vec4f {
  let b: vec4f = base(uv); let s: vec4f = src(uv);
  if (s.a <= 0.0) { return b; }
  let m: vec3f = mixed(unpremul(b), unpremul(s));
  return vec4f(s.rgb * (1.0 - b.a) + b.rgb * (1.0 - s.a) + m * s.a * b.a, s.a + b.a * (1.0 - s.a));
}`,
};

/** Chooses between two pictures of the same size through a mask. */
export const REGION: ShaderDef = {
  name: 'region', textures: ['before', 'after'],
  uniforms: { maskBox: 'vec4f', maskInfo: 'vec4f', maskRot: 'f32', amount: 'f32' },
  code: /* wgsl */ `${MASK_FN}
fn fx(uv: vec2f) -> vec4f {
  var k: f32 = amount;
  if (maskInfo.x > 0.5) { k *= maskCover((uv - vec2f(0.5)) * res, maskInfo.x, maskBox, maskRot, maskInfo.y, maskInfo.z, maskInfo.w); }
  return mix(before(uv), after(uv), k);
}`,
};

export const HALVE: ShaderDef = {
  name: 'halve', textures: ['src'], uniforms: { texel: 'vec2f' },
  code: /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  return (src(uv + texel * vec2f(-0.5, -0.5)) + src(uv + texel * vec2f(0.5, -0.5)) + src(uv + texel * vec2f(-0.5, 0.5)) + src(uv + texel * vec2f(0.5, 0.5))) * 0.25;
}`,
};

export const GAUSS: ShaderDef = {
  name: 'gauss', textures: ['src'], uniforms: { dir: 'vec2f', sigma: 'f32' },
  code: /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let reach: i32 = i32(min(12.0, ceil(sigma * 2.6)));
  var sum: vec4f = src(uv); var total: f32 = 1.0;
  let k: f32 = -0.5 / (sigma * sigma);
  for (var i: i32 = 1; i <= reach; i++) {
    let x: f32 = f32(i); let w: f32 = exp(k * x * x);
    sum += (src(uv + dir * x) + src(uv - dir * x)) * w; total += 2.0 * w;
  }
  return sum / total;
}`,
};

/** One part of a text or shape texture. Outside its cell it is transparent. */
export const SPRITE: ShaderDef = {
  name: 'sprite', textures: ['src'],
  uniforms: {
    srcMin: 'vec2f', srcMax: 'vec2f', texel: 'vec2f', ext: 'vec2f', cut: 'vec4f',
    /** Opacity, content offset, half height of the visible window (0 = all), supersampling. */
    look: 'vec4f', tint: 'vec4f',
  },
  code: /* wgsl */ `
fn fetch(q: vec2f) -> vec4f {
  if (q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) { return vec4f(0.0); }
  return src(clamp(mix(srcMin, srcMax, q), srcMin + texel * 0.5, srcMax - texel * 0.5));
}
fn fx(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * 2.0 * ext;
  var cover: f32 = look.x;
  if (cut.x + cut.y + cut.z + cut.w > 0.0001) {
    let lo: vec2f = (cut.xy - vec2f(0.5)) * 2.0 * ext; let hi: vec2f = (vec2f(0.5) - cut.zw) * 2.0 * ext;
    cover *= clamp(p.x - lo.x + 0.5, 0.0, 1.0) * clamp(p.y - lo.y + 0.5, 0.0, 1.0) * clamp(hi.x - p.x + 0.5, 0.0, 1.0) * clamp(hi.y - p.y + 0.5, 0.0, 1.0);
  }
  if (look.z > 0.0) { cover *= clamp(look.z - abs(p.y) + 0.5, 0.0, 1.0); }
  if (cover <= 0.0) { return vec4f(0.0); }
  let q: vec2f = uv - vec2f(0.0, look.y * 0.5 / ext.y);
  var c: vec4f = vec4f(0.0);
  if (look.w < 1.5) { c = fetch(q); }
  else {
    let n: i32 = i32(look.w);
    for (var y: i32 = 0; y < n; y++) { for (var x: i32 = 0; x < n; x++) {
      c += fetch(q + ((vec2f(f32(x), f32(y)) + vec2f(0.5)) / look.w - vec2f(0.5)) * 0.5 / ext);
    } }
    c = c / (look.w * look.w);
  }
  if (tint.a > 0.0) { c = vec4f(tint.rgb * c.a, c.a); }
  return c * cover;
}`,
};
