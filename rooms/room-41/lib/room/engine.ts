import {
  AmbientLight,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  NoToneMapping,
  Plane,
  PointLight,
  Quaternion,
  Raycaster,
  RingGeometry,
  Scene,
  ShaderMaterial,
  Sphere,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
} from "three";
import type { Night } from "@/lib/booking/types";
import { loadPack, Progress, type Pack, type Part } from "./assets";
import { RoomAudio, type Cue } from "./audio";
import { depthAngle, drawClock, drawDial, Drawing, drawInvitation, drawPhotograph, drawPlate, drawRegister } from "./drawings";
import { makeHalo, makeLens } from "./lens";
import { Materials } from "./materials";
import { groundHeight, Ocean } from "./ocean";
import { panes } from "./panes";
import { Player, type Pose } from "./player";
import { Post } from "./post";
import { domeMaterial, paintDome } from "./stars";
import { Voyage, type VoyageState } from "./voyage";
import { damp, lerp, smooth, world } from "./world";

export type ThingId = "lamp" | "button" | "log" | "gramophone" | "telescope" | "bed" | "armchair" | "letter" | "bell" | "hatch";

export interface EngineEvents {
  progress(fraction: number): void;
  ready(): void;
  hover(label: string | null): void;
  /** The guest is standing at something; null when they walk away. */
  at(thing: ThingId | null): void;
  open(what: "log" | "letter"): void;
  lamp(on: boolean): void;
  music(on: boolean): void;
  voyage(phase: VoyageState["phase"], busy: boolean): void;
  depth(metres: number): void;
  note(text: string): void;
  used(what: "look" | "walk"): void;
}

interface Thing {
  id: ThingId;
  at: Sphere;
  pose: Pose;
}

const polar = (deg: number, r: number, y: number): [number, number, number] => [Math.sin((deg * Math.PI) / 180) * r, y, -Math.cos((deg * Math.PI) / 180) * r];

const HOTEL: [number, number, number] = [Math.sin(0.82) * 74, 0, -Math.cos(0.82) * 74];
HOTEL[1] = groundHeight(HOTEL[0], HOTEL[2]) + 9;

const THINGS: Record<ThingId, { pose: Pose; radius: number; from?: string; at?: [number, number, number] }> = {
  button: { from: "dyn_button", at: [-0.55, 0.9, -3.1], radius: 0.15, pose: { kind: "stand", at: [-0.40, 1.46, -2.5], look: [-0.62, 1.08, -3.35] } },
  lamp: { from: "dyn_lever", at: polar(-33.75, 5.0, 1.42), radius: 0.24, pose: { kind: "stand", at: polar(-31, 4.05, 1.58), look: polar(-33.75, 5.045, 1.43) } },
  log: { from: "dyn_page_left", at: polar(-67.5, 4.1, 0.8), radius: 0.36, pose: { kind: "sit", at: polar(-66.5, 3.66, 1.4), look: polar(-68.5, 4.35, 0.8) } },
  letter: { from: "dyn_photo", at: polar(-67.5, 4.5, 0.86), radius: 0.12, pose: { kind: "sit", at: polar(-66.5, 3.8, 1.28), look: polar(-68, 4.6, 0.85) } },
  bell: { from: "dyn_bell", at: polar(-60, 4.4, 0.85), radius: 0.1, pose: { kind: "sit", at: polar(-65, 3.8, 1.3), look: polar(-60, 4.4, 0.85) } },
  gramophone: { from: "dyn_record", at: polar(112.5, 4.6, 1.15), radius: 0.44, pose: { kind: "stand", at: polar(109, 3.35, 1.6), look: polar(112.5, 4.7, 1.12) } },
  telescope: { at: polar(38, 3.6, 1.38), radius: 0.36, pose: { kind: "scope", at: polar(45, 5.17, 1.62), look: HOTEL, fov: 19 } },
  bed: { at: [0, 0.6, 3.6], radius: 0.85, pose: { kind: "lie", at: [0.36, 1.02, 4.42], look: [0.05, 2.75, -1.2], fov: 74 } },
  armchair: { at: [3.35, 0.62, 0.55], radius: 0.48, pose: { kind: "sit", at: [3.12, 1.16, 0.5], look: [-0.6, 1.72, -3.4] } },
  hatch: { from: "dyn_wheel", at: polar(135, 4.8, 1.1), radius: 0.4, pose: { kind: "stand", at: polar(135, 3.55, 1.6), look: polar(135, 5, 1.32) } },
};

const LOOKOUT: Pose = { kind: "stand", at: [0.05, 1.62, -2.35], look: [0.75, 2.15, -6] };

