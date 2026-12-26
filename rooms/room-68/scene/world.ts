import * as THREE from "three";
import type { Night } from "@/lib/booking/types";
import { loadAssets } from "./assets";
import { Cat } from "./cat";
import { Clockwork } from "./clockwork";
import { Fireworks } from "./fireworks";
import { Materials, build } from "./materials";
import { buildBalloon } from "./balloon";
import { buildNight } from "./night";
import { type Piece, buildParty } from "./party";
import { Plan, type Spot } from "./plan";
import { Renderer, directOnly } from "./render";
import { shared } from "./shared";
import type { Sound } from "./sound";
import { type Mode, REST, StoryTime, smooth } from "./time";
import { EYE, type Thing, Walker } from "./walk";

export interface Place {
  id: string;
  name: string;
  spot: Spot;
  target: [number, number, number];
}

export const PLACES: Place[] = [
  { id: "clock", name: "The clock", spot: { x: 0, z: 1.6 }, target: [0, 2.45, -4.5] },
  { id: "button", name: "The red button", spot: { x: 0.0, z: -2.75 }, target: [0, 1.0, -3.72] },
  { id: "champagne", name: "The champagne", spot: { x: -1.42, z: -2.0 }, target: [-2.3, 1.22, -2.62] },
  { id: "fire", name: "The fireside", spot: { x: -2.35, z: 0.35 }, target: [-4.7, 1.15, 0] },
  { id: "bed", name: "The bed", spot: { x: 0.35, z: 0.2 }, target: [0, 1.25, 3.6] },
  { id: "desk", name: "The desk", spot: { x: 3.35, z: 0.75 }, target: [4.8, 1.45, 1.75] },
  { id: "balcony", name: "The balcony", spot: { x: 3.1, z: -5.95 }, target: [-6, 4.6, -40] },
];

export interface WorldEvents {
  onProgress: (share: number) => void;
  onHover: (label: string | null, x: number, y: number) => void;
  onMode: (mode: Mode) => void;
  onLamps: (on: boolean) => void;
  onDesk: () => void;
  onTelescope: (looking: boolean) => void;
}

const FOV = 60;

/** Where the eye goes at the telescope, where its front lens is, and which way it points. */
const EYEPIECE = new THREE.Vector3(1.64, 1.215, -6.065);
const FRONT_LENS = new THREE.Vector3(1.92, 1.43, -7.06);
const AIM = { yaw: -0.233, pitch: 0.150 };

