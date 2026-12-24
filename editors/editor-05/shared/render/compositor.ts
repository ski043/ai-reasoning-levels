import type { CanvasKit } from 'canvaskit-wasm';
import type { Animations, Clip, EffectInstance, Follow, Grade, Keyframes, Look, Mask, Project, Shape } from '../model/types.ts';
import type { ShaderDef, UniformValue } from '../gpu/shader.ts';
import { TexturePool, type Gpu, type Tex } from '../gpu/types.ts';
import { captionJob, parseColor, titleJob, UNITS, type Sprite, type TextEngine, type TextImage, type TextJob } from '../text/engine.ts';
import { drawShape } from '../text/shapes.ts';
import { animated } from '../timeline/ease.ts';
import { clamp } from '../timeline/time.ts';
import type { CompiledProject, PlacedClip } from '../timeline/compile.ts';
import { motionAt, peakScale, REST, unitOf, type Motion } from './animate.ts';
import { Finder, growthStep, joined, maskAt, type Tie } from './follow.ts';
import { fadeGain, quadOf, type Box, type Pose } from './geometry.ts';
import { lookCube } from './looks.ts';
import type { FramePlan, Layer, Shot } from './plan.ts';
import { isSteady, type Correction } from './steady.ts';
import { BLEND, BLEND_MODES, COPY, GAUSS, HALVE, LAYER, MASK_SHAPES, REGION, SHADOW, SOLID, SPRITE } from './shaders/core.ts';
import { effectDef, effectReader, type EffectContext } from './shaders/effects.ts';
import { CHROMA, chromaUniforms, curvePixels, CURVES, curvesAreNeutral, GRADE, gradeIsNeutral, gradeUniforms, LOOKUP } from './shaders/grade.ts';
import { transitionDef } from './shaders/transitions.ts';

/**
 * Draws one picture of the project. The preview in the browser and the export
 * on the server both run this code, only the GPU backend differs.
 */

/** Delivers the picture of a shot as premultiplied RGBA, or null if it is not there yet. */
export type PictureSource = (shot: Shot) => Tex | null;

export interface LayerBox extends Box {
  id: string;
  /** A region belongs to an adjustment, an area to an effect of a clip. */
  kind: 'clip' | 'overlay' | 'title' | 'shape' | 'caption' | 'region' | 'area';
  /** How far it was moved by the thing it follows and by zooms. */
  tie?: Tie | null;
  /** Of an area: the item that has the effect, where that is, and its shape before it was stretched. */
  of?: string;
  within?: Box;
  aspect?: number;
}

export interface RenderOptions {
  /** Item that is left out. */
  hide?: string;
  /** Item shown at rest, without animation and fades, because its text is being typed. */
  still?: string;
  /** Item shown without its colour changes and effects, to compare. */
  bare?: string;
  /** Zoom that is not applied, so that its part of the picture can be chosen. `*` stands for all of them. */
  flat?: string;
}

export interface Rendered {
  /** The finished picture. It belongs to the compositor until `finish`. */
  tex: Tex;
  /** Places of everything visible, from bottom to top. */
  boxes: LayerBox[];
  /** False when a picture or font was still missing. */
  complete: boolean;
}

interface Treatment {
  id: string;
  color?: Grade;
  look?: Look;
  effects?: EffectInstance[];
  chroma?: Clip['chroma'];
  keys?: Keyframes;
}

interface CachedText {
  tex: Tex;
  image: Omit<TextImage, 'pixels'>;
  age: number;
  bytes: number;
}

interface CachedShape {
  tex: Tex;
  w: number;
  h: number;
  age: number;
}

const CLEAR = [0, 0, 0, 0] as const;
const TEXT_BUDGET = 192 * 1024 * 1024;

const highest = (keys: Keyframes | undefined, prop: string, fallback: number): number => {
  const list = keys?.[prop];
  return list && list.length > 0 ? list.reduce((m, k) => Math.max(m, k.v), 0) : fallback;
};

export class Compositor {
  private gpu: Gpu;
  private ck: CanvasKit;
  private text: TextEngine;
  private pool: TexturePool;
  private held: Tex[] = [];
  private texts = new Map<string, CachedText>();
  private shapes = new Map<string, CachedShape>();
  private cubes = new Map<string, { tex: Tex; size: number; source: unknown } | null>();
  private curves = new Map<string, Tex>();
  private clock = 0;

  private width = 0;
  private height = 0;
  private project!: Project;
  /** Tells how a picture of a stabilised clip has to be moved. */
  steady: ((clip: PlacedClip, frame: number) => Correction | null) | null = null;
  /** Number of the picture that was delivered last, if that may be another one than the shot asked for. */
  given: (() => number) | null = null;
  private finder!: Finder;
  private options: RenderOptions = {};
  private boxes: LayerBox[] = [];
  private complete = true;

  constructor(gpu: Gpu, text: TextEngine) {
    this.gpu = gpu;
    this.text = text;
    this.ck = text.ck;
    this.pool = new TexturePool(gpu);
  }

  /** Draws the planned picture at the given size. Call `finish` when it was used. */
  render(compiled: CompiledProject, plan: FramePlan, width: number, height: number, pictures: PictureSource, options: RenderOptions = {}): Rendered {
    this.width = width;
    this.height = height;
    this.project = compiled.project;
    this.options = options;
    this.boxes = [];
    this.complete = true;
    this.clock++;
    this.finder = new Finder(compiled, width, height, this.correction);
    this.finder.flat = options.flat ?? null;

    const base = parseColor(compiled.project.background ?? '#000000');
    let acc = this.take(width, height);
    this.fill(acc, [base[0], base[1], base[2], 1]);
    for (const layer of plan.layers) {
      const mark = this.held.length;
      const next = this.layer(acc, layer, plan, pictures);
      this.freeTo(mark, next === acc ? null : next);
      if (next !== acc) {
        this.drop(acc);
        acc = next;
      }
    }
    if (plan.cue) this.caption(acc, plan.cue.placed.item, plan.cue.local, plan.cue.placed.end - plan.cue.placed.start);
    return { tex: acc, boxes: this.boxes, complete: this.complete };
  }