export class Engine {
  readonly audio = new RoomAudio();
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly player = new Player();
  private readonly materials = new Materials();
  private readonly post: Post;
  private readonly lens = makeLens();
  private readonly voyage: Voyage;
  private readonly parts = new Map<string, Mesh>();
  private readonly rest = new Map<Mesh, { q: Quaternion; p: Vector3 }>();
  private readonly things: Thing[] = [];
  private readonly raycaster = new Raycaster();
  private readonly pointer = new Vector2(9, 9);
  private readonly register = new Drawing(768, 1024);
  private readonly invitation = new Drawing(768, 1024);
  private readonly clock = new Drawing(256, 256);
  private readonly redGlow = { value: 0.25 };
  /** Shows where a click on the floor would take the guest. */
  private readonly footprint = new Mesh(new RingGeometry(0.115, 0.14, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: new Color(1, 0.72, 0.36), transparent: true, opacity: 0, depthWrite: false }));
  private readonly alarm = new PointLight(0xff2a12, 0, 5, 1.6);
  private ocean!: Ocean;
  private frame = 0;
  private last = 0;
  private time = 0;
  private lampOn = true;
  private lamp = 1;
  private lever = 0;
  private flicker = 0;
  private adapted = 1;
  private musicOn = false;
  private spin = 0;
  private wheel = 0;
  private wheelSpeed = 0;
  private bellSwing = 0;
  private press = 0;
  private hovered: ThingId | null = null;
  private down: { x: number; y: number; at: number; id: number; far: boolean } | null = null;
  private ratio = 1;
  private maxRatio = 1;
  private samples: number[] = [];
  private slowBefore = 0;
  /** Smooth stretches so far, and how many it takes before trying a sharper picture. */
  private calm = 0;
  private patience = 3;
  /** The resolution to go back to if the sharper picture turns out to be too much. */
  private tried = 0;
  private restUntil = 0;
  private truce = 20_000;
  /** The window changed: measure again right before the next picture. */
  private resized = false;
  private aspect = 0;
  /** False while the page around the room has it scrolled or folded away. */
  private seen = true;
  private asleep = false;
  private lastPhase = "";
  private lastMinute = -1;
  private lastDepth = NaN;
  private disposed = false;
  private ready = false;
  private readonly cleanups: (() => void)[] = [];
  /** Frozen clock for screenshots and tests. */
  paused = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly events: EngineEvents) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", alpha: false, stencil: false });
    const { extensions } = this.renderer;
    if ((!extensions.has("EXT_color_buffer_float") && !extensions.has("EXT_color_buffer_half_float")) || typeof DecompressionStream === "undefined") throw new Unsupported();
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.info.autoReset = false;
    this.post = new Post(this.renderer, 4);
    this.voyage = new Voyage((cue, gain) => this.audio.play(cue, gain === undefined ? undefined : { gain }));
    this.player.reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.player.place(1.62, 2.5, 0.19, 0.115);
    this.player.onStep = () => this.audio.play("step", { gain: 0.8 });
    this.player.onLeave = () => this.events.at(null);
    this.audio.setLamp(this.lampOn);
    this.maxRatio = density();
    this.ratio = Math.min(this.maxRatio, 1.5);
  }

  async start(): Promise<void> {
    const progress = new Progress((f) => this.events.progress(f * 0.92));
    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const fonts = Promise.all([document.fonts.load('400 40px "Old Standard TT"'), document.fonts.load('700 40px "Old Standard TT"'), document.fonts.load('italic 400 40px "Old Standard TT"')]).catch(() => undefined);
    const [room, sea] = await Promise.all([loadPack("room", 14, progress), loadPack("sea", 10, progress), this.materials.load(progress, anisotropy), fonts]);
    if (this.disposed) return;
    this.furnish(room);
    this.ocean = new Ocean(sea);
    this.ocean.onCall = () => this.audio.play("whale", { gain: 0.9 });
    this.ocean.onBreath = () => this.audio.play("blow");
    this.scene.add(this.ocean.group);
    this.resize();
    this.tick(0);
    await this.warmUp();
    if (this.disposed) return;
    this.listen();
    this.ready = true;
    this.events.progress(1);
    this.events.ready();
    this.last = performance.now();
    this.loop(this.last);
  }

  // ---------------------------------------------------------------- building

  private furnish(pack: Pack) {
    const { materials } = this;
    const drawn: Record<string, Drawing> = {
      dyn_dial: drawDial(),
      dyn_plate: drawPlate(["IN CASE", "YOU MISS THE SKY"], 1024, 282, 74),
      dyn_label: drawPlate(["GREAT LAMP"], 512, 128, 50, "enamel"),
      dyn_hatch_plate: drawPlate(["STAIRS FLOODED", "SINCE 1897"], 780, 270, 60, "enamel"),
      dyn_photo: drawPhotograph(),
      dyn_page_left: this.register,
      dyn_page_right: this.invitation,
      dyn_clock: this.clock,
    };
    drawRegister(this.register, null);
    drawInvitation(this.invitation);
    const glow = { glow: materials.glow("glow"), ember: materials.glow("ember") };
    const cache = new Map<string, Material>();
    const shared = (key: string, make: () => Material) => {
      let m = cache.get(key);
      if (!m) cache.set(key, (m = make()));
      return m;
    };
    const add = (part: Part) => {
      const moving = part.name.startsWith("dyn_"), lit = part.geometry.hasAttribute("light");
      let m: Material;
      if (part.name === "dyn_panes") m = panes(materials);
      else if (drawn[part.name]) m = materials.make(part.material, lit, { map: drawn[part.name].texture, rough: part.name === "dyn_dial" || part.name === "dyn_label" || part.name === "dyn_hatch_plate" ? 0.35 : undefined });
      else if (part.material === "glow" || part.material === "ember") m = glow[part.material];
      else if (part.material === "glass") m = shared("glass", () => materials.clearGlass());
      else if (part.material === "dome") m = domeMaterial(paintDome(3072));
      else if (part.name === "dyn_button")
        m = materials.make("red", lit, {
          extra: (s) => {
            s.uniforms.uGlow = this.redGlow;
            s.fragmentShader = s.fragmentShader
              .replace("varying vec4 vTint;", "varying vec4 vTint;\nuniform float uGlow;")
              .replace("vec3 totalSpecular =", "totalEmissiveRadiance += vec3(1., .035, .02) * uGlow * (.35 + .65 * pow(saturate(dot(normal, normalize(vViewPosition))), 1.5));\nvec3 totalSpecular =");
          },
        });
      else m = shared(part.material + lit, () => materials.make(part.material, lit));
      const mesh = new Mesh(part.geometry, m);
      mesh.name = part.name;
      if (part.matrix) part.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
      if (part.material === "glass") mesh.renderOrder = part.name === "dyn_panes" ? 14 : 16;
      if (part.name === "dyn_panes") mesh.renderOrder = 12;
      this.scene.add(mesh);
      if (moving) {
        this.parts.set(part.name + (this.parts.has(part.name) ? `:${part.material}` : ""), mesh);
        this.rest.set(mesh, { q: mesh.quaternion.clone(), p: mesh.position.clone() });
      }
    };
    pack.parts.forEach(add);
    this.scene.add(this.lens, makeHalo());
    // One small real light for the alarm on the console; everything else is baked.
    this.scene.add(new AmbientLight(0, 0));
    const button = this.parts.get("dyn_button");
    if (button) this.alarm.position.copy(button.position).add(new Vector3(0, 0.1, 0.2));
    this.footprint.renderOrder = 5;
    this.scene.add(this.alarm, this.footprint);

    for (const [id, t] of Object.entries(THINGS) as [ThingId, (typeof THINGS)[ThingId]][]) {
      const centre = new Vector3();
      const part = t.from && this.parts.get(t.from);
      if (part) {
        part.updateMatrixWorld();
        part.geometry.computeBoundingSphere();
        centre.copy(part.geometry.boundingSphere!.center).applyMatrix4(part.matrixWorld);
        if (id === "log") centre.lerp(this.parts.get("dyn_page_right")?.geometry.boundingSphere?.center.clone().applyMatrix4(this.parts.get("dyn_page_right")!.matrixWorld) ?? centre, 0.5);
        if (id === "gramophone") centre.y += 0.16;
      } else centre.set(...t.at!);
      this.things.push({ id, at: new Sphere(centre, t.radius), pose: t.pose });
    }
    const at = (id: ThingId) => this.things.find((t) => t.id === id)!.at.center;
    THINGS.button.pose.look = [at("button").x - 0.03, at("button").y + 0.2, at("button").z];
  }

  /** Compile every shader and take the mirror pictures before the curtain rises. */
  private async warmUp() {
    const { renderer, scene } = this;
    const restore = this.ocean.showAll();
    const camera = this.player.camera;
    this.ocean.group.visible = false;
    this.materials.capture(renderer, scene, (group) => {
      // What the windows show in each picture: nothing, open water, a sunrise.
      scene.background = group === "lamp" ? new Color(0, 0, 0) : group === "sea" ? new Color(0.24, 0.24, 0.24) : new Color(0.9, 0.42, 0.22);
      for (const [name, mesh] of this.parts) if (name === "dyn_panes") mesh.visible = false;
      this.lens.visible = group === "lamp";
    });
    scene.background = null;
    this.lens.visible = true;
    this.parts.get("dyn_panes")!.visible = true;
    this.ocean.group.visible = true;
    const level = world.uLevel.value;
    world.uLevel.value = 0.3;
    try {
      await renderer.compileAsync(scene, camera);
      this.post.render(scene, camera, 0);
      // Once more facing the other way: some drivers finish a shader only when it is first drawn.
      camera.rotation.y += Math.PI;
      camera.updateMatrixWorld();
      this.post.render(scene, camera, 0);
    } finally {
      world.uLevel.value = level;
      restore();
    }
  }

  // ---------------------------------------------------------------- the clockwork

  private loop = (now: number) => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.pace(now - this.last, now);
    this.last = now;
    if (!this.seen || !this.canvas.clientWidth) return this.sleep();
    if (this.asleep) {
      this.asleep = false;
      this.audio.setHidden(document.hidden);
    }
    // Measuring clears the picture, so it happens here, just before a new one is drawn.
    if (this.resized) this.resize();
    if (this.paused) return;
    this.tick(dt);
    this.draw();
  };

  /** Nobody can see the room, so nobody should hear it. It goes on from here when they come back. */
  private sleep() {
    if (this.asleep) return;
    this.asleep = true;
    this.audio.setHidden(true);
    this.player.releaseKeys();
  }

  /** Trade resolution for smoothness on slower machines. */
  private pace(ms: number, now: number) {
    if (ms > 250 || document.hidden) return;
    this.samples.push(ms);
    if (this.samples.length < 50) return;
    const sorted = this.samples.sort((a, b) => a - b), typical = sorted[25];
    this.samples = [];
    if (now < this.restUntil) return;
    if (typical > 19.5) {
      this.calm = 0;
      if (this.tried) {
        // One step too sharp: go back, and wait longer before the next try.
        this.setRatio(this.tried);
        this.tried = 0;
        this.patience = Math.min(64, this.patience * 4);
      } else if (this.slowBefore && typical > this.slowBefore * 0.94) {
        // Fewer pixels did not help, so the screen, a power saver or another program sets the pace. Keep the picture sharp for a while.
        this.slowBefore = 0;
        this.restUntil = now + this.truce;
        this.truce = Math.min(300_000, this.truce * 2);
        this.setRatio(Math.min(this.maxRatio, 1.25));
      } else if (this.ratio > 0.6) {
        this.slowBefore = typical;
        this.setRatio(Math.max(0.6, this.ratio * 0.82));
      }
      return;
    }
    this.slowBefore = this.tried = 0;
    // A 60 Hz screen never shows how much time was left over, so there it takes a try.
    const spare = typical < 12, goal = spare ? this.maxRatio : Math.min(this.maxRatio, 1.5);
    if (this.ratio >= goal || typical > 18) {
      this.calm = 0;
      return;
    }
    if (++this.calm < (spare ? 1 : this.patience)) return;
    this.calm = 0;
    this.tried = this.ratio;
    this.setRatio(Math.min(goal, this.ratio * 1.15));
  }

  private setRatio(ratio: number) {
    this.ratio = ratio;
    this.resize();
  }

  private resize() {
    this.resized = false;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const most = density();
    if (most !== this.maxRatio) {
      // Moved to another screen, or zoomed.
      this.ratio = Math.min(most, most > this.maxRatio ? Math.max(this.ratio, 1.5) : this.ratio);
      this.maxRatio = most;
    }
    const pw = Math.max(2, Math.round(w * this.ratio)), ph = Math.max(2, Math.round(h * this.ratio));
    if (pw === this.canvas.width && ph === this.canvas.height && this.aspect === w / h) return;
    this.aspect = w / h;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(pw, ph, false);
    this.post.setSize(pw, ph);
    this.player.setAspect(w / h);
    this.ocean?.setPixelRatio(ph / 1000);
  }

  private pose(name: string, change: (mesh: Mesh, rest: { q: Quaternion; p: Vector3 }) => void) {
    const mesh = this.parts.get(name);
    if (mesh) change(mesh, this.rest.get(mesh)!);
  }

  private turn(name: string, axis: "x" | "y" | "z", angle: number) {
    this.pose(name, (mesh, rest) => {
      const a = axis === "x" ? X : axis === "y" ? Y : Z;
      mesh.quaternion.copy(rest.q).multiply(Q.setFromAxisAngle(a, angle));
    });
  }

  private tick(dt: number) {
    this.time += dt;
    const t = (world.uTime.value = this.time % 3600);

    // Lamps: a filament takes a moment to catch and a moment to die, reddening as it goes.
    const s = this.voyage.update(dt, this.lamp);
    const target = this.lampOn ? 1 : 0;
    this.lamp = damp(this.lamp, target, target ? 5.5 : 4.2, dt);
    if (Math.abs(this.lamp - target) < 0.002) this.lamp = target;
    this.flicker = Math.max(0, this.flicker - dt);
    const trouble = this.lampOn && (this.flicker > 0 || (s.t > 0.6 && s.t < 4.2) || (s.t > 79.8 && s.t < 81)) ? 0.62 + 0.38 * Math.sign(Math.sin(t * 61) + Math.sin(t * 37.3)) * (0.5 + 0.5 * Math.sin(t * 9)) : 1;
    const lit = this.lamp * trouble * (1 + 0.012 * Math.sin(t * 7.1) + 0.008 * Math.sin(t * 17.7));
    world.uLamp.value.setRGB(lit, Math.pow(lit, 1.28), Math.pow(lit, 1.75));
    world.uBeam.value = Math.pow(lit, 1.6);
    world.uBeamAngle.value = (world.uBeamAngle.value + dt * 0.165 * (0.25 + 0.75 * this.lamp)) % (Math.PI * 2);

    // How dark is it, really? Living light and the eyes both answer slowly.
    const deep = 1 - smooth(12, 80, s.rise);
    const dark = (1 - this.lamp) * deep;
    world.uBio.value = damp(world.uBio.value, dark > 0.9 ? 1 : dark * 0.5, dark > world.uBio.value ? 0.75 : 5, dt);

    world.uFire.value = (1 - this.lamp) * (9 + 0.9 * Math.sin(t * 9.1) + 0.7 * Math.sin(t * 13.7 + 1.2) + 1.1 * Math.sin(t * 3.3));

    const mid = world.uWaterMid.value, top = world.uWaterTop.value;
    const above = s.sound.above, dawn = world.uDawn.value, bio = world.uBio.value;
    const water = 6.4 * (1 - above);
    const breathing = 0.86 + 0.14 * Math.sin(t * 0.7);
    world.uSea.value.setRGB(
      (mid.r + top.r * 0.4) * water + bio * 0.046 * breathing + above * lerp(0.036, 0.52, dawn * dawn),
      (mid.g + top.g * 0.4) * water + bio * 0.250 * breathing + above * lerp(0.066, 0.50, dawn * dawn),
      (mid.b + top.b * 0.4) * water + bio * 0.350 * breathing + above * lerp(0.138, 0.66, dawn * dawn),
    );

    const light = this.lamp * 0.85 + (world.uSea.value.g + world.uSun.value.g) * 1.1;
    this.adapted = damp(this.adapted, light, light > this.adapted ? 2.4 : 0.85, dt);
    this.post.look.exposure.value = lerp(2.75, 1.12, smooth(0.02, 0.8, this.adapted)) * lerp(1, 0.8, smooth(0.9, 2.1, this.adapted));
    this.post.look.haze.value = Math.max(world.uFoam.value * 0.8, world.uSilt.value * 0.2, world.uSun.value.r * 0.18);
    this.post.look.scope.value = damp(this.post.look.scope.value, this.player.pose?.kind === "scope" && this.player.camera.fov < 30 ? 1 : 0, 9, dt);

    // The telescope gathers light the naked eye misses.
    world.uDensity.value *= 1 - 0.62 * this.post.look.scope.value;

    this.ocean?.update(dt, { t: s.sky, rise: s.rise, speed: s.speed, bubbles: s.bubbles });
    this.player.update(dt, s.shake, s.roll, t);

    // Moving parts.
    this.lens.rotation.y = -world.uBeamAngle.value + Math.PI;
    this.turn("dyn_lens_frame", "y", this.lens.rotation.y);
    this.turn("dyn_filament", "y", this.lens.rotation.y * 0);
    this.lever = damp(this.lever, this.lampOn ? 0 : 1, 16, dt);
    for (const piece of ["dyn_lever", "dyn_lever_bar", "dyn_lever_handle"]) this.turn(piece, "x", this.lever * 1.72);
    this.press = Math.max(0, this.press - dt * 2.6);
    const busy = s.t >= 0;
    const pushed = Math.min(1, this.press * 1.6);
    this.pose("dyn_button", (mesh, rest) => mesh.position.copy(rest.p).add(V.set(0, -0.0085 * pushed, 0).applyQuaternion(rest.q)));
    const callFor = this.hovered === "button" ? 0.75 : 0;
    const wait = busy && s.phase !== "surface" ? 0.12 + 0.88 * (0.5 + 0.5 * Math.sin(t * 9)) * (s.t < 5 || s.phase === "sinking" ? 1 : 0.3) : 0.26 + 0.12 * Math.sin(t * 1.8) + callFor;
    this.redGlow.value = damp(this.redGlow.value, wait, 12, dt);
    this.alarm.intensity = this.redGlow.value * (busy ? 0.2 : 0.035);
    const needle = -depthAngle(s.depth) + (Math.sin(t * 2.3) * 0.002 + s.shake * Math.sin(t * 47) * 0.012);
    this.turn("dyn_needle", "y", needle);
    this.spin += dt * (this.musicOn ? 8.17 : 0) * smooth(0, 1, this.recordSpeed(dt));
    this.turn("dyn_record", "y", -this.spin);
    this.turn("dyn_record_label", "y", -this.spin);
    this.armOut = damp(this.armOut, this.musicOn ? 0 : 1, 3.2, dt);
    this.played = this.musicOn ? (this.played + dt / 170) % 1 : 0;
    this.turn("dyn_arm", "y", lerp(0.16 - 0.35 * this.played, 0.62, this.armOut));
    this.wheelSpeed = damp(this.wheelSpeed, 0, 3.4, dt);
    this.wheel = damp(this.wheel + this.wheelSpeed * dt, 0, 1.1, dt);
    this.turn("dyn_wheel", "y", this.wheel);
    this.bellSwing = damp(this.bellSwing, 0, 0.9, dt);
    this.turn("dyn_bell", "x", Math.sin(t * 13) * this.bellSwing * 0.42);

    const minute = Math.floor(Date.now() / 60000);
    if (minute !== this.lastMinute) {
      this.lastMinute = minute;
      drawClock(this.clock, new Date());
    }
    this.audio.setSea(s.sound);
    const metres = Math.max(0, Math.round(s.depth / 5) * 5);
    if (metres !== this.lastDepth) this.events.depth((this.lastDepth = metres));
    const phase = `${s.phase}${busy}`;
    if (phase !== this.lastPhase) {
      this.lastPhase = phase;
      this.events.voyage(s.phase, busy);
    }
    if (this.ready) this.point(dt);
  }

  private armOut = 1;
  private played = 0;
  private turning = 0;
  private recordSpeed(dt: number): number {
    return (this.turning = damp(this.turning, this.musicOn ? 1 : 0, 2, dt));
  }

  private draw() {
    this.renderer.info.reset();
    this.post.render(this.scene, this.player.camera, this.time);
  }

  // ---------------------------------------------------------------- hands

  private listen() {
    const { canvas } = this;
    const on = <K extends keyof HTMLElementEventMap>(target: EventTarget, type: K | string, handler: (e: never) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, handler as EventListener, options);
      this.cleanups.push(() => target.removeEventListener(type, handler as EventListener, options));
    };
    const where = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    };
    on(canvas, "pointerdown", (e: PointerEvent) => {
      // Control and click opens a menu on a Mac, and the menu swallows the release.
      if (e.button !== 0 || e.ctrlKey) return;
      void this.audio.unlock();
      canvas.setPointerCapture(e.pointerId);
      where(e);
      this.down = { x: e.clientX, y: e.clientY, at: performance.now(), id: e.pointerId, far: false };
      canvas.focus({ preventScroll: true });
    });
    on(canvas, "pointermove", (e: PointerEvent) => {
      where(e);
      const d = this.down;
      if (!d || d.id !== e.pointerId) return;
      if (!e.buttons) return up(e);
      if (!d.far && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
      if (!d.far) {
        canvas.style.cursor = "grabbing";
        this.player.grabbed = true;
      }
      else this.player.drag(e.clientX - d.x, e.clientY - d.y);
      d.far = true;
      d.x = e.clientX;
      d.y = e.clientY;
      if (this.player.looked > 60) this.events.used("look");
    });
    const up = (e: PointerEvent) => {
      const d = this.down;
      if (!d || d.id !== e.pointerId) return;
      this.down = null;
      this.player.grabbed = false;
      canvas.style.cursor = "";
      if (!d.far && e.type === "pointerup") {
        where(e);
        this.click();
      }
      if (e.pointerType !== "mouse") this.pointer.set(9, 9);
    };
    on(canvas, "pointerup", up);
    on(canvas, "pointercancel", up);
    on(canvas, "pointerleave", () => this.pointer.set(9, 9));
    on(canvas, "wheel", (e: WheelEvent) => {
      // Anywhere else the wheel belongs to the page around the room.
      if (this.player.pose?.kind !== "scope") return;
      e.preventDefault();
      this.player.zoom(e.deltaY);
    }, { passive: false });
    on(window, "keydown", (e: KeyboardEvent) => {
      // A Mac does not report keys let go while Command is down.
      if (e.metaKey) this.player.releaseKeys();
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !this.player.enabled) return;
      if (this.player.key(e.code, true)) {
        e.preventDefault();
        void this.audio.unlock();
      }
      if (e.code === "Escape" && this.player.pose) this.player.leave();
    });
    on(window, "keyup", (e: KeyboardEvent) => void this.player.key(e.code, false));
    on(window, "blur", () => this.player.releaseKeys());
    on(document, "visibilitychange", () => {
      this.audio.setHidden(document.hidden || this.asleep);
      this.player.releaseKeys();
    });
    const measure = () => void (this.resized = true);
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    let screen: MediaQueryList | null = null;
    const watch = () => {
      screen?.removeEventListener("change", watch);
      screen = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      screen.addEventListener("change", watch);
      measure();
    };
    watch();
    const sight = new IntersectionObserver((changes) => void (this.seen = changes[changes.length - 1].isIntersecting));
    sight.observe(canvas);
    // Some browsers just stop asking a hidden frame for pictures.
    const nap = setInterval(() => {
      if (performance.now() - this.last > 1200) this.sleep();
    }, 500);
    this.cleanups.push(() => {
      observer.disconnect();
      sight.disconnect();
      screen?.removeEventListener("change", watch);
      clearInterval(nap);
    });
  }

  private find(): ThingId | null {
    if (Math.abs(this.pointer.x) > 1 || Math.abs(this.pointer.y) > 1) return null;
    this.raycaster.setFromCamera(this.pointer, this.player.camera);
    const { ray } = this.raycaster;
    let best: ThingId | null = null, near = Infinity;
    for (const { id, at } of this.things) {
      if (this.player.pose && THINGS[id].pose === this.player.pose && (id === "bed" || id === "armchair" || id === "telescope")) continue;
      if (this.player.pose?.kind === "scope") continue;
      const eye = at.center.distanceTo(ray.origin);
      if (eye < at.radius) continue;
      const miss = ray.distanceToPoint(at.center);
      // Small things far away get a slightly larger target.
      if (miss < Math.max(at.radius, eye * 0.022) && eye - at.radius < near) {
        near = eye - at.radius;
        best = id;
      }
    }
    return best;
  }

  private point(dt: number) {
    const id = this.down?.far || !this.player.enabled ? null : this.find();
    const spot = id || this.down?.far || !this.player.enabled ? null : this.floor();
    if (spot) this.footprint.position.set(spot.x, 0.012, spot.z);
    this.footprint.material.opacity = damp(this.footprint.material.opacity, spot ? 0.5 : 0, 14, dt);
    this.footprint.visible = this.footprint.material.opacity > 0.01;
    if (id === this.hovered) return;
    this.hovered = id;
    if (!this.down) this.canvas.style.cursor = id ? "pointer" : "";
    this.events.hover(id && this.label(id));
  }

  label(id: ThingId): string {
    switch (id) {
      case "lamp": return this.lampOn ? "Switch the lamp off" : "Switch the lamp on";
      case "button": return this.voyage.state.phase === "surface" ? "Go back down" : "Press the red button";
      case "log": return "Open the log book";
      case "gramophone": return this.musicOn ? "Stop the gramophone" : "Play the gramophone";
      case "telescope": return "Look through the telescope";
      case "bed": return "Lie down";
      case "armchair": return "Sit down";
      case "letter": return "Read what the keeper left";
      case "bell": return "Ring for Agnes";
      case "hatch": return "Try the door";
    }
  }

  private click() {
    const id = this.find();
    if (id) {
      this.act(id);
      return;
    }
    const spot = this.floor();
    if (spot) {
      this.player.walk(spot);
      this.events.used("walk");
    }
  }

  /** The place on the floor under the pointer, if the guest could walk there. */
  private floor(): Vector3 | null {
    if (this.player.pose?.kind === "scope" || Math.abs(this.pointer.x) > 1 || Math.abs(this.pointer.y) > 1) return null;
    this.raycaster.setFromCamera(this.pointer, this.player.camera);
    const spot = this.raycaster.ray.intersectPlane(FLOOR, new Vector3());
    return spot && Math.hypot(spot.x, spot.z) < 4.9 && this.raycaster.ray.origin.distanceTo(spot) < 12 ? spot : null;
  }

  /** Walk over to something without touching it. */
  visit(id: ThingId) {
    void this.audio.unlock();
    this.player.go(THINGS[id].pose, () => this.events.at(id));
    if (id === "bed" || id === "armchair") this.audio.play("chair");
    if (id === "telescope") this.audio.play("glass");
  }

  /** Chosen from the list instead of by hand: walk over first where that is half the fun. */
  use(id: ThingId) {
    if (id !== "button" && id !== "hatch") return this.act(id);
    void this.audio.unlock();
    this.player.go(THINGS[id].pose, () => {
      this.events.at(id);
      this.act(id);
    });
  }

  /** Use something. */
  act(id: ThingId) {
    void this.audio.unlock();
    switch (id) {
      case "lamp":
        this.lampOn = !this.lampOn;
        this.audio.play(this.lampOn ? "switchOn" : "switchOff");
        this.audio.setLamp(this.lampOn);
        if (this.lampOn) this.flicker = 0.28;
        this.events.lamp(this.lampOn);
        break;
      case "button": {
        this.press = 1;
        if (!this.voyage.press()) {
          this.audio.play("refuse");
          this.events.note(this.voyage.state.phase === "sinking" ? "Wait until the tower has settled." : "You are already on your way.");
        }
        if (this.voyage.state.phase !== "sinking" && this.player.pose === THINGS.button.pose) {
          // Look up from the button: the show is outside.
          setTimeout(() => {
            if (!this.disposed && this.player.pose === THINGS.button.pose) this.player.go(LOOKOUT);
          }, 900);
        }
        break;
      }
      case "gramophone":
        this.musicOn = !this.musicOn;
        this.audio.setMusic(this.musicOn);
        this.events.music(this.musicOn);
        break;
      case "log":
      case "letter":
        this.audio.play("page");
        this.visitQuietly(id);
        this.events.open(id);
        break;
      case "bell":
        this.bellSwing = 1;
        this.audio.play("bell");
        this.ocean.call();
        break;
      case "hatch":
        this.wheelSpeed = 3.2;
        this.audio.play("wheel");
        this.events.note("It turns a little, then stops. Something on the other side turns it back.");
        break;
      default:
        this.visit(id);
    }
    if (this.hovered === id) this.events.hover(this.label(id));
  }

  private visitQuietly(id: ThingId) {
    this.player.go(THINGS[id].pose);
  }

  leave() {
    this.player.leave();
  }

  /** While a panel is open the room stays visible but the keys belong to the panel. */
  setPanel(open: boolean) {
    this.player.enabled = !open;
    this.player.releaseKeys();
    if (!open && (this.player.pose === THINGS.log.pose || this.player.pose === THINGS.letter.pose)) this.player.leave();
  }

  setRegister(nights: Night[]) {
    drawRegister(this.register, nights);
  }

  play(cue: Cue) {
    this.audio.play(cue);
  }

  /** Hooks for automated checks: set up a view and a moment, draw it, and report. */
  debug = {
    view: (x: number, y: number, z: number, yaw: number, pitch: number, fov?: number) => {
      this.player.go({ kind: "stand", at: [x, y, z], look: [x - Math.sin(yaw) * Math.cos(pitch), y + Math.sin(pitch), z - Math.cos(yaw) * Math.cos(pitch)], fov });
      for (let i = 0; i < 50; i++) this.player.update(0.05, 0, 0, 0);
    },
    seek: (t: number) => this.voyage.seek(t),
    lamp: (on: boolean) => {
      this.lampOn = on;
      this.audio.setLamp(on);
      this.lamp = on ? 1 : 0;
    },
    run: (seconds: number) => {
      for (let i = 0; i < seconds * 30; i++) this.tick(1 / 30);
      this.draw();
    },
    info: () => ({ ratio: this.ratio, size: [this.renderer.domElement.width, this.renderer.domElement.height], calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, programs: this.renderer.info.programs?.length, textures: this.renderer.info.memory.textures, state: { ...this.voyage.state }, level: world.uLevel.value, exposure: this.post.look.exposure.value, sea: world.uSea.value.toArray(), bio: world.uBio.value }),
    things: () => this.things.map((t) => {
      const v = t.at.center.clone().project(this.player.camera);
      return { id: t.id, x: (v.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (0.5 - v.y * 0.5) * this.canvas.clientHeight, visible: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 };
    }),
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.cleanups.forEach((f) => f());
    this.audio.dispose();
    this.post.dispose();
    this.scene.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        for (const m of [o.material].flat() as Material[]) {
          if (m instanceof ShaderMaterial || m) m.dispose();
        }
      }
    });
    this.renderer.dispose();
  }
}

/** Screen pixels per CSS pixel, up to what is worth drawing. */
const density = () => Math.min(devicePixelRatio || 1, 2);

/** This browser or graphics card lacks something the room cannot do without. */
export class Unsupported extends Error {
  name = "Unsupported";
}

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const Q = new Quaternion(), V = new Vector3();
const FLOOR = new Plane(new Vector3(0, 1, 0), 0);
