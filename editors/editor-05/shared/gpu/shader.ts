/**
 * Shaders are written once, in a small and strictly typed subset of WGSL. The
 * server runs them as they are; for the browser they are translated to GLSL.
 * That is what makes the preview and the exported video look the same.
 *
 * Rules of the subset: every `let` and `var` names its type, float literals
 * have a decimal point, no `%` on floats (use fmod), no ternaries (use select),
 * and textures are read by calling the function named after them.
 */

export type UniformType = 'f32' | 'vec2f' | 'vec3f' | 'vec4f';
export type UniformValue = number | readonly number[];

export interface ShaderDef {
  name: string;
  textures: readonly string[];
  uniforms: Readonly<Record<string, UniformType>>;
  /** Must define `fn fx(uv: vec2f) -> vec4f` and return premultiplied colour. */
  code: string;
}

interface Slot {
  name: string;
  type: UniformType;
  offset: number;
}

export interface UniformLayout {
  slots: Slot[];
  /** Number of vec4 values. */
  size: number;
}

const WIDTH: Record<UniformType, number> = { f32: 1, vec2f: 2, vec3f: 3, vec4f: 4 };
/** Corners and texture coordinates of the quad, and the target size. */
export const HEADER_VEC4 = 5;

const layouts = new WeakMap<ShaderDef, UniformLayout>();

export function layoutOf(def: ShaderDef): UniformLayout {
  const known = layouts.get(def);
  if (known) return known;
  const slots: Slot[] = [];
  let cursor = 0;
  for (const [name, type] of Object.entries(def.uniforms)) {
    const width = WIDTH[type];
    const align = width === 3 ? 4 : width;
    cursor = Math.ceil(cursor / align) * align;
    slots.push({ name, type, offset: cursor });
    cursor += width;
  }
  const layout = { slots, size: Math.max(1, Math.ceil(cursor / 4)) };
  layouts.set(def, layout);
  return layout;
}

export function packUniforms(def: ShaderDef, values: Record<string, UniformValue> | undefined, out: Float32Array, at: number): void {
  for (const slot of layoutOf(def).slots) {
    const value = values?.[slot.name];
    if (value === undefined) throw new Error(`Shader ${def.name}: uniform "${slot.name}" is missing`);
    if (typeof value === 'number') out[at + slot.offset] = value;
    else for (let i = 0; i < WIDTH[slot.type]; i++) out[at + slot.offset + i] = value[i];
  }
}

const accessor = (slot: Slot, array: string): string => {
  const base = `${array}[${slot.offset >> 2}]`;
  const at = slot.offset & 3;
  const letters = 'xyzw'.slice(at, at + WIDTH[slot.type]);
  return `${base}.${letters}`;
};

