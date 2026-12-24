// YUV <-> RGB on the GPU, for the export only.
//
// Raw RGBA frames are too big to push through the pipes between node and ffmpeg quickly, and
// converting colour on the CPU is slow. So frames travel as I420 (BT.709, limited range, left
// sited chroma, exactly what the preview proxies contain) and are converted here.

const VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const TO_RGB = `#version 300 es
precision highp float;
uniform sampler2D u_y;
uniform sampler2D u_u;
uniform sampler2D u_v;
out vec4 color;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float y = (texelFetch(u_y, p, 0).r * 255.0 - 16.0) / 219.0;
  // Chroma sample i sits on luma column 2i, half way between rows 2j and 2j+1.
  vec2 at = vec2(gl_FragCoord.x * 0.5 + 0.25, gl_FragCoord.y * 0.5) / vec2(textureSize(u_u, 0));
  float cb = (texture(u_u, at).r * 255.0 - 128.0) / 224.0;
  float cr = (texture(u_v, at).r * 255.0 - 128.0) / 224.0;
  color = vec4(y + 1.5748 * cr, y - 0.187324 * cb - 0.468124 * cr, y + 1.8556 * cb, 1.0);
}
`;

const TO_Y = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
out vec4 color;
void main() {
  vec3 c = texelFetch(u_tex, ivec2(gl_FragCoord.xy), 0).rgb;
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  color = vec4((16.0 + 219.0 * y) / 255.0);
}
`;

const TO_CHROMA = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform int u_plane;
out vec4 color;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  int last = textureSize(u_tex, 0).x - 1;
  vec3 c = vec3(0.0);
  for (int row = 0; row < 2; row++) {
    c += texelFetch(u_tex, ivec2(max(p.x - 1, 0), p.y + row), 0).rgb;
    c += texelFetch(u_tex, ivec2(p.x, p.y + row), 0).rgb * 2.0;
    c += texelFetch(u_tex, ivec2(min(p.x + 1, last), p.y + row), 0).rgb;
  }
  c /= 8.0;
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float d = u_plane == 0 ? (c.b - y) / 1.8556 : (c.r - y) / 1.5748;
  color = vec4((128.0 + 224.0 * d) / 255.0);
}
`;

interface Plane {
  texture: WebGLTexture;
  fbo: WebGLFramebuffer;
  width: number;
  height: number;
}

export interface YuvSource {
  /** RGBA picture for the compositor. */
  texture: WebGLTexture;
  width: number;
  height: number;
  planes: WebGLTexture[];
  fbo: WebGLFramebuffer;
}

export const i420Size = (width: number, height: number) => (width * height * 3) / 2;

export class Yuv {
  private gl: WebGL2RenderingContext;
  private toRgb: WebGLProgram;
  private toY: WebGLProgram;
  private toChroma: WebGLProgram;
  private out: Plane[] = [];

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.toRgb = this.program(TO_RGB);
    this.toY = this.program(TO_Y);
    this.toChroma = this.program(TO_CHROMA);
    gl.useProgram(this.toRgb);
    gl.uniform1i(gl.getUniformLocation(this.toRgb, 'u_y'), 0);
    gl.uniform1i(gl.getUniformLocation(this.toRgb, 'u_u'), 1);
    gl.uniform1i(gl.getUniformLocation(this.toRgb, 'u_v'), 2);
  }

  private program(fragment: string): WebGLProgram {
    const gl = this.gl;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Shader: ${gl.getProgramInfoLog(program)}`);
    return program;
  }

  private texture(width: number, height: number, internal: number, format: number): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, format, gl.UNSIGNED_BYTE, null);
    return t;
  }

  private framebuffer(texture: WebGLTexture): WebGLFramebuffer {
    const gl = this.gl;
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return fbo;
  }

  private draw(fbo: WebGLFramebuffer, width: number, height: number): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  createSource(width: number, height: number): YuvSource {
    const gl = this.gl;
    const texture = this.texture(width, height, gl.RGBA8, gl.RGBA);
    const planes = [
      this.texture(width, height, gl.R8, gl.RED),
      this.texture(width / 2, height / 2, gl.R8, gl.RED),
      this.texture(width / 2, height / 2, gl.R8, gl.RED),
    ];
    return { texture, width, height, planes, fbo: this.framebuffer(texture) };
  }

  update(source: YuvSource, data: Uint8Array): void {
    const gl = this.gl;
    const { width, height } = source;
    const y = width * height;
    const c = y / 4;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const parts: [number, number, number, number][] = [
      [0, y, width, height],
      [y, c, width / 2, height / 2],
      [y + c, c, width / 2, height / 2],
    ];
    parts.forEach(([at, length, w, h], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, source.planes[i]!);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.UNSIGNED_BYTE, data.subarray(at, at + length));
    });
    gl.useProgram(this.toRgb);
    this.draw(source.fbo, width, height);
    gl.activeTexture(gl.TEXTURE0);
  }

  deleteSource(source: YuvSource): void {
    const gl = this.gl;
    gl.deleteFramebuffer(source.fbo);
    gl.deleteTexture(source.texture);
    for (const p of source.planes) gl.deleteTexture(p);
  }

  /** Converts a finished frame and queues the copy of its I420 bytes into the pack buffer. */
  pack(scene: WebGLTexture, width: number, height: number, buffer: WebGLBuffer): void {
    const gl = this.gl;
    if (!this.out.length) {
      for (const [w, h] of [[width, height], [width / 2, height / 2], [width / 2, height / 2]] as const) {
        const texture = this.texture(w, h, gl.R8, gl.RED);
        this.out.push({ texture, fbo: this.framebuffer(texture), width: w, height: h });
      }
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    let offset = 0;
    this.out.forEach((plane, i) => {
      if (i === 0) gl.useProgram(this.toY);
      else {
        gl.useProgram(this.toChroma);
        gl.uniform1i(gl.getUniformLocation(this.toChroma, 'u_plane'), i - 1);
      }
      this.draw(plane.fbo, plane.width, plane.height);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.readPixels(0, 0, plane.width, plane.height, gl.RED, gl.UNSIGNED_BYTE, offset);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      offset += plane.width * plane.height;
    });
  }
}
