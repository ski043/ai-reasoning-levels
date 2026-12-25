// The room as a whole: loads the scene, keeps one shared state for all room
// levels, runs the frame loop and turns clicks into things that happen.

import * as THREE from "three";
import { loadAssets, type Assets, type V3 } from "./assets";
import { Sound } from "./audio";
import {
  drawBoard, drawClock, drawLedger, drawLetter, drawPainting, drawParcelTag, drawPlaque, drawSign,
  drawStockingName, firstName, painted, type BoardDay,
} from "./canvases";
import { Controls, VIEWS } from "./controls";
import { Decor, type Canvases, type DecorState } from "./decor";
import type { FxShared } from "./effects";
import { newShared, type Shared } from "./materials";
import { Post } from "./post";
import { captions, DURATION, flightPose, surpriseFrame, type SurpriseFrame } from "./surprise";
import { Level } from "./world";

export interface Booking {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: "held" | "confirmed" | "waiting" | "cancelled" | "expired";
  holdExpiresAt: string | null;
  refundAmount: number;
}

export interface HotelData {
  today: string;
  nights: { date: string; available: boolean }[];
  bookings: Booking[];
}

export type Panel = "ledger" | "letter";

export interface EngineEvents {
  hover(label: string | null): void;
  open(panel: Panel, focus?: string): void;
  caption(text: string, seconds?: number): void;
  surprise(active: boolean, count: number): void;
  lights(on: boolean): void;
  music(on: boolean): void;
}

interface Hotspot {
  box: THREE.Box3;
  label: string;
  run: () => void;
}

const LEVELS = [0, -1, 1, 2];
const SNOW: Record<number, number> = { 0: 7000, [-1]: 3500, 1: 5000, 2: 1500 };
/** The light switch works every room, one after the other. */
const SWITCH_DELAY: Record<number, number> = { 0: 0, [-1]: 0.45, 1: 0.9, 2: 1.5 };
const PIXEL_RATIOS = [1.75, 1.5, 1.25, 1.0, 0.85];

// how far each loose thing rises when the globe is shaken: height, tilt
const LIFT: Record<string, [number, number]> = {
  "loose:armchair": [0.42, 0.22],
  "loose:chair": [0.75, 0.7],
  "loose:ledger": [0.5, 0.45],
  "loose:bell": [0.85, 0.9],
  "loose:quill": [1.05, 1.2],
  "loose:mug": [0.9, 0.5],
  "loose:cookies": [0.72, 0.5],
  "loose:musicbox": [0.95, 0.6],
  "loose:pillow0": [1.1, 1.4],
  "loose:pillow1": [1.35, 1.6],
  "loose:pillow2": [0.9, 1.3],
  "loose:pillow3": [1.0, 1.1],
  "loose:pillow4": [1.25, 1.5],
  "loose:pillow5": [1.5, 1.2],
  "loose:gift0": [0.95, 0.9],
  "loose:gift1": [1.25, 1.2],
  "loose:gift2": [0.7, 0.8],
  "loose:gift3": [1.1, 1.0],
  "loose:gift4": [1.45, 1.6],
};

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const shortDate = (date: string) =>
  `${Number(date.slice(8, 10))} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(date.slice(5, 7)) - 1]}`;

export class Engine {
  private canvas: HTMLCanvasElement;
  private events: EngineEvents;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(60, 1, 0.04, 900);
  private post: Post;
  private assets!: Assets;
  private shared: Shared = newShared();
  private fx: FxShared = {
    uPixelScale: { value: 1000 },
    uSwirl: { value: 0 },
    uShake: { value: 0 },
    uFlare: { value: 0 },
    uBreath: { value: 0 },
  };
  private canvases!: Canvases;
  private levels: { level: Level; decor: Decor; lamps: number }[] = [];
  private controls!: Controls;
  private sound = new Sound();
  private resize!: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  /** The two openings through which the room outside can be seen. */
  private openings: THREE.Box3[] = [];
  private frustum = new THREE.Frustum();
  private hotspots: Hotspot[] = [];
  private dynamicSpots: Hotspot[] = [];
  private hovered: Hotspot | null = null;

