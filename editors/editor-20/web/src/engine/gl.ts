/** The colour kernel of shared/color.ts as a WebGL shader, so that preview matches export. */
import type { KernelParams } from '../../../shared/color.ts';

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D image;
uniform sampler2D lut;
uniform vec2 size;
uniform bool useLut;
uniform float saturation;
uniform vec3 shadowTint;
uniform vec3 highlightTint;
uniform float vignette;
uniform bool useChroma;
uniform vec4 key;      // cb, cr, near, far
uniform float spill;
uniform int channel;
out vec4 color;
void main() {
  ivec2 at = ivec2(int(gl_FragCoord.x), int(size.y) - 1 - int(gl_FragCoord.y));
  vec4 px = texelFetch(image, at, 0);
  vec3 c = floor(px.rgb * 255.0 + 0.5);
  float a = px.a;
  if (useChroma) {
    float cb = (-0.1146 * c.r - 0.3854 * c.g + 0.5 * c.b) / 255.0;
    float cr = (0.5 * c.r - 0.4542 * c.g - 0.0458 * c.b) / 255.0;
    float d = distance(vec2(cb, cr), key.xy);
    float k = clamp((d - key.z) / (key.w - key.z), 0.0, 1.0);
    a *= k * k * (3.0 - 2.0 * k);
    if (spill > 0.0) {
      float near = 1.0 - clamp((d - key.z) / 0.35, 0.0, 1.0);
      if (near > 0.0) {
        if (channel == 1) { float lim = max(c.r, c.b); if (c.g > lim) c.g -= (c.g - lim) * spill * near; }
        else if (channel == 2) { float lim = max(c.r, c.g); if (c.b > lim) c.b -= (c.b - lim) * spill * near; }
        else { float lim = max(c.g, c.b); if (c.r > lim) c.r -= (c.r - lim) * spill * near; }
        c = floor(c + 0.5);
      }
    }
  }
  if (useLut) {
    c = vec3(texelFetch(lut, ivec2(int(c.r), 0), 0).r, texelFetch(lut, ivec2(int(c.g), 0), 0).g, texelFetch(lut, ivec2(int(c.b), 0), 0).b) * 255.0;
  }
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = l + (c - l) * saturation;
  float n = l / 255.0;
  c += shadowTint * (1.0 - n) * (1.0 - n) * 255.0 + highlightTint * n * n * 255.0;
  if (vignette > 0.0) {
    float aspect = size.x / size.y;
    float corner = sqrt(aspect * aspect + 1.0) / 2.0;
    vec2 d = vec2((float(at.x) + 0.5) / size.x - 0.5, (float(at.y) + 0.5) / size.y - 0.5);
    d.x *= aspect;
    float k = clamp((length(d) / corner - 0.35) / 0.65, 0.0, 1.0);
    c *= 1.0 - vignette * 0.85 * k * k * (3.0 - 2.0 * k);
  }
  c = floor(clamp(c, 0.0, 255.0) + 0.5) / 255.0;
  color = vec4(c * a, a);
}`;

export class Kernel {
  readonly canvas = document.createElement('canvas');
  private gl: WebGL2RenderingContext | null = null;
  private program!: WebGLProgram;
  private image!: WebGLTexture;
  private lut!: WebGLTexture;
  private uniforms = new Map<string, WebGLUniformLocation | null>();

  private init(): WebGL2RenderingContext | null {
    if (this.gl && !this.gl.isContextLost()) return this.gl;
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    this.program = program;
    const texture = () => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.image = texture();
    this.lut = texture();
    this.uniforms.clear();
    this.gl = gl;
    return gl;
  }

  private u(name: string): WebGLUniformLocation | null {
    if (!this.uniforms.has(name)) this.uniforms.set(name, this.gl!.getUniformLocation(this.program, name));
    return this.uniforms.get(name)!;
  }

  /** Draw the processed picture into this.canvas; false if WebGL is not available. */
  run(source: TexImageSource, width: number, height: number, p: KernelParams): boolean {
    const gl = this.init();
    if (!gl) return false;
    if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height; }
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.image);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    if (p.lut) {
      const data = new Uint8Array(256 * 4);
      for (let i = 0; i < 256; i++) data.set([p.lut[0][i]!, p.lut[1][i]!, p.lut[2][i]!, 255], i * 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
    gl.uniform1i(this.u('image'), 0);
    gl.uniform1i(this.u('lut'), 1);
    gl.uniform2f(this.u('size'), width, height);
    gl.uniform1i(this.u('useLut'), p.lut ? 1 : 0);
    gl.uniform1f(this.u('saturation'), p.saturation);
    gl.uniform3fv(this.u('shadowTint'), p.shadowTint);
    gl.uniform3fv(this.u('highlightTint'), p.highlightTint);
    gl.uniform1f(this.u('vignette'), p.vignette);
    gl.uniform1i(this.u('useChroma'), p.chroma ? 1 : 0);
    if (p.chroma) {
      gl.uniform4f(this.u('key'), p.chroma.cb, p.chroma.cr, p.chroma.near, p.chroma.far);
      gl.uniform1f(this.u('spill'), p.chroma.spill);
      gl.uniform1i(this.u('channel'), p.chroma.channel);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
}
