import * as THREE from "three";
import { SuiteAudioEngine } from "./audio";
import { buildSuite57Room, type InteractiveMeta, type RoomRig } from "./buildRoom";
import { buildNewYearsSkyline, type SkylineRig } from "./buildSkyline";
import { CelebrationEffectsSystem } from "./fireworks";
import { createSuiteTextures, type SuiteTextures } from "./textures";
import type {
  HoveredTarget,
  RoomEngineCallbacks,
  RoomUiState,
  ViewpointId,
} from "./types";

interface ViewpointPreset {
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
  openDoors?: boolean;
}

const VIEWPOINTS: Record<ViewpointId, ViewpointPreset> = {
  lounge: {
    pos: new THREE.Vector3(0.35, 1.62, 2.55),
    yaw: 0.04,
    pitch: -0.04,
  },
  window: {
    pos: new THREE.Vector3(-0.25, 1.62, -1.95),
    yaw: 0.02,
    pitch: 0.08,
  },
  balcony: {
    pos: new THREE.Vector3(-0.35, 1.58, -4.55),
    yaw: -0.14,
    pitch: -0.02,
    openDoors: true,
  },
  redButton: {
    pos: new THREE.Vector3(0.84, 1.54, -1.06),
    yaw: -0.55,
    pitch: -0.34,
  },
  bed: {
    pos: new THREE.Vector3(0.95, 1.62, 0.85),
    yaw: -1.55,
    pitch: -0.12,
  },
  concierge: {
    pos: new THREE.Vector3(-1.85, 1.56, 1.55),
    yaw: 1.12,
    pitch: -0.12,
  },
};

export class RoomEngine {
  private container: HTMLElement;
  private callbacks: RoomEngineCallbacks;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: SuiteTextures;
  private skyline: SkylineRig;
  private room: RoomRig;
  private effects: CelebrationEffectsSystem;
  private audio: SuiteAudioEngine;

  // Player / Camera state
  private pos = new THREE.Vector3(0.35, 1.62, 2.55);
  private yaw = 0.04;
  private pitch = -0.04;
  private targetFov = 58;
  private keys = new Set<string>();
  private walkBobPhase = 0;

  // Guided camera glide state
  private glide: {
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startYaw: number;
    endYaw: number;
    startPitch: number;
    endPitch: number;
    elapsed: number;
    duration: number;
  } | null = null;

  // Telescope saved state
  private savedBeforeTelescope: {
    pos: THREE.Vector3;
    yaw: number;
    pitch: number;
  } | null = null;

  // Pointer drag + raycast state
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2(-10, -10);
  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private dragDistance = 0;

  // Interactive suite state
  private lightsOn = true;
  private doorsOpen = false;
  private musicPlaying = true;
  private audioMuted = false;
  private telescopeActive = false;
  private activeViewpoint: ViewpointId | null = "lounge";
  private hovered: HoveredTarget | null = null;

  // Red Button Midnight Finale state (always repeatable!)
  private midnightActive = false;
  private midnightCount = 0;
  private midnightShimmer = 0;
  private redButtonDepressed = 0;
  private corkPopProgress = 0;
  private finaleTimers: number[] = [];

  // Live NYE Countdown Clock ("shortly before midnight")
  private clockSeconds = 42; // 23:59:42 .. 23:59:58 loop until Red Button triggers midnight
  private clockAccum = 0;
  private clockDisplay = "23:59:42";

  // Animation loop
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsed = 0;
  private disposed = false;
  private lastOnBalcony = false;

  constructor(container: HTMLElement, callbacks: RoomEngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x060a14);
    this.scene.fog = new THREE.FogExp2(0x090f1f, 0.0055);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(58, width / height, 0.08, 320);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(this.renderer.domElement);

    this.audio = new SuiteAudioEngine();
    this.textures = createSuiteTextures();
    this.skyline = buildNewYearsSkyline(this.scene, this.textures);
    this.room = buildSuite57Room(this.scene, this.textures);
    this.effects = new CelebrationEffectsSystem(this.scene, {
      onLaunchSound: (intensity) => this.audio.playFireworkLaunch(intensity),
      onBurstSound: (intensity) => this.audio.playFireworkBurst(intensity),
    });

