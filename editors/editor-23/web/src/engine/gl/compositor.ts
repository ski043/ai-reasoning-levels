// The preview compositor: executes a FramePlan with WebGL2, following the specification at
// the top of shared/plan.ts exactly like the server's CPU compositor does.
import type { FramePlan, Group, Layer, MediaLayer } from '../../../../shared/plan.ts';
import { parseHex } from '../../../../shared/plan.ts';
import { buildLut, gradeKey, LUT_SIZE } from '../../../../shared/color.ts';
import type { GradeParams } from '../../../../shared/color.ts';
import type { Ctx, Raster } from '../../../../shared/raster.ts';
import {
  BLEND_INDEX, blurPlan, easeInOutCubic, isMasked, layerBox, reducedSize, rotationBasis, shadowSoftness, sourceMap,
  TRANSITION_INDEX, whipBox,
} from './geometry.ts';
import type { Box } from './geometry.ts';
import { BOX, GAUSS, HALVE, LAYER, PRESENT, SHADOW, SOLID, TRANSITION, VERTEX } from './shaders.ts';

export interface FrameSourceProvider {
  /**
   * Picture for a media layer: decoded video frame, image bitmap, image or video element;
   * null if not ready (the previous picture of that item stays). ImageBitmaps must be
   * premultiplied, which is the default of createImageBitmap.
   */
  get(layer: MediaLayer): { source: TexImageSource; width: number; height: number; stamp: string; alpha?: boolean } | null;
}

interface Region { x: number; y: number; w: number; h: number }
const FULL: Region = { x: 0, y: 0, w: 1, h: 1 };

interface Picture {
  tex: WebGLTexture;
  width: number;
  height: number;
  region: Region;
  opaque: boolean;
  /** changes with the pixels */
  version: number;
}

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
  used: number;
}

interface Slot {
  tex: WebGLTexture;
  stamp: string;
  width: number;
  height: number;
  version: number;
  used: number;
  /** a video that is transparent in places */
  alpha: boolean;
}

interface Program {
  program: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation | null>;
}

/** what one layer needs besides its picture */
interface Draw {
  src: { x: number; y: number; w: number; h: number };
  cx: number; cy: number; w: number; h: number; rotation: number;
  opacity: number; blend: string; reveal: number; flipH: boolean; flipV: boolean;
  media: MediaLayer | null;
}

const RASTER_BYTES = 256 * 1024 * 1024;

function sourceSize(source: any): [number, number] {
  if (typeof source.videoWidth === 'number') return [source.videoWidth, source.videoHeight];
  if (typeof source.displayWidth === 'number') return [source.displayWidth, source.displayHeight];
  if (typeof source.naturalWidth === 'number') return [source.naturalWidth, source.naturalHeight];
  return [source.width ?? 0, source.height ?? 0];
}

