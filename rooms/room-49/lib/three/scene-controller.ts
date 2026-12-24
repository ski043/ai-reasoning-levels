import * as THREE from "three";
import { roomAudio } from "../audio";
import { buildChristmasTree } from "./christmas-tree";
import { buildFireplace } from "./fireplace";
import { buildFurniture } from "./furniture";
import { buildInteractives } from "./interactives";
import { buildOutsideWorld } from "./outside-world";
import { buildRoomArchitecture } from "./room-architecture";
import { createSuiteTextures } from "./textures";

export type CameraPresetId =
  | "overview"
  | "window"
  | "hearth"
  | "redButton"
  | "lightSwitch"
  | "desk";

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
    position: [0.65, 1.92, 3.28],
    lookAt: [-0.45, 1.48, -1.75],
  },
  {
    id: "window",
    label: "Alpine Window",
    position: [0.0, 1.88, -1.78],
    lookAt: [0.0, 1.98, -14.0],
  },
  {
    id: "hearth",
    label: "Hearth & Tree",
    position: [0.45, 1.55, 0.2],
    lookAt: [-3.2, 1.28, -1.35],
  },
  {
    id: "redButton",
    label: "Miracle Pedestal",
    position: [0.45, 1.52, -0.12],
    lookAt: [0.12, 1.12, -2.2],
  },
  {
    id: "lightSwitch",
    label: "Light Switch",
    position: [-0.52, 1.46, 2.52],
    lookAt: [-0.62, 1.38, 4.15],
  },
  {
    id: "desk",
    label: "Concierge Desk",
    position: [1.55, 1.62, 1.75],
    lookAt: [1.92, 0.88, 3.38],
  },
];

export interface SceneCallbacks {
  onHoverChange: (label: string | null, x: number, y: number) => void;
  onLightsChange: (lightsOn: boolean) => void;
  onMiracleChange: (active: boolean, pressCount: number) => void;
  onAudioChange: (muted: boolean) => void;
  onOpenBooking: () => void;
  onPresetChange: (preset: CameraPresetId | null) => void;
  onToast: (message: string) => void;
}

const MIRACLE_DURATION_SEC = 12.0;

export class HotelRoomSceneController {
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ReturnType<typeof createSuiteTextures>;
  private arch: ReturnType<typeof buildRoomArchitecture>;
  private outside: ReturnType<typeof buildOutsideWorld>;
  private fireplace: ReturnType<typeof buildFireplace>;
  private tree: ReturnType<typeof buildChristmasTree>;
  private furniture: ReturnType<typeof buildFurniture>;
  private interactives: ReturnType<typeof buildInteractives>;

  private ambientLight: THREE.AmbientLight;
  private hemiLight: THREE.HemisphereLight;
  private moonDirLight: THREE.DirectionalLight;

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private allInteractiveMeshes: THREE.Object3D[] = [];

  // Camera state (yaw / pitch + smooth position + preset glide)
  private camPos = new THREE.Vector3(0.65, 1.92, 3.28);
  private targetCamPos = new THREE.Vector3(0.65, 1.92, 3.28);
  private yaw = 0;
  private pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;

  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private pointerTravel = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private keysDown = new Set<string>();
  private hoveredId: string | null = null;
  private activePreset: CameraPresetId | null = "overview";

  // Room state
  private lightsOn = true;
  private lightLevel = 1.0; // Smoothly lerped 0..1 for warm tungsten fade
  private miracleTimer = 0; // > 0 while Red Button surprise is running
  private miraclePressCount = 0;
  private lastRedButtonPressAt = 0;

