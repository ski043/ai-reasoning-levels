import * as THREE from "three";

import { SuiteAudioEngine } from "./audio";
import { createSuiteArchitecture, InteractiveId, SuiteArchitecture } from "./furniture";
import { createMidnightSkyline, SkylineController } from "./skyline";

export type ViewpointId =
  | "suite"
  | "balcony"
  | "window"
  | "red-button"
  | "light-switch"
  | "desk";

export interface RoomHudState {
  lightsOn: boolean;
  doorsOpen: boolean;
  isOnBalcony: boolean;
  celebrating: boolean;
  celebrationCount: number;
  telescopeMode: boolean;
  hoveredLabel: string | null;
  hoveredId: InteractiveId | null;
  countdownLabel: string;
  soundMuted: boolean;
}

interface ViewpointTarget {
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
  openDoors?: boolean;
}

const VIEWPOINTS: Record<ViewpointId, ViewpointTarget> = {
  suite: {
    pos: new THREE.Vector3(0.15, 1.62, 2.75),
    yaw: 0.04,
    pitch: -0.05,
  },
  balcony: {
    pos: new THREE.Vector3(0.0, 1.62, -5.85),
    yaw: 0.0,
    pitch: 0.07,
    openDoors: true,
  },
  window: {
    pos: new THREE.Vector3(-2.15, 1.62, -2.55),
    yaw: -0.32,
    pitch: 0.06,
  },
  "red-button": {
    pos: new THREE.Vector3(-0.92, 1.56, -1.78),
    yaw: 0.56,
    pitch: -0.26,
  },
  "light-switch": {
    pos: new THREE.Vector3(1.22, 1.54, -2.75),
    yaw: -0.22,
    pitch: -0.08,
  },
  desk: {
    pos: new THREE.Vector3(2.1, 1.58, 2.15),
    yaw: -Math.PI / 2,
    pitch: -0.22,
  },
};

export interface RoomSceneCallbacks {
  onHudChange: (state: RoomHudState) => void;
  onOpenBooking: () => void;
  onToast: (message: string) => void;
}