  private correction = (clip: PlacedClip, frame: number): Correction | null => (isSteady(clip.item, clip.media) ? this.steady?.(clip, frame) ?? null : null);

  finish(): void {
    this.freeTo(0, null);
    this.pool.sweep();
    this.trim();
  }

  /** Copies a finished picture to the screen of the browser. */
  present(tex: Tex): void {
    this.gpu.draw({ shader: COPY, textures: [tex], uniforms: { amount: 1 }, target: null, clear: [0, 0, 0, 1] });
  }

  destroy(): void {
    this.freeTo(0, null);
    for (const t of this.texts.values()) this.gpu.destroyTexture(t.tex);
    for (const s of this.shapes.values()) this.gpu.destroyTexture(s.tex);
    for (const c of this.cubes.values()) if (c) this.gpu.destroyTexture(c.tex);
    for (const c of this.curves.values()) this.gpu.destroyTexture(c);
    this.pool.destroy();
  }

  // ---- textures ---------------------------------------------------------

  private take(width: number, height: number, format: 'rgba8' | 'rgba16f' = 'rgba8'): Tex {
    const tex = this.pool.get(width, height, format);
    this.held.push(tex);
    return tex;
  }

  private drop(tex: Tex): void {
    const at = this.held.indexOf(tex);
    if (at < 0) return;
    this.held.splice(at, 1);
    this.pool.release(tex);
  }

  private freeTo(mark: number, keep: Tex | null): void {
    let kept = false;
    while (this.held.length > mark) {
      const tex = this.held.pop()!;
      if (tex === keep) kept = true;
      else this.pool.release(tex);
    }
    if (kept) this.held.push(keep!);
  }

  private fill(target: Tex, color: readonly number[]): void {
    this.gpu.draw({
      shader: SOLID, target, clear: [color[0], color[1], color[2], color[3]], blend: 'over',
      uniforms: { color: CLEAR, ext: [target.width / 2, target.height / 2], radius: 0 },
    });
  }

  private pass(shader: ShaderDef, textures: readonly Tex[], uniforms: Record<string, UniformValue> | undefined, width: number, height: number): Tex {
    const target = this.take(width, height);
    this.gpu.draw({ shader, textures, uniforms, target, blend: 'copy' });
    return target;
  }

  /** Gaussian blur. The result may be smaller than the input, it is only ever sampled. */
  private blur(tex: Tex, sigmaPx: number): Tex {
    if (sigmaPx < 0.25) return tex;
    let current = tex;
    let sigma = sigmaPx;
    while (sigma > 4 && current.width > 8 && current.height > 8) {
      const next = this.take(Math.ceil(current.width / 2), Math.ceil(current.height / 2), 'rgba16f');
      this.gpu.draw({ shader: HALVE, textures: [current], uniforms: { texel: [1 / current.width, 1 / current.height] }, target: next });
      current = next;
      sigma /= 2;
    }
    const across = this.take(current.width, current.height, 'rgba16f');
    this.gpu.draw({ shader: GAUSS, textures: [current], uniforms: { dir: [1 / current.width, 0], sigma }, target: across });
    const down = this.take(current.width, current.height, 'rgba16f');
    this.gpu.draw({ shader: GAUSS, textures: [across], uniforms: { dir: [0, 1 / current.height], sigma }, target: down });
    return down;
  }

  // ---- layers -----------------------------------------------------------

