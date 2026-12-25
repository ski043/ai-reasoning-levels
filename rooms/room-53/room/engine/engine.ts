// The room in the browser: rendering, walking, everything you can click, and
// the surprise.

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { createRoomAudio, type RoomAudio } from "../audio/audio.ts";
import {
  ARMCHAIR, BUTTON, CALENDAR, CAT, DESK, FIREPLACE, GLOBE, HALF_D, HALF_W, MINI_SCALE, SWITCH, TABLE, TREE, WINDOW,
} from "../layout.ts";
import { createOutsideWorld, type OutsideWorld } from "../outside/outside.ts";
import { bulbMode, clock, createGlobeSnow, createRoomSnow, fireBoost, type Snow } from "./effects.ts";
import { createInstance, updateCutaway, type Instance } from "./instance.ts";
import { apiUrl } from "../../components/booking/api.ts";
import { lightLevels } from "./lighting.ts";
import { loadRoom, type RoomModel } from "./model.ts";
import {
  CAPTIONS, TIMING, Weightless, fixedPoint, giantPosition, lift, miniPosition, smooth, viewPitch, viewPoint, zoomFactor,
} from "./surprise.ts";
import { paintCalendar } from "./textures.ts";
import { Walker, resolve } from "./walker.ts";

export type RoomState = {
  lightsOn: boolean;
  muted: boolean;
  surprise: boolean;
  peek: "globe" | "window" | null;
};

export type RoomEvents = {
  progress(fraction: number): void;
  hover(label: string | null, x: number, y: number): void;
  caption(text: string | null): void;
  openBooking(): void;
  state(state: RoomState): void;
};

export type BookingSound = "page" | "stamp" | "sparkle" | "deny";

const BASE_FOV = 62;

type Hotspot = { id: string; label: () => string; mesh: THREE.Mesh };

type Peek = { kind: "globe" | "window"; blend: number; leaving: boolean; a: number; b: number };

type Surprise = {
  t: number;
  from: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  fromFov: number;
  guestFrom: THREE.Vector3;
  guestYaw: number;
  shaken: boolean;
  whooshed: boolean;
  arrived: boolean;
  waving: boolean;
  caption: string | null;
};

const IN_THE_DARK = "Someone has been here. Look at the floor, then look up.";

