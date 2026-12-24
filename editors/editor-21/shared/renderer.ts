// The compositor. Runs unchanged on a browser canvas and on headless-gl in the export worker.

import type { FrameDescription, Layer, MediaLayer, ShapeLayer, TextLayer, TextSpec, TransitionLayer } from './evaluate.ts';
import { findLook } from './looks.ts';
import { parseColor, type RGBA } from './color.ts';
import type { TransitionType } from './model.ts';
import * as S from './shaders.ts';

export interface SourceTexture {
  texture: WebGLTexture;
  width: number;
  height: number;
}
export type SourceProvider = (layer: MediaLayer) => SourceTexture | null;

export interface TextBitmap {
  /** Identifies the pixels; the same key means the same picture. */
  key: string;
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
  /** The point of the bitmap that goes on the title's x/y. */
  ax: number;
  ay: number;
}
export interface TextState {
  revealChars?: number;
  revealWords?: number;
  highlightWord?: number;
}
export interface TextRasterizer {
  /** Returns null while fonts are still loading. */
  rasterize(spec: TextSpec, canvasW: number, scale: number, state: TextState): TextBitmap | null;
}

type Uniforms = Map<string, WebGLUniformLocation | null>;
interface Program {
  p: WebGLProgram;
  u: Uniforms;
}
interface Target {
  fbo: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
  used: number;
  busy: boolean;
}