  private time = 0;
  private last = 0;
  private entered = false;
  private lightsOn = true;
  private lightsSince = -10;
  private musicOn = false;
  private flare = 0;
  private trainAngle = 0;
  private trainBoost = 0;
  private catUntil = 0;
  private catAwake = 0;
  private catLooksAtCamera = false;
  private catNext = 38;
  private surprise: { started: number; said: number; phase: Set<string>; music: boolean } | null = null;
  private surprises = 0;
  /** Remarks that come up by themselves, once each: [seconds after entering, text]. */
  private remarks: [number, string][] = [
    [4, "Merry Christmas. There is a letter for you on the table."],
    [55, "The red button beside the snow globe is very shiny."],
  ];
  private enteredAt = 0;
  private exposure = 1.3;
  /** With the lamps out the eye adapts a little, and the moonlight comes forward. */
  private night = { exposure: 1.3, moon: 2.4 };

  private state: DecorState = {
    stockingNames: ["yours?", null, null, null, null],
    parcels: [null, null, null, null, null, null],
    holds: [null, null, null],
    buttonPress: 0,
    music: false,
    trainAngle: 0,
    float: 0,
    bursts: [],
  };
  private hotel: HotelData | null = null;
  private statuses = new Map<string, Booking["status"]>();
  private parcelBorn = new Map<string, number>();
  private holdLength = new Map<string, number>();
  private clockSecond = -1;
  private drawn = "";
  private heldBookings: Booking[] = [];
  private lastDecor = 0;

  private quality = 1;
  private frames: number[] = [];
  /** Screen width the open ledger covers; the view is centred in what's left. */
  private inset = 0;
  private insetTarget = 0;
  private width = 1;
  private height = 1;

  private constructor(canvas: HTMLCanvasElement, events: EngineEvents) {
    this.canvas = canvas;
    this.events = events;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.setClearColor(new THREE.Color(0.004, 0.006, 0.016), 1);
    // count draw calls over all passes of a frame
    this.renderer.info.autoReset = false;
    this.post = new Post(this.renderer, 4);
    this.quality = window.devicePixelRatio >= 1.5 ? 1 : Math.max(2, PIXEL_RATIOS.findIndex((r) => r <= window.devicePixelRatio));
  }

  static async create(canvas: HTMLCanvasElement, events: EngineEvents, onProgress: (f: number) => void): Promise<Engine> {
    const engine = new Engine(canvas, events);
    try {
      await engine.load(onProgress);
    } catch (error) {
      engine.dispose();
      throw error;
    }
    return engine;
  }

  private async load(onProgress: (f: number) => void): Promise<void> {
    this.assets = await loadAssets(this.renderer.capabilities.getMaxAnisotropy(), (f) => onProgress(f * 0.85));
    const anchors = this.assets.manifest.anchors;

    this.canvases = {
      board: painted(920, 700),
      ledger: painted(1024, 677),
      clock: painted(256, 256),
      painting: painted(900, 680),
      letter: painted(320, 220),
      sign: painted(480, 260),
      plaque: painted(660, 105),
      stockings: Array.from({ length: 5 }, () => painted(256, 128)),
      parcels: Array.from({ length: 6 }, () => painted(256, 128)),
    };
    drawPainting(this.canvases.painting);
    drawLetter(this.canvases.letter);
    drawSign(this.canvases.sign);
    drawStockingName(this.canvases.stockings[0], "yours?", true);
    drawPlaque(this.canvases.plaque, null);
    drawLedger(this.canvases.ledger, []);
    drawClock(this.canvases.clock, new Date());

    for (const k of LEVELS) {
      const level = new Level(k, this.assets, this.shared, { ledger: this.canvases.ledger.texture });
      const decor = new Decor(level, this.assets, this.shared, this.fx, this.canvases, SNOW[k]);
      this.levels.push({ level, decor, lamps: 1 });
      this.scene.add(level.root);
    }
    onProgress(0.92);

    const { window: w, oculus: o } = anchors;
    this.openings = [
      new THREE.Box3(new THREE.Vector3(w.x0, w.sill, w.z - 0.05), new THREE.Vector3(w.x1, w.spring + w.rise, w.z + 0.05)),
      new THREE.Box3(new THREE.Vector3(o.x - o.r, o.y - o.r, o.z - 0.05), new THREE.Vector3(o.x + o.r, o.y + o.r, o.z + 0.05)),
    ];
    this.addHotspots();
    this.controls = new Controls(this.canvas, anchors.colliders, (ndc) => this.click(ndc), () => undefined);

    // compile every shader up front, so nothing stutters when the walls burn
    const spare = new THREE.Group();
    const probeGeometry = this.assets.geometries[0];
    for (const material of this.levels[0].level.burningMaterials()) spare.add(new THREE.Mesh(probeGeometry, material));
    this.scene.add(spare);
    this.fit();
    this.controls.apply(this.camera);
    await this.renderer.compileAsync(this.scene, this.camera);
    this.scene.remove(spare);
    onProgress(1);

    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(this.canvas.parentElement ?? this.canvas);
    this.last = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.resize?.disconnect();
    this.controls?.dispose();
    this.sound.dispose();
    this.renderer.dispose();
  }

