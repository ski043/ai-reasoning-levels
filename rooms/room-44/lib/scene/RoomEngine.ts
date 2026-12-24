import * as THREE from "three";
import { AbyssalSoundscape } from "../audio/soundscape";
import { createOceanOutside, type OceanOutsideHandle } from "./oceanOutside";
import {
  createRoomInterior,
  type InteractiveId,
  type RoomInteriorHandle,
} from "./roomGeometry";

export type VantageId =
  | "overview"
  | "window"
  | "red-button"
  | "light-switch"
  | "desk"
  | "bed";

export interface HoveredInfo {
  id: InteractiveId;
  label: string;
  hint: string;
}

export interface RoomEngineCallbacks {
  onHoverChange?: (hovered: HoveredInfo | null) => void;
  onLightsChange?: (lightsOn: boolean) => void;
  onSoundChange?: (soundEnabled: boolean) => void;
  onEventChange?: (active: boolean, triggerCount: number) => void;
  onOpenBooking?: () => void;
  onVantageChange?: (vantage: VantageId | null) => void;
}

interface CameraPose {
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
}

// Yaw convention (Three.js YXZ): yaw = 0 faces -Z (the panoramic ocean viewport!)
const VANTAGES: Record<VantageId, CameraPose> = {
  overview: {
    pos: new THREE.Vector3(0.05, 1.66, 2.55),
    yaw: 0.02,
    pitch: -0.04,
  },
  window: {
    pos: new THREE.Vector3(0.0, 1.62, -1.75),
    yaw: 0.0,
    pitch: 0.03,
  },
  "red-button": {
    pos: new THREE.Vector3(1.15, 1.56, -0.75),
    yaw: -0.45,
    pitch: -0.14,
  },
  "light-switch": {
    pos: new THREE.Vector3(-2.35, 1.55, -1.75),
    yaw: 0.56,
    pitch: -0.05,
  },
  desk: {
    pos: new THREE.Vector3(1.25, 1.58, 0.35),
    yaw: -1.35,
    pitch: -0.15,
  },
  bed: {
    pos: new THREE.Vector3(-2.3, 1.32, 0.92),
    yaw: -0.58,
    pitch: 0.05,
  },
};

const EVENT_DURATION_SEC = 9.5;

export class RoomEngine {
  private container: HTMLElement;
  private callbacks: RoomEngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private ocean: OceanOutsideHandle;
  private room: RoomInteriorHandle;
  private sound: AbyssalSoundscape;

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2(-99, -99);
  private hitObjects: THREE.Object3D[] = [];
  private hitMap = new Map<THREE.Object3D, HoveredInfo>();

  private rafId: number | null = null;
  private clock = new THREE.Clock();
  private elapsed = 0;

  // Camera state
  private camPos = VANTAGES.overview.pos.clone();
  private targetPos = VANTAGES.overview.pos.clone();
  private yaw = VANTAGES.overview.yaw;
  private targetYaw = VANTAGES.overview.yaw;
  private pitch = VANTAGES.overview.pitch;
  private targetPitch = VANTAGES.overview.pitch;
  private activeVantage: VantageId | null = "overview";

  // Smooth glide transition
  private glideActive = false;
  private glideElapsed = 0;
  private glideDuration = 1.05;
  private glideStartPos = new THREE.Vector3();
  private glideEndPos = new THREE.Vector3();
  private glideStartYaw = 0;
  private glideEndYaw = 0;
  private glideStartPitch = 0;
  private glideEndPitch = 0;

  // Input state
  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private dragDistance = 0;
  private pressedKeys = new Set<string>();
  private hovered: HoveredInfo | null = null;

  // Interactive room states
  private lightsOn = true;
  private lightsFactor = 1;
  private eventTime: number | null = null;
  private eventTriggerCount = 0;
  private disposed = false;

