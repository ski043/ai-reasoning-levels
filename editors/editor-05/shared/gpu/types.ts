import type { ShaderDef, UniformValue } from './shader.ts';

/**
 * The few GPU operations the renderer needs. Row 0 of every texture is the top
 * of the picture, and colours are premultiplied with their alpha.
 */
export type TexFormat = 'rgba8' | 'rgba16f' | 'r8';

export interface Tex {
  readonly width: number;
  readonly height: number;
  readonly format: TexFormat;
}

export type Point = readonly [number, number];

export interface Quad {
  /** Top left, top right, bottom left, bottom right in parts of the target. */
  corners: readonly [Point, Point, Point, Point];
  /** Texture coordinates at those corners. Default: the whole texture. */
  uv?: readonly [Point, Point, Point, Point];
}

export interface DrawCall {
  shader: ShaderDef;
  textures?: readonly Tex[];
  uniforms?: Record<string, UniformValue>;
  /** Null draws to the screen (browser only). */
  target: Tex | null;
  /** Fills the target first. Without it the target keeps its content. */
  clear?: readonly [number, number, number, number];
  /** "over" lays the result on top, "copy" replaces what is there. */
  blend?: 'copy' | 'over';
  quad?: Quad;
}

export interface Gpu {
  readonly kind: 'webgl2' | 'webgpu';
  readonly maxTextureSize: number;
  createTexture(width: number, height: number, format?: TexFormat): Tex;
  destroyTexture(tex: Tex): void;
  /** Writes tightly packed pixels. */
  upload(tex: Tex, pixels: Uint8Array): void;
  draw(call: DrawCall): void;
}

export const FULL_QUAD: Quad = { corners: [[0, 0], [1, 0], [0, 1], [1, 1]] };
export const FULL_UV: Quad['uv'] = [[0, 0], [1, 0], [0, 1], [1, 1]];

/** Reuses textures of the same size from picture to picture. */
export class TexturePool {
  private free = new Map<string, Tex[]>();
  private used = new Map<Tex, string>();
  private idle = new Map<string, number>();
  private gpu: Gpu;

  constructor(gpu: Gpu) {
    this.gpu = gpu;
  }

  get(width: number, height: number, format: TexFormat = 'rgba8'): Tex {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const key = `${w}x${h}:${format}`;
    const tex = this.free.get(key)?.pop() ?? this.gpu.createTexture(w, h, format);
    this.used.set(tex, key);
    this.idle.set(key, 0);
    return tex;
  }

  release(tex: Tex): void {
    const key = this.used.get(tex);
    if (!key) return;
    this.used.delete(tex);
    const list = this.free.get(key);
    if (list) list.push(tex);
    else this.free.set(key, [tex]);
  }

  /** Called once per picture; sizes nobody asked for lately are dropped. */
  sweep(): void {
    for (const [key, age] of this.idle) {
      if (age < 90) {
        this.idle.set(key, age + 1);
        continue;
      }
      const list = this.free.get(key);
      if (list) for (const tex of list) this.gpu.destroyTexture(tex);
      this.free.delete(key);
      this.idle.delete(key);
    }
  }

  destroy(): void {
    for (const list of this.free.values()) for (const tex of list) this.gpu.destroyTexture(tex);
    for (const tex of this.used.keys()) this.gpu.destroyTexture(tex);
    this.free.clear();
    this.used.clear();
    this.idle.clear();
  }
}

export function writeHeader(out: Float32Array, at: number, call: DrawCall, width: number, height: number): void {
  const [a, b, c, d] = (call.quad ?? FULL_QUAD).corners;
  const [e, f, g, h] = call.quad?.uv ?? FULL_UV!;
  out.set([a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1], e[0], e[1], f[0], f[1], g[0], g[1], h[0], h[1], width, height, 0, 0], at);
}