  private fit(): void {
    const parent = this.canvas.parentElement ?? this.canvas;
    const width = Math.max(1, parent.clientWidth);
    const height = Math.max(1, parent.clientHeight);
    const ratio = Math.min(PIXEL_RATIOS[this.quality], Math.max(1, window.devicePixelRatio));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.post.setSize(Math.round(width * ratio), Math.round(height * ratio));
    this.width = width;
    this.height = height;
    this.frameView();
  }

  /** Shifts the optical centre away from whatever covers the right-hand side. */
  private frameView(): void {
    const full = this.width + this.inset;
    this.camera.aspect = full / this.height;
    if (this.inset > 0.5) this.camera.setViewOffset(full, this.height, this.inset, 0, this.width, this.height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  // ── what the page asks for ──

  enter(withSound: boolean): void {
    if (this.entered) return;
    this.entered = true;
    this.enteredAt = this.time;
    this.sound.muted = !withSound;
    this.sound.start();
    this.sound.setMuted(!withSound);
    this.controls.goTo(VIEWS.room, 3.4);
    window.setTimeout(() => this.setMusic(true), 900);
    this.canvas.focus({ preventScroll: true });
  }

  setMuted(muted: boolean): void {
    this.sound.start();
    this.sound.setMuted(muted);
  }

  goTo(view: keyof typeof VIEWS): void {
    if (!this.surprise) this.controls.goTo(VIEWS[view]);
  }

  /** Makes room for a panel `pixels` wide on the right. */
  setInset(pixels: number): void {
    this.insetTarget = pixels;
  }

  /** Looks at the thing in the room that stands for a booking in this state. */
  show(status: Booking["status"]): void {
    if (status === "confirmed") this.goTo("fire");
    else if (status === "held") this.goTo("desk");
    else if (status === "waiting") this.goTo("tree");
  }

  toggleLights(): void {
    this.lightsOn = !this.lightsOn;
    this.lightsSince = this.time;
    this.sound.click(this.lightsOn);
    this.events.lights(this.lightsOn);
  }

  private setMusic(on: boolean): void {
    this.musicOn = on;
    this.sound.setMusic(on && !this.surprise);
    this.events.music(on);
  }

  toggleMusic(): void {
    this.sound.start();
    this.setMusic(!this.musicOn);
  }

  pressButton(): void {
    if (this.surprise || !this.entered) return;
    this.surprises++;
    this.surprise = { started: this.time, said: 0, phase: new Set(), music: this.musicOn };
    this.controls.enabled = false;
    this.controls.goTo(VIEWS.room, 2.4);
    this.setHover(null);
    this.sound.clunk();
    this.sound.setMusic(false, true);
    this.sound.rumble();
    this.events.surprise(true, this.surprises);
  }

  setHotel(data: HotelData): void {
    const first = this.hotel === null;
    this.hotel = data;
    const t = this.time;
    const upcoming = data.bookings
      .filter((b) => b.status === "confirmed" && b.checkOut > data.today)
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn));
    const waiting = data.bookings.filter((b) => b.status === "waiting" && b.checkIn >= data.today).slice(0, 6);
    const held = data.bookings
      .filter((b) => b.status === "held" && b.holdExpiresAt)
      .sort((a, b) => a.holdExpiresAt!.localeCompare(b.holdExpiresAt!))
      .slice(0, 3);

    // good news gets sparkles
    const anchors = this.assets.manifest.anchors;
    let joyful = false;
    for (const b of data.bookings) {
      const before = this.statuses.get(b.id);
      this.statuses.set(b.id, b.status);
      if (first || before === b.status || b.status !== "confirmed") continue;
      const slot = upcoming.findIndex((u) => u.id === b.id);
      if (slot >= 0 && slot < 5) {
        const at = anchors.stockings[slot];
        this.burst([at[0] - 0.08, at[1] - 0.18, at[2]]);
        joyful = true;
      }
      if (before === "waiting") {
        const born = [...this.parcelBorn.keys()].indexOf(b.id);
        const spot = anchors.waiting[Math.max(0, born) % anchors.waiting.length];
        this.burst([spot[0], 0.2, spot[2]]);
        this.events.caption(`A night came free: ${firstName(b.guestName)} is in from the waiting list.`, 5);
        joyful = true;
      }
    }
    if (joyful) this.sound.sparkle();

    this.state.stockingNames = [0, 1, 2, 3, 4].map((i) => (upcoming[i] ? firstName(upcoming[i].guestName) : i === upcoming.length ? "yours?" : null));
    this.state.stockingNames.forEach((name, i) => {
      if (name !== null) drawStockingName(this.canvases.stockings[i], name, !upcoming[i]);
    });

    const born = new Map<string, number>();
    waiting.forEach((b) => born.set(b.id, this.parcelBorn.get(b.id) ?? (first ? t - 10 : t)));
    this.parcelBorn = born;
    this.state.parcels = [0, 1, 2, 3, 4, 5].map((i) => (waiting[i] ? born.get(waiting[i].id)! : null));
    waiting.forEach((b, i) => drawParcelTag(this.canvases.parcels[i], i + 1, firstName(b.guestName)));

    this.heldBookings = held;

    const signature = JSON.stringify([data.today, data.nights, upcoming.map((b) => [b.guestName, b.checkIn, b.checkOut]), held.map((b) => b.id)]);
    if (signature !== this.drawn) {
      this.drawn = signature;
      const tonight = upcoming.find((b) => b.checkIn <= data.today && b.checkOut > data.today);
      drawPlaque(this.canvases.plaque, tonight?.guestName ?? null);
      drawBoard(this.canvases.board, this.boardDays(data, held));
      drawLedger(
        this.canvases.ledger,
        upcoming.map((b) => ({ when: `${shortDate(b.checkIn)} – ${shortDate(b.checkOut)}`, who: b.guestName })),
      );
    }
    this.buildDynamicSpots(upcoming, waiting, held);
  }

