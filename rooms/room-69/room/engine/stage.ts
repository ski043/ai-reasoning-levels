/** Draws the room, the giant room around it and the tiny room on its table. */
import { Frustum } from "three/src/math/Frustum.js";
import { Sphere } from "three/src/math/Sphere.js";
import type { Assets, Chunk } from "./assets";
import { Program, texture, type Texture } from "./gl";
import { BULBS } from "./shaders/common";
import { KINDS, worldFragment, worldVertex } from "./shaders/world";
import { Skeleton } from "./skeleton";
import { LARGER, Matrix4, Quaternion, SCALE, SMALLER, Vector3, clamp, mix } from "./space";

/** How the scene is lit at this moment. */
export type Mood = {
  time: number;
  lamp: number;
  stars: number;
  fire: number;
  flash: [number, number, number];
  cool: number;
};

/** All that is different from one moment to the next. Large worlds are slow: they show an earlier moment. */
export type Moment = { mood: Mood; bones: Float32Array };

/** An eye: where it is, where it looks, and how large its owner is. */
export type Eye = { position: Vector3; turn: Quaternion; fov: number; aspect: number; size: number };

export type Level = {
  step: number;
  matrix: Matrix4;
  view: Matrix4;
  eye: Vector3;
  right: Vector3;
  up: Vector3;
  frustum: Frustum;
  haze: number;
  moment: Moment;
};

/** What one can look through: the glass front and the skylight. */
const OPENINGS = [
  [[-3.3, 0, 3], [3.3, 0, 3], [3.3, 2.55, 3], [-3.3, 2.55, 3]],
  [[-3.3, 2.5, 3], [3.3, 2.5, 3], [3.3, 3.9, 0.9], [-3.3, 3.9, 0.9]],
].map((corners) => corners.map((corner) => new Vector3(...corner)));
const COLORS = { fire: [1.0, 0.42, 0.11], cool: [0.40, 0.62, 1.0], warm: [1.0, 0.60, 0.26] };
const INSIDE = new Set(["room", "props"]);

export class Stage {
  readonly skeleton: Skeleton;
  readonly bulbs = new Float32Array(BULBS * 4);
  readonly bulbColors = new Float32Array(BULBS * 3);
  /** How the globe stands on the table, in each world: from the smallest to the largest. */
  readonly nests = [SMALLER.clone(), SMALLER.clone(), LARGER.clone(), LARGER.clone()];
  readonly levels: Level[] = [];
  readonly projection = new Matrix4();
  roomView: Texture;
  yardView: Texture;
  private readonly blank: Texture;
  private readonly program: Program;
  private readonly frame: WebGLFramebuffer;
  private readonly depth: WebGLRenderbuffer;
  private readonly chunks: Record<Chunk["layer"], Chunk[]> = { solid: [], glass: [], doll: [] };
  private readonly body: [number, number];
  private readonly arms: [number, number];
  private readonly dollBones: [number, number];
  private readonly sphere = new Sphere();
  /** Moves the middle of the picture to the side, to leave room for a title. */
  shift = 0;
  /** How far things may have flown from where they belong. */
  looseness = 0.4;
  private readonly portrait = 256;

