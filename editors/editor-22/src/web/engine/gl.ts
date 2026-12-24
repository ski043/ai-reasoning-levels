// GPU version of the per-pixel work the exporter does in ffmpeg and in
// shared/pixel.ts: colour LUT, then chroma key, then sharpening, in that order.
import { buildLut, gradeKey, LUT_SIZE } from '../../shared/color.ts';
import { chromaParams } from '../../shared/pixel.ts';
import type { Clip } from '../../shared/model.ts';

const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vec2 clip = p * 2.0 - 1.0;
  vUv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D uTex;
uniform sampler3D uLut;
uniform bool uUseLut;
uniform bool uPacked;
uniform vec2 uStep;
uniform float uSharpen;
uniform bool uKey;
uniform vec2 uKeyUv;
uniform float uNear;
uniform float uFar;
uniform float uSpill;
uniform bool uGreenKey;
in vec2 vUv;
out vec4 outColor;

vec4 source(vec2 uv) {
  uv = clamp(uv, 0.0, 1.0);
  if (uPacked) {
    // Picture in the top half, alpha mask in the bottom half.
    vec2 c = vec2(uv.x, uv.y * 0.5);
    return vec4(texture(uTex, c).rgb, texture(uTex, c + vec2(0.0, 0.5)).r);
  }
  return texture(uTex, uv);
}

vec4 prepared(vec2 uv) {
  vec4 p = source(uv);
  if (uUseLut) p.rgb = texture(uLut, p.rgb * ${((LUT_SIZE - 1) / LUT_SIZE).toFixed(8)} + ${(0.5 / LUT_SIZE).toFixed(8)}).rgb;
  if (uKey) {
    float y = dot(p.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec2 d = vec2((p.b - y) / 1.8556, (p.r - y) / 1.5748) - uKeyUv;
    float t = clamp((length(d) - uNear) / (uFar - uNear), 0.0, 1.0);
    if (uSpill > 0.0) {
      if (uGreenKey) {
        float lim = (p.r + p.b) * 0.5;
        if (p.g > lim) p.g -= (p.g - lim) * uSpill;
      } else {
        float lim = (p.r + p.g) * 0.5;
        if (p.b > lim) p.b -= (p.b - lim) * uSpill;
      }
    }
    p.a *= t * t * (3.0 - 2.0 * t);
  }
  return p;
}

void main() {
  vec4 c = prepared(vUv);
  if (uSharpen > 0.0) {
    vec3 sum = prepared(vUv + vec2(uStep.x, 0.0)).rgb + prepared(vUv - vec2(uStep.x, 0.0)).rgb
             + prepared(vUv + vec2(0.0, uStep.y)).rgb + prepared(vUv - vec2(0.0, uStep.y)).rgb;
    c.rgb = clamp(c.rgb * (1.0 + 4.0 * uSharpen) - uSharpen * sum, 0.0, 1.0);
  }
  outColor = vec4(c.rgb * c.a, c.a);
}`;

export interface Effects {
  packed: boolean;
  clip: Clip;
  /** One pixel of the exporter's decode size, in pictures of this size. */
  sharpenStep: number;
}

export function needsProcessing(clip: Clip, packed: boolean): boolean {
  return packed || !!clip.chroma || (clip.color?.sharpen ?? 0) > 0 || gradeKey(clip.color, clip.look) !== '';
}

/** Identifies the result of processing one picture, for caching. */
export function effectsKey(clip: Clip): string {
  return `${gradeKey(clip.color, clip.look)}|${clip.chroma ? JSON.stringify(clip.chroma) : ''}|${clip.color?.sharpen ?? 0}`;
}

export class Processor {
  private canvas = new OffscreenCanvas(2, 2);
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private texture: WebGLTexture | null = null;
  private luts = new Map<string, WebGLTexture>();

  private init(): WebGL2RenderingContext {
    if (this.gl && !this.gl.isContextLost()) return this.gl;
    this.canvas = new OffscreenCanvas(2, 2);
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl) throw new Error('WebGL2 is not available');
    this.luts.clear();
    const compile = (type: number, source: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
      return s;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link error');
    this.program = program;
    for (const name of ['uTex', 'uLut', 'uUseLut', 'uPacked', 'uStep', 'uSharpen', 'uKey', 'uKeyUv', 'uNear', 'uFar', 'uSpill', 'uGreenKey']) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
    this.texture = gl.createTexture();
    this.gl = gl;
    return gl;
  }

  private lut(gl: WebGL2RenderingContext, clip: Clip): WebGLTexture | null {
    const key = gradeKey(clip.color, clip.look);
    if (!key) return null;
    let tex = this.luts.get(key);
    if (tex) return tex;
    tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, LUT_SIZE, LUT_SIZE, LUT_SIZE, 0, gl.RGB, gl.FLOAT, buildLut(clip.color, clip.look));
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, wrap, gl.CLAMP_TO_EDGE);
    this.luts.set(key, tex);
    if (this.luts.size > 24) {
      const [oldKey, old] = this.luts.entries().next().value!;
      gl.deleteTexture(old);
      this.luts.delete(oldKey);
    }
    return tex;
  }

  /** Returns a new bitmap with the clip's effects applied. */
  process(source: ImageBitmap, fx: Effects): ImageBitmap {
    const gl = this.init();
    const width = source.width;
    const height = fx.packed ? source.height / 2 : source.height;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    for (const [p, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) gl.texParameteri(gl.TEXTURE_2D, p, v);
    const u = this.uniforms;
    gl.uniform1i(u.uTex, 0);
    const lut = this.lut(gl, fx.clip);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lut);
    gl.uniform1i(u.uLut, 1);
    gl.uniform1i(u.uUseLut, lut ? 1 : 0);
    gl.uniform1i(u.uPacked, fx.packed ? 1 : 0);
    const sharpen = Math.max(0, Math.min(1, fx.clip.color?.sharpen ?? 0)) * 0.8;
    gl.uniform1f(u.uSharpen, sharpen);
    gl.uniform2f(u.uStep, fx.sharpenStep / width, fx.sharpenStep / height);
    const key = fx.clip.chroma ? chromaParams(fx.clip.chroma) : null;
    gl.uniform1i(u.uKey, key ? 1 : 0);
    if (key) {
      gl.uniform2f(u.uKeyUv, key.u, key.v);
      gl.uniform1f(u.uNear, key.near);
      gl.uniform1f(u.uFar, key.far);
      gl.uniform1f(u.uSpill, key.spill);
      gl.uniform1i(u.uGreenKey, key.greenKey ? 1 : 0);
    }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas.transferToImageBitmap();
  }
}