  private boardDays(data: HotelData, held: Booking[]): BoardDay[] {
    const weekday = (new Date(`${data.today}T00:00:00Z`).getUTCDay() + 6) % 7;
    const monday = addDays(data.today, -weekday);
    const free = new Map(data.nights.map((n) => [n.date, n.available]));
    return Array.from({ length: 35 }, (_, i) => {
      const date = addDays(monday, i);
      const state: BoardDay["state"] =
        date < data.today ? "past"
          : free.get(date) === false ? (held.some((h) => h.checkIn <= date && date < h.checkOut) ? "held" : "booked")
            : "free";
      return { date, state, today: date === data.today };
    });
  }

  private burst(at: V3): void {
    this.state.bursts = [{ at, time: this.time }, ...this.state.bursts].slice(0, 4);
  }

  // ── pointing at things ──

  private addHotspots(): void {
    const spots = this.assets.manifest.anchors.hotspots;
    const actions: Record<string, [string, () => void]> = {
      window: ["Look out of the window", () => {
        this.goTo("window");
        this.events.caption("Snow, a visitor, and past the glass something very large.", 5);
      }],
      switch: ["Light switch", () => this.toggleLights()],
      ledger: ["Guest ledger: book this room", () => this.openLedger()],
      bell: ["Ring for service", () => {
        this.sound.bell();
        this.events.caption("Room service: the cocoa is still warm.", 3);
      }],
      board: ["Nights in Room 52", () => this.openLedger()],
      musicbox: ["Music box", () => {
        this.toggleMusic();
        this.events.caption(this.musicOn ? "The little dancer takes a bow and begins again." : "The music box falls quiet.", 3);
      }],
      door: ["The door", () => {
        this.sound.knock();
        this.events.caption("Someone's footprints lead up to this door. None lead away.", 5);
      }],
      painting: ["A painting", () => {
        this.goTo("painting");
        this.events.caption("Oil on canvas: “The Moment Before”.", 4);
      }],
      globe: ["Look into the snow globe", () => {
        this.goTo("globe");
        this.events.caption("A very good likeness. Try the light switch while you watch it.", 6);
      }],
      button: ["Please do not shake", () => this.pressButton()],
      letter: ["A letter for you", () => {
        this.sound.page();
        this.events.open("letter");
      }],
      fireplace: ["Stir the fire", () => {
        this.flare = 1;
        this.sound.flare();
        this.events.caption("The fire leaps up to say thank you.", 3);
      }],
      tree: ["Wind up the train", () => {
        this.trainBoost = 1;
        this.sound.whistle();
        this.events.caption("The 5:52 to the North Pole departs on time.", 3.5);
      }],
      cat: ["Wake the cat", () => this.wakeCat()],
    };
    for (const [name, box] of Object.entries(spots)) {
      const action = actions[name];
      if (!action) continue;
      const c = new THREE.Vector3(...box.c);
      const half = new THREE.Vector3(...box.s).multiplyScalar(0.5);
      this.hotspots.push({ box: new THREE.Box3(c.clone().sub(half), c.clone().add(half)), label: action[0], run: action[1] });
    }
    // The train runs round the foot of the tree, below the tree's own box.
    const { c: [x, , z], r } = this.assets.manifest.anchors.track;
    const reach = r + 0.07;
    const floor = new THREE.Box3(new THREE.Vector3(x - reach, 0, z - reach), new THREE.Vector3(x + reach, 0.17, z + reach));
    this.hotspots.push({ box: floor, label: actions.tree[0], run: actions.tree[1] });
  }

