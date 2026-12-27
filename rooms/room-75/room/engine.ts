/**
 * The Last Minute — Suite XII.
 *
 * Builds the room and runs it: the world clock (which the red button can stop),
 * midnight, the guest, the camera and the sound.
 */
import * as THREE from "three";
import type { Night } from "@/lib/types";
import { RoomAudio } from "./audio/audio";
import type { BuildContext, Frame, Interactable, Obstacle } from "./context";
import { buildConfetti, type Confetti } from "./effects/confetti";
import { buildDancers, type Dancers } from "./effects/dancers";
import { Fireworks } from "./effects/fireworks";
import { PostFX } from "./effects/postfx";
import { buildSnow } from "./effects/snow";
import { buildCity } from "./exterior/city";
import { sky } from "./exterior/shared";
import { ferrisHub } from "./exterior/city";
import { buildSky } from "./exterior/sky";
import { buildTower, TELESCOPE } from "./exterior/tower";
import { Interaction } from "./interaction";
import { Lamps } from "./lamps";
import { CLOCK, EYE, SPAWN } from "./layout";
import { createMaterials } from "./materials";
import { buildShell, type DoorState } from "./interior/architecture";
import { buildBed, buildBookshelf, buildContactShadows, buildGramophone, buildOddments } from "./interior/bedroom";
import { buildGreatClock, type GreatClock } from "./interior/clockface";
import { BUTTON_AT, buildBalloons, buildDust, buildLightSwitch, buildRedButton } from "./interior/features";
import { buildFireplace, buildSitting } from "./interior/hearth";
import { buildChandelier, buildClockwork } from "./interior/machinery";
import { buildStudy, type Register } from "./interior/study";
import { Player } from "./player";
import { clamp, damp, easeInOut, lerp, smoothstep } from "./util/random";

export type Phase = "title" | "arriving" | "inside";
export type Spot = "window" | "balcony" | "desk" | "button";

export interface HudState {
  phase: Phase;
  /** Whole seconds relative to midnight; negative before it. */
  seconds: number;
  lights: boolean;
  frozen: boolean;
  outside: boolean;
  telescope: boolean;
  muted: boolean;
  /** True while the hands are being wound back. */
  rewinding: boolean;
  newYear: number;
}

export interface EngineHooks {
  onHud(state: HudState): void;
  onToast(text: string): void;
  onOpenLedger(): void;
  onOpenLetter(): void;
  onHelp(): void;
  /** The graphics card let go of the picture, or gave it back. */
  onPicture(ok: boolean): void;
}

/** When the guest steps in, it is two minutes to midnight. */
const ARRIVAL_SECONDS = -120;
const FLIGHT_SECONDS = 10.5;
const RESTART_SECONDS = -15;
const LONGEST_STILLNESS = 90;

const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 24));