  constructor(container: HTMLElement, callbacks: RoomEngineCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.sound = new AbyssalSoundscape();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.cursor = "grab";

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x030d18);
    this.scene.fog = new THREE.FogExp2(0x041524, 0.018);

    this.camera = new THREE.PerspectiveCamera(58, width / height, 0.08, 95);
    this.camera.rotation.order = "YXZ";
    this.syncCameraTransform(0, 0);

    // Build ocean outside + Room 44 interior
    this.ocean = createOceanOutside();
    this.room = createRoomInterior();
    this.scene.add(this.ocean.group);
    this.scene.add(this.room.group);

    for (const item of this.room.interactives) {
      this.hitObjects.push(item.hitObject);
      this.hitMap.set(item.hitObject, {
        id: item.id,
        label: item.label,
        hint: item.hint,
      });
    }

    this.bindEvents();
    this.clock.start();
    this.loop();
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener("pointerdown", this.onPointerDown);
    dom.addEventListener("pointerleave", this.onPointerLeave);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    dom.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("resize", this.onResize);
  }

  private unbindEvents(): void {
    const dom = this.renderer.domElement;
    dom.removeEventListener("pointerdown", this.onPointerDown);
    dom.removeEventListener("pointerleave", this.onPointerLeave);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    dom.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("resize", this.onResize);
  }

  private onPointerLeave = (): void => {
    this.pointerNdc.set(-99, -99);
    if (this.hovered !== null) {
      this.hovered = null;
      this.callbacks.onHoverChange?.(null);
    }
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private updatePointerNdc(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.isDragging = true;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.dragDistance = 0;
    this.updatePointerNdc(e.clientX, e.clientY);
    this.renderer.domElement.style.cursor = "grabbing";
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.disposed) return;
    this.updatePointerNdc(e.clientX, e.clientY);

    if (this.isDragging) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.dragDistance += Math.hypot(dx, dy);

      if (this.dragDistance > 3) {
        this.cancelGlide();
        this.targetYaw -= dx * 0.0038;
        this.targetPitch = THREE.MathUtils.clamp(
          this.targetPitch - dy * 0.0032,
          -0.95,
          0.95
        );
      }
      return;
    }

    this.checkHover();
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.updatePointerNdc(e.clientX, e.clientY);

    // Treat short click without drag as interaction click
    if (this.dragDistance < 7) {
      const hit = this.raycastInteractive();
      if (hit) {
        this.activateInteractive(hit.id);
      }
    }

    this.checkHover();
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.cancelGlide();
    // Gentle forward/backward dolly along gaze direction
    const forward = new THREE.Vector3(0, 0, -1).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      this.targetYaw
    );
    const step = THREE.MathUtils.clamp(-e.deltaY * 0.0018, -0.45, 0.45);
    this.targetPos.addScaledVector(forward, step);
    this.clampPosition(this.targetPos);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }
    const key = e.key.toLowerCase();
    if (
      ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(
        key
      )
    ) {
      this.pressedKeys.add(key);
      this.cancelGlide();
    } else if (key === "l") {
      this.toggleLights();
    } else if (key === "m") {
      this.toggleSound();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.pressedKeys.delete(e.key.toLowerCase());
  };

  private cancelGlide(): void {
    if (this.glideActive) {
      this.glideActive = false;
      this.targetPos.copy(this.camPos);
      this.targetYaw = this.yaw;
      this.targetPitch = this.pitch;
    }
    if (this.activeVantage !== null) {
      this.activeVantage = null;
      this.callbacks.onVantageChange?.(null);
    }
  }

  private raycastInteractive(): HoveredInfo | null {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.hitObjects, false);
    if (hits.length === 0) return null;
    return this.hitMap.get(hits[0].object) ?? null;
  }

  private checkHover(): void {
    const next = this.raycastInteractive();
    const changed = next?.id !== this.hovered?.id;
    this.hovered = next;

    if (!this.isDragging) {
      this.renderer.domElement.style.cursor = next ? "pointer" : "grab";
    }
    if (changed) {
      this.callbacks.onHoverChange?.(next);
    }
  }

  private activateInteractive(id: InteractiveId): void {
    switch (id) {
      case "light-switch":
        this.toggleLights();
        break;
      case "red-button":
        this.pressRedButton();
        break;
      case "booking-telegraph":
        this.sound.playConciergeBell();
        this.callbacks.onOpenBooking?.();
        break;
      case "hydrophone":
        this.toggleSound();
        break;
      default: {
        const exhaustive: never = id;
        return exhaustive;
      }
    }
  }

  public toggleLights(): boolean {
    this.lightsOn = !this.lightsOn;
    this.sound.playSwitchClick(this.lightsOn);
    this.callbacks.onLightsChange?.(this.lightsOn);
    return this.lightsOn;
  }

  public setLights(on: boolean): void {
    if (this.lightsOn === on) return;
    this.toggleLights();
  }

  public toggleSound(): boolean {
    const enabled = this.sound.toggleAmbient();
    this.callbacks.onSoundChange?.(enabled);
    return enabled;
  }

  public pressRedButton(): boolean {
    if (this.eventTime !== null) {
      return false;
    }
    this.eventTime = 0;
    this.eventTriggerCount += 1;
    this.sound.playLeviathanSurprise();
    this.callbacks.onEventChange?.(true, this.eventTriggerCount);

    // Frame both the panoramic window and the glowing console cleanly so the Leviathan fills the view
    if (this.activeVantage === "red-button") {
      this.targetYaw = -0.14;
      this.targetPitch = 0.04;
    } else if (this.targetPitch < -0.06) {
      this.targetPitch = 0.04;
    }
    const normYaw = Math.atan2(Math.sin(this.targetYaw), Math.cos(this.targetYaw));
    if (Math.abs(normYaw) > 1.35) {
      this.goToVantage("window");
    }
    return true;
  }

  public goToVantage(vantage: VantageId): void {
    const pose = VANTAGES[vantage];
    this.glideActive = true;
    this.glideElapsed = 0;
    this.glideStartPos.copy(this.camPos);
    this.glideEndPos.copy(pose.pos);
    this.glideStartYaw = this.yaw;
    const diff = Math.atan2(
      Math.sin(pose.yaw - this.yaw),
      Math.cos(pose.yaw - this.yaw)
    );
    this.glideEndYaw = this.yaw + diff;
    this.glideStartPitch = this.pitch;
    this.glideEndPitch = pose.pitch;
    this.activeVantage = vantage;
    if (this.hovered !== null) {
      this.hovered = null;
      this.callbacks.onHoverChange?.(null);
    }
    this.callbacks.onVantageChange?.(vantage);
  }

  private clampPosition(p: THREE.Vector3): void {
    // Keep guest comfortably inside the navigable suite footprint (avoiding walls/bed/desk clipping)
    p.x = THREE.MathUtils.clamp(p.x, -3.15, 2.55);
    p.z = THREE.MathUtils.clamp(p.z, -2.55, 3.1);
    p.y = THREE.MathUtils.clamp(p.y, 1.3, 1.72);

    // Keep out of bed footprint on West side (x < -1.35 && z in [-0.25, 2.15])
    if (p.x < -1.35 && p.z > -0.25 && p.z < 2.15) {
      p.x = -1.35;
    }
    // Keep out of desk footprint on East side (x > 2.25 && z in [-0.55, 2.0])
    if (p.x > 2.25 && p.z > -0.55 && p.z < 2.0) {
      p.x = 2.25;
    }
  }

  private syncCameraTransform(shakeX: number, shakeY: number): void {
    this.camera.position.set(
      this.camPos.x + shakeX,
      this.camPos.y + shakeY,
      this.camPos.z
    );
    this.camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
  }

  private loop = (): void => {
    if (this.disposed) return;
    this.rafId = window.requestAnimationFrame(this.loop);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    // 1) Update Red Button Leviathan event clock
    if (this.eventTime !== null) {
      this.eventTime += dt;
      if (this.eventTime >= EVENT_DURATION_SEC) {
        this.eventTime = null;
        this.callbacks.onEventChange?.(false, this.eventTriggerCount);
      }
    }

    // 2) Smooth lighting transition
    const targetLight = this.lightsOn ? 1 : 0;
    this.lightsFactor += (targetLight - this.lightsFactor) * Math.min(1, dt * 6.5);

    // 3) Camera navigation (Glide OR Free WASD + Damped Look)
    if (this.glideActive) {
      this.glideElapsed += dt;
      const t = Math.min(1, this.glideElapsed / this.glideDuration);
      // Smooth cubic ease-in-out
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.camPos.lerpVectors(this.glideStartPos, this.glideEndPos, ease);
      this.yaw = THREE.MathUtils.lerp(this.glideStartYaw, this.glideEndYaw, ease);
      this.pitch = THREE.MathUtils.lerp(
        this.glideStartPitch,
        this.glideEndPitch,
        ease
      );
      if (t >= 1) {
        this.glideActive = false;
        this.targetPos.copy(this.camPos);
        this.targetYaw = this.yaw;
        this.targetPitch = this.pitch;
      }
    } else {
      // WASD / Arrow keyboard walking
      const moveSpeed = 2.65 * dt;
      const forward = new THREE.Vector3(-Math.sin(this.targetYaw), 0, -Math.cos(this.targetYaw));
      const right = new THREE.Vector3(Math.cos(this.targetYaw), 0, -Math.sin(this.targetYaw));

      if (this.pressedKeys.has("w") || this.pressedKeys.has("arrowup")) {
        this.targetPos.addScaledVector(forward, moveSpeed);
      }
      if (this.pressedKeys.has("s") || this.pressedKeys.has("arrowdown")) {
        this.targetPos.addScaledVector(forward, -moveSpeed);
      }
      if (this.pressedKeys.has("d") || this.pressedKeys.has("arrowright")) {
        this.targetPos.addScaledVector(right, moveSpeed);
      }
      if (this.pressedKeys.has("a") || this.pressedKeys.has("arrowleft")) {
        this.targetPos.addScaledVector(right, -moveSpeed);
      }

      // Gently restore eye height to natural 1.62m while walking
      if (this.pressedKeys.size > 0) {
        this.targetPos.y += (1.62 - this.targetPos.y) * Math.min(1, dt * 4);
      }
      this.clampPosition(this.targetPos);

      const damp = Math.min(1, dt * 10);
      this.camPos.lerp(this.targetPos, damp);
      this.yaw += (this.targetYaw - this.yaw) * damp;
      this.pitch += (this.targetPitch - this.pitch) * damp;
    }

    // Subtle hull-tremor micro-shake during the Leviathan's close pass past the glass
    let shakeX = 0;
    let shakeY = 0;
    if (this.eventTime !== null) {
      const p = this.eventTime / EVENT_DURATION_SEC;
      if (p > 0.24 && p < 0.72) {
        const amp = Math.sin(((p - 0.24) / 0.48) * Math.PI) * 0.016;
        shakeX = Math.sin(this.elapsed * 29) * amp;
        shakeY = Math.cos(this.elapsed * 37) * amp * 0.8;
      }
    }

    this.syncCameraTransform(shakeX, shakeY);

    // 4) Update living abyssal ocean + Suite 44 interior animations
    this.ocean.update(
      this.elapsed,
      dt,
      this.eventTime,
      EVENT_DURATION_SEC,
      this.lightsFactor
    );
    this.room.update(
      this.elapsed,
      dt,
      this.lightsFactor,
      this.eventTime,
      EVENT_DURATION_SEC,
      this.hovered?.id ?? null,
      this.sound.isAmbientEnabled()
    );

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unbindEvents();
    this.sound.dispose();
    this.ocean.dispose();
    this.room.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
