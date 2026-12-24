import * as THREE from "three";
import { RoomAudioEngine } from "./audio";
import { buildRoomFurniture, type FurnitureHandles } from "./buildFurniture";
import { buildRoomShell, type RoomShellHandles } from "./buildRoom";
import { createProceduralTextures, type ProceduralTextures } from "./textures";

export type CameraPresetId =
  | "overview"
  | "window"
  | "fireplace"
  | "tree"
  | "red-button"
  | "light-switch"
  | "desk"
  | "bed";

export interface SceneCallbacks {
  onLightsChange?: (lightsOn: boolean) => void;
  onSurpriseStateChange?: (active: boolean, count: number) => void;
  onHoverChange?: (label: string | null) => void;
  onOpenBooking?: () => void;
  onPresetChange?: (preset: CameraPresetId | null) => void;
}

const CAMERA_PRESETS: Record<CameraPresetId, { pos: [number, number, number]; lookAt: [number, number, number] }> = {
  overview: { pos: [2.45, 2.02, 3.25], lookAt: [-1.05, 1.32, -1.25] },
  window: { pos: [0.0, 1.78, -0.55], lookAt: [0.0, 2.35, -14.0] },
  fireplace: { pos: [-1.15, 1.48, 0.35], lookAt: [-4.1, 1.12, 0.0] },
  tree: { pos: [0.15, 1.65, -0.05], lookAt: [-2.68, 1.15, -2.58] },
  "red-button": { pos: [0.72, 1.52, 0.85], lookAt: [-0.25, 0.96, -0.35] },
  "light-switch": { pos: [-2.55, 1.46, 2.38], lookAt: [-4.15, 1.38, 2.15] },
  desk: { pos: [1.35, 1.66, 1.65], lookAt: [2.55, 0.9, 2.95] },
  bed: { pos: [0.42, 1.7, 1.25], lookAt: [2.95, 1.0, -0.35] },
};

const SURPRISE_DURATION = 12.5;
const ROOM_BOUNDS = { minX: -3.55, maxX: 3.55, minY: 0.68, maxY: 3.55, minZ: -3.45, maxZ: 3.65 };

export class RoomSceneController {
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private audio: RoomAudioEngine;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextures;
  private shell: RoomShellHandles;
  private furniture: FurnitureHandles;
  private interactables: THREE.Object3D[];

  private rafId: number | null = null;
  private clock = new THREE.Clock();
  private elapsed = 0;
  private disposed = false;

  // Lighting state
  private lightsOn = true;
  private lightLevel = 1.0;

  // Red button surprise state
  private surpriseActive = false;
  private surpriseElapsed = 0;
  private surpriseCount = 0;
  private magicStrength = 0;
  private buttonPressAnim = 0; // 1 -> 0 spring animation
  private trainAngle = 0;

  // Camera orbit & WASD navigation state
  private camPos = new THREE.Vector3(...CAMERA_PRESETS.overview.pos);
  private camLookAt = new THREE.Vector3(...CAMERA_PRESETS.overview.lookAt);
  private desiredPos = new THREE.Vector3(...CAMERA_PRESETS.overview.pos);
  private desiredLookAt = new THREE.Vector3(...CAMERA_PRESETS.overview.lookAt);