export class RoomEngine {
  private renderer: THREE.WebGLRenderer;
  private canvas: HTMLCanvasElement;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.1, 2600);
  private post!: PostFX;
  private audio = new RoomAudio();
  private player!: Player;
  private interaction!: Interaction;
  private lamps = new Lamps();
  private obstacles: Obstacle[] = [];
  private interactables: Interactable[] = [];
  private updaters: ((frame: Frame) => void)[] = [];
  private clock!: GreatClock;
  private doors!: DoorState;
  private register!: Register;
  private fireworks!: Fireworks;
  private confetti!: Confetti;
  private dancers!: Dancers;
  private button!: { push(): void; setStopped(value: boolean): void };
  private hemisphere!: THREE.HemisphereLight;
  private flashLight!: THREE.DirectionalLight;
  private moon!: THREE.DirectionalLight;
  private pointScales: { value: number }[] = [];
  private cleanups: (() => void)[] = [];
  private readonly newYear: number;

  private phase: Phase = "title";
  private disposed = false;
  private ready = false;
  private raf = 0;
  private last = 0;
  private rt = 0;
  private t = 0;
  private freeze = 0;
  private frozen = false;
  private frozenAt = 0;
  private seconds = ARRIVAL_SECONDS;
  private lastSecond = ARRIVAL_SECONDS;
  private midnightDone = false;
  private finaleUntil = 0;
  private schedule: { at: number; run: () => void }[] = [];
  private rewind: { from: number; at: number } | null = null;
  private flight: { at: number; curve: THREE.CatmullRomCurve3 } | null = null;
  private telescope: { yaw: number; pitch: number; fov: number } | null = null;
  private fade = 1;
  private shock: { at: number; centre: THREE.Vector2 } | null = null;

  private hovered: Interactable | null = null;
  private pointer: { x: number; y: number; startX: number; startY: number; dragging: boolean; id: number } | null = null;
  private mouse = new THREE.Vector2(2, 2);
  private inputEnabled = true;
  private muted = false;
  private zoom = 0;

  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private maxPixelRatio = 1;
  private frameTimes: number[] = [];
  private smoothSpells = 0;
  private spellsToSharpen = 2;
  private justSharpened = false;
  private reflections: THREE.WebGLRenderTarget | null = null;
  private hudKey = "";

  constructor(
    private container: HTMLElement,
    private tooltip: HTMLElement,
    private hooks: EngineHooks,
  ) {
    const now = new Date();
    this.newYear = now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();

    this.canvas = document.createElement("canvas");
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute(
      "aria-label",
      "Suite XII in three dimensions. Drag to look, W A S D to walk, click things to use them.",
    );
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.pixelRatio = this.maxPixelRatio;
    container.appendChild(this.canvas);
  }

  /** Builds everything, pausing between parts so the loading screen can move. */
  async load(progress: (fraction: number, what: string) => void) {
    const steps: [string, () => void][] = [];
    const ctx = {} as BuildContext;
    const step = (what: string, run: () => void) => steps.push([what, run]);

    step("Quarrying stone and planing walnut", () => {
      Object.assign(ctx, {
        scene: this.scene,
        mats: createMaterials(),
        obstacles: this.obstacles,
        interactables: this.interactables,
        updaters: this.updaters,
      } satisfies BuildContext);
    });
    step("Raising the clock tower", () => {
      this.doors = buildShell(ctx).doors;
      this.doors.listener = (opening) => this.audio.doors(opening);
      this.clock = buildGreatClock(ctx);
    });
    step("Winding the clockwork", () => {
      buildClockwork(ctx);
      buildChandelier(ctx, this.lamps);
    });
    step("Lighting the fire", () => {
      buildFireplace(ctx, () => this.audio.stoke());
      const sitting = buildSitting(ctx);
      this.addChampagne(sitting.champagneSpot);
    });
    step("Turning down the bed", () => {
      buildBed(ctx, this.lamps);
      buildBookshelf(ctx);
      buildGramophone(ctx, (playing) => this.audio.setGramophone(playing));
      buildOddments(ctx);
      buildContactShadows(ctx);
    });
    step("Opening the guest register", () => {
      this.register = buildStudy(ctx, this.lamps, {
        openLedger: () => {
          this.audio.page();
          this.hooks.onOpenLedger();
        },
        openLetter: () => {
          this.audio.page();
          this.hooks.onOpenLetter();
        },
        ringBell: () => {
          this.audio.bellDesk();
          this.hooks.onToast("The night porter is out watching the sky. The register on the desk is yours.");
        },
      });
      this.button = buildRedButton(ctx, () => this.pressButton());
      buildLightSwitch(
        ctx,
        () => this.lamps.on,
        () => this.toggleLights(),
      );
      buildBalloons(ctx, this.newYear);
      buildDust(ctx);
    });
    step("Building the old town", () => {
      buildSky(ctx);
      const town = buildCity(ctx);
      this.fireworks = new Fireworks(this.scene, town.launchSites, this.newYear);
    });
    step("Letting it snow", () => {
      buildTower(ctx);
      this.addTelescope();
      buildSnow(ctx);
      this.dancers = buildDancers(ctx);
      this.confetti = buildConfetti(ctx, () => this.lamps.level);
    });
    step("Hanging the moon", () => this.addLights());
    step("Polishing the brass", () => this.warmUp());

    for (let i = 0; i < steps.length; i++) {
      progress(i / steps.length, steps[i][0]);
      await nextTick();
      if (this.disposed) return;
      steps[i][1]();
    }
    progress(1, "Ready");
    this.ready = true;
    this.listen();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    if (new URLSearchParams(window.location.search).has("debug")) {
      (window as unknown as { __room?: unknown }).__room = this;
    }
  }

  private addLights() {
    this.hemisphere = new THREE.HemisphereLight(0x7f97d6, 0x4a2c16, 0.5);
    this.scene.add(this.hemisphere);

    // moonlight through the great clock lays its numerals across the floor
    const moon = (this.moon = new THREE.DirectionalLight(0x9db6ff, 1.7));
    moon.target.position.set(0, 0.6, -0.9);
    moon.position.set(-0.27, 0.57, -0.9).normalize().multiplyScalar(24).add(moon.target.position);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    const cam = moon.shadow.camera;
    cam.left = cam.bottom = -8.5;
    cam.right = cam.top = 8.5;
    cam.near = 8;
    cam.far = 46;
    moon.shadow.bias = -0.0006;
    moon.shadow.normalBias = 0.025;
    moon.shadow.radius = 2;
    this.scene.add(moon, moon.target);

    this.flashLight = new THREE.DirectionalLight(0x000000, 1.3);
    this.flashLight.position.set(-5, 8, -22);
    this.scene.add(this.flashLight);
  }

  private addChampagne(spot: THREE.Vector3) {
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.55, 0.62), new THREE.MeshBasicMaterial());
    hit.position.set(spot.x + 0.1, spot.y - 0.14, spot.z + 0.1);
    hit.visible = false;
    this.scene.add(hit);
    this.interactables.push({
      id: "champagne",
      label: () => "Raise a glass",
      hit,
      spark: spot,
      act: () => {
        this.audio.champagne();
        this.hooks.onToast(`To ${this.newYear}. May it be kind to you.`);
      },
    });
  }

  private addTelescope() {
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.6, 0.8), new THREE.MeshBasicMaterial());
    hit.position.set(TELESCOPE.x, 0.9, TELESCOPE.z);
    hit.visible = false;
    this.scene.add(hit);
    this.interactables.push({
      id: "telescope",
      label: () => "Look through the telescope",
      hit,
      spark: new THREE.Vector3(TELESCOPE.x, TELESCOPE.eye + 0.3, TELESCOPE.z),
      act: () => this.openTelescope(),
    });
  }

  /** Captures reflections and compiles every shader before the first real frame. */
  private warmUp() {
    this.resize();
    this.post = new PostFX(this.renderer, this.scene, this.camera);
    this.post.setSize(this.width, this.height, this.pixelRatio);
    this.player = new Player(this.obstacles);
    this.player.onStep = (outside) => this.audio.footstep(outside);
    this.interaction = new Interaction(this.scene, this.camera, this.interactables);

    this.scene.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      const scale = material?.uniforms?.uScale as { value: number } | undefined;
      if (scale && scale !== sky.scale) this.pointScales.push(scale);
    });

    this.captureReflections();

    // one frame with everything showing, so nothing stutters when it first appears
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) hidden.push(o);
    });
    for (const o of hidden) o.visible = true;
    this.camera.position.set(0, EYE, 3);
    this.renderer.shadowMap.needsUpdate = true;
    this.post.render();
    for (const o of hidden) o.visible = false;
  }

  /** What polished brass gets to see: the room itself, photographed once. */
  private captureReflections() {
    this.renderer.shadowMap.needsUpdate = true;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const next = pmrem.fromScene(this.scene, 0.03, 0.1, 2000, { position: new THREE.Vector3(0.6, 1.8, 0.3) });
    pmrem.dispose();
    this.reflections?.dispose();
    this.reflections = next;
    this.scene.environment = next.texture;
  }

  // ---- things the guest can do ---------------------------------------------

  /** Leaves the title screen. Must be called from a click so sound may start. */
  enter(skipFlight = false) {
    if (!this.ready || this.phase !== "title") return;
    this.audio.start();
    this.audio.setMuted(this.muted);
    this.canvas.focus({ preventScroll: true });
    if (skipFlight) {
      this.arrive();
      return;
    }
    const start = this.camera.position.clone();
    this.flight = {
      at: this.rt,
      curve: new THREE.CatmullRomCurve3(
        [
          start,
          new THREE.Vector3(-3.4, 4.4, -17),
          new THREE.Vector3(0, 2.75, -8.5),
          new THREE.Vector3(0.42, 2.6, CLOCK.z),
          new THREE.Vector3(0.2, 2.35, -1.9),
          new THREE.Vector3(0.4, 1.8, 1.4),
          new THREE.Vector3(SPAWN.x, EYE, SPAWN.z),
        ],
        false,
        "centripetal",
      ),
    };
    this.phase = "arriving";
  }

  skipFlight() {
    if (this.phase === "arriving") this.arrive();
  }

  private arrive() {
    this.flight = null;
    this.phase = "inside";
    this.player.reset();
    this.player.enabled = this.inputEnabled;
    this.fade = 0;
    this.hooks.onToast("Two minutes to midnight. Look around — everything glittering can be touched.");
  }

  toggleLights() {
    const on = this.lamps.toggle();
    this.audio.lightSwitch();
    if (!on) this.hooks.onToast("Lights out. The moon and the fire keep you company.");
  }

  pressButton() {
    if (this.phase !== "inside") return;
    this.button.push();
    this.audio.button();
    const centre = new THREE.Vector3(BUTTON_AT.x, 1.1, BUTTON_AT.z).project(this.camera);
    const onScreen = Math.abs(centre.x) < 1.2 && Math.abs(centre.y) < 1.2 && centre.z < 1;
    this.shock = {
      at: this.rt,
      centre: onScreen ? new THREE.Vector2(centre.x * 0.5 + 0.5, centre.y * 0.5 + 0.5) : new THREE.Vector2(0.5, 0.4),
    };
    this.frozen = !this.frozen;
    this.button.setStopped(this.frozen);
    if (this.frozen) {
      this.frozenAt = this.rt;
      this.audio.timeStop();
      this.fireworks.freezeFrame(this.t);
      this.confetti.pop(this.t - 0.5);
      this.dancers.appear();
      this.hooks.onToast("Time has stopped. Walk through the snow — and look who has come to dance.");
    } else {
      this.audio.timeResume();
      this.dancers.dissolve();
      this.hooks.onToast("And time goes on.");
    }
  }

  /** Winds the clock back so midnight can be lived again. */
  relive() {
    if (this.phase !== "inside" || this.rewind) return;
    if (this.frozen) this.pressButton();
    this.schedule = [];
    this.fireworks.reset(this.t);
    this.confetti.clear();
    this.audio.stopAuld();
    this.midnightDone = true; // stays quiet until the hands have been wound back
    this.finaleUntil = 0;
    this.rewind = { from: this.seconds, at: this.rt };
    this.hooks.onToast("Winding the great clock back…");
  }

  goTo(spot: Spot) {
    if (this.phase !== "inside") return;
    this.telescope = null;
    const places: Record<Spot, { x: number; z: number; yaw: number; pitch: number }> = {
      window: { x: 0, z: -2.5, yaw: 0, pitch: 0.06 },
      balcony: { x: 6.5, z: -4.2, yaw: -0.5, pitch: -0.08 },
      desk: { x: 3.15, z: -0.1, yaw: -2.05, pitch: -0.55 },
      button: { x: 1.66, z: -1.45, yaw: 0, pitch: -0.42 },
    };
    const to = places[spot];
    if (spot === "balcony") this.doors.held = true;
    this.player.walkTo(to.x, to.z, { yaw: to.yaw, pitch: to.pitch });
    this.canvas.focus({ preventScroll: true });
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.audio.setMuted(muted);
  }

  /** Off while a page or panel covers the room. */
  setInputEnabled(enabled: boolean) {
    this.inputEnabled = enabled;
    if (this.player) {
      this.player.enabled = enabled && this.phase === "inside";
      if (!enabled) this.player.releaseKeys();
    }
    if (!enabled) this.setHovered(null);
    else this.canvas.focus({ preventScroll: true });
  }

  showRegister(nights: Night[], pricePerNight: number) {
    this.register?.show(nights, pricePerNight);
  }

  /** A sound and a word for what the booking system answered. */
  chime(good: boolean) {
    if (good) this.audio.success();
    else this.audio.refuse();
  }

  private openTelescope() {
    // the clockmaker left it trained on the fairground
    const aim = ferrisHub().sub(new THREE.Vector3(TELESCOPE.x, TELESCOPE.eye, TELESCOPE.z));
    this.telescope = { yaw: Math.atan2(-aim.x, -aim.z), pitch: Math.atan2(aim.y, Math.hypot(aim.x, aim.z)), fov: 23 };
    this.player.stop();
    this.audio.click();
    this.hooks.onToast("Drag to sweep the town, scroll to zoom. Click to step back.");
  }

  closeTelescope() {
    if (!this.telescope) return;
    this.telescope = null;
    this.audio.click();
  }

  // ---- input --------------------------------------------------------------

  private usable = (item: Interactable) => {
    if (this.telescope) return false;
    const outside = this.player.outside;
    if (item.id === "balcony-doors") return true;
    return item.id === "telescope" ? outside : !outside;
  };

  private listen() {
    const on = (target: EventTarget, type: string, handler: (event: never) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, handler as EventListener, options);
      this.cleanups.push(() => target.removeEventListener(type, handler as EventListener, options));
    };

    on(window, "keydown", (e: KeyboardEvent) => {
      if (!this.inputEnabled || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (this.phase === "arriving") {
        if (e.code === "Space" || e.code === "Escape" || e.code === "Enter") {
          e.preventDefault();
          this.arrive();
        }
        return;
      }
      if (this.phase !== "inside") return;
      // let Enter and Space work the buttons of the overlay
      if (tag === "BUTTON" && (e.code === "Enter" || e.code === "Space")) return;
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
      if (e.repeat) return;
      this.player.key(e.code, true);
      if (this.telescope) {
        if (e.code === "KeyE" || e.code === "Escape" || e.code === "Space") this.closeTelescope();
        return;
      }
      if (e.code === "KeyL") this.toggleLights();
      else if (e.code === "KeyB") this.hooks.onOpenLedger();
      else if (e.code === "KeyM") this.setMuted(!this.muted);
      else if (e.code === "KeyH") this.hooks.onHelp();
      else if (e.code === "KeyE" || e.code === "Space" || e.code === "Enter") {
        this.interaction.pick(0, 0, this.usable)?.act();
      }
    });
    on(window, "keyup", (e: KeyboardEvent) => this.player.key(e.code, false));
    on(window, "blur", () => this.player.releaseKeys());
    on(document, "visibilitychange", () => {
      this.audio.suspend(document.hidden);
      this.player.releaseKeys();
      this.last = performance.now();
    });

    const toDevice = (e: PointerEvent | WheelEvent) => {
      const r = this.canvas.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    on(this.canvas, "pointerdown", (e: PointerEvent) => {
      if (e.button !== 0 && e.button !== 2) return;
      toDevice(e);
      this.canvas.focus({ preventScroll: true });
      this.canvas.setPointerCapture(e.pointerId);
      this.pointer = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, dragging: false, id: e.pointerId };
    });
    on(this.canvas, "pointermove", (e: PointerEvent) => {
      toDevice(e);
      this.tooltip.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      const p = this.pointer;
      if (!p || p.id !== e.pointerId) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (!p.dragging && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 5) {
        p.dragging = true;
        this.canvas.classList.add("dragging");
      }
      if (!p.dragging || this.phase !== "inside" || !this.inputEnabled) return;
      // grab the world and pull it, as in any panorama
      const k = (this.camera.fov * Math.PI) / 180 / this.height;
      if (this.telescope) {
        this.telescope.yaw = clamp(this.telescope.yaw + dx * k, -1.1, 1.5);
        this.telescope.pitch = clamp(this.telescope.pitch + dy * k, -0.3, 0.55);
      } else {
        this.player.look(dx * k * 1.5, dy * k * 1.3);
      }
    });
    const release = (e: PointerEvent) => {
      const p = this.pointer;
      if (!p || p.id !== e.pointerId) return;
      this.pointer = null;
      this.canvas.classList.remove("dragging");
      if (p.dragging || e.type !== "pointerup" || e.button !== 0) return;
      this.click();
    };
    on(this.canvas, "pointerup", release);
    on(this.canvas, "pointercancel", release);
    on(this.canvas, "pointerleave", () => {
      if (!this.pointer) this.mouse.set(2, 2);
    });
    on(this.canvas, "contextmenu", (e: Event) => e.preventDefault());
    on(
      this.canvas,
      "wheel",
      (e: WheelEvent) => {
        e.preventDefault();
        if (this.phase !== "inside" || !this.inputEnabled) return;
        if (this.telescope) this.telescope.fov = clamp(this.telescope.fov * Math.exp(e.deltaY * 0.001), 5, 28);
        else this.zoom = clamp(this.zoom - e.deltaY * 0.04, 0, 30);
      },
      { passive: false },
    );

    // three.js rebuilds buffers and textures itself; what was rendered we redo
    on(this.canvas, "webglcontextlost", () => this.hooks.onPicture(false));
    on(this.canvas, "webglcontextrestored", () => {
      this.scene.environment = null;
      this.reflections = null;
      this.lamps.apply(1); // the next frame puts the switch back in charge
      this.captureReflections();
      this.hooks.onPicture(true);
    });

    const observer = new ResizeObserver(() => {
      this.resize();
      this.post.setSize(this.width, this.height, this.pixelRatio);
    });
    observer.observe(this.container);
    this.cleanups.push(() => observer.disconnect());
  }

  private click() {
    if (this.phase === "arriving") {
      this.arrive();
      return;
    }
    if (this.phase !== "inside" || !this.inputEnabled) return;
    if (this.telescope) {
      this.closeTelescope();
      return;
    }
    const item = this.interaction.pick(this.mouse.x, this.mouse.y, this.usable);
    if (item) {
      item.act();
      return;
    }
    const point = this.interaction.floorPoint(this.mouse.x, this.mouse.y);
    if (point) {
      // a click beyond the doors is a wish to go out there
      if (point.x > 5.1) this.doors.held = true;
      if (this.player.walkTo(point.x, point.z)) this.interaction.mark(point);
    }
  }

  private setHovered(item: Interactable | null) {
    this.hovered = item;
    const label = item ? item.label() : "";
    if (this.tooltip.textContent !== label) this.tooltip.textContent = label;
    this.tooltip.classList.toggle("shown", !!item);
    this.canvas.classList.toggle("pointing", !!item);
  }

  // ---- midnight ------------------------------------------------------------

  private later(seconds: number, run: () => void) {
    this.schedule.push({ at: this.t + seconds, run });
  }

  private midnight() {
    this.midnightDone = true;
    this.finaleUntil = this.t + 44;
    this.fireworks.midnight(this.t, this.newYear);
    this.confetti.pop(this.t);
    this.audio.cheer();
    for (let i = 0; i < 12; i++) this.later(i * 1.65, () => this.audio.bell(i === 11 ? 1.15 : 1));
    this.later(7, () => this.audio.auldLangSyne());
    this.later(9.5, () => this.confetti.pop(this.t));
    this.later(3, () => this.audio.cheer());
    this.hooks.onToast(`Happy New Year! Welcome to ${this.newYear}.`);
  }

  private advanceClock(wdt: number) {
    if (this.rewind) {
      const s = (this.rt - this.rewind.at) / 2.2;
      this.seconds = lerp(this.rewind.from, RESTART_SECONDS, easeInOut(Math.min(1, s)));
      if (s >= 1) {
        this.rewind = null;
        this.seconds = RESTART_SECONDS;
        this.lastSecond = RESTART_SECONDS;
        this.midnightDone = false;
      }
      return;
    }
    if (this.phase === "title") return;
    const before = this.seconds;
    this.seconds += wdt;
    if (before < -60 && this.seconds >= -60) {
      this.audio.bell(0.5);
      this.hooks.onToast("One minute to midnight.");
    }
    if (!this.midnightDone && before < 0 && this.seconds >= 0) this.midnight();
    const whole = Math.floor(this.seconds);
    if (whole !== this.lastSecond) {
      this.lastSecond = whole;
      if (wdt > 0 && this.phase === "inside") this.audio.tick((whole & 1) === 1, this.outdoors());
    }
  }

  private outdoors() {
    const p = this.camera.position;
    if (this.phase === "arriving" || this.phase === "title") return smoothstep(-3.6, -6, p.z);
    return smoothstep(4.9, 5.7, p.x);
  }

  // ---- every frame ----------------------------------------------------------

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const elapsed = Math.max(0, now - this.last);
    this.last = now;
    this.adapt(elapsed);
    this.step(Math.min(0.05, elapsed / 1000));
  };

  private step(dt: number) {
    this.rt += dt;
    const still = this.frozen ? 1 : 0;
    this.freeze = damp(this.freeze, still, 6, dt);
    if (Math.abs(this.freeze - still) < 0.004) this.freeze = still;
    const wdt = dt * (1 - this.freeze);
    this.t += wdt;
    sky.time.value = this.t;

    if (this.frozen && this.rt - this.frozenAt > LONGEST_STILLNESS) this.pressButton();
    this.advanceClock(wdt);
    if (this.schedule.length) {
      const due = this.schedule.filter((s) => s.at <= this.t);
      if (due.length) {
        this.schedule = this.schedule.filter((s) => s.at > this.t);
        for (const s of due) s.run();
      }
    }

    this.moveCamera(dt);

    const frame: Frame = {
      dt,
      wdt,
      t: this.t,
      rt: this.rt,
      freeze: this.freeze,
      camera: this.camera,
      outside: this.phase !== "inside" && this.camera.position.z < CLOCK.z - 0.25,
    };
    for (const update of this.updaters) update(frame);
    this.clock.setTime(this.seconds);

    // electric light, moonlight and the colours of the sky
    this.lamps.update(dt);
    const level = this.lamps.level;
    this.hemisphere.intensity = 0.34 + 0.38 * level;
    // with the lamps out, the moon draws the clock across the floor
    this.moon.intensity = 1.7 + 2.6 * (1 - level);
    this.scene.environmentIntensity = 0.14 + 0.56 * level;
    this.renderer.toneMappingExposure = lerp(1.3, 1.16, level);
    this.fireworks.update(this.t, this.t < this.finaleUntil);
    // frozen bursts hang as jewels; they must not keep the whole sky lit
    const dim = 1 - 0.8 * this.freeze;
    sky.flash.value.copy(this.fireworks.light).multiplyScalar(dim);
    this.clock.flash.copy(sky.flash.value);
    this.flashLight.color.copy(sky.flash.value);

    this.audio.update(
      { x: this.camera.position.x, z: this.camera.position.z, yaw: this.camera.rotation.y },
      this.outdoors(),
      this.t < this.finaleUntil,
    );

    const scale = (this.height * this.pixelRatio) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    sky.scale.value = scale;
    for (const s of this.pointScales) s.value = scale;

    const interactive = this.phase === "inside" && this.inputEnabled && !this.telescope;
    const pointing = Math.abs(this.mouse.x) <= 1 && Math.abs(this.mouse.y) <= 1 && !this.pointer?.dragging;
    const hovered = interactive && pointing ? this.interaction.pick(this.mouse.x, this.mouse.y, this.usable) : null;
    this.setHovered(hovered);
    this.interaction.update(dt, this.rt, this.usable, hovered, interactive);

    // the doors cast shadows, so redraw them while they swing
    if (this.doors.open > 0.001 && this.doors.open < 0.999) this.renderer.shadowMap.needsUpdate = true;

    const u = this.post.uniforms;
    u.uTime.value = this.rt;
    u.uFreeze.value = this.freeze;
    this.post.setTelescope(this.telescope !== null);
    this.fade = this.phase === "title" ? damp(this.fade, 0, 1.4, dt) : damp(this.fade, 0, 4, dt);
    u.uFade.value = this.fade;
    if (this.shock) {
      const age = this.rt - this.shock.at;
      u.uShock.value = age * 1.5;
      u.uShockStrength.value = Math.max(0, 1 - age / 1.2);
      u.uShockCenter.value.copy(this.shock.centre);
      if (age > 1.2) this.shock = null;
    } else {
      u.uShockStrength.value = 0;
    }
    this.post.render();
    this.publish();
  }

  private moveCamera(dt: number) {
    const camera = this.camera;
    camera.rotation.order = "YXZ";
    // wider lenses for narrow windows, so the room never feels like a keyhole
    const aspect = this.width / this.height;
    let fov = clamp((2 * Math.atan(Math.tan((44 * Math.PI) / 180) / aspect) * 180) / Math.PI, 62, 82);

    if (this.phase === "title") {
      camera.position.set(-9.5 + Math.sin(this.rt * 0.11) * 1.6, 6.8 + Math.sin(this.rt * 0.17) * 0.5, -31 + Math.cos(this.rt * 0.09) * 1.2);
      camera.lookAt(0.4, 1.6, CLOCK.z);
      camera.rotation.z = 0;
    } else if (this.flight) {
      const s = Math.min(1, (this.rt - this.flight.at) / FLIGHT_SECONDS);
      const u = lerp(s, easeInOut(s), 0.75);
      this.flight.curve.getPointAt(u, camera.position);
      const p = camera.position;
      // look at the clock on the way in, then turn past the fire to face it again
      const dx = -p.x;
      const dz = Math.max(CLOCK.z, p.z + 4.5) - p.z;
      const ahead = (Math.atan2(-dx, -dz) + Math.PI * 2) % (Math.PI * 2);
      const turn = smoothstep(-3.6, 2.6, p.z);
      const height = lerp(CLOCK.y - 0.6, 2.1, smoothstep(-11, -6, p.z));
      const tilt = Math.atan2(height - p.y, Math.max(3, Math.hypot(dx, dz)));
      camera.rotation.set(lerp(tilt, SPAWN.pitch, turn), lerp(ahead, 0, turn), 0);
      if (s >= 1) this.arrive();
    } else if (this.telescope) {
      const { yaw, pitch } = this.telescope;
      fov = this.telescope.fov;
      camera.position.set(
        TELESCOPE.x - Math.sin(yaw) * 0.5,
        TELESCOPE.eye + Math.sin(pitch) * 0.5,
        TELESCOPE.z - Math.cos(yaw) * 0.5,
      );
      camera.rotation.set(pitch, yaw, 0);
    } else {
      this.player.update(dt);
      camera.position.copy(this.player.position);
      camera.rotation.set(this.player.pitch, this.player.yaw, 0);
      fov -= this.zoom;
    }
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = this.telescope || camera.fov < 30 ? fov : damp(camera.fov, fov, 10, dt);
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }

  private publish() {
    const state: HudState = {
      phase: this.phase,
      seconds: Math.floor(this.seconds),
      lights: this.lamps.on,
      frozen: this.frozen,
      outside: this.phase === "inside" && this.player.outside,
      telescope: !!this.telescope,
      muted: this.muted,
      rewinding: !!this.rewind,
      newYear: this.newYear,
    };
    const key = Object.values(state).join();
    if (key !== this.hudKey) {
      this.hudKey = key;
      this.hooks.onHud(state);
    }
  }

  private resize() {
    this.width = Math.max(1, this.container.clientWidth);
    this.height = Math.max(1, this.container.clientHeight);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  /** Trades sharpness for smoothness if the machine cannot keep up. */
  private adapt(elapsed: number) {
    if (elapsed > 250 || this.rt < 2) return; // tab switches and the first moments
    this.frameTimes.push(elapsed);
    if (this.frameTimes.length < 90) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    this.frameTimes = [];
    const typical = sorted[Math.floor(sorted.length * 0.6)];
    const slow = typical > 21;
    // if sharpening is what broke the frame rate, wait much longer before trying again
    if (slow && this.justSharpened) this.spellsToSharpen = Math.min(60, this.spellsToSharpen * 4);
    this.justSharpened = false; // only the stretch right after a change can tell
    let ratio = this.pixelRatio;
    if (slow) {
      this.smoothSpells = 0;
      ratio = Math.max(0.65, ratio - 0.2);
    } else if (typical < 18 && ++this.smoothSpells >= this.spellsToSharpen) {
      // a passing hiccup should not leave the picture soft
      this.smoothSpells = 0;
      ratio = Math.min(this.maxPixelRatio, ratio + 0.2);
      this.justSharpened = ratio !== this.pixelRatio;
    }
    if (ratio !== this.pixelRatio) {
      this.pixelRatio = ratio;
      this.resize();
      this.post.setSize(this.width, this.height, this.pixelRatio);
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups = [];
    this.audio.dispose();
    this.post?.dispose();
    this.reflections?.dispose();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const material of materials) {
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
        material.dispose();
      }
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