  private buildDynamicSpots(upcoming: Booking[], waiting: Booking[], held: Booking[]): void {
    const anchors = this.assets.manifest.anchors;
    const spot = (at: V3, size: V3, label: string, id?: string): Hotspot => {
      const c = new THREE.Vector3(...at);
      const half = new THREE.Vector3(...size).multiplyScalar(0.5);
      return { box: new THREE.Box3(c.clone().sub(half), c.clone().add(half)), label, run: () => this.openLedger(id) };
    };
    this.dynamicSpots = [];
    anchors.stockings.forEach((at, i) => {
      const b = upcoming[i];
      if (!b && i !== upcoming.length) return;
      const label = b ? `${b.guestName} · ${shortDate(b.checkIn)} to ${shortDate(b.checkOut)}` : "An empty stocking. Yours?";
      this.dynamicSpots.push(spot([at[0] - 0.03, at[1] - 0.2, at[2]], [0.16, 0.42, 0.24], label, b?.id));
    });
    waiting.forEach((b, i) => {
      const at = anchors.waiting[i];
      this.dynamicSpots.push(spot([at[0], 0.16, at[2]], [0.3, 0.34, 0.3], `${b.guestName} is waiting for ${shortDate(b.checkIn)}`, b.id));
    });
    held.forEach((b, i) => {
      const at = anchors.holdCandles[i];
      this.dynamicSpots.push(spot([at[0], at[1] + 0.09, at[2]], [0.12, 0.24, 0.12], `A candle burns while ${b.guestName} decides`, b.id));
    });
  }

  private openLedger(focus?: string): void {
    this.sound.page();
    this.goTo("desk");
    this.events.open("ledger", focus);
  }

  private wakeCat(): void {
    this.catUntil = this.time + 6;
    this.catLooksAtCamera = true;
    this.sound.meow();
    this.sound.purr(4);
    this.events.caption("She permits it.", 3);
  }

  private pick(ndc: THREE.Vector2): Hotspot | null {
    this.raycaster.setFromCamera(ndc, this.camera);
    let best: Hotspot | null = null;
    let near = Infinity;
    const hit = new THREE.Vector3();
    for (const spot of [...this.dynamicSpots, ...this.hotspots]) {
      if (!this.raycaster.ray.intersectBox(spot.box, hit)) continue;
      const d = hit.distanceToSquared(this.raycaster.ray.origin);
      if (d < near) {
        near = d;
        best = spot;
      }
    }
    return best;
  }

  private click(ndc: THREE.Vector2): void {
    if (this.surprise) return;
    if (!this.entered) return;
    const spot = this.pick(ndc);
    if (spot) {
      spot.run();
      return;
    }
    // walk towards the spot on the floor
    this.raycaster.setFromCamera(ndc, this.camera);
    const { origin, direction } = this.raycaster.ray;
    if (direction.y > -0.12) return;
    const t = -origin.y / direction.y;
    if (t > 0 && t < 7) this.controls.stepTo(origin.x + direction.x * t, origin.z + direction.z * t);
  }