export class World {
  readonly time = new StoryTime();
  readonly walker: Walker;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.04, 2600);
  private readonly renderer: Renderer;
  private readonly fireworks: Fireworks;
  private readonly pieces: Piece[] = [];
  private readonly clockwork: Clockwork;
  private readonly cat: Cat;
  private readonly watch: ResizeObserver;
  private frame = 0;
  private last = 0;
  private now = 0;
  private entered = false;
  private telescope = 0;
  private looking = false;
  /** Which way the guest was facing before they bent down to the telescope. */
  private facing: { yaw: number; pitch: number } | null = null;
  private light = 0;
  private changed = 0;
  /** Set by tests and by the reduced motion setting. */
  paused = false;

  static async create(canvas: HTMLCanvasElement, nights: Night[], sound: Sound, events: WorldEvents): Promise<World> {
    return new World(canvas, await World.prepare(canvas, events), nights, sound, events).ready();
  }

  private static async prepare(canvas: HTMLCanvasElement, events: WorldEvents) {
    const probe = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance", stencil: false });
    if (!probe) throw new Error("This browser cannot show 3D graphics.");
    await Promise.all(["44px Federo", '500 23px "Alegreya Sans"', 'italic 25px "Alegreya Sans"', '700 23px "Alegreya Sans"'].map((f) => document.fonts.load(f)));
    const anisotropy = probe.getExtension("EXT_texture_filter_anisotropic");
    const most = anisotropy ? (probe.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number) : 1;
    return loadAssets(most, events.onProgress);
  }

  private constructor(private readonly canvas: HTMLCanvasElement, assets: Awaited<ReturnType<typeof loadAssets>>, nights: Night[], private readonly sound: Sound, private readonly events: WorldEvents) {
    this.renderer = new Renderer(canvas, this.scene, this.camera);
    const materials = new Materials(assets, this.renderer.mirror);
    // Near things first, the sky last: what is hidden need not be painted.
    ["furn", "arch", "balcony"].forEach((group, i) => {
      const part = build(assets, group, (name) => materials.baked(name, group));
      part.traverse((o) => { o.renderOrder = i - 9; });
      this.scene.add(part);
    });
    for (const group of ["shine", "clear"]) this.scene.add(build(assets, group, (name) => materials.get(name)));

    this.fireworks = new Fireworks();
    const { far, snow } = buildNight();
    directOnly(snow);
    this.scene.add(far, snow, this.fireworks.object);

    this.clockwork = new Clockwork(assets, materials, nights);
    this.scene.add(this.clockwork.object);
    for (const piece of [...buildParty(assets, materials, this.clockwork.doorOpen), buildBalloon()]) {
      if (piece.small) directOnly(piece.object);
      this.pieces.push(piece);
      this.scene.add(piece.object);
    }
    this.cat = new Cat(assets, materials);
    this.scene.add(this.cat.object);

    const plan = new Plan(() => [this.clockwork.doors[0].value > 0.6, this.clockwork.doors[1].value > 0.6]);
    this.walker = new Walker(canvas, this.camera, plan, this.things());
    directOnly(this.walker.marker);
    this.scene.add(this.walker.marker);
    this.walker.onHover = events.onHover;
    this.walker.onStep = (ground) => sound.step(ground);
    this.walker.onEscape = () => this.leaveTelescope();
    this.walker.jump({ x: 0, z: 1.85 }, 0, 0.13);

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.time.calm = this.walker.calm = calm.matches;
    this.time.onChange = (mode) => {
      sound.mode(mode);
      events.onMode(mode);
    };
    sound.score(this.fireworks.cues());
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(canvas);
    this.resize();
  }

  private async ready(): Promise<this> {
    this.simulate(0);
    await this.renderer.compile();
    this.renderer.reflect(true);
    this.renderer.reflect(true);
    this.renderer.render(0);
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
    return this;
  }

  private resize(): void {
    this.renderer.resize(this.canvas.clientWidth, this.canvas.clientHeight);
    // On a narrow window look wider, so that the clock still fits.
    this.camera.userData.fov = this.camera.aspect < 1.3 ? Math.min(84, FOV * (1.3 / this.camera.aspect) ** 0.6) : FOV;
  }

  private things(): Thing[] {
    const fixed = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
      const box = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
      return () => box;
    };
    const clock = this.clockwork;
    const lamps = {
      label: () => (clock.lampsOn ? "Turn the lights off" : "Turn the lights on"),
      reach: 2.6,
      use: () => this.setLamps(!clock.lampsOn),
    };
    const door = (side: 0 | 1): Thing => {
      const x = side ? 3.75 : -3.75;
      const shut = new THREE.Box3(new THREE.Vector3(x - 0.75, 0, -4.8), new THREE.Vector3(x + 0.75, 2.66, -4.62));
      const leaves = [-0.75, 0.75].map((d) => new THREE.Box3(new THREE.Vector3(x + d - 0.05, 0.02, -4.70), new THREE.Vector3(x + d + 0.05, 2.66, -3.96)));
      const camera = this.camera;
      return {
        id: `door${side}`,
        get stand() {
          return { x, z: camera.position.z < -4.75 ? -5.5 : -3.6 };
        },
        label: () => (clock.doors[side].target > 0.5 ? "Close the balcony doors" : "Open the balcony doors"),
        box: () => {
          if (clock.doors[side].target < 0.5) return shut;
          const near = Math.abs(this.camera.position.x - (x - 0.75)) < Math.abs(this.camera.position.x - (x + 0.75)) ? 0 : 1;
          return leaves[near];
        },
        reach: 2.6,
        use: () => {
          const open = clock.doors[side].target > 0.5;
          if (open && Math.abs(this.walker.body.x - x) < 1.0 && this.walker.body.z < -3.7 && this.walker.body.z > -5.3) return;
          clock.doors[side].target = open ? 0 : 1;
          this.sound.door(!open);
        },
      };
    };
    const catBox = new THREE.Box3();
    const desk = { label: () => "Reserve this room", reach: 2.4, stand: { x: 3.35, z: 0.95 }, use: () => this.events.onDesk() };
    return [
      {
        id: "button", box: fixed(-0.17, 0.92, -3.9, 0.17, 1.2, -3.52), stand: { x: 0, z: -2.8 }, reach: 2.3,
        label: () => (this.time.mode === "still" ? "Press the button" : null),
        use: () => this.press(),
      },
      { id: "switch-bed", box: fixed(-2.82, 1.16, 4.36, -2.62, 1.40, 4.52), stand: { x: -2.6, z: 3.5 }, ...lamps },
      { id: "switch-door", box: fixed(4.70, 1.16, -4.52, 4.90, 1.40, -4.36), stand: { x: 4.62, z: -3.55 }, ...lamps },
      door(0), door(1),
      {
        id: "cat", reach: 2.4, label: () => (this.time.mode === "still" ? "Pet the cat" : "Pet the cat, who has seen this before"),
        box: () => catBox.setFromCenterAndSize(this.cat.centre, new THREE.Vector3(0.5, 0.46, 0.34)),
        stand: { x: 1.75, z: -0.75 },
        use: () => {
          this.cat.pet();
          this.sound.purr();
        },
      },
      {
        id: "gramophone", box: fixed(3.05, 0.86, 3.95, 3.75, 1.75, 4.45), stand: { x: 3.3, z: 3.3 }, reach: 2.2,
        label: () => (this.time.mode === "still" ? "Push the record" : null),
        use: () => {
          clock.pushRecord();
          this.sound.record();
        },
      },
      {
        id: "telescope", box: fixed(1.45, 0.95, -6.95, 2.0, 1.55, -6.1), stand: { x: 1.75, z: -5.7 }, reach: 1.7,
        label: () => (this.looking ? null : "Look through the telescope"),
        use: () => this.useTelescope(),
      },
      { id: "book", box: fixed(4.26, 0.77, 1.45, 4.70, 0.90, 2.05), ...desk, label: () => "Sign the guest book" },
      { id: "board", box: fixed(4.90, 1.60, 1.05, 5.0, 2.64, 2.45), ...desk, label: () => "See the free nights" },
      {
        id: "bell", box: fixed(4.26, 0.77, 0.98, 4.62, 1.02, 1.32), stand: { x: 3.35, z: 0.95 }, reach: 2.2,
        label: () => "Reserve this room", use: () => this.events.onDesk(),
      },
    ];
  }

  /** Lets the visitor in. */
  enter(): void {
    this.entered = true;
    this.walker.enabled = true;
    this.canvas.focus({ preventScroll: true });
  }

  setLamps(on: boolean): void {
    this.clockwork.lampsOn = on;
    this.sound.click(on);
    this.events.onLamps(on);
  }

  get lampsOn(): boolean {
    return this.clockwork.lampsOn;
  }

  press(): void {
    if (this.time.release()) this.sound.press();
  }

  setNights(nights: Night[]): void {
    this.clockwork.setNights(nights);
  }

  go(id: string): void {
    const place = PLACES.find((p) => p.id === id);
    if (!place) return;
    this.leaveTelescope();
    this.telescope = 0;
    if (id === "balcony") this.clockwork.doors[1].target = 1;
    const target = new THREE.Vector3(...place.target);
    const face = this.walker.facing(place.spot, target);
    if (this.walker.calm) this.walker.jump(place.spot, face.yaw, face.pitch);
    else this.walker.goTo(place.spot, () => {}, face);
  }

  private useTelescope(): void {
    this.looking = true;
    this.walker.held = true;
    this.walker.stop();
    this.events.onTelescope(true);
  }

  leaveTelescope(): void {
    if (!this.looking) return;
    this.looking = false;
    this.walker.held = false;
    // The glass goes dark at once, and the guest looks up the way they were facing.
    this.telescope = Math.min(this.telescope, 0.499);
    if (this.facing) this.walker.turnTo(this.facing.yaw, this.facing.pitch);
    this.facing = null;
    this.events.onTelescope(false);
  }

  private readonly tick = (stamp: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    const passed = (stamp - this.last) / 1000;
    this.last = stamp;
    if (this.paused) return;
    const dt = Math.min(0.1, Math.max(0, passed));
    this.simulate(dt);
    this.renderer.render(this.now);
    if (document.visibilityState === "visible") this.renderer.pace(passed);
  };

  /** Moves everything forward, without drawing. */
  simulate(dt: number): void {
    this.now += dt;
    const { camera, clockwork, time } = this;
    time.update(dt, this.now);
    this.pose(time.t, dt);
    this.walker.update(dt);

    if (!this.entered) {
      // Behind the welcome the camera breathes.
      const w = this.now * 0.16;
      camera.position.set(Math.sin(w) * 0.30, 1.60 + Math.sin(w * 1.7) * 0.03, 2.1 + Math.cos(w) * 0.14);
      camera.rotation.set(0.115, Math.sin(w + 0.6) * 0.045, 0, "YXZ");
    }
    this.throughTelescope(dt);
    this.renderer.look.rush = time.mode === "returning" ? smooth(0, 0.8, time.age) * (1 - smooth(4.4, 5.3, time.age)) : 0;
    camera.updateMatrixWorld();
    shared.uBody.value.set(camera.position.x, camera.position.y, camera.position.z);
    this.cat.update(dt, this.now, time.t, camera.position);
    this.sound.place(camera.position, clockwork.doorOpen[0].value, clockwork.doorOpen[1].value);

    // Shiny things reflect the room as it is lit now, not as it was.
    const light = shared.uLamp.value + shared.uLeft.value.r + shared.uRight.value.g * 1.7 + clockwork.doorOpen[0].value + clockwork.doorOpen[1].value * 1.3;
    if (Math.abs(light - this.light) > 0.01) this.changed = 14;
    this.light = light;
    if (this.changed > 0) {
      this.changed--;
      this.renderer.reflect(false);
    }
    // Eyes get used to the dark.
    const goal = 1.15 + 0.35 * (1 - Math.min(1, shared.uLamp.value * 1.4));
    const look = this.renderer.look;
    look.exposure += (goal - look.exposure) * (1 - Math.exp(-dt * (goal > look.exposure ? 1.1 : 5)));
  }

  /** Down to the eyepiece, a blink of darkness inside the tube, and out at the front lens. The same way back. */
  private throughTelescope(dt: number): void {
    const { camera, walker } = this;
    const before = this.telescope;
    const k = this.telescope = THREE.MathUtils.clamp(before + (this.looking ? dt : -dt) / 1.1, 0, 1);
    const outside = k >= 0.5;
    if (outside && !this.facing) {
      this.facing = { yaw: walker.yaw, pitch: walker.pitch };
      walker.turnTo(AIM.yaw, AIM.pitch);
    }
    if (k > 0) {
      if (outside) camera.position.copy(FRONT_LENS);
      else camera.position.set(walker.body.x, walker.body.y + EYE, walker.body.z).lerp(EYEPIECE, smooth(0, 0.5, k));
    }
    const wide = (camera.userData.fov as number | undefined) ?? FOV;
    const fov = outside ? 11 : wide;
    if (Math.abs(camera.fov - fov) > 0.001) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    this.renderer.look.lens = smooth(0.2, 0.48, k);
    this.renderer.look.iris = smooth(0.5, 1, k);
  }

  /** Puts the whole world at one moment of the story. */
  private pose(t: number, dt: number): void {
    shared.uStory.value = t;
    shared.uNow.value = this.now;
    this.fireworks.light(t, shared.uLeft.value, shared.uRight.value);
    const flicker = 0.88 + 0.12 * Math.sin(t * 11.3) * Math.sin(t * 7.1) + 0.06 * Math.sin(t * 23);
    shared.uFire.value.setRGB(1.0, 0.43, 0.13).multiplyScalar(flicker);
    const midnight = 1 - 0.93 * smooth(REST + 0.15, REST + 0.95, t) * (1 - smooth(21.5, 25.5, t));
    this.clockwork.update(dt, t, this.time.mode, midnight);
    for (const piece of this.pieces) piece.update?.(t);
  }

  /** For tests: stands still at one moment and draws it. */
  shoot(t: number, position?: [number, number, number], target?: [number, number, number]): void {
    this.paused = true;
    this.time.mode = t === REST ? "still" : "running";
    this.time.t = t;
    this.time.age = t - REST;
    this.pose(t, 1);
    if (position && target) {
      this.camera.position.set(...position);
      this.camera.rotation.order = "YXZ";
      this.camera.lookAt(...target);
    }
    this.camera.updateMatrixWorld();
    shared.uBody.value.copy(this.camera.position);
    this.cat.update(1, this.now, t, this.camera.position);
    this.renderer.look.exposure = 1.15 + 0.35 * (1 - Math.min(1, shared.uLamp.value * 1.4));
    this.renderer.reflect(true);
    this.renderer.reflect(true);
    this.renderer.render(1);
  }

  get stats() {
    const { render, memory } = this.renderer.gl.info;
    return { calls: render.calls, triangles: render.triangles, textures: memory.textures, scale: this.renderer.pixelScale };
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.watch.disconnect();
    this.walker.dispose();
    this.renderer.dispose();
  }
}