    this.textures.updateClockCanvas(this.clockDisplay, false);
    this.applyCameraTransform();
    this.bindEvents();
    this.emitState();

    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener("pointerdown", this.handlePointerDown);
    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerup", this.handlePointerUp);
    dom.addEventListener("wheel", this.handleWheel, { passive: false });
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("resize", this.handleResize);
  }

  private unbindEvents(): void {
    const dom = this.renderer.domElement;
    dom.removeEventListener("pointerdown", this.handlePointerDown);
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.handlePointerUp);
    dom.removeEventListener("wheel", this.handleWheel);
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("resize", this.handleResize);
  }

  private isTypingInInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      target.isContentEditable
    );
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.audio.unlock();
    this.isDragging = true;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.dragDistance = 0;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    if (this.isDragging) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.dragDistance += Math.hypot(dx, dy);

      if (this.dragDistance > 3) {
        this.glide = null;
        this.activeViewpoint = null;
        const sensitivity = this.telescopeActive ? 0.0011 : 0.0034;
        this.yaw += dx * sensitivity;
        this.pitch = THREE.MathUtils.clamp(
          this.pitch + dy * sensitivity,
          -0.95,
          1.15
        );
      }
      return;
    }

    // Hover raycast only when pointer is over the canvas
    if (
      e.target === this.renderer.domElement &&
      !this.telescopeActive
    ) {
      this.updateHover();
    } else if (this.hovered) {
      this.hovered = null;
      this.renderer.domElement.style.cursor = "grab";
      this.emitState();
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    this.isDragging = false;

    const totalMoved = Math.hypot(
      e.clientX - this.dragStartX,
      e.clientY - this.dragStartY
    );
    if (totalMoved < 7 && e.target === this.renderer.domElement) {
      if (this.telescopeActive) {
        this.exitTelescope();
        return;
      }
      this.handleCanvasClick();
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.telescopeActive) return;
    e.preventDefault();
    this.targetFov = THREE.MathUtils.clamp(
      this.targetFov + e.deltaY * 0.025,
      36,
      70
    );
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.isTypingInInput(e.target)) return;
    this.audio.unlock();

    const code = e.code;
    if (code === "Escape" && this.telescopeActive) {
      this.exitTelescope();
      return;
    }
    if (code === "KeyL" && !e.repeat) {
      this.toggleLights();
      return;
    }

    if (
      code === "KeyW" ||
      code === "KeyA" ||
      code === "KeyS" ||
      code === "KeyD" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight"
    ) {
      if (this.telescopeActive) {
        this.exitTelescope();
      }
      this.keys.add(code);
      this.glide = null;
      this.activeViewpoint = null;
      if (this.hovered) {
        this.hovered = null;
        this.renderer.domElement.style.cursor = "grab";
        this.emitState();
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleResize = (): void => {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private pickInteractive(): InteractiveMeta | null {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(
      this.room.interactiveRoots,
      true
    );
    for (const hit of hits) {
      if (hit.distance > 11) continue;
      const meta = hit.object.userData?.interactive as
        | InteractiveMeta
        | undefined;
      if (meta) return meta;
    }
    return null;
  }

  private updateHover(): void {
    const meta = this.pickInteractive();
    const changed =
      (meta?.kind ?? null) !== (this.hovered?.kind ?? null);

    if (meta) {
      this.hovered = { kind: meta.kind, label: meta.label, hint: meta.hint };
      this.renderer.domElement.style.cursor = "pointer";
    } else {
      this.hovered = null;
      this.renderer.domElement.style.cursor = this.isDragging
        ? "grabbing"
        : "grab";
    }
    if (changed) {
      this.emitState();
    }
  }

  private handleCanvasClick(): void {
    const meta = this.pickInteractive();
    if (!meta) return;

    switch (meta.kind) {
      case "lightSwitch":
        this.toggleLights();
        break;
      case "balconyDoors":
        this.toggleDoors();
        break;
      case "redButton":
        this.pressRedButton();
        break;
      case "concierge":
        this.callbacks.onOpenBooking();
        break;
      case "turntable":
        this.toggleMusic();
        break;
      case "telescope":
        this.enterTelescope();
        break;
      case "champagne":
        this.popChampagne();
        break;
      default: {
        const _never: never = meta.kind;
        void _never;
      }
    }
  }

  // --- Public Controls exposed to React HUD ---

  public toggleLights(): void {
    this.lightsOn = !this.lightsOn;
    this.audio.playLightSwitch(this.lightsOn);
    this.emitState();
  }

  public toggleDoors(): void {
    this.doorsOpen = !this.doorsOpen;
    this.audio.playDoorToggle(this.doorsOpen);
    this.emitState();
  }

  public toggleMusic(): void {
    this.musicPlaying = !this.musicPlaying;
    this.audio.setMusicPlaying(this.musicPlaying);
    this.emitState();
  }

  public toggleAudioMute(): void {
    this.audioMuted = !this.audioMuted;
    this.audio.setMuted(this.audioMuted);
    this.emitState();
  }

  public popChampagne(): void {
    this.corkPopProgress = 0.001;
    this.audio.playChampagnePop();
    this.effects.triggerChampagneSpray(this.room.champagneNozzlePos);
  }

  public enterTelescope(): void {
    if (this.telescopeActive) return;
    this.savedBeforeTelescope = {
      pos: this.pos.clone(),
      yaw: this.yaw,
      pitch: this.pitch,
    };
    this.telescopeActive = true;
    this.hovered = null;
    this.glide = null;
    this.pos.set(-2.95, 1.54, -2.95);
    this.yaw = -0.015;
    this.pitch = 0.13; // Aimed right at the grand illuminated harbor clocktower face!
    this.targetFov = 17;
    this.emitState();
  }

  public exitTelescope(): void {
    if (!this.telescopeActive) return;
    this.telescopeActive = false;
    this.targetFov = 58;
    if (this.savedBeforeTelescope) {
      this.pos.copy(this.savedBeforeTelescope.pos);
      this.yaw = this.savedBeforeTelescope.yaw;
      this.pitch = this.savedBeforeTelescope.pitch;
      this.savedBeforeTelescope = null;
    }
    this.emitState();
  }

  public goToViewpoint(id: ViewpointId): void {
    this.audio.unlock();
    this.hovered = null;
    this.renderer.domElement.style.cursor = "grab";
    if (this.telescopeActive) {
      this.telescopeActive = false;
      this.targetFov = 58;
    }
    const preset = VIEWPOINTS[id];
    if (preset.openDoors && !this.doorsOpen) {
      this.doorsOpen = true;
      this.audio.playDoorToggle(true);
    }

    // Shortest angular path for smooth yaw transition
    let deltaYaw = preset.yaw - this.yaw;
    while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
    while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;

    this.glide = {
      startPos: this.pos.clone(),
      endPos: preset.pos.clone(),
      startYaw: this.yaw,
      endYaw: this.yaw + deltaYaw,
      startPitch: this.pitch,
      endPitch: preset.pitch,
      elapsed: 0,
      duration: 0.9,
    };
    this.activeViewpoint = id;
    this.emitState();
  }

  /**
   * The Red Button Surprise: Choreographed New Year's Eve Midnight Extravaganza!
   * Always cleanly repeatable — cancels prior finale timers and fires a fresh show.
   */
  public pressRedButton(): void {
    this.audio.unlock();
    this.clearFinaleTimers();

    this.redButtonDepressed = 1.0;
    this.midnightActive = true;
    this.midnightCount += 1;
    this.audio.playRedButtonPress();

    // Open the French balcony doors so the celebration fills the entire suite
    if (!this.doorsOpen) {
      this.doorsOpen = true;
      this.audio.playDoorToggle(true);
    }

    // Schedule countdown: 23:59:57 -> 58 -> 59 -> 00:00:00 MIDNIGHT!
    const schedule = (ms: number, fn: () => void) => {
      const id = window.setTimeout(() => {
        if (!this.disposed) fn();
      }, ms);
      this.finaleTimers.push(id);
    };

    const setClock = (text: string, isMid: boolean) => {
      this.clockDisplay = text;
      this.textures.updateClockCanvas(text, isMid);
      this.emitState();
    };

    setClock("23:59:57", false);
    this.audio.playCountdownChime(false);

    schedule(360, () => {
      this.redButtonDepressed = 0;
    });

    schedule(850, () => {
      setClock("23:59:58", false);
      this.audio.playCountdownChime(false);
    });

    schedule(1700, () => {
      setClock("23:59:59", false);
      this.audio.playCountdownChime(false);
    });

    // MIDNIGHT STRIKES!
    schedule(2550, () => {
      setClock("00:00:00", true);
      this.midnightShimmer = 1.0;
      this.audio.playCountdownChime(true);
      this.audio.playMidnightFanfare();
      this.popChampagne();
      this.effects.triggerRoomConfetti();

      // Opening golden & ruby volley right over the balcony!
      this.effects.launchShell({
        x: -7,
        z: -24,
        targetY: 13,
        scale: 1.2,
        pattern: "willow",
        paletteIndex: 0,
      });
      this.effects.launchShell({
        x: 8,
        z: -25,
        targetY: 14,
        scale: 1.15,
        pattern: "chrysanthemum",
        paletteIndex: 1,
      });
      this.effects.launchShell({
        x: 0,
        z: -28,
        targetY: 17,
        scale: 1.3,
        pattern: "ring",
        paletteIndex: 2,
      });
    });

    // Choreographed mid-show volleys
    const volleySchedule: Array<{
      delay: number;
      x: number;
      z: number;
      y: number;
      scale: number;
      pattern: "willow" | "chrysanthemum" | "ring" | "palm";
      palette: number;
    }> = [
      { delay: 3350, x: -13, z: -29, y: 15, scale: 1.1, pattern: "palm", palette: 3 },
      { delay: 3750, x: 12, z: -26, y: 14, scale: 1.15, pattern: "willow", palette: 4 },
      { delay: 4300, x: -3, z: -23, y: 16, scale: 1.25, pattern: "chrysanthemum", palette: 0 },
      { delay: 4850, x: 6, z: -30, y: 18, scale: 1.2, pattern: "ring", palette: 5 },
      { delay: 5400, x: -10, z: -26, y: 13, scale: 1.15, pattern: "willow", palette: 1 },
      { delay: 6050, x: 14, z: -32, y: 16, scale: 1.2, pattern: "palm", palette: 2 },
      // Grand Finale Salvo!
      { delay: 6750, x: -9, z: -25, y: 15, scale: 1.3, pattern: "willow", palette: 0 },
      { delay: 6900, x: 9, z: -25, y: 15, scale: 1.3, pattern: "willow", palette: 0 },
      { delay: 7100, x: 0, z: -22, y: 18, scale: 1.45, pattern: "chrysanthemum", palette: 1 },
      { delay: 7300, x: -4, z: -28, y: 19, scale: 1.3, pattern: "ring", palette: 2 },
      { delay: 7450, x: 5, z: -27, y: 17, scale: 1.25, pattern: "palm", palette: 4 },
    ];

    for (const v of volleySchedule) {
      schedule(v.delay, () => {
        this.effects.launchShell({
          x: v.x,
          z: v.z,
          targetY: v.y,
          scale: v.scale,
          pattern: v.pattern,
          paletteIndex: v.palette,
        });
      });
    }

    // Smoothly conclude & reset back to "shortly before midnight", ready to press again!
    schedule(10600, () => {
      this.midnightActive = false;
      this.clockSeconds = 47;
      this.clockAccum = 0;
      setClock("23:59:47", false);
    });

    this.emitState();
  }

  private clearFinaleTimers(): void {
    for (const id of this.finaleTimers) {
      clearTimeout(id);
    }
    this.finaleTimers = [];
  }

  private resolvePositionWithCollisions(
    nextX: number,
    nextZ: number
  ): { x: number; z: number } {
    const r = 0.28;
    let x = nextX;
    let z = nextZ;

    // Auto-open the balcony French doors as the guest walks right up to the threshold
    if (
      !this.doorsOpen &&
      Math.abs(x) < 1.05 &&
      z < -2.75 &&
      z > -4.35
    ) {
      this.doorsOpen = true;
      this.audio.playDoorToggle(true);
      this.emitState();
    }

    // Outer room + balcony envelope
    const inDoorCorridor = this.doorsOpen && Math.abs(x) < 0.86;
    if (this.pos.z >= -3.6) {
      // Currently inside the room
      x = THREE.MathUtils.clamp(x, -4.18, 4.18);
      z = Math.min(z, 3.76);
      if (!inDoorCorridor) {
        z = Math.max(z, -3.26);
      } else {
        z = Math.max(z, -5.88);
      }
    } else {
      // Currently outside on the balcony
      x = THREE.MathUtils.clamp(x, -3.96, 3.96);
      z = Math.max(z, -5.88);
      if (!inDoorCorridor) {
        z = Math.min(z, -3.94);
      } else {
        z = Math.min(z, 3.76);
      }
    }

    // Prevent clipping through the North piers when crossing threshold
    if (z < -3.26 && z > -3.94 && Math.abs(x) > 0.86) {
      x = Math.sign(x) * 0.86;
    }

    // Push smoothly out of furniture obstacle AABBs
    for (const box of this.room.obstacles) {
      const closestX = THREE.MathUtils.clamp(x, box.minX, box.maxX);
      const closestZ = THREE.MathUtils.clamp(z, box.minZ, box.maxZ);
      const dx = x - closestX;
      const dz = z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < r * r) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = r - dist;
          x += (dx / dist) * push;
          z += (dz / dist) * push;
        } else {
          // Inside box: push along shallowest axis
          const dLeft = Math.abs(x - box.minX);
          const dRight = Math.abs(box.maxX - x);
          const dTop = Math.abs(z - box.minZ);
          const dBot = Math.abs(box.maxZ - z);
          const minD = Math.min(dLeft, dRight, dTop, dBot);
          if (minD === dLeft) x = box.minX - r;
          else if (minD === dRight) x = box.maxX + r;
          else if (minD === dTop) z = box.minZ - r;
          else z = box.maxZ + r;
        }
      }
    }

    return { x, z };
  }

  private updateMovement(dt: number): void {
    // Handle smooth guided viewpoint camera glide
    if (this.glide) {
      this.glide.elapsed += dt;
      const rawT = Math.min(1, this.glide.elapsed / this.glide.duration);
      // Cubic ease-in-out
      const t =
        rawT < 0.5
          ? 4 * rawT * rawT * rawT
          : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
      this.pos.lerpVectors(this.glide.startPos, this.glide.endPos, t);
      this.yaw = THREE.MathUtils.lerp(this.glide.startYaw, this.glide.endYaw, t);
      this.pitch = THREE.MathUtils.lerp(
        this.glide.startPitch,
        this.glide.endPitch,
        t
      );
      if (rawT >= 1) {
        this.glide = null;
      }
      return;
    }

    if (this.telescopeActive) return;

    // First-person WASD / Arrow walking
    let forward = 0;
    let strafe = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) forward += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) forward -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) strafe += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) strafe -= 1;

    if (forward !== 0 || strafe !== 0) {
      const len = Math.hypot(forward, strafe);
      forward /= len;
      strafe /= len;

      const speed = 2.65;
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      // Camera looks along (-sinY, 0, -cosY), right vector is (cosY, 0, -sinY)
      const moveX = (-sinY * forward + cosY * strafe) * speed * dt;
      const moveZ = (-cosY * forward - sinY * strafe) * speed * dt;

      const resolved = this.resolvePositionWithCollisions(
        this.pos.x + moveX,
        this.pos.z + moveZ
      );
      this.pos.x = resolved.x;
      this.pos.z = resolved.z;
      this.walkBobPhase += dt * 8.5;
    }

    // Subtle elevation step-down onto the stone balcony + gentle walk head-bob
    const baseEyeY = this.pos.z < -3.6 ? 1.58 : 1.62;
    const bob =
      forward !== 0 || strafe !== 0
        ? Math.sin(this.walkBobPhase) * 0.018
        : 0;
    this.pos.y += (baseEyeY + bob - this.pos.y) * Math.min(1, dt * 10);
  }

  private applyCameraTransform(): void {
    this.camera.position.copy(this.pos);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
  }

  private emitState(): void {
    this.callbacks.onStateChange({
      lightsOn: this.lightsOn,
      doorsOpen: this.doorsOpen,
      onBalcony: this.pos.z < -3.65,
      musicPlaying: this.musicPlaying,
      audioMuted: this.audioMuted,
      telescopeActive: this.telescopeActive,
      midnightActive: this.midnightActive,
      midnightCount: this.midnightCount,
      clockDisplay: this.clockDisplay,
      activeViewpoint: this.activeViewpoint,
      hovered: this.hovered,
    });
  }

  private loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.elapsed += dt;

    this.updateMovement(dt);

    // Smooth FOV zoom (normal scroll or telescope telephoto)
    if (Math.abs(this.camera.fov - this.targetFov) > 0.05) {
      this.camera.fov +=
        (this.targetFov - this.camera.fov) * Math.min(1, dt * 7);
      this.camera.updateProjectionMatrix();
    }

    this.applyCameraTransform();

    // Update indoor/outdoor audio spatialization & balcony badge
    const onBalcony = this.pos.z < -3.65;
    const outdoorBlend = THREE.MathUtils.clamp(
      (-this.pos.z - 3.1) / 1.4,
      0,
      1
    );
    this.audio.setOutdoorBlend(
      this.doorsOpen ? Math.max(0.28, outdoorBlend) : outdoorBlend * 0.1
    );
    if (onBalcony !== this.lastOnBalcony) {
      this.lastOnBalcony = onBalcony;
      this.emitState();
    }

    // Live NYE clock ticking shortly before midnight when not in finale
    if (!this.midnightActive) {
      this.clockAccum += dt;
      if (this.clockAccum >= 1.0) {
        this.clockAccum -= 1.0;
        this.clockSeconds += 1;
        if (this.clockSeconds > 58) {
          this.clockSeconds = 42;
        }
        const text = `23:59:${String(this.clockSeconds).padStart(2, "0")}`;
        this.clockDisplay = text;
        this.textures.updateClockCanvas(text, false);
        this.emitState();
      }
    }

    // Animate champagne cork flight & midnight shimmer decay
    if (this.corkPopProgress > 0) {
      this.corkPopProgress += dt * 0.85;
      if (this.corkPopProgress >= 1.8) {
        this.corkPopProgress = 0; // Reset cork cleanly so popping is repeatable
      }
    }
    this.midnightShimmer = Math.max(0, this.midnightShimmer - dt * 0.28);

    // Update effects, skyline, and suite architecture
    this.effects.update(dt, this.elapsed, this.midnightActive);
    this.skyline.update(
      dt,
      this.elapsed,
      this.effects.flashColor,
      this.effects.flashStrength
    );
    this.room.update(dt, this.elapsed, {
      lightsOn: this.lightsOn,
      doorsOpen: this.doorsOpen,
      musicPlaying: this.musicPlaying,
      redButtonDepressed: this.redButtonDepressed,
      midnightShimmer: this.midnightShimmer,
      corkPopProgress: this.corkPopProgress,
    });

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    this.clearFinaleTimers();
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.unbindEvents();
    this.audio.dispose();
    this.effects.dispose();
    this.skyline.dispose();
    this.room.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