  private layer(acc: Tex, layer: Layer, plan: FramePlan, pictures: PictureSource): Tex {
    switch (layer.kind) {
      case 'shot': {
        if (layer.main) {
          this.mainShot(acc, layer.shot, plan, pictures);
          return acc;
        }
        return this.blended(acc, layer.shot.clip.item.blend, (target) => this.shot(target, layer.shot, plan, pictures, false));
      }
      case 'transition': {
        const def = transitionDef(layer.type);
        const uniforms = { p: layer.progress, aspect: this.width / this.height };
        if (layer.main) {
          const side = (shot: Shot | null): Tex => {
            const base = parseColor(this.project.background ?? '#000000');
            const tex = this.take(this.width, this.height);
            this.fill(tex, [base[0], base[1], base[2], 1]);
            if (shot) this.mainShot(tex, shot, plan, pictures);
            return tex;
          };
          const from = side(layer.from);
          return this.pass(def.shader, [from, side(layer.into)], uniforms, this.width, this.height);
        }
        const side = (shot: Shot | null): Tex => {
          const tex = this.take(this.width, this.height);
          this.fill(tex, CLEAR);
          if (shot) this.shot(tex, shot, plan, pictures, false);
          return tex;
        };
        const from = side(layer.from);
        const mixed = this.pass(def.shader, [from, side(layer.into)], uniforms, this.width, this.height);
        return this.blended(acc, layer.into.clip.item.blend, (target) => this.gpu.draw({ shader: COPY, textures: [mixed], uniforms: { amount: 1 }, target, blend: 'over' }));
      }
      case 'title': {
        let { item } = layer.placed;
        if (this.options.hide === item.id) return acc;
        if (this.options.still === item.id) item = { ...item, anim: undefined, fadeIn: 0, fadeOut: 0, opacity: 1 };
        return this.blended(acc, item.blend, (target) => {
          const by = unitOf(item.anim);
          const job = titleJob(item, this.project.width, this.project.height, by);
          this.textLayer(target, job, item.id, 'title', item, this.finder.pose(item, layer.local, plan.time, layer.placed.level), layer.local, layer.placed.end - layer.placed.start,
            fadeGain(layer.local, layer.placed.end - layer.placed.start, item.fadeIn, item.fadeOut));
        });
      }
      case 'shape':
        return this.blended(acc, layer.placed.item.blend, (target) => this.shape(target, layer.placed.item, layer.local, layer.placed.end - layer.placed.start, plan.time, layer.placed.level));
      case 'adjust': {
        const { item, level } = layer.placed;
        const length = layer.placed.end - layer.placed.start;
        const amount = animated(item.keys, 'opacity', layer.local, item.opacity ?? 1) * fadeGain(layer.local, length, item.fadeIn, item.fadeOut);
        if (amount <= 0 || this.options.bare === item.id) return acc;
        // Areas lie on what is seen, so they grow along with it when the camera comes closer.
        const camera = this.finder.camera(level, plan.time);
        const tieOf = (follow: Follow | undefined) => joined(camera, this.finder.tie(follow, plan.time, level), this.width / this.height);
        const tie = tieOf(item.zoom ? undefined : item.follow);
        const region = item.region && maskAt(item.region, item.keys, layer.local, tie, this.width / this.height);
        if (region) this.boxes.push({ id: item.id, kind: 'region', tie, cx: region.x * this.width, cy: region.y * this.height, w: region.w * this.height, h: region.h * this.height, rotation: region.rotation ?? 0 });
        const changed = this.treat(acc, item, layer.local, plan.frame, this.height * (camera?.scale ?? 1), tieOf);
        if (changed === acc) return acc;
        return this.pass(REGION, [acc, changed], { ...(region ? maskUniforms(region, this.width, this.height, this.height) : NO_MASK), amount }, this.width, this.height);
      }
    }
  }

  /** Lays something over the picture, through a blend mode if one is set. */
  private blended(acc: Tex, mode: Clip['blend'], draw: (target: Tex) => void): Tex {
    if (!mode || mode === 'normal') {
      draw(acc);
      return acc;
    }
    const own = this.take(this.width, this.height);
    this.fill(own, CLEAR);
    draw(own);
    return this.pass(BLEND, [acc, own], { mode: Math.max(1, BLEND_MODES.indexOf(mode)) }, this.width, this.height);
  }

  private mainShot(target: Tex, shot: Shot, plan: FramePlan, pictures: PictureSource): void {
    this.shot(target, shot, plan, pictures, true);
    const { item, length } = shot.clip;
    const gain = fadeGain(shot.local, length, item.fadeIn, item.fadeOut);
    if (gain < 1) {
      // The whole picture of the main track goes to black, also what is beside the clip.
      this.gpu.draw({
        shader: SOLID, target, blend: 'over',
        uniforms: { color: [0, 0, 0, 1 - gain], ext: [this.width, this.height], radius: 0 },
      });
    }
  }

  private shot(target: Tex, shot: Shot, plan: FramePlan, pictures: PictureSource, main: boolean): void {
    const { item, length } = shot.clip;
    const { width, height, finder } = this;
    const { rest, box, pose, motion, tie, zoom } = finder.place(shot, plan.time);
    /** What borders and movements are measured by. */
    const unit = height * zoom;
    this.boxes.push({ id: item.id, kind: main ? 'clip' : 'overlay', tie, ...rest });
    const opacity = pose.opacity * motion.opacity * (main ? 1 : fadeGain(shot.local, length, item.fadeIn, item.fadeOut));
    const source = pictures(shot);
    if (!source) {
      this.complete = false;
      return;
    }

    const frame = this.given?.() ?? shot.frame;
    finder.shown.set(item.id, frame);
    const moved = this.correction(shot.clip, frame);
    const warp = moved ? { warp: moved.warp, drift: moved.drift, steady: 1 } : STILL;
    const crop = finder.crop(shot.clip, frame);
    let tex = source;
    let from: [number, number] = [item.flipX ? 1 - crop.r : crop.l, item.flipY ? 1 - crop.b : crop.t];
    let to: [number, number] = [item.flipX ? crop.l : 1 - crop.r, item.flipY ? crop.t : 1 - crop.b];
    const bare = this.options.bare === item.id;
    if ((!bare && needsTreatment(item)) || motion.blur > 0) {
      // The changes are made at the size the clip is shown in, before it is moved around.
      const peak = Math.max(0.05, highest(item.keys, 'scale', item.scale ?? 1) * peakScale(item.anim) * growthStep(tie?.scale ?? 1));
      const regionW = Math.abs(to[0] - from[0]) * source.width;
      const regionH = Math.abs(to[1] - from[1]) * source.height;
      const [w1, h1] = [rest.w / Math.max(1e-6, pose.scale), rest.h / Math.max(1e-6, pose.scale)];
      const fine = clamp(Math.max((w1 * peak) / regionW, (h1 * peak) / regionH), 0.02, 1);
      const w = Math.max(2, Math.round(regionW * fine));
      const h = Math.max(2, Math.round(regionH * fine));
      const prepared = this.take(w, h);
      this.gpu.draw({
        shader: LAYER, textures: [source], target: prepared, blend: 'copy',
        uniforms: { ...PLAIN_LAYER, ...warp, srcMin: from, srcMax: to, guard: [0.5 / source.width, 0.5 / source.height], ext: [w / 2, h / 2], taps: tapsFor(regionW / w) },
      });
      tex = bare ? prepared : this.treat(prepared, item, shot.local, plan.frame, h, (follow) => finder.tieIn(follow, shot.clip, frame), box);
      if (motion.blur > 0) tex = this.blur(tex, (motion.blur * unit * h) / Math.max(1, rest.h));
      from = [0, 0];
      to = [1, 1];
    }

    const own = tex === source ? warp : STILL;
    if (main && item.backdrop) this.backdrop(target, item, tex, from, to, own, finder.camera(shot.clip.level, plan.time, undefined, 0, shot.clip));
    if (opacity <= 0 || box.w < 0.01 || box.h < 0.01) return;

    const radius = clamp((item.radius ?? 0) * unit, 0, Math.min(box.w, box.h) / 2);
    if (item.shadow && item.shadow.opacity > 0) {
      const blur = Math.max(1, item.shadow.size * unit);
      const pad = blur * 1.2;
      this.gpu.draw({
        shader: SHADOW, target, blend: 'over',
        uniforms: { ext: [box.w / 2, box.h / 2], pad: [pad, pad], radius: Math.max(radius, blur * 0.25), blur, opacity: item.shadow.opacity * opacity },
        quad: { corners: quadOf({ ...box, cy: box.cy + blur * 0.35 }, pad, width, height).corners },
      });
    }
    const mask = item.mask ? maskUniforms(maskAt(item.mask, item.keys, shot.local), box.w, box.h, box.h) : NO_MASK;
    const regionW = Math.abs(to[0] - from[0]) * tex.width;
    const regionH = Math.abs(to[1] - from[1]) * tex.height;
    this.gpu.draw({
      shader: LAYER, textures: [tex], target, blend: 'over',
      uniforms: {
        ...mask, ...own, srcMin: from, srcMax: to, guard: [0.5 / tex.width, 0.5 / tex.height],
        ext: [box.w / 2, box.h / 2], cut: [motion.cutL, motion.cutT, motion.cutR, motion.cutB],
        edge: [radius, (item.border?.width ?? 0) * unit, opacity, 1],
        border: item.border ? [...parseColor(item.border.color).slice(0, 3), 1] : CLEAR,
        taps: tapsFor(Math.max(regionW / Math.max(1, box.w), regionH / Math.max(1, box.h))),
      },
      quad: quadOf(box, 1, width, height),
    });
  }

