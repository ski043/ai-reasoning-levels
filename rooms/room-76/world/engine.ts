// Owns the renderer and the frame loop and connects the modules together.
import * as THREE from 'three';
import {
  BloomEffect, EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode, VignetteEffect,
} from 'postprocessing';
import { createAudio } from './audio';
import { Controls, isTyping } from './controls';
import { Director, STORY_START } from './director';
import { createExterior } from './exterior';
import { createRoom } from './room';
import { createCelebration, createYearWhale } from './wonder';
import type {
  AudioEngine, Celebration, Exterior, FrameState, InteractionId, Room, WorldContext, YearWhale,
} from './types';

export interface HudState {
  year: number;
  storySeconds: number;
  countdown: number | null;
  banner: boolean;
  lampsOn: boolean;
  muted: boolean;
  music: boolean;
  surprise: boolean;
  telescope: boolean;
  onBalcony: boolean;
  /** Label of whatever the pointer (or the crosshair) is on. */
  prompt: { text: string; x: number; y: number } | null;
  hints: boolean;
  found: InteractionId[];
  notice: { id: number; text: string } | null;
  /** Midnight is happening and the guest is still indoors. */
  callout: 'countdown' | 'midnight' | null;
  /** The first-steps line, until the guest has walked. */
  help: boolean;
}

export interface WorldCallbacks {
  onProgress(fraction: number): void;
  onHud(state: HudState): void;
  onOpenBooking(): void;
  onOpenNote(): void;
  /** Escape was pressed: close whatever overlay is open. */
  onEscape(): void;
  /** The graphics context is gone for good: only a reload brings the room back. */
  onContextLost(): void;
}

export const LABELS: Record<InteractionId, string> = {
  switch: 'Light switch',
  button: 'The red button',
  ledger: 'Reservation ledger',
  phone: 'Telephone the front desk',
  gramophone: 'Gramophone',
  clock: 'Wind the clock',
  champagne: 'Pop the champagne',
  telescope: 'Look through the telescope',
  fireplace: 'Stoke the fire',
  note: 'A card for you',
  doors: 'Balcony doors',
};

const BASE_FOV = 68;
/** The north wall, the only one that stands between the guest and things to use. */
const WALL_Z = -4.1;
/** Seconds after midnight during which the balcony is still being recommended. */
const CALLOUT_SECONDS = 45;

/** Whether the north wall lets the eye through at this spot (arched door, curtained windows). */
function seeThrough(x: number, y: number) {
  if (Math.abs(x) < 1.2) return y < 2.1 + Math.sqrt(1.44 - x * x);
  const fromCentre = Math.abs(Math.abs(x) - 3.2);
  if (fromCentre >= 1 || y < 0.5 || y > 2.2 + Math.sqrt(1 - fromCentre * fromCentre)) return false;
  // the drapes are tied back at 1.28 and close in above and below
  const above = y > 1.28;
  const k = THREE.MathUtils.smoothstep(Math.pow(Math.min(1, above ? (y - 1.28) / 2.02 : (1.28 - y) / 1.27), above ? 0.75 : 0.6), 0, 1);
  return fromCentre < THREE.MathUtils.lerp(1.07, above ? 0.52 : 0.8, k);
}

export function newYearFromDate(now = new Date()) {
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
}

