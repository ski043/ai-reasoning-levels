import * as THREE from "three";
import { RoomAudioEngine } from "./audio";
import {
  createRoomInterior,
  type InteractableId,
  type InteractableMeta,
  type RoomInterior,
} from "./interior";
import { createOceanWorld, type OceanWorld } from "./ocean";
import {
  createProceduralEnvMap,
  createRoomTextures,
  type RoomTextures,
} from "./textures";

export type CameraPresetId =
  | "overview"
  | "window"
  | "red-button"
  | "light-switch"
  | "desk"
  | "bed";

export interface CameraPreset {
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  lookAt: [number, number, number];
}

export const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: "overview",
    label: "Suite Overview",
    position: [0.35, 1.72, 3.05],
    lookAt: [-0.08, 1.68, -3.8],
  },
  {
    id: "window",
    label: "Abyssal Window",
    position: [0.0, 1.52, -2.15],
    lookAt: [0.0, 1.88, -10.0],
  },
  {
    id: "red-button",
    label: "Red Button",
    position: [1.52, 1.56, -1.05],
    lookAt: [2.25, 1.04, -2.35],
  },
  {
    id: "light-switch",
    label: "Light Switch",
    position: [2.42, 1.52, 0.56],
    lookAt: [4.02, 1.46, 0.52],
  },
  {
    id: "desk",
    label: "Concierge Desk",
    position: [1.38, 1.54, 1.98],
    lookAt: [3.02, 1.02, 2.02],
  },
  {
    id: "bed",
    label: "Sleeping Alcove",
    position: [0.55, 1.58, 0.25],
    lookAt: [-3.2, 1.42, -0.75],
  },
];

export interface RoomSceneCallbacks {
  onHoverChange: (meta: InteractableMeta | null, x: number, y: number) => void;
  onLightsChange: (lightsOn: boolean) => void;
  onSurpriseChange: (active: boolean, phaseText: string | null) => void;
  onOpenBooking: () => void;
  onPresetChange: (preset: CameraPresetId | null) => void;
  onMuteChange: (muted: boolean) => void;
}

const SURPRISE_DURATION_SEC = 11.0;

function computeYawPitch(
  from: THREE.Vector3,
  to: THREE.Vector3
): { yaw: number; pitch: number } {
  const dir = new THREE.Vector3().subVectors(to, from).normalize();
  const yaw = Math.atan2(-dir.x, -dir.z);
  const pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.95, 0.95));
  return { yaw, pitch };
}