  private setHover(spot: Hotspot | null): void {
    if (spot?.label === this.hovered?.label) {
      this.hovered = spot;
      return;
    }
    this.hovered = spot;
    this.canvas.style.cursor = spot ? "pointer" : "grab";
    this.events.hover(spot?.label ?? null);
  }

  // ── every frame ──

  private frame(): void {
    const now = performance.now();
    const real = (now - this.last) / 1000;
    this.last = now;
    this.renderer.info.reset();
    const dt = Math.min(real, 0.05);
    this.time += dt;
    const t = this.time;
    this.shared.uTime.value = t;

    let surprise: SurpriseFrame | null = null;
    if (this.surprise) surprise = this.runSurprise(t - this.surprise.started);
    const flight = surprise?.flight ?? 0;
    this.shared.uFloat.value = this.state.float;

    // fire and lamps
    this.flare = Math.max(0, this.flare - dt / 2.6);
    this.fx.uFlare.value = this.flare;
    this.shared.uFire.value =
      0.88 + 0.07 * Math.sin(t * 9.7) * Math.sin(t * 6.1 + 2) + 0.05 * Math.sin(t * 17.3 + Math.sin(t * 3.1) * 3) + this.flare * 0.7;
    for (const entry of this.levels) {
      const since = t - this.lightsSince - SWITCH_DELAY[entry.level.k];
      let target = this.lightsOn ? 1 : 0;
      if (since < 0) target = 1 - target;
      entry.lamps += (target - entry.lamps) * Math.min(1, dt * (target > entry.lamps ? 18 : 9));
      // an old filament coughs before it catches
      const cough = this.lightsOn && since > 0.04 && since < 0.1 ? 0.35 : 1;
      entry.level.uniforms.uLamps.value = entry.lamps * cough * (surprise?.lamps ?? 1);
      const depth = entry.level.k - flight;
      entry.level.uniforms.uHaze.value = Math.min(1, Math.max(0, depth)) * 0.2 + Math.min(1, Math.max(0, depth - 1)) * 0.15;
    }
    this.levels.find((l) => l.level.k === 2)!.level.root.visible = flight > 0;

    // snow
    const shake = surprise?.shake ?? 0;
    this.fx.uShake.value = shake;
    this.fx.uSwirl.value += dt * shake * 2.6;
    const breathing = (t % 11) / 11;
    this.fx.uBreath.value = breathing < 0.12 ? breathing / 0.12 : Math.max(0, 1 - (breathing - 0.12) / 0.45);

    this.animateThings(t, dt, surprise);
    this.animateHotel(t);
    this.remark(t);

    // camera
    this.controls.update(dt);
    this.controls.apply(this.camera);
    if (!this.entered) this.camera.rotation.y += Math.sin(t * 0.14) * 0.13;
    let scale = 1;
    let fov = this.controls.fov;
    if (surprise && flight > 0) {
      const pose = flightPose(flight, this.camera.position, this.camera.quaternion, fov);
      this.camera.position.copy(pose.position);
      this.camera.quaternion.copy(pose.quaternion);
      scale = pose.scale;
      fov = pose.fov;
    }
    if (surprise && surprise.tremble > 0) {
      const a = surprise.tremble * 0.011 * scale;
      this.camera.position.x += Math.sin(t * 57) * Math.sin(t * 23) * a;
      this.camera.position.y += Math.sin(t * 71 + 1) * Math.sin(t * 31) * a;
      this.camera.rotateZ(Math.sin(t * 43) * Math.sin(t * 17) * surprise.tremble * 0.007);
    }
    // wide screens keep the vertical angle; tall ones get a wider one
    this.inset += (this.insetTarget - this.inset) * Math.min(1, dt * 7);
    const shape = Math.max(0.3, (this.width - this.inset) / this.height);
    const vertical = shape >= 1.35 ? fov : (Math.atan(Math.tan((fov * Math.PI) / 360) * Math.min(1.7, 1.35 / shape)) * 360) / Math.PI;
    this.camera.fov = vertical;
    this.camera.near = 0.04 * scale;
    this.camera.far = (flight > 0 ? 9000 : 900) * scale;
    this.frameView();
    this.camera.updateMatrixWorld();
    this.fx.uPixelScale.value = (this.renderer.domElement.height / 2) * this.camera.projectionMatrix.elements[5];

    // the giant room is only worth drawing if there's a window to see it through
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    this.levels.find((l) => l.level.k === 1)!.level.root.visible = flight > 0 || this.openings.some((box) => this.frustum.intersectsBox(box));

    // hovering
    if (this.controls.pointer && this.entered && !this.surprise) this.setHover(this.pick(this.controls.pointer));
    else if (!this.controls.pointer) this.setHover(null);

    // the eye adapts when the lamps go out
    const lamps = this.levels[0].lamps;
    this.exposure += ((lamps > 0.5 ? 1.3 : this.night.exposure) - this.exposure) * Math.min(1, dt * 1.4);
    const moon = lamps > 0.5 ? 1 : this.night.moon;
    this.shared.uAmbient.value += (moon - this.shared.uAmbient.value) * Math.min(1, dt * 1.4);
    this.post.render(this.scene, this.camera, this.exposure, t, 0);
    this.measure(real);
  }