  private rafId = 0;
  private lastFrameTime = performance.now();
  private elapsed = 0;
  private disposed = false;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x060b18);

    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.08, 160);
    this.setCameraFromLookAt(
      new THREE.Vector3(...CAMERA_PRESETS[0].position),
      new THREE.Vector3(...CAMERA_PRESETS[0].lookAt),
      true
    );

    // Build all procedural textures and 3D room modules
    this.textures = createSuiteTextures();
    this.arch = buildRoomArchitecture(this.textures);
    this.outside = buildOutsideWorld(this.textures);
    this.fireplace = buildFireplace(this.textures);
    this.tree = buildChristmasTree(this.textures);
    this.furniture = buildFurniture(this.textures);
    this.interactives = buildInteractives(this.textures);

    this.scene.add(
      this.arch.group,
      this.outside.group,
      this.fireplace.group,
      this.tree.group,
      this.furniture.group,
      this.interactives.group
    );

    this.allInteractiveMeshes = [
      ...this.fireplace.interactiveMeshes,
      ...this.tree.interactiveMeshes,
      ...this.furniture.interactiveMeshes,
      ...this.interactives.interactiveMeshes,
    ];

    // Atmospheric Lighting Rig
    this.ambientLight = new THREE.AmbientLight(0xffdfb8, 0.52);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0xffe7c6, 0x382418, 0.55);
    this.scene.add(this.hemiLight);

    // Cool silver-blue moonlight streaming inward through the North bay window!
    this.moonDirLight = new THREE.DirectionalLight(0x8fb8ff, 0.95);
    this.moonDirLight.position.set(4, 9, -14);
    this.moonDirLight.target.position.set(0, 0.4, 0.5);
    this.scene.add(this.moonDirLight, this.moonDirLight.target);

    this.bindEvents();
    this.animate();
  }

  private setCameraFromLookAt(
    pos: THREE.Vector3,
    lookAt: THREE.Vector3,
    instant: boolean
  ): void {
    const dir = lookAt.clone().sub(pos).normalize();
    const newYaw = Math.atan2(-dir.x, -dir.z);
    const newPitch = Math.asin(Math.max(-0.85, Math.min(0.85, dir.y)));

    // Keep yaw continuous across +-PI so glides always take shortest arc
    let deltaYaw = newYaw - this.yaw;
    while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
    while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;

    this.targetCamPos.copy(pos);
    this.targetYaw = this.yaw + deltaYaw;
    this.targetPitch = newPitch;

    if (instant) {
      this.camPos.copy(pos);
      this.yaw = newYaw;
      this.targetYaw = newYaw;
      this.pitch = newPitch;
      this.targetPitch = newPitch;
      this.applyCameraTransform();
    }
  }

  private applyCameraTransform(): void {
    this.camera.position.copy(this.camPos);
    const euler = new THREE.Euler(this.pitch, this.yaw, 0, "YXZ");
    this.camera.quaternion.setFromEuler(euler);
  }

  public goToPreset(presetId: CameraPresetId): void {
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (this.hoveredId !== null) {
      this.hoveredId = null;
      this.callbacks.onHoverChange(null, 0, 0);
    }
    this.activePreset = presetId;
    this.callbacks.onPresetChange(presetId);
    this.setCameraFromLookAt(
      new THREE.Vector3(...preset.position),
      new THREE.Vector3(...preset.lookAt),
      false
    );
  }

  public toggleLights(): void {
    roomAudio.unlockAndStartAmbient();
    this.lightsOn = !this.lightsOn;
    this.interactives.setSwitchState(this.lightsOn);
    roomAudio.playLightSwitch(this.lightsOn);
    this.callbacks.onLightsChange(this.lightsOn);
    this.callbacks.onToast(
      this.lightsOn
        ? "Golden Hearth lights switched ON"
        : "Lights OFF · Look up at the vaulted ceiling constellations!"
    );
  }

  public triggerRedButton(): void {
    const now = performance.now();
    // Tiny 350ms mechanical bounce guard, otherwise ALWAYS re-pressable!
    if (now - this.lastRedButtonPressAt < 350) return;
    this.lastRedButtonPressAt = now;

    roomAudio.unlockAndStartAmbient();
    this.miraclePressCount += 1;
    this.miracleTimer = MIRACLE_DURATION_SEC;
    this.interactives.pressRedButton();
    this.fireplace.stoke();
    this.tree.triggerTrainWhistleBurst();
    roomAudio.playRedButtonMiracle(this.miraclePressCount);
    this.callbacks.onMiracleChange(true, this.miraclePressCount);
    this.callbacks.onToast(
      this.miraclePressCount === 1
        ? "Christmas Miracle activated! Watch the chandelier, snow, gift box & sky outside!"
        : `Christmas Miracle #${this.miraclePressCount} activated!`
    );
  }

  public toggleAudio(): void {
    const muted = roomAudio.toggleMute();
    this.callbacks.onAudioChange(muted);
    this.callbacks.onToast(
      muted ? "Room audio muted" : "Cozy hearth & music-box audio enabled"
    );
  }

  private handleInteractiveClick(id: string): void {
    roomAudio.unlockAndStartAmbient();
    switch (id) {
      case "lightSwitch":
        this.toggleLights();
        break;
      case "redButton":
        this.triggerRedButton();
        break;
      case "ledger":
        this.callbacks.onOpenBooking();
        break;
      case "telescope":
        this.goToPreset("window");
        this.callbacks.onToast("Gazing through the Alpine Observatory window");
        break;
      case "fireplace":
        this.fireplace.stoke();
        roomAudio.playFireStoke();
        this.callbacks.onToast("Hearth flames stoked — warm embers rise!");
        break;
      case "train":
        this.tree.triggerTrainWhistleBurst();
        roomAudio.playTrainWhistle();
        this.callbacks.onToast("All aboard the Suite 49 Christmas Express!");
        break;
      case "musicbox":
        this.toggleAudio();
        break;
    }
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    roomAudio.unlockAndStartAmbient();
    this.isDragging = true;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.pointerTravel = 0;
    this.renderer.domElement.setPointerCapture(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent) => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    if (this.isDragging) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.pointerTravel += Math.hypot(dx, dy);
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      if (this.pointerTravel > 4) {
        if (this.activePreset !== null) {
          this.activePreset = null;
          this.callbacks.onPresetChange(null);
        }
        this.targetYaw += dx * 0.0046;
        this.targetPitch = Math.max(
          -0.88,
          Math.min(0.88, this.targetPitch + dy * 0.0038)
        );
      }
      return;
    }

    // Hover raycast for interactive objects
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.allInteractiveMeshes, false);
    if (hits.length > 0) {
      const data = hits[0].object.userData as {
        interactiveId?: string;
        label?: string;
      };
      this.hoveredId = data.interactiveId ?? null;
      this.renderer.domElement.style.cursor = "pointer";
      this.callbacks.onHoverChange(data.label ?? null, e.clientX, e.clientY);
    } else {
      if (this.hoveredId !== null) {
        this.hoveredId = null;
        this.callbacks.onHoverChange(null, e.clientX, e.clientY);
      }
      this.renderer.domElement.style.cursor = "grab";
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.isDragging) return;
    this.isDragging = false;
    try {
      this.renderer.domElement.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    // Treat short pointer taps as clicks on 3D interactives!
    if (this.pointerTravel < 7) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const hits = this.raycaster.intersectObjects(
        this.allInteractiveMeshes,
        false
      );
      if (hits.length > 0) {
        const id = hits[0].object.userData?.interactiveId as string | undefined;
        if (id) {
          this.handleInteractiveClick(id);
        }
      }
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (this.activePreset !== null) {
      this.activePreset = null;
      this.callbacks.onPresetChange(null);
    }
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(
      this.camera.quaternion
    );
    forward.y = 0;
    if (forward.lengthSq() > 0.001) {
      forward.normalize();
      const step = -Math.sign(e.deltaY) * Math.min(0.65, Math.abs(e.deltaY) * 0.004);
      this.targetCamPos.addScaledVector(forward, step);
      this.clampRoomBounds(this.targetCamPos);
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    const key = e.key.toLowerCase();
    if (key === "l") {
      this.toggleLights();
      return;
    }
    if (
      ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(
        key
      )
    ) {
      this.keysDown.add(key);
      if (this.activePreset !== null) {
        this.activePreset = null;
        this.callbacks.onPresetChange(null);
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(e.key.toLowerCase());
  };

  private onResize = () => {
    if (this.disposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private clampRoomBounds(v: THREE.Vector3): void {
    v.x = Math.max(-3.25, Math.min(3.15, v.x));
    v.z = Math.max(-3.45, Math.min(3.55, v.z));
    v.y = Math.max(1.15, Math.min(2.75, v.y));
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.style.cursor = "grab";
    dom.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    dom.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("resize", this.onResize);
  }

  private animate = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    this.elapsed += dt;

    // 1. WASD / Arrow walking
    if (this.keysDown.size > 0) {
      const moveSpeed = 2.65 * dt;
      const forward = new THREE.Vector3(
        -Math.sin(this.yaw),
        0,
        -Math.cos(this.yaw)
      );
      const right = new THREE.Vector3(
        Math.cos(this.yaw),
        0,
        -Math.sin(this.yaw)
      );
      if (this.keysDown.has("w") || this.keysDown.has("arrowup")) {
        this.targetCamPos.addScaledVector(forward, moveSpeed);
      }
      if (this.keysDown.has("s") || this.keysDown.has("arrowdown")) {
        this.targetCamPos.addScaledVector(forward, -moveSpeed);
      }
      if (this.keysDown.has("d") || this.keysDown.has("arrowright")) {
        this.targetCamPos.addScaledVector(right, moveSpeed);
      }
      if (this.keysDown.has("a") || this.keysDown.has("arrowleft")) {
        this.targetCamPos.addScaledVector(right, -moveSpeed);
      }
      this.clampRoomBounds(this.targetCamPos);
    }

    // 2. Silky camera damping
    const damp = 1 - Math.exp(-7.5 * dt);
    this.camPos.lerp(this.targetCamPos, damp);
    this.yaw += (this.targetYaw - this.yaw) * damp;
    this.pitch += (this.targetPitch - this.pitch) * damp;
    this.applyCameraTransform();

    // 3. Smooth Lights ON/OFF filament transition + secret ceiling constellation glow!
    const targetLight = this.lightsOn ? 1.0 : 0.0;
    this.lightLevel += (targetLight - this.lightLevel) * Math.min(1, dt * 6.0);

    // 4. Red Button Miracle 12-second smooth envelope
    let miracleIntensity = 0;
    let miracleProgress = 0;
    if (this.miracleTimer > 0) {
      this.miracleTimer = Math.max(0, this.miracleTimer - dt);
      miracleProgress = 1 - this.miracleTimer / MIRACLE_DURATION_SEC;
      // Smooth ramp up in first 1.1s, radiant plateau, gentle ramp down in final 2.0s
      const fadeIn = Math.min(1, miracleProgress / 0.09);
      const fadeOut = Math.min(1, (1 - miracleProgress) / 0.17);
      miracleIntensity = fadeIn * fadeOut;

      if (this.miracleTimer === 0) {
        this.callbacks.onMiracleChange(false, this.miraclePressCount);
      }
    }

    // Update ambient & moonlight & hidden vaulted ceiling constellations!
    this.ambientLight.intensity = 0.16 + this.lightLevel * 0.42 + miracleIntensity * 0.18;
    this.hemiLight.intensity = 0.18 + this.lightLevel * 0.44 + miracleIntensity * 0.16;
    this.moonDirLight.intensity = 1.25 - this.lightLevel * 0.35 + miracleIntensity * 0.5;
    (this.arch.windowLightSpillMesh.material as THREE.MeshBasicMaterial).opacity =
      0.08 + (1 - this.lightLevel) * 0.18 + miracleIntensity * 0.14;

    // Hidden golden celestial constellations glow magically when lights are OFF OR during miracle!
    const starGlow =
      0.03 + (1 - this.lightLevel) * 1.08 + miracleIntensity * 0.95;
    for (const cMat of this.arch.ceilingConstellationMats) {
      cMat.emissiveIntensity = starGlow;
    }

    // 5. Update every animated 3D world module
    this.outside.update(this.elapsed, dt, miracleIntensity, miracleProgress);
    this.fireplace.update(this.elapsed, dt, miracleIntensity);
    this.tree.update(this.elapsed, dt, miracleIntensity);
    this.furniture.update(
      this.elapsed,
      dt,
      this.lightLevel,
      miracleIntensity,
      !roomAudio.isMuted()
    );
    this.interactives.update(this.elapsed, dt, this.lightsOn, miracleIntensity);

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);

    const dom = this.renderer.domElement;
    dom.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    dom.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("resize", this.onResize);

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry?.dispose();
        const mat = obj.material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => m.dispose());
        } else {
          mat?.dispose();
        }
      }
    });

    this.textures.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