  /** `weak`: there is no graphics card, so large things are drawn a little more coarsely. */
  constructor(readonly gl: WebGL2RenderingContext, readonly assets: Assets, readonly prints: Texture, private readonly weak: boolean) {
    const { about } = assets;
    this.skeleton = new Skeleton(about.bones);
    about.chunks.forEach((chunk) => this.chunks[chunk.layer].push(chunk));
    this.body = [this.skeleton.number("body"), this.skeleton.number("leg_right")];
    this.arms = [this.skeleton.number("arm_left"), this.skeleton.number("hand_right")];
    this.dollBones = [this.skeleton.number("body"), this.skeleton.number("hand_right")];
    // the same lamps, with the same power, as in art/bake.py
    const lamps = about.lights.lamps.map((at) => (at[0] === 0 ? { at, power: 150, radius: 0.14, color: [1, 0.8, 0.56] } : { at, power: at[0] < 3 ? 16 : 7, radius: 0.03, color: [1, 0.7, 0.4] }));
    const pendant = lamps.find((lamp) => lamp.at[0] === 0)!;
    const sun = new Vector3().fromArray(pendant.at).applyMatrix4(LARGER);
    lamps.push({ ...pendant, at: sun.toArray(), power: 150 * SCALE ** 2, radius: 0.14 * SCALE });
    lamps.slice(0, BULBS).forEach((lamp, k) => {
      this.bulbs.set([...lamp.at, lamp.radius], k * 4);
      this.bulbColors.set(lamp.color.map((c) => (c * lamp.power) / (4 * Math.PI ** 2)), k * 3);
    });
    this.program = new Program(gl, "world", worldVertex(about.bones.length), worldFragment(about.materials.length));

    const surface = new Float32Array(about.materials.length * 4), nature = new Float32Array(about.materials.length * 4);
    about.materials.forEach((m, k) => {
      surface.set([assets.surfaces.layers.get(m.surface)!, m.relief, m.rough, m.metal ?? 0], k * 4);
      nature.set([m.sheen ?? 0, m.sparkle ?? 0, m.kind ? KINDS.indexOf(m.kind) : 0, 0], k * 4);
    });
    this.program.use({ uSurface: surface, uNature: nature, uOrigin: about.origin, uExtent: about.extent });

    const cube = (size: number) => {
      const made = texture(gl, gl.TEXTURE_CUBE_MAP, { min: gl.LINEAR_MIPMAP_LINEAR });
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.log2(size) + 1, gl.R11F_G11F_B10F, size, size);
      return made;
    };
    this.roomView = cube(this.portrait);
    this.yardView = cube(this.portrait);
    this.blank = cube(1);
    this.frame = gl.createFramebuffer()!;
    this.depth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, this.portrait, this.portrait);
    for (let step = -2; step <= 2; step++) this.levels.push({ step, matrix: new Matrix4(), view: new Matrix4(), eye: new Vector3(), right: new Vector3(), up: new Vector3(), frustum: new Frustum(), haze: 0, moment: { mood: { time: 0, lamp: 1, stars: 0, fire: 1, flash: [0, 0, 0], cool: 1 }, bones: this.skeleton.data } });
  }

  /** The strength of each group of lights that was baked. */
  light(mood: Mood) {
    const { scales } = this.assets.light;
    const glow = scales["light-glow"];
    return {
      uLamp: mood.lamp,
      uFire: COLORS.fire.map((c) => c * mood.fire * 2.2),
      uCool: COLORS.cool.map((c) => c * mood.cool),
      uWarm: COLORS.warm,
      uFlash: mood.flash,
      uAmbient: [0.010, 0.013, 0.024],
      uLampScale: scales["light-lamps"],
      uGlowScale: glow,
      uFlashScale: scales["light-rest"][0],
      uBulb: this.bulbs,
      uBulbColor: this.bulbColors,
      uTime: mood.time,
      uStars: mood.stars,
      uHazeColor: [mix(0.016, 0.125, mood.lamp), mix(0.026, 0.115, mood.lamp), mix(0.062, 0.14, mood.lamp)],
    };
  }

  /** Works out, for every world, where it lies as seen by this eye. */
  aim(eye: Eye, near: number, far: number) {
    const camera = new Matrix4().compose(eye.position, eye.turn, new Vector3(1, 1, 1)).invert();
    const top = near * Math.tan((eye.fov * Math.PI) / 360);
    const wide = top * eye.aspect;
    this.projection.makePerspective(-wide * (1 + this.shift), wide * (1 - this.shift), top, -top, near, far);
    const through = new Matrix4().multiplyMatrices(this.projection, camera);
    this.levels.forEach((level) => {
      const [inner, innermost, outer, outermost] = [this.nests[1], this.nests[0], this.nests[2], this.nests[3]];
      const path = [[inner, innermost], [inner], [], [outer], [outer, outermost]][level.step + 2];
      level.matrix.identity();
      path.forEach((nest) => level.matrix.multiply(nest));
      level.view.multiplyMatrices(through, level.matrix);
      const back = level.matrix.clone().invert();
      level.eye.copy(eye.position).applyMatrix4(back);
      level.right.set(1, 0, 0).applyQuaternion(eye.turn).transformDirection(back);
      level.up.set(0, 1, 0).applyQuaternion(eye.turn).transformDirection(back);
      level.frustum.setFromProjectionMatrix(level.view);
      // the air gets thicker with every world further out, measured by the size of the one who looks
      const steps = level.step - Math.log(eye.size) / Math.log(SCALE);
      const [a, b, c] = [Math.log(0.0017), Math.log(0.062), Math.log(0.15)];
      level.haze = Math.exp(steps < 1 ? mix(a, b, steps) : mix(b, c, clamp(steps - 1)));
    });
  }

  level(step: number) {
    return this.levels[step + 2];
  }

  /** What every program has to know about the world it draws. */
  see(level: Level) {
    return { ...this.light(level.moment.mood), uView: level.view.elements, uEye: level.eye.toArray(), uHaze: level.haze, uBone: level.moment.bones };
  }

  sees(level: Level, x: number, y: number, z: number, radius: number) {
    this.sphere.center.set(x, y, z);
    this.sphere.radius = radius;
    return level.frustum.intersectsSphere(this.sphere);
  }

  indoors(p: Vector3) {
    return Math.abs(p.x) < 3.6 && p.z > -3 && p.z < 3.16 && p.y > 0 && p.y < 3.9 - Math.max(0, p.z - 0.9) * 0.6667;
  }

  /** The part of the picture that the windows of this room cover, in pixels. Nothing if they are out of sight. */
  windowArea(level: Level, width: number, height: number): [x: number, y: number, width: number, height: number] | null {
    let [x0, y0, x1, y1] = [1, 1, -1, -1];
    const e = level.view.elements;
    for (const corners of OPENINGS) {
      const seen = corners.map(({ x, y, z }) => [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[3] * x + e[7] * y + e[11] * z + e[15]]);
      seen.forEach((a, k) => {
        const b = seen[(k + 1) % seen.length], least = 0.01;
        const points = a[2] > least ? [a] : [];
        if (a[2] > least !== b[2] > least) {
          const t = (least - a[2]) / (b[2] - a[2]);
          points.push([mix(a[0], b[0], t), mix(a[1], b[1], t), least]);
        }
        for (const [x, y, w] of points) {
          x0 = Math.min(x0, x / w); x1 = Math.max(x1, x / w);
          y0 = Math.min(y0, y / w); y1 = Math.max(y1, y / w);
        }
      });
    }
    [x0, y0, x1, y1] = [x0, y0, x1, y1].map((v) => clamp(v, -1, 1));
    if (x1 <= x0 || y1 <= y0) return null;
    const left = Math.max(0, Math.floor((x0 * 0.5 + 0.5) * width) - 1), low = Math.max(0, Math.floor((y0 * 0.5 + 0.5) * height) - 1);
    return [left, low, Math.ceil((x1 * 0.5 + 0.5) * width) + 1 - left, Math.ceil((y1 * 0.5 + 0.5) * height) + 1 - low];
  }

  /** Prepares the program; call before drawing `solids`. */
  ready(simple = false) {
    const { surfaces, light, mural } = this.assets;
    this.gl.bindVertexArray(this.assets.world);
    this.program.use({
      uColor: surfaces.color, uRelief: surfaces.relief,
      uLampMap: light.lamps, uGlowMap: light.glow, uRestMap: light.rest,
      uMural: mural, uPrints: this.prints,
      uRoomView: this.roomView, uYardView: this.yardView,
      uSimple: simple, uUnmapped: false,
    });
  }

  /** Draws the solid things of one world. `fine: false` leaves out small things, `toy` draws only a coarse version. */
  solids(level: Level, { zones, toy = false, fine = !toy, doll = "none", away }: { zones?: (zone: string) => boolean; toy?: boolean; fine?: boolean; doll?: "none" | "arms" | "whole"; away?: Vector3 | null } = {}) {
    const { gl, program } = this;
    program.use(this.see(level));
    program.set("uAbsent", [-1, -1]);
    for (const chunk of this.chunks.solid) {
      if ((!fine && chunk.fine) || (zones && !zones(chunk.zone))) continue;
      const margin = chunk.zone === "props" || chunk.zone === "balcony" ? this.looseness : 0.4;
      if (!this.sees(level, chunk.center[0], chunk.center[1], chunk.center[2], chunk.radius + margin)) continue;
      // bristles are visible from both sides; they lie in random order, so a toy tree is simply the first few of them
      if (chunk.tree) gl.disable(gl.CULL_FACE);
      else gl.enable(gl.CULL_FACE);
      const coarse = toy || (this.weak && !chunk.fine);
      const [first, count] = !coarse ? [chunk.first, chunk.count] : (chunk.coarse ?? [chunk.first, Math.floor(chunk.count * (toy ? 0.12 : 0.24)) * 3]);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
    }
    gl.enable(gl.CULL_FACE);
    if (doll === "arms" && away) program.set("uView", new Matrix4().makeTranslation(away.x, away.y, away.z).premultiply(level.view).elements);
    if (doll !== "none") this.doll(doll === "whole", toy);
    gl.disable(gl.CULL_FACE);
  }

  private doll(whole: boolean, toy: boolean) {
    const { gl, program } = this;
    const draw = (absent: [number, number]) => {
      program.set("uAbsent", absent);
      for (const chunk of this.chunks.doll) {
        const [first, count] = (toy && chunk.coarse) || [chunk.first, chunk.count];
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
      }
    };
    program.set("uUnmapped", true);
    if (toy) draw([-1, -1]);
    else {
      if (whole) draw(this.arms);
      gl.disable(gl.CULL_FACE); // one can look into the mittens
      draw(this.body);
    }
    program.set("uUnmapped", false);
  }

  /** Glass things such as goblets and window panes, for a program that knows how to draw them. */
  glasses(zone: string, level: Level) {
    for (const chunk of this.chunks.glass) {
      if (chunk.zone === zone && this.sees(level, chunk.center[0], chunk.center[1], chunk.center[2], chunk.radius + 0.4)) {
        this.gl.drawElements(this.gl.TRIANGLES, chunk.count, this.gl.UNSIGNED_INT, chunk.first * 4);
      }
    }
  }

  isInside = (zone: string) => INSIDE.has(zone);

  /** Paints one side of the two reflection pictures. `side` runs from 0 to 11. */
  reflect(side: number, mood: Mood) {
    const { gl, portrait } = this;
    const yard = side >= 6;
    const face = side % 6;
    const target = yard ? this.yardView : this.roomView;
    const looks: [number[], number[]][] = [[[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]]];
    const position = yard ? new Vector3(0, 2.2, 7.4) : new Vector3(0, 1.55, 0.3);
    const [ahead, above] = looks[face].map((v) => new Vector3(...v));
    const turn = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(position, position.clone().add(ahead), above));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, target.id, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    gl.viewport(0, 0, portrait, portrait);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearColor(0.01, 0.015, 0.04, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const eye: Eye = { position, turn, fov: 90, aspect: 1, size: 1 };
    // while a picture is painted, it must not be read from
    const real = [this.roomView, this.yardView];
    this.roomView = this.yardView = this.blank;
    this.levels.forEach((level) => (level.moment = { mood, bones: this.skeleton.data }));
    this.ready(true);
    [this.roomView, this.yardView] = real;
    this.program.set("uReflection", true);
    this.nests.forEach((nest, k) => nest.copy(k < 2 ? SMALLER : LARGER));
    this.aim(eye, 2, 4000);
    this.solids(this.level(1), { zones: this.isInside, doll: "whole" });
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.aim(eye, 0.05, 60);
    this.solids(this.level(0));
    this.program.use().set("uReflection", false);
    if (face === 5) {
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, target.id);
      gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    }
  }
}
