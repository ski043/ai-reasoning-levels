import type { Cube } from '../../../shared/color.ts'
import type { Pixels, PixelSpec } from '../../../shared/fx.ts'
import { Kernel, KERNEL_IMPORTS } from '../../../shared/kernel.ts'
import kernelUrl from '../../../build/pixels.wasm?url'

// The same steps as kernel/pixels.ts, on the graphics card. Each step rounds to
// 8 bits like the kernel does, so preview and export give the same colours.

const VERT = `#version 300 es
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); gl_Position = vec4(p, 0.0, 1.0); }`

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
precision highp sampler3D;
uniform sampler2D img;
uniform sampler3D lut;
uniform int mode;          // 0 key and cube, 1 sharpen, 2 split
uniform ivec2 size;
uniform bool last;
uniform int n;
uniform bool keyOn;
uniform vec4 key;          // u, v, similarity, smoothness
uniform float spill;
uniform int channel;
uniform float amount;
uniform int stepPx;
out vec4 o;
vec4 at(ivec2 p) { return texelFetch(img, clamp(p, ivec2(0), size - 1), 0); }
vec3 q(vec3 c) { return floor(c * 255.0 + 0.5) / 255.0; }
vec3 L(ivec3 p) { return texelFetch(lut, p, 0).rgb; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (last) p.y = size.y - 1 - p.y;
  vec4 c = at(p);
  if (mode == 0) {
    if (keyOn) {
      float u = 0.5 - 0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b, v = 0.5 + 0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b;
      float d = distance(vec2(u, v), key.xy);
      float a = clamp((d - key.z) / key.w, 0.0, 1.0);
      a = a * a * (3.0 - 2.0 * a);
      if (spill > 0.0) {
        float s = clamp(1.0 - (d - key.z) / (key.w + 0.25), 0.0, 1.0) * spill;
        if (channel == 1) { float m = max(c.r, c.b); if (c.g > m) c.g += (m - c.g) * s; }
        else if (channel == 2) { float m = max(c.r, c.g); if (c.b > m) c.b += (m - c.b) * s; }
        else { float m = max(c.g, c.b); if (c.r > m) c.r += (m - c.r) * s; }
        c.rgb = q(c.rgb);
      }
      c.a = floor(c.a * a * 255.0 + 0.5) / 255.0;
    }
    if (n > 1) {
      vec3 x = c.rgb * float(n - 1);
      ivec3 i = min(ivec3(x), ivec3(n - 2));
      vec3 f = x - vec3(i);
      ivec2 e = ivec2(0, 1);
      c.rgb = mix(
        mix(mix(L(i), L(i + e.yxx), f.x), mix(L(i + e.xyx), L(i + e.yyx), f.x), f.y),
        mix(mix(L(i + e.xxy), L(i + e.yxy), f.x), mix(L(i + e.xyy), L(i + e.yyy), f.x), f.y), f.z);
    }
  } else if (mode == 1) {
    vec3 m = (at(p - ivec2(stepPx, 0)).rgb + at(p + ivec2(stepPx, 0)).rgb + at(p - ivec2(0, stepPx)).rgb + at(p + ivec2(0, stepPx)).rgb) * 0.25;
    c.rgb = clamp(c.rgb + (c.rgb - m) * amount * 1.6, 0.0, 1.0);
  } else {
    vec4 a = at(p + ivec2(stepPx, 0)), b = at(p - ivec2(stepPx, 0));
    c = vec4(a.r, c.g, b.b, max(c.a, max(a.a, b.a)));
  }
  c.rgb = q(clamp(c.rgb, 0.0, 1.0));
  if (last) c.rgb *= c.a;
  o = c;
}`

class Gpu {
  canvas: OffscreenCanvas | HTMLCanvasElement
  private gl: WebGL2RenderingContext
  private loc: Record<string, WebGLUniformLocation | null> = {}
  private src: WebGLTexture
  private mid: { tex: WebGLTexture; fbo: WebGLFramebuffer }[] = []
  private midSize = [0, 0]
  private cubes = new Map<Cube, WebGLTexture>()
  private none: WebGLTexture
  lost = false
  constructor() {
    this.canvas = document.createElement('canvas')
    const gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('no WebGL2')
    this.gl = gl
    this.canvas.addEventListener('webglcontextlost', () => { this.lost = true })
    const make = (type: number, text: string) => { const s = gl.createShader(type) as WebGLShader; gl.shaderSource(s, text); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader'); return s }
    const p = gl.createProgram()
    gl.attachShader(p, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link')
    gl.useProgram(p)
    for (const u of ['img', 'lut', 'mode', 'size', 'last', 'n', 'keyOn', 'key', 'spill', 'channel', 'amount', 'stepPx']) this.loc[u] = gl.getUniformLocation(p, u)
    gl.uniform1i(this.loc.img, 0); gl.uniform1i(this.loc.lut, 1)
    gl.bindVertexArray(gl.createVertexArray())
    this.src = this.texture()
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    gl.disable(gl.BLEND)
    this.none = this.cubeTexture({ size: 2, data: new Float32Array(24) })
  }
  private texture() {
    const { gl } = this, t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST)
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
    return t
  }
  private cubeTexture(c: Cube) {
    const { gl } = this, t = gl.createTexture(), n = c.size, f = new Float32Array(n ** 3 * 4)
    for (let i = 0; i < n ** 3; i++) { f[i * 4] = c.data[i * 3]; f[i * 4 + 1] = c.data[i * 3 + 1]; f[i * 4 + 2] = c.data[i * 3 + 2] }
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_3D, t)
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.NEAREST)
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA32F, n, n, n, 0, gl.RGBA, gl.FLOAT, f)
    gl.activeTexture(gl.TEXTURE0)
    return t
  }
  run(img: any, w: number, h: number, s: PixelSpec) {
    const { gl, loc } = this
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h }
    gl.viewport(0, 0, w, h)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.src)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img)
    const steps = [...(s.key || s.cube ? [0] : []), ...(s.sharpen ? [1] : []), ...(s.split ? [2] : [])]
    if (!steps.length) steps.push(0)
    if (steps.length > 1) {
      while (this.mid.length < 2) this.mid.push({ tex: this.texture(), fbo: gl.createFramebuffer() })
      if (this.midSize[0] !== w || this.midSize[1] !== h) {
        this.midSize = [w, h]
        for (const m of this.mid) {
          gl.bindTexture(gl.TEXTURE_2D, m.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
          gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, m.tex, 0)
        }
      }
    }
    gl.uniform2i(loc.size, w, h)
    let from = this.src
    steps.forEach((mode, i) => {
      const end = i === steps.length - 1
      gl.bindFramebuffer(gl.FRAMEBUFFER, end ? null : this.mid[i].fbo)
      gl.bindTexture(gl.TEXTURE_2D, from)
      gl.uniform1i(loc.mode, mode); gl.uniform1i(loc.last, end ? 1 : 0)
      if (mode === 0) {
        gl.uniform1i(loc.n, s.cube ? s.cube.size : 0)
        gl.activeTexture(gl.TEXTURE1)
        let t = this.none
        if (s.cube) {
          t = this.cubes.get(s.cube) as WebGLTexture
          if (!t) { if (this.cubes.size > 24) { const [k, old] = this.cubes.entries().next().value as [Cube, WebGLTexture]; gl.deleteTexture(old); this.cubes.delete(k) } t = this.cubeTexture(s.cube); this.cubes.set(s.cube, t); gl.activeTexture(gl.TEXTURE1) }
        }
        gl.bindTexture(gl.TEXTURE_3D, t)
        gl.activeTexture(gl.TEXTURE0)
        gl.uniform1i(loc.keyOn, s.key ? 1 : 0)
        if (s.key) { gl.uniform4f(loc.key, s.key.u, s.key.v, s.key.similarity, s.key.smoothness); gl.uniform1f(loc.spill, s.key.spill); gl.uniform1i(loc.channel, s.key.channel) }
      } else if (mode === 1) { gl.uniform1f(loc.amount, s.sharpen as number); gl.uniform1i(loc.stepPx, s.sharpenStep ?? 1) } else gl.uniform1i(loc.stepPx, s.split as number)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (!end) from = this.mid[i].tex
    })
    return this.canvas
  }
}

let kernel: Kernel | null = null
async function loadKernel() {
  if (kernel) return
  const m = await WebAssembly.instantiate(await (await fetch(kernelUrl)).arrayBuffer(), KERNEL_IMPORTS)
  kernel = new Kernel(m.instance.exports)
}

/** Pixel changes on the graphics card, or in WebAssembly where there is none. */
export async function makePixels(force?: 'cpu'): Promise<Pixels> {
  let gpu: Gpu | null = null
  let cpu: { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } | null = null
  if (force !== 'cpu') try { gpu = new Gpu() } catch { gpu = null }
  if (!gpu) await loadKernel(); else loadKernel().catch(() => {})
  return (canvas, w, h, spec) => {
    if (gpu && !gpu.lost) return gpu.run(canvas, w, h, spec)
    if (!kernel) return canvas
    if (gpu?.lost) { try { gpu = new Gpu() } catch { gpu = null } }
    if (!cpu) { const c = new OffscreenCanvas(w, h); cpu = { canvas: c, ctx: c.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D } }
    if (cpu.canvas.width !== w || cpu.canvas.height !== h) { cpu.canvas.width = w; cpu.canvas.height = h } else cpu.ctx.clearRect(0, 0, w, h)
    cpu.ctx.drawImage(canvas, 0, 0)
    const d = cpu.ctx.getImageData(0, 0, w, h)
    kernel.run(d.data, w, h, spec)
    cpu.ctx.putImageData(d, 0, 0)
    return cpu.canvas
  }
}