export class GlCompositor {
  private canvas: HTMLCanvasElement | OffscreenCanvas;
  private gl: WebGL2RenderingContext;
  private lost = false;
  private disposed = false;
  private tick = 0;
  private version = 0;
  private programs = new Map<string, Program>();
  private targets = new Map<string, Target>();
  private media = new Map<string, Slot>();
  private rasters = new Map<string, Picture>();
  private rasterBytes = 0;
  private luts = new Map<string, WebGLTexture>();
  private blurs = new Map<string, { picture: Picture; target: Target; used: number }>();
  private vao: WebGLVertexArrayObject | null = null;
  private last: { plan: FramePlan; sources: FrameSourceProvider } | null = null;
  private onLost: (e: Event) => void;
  private onRestored: () => void;
  private onFonts: () => void;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('This browser cannot show the preview: WebGL 2 is not available.');
    this.gl = gl;
    this.onLost = (e) => {
      e.preventDefault();
      this.lost = true;
    };
    this.onRestored = () => {
      this.forget();
      this.setup();
      this.lost = false;
      this.redraw();
    };
    // text drawn before its font arrived has to be drawn again
    this.onFonts = () => {
      if (this.lost || this.disposed) return;
      this.dropRasters();
      this.redraw();
    };
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    (globalThis as any).document?.fonts?.addEventListener('loadingdone', this.onFonts);
    this.setup();
  }

  /** resizes the canvas to plan.width x plan.height and draws the whole plan */
  render(plan: FramePlan, sources: FrameSourceProvider): void {
    if (this.disposed) return;
    this.last = { plan, sources };
    const gl = this.gl;
    if (this.lost || gl.isContextLost()) return;
    const { width: W, height: H } = plan;
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    this.tick++;
    gl.bindVertexArray(this.vao);
    const out = this.target('frame', W, H);
    const tr = plan.transition;
    if (!tr) this.group(plan.base, sources, out, plan.frame);
    else {
      const a = this.target('from', W, H);
      const b = this.target('to', W, H);
      this.group(tr.from, sources, a, plan.frame);
      this.group(tr.to, sources, b, plan.frame);
      this.transition(tr.type, tr.progress, a, b, out);
    }
    for (const layer of plan.layers) this.layer(layer, sources, out, plan.frame);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    const present = this.use('present', PRESENT);
    this.bind(0, out.tex);
    gl.uniform1i(this.u(present, 'uSrc'), 0);
    this.quad(present, { x0: 0, y0: 0, x1: W, y1: H }, W, H);
    this.evict();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    (globalThis as any).document?.fonts?.removeEventListener('loadingdone', this.onFonts);
    const gl = this.gl;
    for (const p of this.programs.values()) gl.deleteProgram(p.program);
    for (const t of this.targets.values()) this.deleteTarget(t);
    for (const b of this.blurs.values()) this.deleteTarget(b.target);
    for (const s of this.media.values()) gl.deleteTexture(s.tex);
    for (const r of this.rasters.values()) gl.deleteTexture(r.tex);
    for (const t of this.luts.values()) gl.deleteTexture(t);
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.forget();
    this.last = null;
  }

  // ---------------------------------------------------------------- resources

  private setup(): void {
    const gl = this.gl;
    gl.disable(gl.DITHER);
    gl.disable(gl.DEPTH_TEST);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // no colour management on upload: the values ffmpeg decodes are the values shown
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    this.vao = gl.createVertexArray();
  }

  private forget(): void {
    this.programs.clear();
    this.targets.clear();
    this.media.clear();
    this.rasters.clear();
    this.rasterBytes = 0;
    this.luts.clear();
    this.blurs.clear();
    this.vao = null;
  }

  private redraw(): void {
    if (!this.last) return;
    try {
      this.render(this.last.plan, this.last.sources);
    } catch {
      /* the pictures of the last frame may be gone; the next render draws again */
    }
  }

  private dropRasters(): void {
    for (const r of this.rasters.values()) this.gl.deleteTexture(r.tex);
    this.rasters.clear();
    this.rasterBytes = 0;
    for (const [key, b] of this.blurs) {
      if (!key.startsWith('r:')) continue;
      this.deleteTarget(b.target);
      this.blurs.delete(key);
    }
  }

  private use(name: string, fragment: string): Program {
    const gl = this.gl;
    let p = this.programs.get(name);
    if (!p) {
      const compile = (type: number, source: string) => {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
          throw new Error(`Shader ${name}: ${gl.getShaderInfoLog(shader)}`);
        }
        return shader;
      };
      const program = gl.createProgram()!;
      const vs = compile(gl.VERTEX_SHADER, VERTEX);
      const fs = compile(gl.FRAGMENT_SHADER, fragment);
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
        throw new Error(`Program ${name}: ${gl.getProgramInfoLog(program)}`);
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      p = { program, uniforms: new Map() };
      this.programs.set(name, p);
    }
    gl.useProgram(p.program);
    return p;
  }

  private u(p: Program, name: string): WebGLUniformLocation | null {
    let loc = p.uniforms.get(name);
    if (loc === undefined) {
      loc = this.gl.getUniformLocation(p.program, name);
      p.uniforms.set(name, loc);
    }
    return loc;
  }

  private bind(unit: number, tex: WebGLTexture, type?: number): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(type ?? gl.TEXTURE_2D, tex);
  }

  private quad(p: Program, box: Box, W: number, H: number): void {
    const gl = this.gl;
    gl.uniform4f(this.u(p, 'uBox'), box.x0, box.y0, box.x1, box.y1);
    gl.uniform2f(this.u(p, 'uTarget'), W, H);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private texture(type: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(type, tex);
    gl.texParameteri(type, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(type, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(type, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(type, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private createTarget(w: number, h: number): Target {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE3);
    const tex = this.texture(gl.TEXTURE_2D);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return { tex, fbo, w, h, used: this.tick };
  }

  private deleteTarget(t: Target): void {
    this.gl.deleteTexture(t.tex);
    this.gl.deleteFramebuffer(t.fbo);
  }

  /** a reusable render target; the same name and size give the same one */
  private target(name: string, w: number, h: number): Target {
    const key = `${name}:${w}x${h}`;
    let t = this.targets.get(key);
    if (!t) {
      t = this.createTarget(w, h);
      this.targets.set(key, t);
    }
    t.used = this.tick;
    return t;
  }

  private begin(t: Target): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, t.fbo);
    this.gl.viewport(0, 0, t.w, t.h);
  }

  private evict(): void {
    const gl = this.gl;
    for (const [key, s] of this.media) {
      if (this.tick - s.used <= 90) continue;
      gl.deleteTexture(s.tex);
      this.media.delete(key);
    }
    for (const [key, b] of this.blurs) {
      if (this.tick - b.used <= 3) continue;
      this.deleteTarget(b.target);
      this.blurs.delete(key);
    }
    for (const [key, t] of this.targets) {
      if (this.tick - t.used <= 90) continue;
      this.deleteTarget(t);
      this.targets.delete(key);
    }
  }

  // ---------------------------------------------------------------- pictures

  private mediaPicture(layer: MediaLayer, sources: FrameSourceProvider): Picture | null {
    const gl = this.gl;
    const key = `${layer.mediaId}|${layer.itemId}`;
    let slot = this.media.get(key);
    const next = sources.get(layer);
    if (next) {
      const [w, h] = sourceSize(next.source);
      if (w > 0 && h > 0 && (!slot || slot.stamp !== next.stamp || slot.width !== w || slot.height !== h)) {
        const tex = slot?.tex ?? (gl.activeTexture(gl.TEXTURE3), this.texture(gl.TEXTURE_2D));
        this.bind(3, tex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, next.source);
          slot = { tex, stamp: next.stamp, width: w, height: h, version: ++this.version, used: this.tick, alpha: !!next.alpha };
          this.media.set(key, slot);
        } catch {
          // a frame that was closed or is not decoded yet: keep what we had
          if (!slot) gl.deleteTexture(tex);
        }
      }
    }
    if (!slot) return null;
    slot.used = this.tick;
    return { tex: slot.tex, width: slot.width, height: slot.height, region: FULL, opaque: layer.mediaType === 'video' && !slot.alpha, version: slot.version };
  }

  private rasterPicture(raster: Raster): Picture {
    const gl = this.gl;
    const known = this.rasters.get(raster.key);
    if (known) {
      this.rasters.delete(raster.key);
      this.rasters.set(raster.key, known);
      return known;
    }
    let canvas: HTMLCanvasElement | OffscreenCanvas;
    if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(raster.width, raster.height);
    else {
      canvas = document.createElement('canvas');
      canvas.width = raster.width;
      canvas.height = raster.height;
    }
    // software rasterisation matches the server's text much better than the GPU path
    raster.draw(canvas.getContext('2d', { willReadFrequently: true }) as Ctx);
    gl.activeTexture(gl.TEXTURE3);
    const tex = this.texture(gl.TEXTURE_2D);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    const picture: Picture = { tex, width: raster.width, height: raster.height, region: FULL, opaque: false, version: ++this.version };
    this.rasters.set(raster.key, picture);
    this.rasterBytes += raster.width * raster.height * 4;
    for (const [key, old] of this.rasters) {
      if (this.rasterBytes <= RASTER_BYTES || key === raster.key) break;
      gl.deleteTexture(old.tex);
      this.rasters.delete(key);
      this.rasterBytes -= old.width * old.height * 4;
    }
    return picture;
  }

  private lut(grade: GradeParams): WebGLTexture {
    const gl = this.gl;
    const key = gradeKey(grade);
    let tex = this.luts.get(key);
    if (!tex) {
      gl.activeTexture(gl.TEXTURE3);
      tex = this.texture(gl.TEXTURE_3D);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB32F, LUT_SIZE, LUT_SIZE, LUT_SIZE, 0, gl.RGB, gl.FLOAT, buildLut(grade));
      this.luts.set(key, tex);
      if (this.luts.size > 64) {
        const [oldKey, old] = this.luts.entries().next().value!;
        gl.deleteTexture(old);
        this.luts.delete(oldKey);
      }
    }
    return tex;
  }

  /** `picture` blurred with `sigma` of its pixels (see blurPicture on the server) */
  private blur(picture: Picture, sigma: number, zero: boolean, key: string): Picture {
    const gl = this.gl;
    const plan = blurPlan(sigma, picture.width, picture.height);
    if (!plan) return picture;
    const id = `${key}:${picture.version}:${sigma.toFixed(2)}`;
    const cached = this.blurs.get(id);
    if (cached) {
      cached.used = this.tick;
      return cached.picture;
    }
    gl.disable(gl.BLEND);
    let tex = picture.tex;
    let w = picture.width;
    let h = picture.height;
    for (let i = 0; i < plan.levels; i++) {
      const t = this.target(`half${i}`, (w + 1) >> 1, (h + 1) >> 1);
      this.begin(t);
      const p = this.use('halve', HALVE);
      this.bind(0, tex);
      gl.uniform1i(this.u(p, 'uSrc'), 0);
      gl.uniform1i(this.u(p, 'uZero'), zero ? 1 : 0);
      gl.uniform1i(this.u(p, 'uOpaque'), picture.opaque && i === 0 ? 1 : 0);
      this.quad(p, { x0: 0, y0: 0, x1: t.w, y1: t.h }, t.w, t.h);
      tex = t.tex;
      w = t.w;
      h = t.h;
    }
    const mid = this.target('gauss', w, h);
    const out = this.createTarget(w, h);
    const p = this.use('gauss', GAUSS);
    gl.uniform1i(this.u(p, 'uSrc'), 0);
    gl.uniform1i(this.u(p, 'uRadius'), plan.radius);
    gl.uniform1fv(this.u(p, 'uWeights[0]'), plan.weights);
    gl.uniform1i(this.u(p, 'uZero'), zero ? 1 : 0);
    const passes: [WebGLTexture, Target, number, number, boolean][] = [
      [tex, mid, 1, 0, picture.opaque && plan.levels === 0],
      [mid.tex, out, 0, 1, false],
    ];
    for (const [from, to, dx, dy, opaque] of passes) {
      this.begin(to);
      this.bind(0, from);
      gl.uniform2i(this.u(p, 'uDir'), dx, dy);
      gl.uniform1i(this.u(p, 'uOpaque'), opaque ? 1 : 0);
      this.quad(p, { x0: 0, y0: 0, x1: w, y1: h }, w, h);
    }
    const f = 2 ** plan.levels;
    const result: Picture = {
      tex: out.tex,
      width: w,
      height: h,
      region: {
        x: picture.region.x,
        y: picture.region.y,
        w: (picture.region.w * reducedSize(picture.width, plan.levels) * f) / picture.width,
        h: (picture.region.h * reducedSize(picture.height, plan.levels) * f) / picture.height,
      },
      opaque: picture.opaque,
      version: ++this.version,
    };
    this.blurs.set(id, { picture: result, target: out, used: this.tick });
    return result;
  }

  // ---------------------------------------------------------------- drawing

  private group(g: Group, sources: FrameSourceProvider, t: Target, frame: number): void {
    const gl = this.gl;
    this.begin(t);
    const [r, gr, b] = parseHex(g.fill);
    gl.clearColor(Math.round(r * 255) / 255, Math.round(gr * 255) / 255, Math.round(b * 255) / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const layer of g.layers) this.layer(layer, sources, t, frame);
    if (g.dim < 1) {
      this.begin(t);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE);
      const p = this.use('solid', SOLID);
      const dim = Math.max(0, g.dim);
      gl.uniform4f(this.u(p, 'uColor'), dim, dim, dim, 1);
      this.quad(p, { x0: 0, y0: 0, x1: t.w, y1: t.h }, t.w, t.h);
    }
  }

  private layer(layer: Layer, sources: FrameSourceProvider, t: Target, frame: number): void {
    if (!(layer.opacity > 0) || !(layer.w > 0) || !(layer.h > 0)) return;
    if (layer.kind === 'media') {
      let picture = this.mediaPicture(layer, sources);
      if (!picture) return;
      if (layer.blur > 0) {
        const sigma = (layer.blur * layer.src.w * (picture.width / picture.region.w)) / layer.w;
        picture = this.blur(picture, sigma, false, `m:${layer.mediaId}|${layer.itemId}`);
      }
      this.draw(picture, { ...layer, media: layer }, t, frame);
    } else {
      let picture = this.rasterPicture(layer.raster);
      if (layer.blur > 0) picture = this.blur(picture, (layer.blur * layer.raster.width) / layer.w, true, `r:${layer.raster.key}`);
      this.draw(picture, { ...layer, src: FULL, media: null }, t, frame);
    }
  }

  private draw(picture: Picture, d: Draw, t: Target, frame: number): void {
    const gl = this.gl;
    const W = t.w, H = t.h;
    const basis = rotationBasis(d.rotation);
    const m = d.media;
    const radius = m ? Math.min(m.cornerRadius, d.w / 2, d.h / 2) : 0;

    if (m?.shadow) {
      const sh = m.shadow;
      const soft = shadowSoftness(sh.blur);
      const box = layerBox(d.cx + sh.dx, d.cy + sh.dy, d.w, d.h, basis, W, H, soft + 1);
      if (box.x1 > box.x0 && box.y1 > box.y0) {
        this.begin(t);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        const p = this.use('shadow', SHADOW);
        const [r, g, b] = parseHex(sh.color);
        gl.uniform2f(this.u(p, 'uCenter'), d.cx, d.cy);
        gl.uniform2f(this.u(p, 'uOffset'), sh.dx, sh.dy);
        gl.uniform2f(this.u(p, 'uRot'), basis.cos, basis.sin);
        gl.uniform2f(this.u(p, 'uSize'), d.w, d.h);
        gl.uniform1f(this.u(p, 'uRadius'), radius);
        gl.uniform1i(this.u(p, 'uEllipse'), m.ellipse ? 1 : 0);
        gl.uniform1f(this.u(p, 'uReveal'), d.reveal);
        gl.uniform1f(this.u(p, 'uSoft'), soft);
        gl.uniform1f(this.u(p, 'uStrength'), sh.opacity * d.opacity);
        gl.uniform3f(this.u(p, 'uColor'), Math.round(r * 255) / 255, Math.round(g * 255) / 255, Math.round(b * 255) / 255);
        this.quad(p, box, W, H);
      }
    }

    const box = layerBox(d.cx, d.cy, d.w, d.h, basis, W, H, 1);
    if (box.x1 <= box.x0 || box.y1 <= box.y0) return;
    const grade = m?.grade ? this.lut(m.grade) : null;
    const mode = BLEND_INDEX[d.blend] ?? 0;
    const under = this.target('under', W, H);
    this.begin(t);
    // unit 1 must never hold the target that is being drawn into
    this.bind(1, under.tex);
    if (mode !== 0) {
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, box.x0, box.y0, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
      gl.disable(gl.BLEND);
    } else {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    const p = this.use('layer', LAYER);
    this.bind(0, picture.tex);
    if (grade) this.bind(2, grade, gl.TEXTURE_3D);
    gl.uniform1i(this.u(p, 'uSrc'), 0);
    gl.uniform1i(this.u(p, 'uDst'), 1);
    gl.uniform1i(this.u(p, 'uLut'), 2);
    const map = sourceMap(d.src, picture.region, picture.width, picture.height);
    gl.uniform4f(this.u(p, 'uMapA'), map.ax, map.bx, map.ay, map.by);
    gl.uniform4f(this.u(p, 'uMapC'), map.minX, map.maxX, map.minY, map.maxY);
    gl.uniform2f(this.u(p, 'uCenter'), d.cx, d.cy);
    gl.uniform2f(this.u(p, 'uSize'), d.w, d.h);
    gl.uniform2f(this.u(p, 'uRot'), basis.cos, basis.sin);
    gl.uniform1i(this.u(p, 'uSkew'), basis.skew ? 1 : 0);
    gl.uniform1f(this.u(p, 'uReveal'), d.reveal);
    gl.uniform1i(this.u(p, 'uFlipH'), d.flipH ? 1 : 0);
    gl.uniform1i(this.u(p, 'uFlipV'), d.flipV ? 1 : 0);
    gl.uniform1i(this.u(p, 'uMirror'), m?.mirror ? 1 : 0);
    gl.uniform1f(this.u(p, 'uPixelate'), m?.pixelate ?? 0);
    gl.uniform1f(this.u(p, 'uGlitch'), m?.glitch ?? 0);
    gl.uniform1i(this.u(p, 'uFrame'), frame);
    gl.uniform1f(this.u(p, 'uShift'), m && m.chromatic > 0 ? m.chromatic / d.w : 0);
    gl.uniform1f(this.u(p, 'uSharpen'), (m?.sharpen ?? 0) * 0.8);
    gl.uniform1f(this.u(p, 'uSharpenStep'), m?.sharpenStep ?? 1);
    gl.uniform1i(this.u(p, 'uOpaque'), picture.opaque ? 1 : 0);
    const chroma = m?.chroma;
    gl.uniform1i(this.u(p, 'uChroma'), chroma ? 1 : 0);
    if (chroma) {
      gl.uniform3f(this.u(p, 'uKey'), chroma.r, chroma.g, chroma.b);
      gl.uniform3f(this.u(p, 'uKeyParams'), chroma.similarity, chroma.smoothness, chroma.spill);
    }
    gl.uniform1i(this.u(p, 'uGrade'), grade ? 1 : 0);
    gl.uniform1f(this.u(p, 'uVignette'), m?.vignette ?? 0);
    gl.uniform1f(this.u(p, 'uGrain'), m?.grain ?? 0);
    gl.uniform1i(this.u(p, 'uMasked'), m && isMasked(m) ? 1 : 0);
    gl.uniform1f(this.u(p, 'uRadius'), radius);
    gl.uniform1i(this.u(p, 'uEllipse'), m?.ellipse ? 1 : 0);
    gl.uniform1f(this.u(p, 'uFeather'), m?.feather ?? 0);
    gl.uniform1f(this.u(p, 'uBorder'), m?.border?.width ?? 0);
    if (m?.border) {
      const [r, g, b] = parseHex(m.border.color);
      gl.uniform3f(this.u(p, 'uBorderColor'), Math.round(r * 255) / 255, Math.round(g * 255) / 255, Math.round(b * 255) / 255);
    }
    gl.uniform1f(this.u(p, 'uOpacity'), d.opacity);
    gl.uniform1i(this.u(p, 'uBlend'), mode);
    this.quad(p, box, W, H);
  }

  private transition(type: string, progress: number, a: Target, b: Target, out: Target): void {
    const gl = this.gl;
    const W = out.w, H = out.h;
    const whip = type === 'whip';
    const index = whip ? TRANSITION_INDEX.slideLeft : TRANSITION_INDEX[type] ?? 0;
    const full = { x0: 0, y0: 0, x1: W, y1: H };
    let texA = a.tex;
    let texB = b.tex;
    let scaleA = 1;
    let scaleB = 1;
    if (type === 'blur') {
      const version = ++this.version;
      const asPicture = (t: Target): Picture => ({ tex: t.tex, width: W, height: H, region: FULL, opaque: true, version });
      const pa = this.blur(asPicture(a), progress * 0.03 * H, false, 'ta');
      const pb = this.blur(asPicture(b), (1 - progress) * 0.03 * H, false, 'tb');
      texA = pa.tex;
      texB = pb.tex;
      scaleA = pa.width / pa.region.w / W;
      scaleB = pb.width / pb.region.w / W;
    }
    gl.disable(gl.BLEND);
    this.begin(out);
    const p = this.use('transition', TRANSITION);
    this.bind(0, texA);
    this.bind(1, texB);
    gl.uniform1i(this.u(p, 'uA'), 0);
    gl.uniform1i(this.u(p, 'uB'), 1);
    gl.uniform2f(this.u(p, 'uFrameSize'), W, H);
    gl.uniform2f(this.u(p, 'uScale'), scaleA, scaleB);
    gl.uniform1i(this.u(p, 'uType'), index);
    gl.uniform1f(this.u(p, 'uP'), whip ? easeInOutCubic(progress) : progress);
    this.quad(p, full, W, H);
    if (!whip) return;
    const box = whipBox(progress, W);
    if (!box) return;
    const mid = this.target('whip', W, H);
    const pass = this.use('box', BOX);
    gl.uniform1i(this.u(pass, 'uSrc'), 0);
    for (const [from, to, taps, gap] of [[out, mid, box.k, 1], [mid, out, box.m, box.k]] as [Target, Target, number, number][]) {
      this.begin(to);
      this.bind(0, from.tex);
      gl.uniform1i(this.u(pass, 'uTaps'), taps);
      gl.uniform1f(this.u(pass, 'uGap'), gap);
      this.quad(pass, full, W, H);
    }
  }
}