export class World {
  private renderer!: THREE.WebGLRenderer;
  private composer!: EffectComposer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 4000);
  private room!: Room;
  private exterior!: Exterior;
  private whale!: YearWhale;
  private party!: Celebration;
  private audio!: AudioEngine;
  private director!: Director;
  private controls!: Controls;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly scratch = new THREE.Vector3();
  private readonly abort = new AbortController();
  private markers: HTMLElement[] = [];
  private readonly markerPoints: THREE.Vector3[] = [];

  private readonly state: FrameState = {
    dt: 0, t: 0, lamps: 1, unwrap: 0, gravity: 0, flash: new THREE.Color(0, 0, 0),
    storySeconds: STORY_START, playerPosition: new THREE.Vector3(),
  };

  private running = false;
  private disposed = false;
  private entered = false;
  private paused = false;
  private lampsOn = true;
  private lampLevel = 1;
  private music = false;
  private muted = false;
  private doorsWanted = false;
  private doorsArmed = true;
  private telescope: { yaw: number; pitch: number; fov: number } | null = null;
  private hints = true;
  /** Hints retire by themselves after a few finds, unless the guest chose. */
  private hintsAuto = true;
  private callout: HudState['callout'] = null;
  /** This midnight's doors have been flung open / its guest has been outside. */
  private midnightSeen = false;
  private midnightAttended = false;
  private contextLost = false;
  private readonly found = new Set<InteractionId>();
  private notice: HudState['notice'] = null;
  private noticeTimer = 0;
  private hover: HudState['prompt'] = null;
  private mouse = { x: 0, y: 0, over: false, down: false, startX: 0, startY: 0, lastX: 0, lastY: 0, moved: 0 };
  private hudTimer = 0;
  private frameTime = 1 / 60;
  private qualityTimer = 0;
  private pixelRatio = 1;
  private maxPixelRatio = 1;
  private lastTime = 0;
  private readonly year = newYearFromDate();

  constructor(private container: HTMLElement, private markerLayer: HTMLElement, private callbacks: WorldCallbacks) {}

  async init() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false, powerPreference: 'high-performance', stencil: false, depth: false,
    });
    this.maxPixelRatio = this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
    this.renderer.domElement.setAttribute('aria-label', 'Suite 365, a 3D hotel room. Drag to look, W A S D to walk.');
    this.renderer.domElement.tabIndex = 0;
    this.container.appendChild(this.renderer.domElement);
    // Baked reflections and render targets do not survive a lost context, so
    // this is final: stop drawing and let the page offer a reload.
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.running = false;
      this.renderer.setAnimationLoop(null);
      this.controls?.releaseKeys();
      this.callbacks.onContextLost();
    }, { signal: this.abort.signal });

    const ctx: WorldContext = { renderer: this.renderer, scene: this.scene, camera: this.camera };
    this.callbacks.onProgress(0.05);
    this.exterior = createExterior(ctx, { year: this.year });
    this.scene.add(this.exterior.group);
    this.callbacks.onProgress(0.2);
    await nextFrame();
    if (this.disposed) return;
    const room = await createRoom(ctx, (p) => this.callbacks.onProgress(0.2 + p * 0.65));
    if (this.disposed) {
      room.dispose();
      return;
    }
    this.room = room;
    this.scene.add(this.room.group);
    this.whale = createYearWhale(ctx);
    this.party = createCelebration(ctx);
    this.scene.add(this.whale.group, this.party.group);
    this.audio = createAudio();
    this.audio.setSources(this.room.anchors);
    this.director = new Director(this.room, this.exterior, this.whale, this.party, this.audio, this.year);
    this.director.onNotice = (text) => this.say(text);
    this.director.indoorEye = () => (this.controls.position.z > WALL_Z ? this.controls.position : null);
    this.exterior.onLaunch((p) => this.audio.fireworkLaunch(p));
    this.exterior.onBurst((e) => this.audio.fireworkBurst(e.position, e.size, e.type));
    this.exterior.setFireworks(1);

    this.controls = new Controls();
    this.controls.colliders = this.room.colliders;
    this.controls.doorsOpen = () => (this.doorsWanted ? this.room.doorsOpenAmount() : 0);
    this.controls.onStep = () => {
      const { x, z } = this.controls.position;
      this.audio.footstep(z < -4.1 ? 'snow' : Math.abs(x) < 2.2 && Math.abs(z) < 1.8 ? 'rug' : 'wood');
    };

    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 4 });
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new EffectPass(
      this.camera,
      new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.0, luminanceSmoothing: 0.25, intensity: 0.85, radius: 0.72 }),
      new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
      new VignetteEffect({ darkness: 0.48, offset: 0.28 }),
    ));

    this.bindInput();
    this.resize();
    this.camera.position.copy(this.controls.position);
    this.director.begin(STORY_START);
    this.callbacks.onProgress(0.92);
    await nextFrame();
    if (this.disposed) return;
    this.renderer.compile(this.scene, this.camera);
    if (this.contextLost) return;
    this.running = true;
    this.lastTime = performance.now();
    this.renderer.setAnimationLoop((now) => this.frame(now));
    this.callbacks.onProgress(1);
  }

  /** Called from the "Enter" button, so audio may start. */
  enter(start = STORY_START) {
    if (!this.running || this.entered) return;
    this.entered = true;
    this.controls.enabled = true;
    this.director.begin(start);
    void this.audio.resume().then(() => {
      if (this.disposed) return;
      this.toggleMusic(true);
    });
    this.renderer.domElement.focus({ preventScroll: true });
    this.say('Happy almost New Year. Have a look around.');
  }

  setOverlayOpen(open: boolean) {
    this.paused = open;
    if (!this.controls) return;
    this.controls.enabled = this.entered && !open;
    this.controls.releaseKeys();
    this.mouse.down = false;
    if (!open) this.renderer.domElement.focus({ preventScroll: true });
  }

  /** Feedback in the room for things that happen in the ledger. */
  bookingEvent(event: string) {
    if (!this.running || event === 'error') return;
    this.audio.stamp();
    const p = this.room.anchors.ledger.clone();
    p.y += 0.2;
    this.party.sparkle(p, event === 'cancelled' ? 0x9fc4ff : 0xffd27a);
    if (event === 'booked' || event === 'confirmed') {
      this.audio.confetti();
      this.party.confetti(p, new THREE.Vector3(0.1, 1, -0.6).normalize());
    }
  }

  toggleLights() {
    this.lampsOn = !this.lampsOn;
    this.room.setLampSwitch(this.lampsOn);
    this.audio.click();
    this.found.add('switch');
  }

  toggleMute() {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
  }

  toggleMusic(on = !this.music) {
    this.music = on;
    this.audio.playGramophone(on);
    this.room.setRecordPlaying(on);
  }

  toggleHints() {
    this.hints = !this.hints;
    this.hintsAuto = false;
  }

  /** The ledger is on screen, however the guest got to it. */
  openedLedger() {
    this.found.add('ledger');
  }

  /** Stroll the guest out to the best spot for the sky. Any key or drag takes over again. */
  stepOut() {
    if (!this.entered || this.paused) return;
    this.exitTelescope();
    this.setDoors(true);
    this.controls.walkTo(0, -5.55, { yaw: 0, pitch: 0.17 });
    this.renderer.domElement.focus({ preventScroll: true });
  }

  private setDoors(open: boolean) {
    if (this.doorsWanted === open) return;
    this.doorsWanted = open;
    this.room.setDoorsOpen(open);
    this.audio.doors(open);
  }

  /** Standing where the leaves close. */
  private inDoorway() {
    const { x, z } = this.controls.position;
    return Math.abs(x) < 1.3 && z > -4.45 && z < -3.75;
  }

  private say(text: string) {
    this.notice = { id: (this.notice?.id ?? 0) + 1, text };
    this.noticeTimer = 5;
  }

  act(id: InteractionId) {
    if (!this.entered) return;
    // the balcony counts when the guest is out there, not when the handle is tried
    if (id !== 'doors') this.found.add(id);
    const a = this.room.anchors;
    switch (id) {
      case 'switch':
        this.toggleLights();
        break;
      case 'button':
        if (!this.director.pressButton()) this.say('Patience. He is already on his way.');
        break;
      case 'ledger':
      case 'phone':
        this.audio.click();
        this.callbacks.onOpenBooking();
        break;
      case 'gramophone':
        this.audio.click();
        this.toggleMusic();
        break;
      case 'clock':
        this.director.windClock();
        break;
      case 'champagne':
        this.room.popCork();
        this.audio.cork(a.champagne);
        this.party.sparkle(a.champagne.clone().add(new THREE.Vector3(0, 0.45, 0)), 0xfff0c0);
        break;
      case 'telescope':
        this.enterTelescope();
        break;
      case 'fireplace':
        this.room.pokeFire();
        this.audio.poke();
        break;
      case 'note':
        this.audio.click();
        this.callbacks.onOpenNote();
        break;
      case 'doors':
        if (this.doorsWanted && this.inDoorway()) {
          this.say('Step clear of the doors, and they will close.');
          break;
        }
        this.doorsArmed = false;
        this.setDoors(!this.doorsWanted);
        break;
    }
  }

  private enterTelescope() {
    if (this.telescope) return;
    const target = (this.exterior as Exterior & { clockTowerPosition?: THREE.Vector3 }).clockTowerPosition;
    this.telescope = { yaw: this.controls.yaw, pitch: this.controls.pitch, fov: BASE_FOV };
    this.controls.releaseKeys();
    this.controls.enabled = false;
    const eye = this.room.anchors.telescope;
    const t = target ?? new THREE.Vector3(-60, -10, -220);
    this.controls.yaw = Math.atan2(-(t.x - eye.x), -(t.z - eye.z));
    this.controls.pitch = Math.atan2(t.y - eye.y, Math.hypot(t.x - eye.x, t.z - eye.z));
    this.audio.click();
  }

  exitTelescope() {
    if (!this.telescope) return;
    this.controls.yaw = this.telescope.yaw;
    this.controls.pitch = this.telescope.pitch;
    this.telescope = null;
    this.controls.enabled = this.entered && !this.paused;
  }

  private pick(x: number, y: number): InteractionId | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set((x / rect.width) * 2 - 1, -(y / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.raycaster.far = 6.5;
    let best: InteractionId | null = null;
    let bestDistance = Infinity;
    for (const item of this.room.interactives) {
      const hit = this.raycaster.intersectObject(item.object, true)[0];
      // a leaf that has slid into the wall can only be caught by the doorway and its frame
      if (item.id === 'doors' && hit && Math.abs(hit.point.x) > 1.32 && this.state.unwrap < 0.3) continue;
      if (hit && hit.distance < bestDistance && !this.behindWall(hit.point)) {
        best = item.id;
        bestDistance = hit.distance;
      }
    }
    return best;
  }

  /** True when the north wall hides a point from the guest. */
  private behindWall(point: THREE.Vector3) {
    // once the room has come apart there is no wall left to hide behind
    if (this.state.unwrap > 0.3) return false;
    const eye = this.camera.position;
    const a = eye.z - WALL_Z, b = point.z - WALL_Z;
    if (a * b >= 0) return false;
    const k = a / (a - b);
    return !seeThrough(eye.x + (point.x - eye.x) * k, eye.y + (point.y - eye.y) * k);
  }

  private click(x: number, y: number) {
    if (this.telescope) {
      this.exitTelescope();
      return;
    }
    const id = this.pick(x, y);
    if (id) {
      this.act(id);
      return;
    }
    this.raycaster.far = Infinity;
    const hit = this.raycaster.ray.intersectPlane(this.floor, this.scratch);
    if (!hit || hit.distanceTo(this.camera.position) >= 14) return;
    if (this.behindWall(hit)) {
      // a click on the wall walks up to it, not round to the far side
      const eye = this.camera.position;
      const k = (eye.z - WALL_Z) / (eye.z - hit.z);
      this.controls.walkTo(eye.x + (hit.x - eye.x) * k, eye.z > WALL_Z ? -3.74 : -4.46);
    } else this.controls.walkTo(hit.x, hit.z);
  }

  private bindInput() {
    const signal = this.abort.signal;
    const el = this.renderer.domElement;
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.button > 2) return;
      el.focus({ preventScroll: true });
      el.setPointerCapture(e.pointerId);
      const p = local(e);
      Object.assign(this.mouse, { down: true, x: p.x, y: p.y, startX: p.x, startY: p.y, lastX: p.x, lastY: p.y, moved: 0 });
    }, { signal });
    el.addEventListener('pointermove', (e) => {
      const p = local(e);
      this.mouse.x = p.x;
      this.mouse.y = p.y;
      this.mouse.over = true;
      if (!this.mouse.down || !this.entered || this.paused) return;
      const dx = p.x - this.mouse.lastX;
      const dy = p.y - this.mouse.lastY;
      this.mouse.lastX = p.x;
      this.mouse.lastY = p.y;
      this.mouse.moved += Math.abs(dx) + Math.abs(dy);
      if (this.mouse.moved > 5) {
        const k = (this.telescope ? 0.12 : 1) * (2.6 / Math.max(600, el.clientHeight)) * 1.1;
        this.controls.look(dx * k, dy * k);
      }
    }, { signal });
    el.addEventListener('pointerup', (e) => {
      if (!this.mouse.down) return;
      this.mouse.down = false;
      const p = local(e);
      if (this.mouse.moved <= 6 && e.button === 0 && this.entered && !this.paused) this.click(p.x, p.y);
    }, { signal });
    el.addEventListener('pointercancel', () => (this.mouse.down = false), { signal });
    el.addEventListener('pointerleave', () => (this.mouse.over = false), { signal });
    el.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') {
        this.exitTelescope();
        this.callbacks.onEscape();
        return;
      }
      if (!this.entered || this.paused || e.repeat || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyE' || (e.code === 'Space' && !(e.target instanceof HTMLButtonElement))) {
        e.preventDefault();
        if (this.telescope) this.exitTelescope();
        else {
          const id = this.pick(el.clientWidth / 2, el.clientHeight / 2);
          if (id) this.act(id);
        }
      } else if (e.code === 'KeyL') this.toggleLights();
      else if (e.code === 'KeyB') this.callbacks.onOpenBooking();
      else if (e.code === 'KeyM') this.toggleMute();
      else if (e.code === 'KeyH') this.toggleHints();
    }, { signal });
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(this.container);
    signal.addEventListener('abort', () => observer.disconnect());
  }

  private resize() {
    if (!this.composer) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(w, h, false);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Trade resolution for frame rate on slower machines. */
  private adaptQuality(dt: number) {
    if (document.hidden) return;
    this.frameTime += (dt - this.frameTime) * 0.05;
    this.qualityTimer += dt;
    if (this.qualityTimer < 2.5) return;
    let next = this.pixelRatio;
    if (this.frameTime > 1 / 48) next = Math.max(0.65, this.pixelRatio - 0.2);
    else if (this.frameTime < 1 / 57) next = Math.min(this.maxPixelRatio, this.pixelRatio + 0.1);
    this.qualityTimer = 0;
    if (Math.abs(next - this.pixelRatio) > 0.01) {
      this.pixelRatio = next;
      this.resize();
    }
  }

  private frame(now: number) {
    const raw = Math.max(0, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const dt = Math.min(raw, 0.05);
    const s = this.state;
    s.dt = dt;
    s.t += dt;
    this.adaptQuality(Math.min(raw, 0.25));

    if (this.entered) this.director.update(Math.min(raw, 0.5));
    else this.director.update(0);

    this.lampLevel += ((this.lampsOn ? 1 : 0) - this.lampLevel) * (1 - Math.exp(-dt * 9));
    s.lamps = this.lampLevel * (1 - this.director.dim * 0.93);
    s.unwrap = this.director.unwrap;
    s.gravity = this.director.gravity;
    s.storySeconds = this.director.storySeconds;

    this.controls.update(dt, this.camera);
    const player = this.controls.position;
    s.playerPosition.copy(player);

    // Balcony doors slide open as you walk up to them. Walking into shut doors
    // opens them too.
    const toDoor = Math.hypot(player.x, player.z - WALL_Z);
    const approaching = player.z > WALL_Z ? Math.abs(player.x) < 1.5 && player.z < -2.5 : toDoor < 1.7;
    const push = this.controls.pushingDoor;
    if (this.entered && !this.doorsWanted && (push || (this.doorsArmed && approaching && !this.director.surpriseActive))) {
      this.doorsArmed = false;
      this.setDoors(true);
    }
    if (toDoor > 3.1) this.doorsArmed = true;
    if (this.entered) this.midnight(player);
    if (this.entered && player.z < -4.5) this.found.add('doors');

    if (this.director.surpriseActive && this.whale.flying && this.controls.idleLook > 2 && !this.paused && !this.telescope) {
      // stay level while he is still below the building, so the room stays in view
      this.controls.gazeAt(this.whale.position, dt, 1, -0.06);
      this.camera.rotation.set(this.controls.pitch, this.controls.yaw, 0, 'YXZ');
    }

    let fov = BASE_FOV + s.unwrap * 9;
    if (this.telescope) {
      this.camera.rotation.set(this.controls.pitch, this.controls.yaw, 0, 'YXZ');
      // Look from just past the lens, so the tube and railing are behind us.
      this.camera.getWorldDirection(this.scratch);
      this.camera.position.copy(this.room.anchors.telescope).addScaledVector(this.scratch, 1.3);
      this.camera.position.y = Math.max(this.camera.position.y, 1.6);
      fov = 17;
    }
    // A small shudder while the room comes apart.
    const shudder = Math.max(0, Math.sin(Math.min(1, s.unwrap) * Math.PI)) * (this.director.surpriseActive ? 0.006 : 0);
    if (shudder > 0.0001) {
      this.camera.position.x += Math.sin(s.t * 61) * shudder;
      this.camera.position.y += Math.sin(s.t * 47) * shudder;
    }
    const nextFov = this.camera.fov + (fov - this.camera.fov) * (1 - Math.exp(-dt * 7));
    if (Math.abs(nextFov - this.camera.fov) > 0.001) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    this.exterior.update(s);
    s.flash.copy(this.exterior.flash);
    this.room.update(s);
    this.whale.update(s);
    this.party.update(s);

    const outside = THREE.MathUtils.smoothstep(-player.z, 3.7, 4.8);
    this.audio.update(this.camera, { dt, outside, doors: this.room.doorsOpenAmount(), unwrap: s.unwrap });

    this.composer.render(dt);
    this.updateMarkers();

    this.hudTimer -= dt;
    this.noticeTimer -= dt;
    if (this.noticeTimer < 0) this.notice = null;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      this.emitHud();
    }
  }

  /** The finale must not be missed: slide the doors open and say where to stand. */
  private midnight(player: THREE.Vector3) {
    const party = this.director.partySeconds;
    const phase = this.director.countdown !== null ? 'countdown'
      : party !== null && party < CALLOUT_SECONDS ? 'midnight' : null;
    if (!phase) {
      this.midnightSeen = this.midnightAttended = false;
      this.callout = null;
      return;
    }
    if (!this.midnightSeen) {
      this.midnightSeen = true;
      this.doorsArmed = false;
      this.setDoors(true);
    }
    const outside = player.z < -4.3;
    if (outside) this.midnightAttended = true;
    this.callout = this.midnightAttended || outside || this.director.surpriseActive ? null : phase;
  }

  private updateMarkers() {
    if (this.hintsAuto && this.hints && this.found.size >= 3) this.hints = false;
    const items = this.room.interactives;
    if (!this.markers.length && items.length) {
      const box = new THREE.Box3();
      this.scene.updateMatrixWorld();
      for (const item of items) {
        box.setFromObject(item.object);
        const p = box.isEmpty() ? item.object.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
        p.y = box.isEmpty() ? p.y : box.max.y + 0.1;
        this.markerPoints.push(p);
        const el = document.createElement('span');
        el.className = 'marker';
        el.dataset.id = item.id;
        this.markerLayer.appendChild(el);
        this.markers.push(el);
      }
    }
    // no stars over the sky's own show
    const party = this.director.partySeconds;
    const finale = this.director.countdown !== null || (party !== null && party < CALLOUT_SECONDS);
    const show = this.entered && this.hints && !finale && !this.telescope && !this.paused && !this.director.surpriseActive;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    for (let i = 0; i < this.markers.length; i++) {
      const el = this.markers[i];
      const point = this.markerPoints[i];
      let visible = show && !this.found.has(items[i].id) && point.distanceTo(this.camera.position) < 8.5 && !this.behindWall(point);
      if (visible) {
        this.scratch.copy(point).project(this.camera);
        visible = this.scratch.z < 1 && Math.abs(this.scratch.x) < 0.96 && Math.abs(this.scratch.y) < 0.92;
        if (visible) {
          el.style.transform = `translate(${((this.scratch.x + 1) / 2) * w}px, ${((1 - this.scratch.y) / 2) * h}px)`;
        }
      }
      el.classList.toggle('on', visible);
    }
  }

  private emitHud() {
    let prompt: HudState['prompt'] = null;
    if (this.entered && !this.paused && !this.telescope && !this.mouse.down) {
      const w = this.renderer.domElement.clientWidth;
      const h = this.renderer.domElement.clientHeight;
      let id = this.mouse.over ? this.pick(this.mouse.x, this.mouse.y) : null;
      const atPointer = id !== null;
      id ??= this.pick(w / 2, h / 2);
      if (id) prompt = { text: LABELS[id], x: atPointer ? this.mouse.x : w / 2, y: atPointer ? this.mouse.y : h / 2 };
      this.renderer.domElement.style.cursor = atPointer ? 'pointer' : 'grab';
    }
    this.hover = prompt;
    this.callbacks.onHud({
      year: this.year,
      storySeconds: this.director.storySeconds,
      countdown: this.director.countdown,
      banner: this.director.banner,
      lampsOn: this.lampsOn,
      muted: this.muted,
      music: this.music,
      surprise: this.director.surpriseActive,
      telescope: this.telescope !== null,
      onBalcony: this.controls.position.z < -4.2,
      prompt: this.hover,
      hints: this.hints,
      found: [...this.found],
      notice: this.notice,
      callout: this.telescope || this.paused ? null : this.callout,
      help: this.entered && !this.controls.hasWalked && !this.telescope && !this.paused,
    });
  }

  /** Used by automated tests (?debug). */
  debug() {
    return {
      world: this, director: this.director, controls: this.controls, room: this.room, exterior: this.exterior,
      whale: this.whale, camera: this.camera, renderer: this.renderer, scene: this.scene, state: this.state,
    };
  }

  dispose() {
    this.disposed = true;
    this.running = false;
    this.abort.abort();
    this.renderer?.setAnimationLoop(null);
    this.controls?.dispose();
    this.audio?.dispose();
    this.room?.dispose();
    this.exterior?.dispose();
    this.whale?.dispose();
    this.party?.dispose();
    this.composer?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
    this.markers.forEach((m) => m.remove());
  }
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