/** Helpers every shader may use. */
export const LIB = /* wgsl */ `
const PI: f32 = 3.14159265358979;
fn fmod(a: f32, b: f32) -> f32 { return a - b * floor(a / b); }
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn toLinear(c: vec3f) -> vec3f { return pow(max(c, vec3f(0.0)), vec3f(2.2)); }
fn toGamma(c: vec3f) -> vec3f { return pow(max(c, vec3f(0.0)), vec3f(0.45454545)); }
fn rotate2(p: vec2f, a: f32) -> vec2f { let s: f32 = sin(a); let c: f32 = cos(a); return vec2f(p.x * c - p.y * s, p.x * s + p.y * c); }
fn hashU(x: u32) -> u32 { var v: u32 = x; v = (v ^ (v >> 16u)) * 0x45d9f3bu; v = (v ^ (v >> 16u)) * 0x45d9f3bu; return v ^ (v >> 16u); }
fn hash1(n: f32) -> f32 { return f32(hashU(u32(i32(floor(n))) + 0x9e3779b9u) >> 8u) / 16777216.0; }
fn hash2(p: vec2f) -> f32 { let x: u32 = u32(i32(floor(p.x))); let y: u32 = u32(i32(floor(p.y))); return f32(hashU(x + hashU(y + 0x9e3779b9u)) >> 8u) / 16777216.0; }
fn hash3(p: vec2f, n: f32) -> f32 { let x: u32 = u32(i32(floor(p.x))); let y: u32 = u32(i32(floor(p.y))); return f32(hashU(x + hashU(y + hashU(u32(i32(floor(n))) + 0x9e3779b9u))) >> 8u) / 16777216.0; }
fn noise2(p: vec2f) -> f32 {
  let i: vec2f = floor(p); let f: vec2f = fract(p); let u: vec2f = f * f * (3.0 - 2.0 * f);
  let a: f32 = hash2(i); let b: f32 = hash2(i + vec2f(1.0, 0.0)); let c: f32 = hash2(i + vec2f(0.0, 1.0)); let d: f32 = hash2(i + vec2f(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
fn fbm(p: vec2f) -> f32 {
  var q: vec2f = p; var sum: f32 = 0.0; var amp: f32 = 0.5;
  for (var i: i32 = 0; i < 4; i++) { sum += amp * noise2(q); q = q * 2.03 + vec2f(17.1, 9.2); amp *= 0.5; }
  return sum / 0.9375;
}
fn sdBox(p: vec2f, b: vec2f, r: f32) -> f32 { let q: vec2f = abs(p) - b + vec2f(r); return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r; }
fn rgbToHsv(c: vec3f) -> vec3f {
  let hi: f32 = max(c.r, max(c.g, c.b)); let lo: f32 = min(c.r, min(c.g, c.b)); let d: f32 = hi - lo; var h: f32 = 0.0;
  if (d > 0.00001) {
    if (hi == c.r) { h = (c.g - c.b) / d; } else if (hi == c.g) { h = 2.0 + (c.b - c.r) / d; } else { h = 4.0 + (c.r - c.g) / d; }
    h = fract(h / 6.0 + 1.0);
  }
  return vec3f(h, select(0.0, d / max(hi, 0.00001), hi > 0.00001), hi);
}
fn hsvToRgb(c: vec3f) -> vec3f {
  let k: vec3f = abs(fract(vec3f(c.x) + vec3f(1.0, 0.6666667, 0.3333333)) * 6.0 - vec3f(3.0));
  return c.z * mix(vec3f(1.0), clamp(k - vec3f(1.0), vec3f(0.0), vec3f(1.0)), c.y);
}
fn unpremul(c: vec4f) -> vec3f { return c.rgb / max(c.a, 0.0001); }
`;

export function toWgsl(def: ShaderDef): string {
  const { slots, size } = layoutOf(def);
  const textures = def.textures
    .map((name, i) => `@group(0) @binding(${i + 2}) var tx_${name}: texture_2d<f32>;\nfn ${name}(uv: vec2f) -> vec4f { return textureSampleLevel(tx_${name}, smp, uv, 0.0); }`)
    .join('\n');
  return `struct Un { h: array<vec4f, ${HEADER_VEC4}>, v: array<vec4f, ${size}> }
@group(0) @binding(0) var<uniform> un: Un;
@group(0) @binding(1) var smp: sampler;
${textures}
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  let c = un.h[i / 2u]; let t = un.h[2u + i / 2u]; let odd = (i & 1u) == 1u;
  let p = select(c.xy, c.zw, odd);
  var o: VOut; o.pos = vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0); o.uv = select(t.xy, t.zw, odd); return o;
}
var<private> res: vec2f;
${slots.map((s) => `var<private> ${s.name}: ${s.type};`).join('\n')}
${LIB}
${def.code}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  res = un.h[4].xy;
  ${slots.map((s) => `${s.name} = ${accessor(s, 'un.v')};`).join(' ')}
  return fx(v.uv);
}`;
}

const GLSL_TYPES: Record<string, string> = {
  f32: 'float', i32: 'int', u32: 'uint', vec2f: 'vec2', vec3f: 'vec3', vec4f: 'vec4',
  vec2i: 'ivec2', vec2u: 'uvec2', vec3u: 'uvec3', mat2x2f: 'mat2', mat3x3f: 'mat3', bool: 'bool',
};

const glslType = (type: string): string => {
  const array = /^array<\s*(\w+)\s*,\s*(\d+)\s*>$/.exec(type.trim());
  if (array) return `${glslType(array[1])}[${array[2]}]`;
  const known = GLSL_TYPES[type.trim()];
  if (!known) throw new Error(`Unknown shader type "${type}"`);
  return known;
};

