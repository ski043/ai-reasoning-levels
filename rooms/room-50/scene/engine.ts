import * as THREE from "three";
import { Assets, buildGeometry, v3 } from "./assets";
import { makeBoardLights } from "./board";
import { damp, makeJellies, makeOtto, makeSchool, makeStar, makeWhale, smooth, type Parts } from "./creatures";
import { makeFire } from "./fire";
import { Flood, type Cue } from "./flood";
import { makeGreenery } from "./greenery";
import { glassMaterial, globeMaterial, jellyMaterial, lodger, makeShaft } from "./lamps";
import { BULB, FIRE, makeUniforms, SEA } from "./light";
import { makeOutside } from "./outside";
import { Post } from "./post";
import { FLOORS, makePrints, type Night } from "./prints";
import type { Noise, Sound } from "./sound";
import { Surfaces } from "./surfaces";
import { STATIONS, Touch, type Panel, type Station } from "./touch";
import { Guest } from "./walk";
import { makeBubble, makeWater } from "./water";

/** Something that can be picked up by the water, or by a finger. */
export type Thing = { group: THREE.Group; home: THREE.Vector3 };

/** How bright each group of lights is, from 0 to 1. */
type Mood = { lamps: number; tree: number; sea: number; fire: number; stars: number; outside: number };

/** From everything to what an old laptop can do. */
const STEPS = [
  { sharp: 1, samples: 4, needles: 1 },
  { sharp: 0.85, samples: 4, needles: 1 },
  { sharp: 0.72, samples: 2, needles: 0.8 },
  { sharp: 0.6, samples: 2, needles: 0.6 },
  { sharp: 0.5, samples: 0, needles: 0.45 },
];
const OUT = new THREE.Vector3(0.62, 0.86, 1);

export class Engine {
  readonly U = makeUniforms();
  readonly scene = new THREE.Scene();
  readonly guest = new Guest();
  readonly things = new Map<string, Thing>();
  readonly stations = STATIONS;
  /** Pixels on the right that are covered by the front desk; the room moves over. */
  aside = 0;
  private inset = 0;
  renderer!: THREE.WebGLRenderer;
  post!: Post;
  time = 0;
  /** The switch, and how much light actually comes out of the lamps. */
  on = true;
  private glow = 1;
  private switched = -10;
  private exposure = 1;
  private raf = 0;
  private last = 0;
  private greenery!: ReturnType<typeof makeGreenery>;
  outside!: ReturnType<typeof makeOutside>;
  lodger!: ReturnType<typeof lodger>;
  private prints!: ReturnType<typeof makePrints>;
  private board!: ReturnType<typeof makeBoardLights>;
  private water!: ReturnType<typeof makeWater>;
  otto!: ReturnType<typeof makeOtto>;
  star!: ReturnType<typeof makeStar>;
  private jellies!: ReturnType<typeof makeJellies>;
  flood!: Flood;
  touch!: Touch;
  valve!: THREE.Vector3;
  shaft!: ReturnType<typeof makeShaft>;
  readonly bottle = new THREE.Vector3(-2.9, 0.94, 2.16);
  /** The volcano, when somebody turns the valve. */
  roar = 0;
  onCue: (cue: Cue) => void = () => {};
  onSound: (noise: Noise) => void = () => {};
  onSay: (text: string) => void = () => {};
  onOpen: (panel: Panel) => void = () => {};
  onLamps: (on: boolean) => void = () => {};
  onLost: () => void = () => {};

  constructor(
    readonly canvas: HTMLCanvasElement,
    private sound: Sound,
  ) {}

