import type { Clip } from '../../../shared/model.ts';
import { LUT_SIZE, buildKeyLut, buildLut, colorKey, hasColor } from '../../../shared/color.ts';

// Applies the same lookup tables as the export, on the graphics card.

const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0,1); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o; uniform sampler2D img; uniform sampler3D lut, key; uniform bool useLut, useKey, packed;
const float N = ${LUT_SIZE}.;
void main(){
  vec4 c = texture(img, packed ? vec2(uv.x, uv.y*.5) : uv);
  if (packed) c.a = texture(img, vec2(uv.x, uv.y*.5+.5)).g; else if (c.a > 0.) c.rgb /= c.a;
  vec3 q = (clamp(c.rgb,0.,1.)*(N-1.)+.5)/N;
  if (useKey) c.a *= texture(key, q).r;
  if (useLut) c.rgb = texture(lut, q).rgb;
  o = vec4(c.rgb*c.a, c.a);
}`;

export class ColorPass {
  canvas: OffscreenCanvas | HTMLCanvasElement; private gl: WebGL2RenderingContext | null; private prog!: WebGLProgram; private tex!: WebGLTexture; private luts = new Map<string, WebGLTexture[]>(); private u: Record<string, WebGLUniformLocation | null> = {};
  constructor() {
    this.canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(16, 16) : document.createElement('canvas');
    this.gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: false }) as WebGL2RenderingContext | null;
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault()); this.canvas.addEventListener('webglcontextrestored', () => this.init());
    this.init();
  }
  private init() {
    const gl = this.gl; if (!gl) return; this.luts.clear();
    const sh = (t: number, s: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(x)); return x; };
    const p = (this.prog = gl.createProgram()!); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); gl.useProgram(p);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const l = gl.getAttribLocation(p, 'p'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['img', 'lut', 'key', 'useLut', 'useKey', 'packed']) this.u[n] = gl.getUniformLocation(p, n);
    gl.uniform1i(this.u.img, 0); gl.uniform1i(this.u.lut, 1); gl.uniform1i(this.u.key, 2);
    this.tex = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.tex); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  }
  private lut3d(data: Float32Array): WebGLTexture {
    const gl = this.gl!, t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_3D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, LUT_SIZE, LUT_SIZE, LUT_SIZE, 0, gl.RGB, gl.FLOAT, data); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    return t;
  }
  needed(c: Clip, packed: boolean) { return packed || hasColor(c); }
  /** Draws into the top left corner of `canvas`; valid until the next call. */
  run(src: TexImageSource, w: number, h: number, c: Clip, packed: boolean): boolean {
    const gl = this.gl; if (!gl || gl.isContextLost()) return false;
    if (this.canvas.width < w || this.canvas.height < h) { this.canvas.width = Math.max(this.canvas.width, w); this.canvas.height = Math.max(this.canvas.height, h); }
    const key = colorKey(c); let ts = this.luts.get(key);
    if (key && !ts) { ts = [this.lut3d(buildLut(c))]; if (c.key) ts.push(this.lut3d(buildKeyLut(c.key))); this.luts.set(key, ts); if (this.luts.size > 40) { const [k, v] = this.luts.entries().next().value!; v.forEach((x) => gl.deleteTexture(x)); this.luts.delete(k); } }
    gl.viewport(0, this.canvas.height - h, w, h); gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); } catch { return false; }
    if (ts) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, ts[0]); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, ts[1] ?? ts[0]); }
    gl.uniform1i(this.u.useLut, ts ? 1 : 0); gl.uniform1i(this.u.useKey, ts?.[1] ? 1 : 0); gl.uniform1i(this.u.packed, packed ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3); return true;
  }
}