  /** What is seen beside a clip that does not fill the picture. */
  private backdrop(target: Tex, item: Clip, tex: Tex, from: [number, number], to: [number, number], warp: typeof STILL, camera: Tie | null): void {
    const { width, height } = this;
    if (item.backdrop!.kind === 'color') {
      const c = parseColor(item.backdrop!.color ?? '#000000');
      this.gpu.draw({ shader: SOLID, target, blend: 'over', uniforms: { color: [c[0], c[1], c[2], 1], ext: [width, height], radius: 0 } });
      return;
    }
    const w = Math.max(2, Math.round(width / 3));
    const h = Math.max(2, Math.round(height / 3));
    const small = this.take(w, h);
    const tw = Math.abs(to[0] - from[0]) * tex.width;
    const th = Math.abs(to[1] - from[1]) * tex.height;
    const k = Math.max(w / tw, h / th) * 1.08;
    this.gpu.draw({
      shader: LAYER, textures: [tex], target: small, clear: [0, 0, 0, 1], blend: 'over',
      uniforms: { ...PLAIN_LAYER, ...warp, srcMin: from, srcMax: to, guard: [0.5 / tex.width, 0.5 / tex.height], ext: [(tw * k) / 2, (th * k) / 2], taps: tapsFor(1 / k) },
      quad: quadOf({ cx: w / 2, cy: h / 2, w: tw * k, h: th * k, rotation: 0 }, 1, w, h),
    });
    const soft = this.blur(small, Math.max(0.5, (item.backdrop!.amount ?? 0.6) * 0.06 * h));
    if (camera) {
      const place = { cx: camera.to[0] * width + (0.5 - camera.from[0]) * camera.scale * width, cy: camera.to[1] * height + (0.5 - camera.from[1]) * camera.scale * height, w: width * camera.scale, h: height * camera.scale, rotation: 0 };
      this.gpu.draw({
        shader: LAYER, textures: [soft], target, blend: 'over', quad: quadOf(place, 1, width, height),
        uniforms: { ...PLAIN_LAYER, srcMin: [0, 0], srcMax: [1, 1], guard: [0.5 / soft.width, 0.5 / soft.height], ext: [place.w / 2, place.h / 2], taps: 1 },
      });
    } else this.gpu.draw({ shader: COPY, textures: [soft], uniforms: { amount: 1 }, target, blend: 'copy' });
    this.gpu.draw({ shader: SOLID, target, blend: 'over', uniforms: { color: [0, 0, 0, 0.22], ext: [width, height], radius: 0 } });
  }

  // ---- colour and effects -----------------------------------------------