  private remark(t: number): void {
    if (!this.entered || this.surprise || !this.remarks.length || t - this.enteredAt < this.remarks[0][0]) return;
    const [, text] = this.remarks.shift()!;
    // nobody needs to be told about a button they have already pressed
    if (!(text.includes("red button") && this.surprises)) this.events.caption(text, 5);
  }

  private runSurprise(t: number): SurpriseFrame | null {
    const s = this.surprise!;
    const lines = captions(this.surprises);
    while (s.said < lines.length && t >= lines[s.said][0]) {
      this.events.caption(lines[s.said][1], 3.2);
      s.said++;
    }
    const cue = (name: string, at: number, play: () => void) => {
      if (t >= at && !s.phase.has(name)) {
        s.phase.add(name);
        play();
      }
    };
    cue("burn", 2.4, () => this.sound.flare());
    cue("fly", 3.7, () => this.sound.whoosh(7.9));
    cue("jingle", 6.0, () => this.sound.jingle(2.2));
    cue("meow", 1.4, () => this.sound.meow());
    cue("land", 11.55, () => this.sound.land());
    cue("music", 13.6, () => this.sound.setMusic(this.musicOn));
    if (t >= DURATION) {
      this.surprise = null;
      this.state.float = 0;
      this.state.buttonPress = 0;
      for (const { level } of this.levels) level.setDissolve(0);
      this.controls.enabled = true;
      this.events.surprise(false, this.surprises);
      return null;
    }
    const frame = surpriseFrame(t);
    // only the room you are standing in loses its walls
    this.levels[0].level.setDissolve(frame.dissolve);
    this.state.float = frame.float;
    this.state.buttonPress = frame.button;
    return frame;
  }

  private animateThings(t: number, dt: number, surprise: SurpriseFrame | null): void {
    const up = this.state.float;
    // the cat
    if (t > this.catNext) {
      this.catNext = t + 45 + Math.random() * 40;
      this.catUntil = t + 5;
      this.catLooksAtCamera = false;
    }
    const awake = t < this.catUntil || (surprise !== null && up > 0.05);
    this.catAwake += ((awake ? 1 : 0) - this.catAwake) * Math.min(1, dt * 5);
    const head = this.assets.manifest.anchors.cat.head;
    // towards you, or else towards the snow globe: in the giant room that means towards you too
    let turn = 0.26;
    if (this.catLooksAtCamera) {
      turn = Math.atan2(this.camera.position.z - head[2], -(this.camera.position.x - head[0]));
      turn = Math.max(-0.75, Math.min(0.75, turn));
    }

    // the switch
    for (const { level } of this.levels) {
      for (const [name, pivot] of level.pivots) {
        const g = pivot.group;
        if (name === "lever") {
          const since = t - this.lightsSince - SWITCH_DELAY[level.k];
          const on = since < 0 ? !this.lightsOn : this.lightsOn;
          g.rotation.x += ((on ? -0.55 : 0.55) - g.rotation.x) * Math.min(1, dt * 22);
          continue;
        }
        if (name.startsWith("cat_")) {
          g.position.copy(pivot.home);
          g.position.y += up * 0.42 + up * Math.sin(t * 1.6) * 0.04;
          g.position.x -= up * 0.18;
          if (name === "cat_body") {
            const breath = Math.sin(t * 2.2);
            g.scale.set(1 + breath * 0.012, 1 + breath * 0.028, 1);
          } else {
            g.rotation.y = turn * this.catAwake;
            g.rotation.z = Math.sin(t * 0.37) * 0.02;
          }
          if (name === "cat_eyes") g.visible = this.catAwake > 0.35;
          if (name === "cat_lids") g.visible = this.catAwake <= 0.35;
          continue;
        }
        const lift = LIFT[name];
        if (!lift) continue;
        const seed = name.length * 1.7 + name.charCodeAt(name.length - 1);
        g.position.copy(pivot.home);
        g.position.y += up * lift[0] + up * Math.sin(t * 1.9 + seed) * 0.07;
        g.position.x += up * Math.sin(seed) * 0.16;
        g.position.z += up * Math.cos(seed * 1.3) * 0.16;
        g.rotation.set(
          up * lift[1] * Math.sin(t * 0.83 + seed),
          up * lift[1] * 1.4 * Math.sin(t * 0.57 + seed * 2),
          up * lift[1] * Math.sin(t * 0.71 + seed * 3),
        );
      }
    }
    // the train
    this.trainBoost = Math.max(0, this.trainBoost - dt / 6);
    this.trainAngle += dt * (0.42 + this.trainBoost * 1.5);
    this.state.trainAngle = this.trainAngle;
    this.state.music = this.musicOn && !surprise;

    const nearFire = 1 - Math.min(1, this.camera.position.distanceTo(new THREE.Vector3(2.9, 0.8, -0.1)) / 5.5);
    const nearWindow = 1 - Math.min(1, this.camera.position.distanceTo(new THREE.Vector3(-0.1, 1.5, -2.9)) / 4.5);
    this.sound.setPlace(nearFire, surprise ? Math.max(nearWindow, surprise.shake) : nearWindow);
  }