  async load(progress: (n: number) => void) {
    const breathe = (n: number) => {
      progress(n);
      return new Promise((r) => setTimeout(r, 30));
    };
    const assets = new Assets((n) => progress(n * 0.8));
    await assets.load();
    const U = this.U;
    const { doc, bin } = assets;
    U.uLightScale.value = doc.lightScale;
    U.uSeaScale.value = doc.seaLightScale;
    U.uCaustics.value = assets.texture("caustics");
    U.uLampMap.value = assets.lightMap("lamps");
    U.uGlowMap.value = assets.lightMap("glow");
    const surfaces = new Surfaces(U, assets.texture);
    await Promise.all([`40px "Goudy Bookletter 1911"`, `500 40px "Jost Variable"`].map((f) => document.fonts.load(f)));
    this.prints = makePrints();
    const bare: Record<string, THREE.Material> = {
      globes: globeMaterial(U),
      chandelier: jellyMaterial(U, false),
      beads: jellyMaterial(U, true),
      bottle: glassMaterial(U),
    };
    const parts: Parts = new Map();
    for (const e of doc.meshes) {
      if (e.group === "visor") continue;
      const geometry = buildGeometry(e, bin);
      if (e.outside) {
        parts.set(e.group, [...(parts.get(e.group) ?? []), { geometry, material: e.material, origin: v3(e.origin) }]);
        continue;
      }
      let t = this.things.get(e.group);
      if (!t) {
        t = { group: new THREE.Group(), home: v3(e.origin) };
        t.group.position.copy(t.home);
        this.things.set(e.group, t);
        this.scene.add(t.group);
      }
      const material = e.lit
        ? surfaces.get(e.material, { lit: e.lit, map: this.prints.textures[e.material], sway: e.group === "static" && e.lit === "vertex", jelly: e.group === "chandelier", dry: e.group === "cat" })
        : bare[e.group];
      const mesh = new THREE.Mesh(geometry, material);
      if (e.group === "bottle") mesh.renderOrder = 17;
      if (e.group === "chandelier" || e.group === "beads") mesh.frustumCulled = false;
      t.group.add(mesh);
    }
    this.greenery = makeGreenery(assets, U, 1);
    this.scene.add(this.greenery.group);
    this.outside = makeOutside(assets, U, parts, 1);
    this.scene.add(this.outside.world);
    this.lodger = lodger(U, doc.anchors.visor);
    this.scene.add(this.lodger.mesh);
    this.shaft = makeShaft(U);
    this.scene.add(this.shaft.mesh);
    if (doc.anchors.mouth) this.scene.add(makeFire(U, doc.anchors.mouth));
    this.board = makeBoardLights(U, doc.anchors.board);
    this.scene.add(this.board.mesh);

    // ---- whoever comes by, and what they come with
    const stove = v3(doc.anchors.mouth.at);
    const stoveOut = v3(doc.anchors.mouth.out);
    const tree = v3(doc.tree);
    this.otto = makeOtto(parts, U, doc.marks);
    this.otto.onKnock = () => this.onSound("ottoknock");
    this.otto.onLeave = () => this.onSound("ink");
    this.jellies = makeJellies(U);
    this.water = makeWater(U);
    const whale = makeWhale(parts, U, doc.marks);
    const school = makeSchool(parts, U, stove, stoveOut, tree);
    const star = (this.star = makeStar(parts, U, v3(doc.anchors.treetop), stove, stoveOut, tree));
    this.valve = v3(doc.anchors.valve);
    const bubble = makeBubble(U);
    this.scene.add(this.otto.root, this.otto.ink, this.jellies.mesh, this.water.group, whale.root, school.group, star.root, bubble.mesh);
    await assets.settled();
    await breathe(0.82);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.stop();
      this.onLost();
    });
    this.post = new Post(this.renderer, 4, 6);
    this.guest.update(0, 0);
    this.flood = new Flood({ U, things: this.things, guest: this.guest, post: this.post, water: this.water, bubble, whale, school, star });
    this.flood.onCue = (cue) => this.onCue(cue);
    this.guest.onSteer = () => (this.flood.steered = true);
    this.guest.onStep = () => this.onSound(this.U.uLevel.value > 0 ? "splash" : "step");
    this.guest.onSettle = () => this.onSound("cushion");
    this.touch = new Touch(this);
    this.scene.add(this.touch.ring);
    this.flood.update(0, 0);
    this.touch.update(1, 0);
    this.resize();
    await breathe(0.86);
    this.mirror();
    await breathe(0.94);
    this.rehearse();
    await breathe(1);
  }

  /** Draws everything once, also what is still hiding, so that nothing stutters when it first appears. */
  private rehearse() {
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) hidden.push(o);
      if (o.frustumCulled) culled.push(o);
      o.visible = true;
      o.frustumCulled = false;
    });
    this.tick(0);
    this.scene.traverse((o) => (o.visible = true));
    this.post.render(this.scene, this.guest.camera);
    this.renderer.getContext().finish();
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
  }

  // ------------------------------------------------------------- light

  private light(m: Mood) {
    const U = this.U;
    const t = this.time;
    // a bulb turns redder as it dims
    U.uLamps.value.set(m.lamps, m.lamps ** 1.3, m.lamps ** 1.75);
    U.uTree.value.copy(BULB).multiplyScalar(1.5 * m.tree);
    U.uSea.value.copy(SEA).multiplyScalar(1.1 * m.sea);
    U.uFire.value.copy(FIRE).multiplyScalar(1.7 * m.fire * (0.84 + 0.1 * Math.sin(t * 9.1) * Math.sin(t * 5.3) + 0.06 * Math.sin(t * 17.3)));
    U.uPane.value.set(1.5, 0.95, 0.5).multiplyScalar(0.12 * m.tree + m.lamps);
    // a room full of light and water shines a long way out
    U.uPane.value.addScaledVector(OUT, 1.5 * smooth(2.4, 4, U.uLevel.value));
    U.uStars.value = m.stars;
    U.uDusk.value = m.outside;
    U.uEnvLevel.value = (m.tree + m.sea) / 2;
    this.greenery.bulbs.value = m.tree > 0 ? 0.55 + 0.45 * m.tree : 0;
    this.outside.windows.value = 5.5 * m.outside;
    this.outside.lures.value = 7 * m.outside;
  }

  /** Paints the room onto the inside of two cubes: once by lamplight, once by everything else. */
  private mirror() {
    const U = this.U;
    const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const eye = new THREE.CubeCamera(0.05, 200, cube);
    eye.position.copy(U.uEnvAt.value);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const none = { lamps: 0, tree: 0, sea: 0, fire: 0, stars: 0, outside: 0 };
    const paint = (m: Mood) => {
      this.light(m);
      eye.update(this.renderer, this.scene);
      return pmrem.fromCubemap(cube.texture);
    };
    this.greenery.thin(0.4);
    const old: THREE.WebGLRenderTarget[] = [];
    // twice, so that brass can be seen in brass
    for (let i = 0; i < 2; i++) {
      const lamps = paint({ ...none, lamps: 1 });
      const rest = paint({ ...none, tree: 1, sea: 1, fire: 1, outside: 1 });
      U.uEnv.value = lamps.texture;
      U.uEnvRest.value = rest.texture;
      U.uEnvLod.value = Math.log2(lamps.width) - 3;
      if (!i) old.push(lamps, rest);
    }
    old.forEach((o) => o.dispose());
    cube.dispose();
    pmrem.dispose();
    this.greenery.thin(1);
  }

  /** What the night board shows: thirty-five nights from a Monday on, and the ones the guest has picked. */
  showNights(nights: Night[], chosen: Set<string>) {
    this.prints.showNights(nights);
    this.board.show(nights, chosen);
  }

  /** The needle over the lift: 0 down here, 1 at the lobby. */
  dial(up: number) {
    return ((90 - (FLOORS.bed + (FLOORS.lobby - FLOORS.bed) * up)) * Math.PI) / 180;
  }

  /** Sends the guest somewhere, on foot or afloat. */
  walk(to: Station) {
    const s = STATIONS[to] as (typeof STATIONS)["button"];
    this.guest.goTo(this.flood.running && this.U.uLevel.value > 1.2 ? { ...s, eye: 1.8, glide: 0.9 } : s);
    this.flood.steered = true;
  }

  /** The red one. */
  press() {
    return this.flood.press(this.time);
  }

  /** The switch on the wall. */
  toggle(on = !this.on) {
    if (on === this.on) return;
    this.on = on;
    this.switched = this.time;
    this.onSound("switch");
    this.onLamps(on);
  }

  // ------------------------------------------------------------- time

  private tick(dt: number) {
    const U = this.U;
    const t = this.time;
    const since = t - this.switched;
    U.uTime.value = t;
    const flood = this.flood;
    const quiet = !flood.running;
    flood.outsideDark = quiet && !this.on;
    flood.update(dt, t);
    this.touch.update(dt, t);
    let want = this.on ? flood.power : 0;
    // old wiring: it stutters once before it stays on
    if (this.on && since > 0.07 && since < 0.13) want = 0.15;
    this.glow = damp(this.glow, want, want ? 26 : 13, dt);
    if (!want && this.glow < 0.002) this.glow = 0;
    const dark = 1 - this.glow;
    this.exposure = damp(this.exposure, 1.32 + 0.75 * dark, this.on ? 2.2 : 0.9, dt);
    this.post.finish.uniforms.uExposure.value = this.exposure;
    const level = U.uLevel.value;
    const drowned = smooth(0.2, 0.6, level);
    this.light({ lamps: this.glow, tree: 1 + 0.45 * dark, sea: 1 + 0.75 * dark + 0.5 * smooth(1, 3, level), fire: (1 + 0.2 * dark + 1.6 * this.roar) * (1 - 0.6 * drowned), stars: dark, outside: 1 });
    this.greenery.magic.value = damp(this.greenery.magic.value, flood.running && level > 3 ? 0.8 : 0, 0.8, dt);
    U.uScare.value = damp(U.uScare.value, this.on && since < 3.2 ? 1 : 0, this.on && since < 3.2 ? 7 : 0.7, dt);
    this.board.update(dt);
    this.water.update(this.canvas.height);
    this.otto.update(dt, t, flood.outsideDark, this.guest.position, this.guest.calm);
    this.jellies.update(dt, t, flood.outsideDark);
    this.outside.update(t, this.canvas.height);
    this.lodger.update(dt, t, this.guest.position, since < 1.2 ? 1 : 0);
    this.guest.update(dt, t);
    this.lean(dt);
    const { x, y, z } = this.guest.position;
    this.sound.update({ x, y, z, yaw: this.guest.camera.rotation.y, time: t, dt, jets: this.water.level.jets.value, bubbles: this.water.level.bubbles.value, under: flood.under, level, fire: this.roar, flood: flood.t });
  }

  /** Moves the middle of the picture to the middle of what can still be seen of it. */
  private lean(dt: number) {
    const camera = this.guest.camera;
    this.inset = damp(this.inset, this.aside, 5, dt);
    const w = this.wide;
    const h = this.high;
    if (this.inset > 0.5 && this.aside < w * 0.75) camera.setViewOffset(w, h, this.inset / 2, 0, w, h);
    else if (camera.view?.enabled) camera.clearViewOffset();
    camera.updateMatrixWorld();
  }

  // ------------------------------------------------------------- picture

  private wide = 1280;
  private high = 720;
  /** Where we are in STEPS, and how often each step has turned out to be too much. */
  private step = 0;
  private tries = STEPS.map(() => 0);
  private paces: number[] = [];
  private calmFor = 0;
  private slow = 0;
  private fixed = false;

  resize() {
    const w = (this.wide = this.canvas.clientWidth || 1280);
    const h = (this.high = this.canvas.clientHeight || 720);
    // more than about three million pixels are not worth the heat
    const sharp = Math.min(window.devicePixelRatio, 1.6, Math.sqrt(3.2e6 / (w * h))) * STEPS[this.step].sharp;
    const x = Math.max(2, Math.round(w * sharp));
    const y = Math.max(2, Math.round(h * sharp));
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(x, y, false);
    this.post.resize(x, y);
    this.guest.camera.aspect = w / h;
  }

  /** Draws a little less when the computer cannot keep up, and tries again when it can. */
  private adapt(ms: number) {
    if (ms > 400 || this.fixed) return; // the tab was asleep
    this.paces.push(ms);
    if (this.paces.length < 40) return;
    const middle = this.paces.sort((a, b) => a - b)[20];
    this.paces = [];
    let step = this.step;
    if (middle > 21) {
      this.calmFor = 0;
      this.slow ||= middle;
      if (step >= 2 && middle > this.slow * 0.88) {
        // less work does not help, so it is the browser that sets the pace: then at least look good
        this.fixed = true;
        step = 0;
      } else {
        this.tries[step]++;
        step = Math.min(step + (middle > 34 ? 2 : 1), STEPS.length - 1);
      }
    } else if (middle < 17.6 && step && ++this.calmFor > 12 && this.tries[step - 1] < 2) {
      this.calmFor = 0;
      step--;
    }
    if (step === this.step) return;
    this.step = step;
    this.post.samples(STEPS[step].samples);
    this.greenery.thin(STEPS[step].needles);
    this.resize();
  }

  frame(dt: number) {
    this.time += dt;
    this.tick(dt);
    this.post.finish.uniforms.uTime.value = this.time;
    this.post.render(this.scene, this.guest.camera);
  }

  start() {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      const ms = t - this.last;
      this.last = t;
      this.guest.calm = calm.matches;
      if (this.canvas.clientWidth !== this.wide || this.canvas.clientHeight !== this.high) this.resize();
      this.frame(Math.min(ms / 1000 || 0.016, 0.1));
      this.adapt(ms);
    };
    this.last = performance.now();
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