  /**
   * Chroma key, colour, look and effects. `unit` is the picture's height in pixels, `tieOf` tells where the
   * area of an effect has gone, and `within` where the clip is.
   */
  private treat(input: Tex, item: Treatment, local: number, frame: number, unit: number, tieOf: (follow: Follow | undefined) => Tie | null, within?: Box): Tex {
    const { width: w, height: h } = input;
    let tex = input;
    const step = (shader: ShaderDef, textures: readonly Tex[], uniforms?: Record<string, UniformValue>) => {
      const next = this.pass(shader, textures, uniforms, w, h);
      if (tex !== input) this.drop(tex);
      tex = next;
    };
    if (item.chroma) step(CHROMA, [tex], { ...chromaUniforms(item.chroma) });
    const grade = gradeWithKeys(item.color, item.keys, local);
    if (grade && !gradeIsNeutral(grade)) step(GRADE, [tex], gradeUniforms(grade, Math.max(0.75, unit / 1080), w, h));
    if (grade?.curves && !curvesAreNeutral(grade.curves)) step(CURVES, [tex, this.curveTexture(grade.curves)]);
    if (item.look && item.look.amount > 0) {
      const cube = this.cube(item.look.id);
      if (cube) step(LOOKUP, [tex, cube.tex], { size: cube.size, amount: animated(item.keys, 'look:amount', local, item.look.amount) });
    }
    for (const effect of item.effects ?? []) {
      const def = effect.off ? undefined : effectDef(effect.type);
      if (!def) continue;
      const mark = this.held.length;
      const ctx: EffectContext = {
        pass: (shader, textures, uniforms) => this.pass(shader, textures, uniforms, w, h),
        blur: (t, sigma) => this.blur(t, sigma * unit),
        time: local, frame, unit, aspect: w / h,
      };
      const area = effect.area && maskAt(effect.area, undefined, 0, tieOf(effect.follow), w / h);
      if (area) this.boxes.push(this.areaBox(effect.id, item.id, area, tieOf(effect.follow), w / h, within));
      let next = def.apply(ctx, tex, effectReader(def, effectValues(effect, item.keys, local)));
      if (next === tex) continue;
      if (area) next = this.pass(REGION, [tex, next], { ...maskUniforms(area, w, h, unit), amount: 1 }, w, h);
      this.freeTo(mark, next);
      if (tex !== input) this.drop(tex);
      tex = next;
    }
    return tex;
  }

  /** Where the area of an effect is seen, for the handles. */
  private areaBox(id: string, of: string, area: Mask, tie: Tie | null, aspect: number, within: Box = { cx: this.width / 2, cy: this.height / 2, w: this.width, h: this.height, rotation: 0 }): LayerBox {
    const turn = (within.rotation * Math.PI) / 180;
    const [x, y] = [(area.x - 0.5) * within.w, (area.y - 0.5) * within.h];
    return {
      id, kind: 'area', of, tie, within, aspect, w: (area.w * within.w) / aspect, h: area.h * within.h, rotation: within.rotation + (area.rotation ?? 0),
      cx: within.cx + x * Math.cos(turn) - y * Math.sin(turn), cy: within.cy + x * Math.sin(turn) + y * Math.cos(turn),
    };
  }

  private cube(id: string): { tex: Tex; size: number } | null {
    const source = this.project.luts?.find((l) => l.id === id)?.data ?? id;
    const known = this.cubes.get(id);
    if (known && known.source === source) return known;
    if (known === null) return null;
    if (known) this.gpu.destroyTexture(known.tex);
    const cube = lookCube(id, this.project.luts);
    if (!cube) return null;
    const tex = this.gpu.createTexture(cube.size * cube.size, cube.size);
    this.gpu.upload(tex, cube.pixels);
    const entry = { tex, size: cube.size, source };
    this.cubes.set(id, entry);
    return entry;
  }

  private curveTexture(curves: NonNullable<Grade['curves']>): Tex {
    const key = JSON.stringify(curves);
    const known = this.curves.get(key);
    if (known) return known;
    if (this.curves.size > 40) {
      for (const tex of this.curves.values()) this.gpu.destroyTexture(tex);
      this.curves.clear();
    }
    const tex = this.gpu.createTexture(256, 1);
    this.gpu.upload(tex, curvePixels(curves));
    this.curves.set(key, tex);
    return tex;
  }

  // ---- text and shapes --------------------------------------------------

  private textImage(job: TextJob, scale: number): CachedText | null {
    if (!this.text.isReady(job.style.font, job.text)) {
      this.complete = false;
      return null;
    }
    // Slightly larger steps keep the cache useful while something is resized.
    const step = Math.max(0.05, Math.min(6, Math.ceil(scale * 40) / 40));
    const key = `${step}|${JSON.stringify([job.text, job.size, job.wrap, job.color, job.by, job.activeColor, STYLE_KEYS.map((k) => job.style[k])])}`;
    const known = this.texts.get(key);
    if (known) {
      known.age = this.clock;
      return known;
    }
    const image = this.text.draw(job, step);
    if (!image) return null;
    const { pixels, ...rest } = image;
    const tex = this.gpu.createTexture(image.width, image.height);
    this.gpu.upload(tex, pixels);
    const entry = { tex, image: rest, age: this.clock, bytes: image.width * image.height * 4 };
    this.texts.set(key, entry);
    return entry;
  }

  private trim(): void {
    let total = 0;
    for (const t of this.texts.values()) total += t.bytes;
    if (total > TEXT_BUDGET || this.texts.size > 400) {
      for (const [key, t] of [...this.texts].sort((a, b) => a[1].age - b[1].age)) {
        if (total < TEXT_BUDGET * 0.7 && this.texts.size <= 300) break;
        if (t.age === this.clock) break;
        this.gpu.destroyTexture(t.tex);
        this.texts.delete(key);
        total -= t.bytes;
      }
    }
    if (this.shapes.size > 200) {
      for (const [key, s] of [...this.shapes].sort((a, b) => a[1].age - b[1].age).slice(0, 80)) {
        if (s.age === this.clock) break;
        this.gpu.destroyTexture(s.tex);
        this.shapes.delete(key);
      }
    }
  }