  private animateHotel(t: number): void {
    const wall = new Date();
    if (wall.getSeconds() !== this.clockSecond) {
      this.clockSecond = wall.getSeconds();
      drawClock(this.canvases.clock, wall);
    }
    const now = Date.now();
    this.state.holds = [0, 1, 2].map((i) => {
      const b = this.heldBookings[i];
      if (!b) return null;
      const left = Date.parse(b.holdExpiresAt!) - now;
      if (left <= 0) return null;
      if (!this.holdLength.has(b.id)) this.holdLength.set(b.id, Math.max(600_000, left));
      return Math.min(1, left / this.holdLength.get(b.id)!);
    });
    for (const { decor } of this.levels) decor.update(this.state, Math.min(0.05, t - this.lastDecor));
    this.lastDecor = t;
  }

  /** Drops the resolution if the machine can't keep up. */
  private measure(seconds: number): void {
    if (seconds > 0.3 || document.hidden) return;
    this.frames.push(seconds);
    if (this.frames.length < 90) return;
    const sorted = [...this.frames].sort((a, b) => a - b);
    this.frames = [];
    const median = sorted[45];
    if (median > 1 / 48 && this.quality < PIXEL_RATIOS.length - 1 && this.time > 4) {
      this.quality++;
      if (this.quality >= PIXEL_RATIOS.length - 1) this.post.setSamples(2);
      this.fit();
    }
  }

  /** For tests: place the camera, or look at how fast we are. */
  debug() {
    return {
      jump: (view: keyof typeof VIEWS) => this.controls.jump(VIEWS[view]),
      pose: (position: V3, target: V3, fov = 60) => this.controls.jump({ position, target, fov }),
      info: () => {
        const sorted = [...this.frames].sort((a, b) => a - b);
        return {
          time: this.time,
          quality: PIXEL_RATIOS[this.quality],
          median: sorted[Math.floor(sorted.length / 2)] ?? null,
          calls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          camera: this.camera.position.toArray(),
          surprise: this.surprise ? this.time - this.surprise.started : null,
        };
      },
      surpriseAt: (seconds: number) => {
        if (!this.surprise) this.pressButton();
        if (this.surprise) this.surprise.started = this.time - seconds;
      },
      screenOf: (label: string) => {
        const spot = [...this.hotspots, ...this.dynamicSpots].find((s) => s.label.startsWith(label));
        if (!spot) return null;
        const p = spot.box.getCenter(new THREE.Vector3()).project(this.camera);
        const box = this.canvas.getBoundingClientRect();
        return { x: box.left + ((p.x + 1) / 2) * box.width, y: box.top + ((1 - p.y) / 2) * box.height };
      },
    };
  }
}
