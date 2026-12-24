// Per-pixel work in WebGL2: the same maths as src/shared/render/pixels.ts, which the server and browsers without
// WebGL2 use. Change both together; test/render-parity.test.ts compares them.
import type { ChromaKey } from '@shared/types';
import { chromaParams, matteParams, type Curve, type Lut, type PixelFx } from '@shared/render/env';

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0), 0.0, 1.0); }`;

/** `matte` is the second half of the chroma key, for ChromaKey.edge. It needs the picture the first half made. */
type Step = keyof PixelFx | 'matte';
/** `keep` = the result goes into the next pass instead of onto the canvas. */
type Has = Record<Step | 'keep', boolean>;

/** One program per combination of steps. Colours are straight, 0..1; the result on the canvas is premultiplied. */
const fragment = (has: Has) => `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D src;
uniform sampler3D lut;
uniform sampler2D curve;
uniform float lutSize, spill, amount, keyLength;
uniform vec4 key;
uniform vec2 matte;
uniform ivec2 points[16];
uniform vec2 edge;
uniform ivec2 shift, size;
uniform int radius;
out vec4 result;

vec4 texel(ivec2 p) {
  p = clamp(p, ivec2(0), size - 1);
  // Videos with pixels that are not square are stored in another size than they are shown in.
  return textureSize(src, 0) == size ? texelFetch(src, p, 0) : textureLod(src, (vec2(p) + 0.5) / vec2(size), 0.0);
}
vec4 source(ivec2 p) {
${has.split ? `
  vec4 a = texel(p - shift), b = texel(p + shift), c = texel(p);
  return vec4(a.r, c.g, b.b, max(c.a, max(a.a, b.a)));` : `
  return texel(p);`}
}
vec2 chromaOf(vec3 c) { return 255.0 * vec2(dot(c, vec3(-0.1146, -0.3854, 0.5)), dot(c, vec3(0.5, -0.4542, -0.0458))); }
vec4 graded(ivec2 p) {
  vec4 c = source(p);
${has.chroma ? `
  vec3 m = 0.5 * c.rgb + 0.125 * (source(p + ivec2(1, 0)).rgb + source(p - ivec2(1, 0)).rgb + source(p + ivec2(0, 1)).rgb + source(p - ivec2(0, 1)).rgb);
  vec2 hue = chromaOf(m);
  hue *= keyLength / max(keyLength, dot(hue, key.zw));
  float t = clamp((distance(hue, key.xy) - edge.x) * edge.y, 0.0, 1.0);
  vec2 away = spill * max(0.0, dot(chromaOf(c.rgb), key.zw)) * key.zw / 255.0;
  c.rgb = clamp(c.rgb - vec3(1.5748 * away.y, -0.1873 * away.x - 0.4681 * away.y, 1.8556 * away.x), 0.0, 1.0);
  c.a *= t * t * (3.0 - 2.0 * t);` : ''}
${has.lut ? `
  c.rgb = texture(lut, (c.rgb * (lutSize - 1.0) + 0.5) / lutSize).rgb;` : ''}
  return c;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
${has.keep ? '' : `
  p.y = size.y - 1 - p.y;`}
  vec4 c = graded(p);
${has.matte ? `
  float sum = 0.0;
  for (int i = 0; i < 16; i++) sum += texel(p + points[i]).a * 255.0;
  c.a = mix(c.a, clamp((sum - 2040.0) * matte.x / 255.0, 0.0, c.a), matte.y);` : ''}
${has.sharpen ? `
  vec3 m = 0.25 * (graded(p + ivec2(radius, 0)).rgb + graded(p - ivec2(radius, 0)).rgb + graded(p + ivec2(0, radius)).rgb + graded(p - ivec2(0, radius)).rgb);
  c.rgb = clamp(c.rgb + amount * (c.rgb - m), 0.0, 1.0);` : ''}
${has.curve ? `
  ivec3 at = ivec3(c.rgb * 255.0 + 0.5);
  c.rgb = vec3(texelFetch(curve, ivec2(at.r, 0), 0).r, texelFetch(curve, ivec2(at.g, 0), 0).g, texelFetch(curve, ivec2(at.b, 0), 0).b);` : ''}
  result = ${has.keep ? 'c' : 'vec4(c.rgb * c.a, c.a)'};
}`;

type Canvas = OffscreenCanvas | HTMLCanvasElement;
const STEPS = ['split', 'chroma', 'matte', 'lut', 'sharpen', 'curve', 'keep'] as const;
const MAX_TABLES = 24;

interface Program { program: WebGLProgram; at(name: string): WebGLUniformLocation | null }

export class GlPixels {
  readonly canvas: Canvas;
  #gl: WebGL2RenderingContext;
  #programs = new Map<string, Program>();
  #tables = new Map<string, WebGLTexture>();
  #source: WebGLTexture;
  /** What the first of two passes leaves for the second. */
  #between: { texture: WebGLTexture; frame: WebGLFramebuffer; w: number; h: number } | undefined;

  /** null when the browser has no WebGL2. */
  static create(canvas: Canvas): GlPixels | null {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null;
    return gl ? new GlPixels(canvas, gl) : null;
  }

  private constructor(canvas: Canvas, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.#gl = gl;
    this.#source = this.#texture(gl.TEXTURE_2D, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.disable(gl.BLEND);
  }

  /** The graphics driver took the context away; this object is of no more use. */
  get lost(): boolean { return this.#gl.isContextLost(); }

  /** Draws the changed picture into `canvas`, which gets the size w x h. */
  run(src: TexImageSource, w: number, h: number, fx: PixelFx): Canvas {
    const gl = this.#gl;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);

    if (matteParams(fx.chroma, w, h)) {
      const { split, chroma, ...later } = fx, { texture, frame } = this.#second(w, h);
      gl.bindTexture(gl.TEXTURE_2D, this.#source);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      this.#pass(w, h, { split, chroma }, { keep: true });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      this.#pass(w, h, later, { matte: chroma });
    } else {
      this.#pass(w, h, fx);
    }
    return this.canvas;
  }

  /** Works on the texture that is bound to unit 0. */
  #pass(w: number, h: number, fx: PixelFx, extra: { keep?: boolean; matte?: ChromaKey } = {}) {
    const gl = this.#gl, { program, at } = this.#program({ ...fx, ...extra });
    gl.useProgram(program);
    gl.uniform1i(at('src'), 0);
    gl.uniform2i(at('size'), w, h);

    if (fx.split) gl.uniform2i(at('shift'), Math.round(fx.split.dx), Math.round(fx.split.dy));
    if (fx.chroma) {
      const c = chromaParams(fx.chroma);
      gl.uniform4f(at('key'), c.ku, c.kv, c.du, c.dv);
      gl.uniform1f(at('keyLength'), c.len);
      gl.uniform2f(at('edge'), c.lo, c.inv);
      gl.uniform1f(at('spill'), c.spill);
    }
    const m = matteParams(extra.matte, w, h);
    if (m) {
      gl.uniform2iv(at('points'), m.points.flat());
      gl.uniform2f(at('matte'), m.gain, m.mix);
    }
    if (fx.lut) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, this.#table(fx.lut));
      gl.uniform1i(at('lut'), 1);
      gl.uniform1f(at('lutSize'), fx.lut.size);
    }
    if (fx.sharpen) {
      gl.uniform1f(at('amount'), Math.min(127 / 64, fx.sharpen.amount));
      gl.uniform1i(at('radius'), Math.max(1, Math.round(fx.sharpen.radius)));
    }
    if (fx.curve) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.#curve(fx.curve));
      gl.uniform1i(at('curve'), 2);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** The texture between two passes, in the size of the picture. */
  #second(w: number, h: number) {
    const gl = this.#gl;
    this.#between ??= { texture: this.#texture(gl.TEXTURE_2D, gl.NEAREST), frame: gl.createFramebuffer()!, w: 0, h: 0 };
    const b = this.#between;
    if (b.w !== w || b.h !== h) {
      Object.assign(b, { w, h });
      gl.bindTexture(gl.TEXTURE_2D, b.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, b.texture, 0);
    }
    return b;
  }

  dispose() { this.#gl.getExtension('WEBGL_lose_context')?.loseContext(); }

  #texture(target: number, filter: number): WebGLTexture {
    const gl = this.#gl, t = gl.createTexture()!;
    gl.bindTexture(target, t);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(target, side, gl.CLAMP_TO_EDGE);
    return t;
  }

  #table(lut: Lut): WebGLTexture {
    return this.#cached(lut.key, () => {
      const gl = this.#gl, t = this.#texture(gl.TEXTURE_3D, gl.LINEAR);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, lut.size, lut.size, lut.size, 0, gl.RGB, gl.UNSIGNED_BYTE, lut.data);
      return t;
    });
  }

  #curve(curve: Curve): WebGLTexture {
    return this.#cached(`curve ${curve.key}`, () => {
      const gl = this.#gl, t = this.#texture(gl.TEXTURE_2D, gl.NEAREST);
      const bytes = new Uint8Array(1024).map((_, i) => (i % 4 < 3 ? curve.data[(i % 4) * 256 + (i >> 2)] : 255));
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      return t;
    });
  }

  #cached(key: string, make: () => WebGLTexture): WebGLTexture {
    const hit = this.#tables.get(key);
    if (hit) { this.#tables.delete(key); this.#tables.set(key, hit); return hit; }
    // Array uploads must not be flipped or premultiplied; `run` sets its own state for pictures.
    const t = make();
    this.#tables.set(key, t);
    if (this.#tables.size > MAX_TABLES) {
      const [oldKey, old] = this.#tables.entries().next().value!;
      this.#gl.deleteTexture(old);
      this.#tables.delete(oldKey);
    }
    return t;
  }

  #program(steps: Partial<Record<keyof Has, unknown>>): Program {
    const has = Object.fromEntries(STEPS.map((s) => [s, !!steps[s]])) as Has;
    const key = STEPS.filter((s) => has[s]).join();
    const hit = this.#programs.get(key);
    if (hit) return hit;
    const gl = this.#gl, program = gl.createProgram()!;
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment(has)]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader error');
    }
    gl.linkProgram(program);
    const places = new Map<string, WebGLUniformLocation | null>();
    const made: Program = {
      program,
      at(name) { if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name)); return places.get(name)!; },
    };
    this.#programs.set(key, made);
    return made;
  }
}
