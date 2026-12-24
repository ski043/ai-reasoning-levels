import * as THREE from "three";
import { Crowd } from "./crowd.ts";
import { growth } from "./growth.ts";
import { type Cue, Horn } from "./horn.ts";
import { Interior } from "./interior.ts";
import { Lens, prismPattern } from "./lens.ts";
import { land } from "./land.ts";
import { Life } from "./life.ts";
import { load } from "./load.ts";
import { noises, type Noises, RATE } from "./noise.ts";
import { smallGlass, windowRing } from "./panes.ts";
import { Post } from "./post.ts";
import { guess, photograph } from "./reflections.ts";
import { bearing, clamp, ease, lerp, polar, shared, smooth } from "./shared.ts";
import { pointScale, sights, Taxi } from "./sights.ts";
import { Sound } from "./sound.ts";
import { type Hit, pick, type Spot, type SpotId, spotsFrom } from "./spots.ts";
import { type Pose, Walker } from "./walker.ts";
import { Whale } from "./whale.ts";
import { Cat, Sparks } from "./wick.ts";

export type View = "log" | "letter" | "telescope" | "bed" | "armchair" | "helmet";

export type Phase = "outside" | "gliding" | "inside";

export type Status = { lamp: boolean; music: boolean; view: View | null; horn: boolean };

export type Hooks = {
  onProgress: (done: number) => void;
  /** Everything is there and the first picture has been drawn. */
  onReady: () => void;
  /** Where the guest is: still out in the water, on the way in, or in the room. */
  onPhase: (phase: Phase) => void;
  onHover: (label: string | null, x: number, y: number) => void;
  onSay: (text: string) => void;
  onStatus: (status: Status) => void;
  /** The guest walked or turned: the first instructions have done their job. */
  onMove: () => void;
  onLost: () => void;
};

const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const VIEWS: Record<View, { pose: Pose; seconds: number; reach: [number, number] }> = {
  log: { pose: { at: at(3.56, 1.46, 0), look: at(4.24, 0.79, 0), fov: 52 }, seconds: 1.5, reach: [0.3, 0.25] },
  letter: { pose: { at: at(3.90, 1.09, 0.455), look: at(4.143, 0.786, 0.465), fov: 45 }, seconds: 1.5, reach: [0.3, 0.25] },
  telescope: { pose: { at: at(-2.84, 1.44, -3.63), look: at(-42, 4.4, -72.7), fov: 62 }, seconds: 1.5, reach: [1.25, 0.42] },
  bed: { pose: { at: at(-4.18, 1.1, 0.06), look: at(-2.0, 2.75, -0.12), fov: 68 }, seconds: 2.0, reach: [3.2, 1.1] },
  armchair: { pose: { at: at(0.86, 1.14, -3.24), look: at(2.45, 0.7, -2.55), fov: 58 }, seconds: 1.7, reach: [3.2, 0.9] },
  helmet: { pose: { at: at(-1.98, 0.84, 2.76), look: at(-2.45, 0.66, 3.40), fov: 38 }, seconds: 1.4, reach: [0.4, 0.3] },
};

/** Where the guest stands at the beginning: just inside the south window, before the lamp. */
const START = { at: at(0.32, 1.65, 4.0), yaw: 0.075, pitch: 0.07 };

/** The way in: from the open water through the southern pane. */
const WAY = new THREE.CatmullRomCurve3([at(-9.2, 4.6, 19.5), at(-7.9, 4.0, 16.4), at(-4.1, 2.95, 11.2), at(-0.9, 2.46, 7.1), at(0.04, 2.38, 5.0), at(0.2, 2.02, 4.42), START.at.clone()], false, "centripetal");
/** Whoever does not say "come in" is fetched after this many seconds. */
const PATIENCE = 9;
const GLIDE = 7.4;
const LENS_TURN = (Math.PI * 2) / 28;
const wayAt = (into: number, t: number) => {
  const k = t * t * (3 - 2 * t);
  const drift = 0.06 * (1 - Math.exp(-into / 4));
  return WAY.getPointAt(clamp(drift * (1 - k) + k));
};

/** From here on the guest is inside. */
const GLASS = 5.02;

/** On very slow machines this share of the points in each direction is drawn. */
const LEAST = 0.35;
/** Milliseconds between two pictures from which on the guest would notice. */
const SLOW = 21.5;

/** Share of the progress that belongs to the files. */
const FETCHED = 0.6;

const TINTS = { desk: shared.uDesk.value.clone(), bedside: shared.uBedside.value.clone(), fire: shared.uFire.value.clone(), candle: new THREE.Color(1.0, 0.5, 0.2) };