  private textLayer(
    target: Tex, job: TextJob, id: string, kind: 'title' | 'caption', item: { anim?: Animations; keys?: Keyframes; scale?: number; anchor?: 'left' | 'right' },
    { pose: at, tie, zoom }: { pose: Pose; tie: Tie | null; zoom: number }, local: number, length: number, fade: number,
  ): void {
    const perUnit = this.height / UNITS;
    const peak = highest(item.keys, 'scale', item.scale ?? 1) * (item.anim?.loop ? peakScale(item.anim) : 1) * growthStep(tie?.scale ?? 1);
    const cached = this.textImage(job, perUnit * Math.max(0.02, peak));
    if (!cached) return;
    const { image, tex } = cached;
    const k = perUnit * at.scale;
    const box = job.style.box;
    const lean = item.anchor === 'left' ? 1 : item.anchor === 'right' ? -1 : 0;
    const half = (lean * image.blockWidth * k) / 2;
    const turn = (at.rotation * Math.PI) / 180;
    const pose: Pose = lean ? { ...at, x: at.x + (half * Math.cos(turn)) / this.width, y: at.y + (half * Math.sin(turn)) / this.height } : at;
    this.boxes.push({
      id, kind, tie, cx: pose.x * this.width, cy: pose.y * this.height, rotation: pose.rotation,
      w: (image.blockWidth + (box ? box.padX * job.size * 2 : 0)) * k, h: (image.blockHeight + (box ? box.padY * job.size * 2 : 0)) * k,
    });
    const alpha = pose.opacity * fade;
    if (alpha <= 0) return;
    // At rest the letters sit on whole pixels, which keeps them crisp.
    const still = !item.anim && !item.keys && !tie && pose.rotation === 0;
    const count = Math.max(1, image.units.length);
    for (const sprite of image.sprites) {
      const unit = image.units[sprite.unit];
      const motion = sprite.unit < 0 ? boxMotion(item.anim, local, length) : motionAt({ anim: item.anim, local, length, index: sprite.unit, count }) ?? REST;
      this.sprite(target, tex, sprite, unit ? { cx: unit.cx, cy: unit.cy, h: unit.h } : { cx: 0, cy: 0, h: sprite.h }, motion, pose, k, alpha, still, CLEAR, zoom);
    }
  }

  /** Draws one part of a text or shape texture. Sizes are in units, `k` turns them into pixels. */
  private sprite(
    target: Tex, tex: Tex, s: Pick<Sprite, 'sx' | 'sy' | 'sw' | 'sh' | 'cx' | 'cy' | 'w' | 'h'>, pivot: { cx: number; cy: number; h: number },
    motion: Readonly<Motion>, pose: Pose, k: number, alpha: number, still: boolean, tint: readonly number[], zoom = 1,
  ): void {
    const opacity = alpha * motion.opacity;
    if (opacity <= 0.001) return;
    const { width, height } = this;
    const a = (pose.rotation * Math.PI) / 180;
    // The part moves around its own centre, then together with the whole text.
    const ux = pivot.cx * (1 + motion.spread) + (s.cx - pivot.cx) * motion.scaleX;
    const uy = pivot.cy + (s.cy - pivot.cy) * motion.scaleY;
    let cx = pose.x * width + (ux * Math.cos(a) - uy * Math.sin(a)) * k + motion.dx * width * zoom;
    let cy = pose.y * height + (ux * Math.sin(a) + uy * Math.cos(a)) * k + motion.dy * height * zoom;
    const w = s.w * k * motion.scaleX;
    const h = s.h * k * motion.scaleY;
    if (w < 0.05 || h < 0.05) return;
    if (still) {
      cx = Math.round(cx - w / 2) + w / 2;
      cy = Math.round(cy - h / 2) + h / 2;
    }
    let source = tex;
    let from: [number, number] = [s.sx / tex.width, s.sy / tex.height];
    let to: [number, number] = [(s.sx + s.sw) / tex.width, (s.sy + s.sh) / tex.height];
    let grow = 1;
    const mark = this.held.length;
    if (motion.blur > 0.0005) {
      const density = s.sw / Math.max(0.01, s.w * k);
      const sigma = motion.blur * height * zoom * density;
      const pad = Math.ceil(sigma * 2.6);
      const bw = Math.ceil((s.sw + pad * 2) / 64) * 64;
      const bh = Math.ceil((s.sh + pad * 2) / 64) * 64;
      const alone = this.take(bw, bh);
      this.gpu.draw({
        shader: SPRITE, textures: [tex], target: alone, clear: CLEAR, blend: 'over',
        uniforms: { srcMin: from, srcMax: to, texel: [1 / tex.width, 1 / tex.height], ext: [s.sw / 2, s.sh / 2], cut: CLEAR, look: [1, 0, 0, 1], tint: CLEAR },
        quad: quadOf({ cx: bw / 2, cy: bh / 2, w: s.sw, h: s.sh, rotation: 0 }, 0, bw, bh),
      });
      source = this.blur(alone, sigma);
      from = [0, 0];
      to = [1, 1];
      grow = bw / s.sw;
      const growY = bh / s.sh;
      this.gpu.draw({
        shader: SPRITE, textures: [source], target, blend: 'over',
        uniforms: { srcMin: from, srcMax: to, texel: [1 / source.width, 1 / source.height], ext: [(w * grow) / 2, (h * growY) / 2], cut: CLEAR, look: [opacity, 0, 0, 1], tint },
        quad: quadOf({ cx, cy, w: w * grow, h: h * growY, rotation: pose.rotation + motion.rotation }, 0, width, height),
      });
      this.freeTo(mark, null);
      return;
    }
    this.gpu.draw({
      shader: SPRITE, textures: [source], target, blend: 'over',
      uniforms: {
        srcMin: from, srcMax: to, texel: [1 / tex.width, 1 / tex.height], ext: [w / 2, h / 2],
        cut: [motion.cutL, motion.cutT, motion.cutR, motion.cutB],
        /** Opacity, content offset, half height of the visible window, supersampling. */
        look: [opacity, motion.slideY * pivot.h * k, motion.slideY !== 0 ? (pivot.h * k) / 2 : 0, tapsFor(s.sw / Math.max(1, w))],
        tint,
      },
      quad: quadOf({ cx, cy, w, h, rotation: pose.rotation + motion.rotation }, 0, width, height),
    });
  }

