/** Draws what is see-through or glows. Has to come after the solid things of the same world. */
import type { Assets } from "./assets";
import { Program, shape } from "./gl";
import {
  BURSTS, FLAMES, PAPERS, PUFFS, SPARKS, TRAIL, domeFragment, domeVertex, fireworkFragment, fireworkVertex, flameFragment, flameVertex,
  glassFragment, glassVertex, paperFragment, paperVertex, smokeFragment, smokeVertex, snowFragment, snowVertex,
} from "./shaders/effects";
import { DOME, GROUND, SCALE, chance, mix } from "./space";
import type { Level, Stage } from "./stage";

/** Weather under the glass. `fall` and `swirl` only ever grow; `pace` tells how fast they do, which is the wind. */
export type Weather = { fall: number; swirl: number; pace: [fall: number, swirl: number]; storm: number };
/** One rocket. It bursts at age 0 and rises during the second before. */
export type Burst = { at: [number, number, number]; age: number; color: number[]; second: number[]; kind: 0 | 1 | 2 | 3; size: number };

const FLAKES = 9000, CALM = 0.26; // the share of flakes that are in the air when nobody shakes the globe
const SHUTTER = 1 / 40;

function dome() {
  const around = 72, down = 40, places: number[] = [], index: number[] = [];
  const end = Math.acos((GROUND.y - DOME.center.y) / DOME.radius);
  for (let j = 0; j <= down; j++) {
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2, b = (j / down) * end;
      places.push(Math.sin(b) * Math.sin(a), Math.cos(b), Math.sin(b) * Math.cos(a));
      if (i < around && j < down) {
        const k = j * (around + 1) + i;
        index.push(k, k + around + 1, k + around + 2, k, k + around + 2, k + 1);
      }
    }
  }
  return { places: new Float32Array(places), index: new Uint16Array(index) };
}

/** Four random numbers for each of many things, the same ones for every corner. */
const dice = (count: number, seed: number, corners: number) => new Float32Array(count * corners * 4).map((_, k) => chance((Math.floor(k / 4 / corners) * 4 + (k % 4)) * 3 + seed));
/** Many little squares in one go. Drawing them one by one takes some computers very long. */
const squares = (count: number) => new Uint16Array(count * 6).map((_, k) => Math.floor(k / 6) * 4 + [0, 1, 2, 2, 1, 3][k % 6]);

export class Effects {
  private readonly programs: Record<"dome" | "glass" | "flame" | "snow" | "firework" | "paper" | "smoke", Program>;
  private readonly shell: { id: WebGLVertexArrayObject; count: number };
  private readonly flakes: WebGLVertexArrayObject;
  private readonly sparks: WebGLVertexArrayObject;
  private readonly papers: WebGLVertexArrayObject;
  private readonly nothing: WebGLVertexArrayObject;
  private readonly flames = new Float32Array(FLAMES * 4);
  private readonly bursts = new Float32Array(BURSTS * 12);
  private readonly largest: number;
  /** How many pixels a metre covers, seen from a metre away. */
  pixels = 1000;
  /** Size of the picture in pixels. */
  width = 1600;
  height = 900;

  constructor(private readonly gl: WebGL2RenderingContext, private readonly stage: Stage, assets: Assets) {
    const { bones, lights } = assets.about;
    const make = (name: string, vertex: string, fragment: string) => new Program(gl, name, vertex, fragment);
    this.programs = {
      dome: make("dome", domeVertex, domeFragment),
      glass: make("glass", glassVertex(bones.length), glassFragment),
      flame: make("flame", flameVertex, flameFragment),
      snow: make("snow", snowVertex, snowFragment),
      firework: make("firework", fireworkVertex, fireworkFragment),
      paper: make("paper", paperVertex, paperFragment),
      smoke: make("smoke", smokeVertex, smokeFragment),
    };
    this.programs.glass.use({ uOrigin: assets.about.origin, uExtent: assets.about.extent });
    this.programs.dome.use({ uDome: [...DOME.center.toArray(), DOME.radius], uGround: GROUND.y });
    const { places, index } = dome();
    this.shell = { id: shape(gl, [{ at: 0, data: places, size: 3, type: gl.FLOAT }], index), count: index.length };
    this.flakes = shape(gl, [{ at: 0, data: dice(FLAKES, 11, 4), size: 4, type: gl.FLOAT }], squares(FLAKES));
    this.sparks = shape(gl, [{ at: 0, data: dice(SPARKS, 5, TRAIL), size: 4, type: gl.FLOAT }]);
    this.papers = shape(gl, [{ at: 0, data: dice(PAPERS, 71, 4), size: 4, type: gl.FLOAT }, { at: 1, data: dice(PAPERS, 7001, 4), size: 4, type: gl.FLOAT }], squares(PAPERS));
    this.nothing = gl.createVertexArray()!;
    this.largest = (gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array)[1];
    const [x, y, z] = lights.fire[0];
    const hearth = [[-0.02, -0.05, -0.19, 0.42], [0.06, -0.10, -0.06, 0.52], [0.10, -0.12, 0.07, 0.47], [0.02, -0.06, 0.17, 0.38], [0.16, -0.16, 0.0, 0.30], [-0.04, 0.0, 0.03, 0.46]];
    hearth.forEach(([a, b, c, high], k) => this.flames.set([x + a, y + b - 0.06, z + c, high], k * 4));
    lights.candles.forEach(([a, b, c], k) => this.flames.set([a, b - 0.012, c, 0.075], (hearth.length + k) * 4));
  }

