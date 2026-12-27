/** Thin helpers around WebGL2: beginning, programs that know their uniforms, textures, render targets. */

export type Texture = { target: number; id: WebGLTexture };
type Value = number | boolean | ArrayLike<number> | Texture;

const isTexture = (value: Value): value is Texture => typeof value === "object" && "id" in value;

/** There is no 3D to be had from this browser, or none for the moment. */
export class Refused extends Error {
  /** Only because of an accident on the graphics card, which may have been the fault of another page. */
  readonly forNow: boolean;
  constructor(why: string) {
    super("This browser does not show 3D graphics (WebGL 2) at the moment.");
    this.forNow = /block|loss|lost|reset|crash/i.test(why);
  }
}

export function begin(canvas: HTMLCanvasElement) {
  let why = "";
  const listen = (event: Event) => (why = (event as WebGLContextEvent).statusMessage);
  canvas.addEventListener("webglcontextcreationerror", listen);
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" });
  canvas.removeEventListener("webglcontextcreationerror", listen);
  if (!gl) throw new Refused(why);
  return gl;
}

export class Program {
  readonly id: WebGLProgram;
  private readonly slots = new Map<string, { at: WebGLUniformLocation; type: number; unit: number; size: number }>();

  constructor(private readonly gl: WebGL2RenderingContext, name: string, vertex: string, fragment: string) {
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, `#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2DArray;\n${source.trim()}\n`);
      gl.compileShader(shader);
      return shader;
    };
    const parts = [compile(gl.VERTEX_SHADER, vertex), compile(gl.FRAGMENT_SHADER, fragment)];
    this.id = gl.createProgram()!;
    parts.forEach((part) => gl.attachShader(this.id, part));
    gl.linkProgram(this.id);
    if (!gl.getProgramParameter(this.id, gl.LINK_STATUS) && !gl.isContextLost()) {
      const why = parts.map((part) => gl.getShaderInfoLog(part)).join("\n") || gl.getProgramInfoLog(this.id);
      throw new Error(`Shader "${name}" does not compile:\n${why}`);
    }
    parts.forEach((part) => gl.deleteShader(part));
    const count = gl.isContextLost() ? 0 : gl.getProgramParameter(this.id, gl.ACTIVE_UNIFORMS);
    let unit = 0;
    for (let k = 0; k < count; k++) {
      const info = gl.getActiveUniform(this.id, k)!;
      const at = gl.getUniformLocation(this.id, info.name);
      if (!at) continue;
      const sampler = [gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY].includes(info.type as never);
      this.slots.set(info.name.replace("[0]", ""), { at, type: info.type, unit: sampler ? unit++ : -1, size: info.size });
    }
  }

  use(values: Record<string, Value> = {}) {
    this.gl.useProgram(this.id);
    for (const name in values) this.set(name, values[name]);
    return this;
  }

  set(name: string, value: Value) {
    const slot = this.slots.get(name);
    if (!slot) return;
    const gl = this.gl;
    const { at, type } = slot;
    if (isTexture(value)) {
      gl.activeTexture(gl.TEXTURE0 + slot.unit);
      gl.bindTexture(value.target, value.id);
      gl.uniform1i(at, slot.unit);
    } else if (typeof value === "number" || typeof value === "boolean") {
      if (type === gl.FLOAT) gl.uniform1f(at, Number(value));
      else gl.uniform1i(at, Number(value));
    } else {
      const list = value as Float32List;
      if (type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(at, false, list);
      else if (type === gl.FLOAT_MAT3) gl.uniformMatrix3fv(at, false, list);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, list);
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, list);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, list);
      else if (type === gl.INT_VEC2) gl.uniform2iv(at, list);
      else gl.uniform1fv(at, list);
    }
  }
}

export function texture(gl: WebGL2RenderingContext, target: number, settings: { wrap?: number; min?: number; mag?: number; anisotropy?: number; maxLod?: number } = {}): Texture {
  const id = gl.createTexture()!;
  gl.bindTexture(target, id);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, settings.wrap ?? gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, settings.wrap ?? gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, settings.min ?? gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, settings.mag ?? gl.LINEAR);
  if (settings.maxLod !== undefined) gl.texParameterf(target, gl.TEXTURE_MAX_LOD, settings.maxLod);
  const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
  if (sharp && settings.anisotropy) gl.texParameterf(target, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(settings.anisotropy, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  return { target, id };
}

/** A picture to draw into, with as many samples per pixel as asked for. */
export class Canvas {
  readonly color: Texture;
  readonly frame: WebGLFramebuffer;
  private readonly many: WebGLFramebuffer | null = null;
  private readonly buffers: WebGLRenderbuffer[] = [];

  constructor(private readonly gl: WebGL2RenderingContext, readonly width: number, readonly height: number, readonly samples = 0, depth = false) {
    this.color = texture(gl, gl.TEXTURE_2D);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R11F_G11F_B10F, width, height);
    this.frame = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.color.id, 0);
    const buffer = (format: number, slot: number) => {
      const id = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, id);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, id);
      this.buffers.push(id);
    };
    if (samples > 0) {
      this.many = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.many);
      buffer(gl.R11F_G11F_B10F, gl.COLOR_ATTACHMENT0);
    }
    if (depth) buffer(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
  }

  begin() {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.many ?? this.frame);
    this.gl.viewport(0, 0, this.width, this.height);
  }

  /** Averages the samples into the texture. */
  finish() {
    const gl = this.gl;
    if (!this.many) return;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.many);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.frame);
    gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
  }

  dispose() {
    const gl = this.gl;
    gl.deleteTexture(this.color.id);
    gl.deleteFramebuffer(this.frame);
    if (this.many) gl.deleteFramebuffer(this.many);
    this.buffers.forEach((id) => gl.deleteRenderbuffer(id));
  }
}

/** Vertex data plus an optional index, described attribute by attribute. */
export function shape(gl: WebGL2RenderingContext, attributes: { at: number; data: ArrayBufferView<ArrayBuffer>; size: number; type: number; normalized?: boolean }[], index?: ArrayBufferView<ArrayBuffer>) {
  const id = gl.createVertexArray()!;
  gl.bindVertexArray(id);
  for (const { at, data, size, type, normalized = false } of attributes) {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, type, normalized, 0, 0);
  }
  if (index) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  }
  gl.bindVertexArray(null);
  return id;
}