const TYPE = '(array<\\s*\\w+\\s*,\\s*\\d+\\s*>|\\w+)';

/** Translates the WGSL subset to GLSL ES 3.00. */
export function wgslToGlsl(code: string): string {
  const untyped = /\b(?:let|var)\s+(\w+)\s*=/.exec(code);
  if (untyped) throw new Error(`Shader variable "${untyped[1]}" needs a type`);
  return code
    .replace(new RegExp(`\\bfn\\s+(\\w+)\\s*\\(([^)]*)\\)\\s*(?:->\\s*${TYPE}\\s*)?\\{`, 'g'), (_m, name: string, params: string, ret?: string) => {
      const list = params.trim()
        ? params.split(',').map((p) => { const [id, type] = p.split(':'); return `${glslType(type)} ${id.trim()}`; }).join(', ')
        : '';
      return `${ret ? glslType(ret) : 'void'} ${name}(${list}) {`;
    })
    .replace(new RegExp(`\\bconst\\s+(\\w+)\\s*:\\s*${TYPE}`, 'g'), (_m, id: string, type: string) => `const ${glslType(type)} ${id}`)
    .replace(new RegExp(`\\b(?:let|var)\\s+(\\w+)\\s*:\\s*${TYPE}`, 'g'), (_m, id: string, type: string) => `${glslType(type)} ${id}`)
    .replace(/\barray<\s*(\w+)\s*,\s*(\d+)\s*>/g, (_m, type: string, n: string) => `${glslType(type)}[${n}]`)
    .replace(/\b(f32|i32|u32|vec[234]f|vec2i|vec[23]u|mat2x2f|mat3x3f)\b/g, (type) => GLSL_TYPES[type]);
}

const GLSL_PRELUDE = `#version 300 es
precision highp float;
precision highp int;
float select(float f, float t, bool c) { return c ? t : f; }
vec2 select(vec2 f, vec2 t, bool c) { return c ? t : f; }
vec3 select(vec3 f, vec3 t, bool c) { return c ? t : f; }
vec4 select(vec4 f, vec4 t, bool c) { return c ? t : f; }
float atan2(float y, float x) { return atan(y, x); }
float saturate(float x) { return clamp(x, 0.0, 1.0); }
vec2 saturate(vec2 x) { return clamp(x, vec2(0.0), vec2(1.0)); }
vec3 saturate(vec3 x) { return clamp(x, vec3(0.0), vec3(1.0)); }
vec4 saturate(vec4 x) { return clamp(x, vec4(0.0), vec4(1.0)); }
`;

let glslLib = '';

export function toGlsl(def: ShaderDef): { vertex: string; fragment: string } {
  const { slots, size } = layoutOf(def);
  glslLib ||= wgslToGlsl(LIB);
  return {
    vertex: `#version 300 es
precision highp float;
uniform vec4 un_h[${HEADER_VEC4}];
uniform float flip;
layout(location = 0) in float corner;
out vec2 v_uv;
void main() {
  int i = int(corner); vec4 c = un_h[i / 2]; vec4 t = un_h[2 + i / 2]; bool odd = (i & 1) == 1;
  vec2 p = odd ? c.zw : c.xy;
  gl_Position = vec4(p.x * 2.0 - 1.0, (p.y * 2.0 - 1.0) * flip, 0.0, 1.0);
  v_uv = odd ? t.zw : t.xy;
}`,
    fragment: `${GLSL_PRELUDE}
uniform vec4 un_h[${HEADER_VEC4}];
uniform vec4 un_v[${size}];
${def.textures.map((name) => `uniform sampler2D tx_${name};\nvec4 ${name}(vec2 uv) { return textureLod(tx_${name}, uv, 0.0); }`).join('\n')}
in vec2 v_uv;
out vec4 out_color;
vec2 res;
${slots.map((s) => `${GLSL_TYPES[s.type]} ${s.name};`).join('\n')}
${glslLib}
${wgslToGlsl(def.code)}
void main() {
  res = un_h[4].xy;
  ${slots.map((s) => `${s.name} = ${accessor(s, 'un_v')};`).join(' ')}
  out_color = fx(v_uv);
}`,
  };
}
