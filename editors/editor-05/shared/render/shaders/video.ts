import type { ShaderDef } from '../../gpu/shader.ts';

/** Conversions between video frames (BT.709, limited range) and RGB. */

export const FROM_YUV: ShaderDef = {
  name: 'fromYuv', textures: ['ty', 'tu', 'tv'], uniforms: { size: 'vec2f' },
  code: /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let q: vec2f = uv + vec2f(0.5 / size.x, 0.0);
  let y: f32 = (ty(uv).r * 255.0 - 16.0) / 219.0; let u: f32 = (tu(q).r * 255.0 - 128.0) / 224.0; let v: f32 = (tv(q).r * 255.0 - 128.0) / 224.0;
  return vec4f(clamp(vec3f(y + 1.5748 * v, y - 0.187324 * u - 0.468124 * v, y + 1.8556 * u), vec3f(0.0), vec3f(1.0)), 1.0);
}`,
};

/** Colour in the upper half, transparency in the lower half. */
export const UNSTACK: ShaderDef = {
  name: 'unstack', textures: ['src'], uniforms: { texel: 'f32' },
  code: /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let c: vec3f = src(vec2f(uv.x, clamp(uv.y * 0.5, 0.0, 0.5 - texel))).rgb;
  let a: f32 = src(vec2f(uv.x, clamp(0.5 + uv.y * 0.5, 0.5 + texel, 1.0))).g;
  return vec4f(min(c, vec3f(1.0)) * a, a);
}`,
};

export const PREMULTIPLY: ShaderDef = {
  name: 'premultiply', textures: ['src'], uniforms: {},
  code: 'fn fx(uv: vec2f) -> vec4f { let c: vec4f = src(uv); return vec4f(c.rgb * c.a, c.a); }',
};

export const TO_Y: ShaderDef = {
  name: 'toY', textures: ['src'], uniforms: {},
  code: 'fn fx(uv: vec2f) -> vec4f { return vec4f((16.0 + 219.0 * luma(src(uv).rgb)) / 255.0, 0.0, 0.0, 1.0); }',
};

/** One colour difference at half size, placed like H.264 expects it. */
export const TO_C: ShaderDef = {
  name: 'toC', textures: ['src'], uniforms: { texel: 'f32', which: 'f32' },
  code: /* wgsl */ `
fn fx(uv: vec2f) -> vec4f {
  let x: f32 = uv.x - 0.5 * texel;
  let c: vec3f = src(vec2f(x, uv.y)).rgb * 0.5 + (src(vec2f(x - texel, uv.y)).rgb + src(vec2f(x + texel, uv.y)).rgb) * 0.25;
  let y: f32 = luma(c);
  return vec4f((128.0 + 224.0 * select((c.b - y) / 1.8556, (c.r - y) / 1.5748, which > 0.5)) / 255.0, 0.0, 0.0, 1.0);
}`,
};