const TRANSITIONS: TransitionType[] = [
  'dissolve', 'dip-black', 'dip-white', 'flash', 'wipe-left', 'wipe-right', 'wipe-up', 'wipe-down',
  'slide-left', 'slide-right', 'slide-up', 'slide-down', 'zoom-in', 'zoom-out', 'circle', 'blur', 'spin', 'glitch',
];
const EFFECTS: Record<string, number> = { glitch: 1, 'rgb-split': 2, vhs: 3, pixelate: 4, mirror: 5 };

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private text: TextRasterizer;
  private programs = new Map<string, Program>();
  private targets: Target[] = [];
  private textTextures = new Map<string, { texture: WebGLTexture; used: number }>();
  private vao: WebGLVertexArrayObject;
  private scene: Target | null = null;
  private tick = 0;
  private frameNumber = 0;
  outWidth = 0;
  outHeight = 0;
  private projectW = 0;
  private projectH = 0;

  constructor(gl: WebGL2RenderingContext, text: TextRasterizer) {
    this.gl = gl;
    this.text = text;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DITHER);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  /** outW x outH is what is rendered; projectW x projectH is the coordinate system of the layers. */
  resize(outW: number, outH: number, projectW: number, projectH: number): void {
    this.projectW = projectW;
    this.projectH = projectH;
    if (outW === this.outWidth && outH === this.outHeight && this.scene) return;
    this.outWidth = outW;
    this.outHeight = outH;
    for (const t of this.targets) this.destroyTarget(t);
    this.targets = [];
    this.scene = this.createTarget(outW, outH);
    this.scene.busy = true;
  }

  get sceneFramebuffer(): WebGLFramebuffer {
    return this.scene!.fbo;
  }

  get sceneTexture(): WebGLTexture {
    return this.scene!.texture;
  }

  // ---- textures -----------------------------------------------------------

  createTexture(): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Upload a video frame, image bitmap or raw RGBA pixels (stored premultiplied). */
  upload(
    texture: WebGLTexture,
    source: TexImageSource | { width: number; height: number; data: Uint8Array | Uint8ClampedArray },
    mipmap = false,
  ): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const raw = source as { width: number; height: number; data?: Uint8Array | Uint8ClampedArray };
    if (raw.data) {
      const data = raw.data instanceof Uint8Array ? raw.data : new Uint8Array(raw.data.buffer, raw.data.byteOffset, raw.data.byteLength);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, raw.width, raw.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    }
    if (mipmap) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
  }

  private createTarget(width: number, height: number): Target {
    const gl = this.gl;
    const texture = this.createTexture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const t: Target = { fbo, texture, width, height, used: this.tick, busy: false };
    this.targets.push(t);
    return t;
  }

  private destroyTarget(t: Target): void {
    this.gl.deleteFramebuffer(t.fbo);
    this.gl.deleteTexture(t.texture);
  }

  private acquire(width: number, height: number): Target {
    width = Math.max(1, Math.round(width));
    height = Math.max(1, Math.round(height));
    let t = this.targets.find((x) => !x.busy && x.width === width && x.height === height);
    if (!t) t = this.createTarget(width, height);
    t.busy = true;
    t.used = this.tick;
    return t;
  }

  private release(t: Target): void {
    t.busy = false;
  }

  private program(name: string, vs: string, fs: string): Program {
    let prog = this.programs.get(name);
    if (!prog) {
      const gl = this.gl;
      const compile = (type: number, src: string) => {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          throw new Error(`Shader ${name}: ${gl.getShaderInfoLog(s)}`);
        }
        return s;
      };
      const p = gl.createProgram()!;
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Link ${name}: ${gl.getProgramInfoLog(p)}`);
      prog = { p, u: new Map() };
      this.programs.set(name, prog);
    }
    this.gl.useProgram(prog.p);
    return prog;
  }

  private loc(prog: Program, name: string): WebGLUniformLocation | null {
    let l = prog.u.get(name);
    if (l === undefined) {
      l = this.gl.getUniformLocation(prog.p, name);
      prog.u.set(name, l);
    }
    return l;
  }
  private f(prog: Program, name: string, ...v: number[]): void {
    const gl = this.gl;
    const l = this.loc(prog, name);
    if (l === null) return;
    if (v.length === 1) gl.uniform1f(l, v[0]!);
    else if (v.length === 2) gl.uniform2f(l, v[0]!, v[1]!);
    else if (v.length === 3) gl.uniform3f(l, v[0]!, v[1]!, v[2]!);
    else gl.uniform4f(l, v[0]!, v[1]!, v[2]!, v[3]!);
  }
  private i(prog: Program, name: string, v: number): void {
    const l = this.loc(prog, name);
    if (l !== null) this.gl.uniform1i(l, v);
  }

  private bind(unit: number, texture: WebGLTexture): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.activeTexture(gl.TEXTURE0);
  }

  private into(t: Target): void {
    const gl = this.gl;
    // Targets are reused. A texture left bound from an earlier draw could be the one we are about
    // to draw into, which GL refuses ("feedback loop") by not drawing at all.
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, t.width, t.height);
  }

  private quad(prog: Program, cx: number, cy: number, w: number, h: number, rotation: number, pad = 0, canvasW = this.projectW, canvasH = this.projectH): void {
    this.f(prog, 'u_canvas', canvasW, canvasH);
    this.f(prog, 'u_center', cx, cy);
    this.f(prog, 'u_size', w, h);
    this.f(prog, 'u_rotation', rotation);
    this.f(prog, 'u_pad', pad);
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4);
  }

  private blendMode(mode: MediaLayer['blend']): void {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    if (mode === 'add') gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    else if (mode === 'screen') gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ZERO, gl.ONE);
    else if (mode === 'multiply') gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    else gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  private drawFull(target: Target, texture: WebGLTexture, mul = 1): void {
    const gl = this.gl;
    this.into(target);
    gl.disable(gl.BLEND);
    const prog = this.program('copy', S.FULL_VS, S.COPY_FS);
    this.bind(0, texture);
    this.i(prog, 'u_tex', 0);
    this.f(prog, 'u_flipY', 0);
    this.f(prog, 'u_mul', mul);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private blit(from: Target, to: Target): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fbo);
    gl.blitFramebuffer(0, 0, from.width, from.height, 0, 0, to.width, to.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
  }

  /** Gaussian blur of a target; the caller releases the result. */
  private blur(src: Target, radius: number): Target {
    const gl = this.gl;
    let factor = 1;
    let cur = src;
    let owned: Target | null = null;
    while (radius / factor > 12 && Math.min(cur.width, cur.height) > 8) {
      const next = this.acquire(cur.width / 2, cur.height / 2);
      this.blit(cur, next);
      if (owned) this.release(owned);
      cur = owned = next;
      factor *= 2;
    }
    const sigma = Math.max(0.5, radius / factor / 2);
    const h = this.acquire(cur.width, cur.height);
    const v = this.acquire(cur.width, cur.height);
    gl.disable(gl.BLEND);
    const prog = this.program('blur', S.FULL_VS, S.BLUR_FS);
    this.i(prog, 'u_tex', 0);
    this.f(prog, 'u_sigma', sigma);
    this.into(h);
    this.bind(0, cur.texture);
    this.f(prog, 'u_dir', 1 / cur.width, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.into(v);
    this.bind(0, h.texture);
    this.f(prog, 'u_dir', 0, 1 / cur.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.release(h);
    if (owned) this.release(owned);
    return v;
  }

  // ---- layers -------------------------------------------------------------

  render(frame: FrameDescription, sources: SourceProvider, frameNumber: number): void {
    const gl = this.gl;
    this.tick++;
    this.frameNumber = frameNumber;
    gl.bindVertexArray(this.vao);
    const scene = this.scene!;
    this.into(scene);
    gl.disable(gl.BLEND);
    gl.clearColor(frame.background[0], frame.background[1], frame.background[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const layer of frame.layers) this.draw(layer, scene, sources, frame.background);
    this.collect();
  }

  private collect(): void {
    this.targets = this.targets.filter((t) => {
      if (t === this.scene || t.busy || this.tick - t.used < 90) return true;
      this.destroyTarget(t);
      return false;
    });
    if (this.textTextures.size > 40) {
      for (const [key, v] of this.textTextures) {
        if (this.tick - v.used > 4) {
          this.gl.deleteTexture(v.texture);
          this.textTextures.delete(key);
        }
      }
    }
  }

  private draw(layer: Layer, target: Target, sources: SourceProvider, background: RGBA): void {
    if (layer.kind === 'media') this.drawMedia(layer, target, sources);
    else if (layer.kind === 'text') this.drawText(layer, target);
    else if (layer.kind === 'shape') this.drawShape(layer, target);
    else this.drawTransition(layer, target, sources, background);
  }

  private drawTransition(layer: TransitionLayer, target: Target, sources: SourceProvider, background: RGBA): void {
    const gl = this.gl;
    const side = (m: MediaLayer | null) => {
      const t = this.acquire(target.width, target.height);
      this.into(t);
      gl.disable(gl.BLEND);
      gl.clearColor(background[0], background[1], background[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (m) this.drawMedia(m, t, sources);
      return t;
    };
    const a = side(layer.from);
    const b = side(layer.to);
    this.into(target);
    gl.disable(gl.BLEND);
    const prog = this.program('transition', S.FULL_VS, S.TRANSITION_FS);
    this.bind(0, a.texture);
    this.bind(1, b.texture);
    this.i(prog, 'u_from', 0);
    this.i(prog, 'u_to', 1);
    this.i(prog, 'u_type', Math.max(0, TRANSITIONS.indexOf(layer.type)));
    this.f(prog, 'u_p', layer.progress);
    this.f(prog, 'u_aspect', this.projectW / this.projectH);
    this.f(prog, 'u_seed', this.frameNumber % 101);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.release(a);
    this.release(b);
  }

  private drawMedia(layer: MediaLayer, target: Target, sources: SourceProvider): void {
    const source = sources(layer);
    if (!source) return;
    const gl = this.gl;
    const k = this.outWidth / this.projectW;
    const W = this.projectW;
    const H = this.projectH;

    if (layer.backdrop?.type === 'color') {
      this.into(target);
      this.blendMode('normal');
      const c = layer.backdrop.color;
      this.fillRect(W / 2, H / 2, W, H, [c[0] * layer.dim, c[1] * layer.dim, c[2] * layer.dim, c[3]]);
    } else if (layer.backdrop?.type === 'blur') {
      this.drawBlurBackdrop(layer, source, target);
    }

    let texture = source.texture;
    let uv = layer.uv;
    let blurred: Target | null = null;
    const blurAmount = layer.color?.blur ?? 0;
    if (blurAmount > 0) {
      const scale = Math.min(1, 1280 / Math.max(layer.w * k, layer.h * k));
      const tw = layer.w * k * scale;
      const th = layer.h * k * scale;
      const region = this.acquire(tw, th);
      this.into(region);
      gl.disable(gl.BLEND);
      const prog = this.program('layer', S.QUAD_VS, S.LAYER_FS);
      this.resetLayerUniforms(prog, region.width, region.height);
      this.bind(0, source.texture);
      this.f(prog, 'u_uvRect', ...uv);
      this.f(prog, 'u_px', 1);
      this.quad(prog, region.width / 2, region.height / 2, region.width, region.height, 0, 0, region.width, region.height);
      blurred = this.blur(region, blurAmount * 0.045 * this.outHeight * scale);
      this.release(region);
      texture = blurred.texture;
      uv = [0, 0, 1, 1];
    }

    if (layer.shadow > 0) {
      this.into(target);
      this.blendMode('normal');
      const prog = this.program('shadow', S.QUAD_VS, S.SHADOW_FS);
      const blurPx = H * 0.03;
      this.f(prog, 'u_radius', layer.cornerRadius);
      this.f(prog, 'u_blur', blurPx);
      this.f(prog, 'u_opacity', layer.shadow * 0.75 * layer.opacity);
      this.i(prog, 'u_mask', layer.mask?.ellipse ? 2 : 0);
      this.quad(prog, layer.cx, layer.cy + H * 0.012, layer.w, layer.h, layer.rotation, blurPx);
    }

    let backdrop: Target | null = null;
    if (layer.blend === 'overlay') {
      backdrop = this.acquire(target.width, target.height);
      this.blit(target, backdrop);
    }

    this.into(target);
    this.blendMode(layer.blend);
    const prog = this.program('layer', S.QUAD_VS, S.LAYER_FS);
    this.resetLayerUniforms(prog, this.outWidth, this.outHeight);
    this.bind(0, texture);
    if (backdrop) {
      this.bind(1, backdrop.texture);
      this.i(prog, 'u_overlayBlend', 1);
    }
    this.f(prog, 'u_uvRect', ...uv);
    this.f(prog, 'u_px', k);
    this.f(prog, 'u_radius', Math.min(layer.cornerRadius, Math.min(layer.w, layer.h) / 2));
    if (layer.border) {
      this.f(prog, 'u_border', layer.border.width);
      this.f(prog, 'u_borderColor', ...layer.border.color);
    }
    this.f(prog, 'u_opacity', layer.opacity);
    this.f(prog, 'u_dim', layer.dim);
    this.f(prog, 'u_flip', layer.flipH ? 1 : 0, layer.flipV ? 1 : 0);
    if (layer.mask) {
      this.i(prog, 'u_mask', layer.mask.ellipse ? 2 : 1);
      this.f(prog, 'u_feather', layer.mask.feather);
    }
    const c = layer.color;
    if (c) {
      const sharpen = c.sharpen ?? 0;
      this.f(prog, 'u_sharpen', sharpen);
      this.i(prog, 'u_adjust', 1);
      for (const name of ['exposure', 'contrast', 'highlights', 'shadows', 'saturation', 'vibrance', 'temperature', 'tint', 'hue', 'fade', 'vignette', 'grain'] as const) {
        this.f(prog, `u_${name}`, c[name] ?? 0);
      }
      this.f(prog, 'u_seed', (this.frameNumber % 97) * 1.37);
    }
    const look = findLook(layer.look?.id);
    if (look && layer.look) {
      this.f(prog, 'u_lookAmount', layer.look.amount);
      const m = look.matrix;
      const l = this.loc(prog, 'u_lookMatrix');
      // GLSL matrices are column major.
      if (l) gl.uniformMatrix3fv(l, false, [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
      this.f(prog, 'u_lookOffset', ...look.offset);
      this.f(prog, 'u_lookShadows', ...look.shadows);
      this.f(prog, 'u_lookHighlights', ...look.highlights);
      this.f(prog, 'u_lookSat', look.saturation);
      this.f(prog, 'u_lookContrast', look.contrast);
      this.f(prog, 'u_lookLift', look.lift);
    }
    if (layer.chroma) {
      const key = parseColor(layer.chroma.color, [0, 1, 0, 1]);
      this.i(prog, 'u_chroma', 1);
      this.f(prog, 'u_key', key[0], key[1], key[2]);
      this.f(prog, 'u_similarity', layer.chroma.similarity * 0.5);
      this.f(prog, 'u_smoothness', layer.chroma.smoothness * 0.3);
      this.f(prog, 'u_spill', layer.chroma.spill * 0.3);
    }
    if (layer.effect && EFFECTS[layer.effect.type]) {
      this.i(prog, 'u_effect', EFFECTS[layer.effect.type]!);
      this.f(prog, 'u_amount', layer.effect.amount);
      this.f(prog, 'u_time', layer.effect.time);
    }
    this.quad(prog, layer.cx, layer.cy, layer.w, layer.h, layer.rotation, 1 / k);
    if (backdrop) this.release(backdrop);
    if (blurred) this.release(blurred);
  }

  private resetLayerUniforms(prog: Program, viewportW: number, viewportH: number): void {
    this.i(prog, 'u_tex', 0);
    this.i(prog, 'u_backdrop', 1);
    this.f(prog, 'u_viewport', viewportW, viewportH);
    this.f(prog, 'u_radius', 0);
    this.f(prog, 'u_border', 0);
    this.f(prog, 'u_borderColor', 0, 0, 0, 0);
    this.f(prog, 'u_opacity', 1);
    this.f(prog, 'u_dim', 1);
    this.f(prog, 'u_flip', 0, 0);
    this.i(prog, 'u_mask', 0);
    this.f(prog, 'u_feather', 0);
    this.i(prog, 'u_overlayBlend', 0);
    this.i(prog, 'u_adjust', 0);
    this.f(prog, 'u_vignette', 0);
    this.f(prog, 'u_grain', 0);
    this.f(prog, 'u_sharpen', 0);
    this.f(prog, 'u_seed', 0);
    this.f(prog, 'u_lookAmount', 0);
    this.i(prog, 'u_chroma', 0);
    this.i(prog, 'u_effect', 0);
    this.f(prog, 'u_amount', 0);
    this.f(prog, 'u_time', 0);
  }

  private drawBlurBackdrop(layer: MediaLayer, source: SourceTexture, target: Target): void {
    const gl = this.gl;
    const small = this.acquire(this.outWidth / 4, this.outHeight / 4);
    this.into(small);
    gl.disable(gl.BLEND);
    const prog = this.program('layer', S.QUAD_VS, S.LAYER_FS);
    this.resetLayerUniforms(prog, small.width, small.height);
    this.bind(0, source.texture);
    this.f(prog, 'u_uvRect', 0, 0, 1, 1);
    this.f(prog, 'u_px', 1);
    const s = Math.max(small.width / source.width, small.height / source.height) * 1.08;
    this.quad(prog, small.width / 2, small.height / 2, source.width * s, source.height * s, 0, 0, small.width, small.height);
    const blurred = this.blur(small, this.outHeight * 0.012);
    this.release(small);
    this.drawFull(target, blurred.texture, 0.6 * layer.dim);
    this.release(blurred);
  }

  private fillRect(cx: number, cy: number, w: number, h: number, color: RGBA, opacity = 1): void {
    const prog = this.program('shape', S.QUAD_VS, S.SHAPE_FS);
    this.f(prog, 'u_px', this.outWidth / this.projectW);
    this.i(prog, 'u_type', 0);
    this.i(prog, 'u_filled', 1);
    this.f(prog, 'u_stroke', 0);
    this.f(prog, 'u_radius', 0);
    this.f(prog, 'u_color', ...color);
    this.f(prog, 'u_opacity', opacity);
    this.f(prog, 'u_progress', 1);
    this.quad(prog, cx, cy, w, h, 0);
  }

  private drawShape(layer: ShapeLayer, target: Target): void {
    const gl = this.gl;
    const k = this.outWidth / this.projectW;
    if (layer.opacity <= 0) return;
    if (layer.type === 'blur' || layer.type === 'pixelate') {
      const copy = this.acquire(target.width, target.height);
      this.blit(target, copy);
      const pixelate = layer.type === 'pixelate';
      const tex = pixelate ? copy : this.blur(copy, this.outHeight * (0.008 + layer.strength * 0.05));
      this.into(target);
      this.blendMode('normal');
      const prog = this.program('region', S.QUAD_VS, S.REGION_FS);
      this.bind(0, tex.texture);
      this.i(prog, 'u_tex', 0);
      this.f(prog, 'u_viewport', this.outWidth, this.outHeight);
      this.f(prog, 'u_px', k);
      this.f(prog, 'u_opacity', layer.opacity);
      this.f(prog, 'u_radius', layer.radius);
      this.i(prog, 'u_ellipse', layer.ellipse ? 1 : 0);
      this.i(prog, 'u_pixelate', pixelate ? 1 : 0);
      this.f(prog, 'u_block', Math.max(2, Math.round(this.outHeight * (0.008 + layer.strength * 0.06))));
      this.quad(prog, layer.cx, layer.cy, layer.w, layer.h, layer.rotation, 1 / k);
      if (tex !== copy) this.release(tex);
      this.release(copy);
      return;
    }
    this.into(target);
    this.blendMode('normal');
    const prog = this.program('shape', S.QUAD_VS, S.SHAPE_FS);
    const types: Record<string, number> = { rect: 0, ellipse: 1, arrow: 2, line: 3, progress: 4, spotlight: 5 };
    this.f(prog, 'u_px', k);
    this.i(prog, 'u_type', types[layer.type] ?? 0);
    this.i(prog, 'u_filled', layer.filled ? 1 : 0);
    this.f(prog, 'u_stroke', layer.stroke);
    this.f(prog, 'u_radius', layer.radius);
    this.f(prog, 'u_color', ...layer.color);
    this.f(prog, 'u_opacity', layer.opacity);
    this.f(prog, 'u_progress', layer.progress);
    this.f(prog, 'u_strength', layer.strength);
    this.i(prog, 'u_ellipse', layer.ellipse ? 1 : 0);
    const pad = layer.type === 'spotlight' ? this.projectW + this.projectH : layer.stroke * 2.5 + 2 / k;
    this.quad(prog, layer.cx, layer.cy, layer.w, layer.h, layer.rotation, pad);
  }

  private drawText(layer: TextLayer, target: Target): void {
    if (layer.opacity <= 0 || layer.scale <= 0) return;
    const gl = this.gl;
    const k = this.outWidth / this.projectW;
    const bitmap = this.text.rasterize(layer.spec, layer.canvasW, k, {
      revealChars: layer.revealChars,
      revealWords: layer.revealWords,
      highlightWord: layer.highlightWord,
    });
    if (!bitmap) return;
    let entry = this.textTextures.get(bitmap.key);
    if (!entry) {
      entry = { texture: this.createTexture(), used: this.tick };
      this.upload(entry.texture, bitmap);
      this.textTextures.set(bitmap.key, entry);
    }
    entry.used = this.tick;

    const s = layer.scale;
    const dx = ((bitmap.width / 2 - bitmap.ax) / k) * s;
    const dy = ((bitmap.height / 2 - bitmap.ay) / k) * s;
    const cos = Math.cos(layer.rotation);
    const sin = Math.sin(layer.rotation);
    let cx = layer.cx + dx * cos - dy * sin;
    let cy = layer.cy + dx * sin + dy * cos;
    const w = (bitmap.width / k) * s;
    const h = (bitmap.height / k) * s;
    if (layer.rotation === 0 && s === 1) {
      // Sit on whole output pixels so letters stay sharp.
      cx = (Math.round(cx * k - bitmap.width / 2) + bitmap.width / 2) / k;
      cy = (Math.round(cy * k - bitmap.height / 2) + bitmap.height / 2) / k;
    }

    let texture = entry.texture;
    let soft: Target | null = null;
    let quadW = w;
    let quadH = h;
    if (layer.blur && layer.blur > 0.5) {
      const r = Math.ceil(layer.blur * k);
      const temp = this.acquire(bitmap.width + r * 2, bitmap.height + r * 2);
      this.into(temp);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const p = this.program('sprite', S.QUAD_VS, S.SPRITE_FS);
      this.bind(0, entry.texture);
      this.i(p, 'u_tex', 0);
      this.f(p, 'u_opacity', 1);
      this.f(p, 'u_wipe', 1);
      this.quad(p, temp.width / 2, temp.height / 2, bitmap.width, bitmap.height, 0, 0, temp.width, temp.height);
      soft = this.blur(temp, r);
      this.release(temp);
      texture = soft.texture;
      quadW = ((bitmap.width + r * 2) / k) * s;
      quadH = ((bitmap.height + r * 2) / k) * s;
    }

    this.into(target);
    this.blendMode('normal');
    const prog = this.program('sprite', S.QUAD_VS, S.SPRITE_FS);
    this.bind(0, texture);
    this.i(prog, 'u_tex', 0);
    this.f(prog, 'u_opacity', layer.opacity);
    this.f(prog, 'u_wipe', layer.wipe ?? 1);
    this.quad(prog, cx, cy, quadW, quadH, layer.rotation);
    if (soft) this.release(soft);
  }

  /** Draw the finished frame onto the canvas (which counts rows from the bottom). */
  present(width: number, height: number): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    const prog = this.program('copy', S.FULL_VS, S.COPY_FS);
    this.bind(0, this.scene!.texture);
    this.i(prog, 'u_tex', 0);
    this.f(prog, 'u_flipY', 1);
    this.f(prog, 'u_mul', 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose(): void {
    for (const t of this.targets) this.destroyTarget(t);
    this.targets = [];
    for (const v of this.textTextures.values()) this.gl.deleteTexture(v.texture);
    this.textTextures.clear();
    for (const p of this.programs.values()) this.gl.deleteProgram(p.p);
    this.programs.clear();
    this.scene = null;
  }
}