  private see(level: Level) {
    return { ...this.stage.see(level), uPixels: this.pixels * SCALE ** level.step, uLargest: this.largest, uRoomView: this.stage.roomView, uYardView: this.stage.yardView };
  }

  /** `over`: covers what is behind it. `add`: only makes it brighter. */
  private blend(how: "over" | "add" | "none") {
    const { gl } = this;
    if (how === "none") gl.disable(gl.BLEND);
    else {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, how === "over" ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE_MINUS_SRC_COLOR);
    }
    gl.depthMask(how === "none");
  }

  private done() {
    this.blend("none");
    this.gl.disable(this.gl.CULL_FACE);
  }

  dome(level: Level, within: boolean) {
    const { gl, shell } = this;
    this.programs.dome.use({ ...this.see(level), uWithin: within, uParent: this.stage.nests[level.step < -1 ? 0 : 1].elements });
    gl.bindVertexArray(shell.id);
    this.blend("over");
    gl.enable(gl.CULL_FACE);
    for (const side of within ? [gl.FRONT] : [gl.FRONT, gl.BACK]) {
      gl.cullFace(side);
      gl.drawElements(gl.TRIANGLES, shell.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.cullFace(gl.BACK);
    this.done();
  }

  /** Window panes (zone "room"), icicles ("outside") or goblets ("props" and "balcony"). */
  glass(level: Level, zone: "room" | "props" | "balcony" | "outside") {
    this.programs.glass.use({ ...this.see(level), uPane: zone === "room" });
    this.gl.bindVertexArray(this.stage.assets.world);
    this.blend("over");
    this.stage.glasses(zone, level);
    this.done();
  }

  fires(level: Level) {
    const { gl } = this;
    if (!this.stage.sees(level, -3.6, 0.8, -0.6, 1.1)) return;
    this.programs.flame.use({ ...this.see(level), uFlame: this.flames });
    gl.bindVertexArray(this.nothing);
    this.blend("add");
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, FLAMES);
    this.done();
  }

  snow(level: Level, { fall, swirl, pace, storm }: Weather, share = 1) {
    const { gl } = this;
    this.programs.snow.use({ ...this.see(level), uFall: fall, uSwirl: swirl, uPace: pace.map((p) => p * SHUTTER), uStorm: storm, uAspect: this.width / this.height, uHeight: this.height });
    gl.bindVertexArray(this.flakes);
    this.blend("over");
    gl.drawElements(gl.TRIANGLES, Math.floor(FLAKES * share * mix(CALM, 1, storm)) * 6, gl.UNSIGNED_SHORT, 0);
    this.done();
  }

  fireworks(level: Level, bursts: Burst[]) {
    if (!bursts.length) return;
    const { gl } = this;
    const count = Math.min(BURSTS, bursts.length);
    for (let k = 0; k < count; k++) {
      const { at, age, color, second, kind, size } = bursts[k];
      this.bursts.set([...at, age, ...color, kind, ...second, size], k * 12);
    }
    this.programs.firework.use({ ...this.see(level), uBurst: this.bursts });
    gl.bindVertexArray(this.sparks);
    this.blend("add");
    gl.drawArraysInstanced(gl.POINTS, 0, SPARKS * TRAIL, count);
    this.done();
  }

  confetti(level: Level, age: number) {
    if (age < 0) return;
    const { gl } = this;
    this.programs.paper.use({ ...this.see(level), uAge: age });
    gl.bindVertexArray(this.papers);
    this.blend("none");
    gl.drawElements(gl.TRIANGLES, PAPERS * 6, gl.UNSIGNED_SHORT, 0);
    this.done();
  }

  smoke(level: Level) {
    const { gl } = this;
    if (!this.stage.sees(level, -3.6, 7.8, -0.5, 2.6)) return;
    this.programs.smoke.use({ ...this.see(level), uRight: level.right.toArray(), uUp: level.up.toArray() });
    gl.bindVertexArray(this.nothing);
    this.blend("over");
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, PUFFS);
    this.done();
  }
}