export class RoomEngine {
  readonly audio: RoomAudio;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.03, 80);
  private readonly portalCamera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 600);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly model: RoomModel;
  private readonly here: Instance;
  private readonly mini: Instance;
  private readonly giant: Instance;
  private readonly outside: OutsideWorld;
  private readonly weightless: Weightless;
  private readonly roomSnow: Snow;
  private readonly globeSnow: Snow;
  /** How far the loose things of this room have left their places. */
  private readonly lifted = { value: 0 };
  private readonly giantSnow: Snow;
  private readonly portalNear: THREE.WebGLRenderTarget;
  private readonly portalFar: THREE.WebGLRenderTarget;
  private readonly portalStatic: THREE.WebGLRenderTarget;
  private readonly staticCamera = new THREE.PerspectiveCamera();
  private readonly cubeTarget: THREE.WebGLCubeRenderTarget;
  private readonly cubeCamera: THREE.CubeCamera;
  private readonly noReflection: THREE.CubeTexture;
  private readonly walker = new Walker();
  private readonly raycaster = new THREE.Raycaster();
  private readonly hotspots: Hotspot[] = [];
  private readonly marker: THREE.Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly events: RoomEvents;
  private readonly cleanups: (() => void)[] = [];

  private lightsOn = true;
  private muted = false;
  private entered = false;
  private arrival = 0;
  private bookingOpen = false;
  private hovered: Hotspot | null = null;
  private pointer = { x: 0, y: 0, inside: false };
  private drag: { x: number; y: number; moved: number; id: number } | null = null;
  private peek: Peek | null = null;
  private surprise: Surprise | null = null;
  private time = 0;
  private last = 0;
  private frame = 0;
  private envDirty = 0.01;
  private fov = BASE_FOV;
  private buttonDown = 0;
  private markerLife = 0;
  private captionUntil = 0;
  private said = "";
  private readonly occluders: THREE.Mesh[] = [];
  private dancer = 0;
  private pixelRatio: number;
  private readonly maxPixelRatio: number;
  private frameTimes: number[] = [];
  /** How much of the right-hand side the drawer covers, eased, in px. */
  private covered = 0;
  private scaling = {
    ceiling: Infinity, // a level that proved too much is left alone for a while
    patience: 16, // smooth windows before it is tried again
    calm: 0, // fast windows in a row
    raised: false,
    drops: 0,
    before: { ratio: 0, median: 0 },
    capped: false, // slow for a reason that resolution does not change
  };
  private disposed = false;
  private calendarTimer = 0;

  static async create(canvas: HTMLCanvasElement, events: RoomEvents): Promise<RoomEngine> {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    const model = await loadRoom(Math.min(8, renderer.capabilities.getMaxAnisotropy()), events.progress);
    return new RoomEngine(canvas, renderer, model, events);
  }

  private constructor(canvas: HTMLCanvasElement, renderer: THREE.WebGLRenderer, model: RoomModel, events: RoomEvents) {
    this.canvas = canvas;
    this.events = events;
    this.renderer = renderer;
    this.model = model;
    this.audio = createRoomAudio();
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.setClearColor(0x05060c);

    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.6);
    this.pixelRatio = this.maxPixelRatio;

    // --- the three copies of the room ----------------------------------------
    // all three float together, so their resting shadows go together too
    this.here = createInstance(model, this.lifted);
    this.mini = createInstance(model, this.lifted);
    this.giant = createInstance(model, this.lifted);
    this.mini.root.position.copy(miniPosition);
    this.mini.root.scale.setScalar(MINI_SCALE);
    this.mini.guest.object.visible = true;
    this.here.root.add(this.mini.root);
    this.giant.root.position.copy(giantPosition);
    this.giant.root.scale.setScalar(1 / MINI_SCALE);
    this.giant.root.visible = false;
    this.scene.add(this.here.root, this.giant.root);

    this.roomSnow = createRoomSnow();
    this.globeSnow = createGlobeSnow();
    this.giantSnow = createGlobeSnow();
    this.here.root.add(this.roomSnow.mesh, this.globeSnow.mesh);
    this.giant.root.add(this.giantSnow.mesh);
    this.weightless = new Weightless(this.here.parts);

    // --- the view ---------------------------------------------------------------
    this.outside = createOutsideWorld();
    const rt = (w: number, h: number, samples = 0) =>
      new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples });
    this.portalNear = rt(2, 2, 4);
    this.portalFar = rt(2, 2, 4);
    this.portalStatic = rt(768, 512);
    this.here.pane.uniforms.tView.value = this.portalNear.texture;
    this.giant.pane.uniforms.tView.value = this.portalFar.texture;
    for (const copy of [this.here, this.mini, this.giant]) copy.pane.uniforms.tStill.value = this.portalStatic.texture;
    this.mini.pane.uniforms.tView.value = this.portalStatic.texture;
    this.mini.pane.uniforms.uLive.value = 0;
    this.placeStaticCamera();

    this.cubeTarget = new THREE.WebGLCubeRenderTarget(128, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.cubeCamera = new THREE.CubeCamera(0.05, 40, this.cubeTarget);
    this.cubeCamera.position.set(0.5, 1.5, 0.5);
    // reflections cannot sample the map they are being drawn into
    this.noReflection = this.blackCube();
    this.model.envMap.value = this.noReflection;

    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.55, 1.15);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.1, 0.13, 40),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.0, 0.45), transparent: true, depthWrite: false }),
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.visible = false;
    this.scene.add(this.marker);

    this.createHotspots();
    this.listen();
    this.resize();
    this.walker.apply(this.camera);
    this.refreshCalendar();
    this.calendarTimer = window.setInterval(() => this.refreshCalendar(), 30_000);
    this.emitState();
    events.progress(1);
    this.last = performance.now();
    renderer.setAnimationLoop(() => this.tick());
  }

  private blackCube(): THREE.CubeTexture {
    const faces = Array.from({ length: 6 }, () => {
      const c = document.createElement("canvas");
      c.width = c.height = 1;
      c.getContext("2d")!.fillRect(0, 0, 1, 1);
      return c;
    });
    const cube = new THREE.CubeTexture(faces);
    cube.needsUpdate = true;
    return cube;
  }

  /** A camera whose frame is exactly the window, for the tiny room's view. */
  private placeStaticCamera() {
    const distance = 3.2;
    const near = 0.05;
    const k = near / distance;
    this.staticCamera.position.set(WINDOW.x, WINDOW.y, WINDOW.outerZ + distance);
    this.staticCamera.projectionMatrix.makePerspective(
      (-WINDOW.width / 2) * k, (WINDOW.width / 2) * k, (WINDOW.height / 2) * k, (-WINDOW.height / 2) * k, near, 600,
    );
    this.staticCamera.projectionMatrixInverse.copy(this.staticCamera.projectionMatrix).invert();
  }

  // --- what can be clicked ------------------------------------------------------

  private createHotspots() {
    const material = new THREE.MeshBasicMaterial();
    const add = (id: string, label: () => string, geometry: THREE.BufferGeometry, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.updateMatrixWorld();
      geometry.computeBoundingSphere();
      this.hotspots.push({ id, label, mesh });
    };
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const ball = (r: number) => new THREE.SphereGeometry(r, 12, 8);
    const mantelX = -HALF_W + FIREPLACE.depth + 0.11;
    add("button", () => "The red button. Please do not shake", ball(0.1), BUTTON.x, BUTTON.y + 0.06, BUTTON.z);
    add("switch", () => (this.lightsOn ? "Turn the lights off" : "Turn the lights on"), box(0.22, 0.28, 0.14), SWITCH.x, SWITCH.y, SWITCH.z + 0.03);
    add("globe", () => "Look into the snow globe", ball(GLOBE.radius), GLOBE.x, GLOBE.y, GLOBE.z);
    add("window", () => "Look out of the window", box(2.4, 1.55, 0.06), 0, WINDOW.y, WINDOW.outerZ + 0.06);
    add("desk", () => "Guest book: reserve this room", box(0.95, 0.24, 0.55), DESK.x, DESK.height + 0.1, DESK.z);
    add("bell", () => "Ring for the front desk", ball(0.085), DESK.x + 0.37, DESK.height + 0.07, DESK.z + 0.12);
    add("calendar", () => "Availability: reserve this room", box(CALENDAR.width, CALENDAR.height, 0.08), CALENDAR.x, CALENDAR.y, CALENDAR.z + 0.03);
    add("musicbox", () => (this.audio.musicPlaying ? "Stop the music box" : "Wind the music box"), box(0.24, 0.22, 0.28), mantelX, 1.6, FIREPLACE.z + 0.47);
    add("clock", () => "The mantel clock", box(0.2, 0.36, 0.34), mantelX, 1.68, FIREPLACE.z);
    add("fire", () => "Put another log on the fire", box(0.3, 0.75, 0.95), -HALF_W + 0.5, 0.5, FIREPLACE.z);
    add("cat", () => "Stroke the cat", ball(0.3), CAT.x, 0.14, CAT.z);
    add("tree", () => "Change the tree lights", new THREE.CylinderGeometry(0.15, 0.68, 2.1, 10), TREE.x, 1.45, TREE.z);
    add("note", () => "Read the card", box(0.22, 0.17, 0.12), TABLE.x - 0.33, TABLE.height + 0.085, TABLE.z + 0.24);
    add("snack", () => "Something for Santa", ball(0.2), -1.72, 0.66, 1.86);

    // simple stand-ins for what hides things: the armchair and the table top
    const solid = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, tilt = 0, turn = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(tilt, turn, 0, "YXZ");
      mesh.updateMatrixWorld();
      this.occluders.push(mesh);
    };
    const { x: ax, z: az, yaw } = ARMCHAIR;
    const chair = (z: number) => [ax + z * Math.sin(yaw), az + z * Math.cos(yaw)] as const;
    const [seatX, seatZ] = chair(0.01);
    solid(box(0.88, 0.66, 0.72), seatX, 0.34, seatZ, 0, yaw);
    const [backX, backZ] = chair(-0.31);
    solid(box(0.72, 0.62, 0.16), backX, 0.89, backZ, -0.14, yaw);
    solid(new THREE.CylinderGeometry(TABLE.radius - 0.02, TABLE.radius - 0.02, 0.05, 20), TABLE.x, TABLE.height - 0.03, TABLE.z);
  }

  private pick(): Hotspot | null {
    if (!this.pointer.inside || this.surprise) return null;
    this.setRay(this.pointer.x, this.pointer.y);
    const behind = this.raycaster.intersectObjects(this.occluders, false)[0]?.distance ?? Infinity;
    const hits = this.raycaster
      .intersectObjects(this.hotspots.map((h) => h.mesh), false)
      .filter((h) => h.distance < behind);
    if (!hits.length) return null;
    const size = (o: THREE.Object3D) => (o as THREE.Mesh).geometry.boundingSphere!.radius;
    const near = hits.filter((h) => h.distance < hits[0].distance + 0.4);
    const best = near.reduce((a, b) => (size(b.object) < size(a.object) ? b : a));
    return this.hotspots.find((h) => h.mesh === best.object) ?? null;
  }

  private setRay(x: number, y: number) {
    const rect = this.canvas.getBoundingClientRect();
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(new THREE.Vector2((x / rect.width) * 2 - 1, -(y / rect.height) * 2 + 1), this.camera);
  }

  private say(text: string, seconds = 4) {
    this.said = text;
    this.captionUntil = this.time + seconds;
    this.events.caption(text);
  }

  private activate(id: string) {
    switch (id) {
      case "button": return this.pressButton();
      case "switch": return this.toggleLights();
      case "globe": return this.startPeek("globe");
      case "window": return this.startPeek("window");
      case "desk":
      case "calendar":
        // (the ledger itself makes the sound of its pages)
        return this.events.openBooking();
      case "bell":
        this.audio.sparkle();
        return this.events.openBooking();
      case "musicbox":
        this.audio.musicBox(!this.audio.musicPlaying);
        return;
      case "clock": {
        const now = new Date();
        const midnight = new Date(now.getFullYear(), 11, 25);
        this.say(
          now < midnight && now.getMonth() === 11
            ? "Almost Christmas. The clock is being very careful about it."
            : "It is Christmas at the hotel, whatever the clock says.",
        );
        return;
      }
      case "fire":
        fireBoost.value = 1;
        this.audio.fireFlare();
        return;
      case "cat":
        this.here.cat.pet();
        this.mini.cat.pet();
        this.giant.cat.pet();
        this.audio.purr();
        return this.say("The cat has decided you may stay.");
      case "tree":
        bulbMode.value = (bulbMode.value + 1) % 3;
        this.audio.switchClick(true);
        return this.say(["Tree lights: twinkling", "Tree lights: chasing", "Tree lights: breathing"][bulbMode.value], 2.5);
      case "note":
        return this.say("“Every Christmas the globe shows this very room. Do wave to whoever is in it. Please do not shake it.” — the Night Porter", 8);
      case "snack":
        return this.say("Cookies for Santa and a carrot for the one with the nose. Hands off.");
    }
  }

  // --- controls from outside ----------------------------------------------------

  toggleLights() {
    this.lightsOn = !this.lightsOn;
    this.audio.switchClick(this.lightsOn);
    this.envDirty = 0.5;
    if (!this.lightsOn) {
      this.say(IN_THE_DARK, 5);
    } else if (this.said === IN_THE_DARK) {
      this.captionUntil = 0;
      this.events.caption(null);
    }
    this.emitState();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.audio.setMuted(muted);
    this.emitState();
  }

  /** The guest has stepped through the door. */
  enter() {
    this.audio.unlock();
    if (this.entered) return;
    this.entered = true;
    this.say("Merry Christmas. The room is yours.", 5);
  }

  /** Back away from the globe or the window. */
  stepBack() {
    this.leavePeek();
  }

  setBookingOpen(open: boolean) {
    this.bookingOpen = open;
    if (open) {
      this.walker.stop();
      this.drag = null;
    }
    this.resize();
  }

  bookingSound(kind: BookingSound) {
    if (kind === "page") this.audio.pageTurn();
    else if (kind === "stamp") this.audio.stamp();
    else if (kind === "sparkle") this.audio.sparkle();
    else this.audio.deny();
  }

  refreshCalendar() {
    const day = 86_400_000;
    const from = new Date().toISOString().slice(0, 10);
    const to = new Date(Date.now() + 35 * day).toISOString().slice(0, 10);
    fetch(apiUrl(`/api/availability?from=${from}&to=${to}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data || this.disposed) return;
        paintCalendar(this.model.calendar.image as HTMLCanvasElement, data.nights);
        this.model.calendar.needsUpdate = true;
      })
      .catch(() => {});
  }

  pressButton() {
    if (this.surprise) return;
    this.audio.buttonPress();
    this.audio.musicBox(true);
    this.peek = null;
    this.walker.stop();
    this.hovered = null;
    this.events.hover(null, 0, 0);
    this.buttonDown = 0.45;
    this.camera.updateMatrixWorld();
    this.surprise = {
      t: 0,
      from: this.camera.position.clone(),
      fromQuat: this.camera.quaternion.clone(),
      fromFov: this.camera.fov,
      guestFrom: new THREE.Vector3(this.walker.x, 0, this.walker.z),
      guestYaw: this.walker.yaw,
      shaken: false,
      whooshed: false,
      arrived: false,
      waving: false,
      caption: null,
    };
    this.emitState();
  }

  private startPeek(kind: "globe" | "window") {
    this.walker.stop();
    // the globe opens on the side where the little house is open, wherever we stand
    const a = kind === "globe" ? Math.max(-0.25, Math.min(0.25, Math.atan2(this.walker.x - GLOBE.x, this.walker.z - GLOBE.z))) : 0;
    this.peek = { kind, blend: 0, leaving: false, a, b: kind === "globe" ? 0.36 : -0.14 };
    this.say(
      kind === "globe"
        ? "That small person is you. Drag to look around, Esc to step back."
        : "Drag to look around, Esc to step back.",
      5,
    );
    this.emitState();
  }

  private leavePeek() {
    if (this.peek && !this.peek.leaving) {
      this.peek.leaving = true;
      this.captionUntil = 0;
      this.events.caption(null);
      this.emitState();
    }
  }

  private emitState() {
    this.events.state({
      lightsOn: this.lightsOn,
      muted: this.muted,
      surprise: !!this.surprise,
      peek: this.peek && !this.peek.leaving ? this.peek.kind : null,
    });
  }

  // --- input ------------------------------------------------------------------------

  private listen() {
    const on = <K extends keyof WindowEventMap>(target: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, fn as EventListener, options);
      this.cleanups.push(() => target.removeEventListener(type, fn as EventListener, options));
    };
    const at = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    on(this.canvas, "pointerdown", (e) => {
      if (e.button !== 0) return;
      window.focus();
      this.audio.unlock();
      const p = at(e);
      this.drag = { x: p.x, y: p.y, moved: 0, id: e.pointerId };
      this.pointer = { ...p, inside: true };
      this.canvas.setPointerCapture(e.pointerId);
    });
    on(this.canvas, "pointermove", (e) => {
      const p = at(e);
      this.pointer = { ...p, inside: true };
      if (!this.drag || this.drag.id !== e.pointerId) return;
      const dx = p.x - this.drag.x;
      const dy = p.y - this.drag.y;
      this.drag.x = p.x;
      this.drag.y = p.y;
      this.drag.moved += Math.abs(dx) + Math.abs(dy);
      if (this.drag.moved < 5 || this.surprise) return;
      const scale = ((this.camera.fov * Math.PI) / 180 / this.canvas.clientHeight) * 1.5;
      if (this.peek && !this.peek.leaving) {
        this.peek.a -= dx * scale * (this.peek.kind === "globe" ? 1.6 : -1);
        this.peek.b += dy * scale * (this.peek.kind === "globe" ? 1.2 : 1);
        this.peek.b =
          this.peek.kind === "globe"
            ? Math.max(-0.05, Math.min(1.15, this.peek.b))
            : Math.max(-0.7, Math.min(0.5, this.peek.b));
        if (this.peek.kind === "window") this.peek.a = Math.max(-1, Math.min(1, this.peek.a));
      } else {
        this.walker.look(dx, dy, scale);
      }
    });
    on(this.canvas, "pointerup", (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      const click = this.drag.moved < 6;
      this.drag = null;
      if (!click || this.surprise) return;
      const p = at(e);
      this.pointer = { ...p, inside: true };
      const hit = this.pick();
      if (hit) {
        if (this.peek && !this.peek.leaving) {
          if (hit.id === this.peek.kind) return this.leavePeek();
          this.leavePeek();
        }
        return this.activate(hit.id);
      }
      if (this.peek) return this.leavePeek();
      // stroll to the spot on the floor
      this.setRay(p.x, p.y);
      const floor = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      if (floor && Math.abs(floor.x) < HALF_W && Math.abs(floor.z) < HALF_D) {
        const [x, z] = resolve(floor.x, floor.z);
        this.walker.walkTo(x, z);
        this.marker.position.set(x, 0.03, z);
        this.markerLife = 1;
      }
    });
    // three.js restores everything else itself; the reflections are rendered by us
    const restored = () => (this.envDirty = 0.3);
    this.canvas.addEventListener("webglcontextrestored", restored);
    this.cleanups.push(() => this.canvas.removeEventListener("webglcontextrestored", restored));
    on(this.canvas, "pointercancel", () => (this.drag = null));
    on(this.canvas, "pointerleave", () => {
      this.pointer.inside = false;
    });
    on(
      this.canvas,
      "wheel",
      (e) => {
        e.preventDefault();
        // the globe and window views have their own lens; leave the room's alone
        if (this.surprise || (this.peek && !this.peek.leaving)) return;
        this.fov = Math.max(34, Math.min(74, this.fov + e.deltaY * 0.03));
      },
      { passive: false },
    );
    on(window, "keydown", (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [role=dialog]") && e.code !== "Escape") return;
      // Enter and Space belong to a focused button; everything else is ours
      if (target?.closest("button") && (e.code === "Enter" || e.code === "Space")) return;
      if (e.metaKey || e.ctrlKey || e.altKey || this.bookingOpen || !this.entered) return;
      if (e.code === "Escape") return this.leavePeek();
      if (e.repeat) {
        this.walker.keys.add(e.code);
        return;
      }
      if (e.code === "KeyM") return this.setMuted(!this.muted);
      if (this.surprise) return;
      this.audio.unlock();
      if (e.code === "KeyL") return this.toggleLights();
      if (e.code === "KeyB") return this.events.openBooking();
      if (e.code === "KeyE" || e.code === "Enter") {
        // act on whatever is in the middle of the view
        const rect = this.canvas.getBoundingClientRect();
        const previous = this.pointer;
        this.pointer = { x: rect.width / 2, y: rect.height / 2, inside: true };
        const hit = this.pick();
        this.pointer = previous;
        if (this.peek && !this.peek.leaving && hit?.id === this.peek.kind) return this.leavePeek();
        if (hit) this.activate(hit.id);
        return;
      }
      if (e.code.startsWith("Arrow")) e.preventDefault();
      this.walker.keys.add(e.code);
      if (this.walker.moving) this.leavePeek();
    });
    on(window, "keyup", (e) => {
      this.walker.keys.delete(e.code);
    });
    on(window, "blur", () => this.walker.keys.clear());

    const observer = new ResizeObserver(() => this.resize());
    observer.observe(this.canvas);
    this.cleanups.push(() => observer.disconnect());
  }

  private resize() {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(width, height);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.portalNear.setSize(size.x, size.y);
    this.portalFar.setSize(size.x, size.y);
    this.here.pane.uniforms.uResolution.value.copy(size);
    this.giant.pane.uniforms.uResolution.value.copy(size);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Trades sharpness for smoothness on slower machines. */
  private adapt(frameSeconds: number) {
    if (document.hidden || frameSeconds > 0.2) return;
    this.frameTimes.push(frameSeconds);
    if (this.frameTimes.length < 90) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    this.frameTimes = [];
    const median = sorted[45];
    const q = this.scaling;
    if (median > 0.021) {
      q.calm = 0;
      if (q.capped) return;
      if (q.drops > 0 && this.pixelRatio <= 0.7 + 1e-6 && median > q.before.median * 0.9) {
        // All the way down changed nothing: the browser is limiting the frame
        // rate (energy saver does) or the processor is busy. Look sharp instead.
        q.capped = true;
        q.drops = 0;
        this.setPixelRatio(q.before.ratio);
      } else if (this.pixelRatio > 0.7) {
        if (q.drops === 0) q.before = { ratio: this.pixelRatio, median };
        if (q.raised) {
          q.ceiling = this.pixelRatio - 0.2;
          q.patience *= 2;
        }
        q.raised = false;
        q.drops++;
        this.setPixelRatio(this.pixelRatio - 0.2);
      }
      return;
    }
    q.drops = 0;
    q.capped = false;
    q.calm = median < 0.018 ? q.calm + 1 : 0;
    if (q.calm >= q.patience) q.ceiling = Infinity;
    const top = Math.min(this.maxPixelRatio, q.ceiling);
    if (q.calm >= 4 && this.pixelRatio < top - 0.01) {
      q.calm = 0;
      q.raised = true;
      this.setPixelRatio(this.pixelRatio + 0.2);
    }
  }

  private setPixelRatio(ratio: number) {
    this.pixelRatio = Math.max(0.7, Math.min(this.maxPixelRatio, ratio));
    this.resize();
  }

  // --- every frame ----------------------------------------------------------------

  private tick() {
    if (this.disposed) return;
    const now = performance.now();
    const elapsed = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(0.05, elapsed);
    this.time += dt;
    this.frame++;
    clock.value = this.time;
    this.adapt(elapsed);
    this.covered += ((this.bookingOpen ? 440 : 0) - this.covered) * (1 - Math.exp(-dt * 9));

    if (this.surprise) this.updateSurprise(dt);
    else this.updateCamera(dt);

    this.updateLevels(dt);
    this.updateRoom(dt);
    this.updateHover();

    if (this.captionUntil && this.time > this.captionUntil && !this.surprise) {
      this.captionUntil = 0;
      this.events.caption(null);
    }

    this.outside.update(this.time, dt);
    this.camera.updateMatrixWorld();
    this.scene.updateMatrixWorld();
    for (const copy of [this.here, this.mini, this.giant]) updateCutaway(copy, this.camera);

    if (this.envDirty > 0) {
      this.envDirty -= dt;
      if (this.envDirty <= 0) this.renderReflections();
    }
    this.renderViews();
    this.composer.render(dt);
  }

  private updateCamera(dt: number) {
    this.walker.update(dt);
    this.walker.apply(this.camera);
    // before anyone comes in, the room is admired slowly from the doorway
    this.arrival = Math.max(0, Math.min(1, this.arrival + (this.entered ? dt / 1.6 : 0)));
    const waiting = 1 - smooth(0, 1, this.arrival);
    if (waiting > 0) {
      this.camera.rotation.y += Math.sin(this.time * 0.17) * 0.3 * waiting;
      this.camera.position.z += 0.25 * waiting;
    }
    let fov = this.fov;
    const peek = this.peek;
    if (peek) {
      peek.blend = Math.max(0, Math.min(1, peek.blend + (peek.leaving ? -dt : dt) * 1.4));
      const k = smooth(0, 1, peek.blend);
      const eye = new THREE.Vector3();
      const look = new THREE.Vector3();
      if (peek.kind === "globe") {
        const r = 0.56;
        eye.set(
          GLOBE.x + Math.sin(peek.a) * Math.cos(peek.b) * r,
          GLOBE.y + Math.sin(peek.b) * r,
          GLOBE.z + Math.cos(peek.a) * Math.cos(peek.b) * r,
        );
        look.set(GLOBE.x, GLOBE.y - 0.02, GLOBE.z);
        fov = THREE.MathUtils.lerp(this.fov, 40, k);
      } else {
        eye.set(Math.max(-0.7, Math.min(0.7, this.walker.x * 0.3 - peek.a * 0.5)), 1.66, -2.52);
        look.set(eye.x - Math.sin(peek.a) * Math.cos(peek.b), eye.y + Math.sin(peek.b), eye.z - Math.cos(peek.a) * Math.cos(peek.b));
        fov = THREE.MathUtils.lerp(this.fov, 68, k);
      }
      const goal = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().lookAt(eye, look, new THREE.Vector3(0, 1, 0)),
      );
      this.camera.position.lerp(eye, k);
      this.camera.quaternion.slerp(goal, k);
      if (peek.leaving && peek.blend <= 0) this.peek = null;
    }
    this.setLens(fov, 0.03, 80);
    this.mini.guest.object.position.set(this.walker.x, 0, this.walker.z);
    this.mini.guest.object.rotation.y = this.walker.yaw;
  }

  private setLens(fov: number, near: number, far: number) {
    // the booking drawer covers the right side: keep the view centred beside it
    const width = this.canvas.clientWidth;
    const covered = width > 900 ? this.covered : 0;
    if (covered > 0.5) this.camera.setViewOffset(width, this.canvas.clientHeight, covered / 2, 0, width, this.canvas.clientHeight);
    else if (this.camera.view) this.camera.clearViewOffset();
    this.camera.fov = fov;
    this.camera.near = near;
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
  }

  private updateSurprise(dt: number) {
    const s = this.surprise!;
    s.t += dt;
    const t = s.t;
    const shaking = smooth(TIMING.shake[0], TIMING.shake[0] + 0.7, t) * (1 - smooth(TIMING.shake[1] - 2.6, TIMING.shake[1], t));
    const glide = smooth(TIMING.glide[0], TIMING.glide[1], t);
    const arrived = t >= TIMING.zoom[1];
    const k = arrived ? 1 : zoomFactor(t);

    if (!s.shaken && t >= TIMING.shake[0]) {
      s.shaken = true;
      this.audio.shake(TIMING.shake[1] - TIMING.shake[0]);
    }
    if (!s.whooshed && t >= TIMING.zoom[0]) {
      s.whooshed = true;
      this.audio.whoosh(TIMING.zoom[1] - TIMING.zoom[0]);
    }
    if (arrived && !s.arrived) {
      s.arrived = true;
      this.audio.arrive();
      this.here.guest.object.visible = false;
    }

    // --- camera
    const viewQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(viewPitch, 0, 0, "YXZ"));
    const pos = s.from.clone().lerp(viewPoint, glide);
    pos.y += Math.sin(glide * Math.PI) * 0.28;
    const quat = s.fromQuat.clone().slerp(viewQuat, glide);
    if (k > 1.00001) pos.copy(fixedPoint).addScaledVector(viewPoint.clone().sub(fixedPoint), k);
    if (shaking > 0) {
      pos.x += (Math.sin(t * 31) + Math.sin(t * 17.3) * 0.6) * 0.028 * shaking;
      pos.y += (Math.sin(t * 27.7) + Math.sin(t * 12.1) * 0.5) * 0.024 * shaking;
      quat.multiply(
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(Math.sin(t * 19) * 0.012 * shaking, Math.sin(t * 13.3) * 0.016 * shaking, Math.sin(t * 9.1) * 0.055 * shaking),
        ),
      );
    }
    this.camera.position.copy(pos);
    this.camera.quaternion.copy(quat);
    // lean in while the little one waves, or the punchline is a few pixels tall
    const lean = smooth(TIMING.zoom[1] + 0.2, TIMING.zoom[1] + 1.8, t) * (1 - smooth(TIMING.end - 1.2, TIMING.end, t));
    this.setLens(THREE.MathUtils.lerp(s.fromFov, BASE_FOV, glide) * (1 - 0.45 * lean), 0.03 * Math.pow(k, 0.8), 80 + k * 60);

    // --- the room
    const amount = lift(t);
    this.weightless.apply(this.here.parts, amount, this.time);
    this.lifted.value = smooth(0, 0.12, amount);
    this.roomSnow.amount.value = smooth(0.6, 1.8, t) * (1 - smooth(TIMING.zoom[1] - 3.2, TIMING.zoom[1] - 0.3, t));
    this.roomSnow.swirl.value = smooth(0.5, 6, t) * 2.6;
    const swirl = Math.max(shaking, 0.55 * (1 - smooth(TIMING.shake[1], TIMING.end, t)) * smooth(0, 1, t));
    for (const snow of [this.globeSnow, this.giantSnow]) {
      snow.swirl.value = swirl;
      snow.turn.value = (snow.turn.value + swirl * 2.4 * dt) % (Math.PI * 2);
    }
    // by the hand-over the giant's flakes must be as big as the ones taking over
    this.giantSnow.cap.value = THREE.MathUtils.lerp(6, 1 / MINI_SCALE, smooth(TIMING.zoom[1] - 3.5, TIMING.zoom[1] - 0.3, t));
    // seen from outside, this room's window turns into the little room's picture
    this.here.pane.uniforms.uLive.value = 1 - smooth(Math.log(2), Math.log(7), Math.log(k));

    // --- you
    this.giant.root.visible = !arrived && k > 1.001;
    const you = new THREE.Vector3(viewPoint.x, 0, viewPoint.z);
    const miniGuest = this.mini.guest.object;
    miniGuest.position.copy(s.guestFrom).lerp(you, glide);
    // once you are back, the little one turns round, looks up and waves
    const turn = smooth(TIMING.zoom[1], TIMING.zoom[1] + 1.1, t) - smooth(TIMING.end - 1, TIMING.end, t);
    miniGuest.rotation.y = s.guestYaw * (1 - glide) + Math.PI * turn;
    const here = this.here.guest.object;
    // you fade into view only once the camera has backed well away from your head
    const away = this.camera.position.distanceTo(new THREE.Vector3(you.x, 1.4, you.z));
    const reveal = arrived || t < TIMING.zoom[0] ? 0 : smooth(1.7, 2.0, away);
    // both figures raise an arm together, so nothing drops at the hand-over
    if (!s.waving && (reveal > 0 || arrived)) {
      s.waving = true;
      this.here.guest.wave(TIMING.zoom[1] - t + 1);
      this.mini.guest.wave(TIMING.end - t - 0.8);
    }
    here.visible = reveal > 0;
    here.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (material?.uniforms?.uReveal) material.uniforms.uReveal.value = reveal;
    });
    here.position.copy(you);
    here.rotation.y = 0;

    // --- words
    const line = CAPTIONS.find(([from, to]) => t >= from && t < to)?.[2] ?? null;
    if (line !== s.caption) {
      s.caption = line;
      this.events.caption(line);
    }

    if (t >= TIMING.end) {
      this.weightless.apply(this.here.parts, 0, this.time);
      this.lifted.value = 0;
      this.roomSnow.amount.value = 0;
      this.roomSnow.swirl.value = 0;
      this.globeSnow.swirl.value = 0;
      this.giantSnow.swirl.value = 0;
      this.here.pane.uniforms.uLive.value = 1;
      this.walker.x = viewPoint.x;
      this.walker.z = viewPoint.z;
      this.walker.yaw = 0;
      this.walker.pitch = viewPitch;
      this.walker.height = viewPoint.y;
      this.fov = BASE_FOV;
      this.surprise = null;
      this.events.caption(null);
      window.setTimeout(() => {
        if (!this.surprise && !this.disposed) this.audio.musicBox(false);
      }, 9000);
      this.emitState();
    }
  }

  private updateLevels(dt: number) {
    const levels = lightLevels.value;
    let electric = this.lightsOn ? 1 : 0;
    const s = this.surprise;
    if (s && electric && s.t < 4.6) {
      // the lamps stutter while the room is shaken
      const n = Math.sin(s.t * 47) * Math.sin(s.t * 23.7) * Math.sin(s.t * 7.1);
      if (n > 0.18) electric = 0.18;
    }
    levels.y += (electric - levels.y) * (1 - Math.exp(-dt * 16));
    // the steady glow drops too, so that off really looks off
    levels.x += ((this.lightsOn ? 1 : 0.4) - levels.x) * (1 - Math.exp(-dt * 10));
    const t = this.time;
    fireBoost.value = Math.max(0, fireBoost.value - dt * 0.28);
    levels.z = 0.9 + Math.sin(t * 8.3) * 0.06 + Math.sin(t * 13.7 + 1) * 0.045 + Math.sin(t * 2.9) * 0.06 + fireBoost.value * 0.7;
  }

  private updateRoom(dt: number) {
    const copies = [this.here, this.mini, this.giant];
    const parts = this.here.parts;

    // the button goes down and comes back up
    this.buttonDown = Math.max(0, this.buttonDown - dt);
    const cap = parts.get("button_cap")!;
    cap.position.y = BUTTON.y + 0.06 - (this.buttonDown > 0 ? 0.017 * Math.min(1, this.buttonDown * 6) : 0);

    const lever = parts.get("switch_lever")!;
    lever.rotation.x += ((this.lightsOn ? -0.55 : 0.55) - lever.rotation.x) * (1 - Math.exp(-dt * 25));

    // the clock keeps the guest's own time
    const now = new Date();
    const minutes = now.getMinutes() + now.getSeconds() / 60;
    parts.get("clock_minute")!.rotation.x = -(minutes / 60) * Math.PI * 2;
    parts.get("clock_hour")!.rotation.x = -(((now.getHours() % 12) + minutes / 60) / 12) * Math.PI * 2;

    if (this.audio.musicPlaying) this.dancer += dt * 2.4;
    const dancer = parts.get("musicbox_dancer")!;
    if (!this.surprise) dancer.rotation.y = this.dancer;

    const s = this.surprise;
    const swing = s ? smooth(0.5, 1.6, s.t) * (1 - smooth(9, 17, s.t)) : 0;
    const chandelier = parts.get("chandelier")!;
    chandelier.rotation.z = Math.sin(this.time * 2.7) * 0.17 * swing + Math.sin(this.time * 0.6) * 0.006;
    chandelier.rotation.x = Math.cos(this.time * 2.1) * 0.12 * swing;
    ["stocking_a", "stocking_b", "stocking_c"].forEach((n, i) => {
      const stocking = parts.get(n)!;
      stocking.rotation.x = Math.sin(this.time * 4 + i * 1.7) * 0.35 * swing + Math.sin(this.time * 0.9 + i) * 0.015;
    });

    // the other copies move exactly like this one
    for (const [name, source] of parts) {
      for (const copy of [this.mini, this.giant]) {
        const target = copy.parts.get(name);
        if (!target) continue;
        target.position.copy(source.position);
        target.quaternion.copy(source.quaternion);
      }
    }
    for (const copy of copies) {
      copy.cat.update(this.time, dt);
      copy.guest.update(this.time, dt);
    }

    if (this.markerLife > 0) {
      this.markerLife = Math.max(0, this.markerLife - dt * 1.3);
      this.marker.visible = this.markerLife > 0;
      this.marker.scale.setScalar(1.5 - this.markerLife * 0.5);
      (this.marker.material as THREE.MeshBasicMaterial).opacity = this.markerLife * 0.8;
    }

    const flash = s ? Math.max(0, 1 - Math.abs(s.t - 0.25) * 2.2) : 0;
    (this.here.glass.material as THREE.ShaderMaterial).uniforms.uFlash.value = flash;

    this.audio.setProximity({
      fire: Math.max(0, 1 - Math.hypot(this.walker.x + HALF_W, this.walker.z - FIREPLACE.z) / 5),
      window: Math.max(0, 1 - Math.hypot(this.walker.x, this.walker.z + HALF_D) / 4.5),
    });
  }

  private updateHover() {
    if (this.frame % 3) return;
    const hit = this.drag && this.drag.moved >= 6 ? null : this.pick();
    if (hit !== this.hovered) this.hovered = hit;
    this.canvas.style.cursor = this.drag && this.drag.moved >= 6 ? "grabbing" : hit ? "pointer" : "grab";
    // no need to offer what the guest is already looking at
    const already = hit && this.peek && !this.peek.leaving && hit.id === this.peek.kind;
    this.events.hover(hit && !already ? hit.label() : null, this.pointer.x, this.pointer.y);
  }

  // --- the view and reflections ------------------------------------------------------

  private renderViews() {
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse),
    );
    const draw = (copy: Instance, target: THREE.WebGLRenderTarget) => {
      if (!copy.root.visible) return;
      const bounds = new THREE.Box3().setFromObject(copy.pane.mesh);
      if (!frustum.intersectsBox(bounds)) return;
      // the camera as seen from within that copy of the room
      const p = this.portalCamera;
      copy.root.worldToLocal(p.position.copy(this.camera.position));
      p.quaternion.copy(this.camera.quaternion);
      p.projectionMatrix.copy(this.camera.projectionMatrix);
      // same framing, but its own depth range for the far mountains
      const near = 0.05;
      const far = 700;
      p.projectionMatrix.elements[10] = -(far + near) / (far - near);
      p.projectionMatrix.elements[14] = (-2 * far * near) / (far - near);
      p.projectionMatrixInverse.copy(p.projectionMatrix).invert();
      p.updateMatrixWorld();
      this.renderer.setRenderTarget(target);
      this.renderer.clear();
      this.renderer.render(this.outside.scene, p);
    };
    draw(this.here, this.portalNear);
    draw(this.giant, this.portalFar);
    // the little room's window only needs a glance now and then
    if (this.frame % 20 === 1) {
      this.staticCamera.updateMatrixWorld();
      this.renderer.setRenderTarget(this.portalStatic);
      this.renderer.clear();
      this.renderer.render(this.outside.scene, this.staticCamera);
    }
    this.renderer.setRenderTarget(null);
  }

  private renderReflections() {
    const hidden = [this.here.glass, this.mini.root, this.globeSnow.mesh, this.marker, this.giant.root];
    const visibility = hidden.map((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    for (const object of this.here.cutaway) object.visible = true;
    const u = this.here.pane.uniforms;
    u.tView.value = this.portalStatic.texture;
    u.uLive.value = 0;
    this.staticCamera.updateMatrixWorld();
    this.renderer.setRenderTarget(this.portalStatic);
    this.renderer.clear();
    this.renderer.render(this.outside.scene, this.staticCamera);
    this.model.envMap.value = this.noReflection;
    this.cubeCamera.update(this.renderer, this.scene);
    this.model.envMap.value = this.cubeTarget.texture;
    u.tView.value = this.portalNear.texture;
    u.uLive.value = 1;
    hidden.forEach((o, i) => (o.visible = visibility[i]));
    this.renderer.setRenderTarget(null);
  }

  dispose() {
    this.disposed = true;
    window.clearInterval(this.calendarTimer);
    this.renderer.setAnimationLoop(null);
    this.cleanups.forEach((fn) => fn());
    this.audio.dispose();
    this.outside.dispose();
    this.model.dispose();
    this.composer.dispose();
    this.portalNear.dispose();
    this.portalFar.dispose();
    this.portalStatic.dispose();
    this.cubeTarget.dispose();
    this.renderer.dispose();
  }
}
