import * as THREE from "three";
import { bookingStore } from "../client/bookings";
import { RoomAudio, type SfxName } from "./audio";
import { loadFonts } from "./canvases";
import { Cat } from "./cat";
import { Champagne } from "./champagne";
import { SuiteClock } from "./clock";
import { Confetti } from "./confetti";
import { Fireworks } from "./fireworks";
import { GlassDome } from "./glass";
import { box, type Hit, type Hotspot, Picker } from "./hotspots";
import { BALCONY, DOOR, GLOBE, type Quality, ROOM, SIDE_WINDOW } from "./layout";
import { MiniGlobe } from "./miniGlobe";
import { FOV, Player, type Spot } from "./player";
import { PostPipeline } from "./post";
import { guessQuality, Resolution } from "./quality";
import { GlobeSnow, RoomSnow } from "./snow";
import { Suite } from "./suite";
import { FRONT_ROW, Midnight, type Stage } from "./surprise";
import { FLASH_REACH } from "./types";
import { Village } from "./village";
import { GiantWorld } from "./world";

/** What the page around the canvas needs to know. A new object after every change. */
export interface RoomView {
  /** Text next to the pointer, or in the middle of the view for the keyboard. */
  label: string | null;
  /** Something can be used here, as opposed to "walk there". */
  usable: boolean;
  caption: string | null;
  scope: boolean;
  seated: boolean;
  pointerLocked: boolean;
  /** The label belongs in the middle, because the guest is using the keyboard. */
  centred: boolean;
  lamps: boolean;
  doorOpen: boolean;
  record: boolean;
  midnight: boolean;
  muted: boolean;
}

export type Picture = "canvas_rules" | "canvas_plan" | "canvas_poster" | "canvas_founder" | "canvas_print1" | "canvas_print2" | "canvas_hanger" | "canvas_card";

/** What has to survive when the graphics card fails and the room is built again. */
export interface Memory {
  quality: Quality;
  calm: boolean;
  muted: boolean;
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  lamps: boolean;
  door: boolean;
  record: boolean;
  corked: boolean;
}

export interface ExperienceOptions {
  canvas: HTMLCanvasElement;
  quality?: Quality;
  calm?: boolean;
  onProgress?(fraction: number): void;
  onReservations(): void;
  onPicture(name: Picture): void;
  memory?: Memory | null;
}

export const SPOTS = {
  start: { x: 1.75, z: 2.65, look: [-0.25, 1.22, -3.4] },
  window: { x: -0.05, z: -2.7, look: [1.0, 3.4, -60] },
  balcony: { x: 0, z: -5.05, look: [1.2, 1.9, -60] },
  button: { x: 0.95, z: -2.45, look: [1.2, 1.42, -3.4] },
  inside: { x: 0, z: -2.3, look: [0.3, 1.3, 2] },
  switch: { x: -0.95, z: -2.45, look: [-1.2, 1.42, -3.4] },
  desk: { x: 1.95, z: -0.05, look: [3.6, 1.45, -0.66] },
  telescope: { x: 2.3, z: -1.95, look: [2.65, 1.45, -4] },
  gramophone: { x: -0.55, z: 2.2, look: [-0.5, 1.15, 3.2] },
  bed: { x: -2.15, z: 0.55, eye: 1.15, look: [0.6, 1.9, -20], seat: true },
  armchair: { x: -2.56, z: -2.2, eye: 1.26, look: [-1.85, 1.42, -6], seat: true },
} satisfies Record<string, Spot>;
export type SpotName = keyof typeof SPOTS;

/** What a place on the plan is there for. E uses this first, although smaller things may lie closer. */
const PURPOSE: Partial<Record<SpotName, string>> = { button: "button", desk: "board", switch: "switch_window", gramophone: "record", telescope: "telescope" };

const SAMPLES: Record<Quality, number> = { low: 2, medium: 4, high: 4 };
const MAX_PIXELS: Record<Quality, number> = { low: 1.3e6, medium: 2.6e6, high: 4.6e6 };
/** Dragging: how much faster than the picture under the hand. Fingers have less room. */
const DRAG_GAIN = { mouse: 1.45, touch: 2.2 };
const DRAG_UNIT = 2 * Math.tan((FOV * Math.PI) / 360);
/** A hurried guest presses twice; the second press is not meant for what lies behind the button. */
const BUTTON_PAUSE = 1.6;
const MOUSE_LOOK = 0.0019;
const SCOPE_EYE = new THREE.Vector3(1.1, 1.85, -5.75);
const OPENINGS: readonly (readonly [number, number, number, number])[] = [
  [DOOR.minX, DOOR.maxX, 0, DOOR.maxY],
  [SIDE_WINDOW.minX, SIDE_WINDOW.maxX, SIDE_WINDOW.minY, SIDE_WINDOW.maxY],
  [-SIDE_WINDOW.maxX, -SIDE_WINDOW.minX, SIDE_WINDOW.minY, SIDE_WINDOW.maxY],
];
const { damp, clamp } = THREE.MathUtils;

export class Experience {
  readonly audio = new RoomAudio();
  readonly player = new Player();
  view: RoomView = { label: null, usable: false, caption: null, scope: false, seated: false, pointerLocked: false, centred: false, lamps: true, doorOpen: false, record: false, midnight: false, muted: false };