  private shape(target: Tex, item: Shape, local: number, length: number, time: number, level: number): void {
    if (this.options.hide === item.id) return;
    const { pose, tie, zoom } = this.finder.pose(item, local, time, level);
    const k = (this.height / UNITS) * pose.scale;
    const w = item.w * UNITS;
    const h = item.h * UNITS;
    this.boxes.push({ id: item.id, kind: 'shape', tie, cx: pose.x * this.width, cy: pose.y * this.height, w: w * k, h: h * k, rotation: pose.rotation });
    const motion = motionAt({ anim: item.anim, local, length }) ?? REST;
    const alpha = pose.opacity * fadeGain(local, length, item.fadeIn, item.fadeOut);
    if (alpha <= 0) return;
    if (item.kind === 'progress') {
      this.progress(target, item, pose, motion, alpha, clamp(local / Math.max(0.001, length), 0, 1), k, zoom);
      return;
    }
    const peak = highest(item.keys, 'scale', item.scale ?? 1) * peakScale(item.anim) * growthStep(tie?.scale ?? 1);
    const scale = Math.max(0.05, Math.min(6, Math.ceil((this.height / UNITS) * peak * 40) / 40));
    const key = `${scale}|${JSON.stringify([item.kind, item.w, item.h, item.fill, item.fillOpacity, item.stroke, item.radius, item.points, item.shadow])}`;
    let cached = this.shapes.get(key);
    if (!cached) {
      const image = drawShape(this.ck, item, scale);
      if (!image) return;
      const tex = this.gpu.createTexture(image.width, image.height);
      this.gpu.upload(tex, image.pixels);
      cached = { tex, w: image.w, h: image.h, age: this.clock };
      this.shapes.set(key, cached);
    }
    cached.age = this.clock;
    this.sprite(target, cached.tex, { sx: 0, sy: 0, sw: cached.tex.width, sh: cached.tex.height, cx: 0, cy: 0, w: cached.w, h: cached.h },
      { cx: 0, cy: 0, h: cached.h }, motion, pose, k, alpha, false, CLEAR, zoom);
  }

  /** Bar that fills up while it is on screen. */
  private progress(target: Tex, item: Shape, pose: Pose, motion: Readonly<Motion>, alpha: number, done: number, k: number, zoom: number): void {
    const { width, height } = this;
    const w = item.w * UNITS * k * motion.scaleX;
    const h = item.h * UNITS * k * motion.scaleY;
    const cx = (pose.x + motion.dx * zoom) * width;
    const cy = (pose.y + motion.dy * zoom) * height;
    const rotation = pose.rotation + motion.rotation;
    const radius = Math.min((item.radius ?? 0) * height * zoom, h / 2);
    const bar = (color: string, amount: number, part: number) => {
      const bw = Math.max(h * 0.02, w * part);
      const shift = (bw - w) / 2;
      const a = (rotation * Math.PI) / 180;
      const c = parseColor(color, amount * alpha * motion.opacity);
      const quad = quadOf({ cx: cx + shift * Math.cos(a), cy: cy + shift * Math.sin(a), w: bw, h, rotation }, 1, width, height);
      this.gpu.draw({
        shader: SOLID, target, blend: 'over', quad,
        uniforms: { color: [c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]], ext: [bw / 2, h / 2], radius: Math.min(radius, bw / 2) },
      });
    };
    if (item.stroke) bar(item.stroke.color, 0.35, 1);
    if (item.fill && done > 0) bar(item.fill, item.fillOpacity ?? 1, done);
  }

  private caption(target: Tex, cue: { id: string; text: string; words?: { s: number; e: number; w: string }[] }, local: number, length: number): void {
    const captions = this.project.captions;
    if (!captions || this.options.hide === 'captions') return;
    const { style } = captions;
    const job = captionJob(cue.text, style, this.project.width, this.project.height);
    const pose: Pose = { x: style.x, y: style.y, scale: 1, rotation: 0, opacity: 1 };
    const mode = style.highlight?.mode ?? 'none';
    if (mode === 'none') {
      this.textLayer(target, job, 'captions', 'caption', {}, { pose, tie: null, zoom: 1 }, local, length, 1);
      return;
    }
    const k = this.height / UNITS;
    const cached = this.textImage(job, k);
    if (!cached) return;
    const { image, tex } = cached;
    this.boxes.push({ id: 'captions', kind: 'caption', cx: pose.x * this.width, cy: pose.y * this.height, w: image.blockWidth * k, h: image.blockHeight * k, rotation: 0 });
    const times = wordTimes(cue, image.units.length, length);
    let active = -1;
    for (let i = 0; i < times.length; i++) if (local >= times[i].s) active = i;
    const draw = (sprite: Sprite, motion: Readonly<Motion>, alpha: number) => {
      const unit = image.units[sprite.unit];
      this.sprite(target, tex, sprite, unit ? { cx: unit.cx, cy: unit.cy, h: unit.h } : { cx: 0, cy: 0, h: sprite.h }, motion, pose, k, alpha, motion === REST, CLEAR);
    };
    const pop = (i: number): Readonly<Motion> => {
      if (mode !== 'pop' || i !== active) return REST;
      const s = 1 + 0.16 * Math.min(1, (local - times[i].s) / 0.09);
      return { ...REST, scaleX: s, scaleY: s };
    };
    for (const sprite of image.sprites) if (sprite.layer === 'box') draw(sprite, REST, 1);
    if (mode === 'box' && active >= 0) {
      const at = (i: number) => image.units[i];
      const now = at(active);
      const before = active > 0 && at(active - 1).line === now.line ? at(active - 1) : now;
      const glide = Math.min(1, (local - times[active].s) / 0.1);
      const e = 1 - (1 - glide) ** 3;
      const cx = before.cx + (now.cx - before.cx) * e;
      const w = (before.w + (now.w - before.w) * e + job.size * 0.36) * k;
      const h = job.size * 1.24 * k;
      const c = parseColor(style.highlight!.color);
      const quad = quadOf({ cx: pose.x * this.width + cx * k, cy: pose.y * this.height + now.cy * k, w, h, rotation: 0 }, 1, this.width, this.height);
      this.gpu.draw({ shader: SOLID, target, blend: 'over', quad, uniforms: { color: [c[0], c[1], c[2], 1], ext: [w / 2, h / 2], radius: job.size * 0.2 * k } });
    }
    const shown = (i: number) => mode !== 'reveal' || i <= active;
    for (const sprite of image.sprites) if (sprite.layer === 'back' && shown(sprite.unit)) draw(sprite, pop(sprite.unit), 1);
    for (const sprite of image.sprites) {
      if ((sprite.layer !== 'face' && sprite.layer !== 'active') || !shown(sprite.unit)) continue;
      const lit = sprite.unit === active && mode !== 'box' && mode !== 'reveal';
      if ((sprite.layer === 'active') === lit) draw(sprite, pop(sprite.unit), 1);
    }
  }
}

