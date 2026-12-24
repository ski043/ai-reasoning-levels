// Colour tables and green screen on the graphics card. Same maths as shared/color.ts.
import type { Clip, Project } from '../../../shared/types.ts';
import { applyChroma, applyLut, chromaParams, clipLut, LUT_SIZE } from '../../../shared/color.ts';

const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0.,1.); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o; uniform sampler2D img; uniform sampler3D lut; uniform bool useLut, useKey, green; uniform vec2 key; uniform vec3 k;
void main(){
  vec4 c = texture(img, uv); vec3 v = c.rgb;
  if (useLut) v = texture(lut, (v * ${LUT_SIZE - 1}. + .5) / ${LUT_SIZE}.).rgb;
  float a = c.a;
  if (useKey) {
    vec2 d = vec2(-.1146*v.r - .3854*v.g + .5*v.b, .5*v.r - .4542*v.g - .0458*v.b) - key;
    float t = clamp((length(d) - k.x) / (k.y - k.x), 0., 1.); a *= t*t*(3.-2.*t);
    if (green) { float m = max(v.r, v.b); if (v.g > m) v.g -= (v.g - m) * k.z; } else { float m = max(v.r, v.g); if (v.b > m) v.b -= (v.b - m) * k.z; }
  }
  o = vec4(v * a, a);
}`;
let gl: WebGL2RenderingContext | null = null, canvas: any, u: Record<string, WebGLUniformLocation | null> = {}, tex: WebGLTexture;
const tables = new Map<Float32Array, WebGLTexture>();
function init() {
  if (gl && !gl.isContextLost()) return true;
  canvas = document.createElement('canvas'); gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, preserveDrawingBuffer: true }); tables.clear(); if (!gl) return false;
  const pr = gl.createProgram()!; for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) { const h = gl.createShader(t)!; gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(pr, h); }
  gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(pr)); gl = null; return false; }
  gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const l = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
  for (const n of ['img', 'lut', 'useLut', 'useKey', 'green', 'key', 'k']) u[n] = gl.getUniformLocation(pr, n);
  gl.uniform1i(u.img, 0); gl.uniform1i(u.lut, 1); tex = gl.createTexture()!; return true;
}
export const needsGrade = (c: Clip, p: Project) => !!c.chroma || !!clipLut(c, p);
/** Returns a canvas with the graded picture. It is reused by the next call. */
export function gradePicture(src: any, w: number, h: number, c: Clip, p: Project): any {
  const lut = clipLut(c, p);
  if (!init()) { // no WebGL: slower, same result
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d')!; x.drawImage(src, 0, 0, w, h); const d = x.getImageData(0, 0, w, h);
    if (lut) applyLut(d.data, lut); if (c.chroma) applyChroma(d.data, c.chroma); x.putImageData(d, 0, 0); return cv;
  }
  const g = gl!; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } g.viewport(0, 0, w, h);
  g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, tex); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, src);
  for (const [a, b] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, a, b);
  g.uniform1i(u.useLut, lut ? 1 : 0); g.activeTexture(g.TEXTURE1);
  if (lut) {
    let t = tables.get(lut);
    if (!t) {
      if (tables.size > 40) { const [k, v] = tables.entries().next().value!; g.deleteTexture(v); tables.delete(k); }
      t = g.createTexture()!; tables.set(lut, t); g.bindTexture(g.TEXTURE_3D, t); const q = new Float32Array((lut.length / 3) * 4); for (let i = 0, j = 0; i < lut.length; i += 3) { q[j++] = lut[i]; q[j++] = lut[i + 1]; q[j++] = lut[i + 2]; q[j++] = 1; }
      g.texImage3D(g.TEXTURE_3D, 0, g.RGBA16F, LUT_SIZE, LUT_SIZE, LUT_SIZE, 0, g.RGBA, g.FLOAT, q);
      for (const [a, b] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_R, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_3D, a, b);
    } else g.bindTexture(g.TEXTURE_3D, t);
  }
  g.uniform1i(u.useKey, c.chroma ? 1 : 0);
  if (c.chroma) { const k = chromaParams(c.chroma); g.uniform2f(u.key, k.cb, k.cr); g.uniform3f(u.k, k.lo, k.hi, k.spill); g.uniform1i(u.green, k.green ? 1 : 0); }
  g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); g.drawArrays(g.TRIANGLES, 0, 3); return canvas;
}