const SAYS: Partial<Record<Cue, string>> = {
  horn: "Two notes go out into the dark.",
  answer: "Far out, something answers. In the same key.",
  near: "It is coming closer.",
  breath: "She looks in.",
  song: "She sings very quietly, so as not to break the glass.",
  farewell: "And back she goes, to wherever it is she keeps herself.",
};

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.05, 420);
  readonly post: Post;
  readonly shared = shared;
  readonly sea = new THREE.Group();
  readonly panes = new THREE.Group();
  walker!: Walker;
  interior!: Interior;
  horn!: Horn;
  whale!: Whale;
  sound: Sound | null = null;
  private noises: Noises | null = null;
  private lens!: Lens;
  private cat!: Cat;
  private sparks!: Sparks;
  private crowd!: Crowd;
  private readonly taxi = new Taxi();
  private readonly life = new Life();
  private readonly mark: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private spots: Spot[] = [];
  private helmetAt = at(0, 0, 0);
  private readonly ray = new THREE.Raycaster();
  private frame = 0;
  private last = 0;
  private gone = false;
  private seen = true;

  // What the guest has switched on.
  private lampOn = true;
  private deskOn = true;
  private bedsideOn = true;
  private music = false;
  private view: View | null = null;
  private muted = false;
  private quiet = false;

  // The same, as light that takes its time.
  private lamp = 1;
  private desk = 1;
  private bedside = 1;
  private lever = 1;
  private pressed = 0;
  private adapt = 0;
  private coal = 0;
  private steam = 0;
  private candle = 0;
  private hold: { from: number; until: number; now: () => number } | null = null;

  // The way in.
  private phase: Phase = "outside";
  private into = 0;
  private glideAt = 0;
  private swing = { angle: 0, seconds: 1, done: 0 };
  private fade = 0;
  private dazzle = 0;

  // Resolution.
  /** There is no graphics chip, or the browser does not use it: the processor has to draw. */
  private readonly chipless: boolean;
  private scale = 1;
  /** The stretch of time that is being watched: its beginning, its frames, and the longest of them. */
  private paceAt = 0;
  private frames = 0;
  private longest = 0;
  /** The last stretch had one long frame that did not fit in. */
  private odd = false;
  private raisedAt = -1e9;
  private changedAt = 0;
  /** How long to wait before more points are tried again, in milliseconds. */
  private patience = 3000;
  /** Pace before the last step down, and how many steps in a row brought nothing. */
  private slower = 0;
  private vain = 0;
  private restUntil = 0;
  /** How long to leave things alone once nothing helps. Every time it is longer. */
  private pause = 60_000;

  private zoom = 1;
  private wantZoom = 1;
  /** The eye is at the telescope, and how far the picture has already closed round it. */
  private peeping = false;
  private peep = 0;
  private readonly rest = new Map<string, { q: THREE.Quaternion; p: THREE.Vector3 }>();
  private readonly undo: (() => void)[] = [];
  private pointer: { x: number; y: number } | null = null;
  private hovered: string | null = null;
  private gears: Record<string, number> = {};
  private readonly pagesTexture = new Map<HTMLCanvasElement, THREE.CanvasTexture>();

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly hooks: Hooks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.info.autoReset = false;
    this.post = new Post(this.renderer, 4);
    const gl = this.renderer.getContext();
    // Firefox names the chip right away and warns whoever asks in the old manner. The others only tell when asked like that.
    const open = String(gl.getParameter(gl.RENDERER));
    const asked = /^webkit/i.test(open) ? gl.getExtension("WEBGL_debug_renderer_info") : null;
    this.chipless = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(asked ? String(gl.getParameter(asked.UNMASKED_RENDERER_WEBGL)) : open);
    this.mark = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uAge: { value: 9 } },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 vUv; uniform float uAge; void main() { float r = length(vUv), k = 0.25 + 0.6 * uAge; float ring = smoothstep(0.07, 0.0, abs(r - k)); gl_FragColor = vec4(vec3(0.9, 0.62, 0.28) * ring * max(1.0 - uAge, 0.0) * 0.6, 1.0); }",
    }));
    this.mark.renderOrder = 3;
    this.mark.visible = false;
  }

  /** `calm` spares people who asked for less motion the flight, the shaking and the swaying. */
  async start(options: { calm: boolean; inside: boolean; muted: boolean }) {
    this.muted = options.muted;
    this.on(this.canvas, "webglcontextlost", () => this.hooks.onLost());
    const { onProgress } = this.hooks;
    const assets = await load(this.chipless ? 1 : Math.min(8, this.renderer.capabilities.getMaxAnisotropy()), (share) => onProgress(share * FETCHED));
    if (this.gone) return;
    shared.uCookie.value = prismPattern();
    const black = new THREE.WebGLCubeRenderTarget(4).texture;
    shared.uEnvLit.value = black;
    shared.uEnvDark.value = black;
    const { anchors } = assets.plan;
    this.gears = assets.plan.gears;
    this.interior = new Interior(assets, true);
    this.paper = assets.texture("tex/paper_c").image as CanvasImageSource;
    this.lens = new Lens(this.interior);
    this.cat = new Cat(this.interior);
    this.sparks = new Sparks(anchors);
    this.interior.group.add(this.cat.mesh);
    this.scene.add(this.interior.group, this.lens.group);
    // Everything outside is drawn after the room, so that what the walls hide costs nothing.
    this.sea.renderOrder = 1;
    this.whale = new Whale(assets);
    this.sea.add(land(assets), growth(), sights(assets), this.taxi.group, this.life.group, this.whale.group);
    // Near things first, for the same reason. The ground and the open water come last.
    this.sea.traverse((o) => { if (o instanceof THREE.Mesh && o.renderOrder === 0) o.renderOrder = 2; });
    this.crowd = new Crowd(this.sea);
    this.panes.renderOrder = 2;
    const glass = windowRing(this.interior);
    const small = assets.parts.filter((p) => p.part.material === "glass_clear").map((p) => ({ geometry: p.geometry, atlas: p.part.atlas }));
    this.panes.add(glass, smallGlass(this.interior, small), this.sparks.group, this.mark);
    this.scene.add(this.sea, this.panes);

    // The browser can translate many shaders at the same time, in the background. If each had to wait until it is
    // first needed, a first visit would take many times as long, and the page would stand still meanwhile.
    const translated = Promise.all([this.renderer.compileAsync(this.scene, this.camera), this.post.compile()]);
    try {
      this.noises = noises();
    } catch {
      // Then the room is silent.
    }
    await Promise.race([translated, new Promise((resolve) => setTimeout(resolve, 30_000))]);
    if (this.gone) return;
    if (this.chipless) {
      // Here everything takes long, so only what is needed first is done now.
      this.settle(performance.now(), LEAST, true, true);
      guess(this.renderer);
    } else {
      this.resize();
      await this.prepare((share) => onProgress(lerp(FETCHED, 0.95, share)));
      if (this.gone) return;
      this.photograph();
    }
    onProgress(1);
    await new Promise((go) => setTimeout(go));
    if (this.gone) return;

    this.walker = new Walker(this.camera, this.canvas, assets.plan.obstacles, {
      onTap: (x, y) => this.tap(x, y),
      onStep: () => this.sound?.step(),
      onStir: () => {
        this.wake();
        if (this.phase === "outside") this.begin();
        else if (this.phase === "gliding") {
          if (this.into - this.glideAt > 0.8) this.enter();
        } else this.hooks.onMove();
      },
      onLeave: () => this.leave(),
    });
    this.walker.calm = options.calm;
    const knock = (glass.material as THREE.ShaderMaterial).uniforms.uKnock.value as THREE.Vector4;
    this.horn = new Horn(this.whale, this.life, this.walker, knock, (cue) => this.cue(cue));
    this.spots = spotsFrom(anchors, polar(4.77, 103, 0.88));
    this.helmetAt = new THREE.Vector3(...anchors.helmet);
    for (const [name, m] of this.interior.moving) this.rest.set(name, { q: m.quaternion.clone(), p: m.position.clone() });

    this.listen();
    this.resize();
    if (options.calm || options.inside) this.stand();
    else {
      this.interior.outside.value = 1;
      this.water(1);
      this.walker.enabled = false;
    }
    this.update(0);
    this.rehearse();
    this.last = performance.now();
    this.hooks.onReady();
    this.hooks.onPhase(this.phase);
    this.tell();
    this.loop(this.last);
  }

  // ------------------------------------------------------------ sound

  /** Browsers only allow sound after the guest has done something. */
  wake() {
    if (this.gone) return;
    if (!this.sound) {
      if (!this.noises) return;
      try {
        const place = (name: string, y = 0) => this.spots.find((s) => s.id === name)?.at.clone().add(at(0, y, 0)) ?? at(0, 1, 0);
        this.sound = new Sound(new AudioContext({ latencyHint: "interactive", sampleRate: RATE }), this.noises, { stove: place("stove"), horn: place("gramophone", 0.3), cat: place("cat") });
        this.sound.volume = this.muted ? 0 : 1;
        if (this.phase === "inside") this.sound.enter();
      } catch {
        return;
      }
    }
    const { ctx } = this.sound;
    if (ctx instanceof AudioContext && ctx.state === "suspended") void ctx.resume().catch(() => {});
  }

  set mute(v: boolean) {
    this.muted = v;
    this.wake();
    if (this.sound) this.sound.volume = v ? 0 : 1;
  }

  private cue(cue: Cue) {
    this.sound?.cue(cue);
    const text = SAYS[cue];
    if (text) this.hooks.onSay(text);
    if (cue === "over") this.tell();
  }

  // ------------------------------------------------------------ what the guest can do

  label(id: SpotId): string {
    switch (id) {
      case "lever": return this.lampOn ? "Great lamp · put it out" : "Great lamp · light it";
      case "button": return this.horn.running ? "Fog horn · she has heard you" : "Fog horn · do not sound";
      case "log": return "Logbook · book your stay";
      case "letter": return "A letter from the keeper";
      case "desk_lamp": return this.deskOn ? "Desk lamp · off" : "Desk lamp · on";
      case "bedside": return this.bedsideOn ? "Bedside lamp · blow it out" : "Bedside lamp · light it";
      case "candle": return "A candle";
      case "clock": return `Ship's clock · ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
      case "chart": return "The keeper's chart";
      case "stove": return "Stove · put on coal";
      case "kettle": return "Kettle";
      case "armchair": return "Sit by the fire";
      case "telescope": return "Telescope · look through";
      case "gramophone": return this.music ? "Gramophone · stop" : "Gramophone · play";
      case "helmet": return "A diver's helmet · look inside";
      case "bed": return "Lie down";
      case "cat": return "Wick";
      case "lens": return "The great lens";
      case "bottle": return "A ship in a bottle";
      case "books": return "The keeper's books";
      case "hatch": return "The hatch";
    }
  }

  act(id: SpotId) {
    this.wake();
    if (this.phase !== "inside") this.enter();
    const say = this.hooks.onSay;
    switch (id) {
      case "lever": this.switchLamp(); break;
      case "button": this.pressHorn(); break;
      case "log": case "letter": case "telescope": case "bed": case "armchair": case "helmet": this.visit(id); break;
      case "desk_lamp": this.deskOn = !this.deskOn; this.sound?.small(this.deskOn); break;
      case "bedside": this.bedsideOn = !this.bedsideOn; this.sound?.small(this.bedsideOn); break;
      case "candle": {
        const left = this.hold ? Math.max(0, this.hold.until - this.hold.now()) : 0;
        say(left > 0 ? `It burns for as long as the room is held. ${Math.floor(left / 60000)} minutes ${Math.floor(left / 1000) % 60} seconds are left.` : "It is lit when somebody holds the room, and burns for as long as the hold lasts.");
        break;
      }
      case "clock": say("The clock keeps the time of the world above. Nobody remembers winding it."); break;
      case "chart": say("The sea floor, sounded by hand over many years. He had the time."); break;
      case "books": say("Nautical Almanac. Whales. Old Songs. On Solitude. All of them read more than once."); break;
      case "bottle": say("The Adelaide, in a bottle. The real one lies outside, to the north-east."); break;
      case "hatch": say("The stairs go down into the tower. Something has made itself at home there, and has right of way."); break;
      case "lens": say("The great lens floats in a bath of mercury and turns once in 28 seconds. Four beams: a ship saw one flash every seven."); break;
      case "stove": this.coal = 1; this.sound?.coal(); break;
      case "kettle": this.steam = 1; this.sound?.kettle(); say("Tea. There is always tea."); break;
      case "gramophone": this.music = !this.music; this.sound?.play(this.music); break;
      case "cat": this.cat.pet(); this.quiet = false; this.sound?.purring(true); say("Wick. Ginger as a flame, and the tip of her tail is burnt."); break;
    }
    this.tell();
  }

  private switchLamp() {
    this.lampOn = !this.lampOn;
    this.deskOn = this.bedsideOn = this.lampOn;
    this.sound?.lever(this.lampOn);
    this.hooks.onMove();
  }

  private pressHorn() {
    this.pressed = 1.6;
    this.sound?.press();
    if (this.horn.press()) this.tell();
    else this.hooks.onSay(this.horn.time < 20 ? "She is on her way. Listen." : this.horn.time < 38 ? "She heard you. She is right there." : "She has only just left. Give her a moment.");
  }

  private visit(view: View) {
    const v = VIEWS[view];
    this.view = view;
    this.wantZoom = 1;
    this.peeping = false;
    if (view === "bed") this.sound?.sheets();
    this.walker.visit(v.pose, v.seconds, v.reach, () => {
      if (this.view !== view) return;
      if (view === "telescope") {
        this.sound?.slide();
        this.wantZoom = 4.4;
        this.peeping = true;
      }
      if (view === "helmet") {
        this.sparks.startle();
        this.sound?.bubbles();
        this.hooks.onSay("Somebody lives in there. Somebody with eight arms, and very little patience.");
      }
    });
    this.tell();
  }

  /** Back to where the guest stood before. */
  leave() {
    if (!this.view) return;
    const was = this.view;
    this.view = null;
    this.wantZoom = 1;
    this.peeping = false;
    this.walker.leave(was === "bed" ? 1.6 : 1.1);
    this.tell();
  }

  private tell() {
    this.hooks.onStatus({ lamp: this.lampOn, music: this.music, view: this.view, horn: this.horn.running });
  }

  /** The candle on the desk burns down while a stay is on hold. */
  setHold(hold: { from: number; until: number; now: () => number } | null) {
    this.hold = hold;
  }

  /** The paper the logbook is made of. */
  paper: CanvasImageSource | null = null;

  /** Lays freshly written pages into the open logbook. */
  setPages(canvas: HTMLCanvasElement) {
    let t = this.pagesTexture.get(canvas);
    if (!t) {
      t = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      this.pagesTexture.set(canvas, t);
    }
    t.needsUpdate = true;
    if (this.interior) this.interior.pages.value = t;
  }

  // ------------------------------------------------------------ pointer

  private hit(x: number, y: number): Hit {
    const box = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2), this.camera);
    return pick(this.ray.ray, this.spots);
  }

  private tap(x: number, y: number) {
    if (this.phase !== "inside" || this.walker.busy) return;
    if (this.view === "telescope") return;
    const hit = this.hit(x, y);
    if (!hit) return;
    if ("spot" in hit) {
      this.act(hit.spot);
      return;
    }
    if (this.view) this.leave();
    else if ("floor" in hit) {
      const r = Math.hypot(hit.floor.x, hit.floor.z);
      const p = hit.floor.clone().multiplyScalar(r > 4.2 ? 4.2 / r : 1);
      this.walker.walkTo(p);
      this.mark.position.set(p.x, 0.012, p.z);
      this.mark.material.uniforms.uAge.value = 0;
      this.mark.visible = true;
      this.hooks.onMove();
    } else {
      const r = Math.hypot(hit.window.x, hit.window.z);
      this.walker.walkTo(hit.window.clone().multiplyScalar(4.15 / r));
      this.hooks.onMove();
    }
  }

  private on(target: EventTarget, type: string, fn: (e: never) => void, options?: AddEventListenerOptions) {
    target.addEventListener(type, fn as EventListener, options);
    this.undo.push(() => target.removeEventListener(type, fn as EventListener, options));
  }

  private listen() {
    const on = this.on.bind(this);
    on(this.canvas, "pointermove", (e: PointerEvent) => { this.pointer = e.pointerType === "touch" ? null : { x: e.clientX, y: e.clientY }; });
    on(this.canvas, "pointerleave", () => { this.pointer = null; });
    // Inside a frame the keys only arrive once the page has the focus.
    on(this.canvas, "pointerdown", () => this.canvas.focus({ preventScroll: true }));
    on(this.canvas, "wheel", (e: WheelEvent) => {
      if (!this.view || this.view === "log") return;
      e.preventDefault();
      this.closer(Math.exp(-e.deltaY * 0.0014));
    }, { passive: false });
    on(window, "keydown", (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || !this.view || this.view === "log") return;
      if (e.key === "+" || e.key === "=") this.closer(1.25);
      if (e.key === "-" || e.key === "_") this.closer(0.8);
    });
    on(document, "visibilitychange", () => {
      this.paceAt = 0;
      const ctx = this.sound?.ctx;
      if (!(ctx instanceof AudioContext)) return;
      if (document.hidden) void ctx.suspend().catch(() => {});
      else void ctx.resume().catch(() => {});
    });
    const watch = new IntersectionObserver((list) => { this.seen = list[list.length - 1].isIntersecting; });
    watch.observe(this.canvas);
    this.undo.push(() => watch.disconnect());
  }

  private closer(by: number) {
    const [least, most] = this.view === "telescope" ? [2.5, 14] : [1, 2.6];
    this.wantZoom = clamp(this.wantZoom * by, least, most);
  }

  private hover() {
    const p = this.pointer;
    let label: string | null = null;
    let cursor = this.walker.dragging ? "grabbing" : "grab";
    if (p && !this.walker.dragging && !this.walker.busy && this.phase === "inside" && this.view !== "telescope") {
      const hit = this.hit(p.x, p.y);
      if (hit && "spot" in hit) {
        label = this.label(hit.spot);
        cursor = "pointer";
      }
    }
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
    if (label !== this.hovered || label) this.hooks.onHover(label, p?.x ?? 0, p?.y ?? 0);
    this.hovered = label;
  }

  // ------------------------------------------------------------ the way in

  private stand() {
    this.phase = "inside";
    this.interior.outside.value = 0;
    this.water(0);
    this.walker.enabled = true;
    this.walker.place(START.at, START.yaw, START.pitch);
    this.sound?.enter();
  }

  /** From out there the beams are slim and clear and the tower catches some light. From inside they would only be glare. */
  private water(out: number) {
    shared.uMurk.value = lerp(0.03, 0.034, out);
    shared.uClear.value = lerp(19, 5.2, out);
    shared.uSlim.value = lerp(1, 0.62, out);
    shared.uMoon.value.setRGB(0.012, 0.052, 0.066).multiplyScalar(out);
  }

  /** The guest is let in: the glide through the glass begins. */
  begin() {
    if (this.phase !== "outside") return;
    this.phase = "gliding";
    this.glideAt = this.into;
    this.wake();
    // Hurry or slow the lens a little, so that a beam meets the guest just as they come through the glass.
    let t = 0;
    let p = START.at;
    for (; t < 1; t += 0.004) {
      p = wayAt(this.into + t * GLIDE, t);
      if (Math.hypot(p.x, p.z) < GLASS) break;
    }
    const seconds = t * GLIDE;
    const quarter = Math.PI / 2;
    const off = bearing(p.x, p.z) - (shared.uTurn.value + seconds * LENS_TURN);
    this.swing = { angle: off - Math.round(off / quarter) * quarter, seconds, done: 0 };
    this.hooks.onPhase("gliding");
  }

  /** Cuts the way in short. */
  enter() {
    if (this.phase === "inside") return;
    this.fade = 0;
    this.stand();
    this.hooks.onPhase("inside");
  }

  private glide(dt: number) {
    this.into += dt;
    if (this.phase === "outside" && this.into > PATIENCE) this.begin();
    const since = this.phase === "gliding" ? this.into - this.glideAt : 0;
    const t = clamp(since / GLIDE);
    const k = t * t * (3 - 2 * t);
    const p = wayAt(this.into, t);
    const { yaw, pitch } = START;
    const q = at(0, 2.5, 0).lerp(at(START.at.x - Math.sin(yaw) * 4, START.at.y + Math.tan(pitch) * 4, START.at.z - Math.cos(yaw) * 4), smooth(0.55, 1, k));
    const aim = Walker.aim(p, q);
    this.walker.place(p, aim.yaw, aim.pitch, lerp(50, 62, smooth(0.35, 1, k)));
    if (this.phase === "gliding") {
      const done = smooth(0, 1, since / this.swing.seconds);
      shared.uTurn.value += this.swing.angle * (done - this.swing.done);
      this.swing.done = done;
    }
    const r = Math.hypot(p.x, p.z);
    if (r < GLASS && this.interior.outside.value === 1) {
      this.interior.outside.value = 0;
      this.dazzle = 1;
      this.sound?.enter();
    }
    this.water(1 - smooth(8.5, 4.6, r));
    if (t >= 1) {
      this.stand();
      this.hooks.onPhase("inside");
    }
  }

  // ------------------------------------------------------------ pictures

  private photograph() {
    // These would stand in the way, or they change all the time.
    const hidden = [this.lens.group, this.life.group, this.panes];
    for (const h of hidden) h.visible = false;
    shared.uPattern.value = 0;
    photograph(this.renderer, this.scene, at(0, 2.3, 0), (lit) => {
      shared.uLamp.value = shared.uEnvMix.value = lit ? 1 : 0;
      shared.uDesk.value.copy(TINTS.desk).multiplyScalar(lit ? 1 : 0);
      shared.uBedside.value.copy(TINTS.bedside).multiplyScalar(lit ? 1 : 0);
    });
    for (const h of hidden) h.visible = true;
    shared.uPattern.value = 1;
  }

  /**
   * Draws one triangle of every kind of thing, also of those that only appear later. The graphics chip prepares a
   * material when it is drawn for the first time. On a first visit that takes a tenth of a second for each, during
   * which nothing on the page can move. So it is done now, one by one, and in larger portions if it goes quickly.
   */
  private async prepare(onProgress: (share: number) => void) {
    const kinds = new Map<string, THREE.Object3D>();
    // Some things share a shape. Undone backwards, everything is as it was.
    const undo: (() => void)[] = [];
    this.scene.traverse((o) => {
      const { visible, frustumCulled } = o;
      const { mask } = o.layers;
      undo.unshift(() => {
        Object.assign(o, { visible, frustumCulled });
        o.layers.mask = mask;
      });
      o.visible = true;
      o.frustumCulled = false;
      const { material, geometry } = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      if (!material) return;
      // The camera does not look at this layer. Unlike `visible`, it says nothing about what hangs on the thing.
      o.layers.set(1);
      const { start, count } = geometry.drawRange;
      undo.unshift(() => geometry.setDrawRange(start, count));
      geometry.setDrawRange(0, 3);
      if (o instanceof THREE.InstancedMesh) {
        const many = o.count;
        undo.unshift(() => { o.count = many; });
        o.count = 1;
      }
      kinds.set([o.type, material.uuid, ...Object.keys(geometry.attributes)].join(), o);
    });
    const left = [...kinds.values()];
    const all = left.length;
    const gl = this.renderer.getContext();
    let many = 1;
    while (left.length && !this.gone) {
      const some = left.splice(0, many);
      for (const o of some) o.layers.set(0);
      // An answer only comes once everything before it has been prepared. If other pages keep the chip busy, the first
      // one takes long as well. Then small portions would only mean waiting in line more often.
      const from = performance.now();
      gl.getError();
      const line = performance.now();
      this.renderer.setRenderTarget(this.post.target);
      this.renderer.render(this.scene, this.camera);
      gl.getError();
      const own = performance.now() - line - (line - from);
      many = own < 25 ? many * 2 : Math.ceil(many / 2);
      for (const o of some) o.layers.set(1);
      onProgress(1 - left.length / all);
      // In a hidden page nothing has to move, and this would take a whole second.
      if (!document.hidden) await new Promise((go) => setTimeout(go));
    }
    this.renderer.setRenderTarget(null);
    for (const f of undo) f();
  }

  resize() {
    if (!this.interior) return;
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    // Three million points are plenty, even on a very fine or a very large screen.
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.max(0.7, Math.sqrt(3.0e6 / (w * h)))) * this.scale;
    const [pw, ph] = [Math.max(2, Math.round(w * ratio)), Math.max(2, Math.round(h * ratio))];
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(pw, ph, false);
    this.post.resize(pw, ph);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Draws a picture or two before the curtain rises, to find out how much this machine can take. */
  private rehearse() {
    const gl = this.renderer.getContext();
    const point = new Uint8Array(4);
    const take = () => {
      const from = performance.now();
      this.draw();
      // Asking for a point of the picture is the only way to wait until it is finished.
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, point);
      return performance.now() - from;
    };
    // The first one does not count: it has to wait for everything that was asked for before.
    take();
    if (this.bare) return;
    let ms = take();
    if (ms > 40 && ms < 250) ms = Math.min(ms, take());
    if (ms <= 40) return;
    this.help(ms, performance.now());
    // Without smoothed edges everything has to be prepared once more.
    if (this.post.plain) take();
  }

  /** For a machine that is far too slow: a lot of help at once. */
  private help(ms: number, now: number) {
    if (ms > 150) this.settle(now, LEAST, true, true);
    else this.settle(now, Math.max(0.5, this.scale * Math.sqrt(20 / ms)), this.crowd.thin, this.post.plain);
  }

  /** Draws fewer points when the machine cannot keep up, then fewer corals, then no smooth edges. Tries again later. */
  private keepPace(ms: number, now: number) {
    const span = now - this.paceAt;
    // The guest was somewhere else, or it all begins.
    const fresh = this.paceAt === 0;
    if (!fresh) {
      this.frames++;
      this.longest = Math.max(this.longest, ms);
      if (span < 1100) return;
    }
    const { frames, longest, odd } = this;
    this.paceAt = now;
    this.frames = this.longest = 0;
    if (fresh) return;

    // One long frame is a hiccup. Only if the next stretch has one as well, it belongs to the pace.
    let pace = span / frames;
    const steady = frames > 3 ? (span - longest) / (frames - 1) : 0;
    this.odd = pace > SLOW && steady <= SLOW;
    if (this.odd && !odd) {
      if (!steady) return;
      pace = steady;
    }

    const { thin } = this.crowd;
    const { plain } = this.post;
    const least = this.scale <= (plain ? LEAST : 0.5);
    if (pace > SLOW && !this.bare && now > this.restUntil) {
      if (now - this.raisedAt < 8000) {
        // A step up that has to be taken back at once is not tried again soon.
        this.patience = Math.min(this.patience * 2, 300_000);
        this.raisedAt = -1e9;
      }
      if (pace > 60 && !least) {
        this.slower = this.vain = 0;
        this.help(pace, now);
        return;
      }
      this.vain = this.slower && pace > this.slower * 0.93 ? this.vain + 1 : 0;
      this.slower = pace;
      if ((least || this.vain === 1) && !thin) {
        this.settle(now, this.scale, true, plain);
        return;
      }
      // Nothing helps if a battery saver or another program sets the pace. Then the picture may as well be sharp and rich.
      if (this.vain >= 2) {
        this.vain = this.slower = 0;
        this.restUntil = now + this.pause;
        this.pause *= 4;
        this.settle(now, 1, false, false);
        return;
      }
      if (least) this.settle(now, this.scale, thin, true);
      else this.settle(now, Math.max(plain ? LEAST : 0.5, this.scale * (pace > 34 ? 0.72 : 0.86)), thin, plain);
    } else if (pace < 17.6 && (this.scale < 1 || plain || thin) && now - this.changedAt > (this.scale < 1 || plain ? this.patience : Math.max(this.patience, 60_000))) {
      this.slower = this.vain = 0;
      this.raisedAt = now;
      if (plain && this.scale >= 0.5) this.settle(now, this.scale, thin, false);
      else if (this.scale < 1) this.settle(now, Math.min(1, this.scale * 1.13), thin, plain);
      else this.settle(now, 1, false, false);
    }
  }

  /** Less than this cannot be drawn. */
  private get bare() {
    return this.scale <= LEAST && this.crowd.thin && this.post.plain;
  }

  private settle(now: number, scale: number, thin: boolean, plain: boolean) {
    this.changedAt = now;
    this.scale = scale;
    this.crowd.thin = thin;
    this.post.plain = plain;
    this.resize();
  }

  private loop = (now: number) => {
    this.frame = requestAnimationFrame(this.loop);
    const ms = now - this.last;
    this.last = now;
    if (!this.seen) {
      this.paceAt = 0;
      return;
    }
    this.keepPace(ms, now);
    // A slow machine draws fewer pictures, but time goes on as usual, in steps that nothing stumbles over.
    // The first frame can carry a time stamp from before the start.
    let left = clamp(ms / 1000, 0, 1);
    do {
      const dt = Math.min(left, 0.05);
      this.update(dt);
      left -= dt;
    } while (left > 1e-4);
    this.draw();
  };

  update(dt: number) {
    const time = (shared.uTime.value += dt);
    shared.uTurn.value += dt * LENS_TURN;
    if (this.phase !== "inside") this.glide(dt);
    this.lens.turn(shared.uTurn.value);
    this.taxi.update(time);
    this.life.update(dt);
    this.horn.update(dt);
    this.walker.shake = this.horn.shake;
    this.light(dt, time);
    this.move(dt, time);

    this.zoom = ease(this.zoom, this.wantZoom, 4.5, dt);
    this.walker.zoom = this.zoom;
    this.peep = clamp(this.peep + (this.peeping ? dt / 0.35 : -dt / 0.2));
    const peeping = this.peep > 0.5;
    this.interior.group.visible = this.lens.group.visible = this.panes.visible = !peeping;
    this.post.finish.uniforms.uPeep.value = this.peep;
    this.walker.update(dt);
    this.hover();

    this.fade = Math.min(1, this.fade + dt / 0.9);
    this.dazzle = Math.max(0, this.dazzle - dt / 1.5);
    this.post.finish.uniforms.uFadeIn.value = smooth(0, 1, this.fade) * (1 - 0.9 * Math.max(0, 1 - Math.abs(this.peep - 0.5) * 4));
    pointScale.value = this.post.target.height / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.sound?.update({ at: this.camera.position, yaw: this.walker.yaw, lamp: shared.uLamp.value, shake: this.horn.shake });
  }

  private light(dt: number, time: number) {
    const { horn } = this;
    const flick = (a: number, b: number, c: number) => 0.5 + 0.5 * Math.sin(time * a + 1.7 * Math.sin(time * b)) * Math.sin(time * c);
    this.lamp = ease(this.lamp, this.lampOn ? 1 : 0, this.lampOn ? 3.4 : 9, dt);
    this.desk = ease(this.desk, this.deskOn ? 1 : 0, 14, dt);
    this.bedside = ease(this.bedside, this.bedsideOn ? 1 : 0, 7, dt);
    // The burner stutters while it catches.
    const catching = this.lampOn && this.lamp < 0.9 ? 0.72 + 0.28 * Math.sin(time * 47) : 1;
    const own = this.lamp * catching * horn.lamp;
    const level = Math.max(own < 0.002 ? 0 : own, horn.relight);
    shared.uLamp.value = level;
    shared.uEnvMix.value = clamp(level);
    this.lens.blink.value = level > 0.5 ? 0 : Math.max(ease(this.lens.blink.value, 0, 0.55, dt), this.lampOn ? 0 : smooth(0.02, 0.6, this.lamp));
    const sag = lerp(1, horn.lamp, 0.8);
    shared.uDesk.value.copy(TINTS.desk).multiplyScalar(this.desk * sag);
    const oil = this.bedside * (0.93 + 0.10 * flick(5.1, 2.3, 3.7));
    shared.uBedside.value.copy(TINTS.bedside).multiplyScalar(oil);
    this.sparks.bedside.value = this.bedside * (0.95 + 0.08 * flick(6.3, 2.9, 4.1));
    this.coal = Math.max(0, this.coal - dt / 7);
    shared.uFire.value.copy(TINTS.fire).multiplyScalar((0.80 + 0.34 * flick(7.3, 3.1, 4.9)) * (1 + 1.3 * smooth(0, 0.6, this.coal)));

    // The eye: quick to close, slow to open.
    const bright = level + 0.10 * this.desk * sag + 0.07 * this.bedside;
    const dark = Math.max(1 - smooth(0, 0.55, bright), horn.gloom * 0.92);
    this.adapt = ease(this.adapt, dark, dark > this.adapt ? 0.95 : 3.6, dt);
    shared.uGlow.value = this.adapt ** 1.4;
    const finish = this.post.finish.uniforms;
    finish.uExposure.value = 1.75 * lerp(1, 2.45, this.adapt) * (1 + 5 * this.dazzle ** 3);
    (finish.uCool.value as THREE.Color).setRGB(lerp(1, 0.95, this.adapt), 1, lerp(1, 1.05, this.adapt));

    // The candle of a held stay.
    const left = this.hold ? clamp((this.hold.until - this.hold.now()) / Math.max(1, this.hold.until - this.hold.from)) : 0;
    this.candle = ease(this.candle, left > 0 ? 1 : 0, 5, dt);
    const tall = this.hold ? 0.014 + 0.116 * left : 0.13;
    const stick = this.interior.moving.get("candle");
    const foot = this.rest.get("candle")?.p.y ?? 0.8125;
    if (stick) {
      const h = ease(stick.scale.y, tall, 3, dt);
      stick.scale.set(1, h > 1 - 1e-6 || h < 0 ? tall : h, 1);
      this.sparks.candleAt.y = foot + stick.scale.y + 0.004;
      this.interior.flameAt.value = foot + stick.scale.y;
    }
    const wick = this.candle * (0.88 + 0.2 * flick(8.7, 3.7, 5.3));
    shared.uCandle.value.copy(TINTS.candle).multiplyScalar(wick * 0.8);
    this.sparks.candle.value = wick;
  }

  private readonly turnBy = new THREE.Quaternion();
  private static readonly X = at(1, 0, 0);
  private static readonly Y = at(0, 1, 0);
  private static readonly Z = at(0, 0, 1);

  private spin(name: string, axis: THREE.Vector3, angle: number) {
    const m = this.interior.moving.get(name);
    const r = this.rest.get(name);
    if (m && r) m.quaternion.copy(r.q).multiply(this.turnBy.setFromAxisAngle(axis, angle));
  }

  private move(dt: number, time: number) {
    for (const [name, turns] of Object.entries(this.gears)) this.spin(name, Engine.Z, turns * Math.PI * 2 * time);
    const now = new Date();
    const minutes = now.getMinutes() + now.getSeconds() / 60;
    this.spin("clock_minute", Engine.Y, (-minutes / 60) * Math.PI * 2);
    this.spin("clock_hour", Engine.Y, (-((now.getHours() % 12) + minutes / 60) / 12) * Math.PI * 2);
    this.lever = ease(this.lever, this.lampOn ? 1 : 0, 13, dt);
    this.spin("lever", Engine.Z, this.lever * Math.PI);
    this.pressed = Math.max(0, this.pressed - dt / 0.5);
    this.interior.pressed.value = Math.max(Math.min(1, this.pressed), this.horn.running ? 0.35 + 0.25 * Math.sin(time * 3) : 0);
    const button = this.interior.moving.get("button");
    const rest = this.rest.get("button");
    if (button && rest) button.position.copy(rest.p).addScaledVector(at(0, 1, 0).applyQuaternion(rest.q), -0.013 * Math.min(1, this.pressed));
    if (this.music) this.disc += dt * 8.17;
    this.spin("disc", Engine.Y, -this.disc);
    this.cat.update(dt, this.camera);
    if (!this.cat.purring && !this.quiet) {
      this.quiet = true;
      this.sound?.purring(false);
    }
    this.steam = Math.max(0, this.steam - dt / 6);
    this.sparks.steam.value = smooth(0, 0.5, this.steam);
    this.sparks.update(dt, this.camera.position, this.helmetAt);
    if (this.mark.visible) {
      const age = this.mark.material.uniforms.uAge;
      age.value += dt / 0.7;
      if (age.value > 1) this.mark.visible = false;
    }
  }

  private disc = 0;

  draw() {
    this.renderer.info.reset();
    this.post.finish.uniforms.uClock.value = shared.uTime.value;
    this.camera.updateMatrixWorld();
    this.crowd.look(this.camera);
    this.post.render(this.scene, this.camera);
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.frame);
    for (const f of this.undo) f();
    this.walker?.dispose();
    this.sound?.dispose();
    this.post.dispose();
    for (const t of this.pagesTexture.values()) t.dispose();
    this.renderer.dispose();
  }
}
