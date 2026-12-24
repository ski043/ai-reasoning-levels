import { HEADER_VEC4, layoutOf, packUniforms, toGlsl, type ShaderDef } from './shader.ts';
import { writeHeader, type DrawCall, type Gpu, type Tex, type TexFormat } from './types.ts';

/** WebGL2 backend, used by the preview in the browser. */

class GlTexture implements Tex {
  readonly width: number;
  readonly height: number;
  readonly format: TexFormat;
  readonly handle: WebGLTexture;
  framebuffer: WebGLFramebuffer | null = null;

  constructor(handle: WebGLTexture, width: number, height: number, format: TexFormat) {
    this.handle = handle;
    this.width = width;
    this.height = height;
    this.format = format;
  }
}

interface Program {
  handle: WebGLProgram;
  header: WebGLUniformLocation | null;
  values: WebGLUniformLocation | null;
  flip: WebGLUniformLocation | null;
}

export class WebGlGpu implements Gpu {
  readonly kind = 'webgl2';
  readonly maxTextureSize: number;
  readonly gl: WebGL2RenderingContext;
  private programs = new Map<ShaderDef, Program>();
  private scratch = new Float32Array(1024);
  private half: boolean;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.half = !!(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(gl.createVertexArray());
    // The numbers of the four corners. gl_VertexID would do as well, but makes Firefox take a detour.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 2, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 0, 0);
  }

  createTexture(width: number, height: number, format: TexFormat = 'rgba8'): GlTexture {
    const gl = this.gl;
    const actual: TexFormat = format === 'rgba16f' && !this.half ? 'rgba8' : format;
    const handle = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, handle);
    const internal = actual === 'rgba16f' ? gl.RGBA16F : actual === 'r8' ? gl.R8 : gl.RGBA8;
    gl.texStorage2D(gl.TEXTURE_2D, 1, internal, width, height);
    this.setSampling();
    return new GlTexture(handle, width, height, actual);
  }

  private setSampling(): void {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  destroyTexture(tex: Tex): void {
    const t = tex as GlTexture;
    if (t.framebuffer) this.gl.deleteFramebuffer(t.framebuffer);
    this.gl.deleteTexture(t.handle);
  }

  upload(tex: Tex, pixels: Uint8Array): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, (tex as GlTexture).handle);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, tex.width, tex.height, tex.format === 'r8' ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  }

  /** Copies a decoded video frame or bitmap. Bitmaps must already be premultiplied. */
  uploadFrame(tex: Tex, frame: VideoFrame | ImageBitmap): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, (tex as GlTexture).handle);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, tex.width, tex.height, gl.RGBA, gl.UNSIGNED_BYTE, frame as TexImageSource);
  }

  private program(def: ShaderDef): Program {
    const known = this.programs.get(def);
    if (known) return known;
    const gl = this.gl;
    const source = toGlsl(def);
    const compile = (type: number, text: string): WebGLShader => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(`Shader ${def.name}: ${gl.getShaderInfoLog(shader)}`);
      }
      return shader;
    };
    const handle = gl.createProgram()!;
    const vs = compile(gl.VERTEX_SHADER, source.vertex);
    const fs = compile(gl.FRAGMENT_SHADER, source.fragment);
    gl.attachShader(handle, vs);
    gl.attachShader(handle, fs);
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`Shader ${def.name}: ${gl.getProgramInfoLog(handle)}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    gl.useProgram(handle);
    def.textures.forEach((name, i) => gl.uniform1i(gl.getUniformLocation(handle, `tx_${name}`), i));
    const program = {
      handle,
      header: gl.getUniformLocation(handle, 'un_h'),
      values: gl.getUniformLocation(handle, 'un_v'),
      flip: gl.getUniformLocation(handle, 'flip'),
    };
    this.programs.set(def, program);
    return program;
  }

  private bindTarget(target: GlTexture | null): [number, number] {
    const gl = this.gl;
    if (!target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return [gl.drawingBufferWidth, gl.drawingBufferHeight];
    }
    if (!target.framebuffer) {
      target.framebuffer = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.handle, 0);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    }
    return [target.width, target.height];
  }

  draw(call: DrawCall): void {
    const gl = this.gl;
    const program = this.program(call.shader);
    const [width, height] = this.bindTarget(call.target as GlTexture | null);
    gl.viewport(0, 0, width, height);
    if (call.clear) {
      gl.clearColor(...(call.clear as [number, number, number, number]));
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    if (call.blend === 'over') {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    } else {
      gl.disable(gl.BLEND);
    }
    gl.useProgram(program.handle);
    const { size } = layoutOf(call.shader);
    writeHeader(this.scratch, 0, call, width, height);
    packUniforms(call.shader, call.uniforms, this.scratch, HEADER_VEC4 * 4);
    gl.uniform4fv(program.header, this.scratch, 0, HEADER_VEC4 * 4);
    if (program.values) gl.uniform4fv(program.values, this.scratch, HEADER_VEC4 * 4, size * 4);
    gl.uniform1f(program.flip, call.target ? 1 : -1);
    call.shader.textures.forEach((_name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, (call.textures![i] as GlTexture).handle);
    });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Reads a texture back, row 0 first. */
  read(tex: Tex): Uint8Array {
    const gl = this.gl;
    this.bindTarget(tex as GlTexture);
    const pixels = new Uint8Array(tex.width * tex.height * 4);
    gl.readPixels(0, 0, tex.width, tex.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  }
}