const STYLE_KEYS = ['font', 'weight', 'italic', 'underline', 'upper', 'align', 'tracking', 'leading', 'gradient', 'stroke', 'shadow', 'glow', 'box'] as const;

const NO_MASK = { maskBox: CLEAR, maskInfo: CLEAR, maskRot: 0 };
const STILL: { warp: [number, number, number, number]; drift: [number, number]; steady: number } = { warp: [1, 0, 0, 1], drift: [0, 0], steady: 0 };
const PLAIN_LAYER = { ...NO_MASK, ...STILL, cut: CLEAR, edge: [0, 0, 1, 1], border: CLEAR };

/** For a picture of w × h pixels. The size of the mask counts in parts of `unit`. */
const maskUniforms = (mask: Mask, w: number, h: number, unit: number): Record<string, UniformValue> => ({
  maskBox: [(mask.x - 0.5) * w, (mask.y - 0.5) * h, (mask.w * unit) / 2, (mask.h * unit) / 2],
  maskInfo: [Math.max(0, MASK_SHAPES.indexOf(mask.shape)) + 1, (mask.feather ?? 0) * unit, (mask.radius ?? 0) * unit, mask.invert ? 1 : 0],
  maskRot: ((mask.rotation ?? 0) * Math.PI) / 180,
});

const tapsFor = (sourcePerPixel: number): number => (sourcePerPixel <= 1.05 ? 1 : Math.min(8, Math.ceil(sourcePerPixel - 0.05)));

const needsTreatment = (item: Treatment): boolean =>
  !!item.chroma || !!item.look || !gradeIsNeutral(item.color) || !curvesAreNeutral(item.color?.curves) || !!item.effects?.some((e) => !e.off)
  || (!!item.keys && Object.keys(item.keys).some((k) => k.startsWith('color:')));

function gradeWithKeys(color: Grade | undefined, keys: Keyframes | undefined, local: number): Grade | undefined {
  const moving = keys ? Object.keys(keys).filter((k) => k.startsWith('color:') && keys[k].length > 0) : [];
  if (moving.length === 0) return color;
  const grade: Record<string, unknown> = { ...color };
  for (const key of moving) grade[key.slice(6)] = animated(keys, key, local, 0);
  return grade as Grade;
}

function effectValues(effect: EffectInstance, keys: Keyframes | undefined, local: number): EffectInstance['p'] {
  const prefix = `fx:${effect.id}:`;
  const moving = keys ? Object.keys(keys).filter((k) => k.startsWith(prefix) && keys[k].length > 0) : [];
  if (moving.length === 0) return effect.p;
  const values = { ...effect.p };
  for (const key of moving) values[key.slice(prefix.length)] = animated(keys, key, local, 0);
  return values;
}

/** The box behind a text only fades, while its letters move. */
function boxMotion(anim: Animations | undefined, local: number, length: number): Readonly<Motion> {
  const inTime = anim?.in ? Math.min(0.3, anim.in.duration) : 0;
  const outTime = anim?.out ? Math.min(0.3, anim.out.duration) : 0;
  const opacity = fadeGain(local, length, inTime, outTime);
  return opacity >= 1 ? REST : { ...REST, opacity };
}

/** When each word is spoken, relative to the start of its caption. */
export function wordTimes(cue: { text: string; words?: { s: number; e: number; w: string }[]; start?: number }, count: number, length: number): { s: number; e: number }[] {
  if (cue.words && cue.words.length === count) return cue.words.map((w) => ({ s: w.s, e: w.e }));
  const words = cue.text.split(/\s+/).filter(Boolean);
  const weights = Array.from({ length: count }, (_, i) => (words[i]?.length ?? 4) + 2);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let at = 0;
  return weights.map((w) => {
    const s = (at / total) * length;
    at += w;
    return { s, e: (at / total) * length };
  });
}