  private readonly renderer: THREE.WebGLRenderer;
  private readonly post: PostPipeline;
  private readonly quality: Quality;
  private resolution!: Resolution;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 900);
  private readonly listeners = new Set<() => void>();
  private readonly cleanups: (() => void)[] = [];
  private stage!: Stage;
  private midnight!: Midnight;
  private clock!: SuiteClock;
  private miniGlobe!: MiniGlobe;
  private picker!: Picker;
  private outdoors: THREE.Object3D[] = [];
  private ring!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  private frameRequest = 0;
  private lastFrame = 0;
  private time = 0;
  private running = false;
  private disposed = false;
  private abort: ((reason: Error) => void) | null = null;

  private lampsOn = true;
  private lampLevel = 1;
  private switchTilt = 0;
  private doorGoal = 0;
  private doorSpeed = 0;
  private recordSpin = 0;
  private fireBoost = 0;
  private paused = false;
  private oddFrame = false;
  private resized = false;
  private flurry = 0;
  private champagne!: Champagne;
  private boardPulse = 0;
  private bellSwing = 0;

  private catAwake = false;
  private catWatched = 0;
  private catAlone = 0;
  private catClose = 0;
  private catBell = 0;

  private scopeOn = false;
  private scopeMix = 0;
  private readonly scopeAim = { yaw: 0, pitch: 0, fov: 9 };

  private pointer: { x: number; y: number; inside: boolean } = { x: 0, y: 0, inside: false };
  private drag: { id: number; x: number; y: number; moved: number; at: number } | null = null;
  /** The head goes on turning for a moment after a drag, radians per second. */
  private swing = { yaw: 0, pitch: 0, at: 0 };
  private pressedAt = -10;
  private catInView = false;
  private hover: Hit = null;
  private byKeyboard = false;
  /** The place last chosen on the plan. */
  private cameFor: SpotName | null = null;
  private captionUntil = 0;
  /** From the booking desk, while the guest is reading something else. */
  private newsForLater = "";
  private exposure = 1.38;
  private lampEyes = 1;
  private readonly flashSum = new THREE.Color();
  private readonly scratch = new THREE.Vector3();

  static async create(options: ExperienceOptions) {
    const experience = new Experience(options);
    try {
      // without a graphics card, waiting for the shaders would never end
      await Promise.race([experience.load(), new Promise<never>((_, reject) => (experience.abort = reject))]);
    } catch (error) {
      experience.dispose();
      throw error;
    }
    return experience;
  }

  private constructor(private readonly options: ExperienceOptions) {
    this.renderer = new THREE.WebGLRenderer({ canvas: options.canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: "high-performance" });
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    this.quality = options.memory?.quality ?? options.quality ?? guessQuality(this.renderer);
    this.post = new PostPipeline(this.renderer, SAMPLES[this.quality]);
    this.player.calm = options.memory?.calm ?? options.calm ?? false;
    const lost = () => {
      this.stop();
      this.abort?.(new Error("The graphics context was lost"));
    };
    options.canvas.addEventListener("webglcontextlost", lost);
    this.cleanups.push(() => options.canvas.removeEventListener("webglcontextlost", lost));
  }

  remember(): Memory {
    const { player, view } = this;
    const { x, z } = player.standing;
    return { quality: this.quality, calm: player.calm, muted: view.muted, x, z, yaw: player.yaw, pitch: player.pitch, lamps: this.lampsOn, door: this.doorGoal === 1, record: view.record, corked: !this.champagne.open };
  }

  private recall({ x, z, yaw, pitch, lamps, door, record, corked, muted }: Memory) {
    const { player } = this;
    player.position.set(x, player.position.y, z);
    player.yaw = yaw;
    player.pitch = pitch;
    this.lampsOn = lamps;
    this.doorGoal = player.walkway.door = door ? 1 : 0;
    if (!corked) this.champagne.leaveOpen();
    this.audio.setGramophone(record);
    this.audio.muted = muted;
    this.set({ lamps, doorOpen: door, record, muted });
  }

  // ------------------------------------------------------------------ Loading

  private async load() {
    const { quality, renderer, scene } = this;
    this.audio.prepare();
    const base = "/assets/";
    const parts = { suite: 0, cat: 0, world: 0, village: 0, shaders: 0 };
    const weight = { suite: 0.34, cat: 0.12, world: 0.14, village: 0.25, shaders: 0.15 };
    const report = (part: keyof typeof parts, f: number) => {
      parts[part] = Math.max(parts[part], Math.min(1, f));
      this.options.onProgress?.(Object.entries(parts).reduce((sum, [k, v]) => sum + v * weight[k as keyof typeof weight], 0));
    };
    await loadFonts();
    const [suite, cat, world, village] = await Promise.all([
      Suite.load({ renderer, base, onProgress: (f) => report("suite", f) }),
      Cat.load({ quality, base, onProgress: (f) => report("cat", f) }),
      GiantWorld.load({ quality, base }).then((w) => (report("world", 1), w)),
      Village.load({ quality, base, renderer }).then((v) => (report("village", 1), v)),
    ]);
    if (this.disposed) throw new Error("disposed");

    const snow = new GlobeSnow({ quality, keepOut: [box(-11, 11, -9, 9, -3.7, 9), box(-2.7, 2.7, -0.3, 0, -5.7, -3.6)] });
    const roomSnow = new RoomSnow({ quality });
    const glass = new GlassDome({ quality });
    const fireworks = new Fireworks({ quality });
    const confetti = new Confetti({ quality, surfaces: [box(-3.4, -1.45, 0, 0.62, -0.85, 1.05), box(2.88, 3.6, 0, 0.765, -1.53, 0.23), box(-1.34, -0.02, 0, 0.82, 2.94, 3.38)] });
    this.clock = new SuiteClock({ hour: suite.node("clock_hour"), minute: suite.node("clock_minute"), second: suite.node("clock_second") });
    this.champagne = new Champagne(suite);
    this.miniGlobe = new MiniGlobe(suite.node("mini_globe"), suite.light, 8);
    this.stage = {
      suite, cat, world, village, snow, roomSnow, glass, fireworks, confetti,
      audio: this.audio, clock: this.clock, player: this.player,
      caption: (text, seconds) => this.say(text, seconds),
      popChampagne: () => this.champagne.pop(),
      openDoors: () => {
        if (!this.doorGoal) this.toggleDoor();
      },
      burstDoors: () => {
        this.doorGoal = 1;
        this.doorSpeed = 7;
        this.set({ doorOpen: true });
      },
    };
    this.midnight = new Midnight(this.stage);
    this.midnight.onChange = (phase) => {
      this.set({ midnight: phase !== "idle" });
      if (phase === "ending") this.champagne.seal(); // time runs back for the bottle, too
    };
    this.ring = this.makeRing();
    this.outdoors = [world.group, cat.group, village.group, snow.object, glass.object, fireworks.object];
    scene.add(suite.group, ...this.outdoors, roomSnow.object, confetti.object, this.ring);
    this.wire();

    glass.setEnvironment(world.environmentCube(this.renderer));
    village.environment = this.panorama(world);
    this.resize();
    renderer.setRenderTarget(this.post.target);
    await renderer.compileAsync(scene, this.camera);
    report("shaders", 0.6);
    if (this.disposed) throw new Error("disposed");

    // one quiet moment of evening, then a look around for everything that shines
    this.advance(1 / 60);
    const hide: THREE.Object3D[] = [snow.object, roomSnow.object, glass.object, fireworks.object, confetti.object, this.ring];
    suite.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && (mesh.material as THREE.Material).transparent) hide.push(mesh);
    });
    suite.captureReflections(scene, hide);
    if (this.options.memory) this.recall(this.options.memory);
    this.draw();
    report("shaders", 1);
    this.listen();
  }

  /** The living room as an equirectangular picture with soft mipmaps, for the mirror images on ice and windows. */
  private panorama(world: GiantWorld) {
    const cube = world.environmentCube(this.renderer);
    const target = new THREE.WebGLRenderTarget(1024, 512, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
    const material = new THREE.ShaderMaterial({
      uniforms: { tCube: { value: cube } },
      depthTest: false,
      depthWrite: false,
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `uniform samplerCube tCube; varying vec2 vUv;
        void main() { float a = (vUv.x - 0.5) * 6.2831853, e = (vUv.y - 0.5) * 3.14159265;
          vec3 d = vec3(cos(a) * cos(e), sin(e), sin(a) * cos(e));
          gl_FragColor = vec4(textureCube(tCube, d).rgb, 1.0); }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    this.renderer.setRenderTarget(target);
    this.renderer.render(quad, new THREE.Camera());
    this.renderer.setRenderTarget(null);
    quad.geometry.dispose();
    material.dispose();
    this.cleanups.push(() => target.dispose());
    return target.texture;
  }

  private makeRing() {
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uAlpha: { value: 0 } },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec2 vUv; uniform float uAlpha;
        void main() { float d = length(vUv - 0.5) * 2.0; float r = smoothstep(0.1, 0.0, abs(d - 0.72)) + 0.18 * smoothstep(0.72, 0.5, d);
          gl_FragColor = vec4(vec3(1.0, 0.82, 0.5) * 0.9, r * uAlpha); }`,
    }));
    ring.renderOrder = 40;
    ring.visible = false;
    return ring;
  }

  // ------------------------------------------------------------------ What can be used

  private wire() {
    const { suite, audio, player } = { ...this.stage };
    const around = (node: string, grow = 0.02) => new THREE.Box3().setFromObject(suite.node(node)).expandByScalar(grow);
    const s = this.stage;
    const middleOfCat = new THREE.Sphere(s.cat.headPosition, 10);
    const desk = () => {
      this.boardPulse = 1;
      this.options.onReservations();
    };
    const doorBoxes = [box(-0.84, 0.84, 0, 2.3, -3.68, -3.56)];
    const wings = [box(-1.05, -0.78, 0, 2.25, -4.42, -3.72), box(0.78, 1.05, 0, 2.25, -4.42, -3.72)];
    const lampLabel = () => (this.lampsOn ? "Turn off the lamps" : "Turn on the lamps");
    const spots: Hotspot[] = [
      { id: "switch", boxes: [around("switch", 0.09)], reach: 2.5, stand: [2.7, 1.42], label: lampLabel, act: () => this.toggleLamps() },
      { id: "switch_window", boxes: [around("switch_window", 0.09)], reach: 2.2, stand: [-0.95, -2.5], label: lampLabel, act: () => this.toggleLamps() },
      { id: "button", boxes: [around("button", 0.05)], reach: 1.9, stand: [0.95, -2.5], label: () => (this.midnight.busy ? null : "Midnight is late. Press the button"), act: () => this.pressButton() },
      { id: "door", boxes: doorBoxes, label: () => (this.doorGoal ? null : player.outside ? "Go back inside" : "Step out onto the balcony"), act: () => player.goTo(player.outside ? SPOTS.inside : SPOTS.balcony) },
      { id: "wings", boxes: wings, reach: 2.6, stand: [0, -2.7], label: () => (this.doorGoal && !this.midnight.busy ? "Close the balcony door" : null), act: () => this.toggleDoor() },
      { id: "board", boxes: [box(3.42, 3.6, 1.2, 2.32, -1.42, 0.12)], reach: 3.4, stand: [2.0, 0.05], label: () => "See which nights are free", act: desk },
      { id: "ledger", boxes: [around("ledger", 0.03)], reach: 2.4, stand: [2.2, 0.15], label: () => "Sign the guest book", act: () => { audio.play("pageTurn"); desk(); } },
      { id: "phone", boxes: [around("handset", 0.08)], reach: 2.4, stand: [2.2, 0.2], label: () => "Ring reception", act: () => { audio.play("keyJingle"); desk(); } },
      { id: "bell", boxes: [around("desk_bell", 0.03)], reach: 2.4, stand: [2.25, -1.15], label: () => "Ring the desk bell", act: () => this.ringBell() },
      { id: "globe", boxes: [around("mini_globe", 0.035)], reach: 2.4, stand: [2.2, -1.2], label: () => "Shake the paperweight", act: () => this.shakePaperweight() },
      { id: "telescope", boxes: [around("telescope", 0.07)], reach: 1.7, stand: [2.25, -1.95], label: () => "Look through the telescope", act: () => this.openScope() },
      { id: "record", boxes: [box(-0.68, -0.18, 0.82, 1.1, 2.92, 3.36), around("horn", 0)], reach: 2.2, stand: [-0.5, 2.3], label: () => (this.view.record ? "Stop the music" : "Play the record"), act: () => this.toggleRecord() },
      { id: "stove", boxes: [box(-3.5, -2.15, 0, 2.05, 2.66, 3.4)], reach: 2.4, stand: [-2.2, 2.0], label: () => "Put another log on", act: () => { this.fireBoost = 1; audio.play("drawer"); this.say("Beech. It burns until next year.", 3.5); } },
      { id: "bottle", boxes: [around("bottle", 0.05), around("coupe0", 0.01), around("coupe1", 0.01)], reach: 2.0, stand: [-1.15, -2.1], label: () => (this.champagne.open ? "Drink to the old year" : "Open the champagne"), act: () => this.drink() },
      { id: "bed", boxes: [box(-3.4, -1.4, 0.3, 0.7, -0.85, 1.05)], reach: 3, stand: [-1.05, 0.1], label: () => (player.isSeated ? null : "Lie down for a moment"), act: () => player.goTo(SPOTS.bed) },
      { id: "armchair", boxes: [box(-3.0, -2.25, 0.2, 1.1, -2.65, -1.9)], reach: 3, stand: [-1.9, -1.7], label: () => (player.isSeated ? null : "Sit by the window"), act: () => player.goTo(SPOTS.armchair) },
      { id: "corridor", boxes: [box(3.55, 3.7, 0, 2.2, 1.75, 2.75)], reach: 2.2, stand: [2.8, 2.25], label: () => "The door to the corridor", act: () => { audio.play("drawer", { rate: 0.8 }); this.say("Locked. Nobody checks out before midnight.", 4); } },
      { id: "plan", boxes: [box(3.55, 3.61, 1.26, 1.6, 2.12, 2.38)], reach: 2.2, stand: [2.8, 2.25], label: () => "Read the evacuation plan", act: () => this.show("canvas_plan") },
      { id: "hanger", boxes: [box(3.52, 3.6, 0.8, 1.06, 1.78, 1.9)], reach: 2.2, stand: [2.8, 2.1], label: () => "Read the sign on the knob", act: () => this.show("canvas_hanger") },
      { id: "rules", boxes: [box(2.1, 2.5, 1.34, 1.9, 3.34, 3.4)], reach: 2.4, stand: [2.3, 2.3], label: () => "Read the house rules", act: () => this.show("canvas_rules") },
      { id: "founder", boxes: [box(-0.93, -0.43, 1.68, 2.28, 3.32, 3.4)], reach: 2.6, stand: [-0.68, 2.3], label: () => "The Founder", act: () => this.show("canvas_founder") },
      { id: "print1", boxes: [box(0.45, 0.79, 1.9, 2.34, 3.35, 3.4)], reach: 2.6, stand: [0.6, 2.2], label: () => "Look at the print", act: () => this.show("canvas_print1") },
      { id: "print2", boxes: [box(0.95, 1.29, 1.78, 2.22, 3.35, 3.4)], reach: 2.6, stand: [1.1, 2.2], label: () => "Look at the print", act: () => this.show("canvas_print2") },
      { id: "poster", boxes: [box(-3.6, -3.54, 1.6, 2.64, -0.27, 0.47)], reach: 4, stand: [-1.05, 0.1], label: () => "Look at the poster", act: () => this.show("canvas_poster") },
      { id: "night_card", boxes: [around("night_card", 0.02)], reach: 3.6, stand: [-1.05, 0.1], label: () => "Read the card on the pillow", act: () => this.show("canvas_card") },
      { id: "cat", sphere: middleOfCat, reach: Infinity, label: () => (this.midnight.busy ? null : this.catAwake ? "Say good evening" : "The Mitzihorn, dormant"), act: () => this.greetCat() },
    ];
    this.picker = new Picker(spots);
    this.player.onStep = (surface) => {
      const name: SfxName = surface === "snow" ? "stepSnow" : surface === "rug" ? "stepRug" : "stepWood";
      audio.play(name, { gain: 0.8 });
    };
    this.player.onDoorInTheWay = () => {
      if (!this.doorGoal) this.toggleDoor();
    };
    this.player.onSteer = () => {
      this.midnight.independent = true;
    };
    this.clock.onStuck = () => audio.setTickEnabled(false);
    this.clock.onStruggle = () => audio.play("clockStuck", { gain: 0.55 });
    s.fireworks.onLaunch = (p) => audio.surprise.launch(this.panOf(p));
    s.fireworks.onBurst = ({ position, kind, size }) => {
      const sound = kind === "chrysanthemum" ? "peony" : kind === "palm" ? "willow" : kind;
      audio.surprise.burst({ pan: this.panOf(position), distance: position.distanceTo(this.player.position), size, kind: sound });
    };
    this.cleanups.push(bookingStore.subscribe(() => this.showBookings()), bookingStore.start(30_000));
    this.showBookings();
  }

  private panOf(p: THREE.Vector3) {
    const { yaw, position } = this.player;
    const dx = p.x - position.x, dz = p.z - position.z;
    return clamp((dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.hypot(dx, dz, 1), -1, 1);
  }

  /** The Night Board and the guest book show what is really booked. */
  private showBookings() {
    const { suite } = this.stage;
    suite.board.draw(bookingStore.getNights());
    const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
    suite.art.setLedger(
      bookingStore.getMine().slice().reverse().map((b) => ({
        name: b.guestName,
        dates: `${short(b.checkIn)} to ${short(b.checkOut)}`,
        note: b.status === "confirmed" ? "" : b.status,
      })),
    );
  }

  /** Small answers of the room to what happens at the booking desk. `news` is for a guest who is not there to see it. */
  bookingEvent(type: "confirmed" | "held" | "waiting" | "moved" | "cancelled" | "expiring" | "expired" | "error" | "select", news?: string) {
    const { audio } = this;
    if (news && this.paused) this.newsForLater = news;
    else if (news) this.say(news, 8);
    else if (type !== "select" && type !== "error") {
      // Whoever has just done something at the desk must not hear afterwards what was true before.
      this.newsForLater = "";
      this.set({ caption: null });
    }
    if (type === "expiring") audio.play("glassTap", { gain: 0.5 });
    else if (type === "select") audio.play("glassTap", { gain: 0.25, rate: 1.5 });
    else if (type === "error") audio.play("paperRustle", { gain: 0.6 });
    else if (type === "cancelled") audio.play("cancelTear");
    else if (type === "expired") audio.play("paperRustle");
    else {
      audio.play("penScratch");
      audio.play("stamp", { delay: 0.45 });
      if (type === "confirmed") audio.play("keyJingle", { delay: 0.95 });
    }
    if (type !== "select" && type !== "error") this.boardPulse = 1;
  }

  // ------------------------------------------------------------------ Deeds

  toggleLamps() {
    this.lampsOn = !this.lampsOn;
    this.audio.play(this.lampsOn ? "switchOn" : "switchOff");
    this.set({ lamps: this.lampsOn });
  }

  toggleDoor() {
    this.doorGoal = this.doorGoal ? 0 : 1;
    // do not shut the door into a guest who stands in it
    if (!this.doorGoal && Math.abs(this.player.position.z + 3.55) < 0.42) {
      this.player.walkTo(0, this.player.outside ? -4.4 : -2.7);
    }
    this.audio.play(this.doorGoal ? "doorOpen" : "doorClose");
    this.set({ doorOpen: this.doorGoal === 1 });
  }

  pressButton() {
    if (this.midnight.busy) return;
    this.closeScope();
    this.pressedAt = this.time;
    this.wakeCat();
    this.midnight.press();
    // a better place to see what is coming
    if (!this.player.outside) this.player.walkTo(FRONT_ROW.x, FRONT_ROW.z, undefined, [1.6, 6, -40]);
  }

  toggleRecord() {
    const record = !this.view.record;
    this.audio.setGramophone(record);
    this.set({ record });
  }

  ringBell() {
    this.audio.play("serviceBell", { rate: 0.94 });
    this.bellSwing = 1;
    this.catBell = 2.2;
    this.stage.cat.sniff?.();
    this.say(this.catAwake ? "Something very large has heard that." : "Nobody comes. Outside, a mountain moves an ear.", 4);
  }

  shakePaperweight() {
    this.audio.play("miniGlobe");
    this.miniGlobe.shake();
    this.flurry = 1;
    this.midnight.nudge(1);
    this.audio.play("paperRustle", { delay: 0.3, gain: 0.5 });
    this.say("It has begun to snow harder outside. A coincidence, surely.", 4.5);
  }

  private drink() {
    const { suite, confetti } = this.stage;
    if (!this.champagne.open) {
      this.champagne.pop();
      this.audio.play("corkPop");
      this.audio.play("champagneFizz", { delay: 0.12 });
      confetti.burst(suite.node("bottle").position.clone().add(new THREE.Vector3(0, 0.3, 0)), 24);
      this.say("Pop. To the old year, which has not quite left.", 4);
    } else {
      this.audio.play("glassTap", { rate: 1.6, gain: 0.6 });
      this.audio.play("champagneFizz", { delay: 0.2 });
      this.say(this.champagne.sip() ? "The glasses are full again. The house does this." : "Dry, with a note of snow.", 3.5);
    }
  }

  greetCat() {
    if (!this.catAwake) {
      // the first look belongs at the open door, so that nobody misses it
      if (this.player.outside || this.player.isSeated) this.wakeCat();
      else this.goTo("window");
      return;
    }
    this.stage.cat.slowBlink();
    this.audio.play(this.time % 2 < 1 ? "meow" : "purr", { delay: 0.5 });
    this.catBell = 0;
    this.say("Mitzi says good evening.", 3.5);
  }

  private show(name: Picture) {
    this.audio.play("paperRustle");
    this.options.onPicture(name);
  }

  /** The canvas behind one of the pictures in the room, to be shown large on the page. */
  picture(name: Picture): HTMLCanvasElement {
    return this.stage.suite.art.get(name)!.image as HTMLCanvasElement;
  }

  /** For the keyboard: what E would use now. */
  private inFront() {
    const { cameFor, player, camera } = this;
    const id = cameFor && PURPOSE[cameFor];
    if (id) {
      const { x, z, look } = SPOTS[cameFor];
      const direction = camera.getWorldDirection(new THREE.Vector3());
      const towards = this.scratch.set(...look).sub(camera.position);
      const spot = this.picker.spots.find((s) => s.id === id);
      if (spot?.label() && Math.hypot(player.position.x - x, player.position.z - z) < 0.3 && towards.angleTo(direction) < 0.25) return spot;
    }
    return this.picker.nearest(camera);
  }

  goTo(name: SpotName) {
    this.closeScope();
    this.cameFor = name;
    if (name === "telescope") this.player.goTo(SPOTS.telescope, () => this.openScope());
    else this.player.goTo(SPOTS[name]);
    if (name === "window") this.stage.openDoors(); // the view is what one goes there for
  }

  openScope() {
    if (this.scopeOn) return;
    this.player.cancelWalk();
    this.player.releaseKeys();
    this.scopeOn = true;
    const head = this.stage.cat.headPosition;
    const d = this.scratch.copy(head).sub(SCOPE_EYE);
    this.scopeAim.yaw = Math.atan2(-d.x - 3, -d.z);
    this.scopeAim.pitch = Math.atan2(d.y + 3, Math.hypot(d.x, d.z));
    this.scopeAim.fov = 11;
    this.audio.play("telescope");
    this.set({ scope: true });
    this.say("Drag to aim, scroll to focus. Escape to step back.", 4);
  }

  closeScope() {
    if (!this.scopeOn) return;
    this.scopeOn = false;
    this.audio.play("telescope", { rate: 0.85 });
    this.set({ scope: false });
  }

  private wakeCat() {
    if (this.catAwake) return;
    this.catAwake = true;
    this.catAlone = 0;
    this.audio.play("purr", { delay: 0.8, gain: 0.7 });
  }

  // ------------------------------------------------------------------ Page side

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getView = () => this.view;

  private set(change: Partial<RoomView>) {
    for (const key in change) {
      if (change[key as keyof RoomView] === this.view[key as keyof RoomView]) continue;
      this.view = { ...this.view, ...change };
      for (const listener of this.listeners) listener();
      return;
    }
  }

  private say(text: string, seconds = 3.5) {
    this.captionUntil = this.time + seconds;
    this.set({ caption: text });
  }

  setMuted(muted: boolean) {
    this.audio.muted = muted;
    this.set({ muted });
  }

  /** The guest has opened the door: from now on the room listens. */
  enter() {
    this.player.enabled = true;
    this.options.canvas.focus({ preventScroll: true });
  }

  /** While a menu is open, the room goes on but does not react. */
  setPaused(paused: boolean) {
    this.paused = paused;
    this.player.enabled = !paused;
    this.player.releaseKeys();
    this.drag = null;
    if (paused) {
      if (document.pointerLockElement) document.exitPointerLock();
      this.hover = null;
      this.set({ label: null, usable: false });
    } else if (this.newsForLater) {
      this.say(this.newsForLater, 8);
      this.newsForLater = "";
    }
  }

  start() {
    if (this.running || this.disposed) return;
    this.running = true;
    this.lastFrame = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.frameRequest = requestAnimationFrame(loop);
      const dt = (now - this.lastFrame) / 1000;
      this.lastFrame = now;
      // behind an open menu every second picture is enough
      this.oddFrame = !this.oddFrame;
      let needed = !this.paused || this.oddFrame;
      if (this.resized) {
        this.resized = false;
        this.resize();
        needed = true;
      } else if (this.resolution.frame(dt)) {
        this.applyResolution();
        needed = true;
      }
      this.advance(Math.min(Math.max(dt, 0), 0.1));
      if (needed) this.draw();
    };
    this.frameRequest = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.frameRequest);
  }

  // ------------------------------------------------------------------ Pointer and keys

  private listen() {
    const { canvas } = this.options;
    const on = <K extends keyof HTMLElementEventMap>(target: EventTarget, type: K | string, handler: (e: never) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, handler as EventListener, options);
      this.cleanups.push(() => target.removeEventListener(type, handler as EventListener, options));
    };
    // a new size empties the canvas, so it has to wait for the next picture
    const observer = new ResizeObserver(() => {
      if (this.running) this.resized = true;
      else this.resize();
    });
    observer.observe(canvas);
    this.cleanups.push(() => observer.disconnect());

    on(canvas, "pointerdown", (e: PointerEvent) => {
      if (!this.player.enabled || (e.pointerType === "mouse" && e.button !== 0)) return;
      canvas.focus({ preventScroll: true });
      this.byKeyboard = false;
      this.track(e);
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, at: performance.now() };
      this.swing = { yaw: 0, pitch: 0, at: e.timeStamp };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // the pointer is already gone
      }
    });
    on(canvas, "pointermove", (e: PointerEvent) => {
      if (document.pointerLockElement === canvas) {
        this.turn(-e.movementX * MOUSE_LOOK, -e.movementY * MOUSE_LOOK);
        return;
      }
      this.track(e);
      this.byKeyboard = false;
      if (this.drag?.id !== e.pointerId) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      this.drag.moved += Math.hypot(dx, dy);
      if (this.drag.moved <= 5) return;
      const k = (DRAG_UNIT / canvas.clientHeight) * (e.pointerType === "mouse" ? DRAG_GAIN.mouse : DRAG_GAIN.touch);
      this.turn(dx * k, dy * k);
      const seconds = Math.max(0.004, (e.timeStamp - this.swing.at) / 1000), blend = Math.min(1, seconds * 22);
      this.swing.yaw += ((dx * k) / seconds - this.swing.yaw) * blend;
      this.swing.pitch += ((dy * k) / seconds - this.swing.pitch) * blend;
      this.swing.at = e.timeStamp;
    });
    const release = (e: PointerEvent) => {
      const drag = this.drag;
      if (drag?.id !== e.pointerId) return;
      this.drag = null;
      if (drag.moved <= 5 || e.timeStamp - this.swing.at > 60 || this.player.calm) this.swing.yaw = this.swing.pitch = 0;
      if (e.type === "pointerup" && drag.moved <= 5 && performance.now() - drag.at < 600) {
        this.track(e);
        this.use(this.look());
      }
    };
    on(canvas, "pointerup", release);
    on(canvas, "pointercancel", release);
    on(canvas, "pointerleave", () => {
      this.pointer.inside = false;
    });
    on(canvas, "contextmenu", (e: Event) => e.preventDefault());
    on(canvas, "wheel", (e: WheelEvent) => {
      if (!this.player.enabled) return;
      e.preventDefault();
      const steps = clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) / 60;
      if (this.scopeOn) this.scopeAim.fov = clamp(this.scopeAim.fov * Math.exp(steps * 0.12), 3.2, 24);
      else this.player.zoom(steps);
    }, { passive: false });

    // whoever uses the keyboard, even in a menu, gets to know what E would do
    on(window, "keydown", (e: KeyboardEvent) => {
      if (/^(Tab|Enter|Space|Arrow.*|Page.*|Key[WASDE])$/.test(e.code)) this.byKeyboard = document.pointerLockElement !== canvas;
    }, { capture: true });
    on(window, "keydown", (e: KeyboardEvent) => {
      if (!this.player.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLElement) {
        if (e.target.closest("input, textarea, select, dialog")) return;
        // these two belong to the button that has the focus
        if ((e.code === "Enter" || e.code === "Space") && e.target.closest("button, a")) return;
      }
      if (e.code === "Escape") {
        if (this.scopeOn) this.closeScope();
        else if (this.player.isSeated) this.player.standUp();
        return;
      }
      if (this.scopeOn) {
        const step = this.scopeAim.fov * 0.004;
        const turn = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.code];
        if (turn) {
          e.preventDefault();
          this.turn(turn[0] * 6, turn[1] * 6, true);
        } else if (/^(KeyE|Enter|Space|Key[WASD])$/.test(e.code)) {
          e.preventDefault();
          this.closeScope();
        }
        return;
      }
      if (this.player.key(e.code, true)) {
        e.preventDefault();
        return;
      }
      if (e.repeat) return;
      if (e.code === "KeyE" || e.code === "Enter" || e.code === "Space") {
        e.preventDefault();
        const spot = this.inFront();
        if (spot) this.use({ kind: "thing", spot, distance: 0, point: this.scratch.clone() });
        else if (this.player.isSeated) this.player.standUp();
      } else if (e.code === "KeyL") this.toggleLamps();
      else if (e.code === "KeyF") this.togglePointerLock();
    });
    on(window, "keyup", (e: KeyboardEvent) => this.player.key(e.code, false));
    on(window, "blur", () => this.player.releaseKeys());
    on(document, "pointerlockchange", () => this.set({ pointerLocked: document.pointerLockElement === canvas }));
    on(document, "visibilitychange", () => {
      this.player.releaseKeys();
      this.lastFrame = performance.now();
    });
  }

  /** Mouse look without a pressed button. Refused inside some iframes; dragging always works. */
  togglePointerLock() {
    const { canvas } = this.options;
    if (document.pointerLockElement === canvas) return document.exitPointerLock();
    try {
      const answer = canvas.requestPointerLock() as Promise<void> | undefined;
      answer?.catch(() => this.say("Mouse look is not allowed here. Dragging works.", 4));
    } catch {
      this.say("Mouse look is not allowed here. Dragging works.", 4);
    }
  }

  private track(e: PointerEvent) {
    const r = this.options.canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    this.pointer.y = 1 - ((e.clientY - r.top) / r.height) * 2;
    this.pointer.inside = true;
  }

  private turn(yaw: number, pitch: number, exact = false) {
    if (this.scopeOn) {
      const k = exact ? 1 : this.scopeAim.fov / FOV;
      this.scopeAim.yaw = clamp(this.scopeAim.yaw + yaw * k, -1.15, 1.15);
      this.scopeAim.pitch = clamp(this.scopeAim.pitch + pitch * k, -0.5, 0.6);
    } else this.player.look(yaw, pitch);
  }

  private swingOn(dt: number) {
    const { swing } = this, k = Math.exp(-dt * 9);
    this.turn(swing.yaw * dt, swing.pitch * dt);
    swing.yaw *= k;
    swing.pitch *= k;
    if (Math.abs(swing.yaw) + Math.abs(swing.pitch) < 0.02) swing.yaw = swing.pitch = 0;
  }

  private look(): Hit {
    if (!this.player.enabled || this.scopeOn) return null;
    const locked = document.pointerLockElement === this.options.canvas;
    if (!locked && !this.pointer.inside) return null;
    this.camera.updateMatrixWorld();
    return this.picker.pick(this.camera, locked ? 0 : this.pointer.x, locked ? 0 : this.pointer.y, (p) => this.player.walkway.isFree(p));
  }

  private use(hit: Hit) {
    if (this.scopeOn) return;
    if (!hit) {
      if (this.player.isSeated) this.player.standUp();
      return;
    }
    if (hit.kind === "floor") {
      this.player.steer();
      this.player.walkTo(hit.point.x, hit.point.z);
      return;
    }
    if (this.time - this.pressedAt < BUTTON_PAUSE) return;
    const { spot, distance } = hit;
    if (spot.reach === undefined || distance <= spot.reach || !spot.stand || this.player.isSeated) {
      spot.act();
      return;
    }
    this.player.steer();
    const middle = spot.look ?? spot.boxes?.[0].getCenter(new THREE.Vector3()).toArray();
    this.player.walkTo(spot.stand[0], spot.stand[1], () => {
      if (spot.label() !== null) spot.act();
    }, middle);
  }

  // ------------------------------------------------------------------ Every frame

  private resize() {
    const { canvas } = this.options;
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS[this.quality] / (w * h)));
    const scale = this.resolution ? Math.min(this.resolution.scale, ratio) : ratio;
    this.resolution = new Resolution(ratio, Math.min(ratio, Math.max(0.5, 0.45 * ratio)));
    this.resolution.scale = Math.max(scale, 0.45);
    this.applyResolution();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.stage && !this.running) this.draw();
  }

  private applyResolution() {
    const { canvas } = this.options;
    const w = Math.max(2, Math.round(canvas.clientWidth * this.resolution.scale)), h = Math.max(2, Math.round(canvas.clientHeight * this.resolution.scale));
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h);
  }

  private advance(dt: number) {
    const { player, stage: s, midnight } = this;
    this.time += dt;
    const { time } = this;
    s.village.jolt = 0;
    midnight.update(dt, time);
    this.moveDoor(dt);
    if (!this.drag && (this.swing.yaw || this.swing.pitch)) this.swingOn(dt);
    player.update(dt);
    this.moveCat(dt);
    this.moveSmallThings(dt);
    this.clock.update(dt);

    // ---- light
    const lampGoal = this.lampsOn ? 1 : 0;
    this.lampLevel = damp(this.lampLevel, lampGoal, lampGoal ? 16 : 11, dt);
    if (this.lampLevel < 0.002) this.lampLevel = 0;
    const light = s.suite.light;
    const lamps = (light.uLamps.value = this.lampLevel * midnight.lamps);
    light.uTime.value = time;
    light.uWind.value = damp(light.uWind.value, Math.min(1, midnight.storm * 0.9 + s.roomSnow.amount * 0.5 + this.walkwayDoor * 0.05), 3, dt);
    this.fireBoost = Math.max(0, this.fireBoost - dt / 14);
    const glow = 1 + 0.09 * Math.sin(time * 7.1 + Math.sin(time * 2.3) * 2) + 0.06 * Math.sin(time * 12.9);
    light.uFire.value = glow * (1 + 1.1 * Math.min(1, this.fireBoost * 1.6));
    s.suite.applyLamps();
    s.suite.boardGlow.value = 1 + this.boardPulse * 0.5 * Math.sin(this.boardPulse * 9) ** 2;
    this.boardPulse = Math.max(0, this.boardPulse - dt / 1.6);
    if (!midnight.busy) s.suite.buttonGlow.value = damp(s.suite.buttonGlow.value, 1.05 + 0.75 * Math.sin(time * 2.4), 4, dt);

    // ---- outside
    const { fireworks } = s;
    fireworks.update({ dt, time, camera: this.camera });
    const { flashes } = fireworks;
    this.flashSum.setRGB(0, 0, 0);
    for (const f of flashes) {
      const d2 = f.position.distanceToSquared(this.scratch.set(0, 2, -4));
      const k = (FLASH_REACH * FLASH_REACH) / (FLASH_REACH * FLASH_REACH + d2);
      this.flashSum.r += f.color.r * k;
      this.flashSum.g += f.color.g * k;
      this.flashSum.b += f.color.b * k;
    }
    light.uFlash.value.copy(this.flashSum).multiplyScalar(1.6);
    s.world.flash.copy(this.flashSum).multiplyScalar(0.05);
    this.flurry = Math.max(0, this.flurry - dt / 7);
    s.snow.stir = Math.max(s.snow.stir, this.flurry > 0.72 ? 0.42 : 0);
    s.world.setClock(this.clock.seconds);
    s.village.setClock(this.clock.seconds);
    s.world.update({ dt, time });
    s.village.lamps = 1 - 0.75 * midnight.storm * (0.6 + 0.4 * Math.sin(time * 11) * Math.sin(time * 4.3));
    s.village.sky.setRGB(0.105, 0.125, 0.19).multiplyScalar(1);
    s.village.sky.r += this.flashSum.r * 0.16;
    s.village.sky.g += this.flashSum.g * 0.16;
    s.village.sky.b += this.flashSum.b * 0.16;
    s.village.update({ dt, time, flashes, camera: this.camera });
    s.cat.update({ dt, time, camera: this.camera, flashes, fire: s.world.fire, night: 1, tree: 1 });
    s.snow.update({ dt, time, camera: this.camera, flashes });
    s.glass.update({ dt, time, camera: this.camera, flashes });
    s.roomSnow.light.setRGB(0.5, 0.42, 0.33).multiplyScalar(0.12 + 0.88 * lamps);
    s.roomSnow.update({ dt, time, camera: this.camera });
    s.confetti.light = 0.1 + 0.9 * lamps;
    s.confetti.update(dt);
    this.miniGlobe.update(dt, time);
    this.champagne.update(dt);

    // ---- eyes
    const outside = player.outside || this.scopeMix > 0.5;
    this.scopeMix = damp(this.scopeMix, this.scopeOn ? 1 : 0, 9, dt);
    const goal = this.scopeOn ? 2.3 : outside ? 1.75 : 1.38 + 0.67 * (1 - Math.min(1, lamps * 1.6)) + (midnight.phase === "midnight" ? 0.12 : 0);
    this.exposure = damp(this.exposure, goal, goal > this.exposure ? 1.5 : 3.2, dt);
    this.post.exposure = this.exposure;
    // under warm lamps white slowly looks white again
    this.lampEyes = damp(this.lampEyes, outside ? 0 : lamps, 2, dt);
    this.post.tint.setRGB(1 - 0.05 * this.lampEyes, 1, 1 + 0.14 * this.lampEyes);
    this.post.scope = this.scopeMix;
    this.post.fringe = 0.003 + 0.028 * midnight.storm + 0.014 * this.scopeMix;
    this.post.fade = damp(this.post.fade, 1, 2.2, dt);
    this.placeCamera();

    // ---- ears
    const depth = clamp((ROOM.minZ - 0.1 - player.position.z) / 0.5, 0, 1);
    this.audio.setSpace({ outside: this.scopeOn ? 1 : depth, door: this.walkwayDoor, catAwake: s.cat.eyeOpen, catNear: Math.max(s.cat.approach, this.scopeOn ? 0.4 : 0), lamps });
    if (this.view.caption && time > this.captionUntil) this.set({ caption: null });
    this.hoverNow(dt);
    this.set({ seated: player.isSeated });
  }

  private get walkwayDoor() {
    return this.player.walkway.door;
  }

  private placeCamera() {
    const { camera, player, midnight } = this;
    if (this.scopeMix > 0.5) {
      camera.position.copy(SCOPE_EYE);
      const tremble = this.scopeAim.fov * 0.00006;
      camera.rotation.set(this.scopeAim.pitch + tremble * Math.sin(this.time * 1.7), this.scopeAim.yaw + tremble * Math.sin(this.time * 1.1 + 1), midnight.roll, "YXZ");
      camera.fov = this.scopeAim.fov;
      camera.updateProjectionMatrix();
    } else {
      player.apply(camera, midnight.roll, midnight.shake);
      if (this.scopeMix > 0.01) {
        camera.fov = player.fov * (1 - 0.6 * this.scopeMix);
        camera.updateProjectionMatrix();
      }
    }
    camera.updateMatrixWorld();
  }

  private moveDoor(dt: number) {
    const { walkway } = this.player;
    // heavy wings: they gather speed, then bounce a little at the stop
    const step = Math.min(dt, 0.03);
    this.doorSpeed += ((this.doorGoal - walkway.door) * 17 - this.doorSpeed * 6.6) * step;
    walkway.door += this.doorSpeed * step;
    if (walkway.door < 0) [walkway.door, this.doorSpeed] = [0, 0];
    if (walkway.door > 1.04) [walkway.door, this.doorSpeed] = [1.04, -this.doorSpeed * 0.3];
    const angle = walkway.door * 1.72 + 0.015 * this.midnight.storm * Math.sin(this.time * 23);
    this.stage.suite.node("door_left").rotation.y = angle;
    this.stage.suite.node("door_right").rotation.y = -angle;
  }

  private moveSmallThings(dt: number) {
    const { suite } = this.stage;
    this.switchTilt = damp(this.switchTilt, this.lampsOn ? 0 : 1, 30, dt);
    const tilt = 0.42 - 0.84 * this.switchTilt; // down is on
    suite.node("switch").rotation.z = tilt;
    suite.node("switch_window").rotation.x = tilt;
    this.recordSpin = damp(this.recordSpin, this.view.record ? 1 : 0, 1.6, dt);
    suite.node("record").rotation.y -= this.recordSpin * dt * ((78 / 60) * Math.PI * 2);
    this.bellSwing = Math.max(0, this.bellSwing - dt * 1.4);
    suite.node("desk_bell").rotation.z = 0.03 * this.bellSwing * Math.sin(this.time * 80);
  }

  /** The mountain notices when somebody comes to the window. */
  private moveCat(dt: number) {
    const { player, stage: s, midnight } = this;
    const { cat } = s;
    const near = player.outside ? 1 : clamp((-1.2 - player.position.z) / 1.2, 0, 1);
    this.catInView = this.seesCat();
    const watched = ((near > 0.5 || player.isSeated) && this.catInView) || this.scopeOn;
    this.catWatched = watched ? this.catWatched + dt : Math.max(0, this.catWatched - dt * 2);
    if (!this.catAwake && this.catWatched > (this.scopeOn ? 2.2 : player.outside ? 1.3 : 2.0)) this.wakeCat();
    if (this.catAwake && !midnight.busy) {
      this.catAlone = near > 0.2 || player.isSeated || this.scopeOn ? 0 : this.catAlone + dt;
      if (this.catAlone > 75) {
        this.catAwake = false;
        this.catWatched = 0;
      }
    }
    this.catBell = Math.max(0, this.catBell - dt);
    this.catClose = damp(this.catClose, player.outside && this.catAwake && this.catWatched > 3.5 ? 1 : midnight.busy ? 0.75 : 0, 0.8, dt);
    cat.wake = this.catAwake ? 1 : this.catBell > 0 ? 0.12 : 0;
    cat.approach = this.catAwake ? this.catClose : 0;
    if (!midnight.busy) cat.excitement = this.catBell > 0 && this.catAwake ? 0.6 : 0;
    cat.pupilLight = clamp(0.45 - 0.25 * near + this.flashSum.r * 0.25 + (this.scopeOn ? 0.25 : 0), 0, 1);
    if (midnight.attentive) cat.gaze.lerp(midnight.attention, 1 - Math.exp(-dt * 7));
    else if (this.catBell > 0) cat.gaze.lerp(s.suite.node("desk_bell").position, 1 - Math.exp(-dt * 5));
    else cat.gaze.lerp(this.scopeOn ? SCOPE_EYE : player.position, 1 - Math.exp(-dt * 6));
  }

  /** Is the head of the mountain really in the picture, and not behind a wall? */
  private seesCat() {
    const { camera, player } = this;
    const eyes = this.stage.cat.headPosition;
    const p = this.scratch.copy(eyes).project(camera);
    if (p.z > 1 || Math.abs(p.x) > 0.8 || Math.abs(p.y) > 0.85) return false;
    if (player.outside) return true;
    const from = player.position, k = (ROOM.minZ - from.z) / (eyes.z - from.z);
    const x = from.x + (eyes.x - from.x) * k, y = from.y + (eyes.y - from.y) * k;
    return OPENINGS.some(([x0, x1, y0, y1]) => x > x0 && x < x1 && y > y0 && y < y1);
  }

  private hoverNow(dt: number) {
    const dragging = this.drag !== null && this.drag.moved > 5;
    let hit: Hit = null;
    if (this.player.enabled && !this.scopeOn && !dragging) {
      if (this.byKeyboard) {
        const spot = this.inFront();
        hit = spot ? { kind: "thing", spot, distance: 0, point: this.scratch } : null;
      } else hit = this.look();
    }
    this.hover = hit;
    const thing = hit?.kind === "thing" ? hit.spot.label() : null;
    this.set({ label: thing, usable: thing !== null, centred: this.byKeyboard });
    this.options.canvas.style.cursor = this.scopeOn || dragging ? "grabbing" : thing ? "pointer" : hit?.kind === "floor" ? "default" : "grab";
    const u = this.ring.material.uniforms.uAlpha;
    const floor = hit?.kind === "floor" && !this.player.isTravelling && !this.player.isSeated;
    u.value = damp(u.value, floor ? 0.5 : 0, 12, dt);
    this.ring.visible = u.value > 0.01;
    if (hit?.kind === "floor") {
      const outside = hit.point.z < BALCONY.maxZ;
      this.ring.position.set(hit.point.x, outside ? 0.05 : 0.02, hit.point.z);
    }
  }

  /** Is any part of the world outside in the picture? */
  private seesOutside() {
    const { camera, player } = this;
    if (player.outside || this.scopeMix > 0.5 || player.position.z < -3) return true;
    const m = camera.matrixWorldInverse, tanY = Math.tan((camera.fov * Math.PI) / 360) * 1.08, tanX = tanY * camera.aspect;
    for (const [x0, x1, y0, y1] of OPENINGS) {
      let left = true, right = true, below = true, above = true, behind = true;
      for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
        const p = this.scratch.set(x, y, -3.4).applyMatrix4(m);
        const d = -p.z;
        behind &&= d < 0;
        left &&= p.x < -tanX * d;
        right &&= p.x > tanX * d;
        below &&= p.y < -tanY * d;
        above &&= p.y > tanY * d;
      }
      if (!(behind || left || right || below || above)) return true;
    }
    return false;
  }

  private draw() {
    const { renderer, post, scene, camera, stage: s } = this;
    renderer.info.reset();
    const visible = this.seesOutside();
    for (const o of this.outdoors) o.visible = visible;
    if (visible) s.snow.simulate(renderer);
    renderer.setRenderTarget(post.target);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    post.present(this.time);
  }

  /** For tests: numbers of the last frame. */
  get stats() {
    const { render, memory, programs } = this.renderer.info;
    return { quality: this.quality, scale: this.resolution.scale, calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, programs: programs?.length, phase: this.midnight.phase, clock: this.clock.seconds, clockMode: this.clock.mode, catAwake: this.catAwake };
  }

  /** For tests: lets `seconds` pass at once and draws the result. */
  skip(seconds: number, step = 1 / 60) {
    for (let t = 0; t < seconds; t += step) this.advance(step);
    this.draw();
  }

  dispose() {
    this.disposed = true;
    this.stop();
    for (const clean of this.cleanups.splice(0)) clean();
    this.audio.dispose();
    const s = this.stage;
    if (s) {
      this.miniGlobe?.dispose();
      for (const part of [s.suite, s.cat, s.world, s.village, s.snow, s.roomSnow, s.glass, s.fireworks, s.confetti]) part.dispose();
      this.ring.geometry.dispose();
      this.ring.material.dispose();
    }
    this.post.dispose();
    this.renderer.dispose();
  }
}

export { GLOBE };