export class RoomSceneController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private skyline: SkylineController;
  private suite: SuiteArchitecture;
  private audio: SuiteAudioEngine;
  private callbacks: RoomSceneCallbacks;

  private ambientLight: THREE.AmbientLight;
  private hemiLight: THREE.HemisphereLight;
  private moonLight: THREE.DirectionalLight;

  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;

  // Camera & navigation state
  private yaw = VIEWPOINTS.suite.yaw;
  private pitch = VIEWPOINTS.suite.pitch;
  private keys = new Set<string>();
  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private dragDistance = 0;

  // Smooth glide transition
  private glideActive = false;
  private glideTargetPos = new THREE.Vector3();
  private glideTargetYaw = 0;
  private glideTargetPitch = 0;

  // Interactive room state
  private lightsOn = true;
  private doorsOpen = false;
  private isOnBalcony = false;
  private telescopeMode = false;
  private savedPreTelescope: { pos: THREE.Vector3; yaw: number; pitch: number } | null = null;

  // Red button surprise state
  private celebrating = false;
  private celebrationTime = 0;
  private celebrationDuration = 9.0;
  private celebrationCount = 0;
  private lastRedPressMs = 0;

  // New Year's Eve countdown simulation: starts at 23:58:38 (82s before midnight) and gently cycles near midnight
  private virtualSecondsLeft = 82;
  private lastSecondRendered = -1;

  // Raycaster
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2(-10, -10);
  private hoveredId: InteractiveId | null = null;
  private hoveredLabel: string | null = null;

  // Bound event listeners
  private onResizeBound: () => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;

  constructor(container: HTMLElement, callbacks: RoomSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.audio = new SuiteAudioEngine();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Scene & Camera
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x060b18);
    this.scene.fog = new THREE.FogExp2(0x091124, 0.0052);

    this.camera = new THREE.PerspectiveCamera(
      60,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.08,
      360
    );
    this.camera.position.copy(VIEWPOINTS.suite.pos);
    this.camera.rotation.order = "YXZ";
    this.applyCameraRotation();

    // Base Lighting
    this.ambientLight = new THREE.AmbientLight(0x4b5c82, 0.72);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0x88a8e0, 0x3b2618, 0.65);
    this.scene.add(this.hemiLight);

    this.moonLight = new THREE.DirectionalLight(0xa6c8ff, 0.95);
    this.moonLight.position.set(16, 26, -32);
    this.scene.add(this.moonLight);

    // Build World: Midnight Skyline + Suite 56 Interior & Balcony
    this.skyline = createMidnightSkyline();
    this.scene.add(this.skyline.group);

    this.suite = createSuiteArchitecture();
    this.scene.add(this.suite.group);

    // Events
    this.onResizeBound = this.handleResize.bind(this);
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);

    window.addEventListener("resize", this.onResizeBound);
    window.addEventListener("keydown", this.onKeyDownBound);
    window.addEventListener("keyup", this.onKeyUpBound);
    const dom = this.renderer.domElement;
    dom.addEventListener("pointerdown", this.onPointerDownBound);
    window.addEventListener("pointermove", this.onPointerMoveBound);
    window.addEventListener("pointerup", this.onPointerUpBound);

    this.emitHud();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private emitHud(): void {
    const countdownLabel = this.celebrating
      ? "00:00:00 — HAPPY NEW YEAR!"
      : this.formatPreMidnight(this.virtualSecondsLeft);

    this.callbacks.onHudChange({
      lightsOn: this.lightsOn,
      doorsOpen: this.doorsOpen,
      isOnBalcony: this.isOnBalcony,
      celebrating: this.celebrating,
      celebrationCount: this.celebrationCount,
      telescopeMode: this.telescopeMode,
      hoveredLabel: this.hoveredLabel,
      hoveredId: this.hoveredId,
      countdownLabel,
      soundMuted: this.audio.isMuted(),
    });
  }

  private formatPreMidnight(secondsLeft: number): string {
    const s = Math.max(1, Math.ceil(secondsLeft));
    const totalSecOfDay = 86400 - s;
    const hh = Math.floor(totalSecOfDay / 3600);
    const mm = Math.floor((totalSecOfDay % 3600) / 60);
    const ss = totalSecOfDay % 60;
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
  }

  public toggleLights(): void {
    this.lightsOn = !this.lightsOn;
    this.audio.playLightSwitch(this.lightsOn);
    this.callbacks.onToast(
      this.lightsOn
        ? "Chandelier ON — Grand Art Deco Mode"
        : "Chandelier OFF — Midnight Observatory Mode (look up at the ceiling!)"
    );
    this.emitHud();
  }

  public toggleBalconyDoors(forceOpen?: boolean): void {
    const next = forceOpen !== undefined ? forceOpen : !this.doorsOpen;
    if (next === this.doorsOpen) return;
    this.doorsOpen = next;
    this.audio.playDoorSound(this.doorsOpen);
    this.callbacks.onToast(
      this.doorsOpen
        ? "French doors open — step outside onto the observatory balcony"
        : "French doors closed"
    );
    this.emitHud();
  }

  public pressRedButton(): void {
    const now = performance.now();
    if (now - this.lastRedPressMs < 400) {
      return; // Tiny debounce against accidental double-click
    }
    this.lastRedPressMs = now;
    this.audio.unlock();
    this.celebrating = true;
    this.celebrationTime = 0;
    this.celebrationCount += 1;

    // Open balcony doors dramatically so the harbor fireworks fill the view!
    if (!this.doorsOpen) {
      this.doorsOpen = true;
      this.audio.playDoorSound(true);
    }

    // Launch indoor confetti, fireworks finale, tower celebration & audio choreography!
    this.suite.confettiSystem.trigger();
    this.skyline.triggerFinale(this.celebrationCount - 1);
    this.skyline.updateCountdownText("00:00:00", "HAPPY NEW YEAR!", true);
    this.audio.playMidnightSurprise(this.celebrationCount - 1);

    const paletteNames = [
      "Champagne Gold & Ruby Finale",
      "Sapphire & Rose Starburst",
      "Emerald & Amethyst Cascade",
    ];
    const theme = paletteNames[(this.celebrationCount - 1) % paletteNames.length];
    this.callbacks.onToast(`Midnight Protocol Triggered — ${theme}!`);
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  public goToViewpoint(id: ViewpointId): void {
    this.audio.unlock();
    if (this.telescopeMode) {
      this.exitTelescopeMode();
    }
    const vp = VIEWPOINTS[id];
    if (vp.openDoors && !this.doorsOpen) {
      this.doorsOpen = true;
      this.audio.playDoorSound(true);
    }
    this.glideTargetPos.copy(vp.pos);
    this.glideTargetYaw = vp.yaw;
    this.glideTargetPitch = vp.pitch;
    this.glideActive = true;
    this.emitHud();
  }

  public enterTelescopeMode(): void {
    this.audio.unlock();
    if (this.telescopeMode) {
      this.exitTelescopeMode();
      return;
    }
    this.savedPreTelescope = {
      pos: this.camera.position.clone(),
      yaw: this.yaw,
      pitch: this.pitch,
    };
    this.telescopeMode = true;
    this.glideActive = false;
    this.camera.position.set(-2.72, 1.44, -3.55);
    this.yaw = -0.028;
    this.pitch = 0.24;
    this.applyCameraRotation();
    this.callbacks.onToast("Observatory Telescope — locked onto the Harbor Countdown Tower");
    this.emitHud();
  }

  public exitTelescopeMode(): void {
    if (!this.telescopeMode) return;
    this.telescopeMode = false;
    if (this.savedPreTelescope) {
      this.camera.position.copy(this.savedPreTelescope.pos);
      this.yaw = this.savedPreTelescope.yaw;
      this.pitch = this.savedPreTelescope.pitch;
      this.applyCameraRotation();
      this.savedPreTelescope = null;
    }
    this.emitHud();
  }

  private applyCameraRotation(): void {
    this.pitch = THREE.MathUtils.clamp(this.pitch, -1.25, 1.25);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private isTypingInInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (this.isTypingInInput(e.target)) return;
    const code = e.code;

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
      this.audio.unlock();
      if (this.telescopeMode) this.exitTelescopeMode();
      this.glideActive = false;
      this.keys.add(code);
    } else if (code === "KeyL" && !e.repeat) {
      this.toggleLights();
    } else if (code === "KeyR" && !e.repeat) {
      this.pressRedButton();
    } else if (code === "KeyB" && !e.repeat) {
      this.callbacks.onOpenBooking();
    } else if (code === "Escape" && this.telescopeMode) {
      this.exitTelescopeMode();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private updatePointerNdc(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private handlePointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.audio.unlock();
    this.isDragging = true;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.dragDistance = 0;
    this.updatePointerNdc(e);
  }

  private handlePointerMove(e: PointerEvent): void {
    this.updatePointerNdc(e);

    if (this.isDragging) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.dragDistance += Math.hypot(dx, dy);

      if (this.dragDistance > 3) {
        this.glideActive = false;
        const sensitivity = this.telescopeMode ? 0.0012 : 0.0036;
        this.yaw -= dx * sensitivity;
        this.pitch -= dy * sensitivity;
        this.applyCameraRotation();
      }
      return;
    }

    this.performHoverRaycast();
  }

  private handlePointerUp(e: PointerEvent): void {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.updatePointerNdc(e);

    if (this.dragDistance <= 6) {
      if (this.telescopeMode) {
        this.exitTelescopeMode();
        return;
      }
      const hit = this.raycastInteractive();
      if (hit) {
        this.triggerInteractive(hit.id);
      }
    }
  }

  private raycastInteractive(): { id: InteractiveId; label: string } | null {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.suite.interactables, true);
    for (const hit of hits) {
      const id = hit.object.userData.interactiveId as InteractiveId | undefined;
      const label = hit.object.userData.interactiveLabel as string | undefined;
      if (id && label) {
        return { id, label };
      }
    }
    return null;
  }

  private performHoverRaycast(): void {
    if (this.telescopeMode) {
      if (this.hoveredId !== null) {
        this.hoveredId = null;
        this.hoveredLabel = null;
        this.renderer.domElement.style.cursor = "grab";
        this.emitHud();
      }
      return;
    }
    const hit = this.raycastInteractive();
    const nextId = hit?.id ?? null;
    const nextLabel = hit?.label ?? null;
    if (nextId !== this.hoveredId || nextLabel !== this.hoveredLabel) {
      this.hoveredId = nextId;
      this.hoveredLabel = nextLabel;
      this.renderer.domElement.style.cursor = nextId ? "pointer" : "grab";
      this.emitHud();
    }
  }

  private triggerInteractive(id: InteractiveId): void {
    switch (id) {
      case "light-switch":
        this.toggleLights();
        break;
      case "red-button":
        this.pressRedButton();
        break;
      case "balcony-doors":
        this.toggleBalconyDoors();
        break;
      case "booking-ledger":
        this.callbacks.onOpenBooking();
        break;
      case "telescope":
        this.enterTelescopeMode();
        break;
      default: {
        const _never: never = id;
        return _never;
      }
    }
  }

  private clampPositionWithCollision(nextPos: THREE.Vector3): void {
    // Allow stepping seamlessly across the balcony threshold (-4.2) when near center doorway
    const nearDoorway = Math.abs(nextPos.x) < 1.12;

    // Auto-open balcony doors when the guest walks right up to the threshold!
    if (nearDoorway && nextPos.z < -3.35 && nextPos.z > -4.6 && !this.doorsOpen) {
      this.doorsOpen = true;
      this.audio.playDoorSound(true);
      this.emitHud();
    }

    const currentlyOutside = this.camera.position.z < -4.2;
    const wantsOutside = nextPos.z < -4.05;

    if (!currentlyOutside && wantsOutside) {
      if (!nearDoorway) {
        nextPos.z = -3.65;
      }
    } else if (currentlyOutside && !wantsOutside) {
      if (!nearDoorway) {
        nextPos.z = -4.5;
      }
    }

    if (nextPos.z < -4.2) {
      // Balcony bounds
      nextPos.x = THREE.MathUtils.clamp(nextPos.x, -3.65, 3.65);
      nextPos.z = THREE.MathUtils.clamp(nextPos.z, -6.72, -4.2);
    } else {
      // Interior suite bounds
      nextPos.x = THREE.MathUtils.clamp(nextPos.x, -3.75, 3.75);
      nextPos.z = THREE.MathUtils.clamp(nextPos.z, -4.2, 3.45);
    }

    // Gentle avoidance around the King Bed footprint (X < -1.65, Z between -0.35 and 2.15)
    if (nextPos.x < -1.6 && nextPos.z > -0.35 && nextPos.z < 2.2) {
      nextPos.x = -1.6;
    }

    nextPos.y = 1.62;
  }

  private loop = (now: number): void => {
    this.rafId = window.requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    // 1. Update virtual New Year's Eve clock (hovers excitingly just before midnight)
    if (!this.celebrating) {
      this.virtualSecondsLeft -= dt;
      if (this.virtualSecondsLeft < 10) {
        this.virtualSecondsLeft = 89; // Stay perpetually right before midnight until Red Button triggers Midnight!
      }
      const rounded = Math.ceil(this.virtualSecondsLeft);
      if (rounded !== this.lastSecondRendered) {
        this.lastSecondRendered = rounded;
        const formatted = this.formatPreMidnight(rounded);
        this.skyline.updateCountdownText(formatted, "NEW YEAR'S EVE", false);
        this.emitHud();
      }
    } else {
      this.celebrationTime += dt;
      if (this.celebrationTime >= this.celebrationDuration) {
        this.celebrating = false;
        this.celebrationTime = 0;
        this.lastSecondRendered = -1;
        this.callbacks.onToast("Midnight Protocol re-armed — press the red button again anytime!");
        this.emitHud();
      }
    }

    // 2. Smooth FOV transition for Telescope Mode
    const targetFov = this.telescopeMode ? 17 : 60;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
      this.camera.updateProjectionMatrix();
    }

    // 3. Camera movement (glide OR WASD / Arrow Keys)
    if (this.glideActive) {
      const k = Math.min(1, dt * 4.8);
      this.camera.position.lerp(this.glideTargetPos, k);

      // Shortest angle lerp for yaw
      let dYaw = this.glideTargetYaw - this.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.yaw += dYaw * k;
      this.pitch = THREE.MathUtils.lerp(this.pitch, this.glideTargetPitch, k);
      this.applyCameraRotation();

      if (
        this.camera.position.distanceTo(this.glideTargetPos) < 0.03 &&
        Math.abs(dYaw) < 0.01
      ) {
        this.glideActive = false;
      }
    } else if (!this.telescopeMode && this.keys.size > 0) {
      const moveSpeed = 3.1 * dt;
      const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const delta = new THREE.Vector3();

      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) delta.add(forward);
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) delta.sub(forward);
      if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) delta.add(right);
      if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) delta.sub(right);

      if (delta.lengthSq() > 0) {
        delta.normalize().multiplyScalar(moveSpeed);
        const nextPos = this.camera.position.clone().add(delta);
        this.clampPositionWithCollision(nextPos);
        this.camera.position.copy(nextPos);
      }
    }

    // Detect indoor <-> balcony crossing for spatial audio & HUD badge!
    const nowOutside = this.camera.position.z < -4.25;
    if (nowOutside !== this.isOnBalcony) {
      this.isOnBalcony = nowOutside;
      this.audio.setOutside(nowOutside);
      this.emitHud();
    }

    // 4. Lighting atmosphere interpolation (Bright Art Deco vs Moody Midnight Observatory)
    const targetAmb = this.lightsOn ? 0.78 : 0.15;
    const targetHemi = this.lightsOn ? 0.68 : 0.18;
    this.ambientLight.intensity = THREE.MathUtils.lerp(
      this.ambientLight.intensity,
      targetAmb,
      Math.min(1, dt * 9)
    );
    this.hemiLight.intensity = THREE.MathUtils.lerp(
      this.hemiLight.intensity,
      targetHemi,
      Math.min(1, dt * 9)
    );

    // 5. Update suite & midnight skyline animations
    this.suite.updateAnimations(dt, this.elapsed, {
      lightsOn: this.lightsOn,
      doorsOpen: this.doorsOpen,
      celebrating: this.celebrating,
      celebrationTime: this.celebrationTime,
      secondsUntilMidnight: this.virtualSecondsLeft,
    });

    this.skyline.update(
      dt,
      this.elapsed,
      this.celebrating,
      this.celebrationTime,
      (intensity) => this.audio.playFireworkBurst(intensity)
    );

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener("resize", this.onResizeBound);
    window.removeEventListener("keydown", this.onKeyDownBound);
    window.removeEventListener("keyup", this.onKeyUpBound);
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDownBound);
    window.removeEventListener("pointermove", this.onPointerMoveBound);
    window.removeEventListener("pointerup", this.onPointerUpBound);

    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