  private isDragging = false;
  private pointerDownPos = { x: 0, y: 0 };
  private lastPointerPos = { x: 0, y: 0 };
  private dragDistance = 0;
  private keysDown = new Set<string>();

  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private currentHoverLabel: string | null = null;

  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, audio: RoomAudioEngine, callbacks: SceneCallbacks) {
    this.container = container;
    this.audio = audio;
    this.callbacks = callbacks;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x091329);
    this.scene.fog = new THREE.FogExp2(0x0b162d, 0.015);

    this.camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 80);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      alpha: false,
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.touchAction = "none";

    // Build all procedural textures, room shell & furniture
    this.textures = createProceduralTextures();
    this.shell = buildRoomShell(this.scene, this.textures);
    this.furniture = buildRoomFurniture(this.scene, this.textures);
    this.interactables = [...this.furniture.interactables, ...this.shell.windowInteractables];

    this.bindEvents();
    this.animate();
  }

  public setPreset(preset: CameraPresetId): void {
    const p = CAMERA_PRESETS[preset];
    this.desiredPos.set(...p.pos);
    this.desiredLookAt.set(...p.lookAt);
    this.callbacks.onPresetChange?.(preset);
  }

  public toggleLights(): boolean {
    this.lightsOn = !this.lightsOn;
    this.audio.playLightSwitch(this.lightsOn);
    this.callbacks.onLightsChange?.(this.lightsOn);
    return this.lightsOn;
  }

  public getLightsOn(): boolean {
    return this.lightsOn;
  }

  public pressRedButton(): void {
    this.buttonPressAnim = 1.0;
    this.surpriseCount += 1;
    this.surpriseActive = true;
    this.surpriseElapsed = 0;
    this.audio.playRedButtonSurprise();
    this.callbacks.onSurpriseStateChange?.(true, this.surpriseCount);
  }

  public getSurpriseState(): { active: boolean; count: number } {
    return { active: this.surpriseActive, count: this.surpriseCount };
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    dom.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("resize", this.onResize);

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(this.container);
    }
  }

  private onResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.audio.unlockIfEnabled();
    this.isDragging = true;
    this.dragDistance = 0;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    this.lastPointerPos = { x: e.clientX, y: e.clientY };
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.disposed) return;
    if (this.isDragging) {
      const dx = e.clientX - this.lastPointerPos.x;
      const dy = e.clientY - this.lastPointerPos.y;
      this.lastPointerPos = { x: e.clientX, y: e.clientY };
      this.dragDistance += Math.hypot(dx, dy);

      if (this.dragDistance > 3) {
        this.callbacks.onPresetChange?.(null);
      }

      // Smooth first-person / room look-around rotation around current camera position
      const dir = new THREE.Vector3().subVectors(this.desiredLookAt, this.desiredPos);
      const dist = Math.max(dir.length(), 1.5);
      const spherical = new THREE.Spherical().setFromVector3(dir);
      spherical.theta -= dx * 0.0042;
      spherical.phi = THREE.MathUtils.clamp(spherical.phi - dy * 0.0036, 0.35, Math.PI - 0.35);
      dir.setFromSpherical(spherical).setLength(dist);
      this.desiredLookAt.copy(this.desiredPos).add(dir);
      return;
    }

    // Hover raycast only when pointer is over the canvas
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    ) {
      this.setHoverLabel(null);
      return;
    }

    const hit = this.raycastAt(e.clientX, e.clientY);
    const label = hit?.object.userData?.label ?? null;
    this.setHoverLabel(typeof label === "string" ? label : null);
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    this.isDragging = false;

    if (this.dragDistance < 6) {
      const hit = this.raycastAt(e.clientX, e.clientY);
      const action = hit?.object.userData?.interactable;
      if (action === "light-switch") {
        this.toggleLights();
      } else if (action === "red-button") {
        this.pressRedButton();
      } else if (action === "booking") {
        this.callbacks.onOpenBooking?.();
      } else if (action === "window") {
        this.setPreset("window");
      } else if (action === "tree") {
        this.setPreset("tree");
      }
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const forward = new THREE.Vector3().subVectors(this.desiredLookAt, this.desiredPos).normalize();
    const step = -Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY) * 0.004, 0.55);
    const nextPos = this.desiredPos.clone().addScaledVector(forward, step);
    this.clampPosition(nextPos);
    const delta = nextPos.clone().sub(this.desiredPos);
    this.desiredPos.copy(nextPos);
    this.desiredLookAt.add(delta);
    this.callbacks.onPresetChange?.(null);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    this.keysDown.add(e.key.toLowerCase());
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.key.toLowerCase());
  };

  private raycastAt(clientX: number, clientY: number): THREE.Intersection | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactables, false);
    return hits.length > 0 ? hits[0] : null;
  }

  private setHoverLabel(label: string | null): void {
    if (label === this.currentHoverLabel) return;
    this.currentHoverLabel = label;
    this.renderer.domElement.style.cursor = label ? "pointer" : "grab";
    this.callbacks.onHoverChange?.(label);
  }

  private clampPosition(v: THREE.Vector3): void {
    v.x = THREE.MathUtils.clamp(v.x, ROOM_BOUNDS.minX, ROOM_BOUNDS.maxX);
    v.y = THREE.MathUtils.clamp(v.y, ROOM_BOUNDS.minY, ROOM_BOUNDS.maxY);
    v.z = THREE.MathUtils.clamp(v.z, ROOM_BOUNDS.minZ, ROOM_BOUNDS.maxZ);
  }

  private updateKeyboardMovement(dt: number): void {
    if (this.keysDown.size === 0) return;

    const forward = new THREE.Vector3().subVectors(this.desiredLookAt, this.desiredPos);
    forward.y = 0;
    if (forward.lengthSq() < 0.0001) return;
    forward.normalize();

    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    const move = new THREE.Vector3();

    if (this.keysDown.has("w") || this.keysDown.has("arrowup")) move.add(forward);
    if (this.keysDown.has("s") || this.keysDown.has("arrowdown")) move.sub(forward);
    if (this.keysDown.has("d") || this.keysDown.has("arrowright")) move.add(right);
    if (this.keysDown.has("a") || this.keysDown.has("arrowleft")) move.sub(right);

    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(2.4 * dt);
      const nextPos = this.desiredPos.clone().add(move);
      this.clampPosition(nextPos);
      const applied = nextPos.clone().sub(this.desiredPos);
      this.desiredPos.copy(nextPos);
      this.desiredLookAt.add(applied);
      this.callbacks.onPresetChange?.(null);
    }
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = window.requestAnimationFrame(this.animate);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;
    const t = this.elapsed;

    // 1. Camera smooth damping & WASD walking
    this.updateKeyboardMovement(dt);
    const lerpAlpha = 1 - Math.exp(-dt * 5.8);
    this.camPos.lerp(this.desiredPos, lerpAlpha);
    this.camLookAt.lerp(this.desiredLookAt, lerpAlpha);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);

    // 2. Light Switch smooth lighting transition
    const targetLight = this.lightsOn ? 1.0 : 0.0;
    this.lightLevel = THREE.MathUtils.lerp(this.lightLevel, targetLight, 1 - Math.exp(-dt * 9.5));

    const targetLeverAngle = this.lightsOn ? -0.52 : 0.52;
    this.furniture.lightSwitchLever.rotation.x = THREE.MathUtils.lerp(
      this.furniture.lightSwitchLever.rotation.x,
      targetLeverAngle,
      1 - Math.exp(-dt * 16),
    );
    this.furniture.lightSwitchJewelMat.emissiveIntensity = 0.4 + this.lightLevel * 2.2;

    this.shell.chandelierLight.intensity = 18.0 * this.lightLevel;
    this.shell.fillLight.intensity = 6.5 * this.lightLevel;
    this.shell.ambientLight.intensity = 0.24 + 0.52 * this.lightLevel + this.magicStrength * 0.22;
    for (const bulb of this.shell.chandelierBulbs) {
      bulb.emissiveIntensity = 0.06 + 2.35 * this.lightLevel;
    }
    for (const bl of this.furniture.bedLampLights) {
      bl.intensity = 3.2 * this.lightLevel;
    }
    for (const sm of this.furniture.bedLampShadeMaterials) {
      sm.emissiveIntensity = 0.05 + 1.45 * this.lightLevel;
    }
    this.furniture.deskLampLight.intensity = 0.9 + 2.9 * this.lightLevel;

    // 3. Red Button physical press spring + Snowglobe Enchantment state machine
    if (this.buttonPressAnim > 0) {
      this.buttonPressAnim = Math.max(0, this.buttonPressAnim - dt * 2.4);
    }
    const pressOffset = Math.sin(this.buttonPressAnim * Math.PI) * 0.036;
    this.furniture.redButtonCap.position.y = this.furniture.redButtonBaseY - pressOffset;

    if (this.surpriseActive) {
      this.surpriseElapsed += dt;
      if (this.surpriseElapsed >= SURPRISE_DURATION) {
        this.surpriseActive = false;
        this.surpriseElapsed = 0;
        this.callbacks.onSurpriseStateChange?.(false, this.surpriseCount);
      }
    }

    // Smooth magic envelope: 0..1.2s ramp up, 1.2..10.0s full magic, 10.0..12.5s graceful fade out
    let targetMagic = 0;
    if (this.surpriseActive) {
      if (this.surpriseElapsed < 1.2) {
        targetMagic = this.surpriseElapsed / 1.2;
      } else if (this.surpriseElapsed < SURPRISE_DURATION - 2.4) {
        targetMagic = 1.0;
      } else {
        targetMagic = Math.max(0, (SURPRISE_DURATION - this.surpriseElapsed) / 2.4);
      }
    }
    this.magicStrength = THREE.MathUtils.lerp(this.magicStrength, targetMagic, 1 - Math.exp(-dt * 4.5));

    // Red button breathing pulse
    const btnPulse = 0.55 + 0.35 * Math.sin(t * (this.surpriseActive ? 8.0 : 2.6));
    this.furniture.redButtonCapMat.emissiveIntensity = btnPulse + this.magicStrength * 1.1;
    this.furniture.redButtonRingMat.emissiveIntensity = 0.35 + this.magicStrength * 1.6;

    // Conservatory Starlight Dome ceiling reveal
    this.shell.magicDomeMaterial.uniforms.uTime.value = t;
    this.shell.magicDomeMaterial.uniforms.uReveal.value = this.magicStrength;
    for (const ceilMat of this.shell.ceilingPanels) {
      ceilMat.opacity = 1.0 - this.magicStrength * 0.88;
    }

    // 4. Exterior Aurora, Stars, Falling Snow & Enchanted Flying Sleigh
    this.shell.auroraMaterial.uniforms.uTime.value = t;
    this.shell.auroraMaterial.uniforms.uIntensity.value = 0.68 + this.magicStrength * 0.95;
    this.shell.starfieldMaterial.uniforms.uTime.value = t;
    this.shell.starfieldMaterial.uniforms.uBoost.value = this.magicStrength;
    this.shell.moonlight.intensity = 0.95 + (1 - this.lightLevel) * 0.45 + this.magicStrength * 0.5;

    // Exterior snow drift
    const extPos = this.shell.exteriorSnow.points.geometry.attributes.position as THREE.BufferAttribute;
    const extVel = this.shell.exteriorSnow.velocities;
    for (let i = 0; i < extPos.count; i++) {
      let x = extPos.getX(i) + (extVel[i * 3] + Math.sin(t * 0.8 + i) * 0.14) * dt;
      let y = extPos.getY(i) + extVel[i * 3 + 1] * dt;
      const z = extPos.getZ(i) + extVel[i * 3 + 2] * dt;
      if (y < -0.5) {
        y = 9.0 + Math.random() * 1.5;
        x = (Math.random() - 0.5) * 16;
      }
      extPos.setXYZ(i, x, y, z);
    }
    extPos.needsUpdate = true;

    // Flying Sleigh & Reindeer gliding clearly across the arched window sky during the surprise!
    if (this.surpriseActive && this.surpriseElapsed > 0.25 && this.surpriseElapsed < SURPRISE_DURATION - 0.8) {
      this.shell.flyingSleigh.visible = true;
      const progress = (this.surpriseElapsed - 0.25) / (SURPRISE_DURATION - 1.3);
      const sx = THREE.MathUtils.lerp(-10.5, 10.5, progress);
      const sy = 3.55 + Math.sin(progress * Math.PI) * 1.25 + Math.sin(t * 5.0) * 0.14;
      this.shell.flyingSleigh.position.set(sx, sy, -14.2);
      this.shell.flyingSleigh.rotation.z = Math.cos(progress * Math.PI) * 0.1;
    } else {
      this.shell.flyingSleigh.visible = false;
    }

    // 5. Indoor Magic Golden Snow & Floating Lantern Orbs (Red Button Surprise)
    const indoorSnowMat = this.furniture.indoorMagicSnow.points.material as THREE.PointsMaterial;
    indoorSnowMat.opacity = this.magicStrength * 0.92;
    if (this.magicStrength > 0.01) {
      const mPos = this.furniture.indoorMagicSnow.points.geometry.attributes.position as THREE.BufferAttribute;
      const mVel = this.furniture.indoorMagicSnow.velocities;
      for (let i = 0; i < mPos.count; i++) {
        let x = mPos.getX(i) + (mVel[i * 3] + Math.sin(t * 1.4 + i * 0.7) * 0.18) * dt;
        let y = mPos.getY(i) + mVel[i * 3 + 1] * dt;
        let z = mPos.getZ(i) + (mVel[i * 3 + 2] + Math.cos(t * 1.2 + i * 0.5) * 0.18) * dt;
        if (y < 0.08) {
          y = 4.1 + Math.random() * 0.4;
          x = (Math.random() - 0.5) * 7.2;
          z = (Math.random() - 0.5) * 7.2;
        }
        mPos.setXYZ(i, x, y, z);
      }
      mPos.needsUpdate = true;
    }

    for (const lantern of this.furniture.floatingLanterns) {
      const show = this.magicStrength > 0.02;
      lantern.group.visible = show;
      if (show) {
        const orbitAngle = t * 0.32 + lantern.phase;
        const bob = Math.sin(t * 1.1 + lantern.phase) * 0.28;
        lantern.group.position.set(
          lantern.basePos.x + Math.cos(orbitAngle) * 0.3,
          lantern.basePos.y + bob + this.magicStrength * 0.45,
          lantern.basePos.z + Math.sin(orbitAngle) * 0.3,
        );
        lantern.group.rotation.y = t * 0.6 + lantern.phase;
        const orb = lantern.group.children[0] as THREE.Mesh;
        const halo = lantern.group.children[3] as THREE.Sprite;
        (orb.material as THREE.MeshBasicMaterial).opacity = this.magicStrength * 0.92;
        (halo.material as THREE.SpriteMaterial).opacity = this.magicStrength * 0.52;
      }
    }

    // 6. Fireplace Flickering Flames, Sparks & Warm Firelight
    for (const fm of this.furniture.flameMaterials) {
      fm.uniforms.uTime.value = t;
    }
    const flicker =
      1.0 +
      Math.sin(t * 11.3) * 0.09 +
      Math.sin(t * 19.7 + 1.4) * 0.06 +
      Math.cos(t * 6.2) * 0.05;
    this.furniture.fireLight.intensity = (13.5 + (1 - this.lightLevel) * 4.0) * flicker;
    this.furniture.emberMaterial.emissiveIntensity = 1.9 + Math.sin(t * 3.8) * 0.45;

    const spPos = this.furniture.fireSparks.points.geometry.attributes.position as THREE.BufferAttribute;
    const spVel = this.furniture.fireSparks.velocities;
    for (let i = 0; i < spPos.count; i++) {
      let x = spPos.getX(i) + spVel[i * 3] * dt;
      let y = spPos.getY(i) + spVel[i * 3 + 1] * dt;
      let z = spPos.getZ(i) + (spVel[i * 3 + 2] + Math.sin(t * 5 + i) * 0.08) * dt;
      if (y > 1.22) {
        y = 0.22 + Math.random() * 0.12;
        x = -3.86 + (Math.random() - 0.5) * 0.16;
        z = (Math.random() - 0.5) * 0.55;
      }
      spPos.setXYZ(i, x, y, z);
    }
    spPos.needsUpdate = true;

    // 7. Antique Mantel Clock ticking hands & swinging pendulum
    const now = new Date();
    const sec = now.getSeconds() + now.getMilliseconds() / 1000;
    const min = now.getMinutes() + sec / 60;
    const hr = (now.getHours() % 12) + min / 60;
    this.furniture.clockMinuteHand.rotation.x = -(min / 60) * Math.PI * 2;
    this.furniture.clockHourHand.rotation.x = -(hr / 12) * Math.PI * 2;
    this.furniture.clockPendulum.rotation.x = Math.sin(t * Math.PI) * 0.22;

    // 8. Hot Cocoa Steam Wisps on Window Seat
    this.shell.cocoaSteam.forEach((sp, idx) => {
      const cycle = (t * 0.35 + idx * 0.25) % 1;
      sp.position.y = 0.88 + cycle * 0.42;
      sp.position.x = 0.35 + Math.sin(t * 2.2 + idx * 1.7) * 0.04;
      const sc = 0.09 + cycle * 0.14;
      sp.scale.set(sc, sc, 1);
      (sp.material as THREE.SpriteMaterial).opacity = Math.sin(cycle * Math.PI) * 0.26;
    });

    // 9. Christmas Tree Twinkling Lights & Miniature Clockwork Steam Train
    const symphonyPalette = [0xffcf5c, 0x3be8b0, 0xff4d5e, 0x7ec8ff];
    this.furniture.treeFairyMaterials.forEach((mat, idx) => {
      const tw = 0.55 + 0.45 * Math.sin(t * (2.6 + idx * 0.7) + idx * 1.9);
      mat.emissiveIntensity = 1.4 + tw * 1.8 + this.magicStrength * 1.8;
      if (this.magicStrength > 0.05) {
        const colIdx = (Math.floor(t * 2.4) + idx) % symphonyPalette.length;
        mat.emissive.lerp(new THREE.Color(symphonyPalette[colIdx]), dt * 5.0);
      } else {
        mat.emissive.lerp(new THREE.Color(0xffc45c), dt * 3.0);
      }
    });
    this.furniture.treeStarMaterial.emissiveIntensity = 2.4 + Math.sin(t * 3.5) * 0.5 + this.magicStrength * 2.4;
    this.furniture.treeStarLight.intensity = 5.0 + this.magicStrength * 5.5;

    // Train chugs gently normally, and kicks into cheerful festive overdrive during surprise!
    const trainSpeed = 0.52 + this.magicStrength * 1.35;
    this.trainAngle += dt * trainSpeed;
    this.furniture.trainPivot.rotation.y = this.trainAngle;

    // Train smokestack steam puffs in world space
    const stackWorldX = -2.68 + Math.cos(-this.trainAngle) * 1.14;
    const stackWorldZ = -2.58 + Math.sin(-this.trainAngle) * 1.14;
    this.furniture.trainSteamSprites.forEach((sp, idx) => {
      const cyc = (t * (0.9 + this.magicStrength * 1.2) + idx * 0.25) % 1;
      sp.position.set(
        stackWorldX + Math.sin(t * 3 + idx) * 0.03,
        0.24 + cyc * (0.34 + this.magicStrength * 0.2),
        stackWorldZ + Math.cos(t * 3 + idx) * 0.03,
      );
      const sc = 0.05 + cyc * 0.11;
      sp.scale.set(sc, sc, 1);
      (sp.material as THREE.SpriteMaterial).opacity = Math.sin(cyc * Math.PI) * (0.32 + this.magicStrength * 0.25);
    });

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const dom = this.renderer.domElement;
    dom.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    dom.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("resize", this.onResize);
    this.resizeObserver?.disconnect();

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          m.dispose();
        }
      }
    });
    this.textures.dispose();
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
