import type { Clip } from '../../shared/types.ts';
import { COLOR_GLSL, colorUniforms, hasGrade, hexRgb } from '../../shared/color.ts';
import { clamp, num } from '../../shared/timeline.ts';

const VS = `attribute vec2 p; varying vec2 v; uniform float flip; void main(){ v = p*0.5+0.5; gl_Position = vec4(p.x, p.y*flip, 0.0, 1.0); }`;
const GRADE = `precision highp float; varying vec2 v; uniform sampler2D t; ${COLOR_GLSL}
void main(){ vec4 c = texture2D(t, v); gl_FragColor = vec4(applyColor(c.rgb), c.a); }`;
const BLUR = `precision highp float; varying vec2 v; uniform sampler2D t; uniform vec2 d; uniform float s;
void main(){ vec4 a = vec4(0.0); float w = 0.0; for (int i = -24; i <= 24; i++) { float x = float(i)/24.0*3.0; float g = exp(-0.5*x*x); a += texture2D(t, v + d*x*s)*g; w += g; } gl_FragColor = a/w; }`;
const LAST = `precision highp float; varying vec2 v; uniform sampler2D t, b; uniform float sharp; uniform vec3 key; uniform vec4 k; uniform float keyOn;
void main(){ vec4 c = texture2D(t, v); if (sharp > 0.0) c.rgb = clamp(c.rgb*(1.0+sharp) - texture2D(b, v).rgb*sharp, 0.0, 1.0);
 if (keyOn > 0.5) { vec3 e = c.rgb - key; float cb = dot(e, vec3(-0.168736,-0.331264,0.5)), cr = dot(e, vec3(0.5,-0.418688,-0.081312)); float dd = sqrt(cb*cb+cr*cr);
  float lo = k.x*0.5, hi = lo + max(0.005, k.y*0.4); float x = clamp((dd-lo)/(hi-lo), 0.0, 1.0); c.a *= x*x*(3.0-2.0*x);
  if (k.z > 0.0) { if (k.w < 0.5) { float m = max(c.g, c.b); if (c.r > m) c.r = mix(c.r, m, k.z); } else if (k.w < 1.5) { float m = max(c.r, c.b); if (c.g > m) c.g = mix(c.g, m, k.z); } else { float m = max(c.r, c.g); if (c.b > m) c.b = mix(c.b, m, k.z); } } }
 gl_FragColor = c; }`;

/** Colour, blur, sharpness and chroma key for one picture, on the graphics card. */
export class Grader {
  canvas = document.createElement('canvas'); private gl; private progs: Record<string, any> = {}; private src; private rt: { t: WebGLTexture; f: WebGLFramebuffer }[] = []; private w = 0; private h = 0; lost = false;
  constructor() {
    const gl = (this.gl = this.canvas.getContext('webgl', { premultipliedAlpha: false, alpha: true, preserveDrawingBuffer: false })!);
    if (!gl) { this.lost = true; this.src = null; return; }
    this.canvas.addEventListener('webglcontextlost', () => { this.lost = true; });
    const sh = (t: number, s: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); return x; };
    for (const [n, f] of [['grade', GRADE], ['blur', BLUR], ['last', LAST]]) {
      const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
      const u: any = { p }; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const a = gl.getActiveUniform(p, i)!; u[a.name] = gl.getUniformLocation(p, a.name); } this.progs[n] = u;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.src = this.tex();
  }
  private tex() { const gl = this.gl, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; }
  private size(w: number, h: number) {
    if (w === this.w && h === this.h) return; const gl = this.gl; this.canvas.width = this.w = w; this.canvas.height = this.h = h;
    for (const r of this.rt) { gl.deleteTexture(r.t); gl.deleteFramebuffer(r.f); }
    this.rt = [0, 1, 2].map(() => { const t = this.tex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); const f = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f }; });
    gl.viewport(0, 0, w, h);
  }
  static needed(c: Clip) { return hasGrade(c.color) || num(c.color?.blur, 0) > 0 || num(c.color?.sharpen, 0) > 0 || !!(c.chroma && c.chroma.color); }
  run(img: TexImageSource, w: number, h: number, c: Clip): HTMLCanvasElement | null {
    if (this.lost) return null;
    const gl = this.gl, k = Math.min(1, 1920 / Math.max(w, h)); this.size(Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)));
    const draw = (to: WebGLFramebuffer | null, tex: WebGLTexture, name: string, f: (u: any) => void) => { const u = this.progs[name]; gl.useProgram(u.p); gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u.t, 0); gl.uniform1f(u.flip, 1); f(u); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.src);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); } catch { return null; }
    const [A, B, C] = this.rt, un = colorUniforms(c.color);
    draw(A.f, this.src!, 'grade', (u) => { gl.uniform4fv(u.ua, un.a); gl.uniform4fv(u.ub, un.b); gl.uniform4fv(u.uc, un.c); gl.uniform3fv(u.uLift, un.lift); gl.uniform3fv(u.uGamma, un.gamma); gl.uniform3fv(u.uGain, un.gain); });
    const gauss = (from: any, mid: any, to: any, sigma: number) => { draw(mid.f, from.t, 'blur', (u) => { gl.uniform2f(u.d, 1 / this.w, 0); gl.uniform1f(u.s, sigma); }); draw(to.f, mid.t, 'blur', (u) => { gl.uniform2f(u.d, 0, 1 / this.h); gl.uniform1f(u.s, sigma); }); };
    const bl = clamp(num(c.color?.blur, 0), 0, 1), sp = clamp(num(c.color?.sharpen, 0), 0, 1); if (bl > 0) gauss(A, B, A, bl * 0.03 * this.h);
    if (sp > 0) gauss(A, B, C, Math.max(0.5, 0.0015 * this.h));
    draw(null, A.t, 'last', (u) => {
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, C.t); gl.uniform1i(u.b, 1); gl.uniform1f(u.sharp, sp * 1.5);
      const ch = c.chroma, [r, g, b] = hexRgb(ch?.color || '#00ff00'); gl.uniform1f(u.keyOn, ch?.color ? 1 : 0); gl.uniform3f(u.key, r / 255, g / 255, b / 255);
      gl.uniform4f(u.k, num(ch?.similarity, 0.3), num(ch?.smooth, 0.1), num(ch?.spill, 0.5), g >= r && g >= b ? 1 : b >= r ? 2 : 0);
    });
    return this.canvas;
  }
}