function normalizeAngleDelta(from: number, to: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

export class RoomScene {
  private container: HTMLElement;
  private callbacks: RoomSceneCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: RoomTextures;
  private envMap: THREE.Texture;
  private ocean: OceanWorld;
  private interior: RoomInterior;
  private audio: RoomAudioEngine;

  private rafId: number | null = null;
  private resizeObserver: ResizeObserver;
  private disposed = false;

  // Room state
  private lightsOn = true;
  private surpriseTime: number | null = null;
  private lastSurprisePhase: string | null = null;
  private surpriseCount = 0;

  // Camera state
  private pos = new THREE.Vector3(0.35, 1.72, 3.05);
  private targetPos = new THREE.Vector3(0.35, 1.72, 3.05);
  private yaw = 0;
  private targetYaw = 0;
  private pitch = 0;
  private targetPitch = 0;

  // Smooth preset transition
  private transition: {
    startTime: number;
    duration: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromYaw: number;
    toYaw: number;
    fromPitch: number;
    toPitch: number;
  } | null = null;

  // Input state
  private keys = new Set<string>();
  private isDragging = false;
  private pointerDownPos = { x: 0, y: 0 };
  private lastPointerPos = { x: 0, y: 0 };
  private pointerMovedDist = 0;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private hoveredMeta: InteractableMeta | null = null;

  private clock = new THREE.Clock();

  constructor(container: HTMLElement, callbacks: RoomSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x020c18);

    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.08, 120);
    this.camera.rotation.order = "YXZ";

    // Procedural PBR textures & PMREM reflection map
    this.textures = createRoomTextures();
    this.envMap = createProceduralEnvMap(this.renderer);
    this.scene.environment = this.envMap;

    // Build ocean & Suite 45 interior
    this.ocean = createOceanWorld(
      this.textures.leviathanSkin,
      this.textures.leviathanEmissive
    );
    this.scene.add(this.ocean.group);

    this.interior = createRoomInterior(this.textures);
    this.scene.add(this.interior.group);

    this.audio = new RoomAudioEngine();

    // Initialize starting camera pose ("overview")
    const initial = CAMERA_PRESETS[0];
    this.pos.set(...initial.position);
    this.targetPos.copy(this.pos);
    const angles = computeYawPitch(
      this.pos,
      new THREE.Vector3(...initial.lookAt)
    );
    this.yaw = this.targetYaw = angles.yaw;
    this.pitch = this.targetPitch = angles.pitch;
    this.applyCameraTransform(0, 0);

    // Bind events
    this.bindEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.clock.start();
    this.animate();
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    dom.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
  }

  private unbindEvents(): void {
    const dom = this.renderer.domElement;
    dom.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    dom.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private isTypingInInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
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
      this.keys.add(code);
      this.transition = null;
      this.callbacks.onPresetChange(null);
      this.audio.unlock();
    } else if (code === "KeyL") {
      this.toggleLights();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private clearHover(): void {
    if (this.hoveredMeta) {
      this.hoveredMeta = null;
      this.callbacks.onHoverChange(null, 0, 0);
    }
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.audio.unlock();
    this.isDragging = true;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    this.lastPointerPos = { x: e.clientX, y: e.clientY };
    this.pointerMovedDist = 0;
  };

  private onPointerMove = (e: PointerEvent): void => {
    const dom = this.renderer.domElement;
    const rect = dom.getBoundingClientRect();

    if (this.isDragging) {
      const dx = e.clientX - this.lastPointerPos.x;
      const dy = e.clientY - this.lastPointerPos.y;
      this.lastPointerPos = { x: e.clientX, y: e.clientY };
      this.pointerMovedDist += Math.hypot(dx, dy);

      if (this.pointerMovedDist > 3) {
        this.clearHover();
        this.transition = null;
        this.callbacks.onPresetChange(null);
        const sensitivity = 0.0042;
        this.targetYaw -= dx * sensitivity;
        this.targetPitch = THREE.MathUtils.clamp(
          this.targetPitch - dy * sensitivity,
          -0.92,
          0.95
        );
      }
      dom.style.cursor = "grabbing";
      return;
    }

    // Hover raycast only when pointer is directly over the canvas
    if (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom ||
      e.target !== dom
    ) {
      if (this.hoveredMeta) {
        this.hoveredMeta = null;
        this.callbacks.onHoverChange(null, 0, 0);
      }
      return;
    }

    const meta = this.pickInteractable(e.clientX, e.clientY, rect);
    if (meta !== this.hoveredMeta) {
      this.hoveredMeta = meta;
    }
    dom.style.cursor = meta ? "pointer" : "grab";
    this.callbacks.onHoverChange(meta, e.clientX, e.clientY);
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    this.isDragging = false;
    const dom = this.renderer.domElement;
    dom.style.cursor = this.hoveredMeta ? "pointer" : "grab";

    // Treat short stationary click (< 7px drag) as 3D interaction!
    const dist = Math.hypot(
      e.clientX - this.pointerDownPos.x,
      e.clientY - this.pointerDownPos.y
    );
    if (dist < 7) {
      const rect = dom.getBoundingClientRect();
      const meta = this.pickInteractable(e.clientX, e.clientY, rect);
      if (meta) {
        this.handleInteractableClick(meta.id);
      }
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.audio.unlock();
    this.transition = null;
    this.callbacks.onPresetChange(null);

    const step = THREE.MathUtils.clamp(-e.deltaY * 0.0022, -0.45, 0.45);
    const forward = new THREE.Vector3(
      -Math.sin(this.targetYaw),
      0,
      -Math.cos(this.targetYaw)
    );
    this.targetPos.addScaledVector(forward, step);
    this.clampPosition(this.targetPos);
  };

  private pickInteractable(
    clientX: number,
    clientY: number,
    rect: DOMRect
  ): InteractableMeta | null {
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const hits = this.raycaster.intersectObjects(
      this.interior.interactables,
      false
    );
    if (hits.length === 0) return null;
    return (hits[0].object.userData.interactable as InteractableMeta) ?? null;
  }

  private handleInteractableClick(id: InteractableId): void {
    switch (id) {
      case "light-switch":
        this.toggleLights();
        break;
      case "red-button":
        this.triggerRedButton();
        break;
      case "booking-desk":
        this.audio.playUiTick();
        this.callbacks.onOpenBooking();
        break;
      case "window-seat":
        this.audio.playUiTick();
        this.goToPreset("window");
        break;
      case "porthole":
        this.audio.playUiTick();
        this.smoothMoveTo(
          new THREE.Vector3(-2.55, 1.98, -2.72),
          new THREE.Vector3(-8.5, 2.02, -2.72),
          0.9
        );
        this.callbacks.onPresetChange(null);
        break;
      default: {
        const _exhaustive: never = id;
        void _exhaustive;
      }
    }
  }

  public toggleLights(): boolean {
    this.lightsOn = !this.lightsOn;
    this.audio.playLightSwitch(this.lightsOn);
    this.callbacks.onLightsChange(this.lightsOn);
    return this.lightsOn;
  }

  public getLightsOn(): boolean {
    return this.lightsOn;
  }

  public triggerRedButton(): boolean {
    if (this.surpriseTime !== null) {
      return false;
    }
    this.surpriseTime = 0.001;
    this.surpriseCount += 1;
    this.lastSurprisePhase = "Sonar pulse transmitted into the trench...";
    this.audio.playRedButtonPress();
    this.callbacks.onSurpriseChange(true, this.lastSurprisePhase);

    // If guest is zoomed close to the Red Button or facing away from the window,
    // smoothly pivot to frame both the pulsing pedestal AND the monumental panoramic oculus!
    const lookingAtWindow = Math.cos(this.targetYaw) > 0.45 && this.pos.z < 3.5;
    if (!lookingAtWindow || this.pos.distanceTo(new THREE.Vector3(1.52, 1.56, -1.05)) < 0.7) {
      this.smoothMoveTo(
        new THREE.Vector3(0.85, 1.66, 0.55),
        new THREE.Vector3(0.15, 1.85, -8.5),
        1.15
      );
      this.callbacks.onPresetChange(null);
    }
    return true;
  }

  public isSurpriseActive(): boolean {
    return this.surpriseTime !== null;
  }

  public toggleMute(): boolean {
    const muted = this.audio.toggleMute();
    this.callbacks.onMuteChange(muted);
    return muted;
  }

  public goToPreset(id: CameraPresetId): void {
    const preset = CAMERA_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    this.audio.playUiTick();
    this.smoothMoveTo(
      new THREE.Vector3(...preset.position),
      new THREE.Vector3(...preset.lookAt),
      0.85
    );
    this.callbacks.onPresetChange(id);
  }

  private smoothMoveTo(
    toPos: THREE.Vector3,
    lookAt: THREE.Vector3,
    durationSec: number
  ): void {
    this.clearHover();
    const { yaw, pitch } = computeYawPitch(toPos, lookAt);
    const yawDelta = normalizeAngleDelta(this.yaw, yaw);

    this.transition = {
      startTime: this.clock.getElapsedTime(),
      duration: durationSec,
      fromPos: this.pos.clone(),
      toPos: toPos.clone(),
      fromYaw: this.yaw,
      toYaw: this.yaw + yawDelta,
      fromPitch: this.pitch,
      toPitch: pitch,
    };
  }

  private clampPosition(p: THREE.Vector3): void {
    // Keep camera comfortably inside the walls of Suite 45
    p.x = THREE.MathUtils.clamp(p.x, -3.45, 3.45);
    p.z = THREE.MathUtils.clamp(p.z, -2.75, 3.65);
    p.y = THREE.MathUtils.clamp(p.y, 1.35, 2.25);

    // Soft collision around the sleeping platform (West alcove)
    if (p.x < -1.18 && p.z > -1.35 && p.z < 1.45) {
      p.x = -1.18;
    }
    // Soft collision around the Red Button pedestal
    const dxBtn = p.x - 2.35;
    const dzBtn = p.z - -2.28;
    const distBtn = Math.hypot(dxBtn, dzBtn);
    if (distBtn < 0.72 && distBtn > 0.001) {
      p.x = 2.35 + (dxBtn / distBtn) * 0.72;
      p.z = -2.28 + (dzBtn / distBtn) * 0.72;
    }
  }

  private applyCameraTransform(shakeX: number, shakeY: number): void {
    this.camera.position.set(
      this.pos.x + shakeX,
      this.pos.y + shakeY,
      this.pos.z
    );
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = window.requestAnimationFrame(this.animate);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.getElapsedTime();

    // Advance Red Button Surprise sequence cleanly & reset when complete
    let shakeX = 0;
    let shakeY = 0;
    if (this.surpriseTime !== null) {
      this.surpriseTime += dt;

      let phase: string;
      if (this.surpriseTime < 2.2) {
        phase = "Sonar pulse transmitted into the trench...";
      } else if (this.surpriseTime < 4.5) {
        phase = "Something colossal is rising from the abyss...";
      } else if (this.surpriseTime < 8.6) {
        phase =
          this.surpriseCount > 1
            ? "The Abyssal Leviathan returns to greet Suite 45"
            : "The Abyssal Leviathan glides past the observatory dome";
      } else {
        phase = "Leviathan descending into the deep canyon...";
      }

      if (phase !== this.lastSurprisePhase) {
        this.lastSurprisePhase = phase;
        this.callbacks.onSurpriseChange(true, phase);
      }

      // Subtle low-frequency hull shudder as the giant glides closest to the dome
      if (this.surpriseTime > 4.2 && this.surpriseTime < 8.2) {
        const amp = Math.sin(((this.surpriseTime - 4.2) / 4.0) * Math.PI) * 0.011;
        shakeX = Math.sin(elapsed * 29.0) * amp;
        shakeY = Math.cos(elapsed * 23.0) * amp * 0.85;
      }

      if (this.surpriseTime >= SURPRISE_DURATION_SEC) {
        this.surpriseTime = null;
        this.lastSurprisePhase = null;
        this.audio.playRedButtonReset();
        this.callbacks.onSurpriseChange(false, null);
      }
    }

    // Update camera via smooth preset transition OR WASD + damped look controls
    if (this.transition) {
      const rawT =
        (elapsed - this.transition.startTime) / this.transition.duration;
      const t = THREE.MathUtils.clamp(rawT, 0, 1);
      // Smooth cubic ease-in-out
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      this.pos.lerpVectors(this.transition.fromPos, this.transition.toPos, ease);
      this.targetPos.copy(this.pos);
      this.yaw = THREE.MathUtils.lerp(
        this.transition.fromYaw,
        this.transition.toYaw,
        ease
      );
      this.targetYaw = this.yaw;
      this.pitch = THREE.MathUtils.lerp(
        this.transition.fromPitch,
        this.transition.toPitch,
        ease
      );
      this.targetPitch = this.pitch;

      if (t >= 1) {
        this.transition = null;
      }
    } else {
      // WASD / Arrow free walking
      const moveSpeed = 2.65 * dt;
      const forward = new THREE.Vector3(
        -Math.sin(this.targetYaw),
        0,
        -Math.cos(this.targetYaw)
      );
      const right = new THREE.Vector3(
        Math.cos(this.targetYaw),
        0,
        -Math.sin(this.targetYaw)
      );

      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) {
        this.targetPos.addScaledVector(forward, moveSpeed);
      }
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) {
        this.targetPos.addScaledVector(forward, -moveSpeed);
      }
      if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) {
        this.targetPos.addScaledVector(right, moveSpeed);
      }
      if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) {
        this.targetPos.addScaledVector(right, -moveSpeed);
      }
      this.clampPosition(this.targetPos);

      const damp = Math.min(1, dt * 11);
      this.pos.lerp(this.targetPos, damp);
      this.yaw += (this.targetYaw - this.yaw) * damp;
      this.pitch += (this.targetPitch - this.pitch) * damp;
    }

    this.applyCameraTransform(shakeX, shakeY);

    // Animate outside ocean & interior room
    this.ocean.update(elapsed, dt, this.surpriseTime);
    this.interior.update(
      elapsed,
      dt,
      this.lightsOn,
      this.surpriseTime,
      this.hoveredMeta?.id ?? null
    );

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver.disconnect();
    this.unbindEvents();
    this.ocean.dispose();
    this.interior.dispose();
    this.textures.dispose();
    this.envMap.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
