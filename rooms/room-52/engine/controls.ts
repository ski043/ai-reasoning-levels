// Looking around (drag), walking (WASD / arrows), zooming (wheel) and gliding to
// preset views. No pointer lock, so it works inside an iframe.

import * as THREE from "three";
import type { V3 } from "./assets";

const EYE = 1.55;
const RADIUS = 0.2;
const SPEED = 1.55;

export interface View {
  position: V3;
  target: V3;
  fov?: number;
}

export const VIEWS: Record<string, View> = {
  door: { position: [-2.35, 1.66, 2.3], target: [0.5, 1.05, -0.9], fov: 62 },
  room: { position: [0.02, 1.55, 2.45], target: [0.16, 1.2, -1.0], fov: 60 },
  window: { position: [-0.1, 1.5, -1.35], target: [-0.05, 1.42, -4.0], fov: 60 },
  // from the side the little cabin's window faces, so you can see into it
  globe: { position: [1.38, 1.3, -0.05], target: [0.64, 1.04, -0.1], fov: 42 },
  fire: { position: [0.55, 1.45, 0.95], target: [2.75, 1.05, -0.35], fov: 55 },
  desk: { position: [-1.95, 1.55, -1.15], target: [-2.48, 1.2, -2.7], fov: 58 },
  cat: { position: [1.55, 1.7, -0.55], target: [2.63, 1.62, -0.72], fov: 38 },
  painting: { position: [0.06, 1.66, 1.35], target: [0.05, 1.7, 2.8], fov: 45 },
  door_close: { position: [-1.5, 1.5, 1.72], target: [-3.2, 1.35, 1.72], fov: 55 },
  tree: { position: [1.6, 1.55, 0.35], target: [1.95, 0.25, -1.45], fov: 56 },
};

interface Glide {
  from: { p: THREE.Vector3; yaw: number; pitch: number; fov: number };
  to: { p: THREE.Vector3; yaw: number; pitch: number; fov: number };
  t: number;
  duration: number;
}

export class Controls {
  readonly position = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  fov = 60;
  enabled = true;
  /** Where the pointer is, in normalised device coordinates (or null). */
  pointer: THREE.Vector2 | null = null;
  pointerMoved = false;

  private element: HTMLElement;
  private colliders: [number, number, number, number][];
  private keys = new Set<string>();
  private drag: { id: number; x: number; y: number; travelled: number } | null = null;
  private glide: Glide | null = null;
  private bob = 0;
  private onClick: (ndc: THREE.Vector2) => void;
  private onMoveStart: () => void;
  private abort = new AbortController();

  constructor(
    element: HTMLElement,
    colliders: [number, number, number, number][],
    onClick: (ndc: THREE.Vector2) => void,
    onMoveStart: () => void,
  ) {
    this.element = element;
    this.colliders = colliders;
    this.onClick = onClick;
    this.onMoveStart = onMoveStart;
    this.jump(VIEWS.door);
    const options = { signal: this.abort.signal };
    element.addEventListener("pointerdown", this.down, options);
    element.addEventListener("pointermove", this.move, options);
    element.addEventListener("pointerup", this.upHandler, options);
    element.addEventListener("pointercancel", () => (this.drag = null), options);
    element.addEventListener("pointerleave", () => { this.pointer = null; this.pointerMoved = true; }, options);
    element.addEventListener("wheel", this.wheel, { ...options, passive: false });
    window.addEventListener("keydown", this.keyDown, options);
    window.addEventListener("keyup", (e) => this.keys.delete(e.code), options);
    window.addEventListener("blur", () => this.keys.clear(), options);
  }

  dispose(): void {
    this.abort.abort();
  }

  private ndc(e: PointerEvent): THREE.Vector2 {
    const box = this.element.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1);
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    this.element.focus({ preventScroll: true });
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, travelled: 0 };
    try {
      this.element.setPointerCapture(e.pointerId);
    } catch {
      // synthetic events have no active pointer
    }
  };

  private move = (e: PointerEvent) => {
    this.pointer = this.ndc(e);
    this.pointerMoved = true;
    if (!this.drag || this.drag.id !== e.pointerId) return;
    const dx = e.clientX - this.drag.x;
    const dy = e.clientY - this.drag.y;
    this.drag.x = e.clientX;
    this.drag.y = e.clientY;
    this.drag.travelled += Math.abs(dx) + Math.abs(dy);
    if (!this.enabled || this.drag.travelled < 5) return;
    this.interrupt();
    const k = (this.fov / 60) * (2.6 / this.element.clientHeight);
    this.yaw += dx * k;
    this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch + dy * k));
  };

  private upHandler = (e: PointerEvent) => {
    const drag = this.drag;
    this.drag = null;
    if (!drag || drag.id !== e.pointerId) return;
    if (drag.travelled < 8 && this.enabled) this.onClick(this.ndc(e));
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!this.enabled) return;
    this.interrupt();
    this.fov = Math.max(28, Math.min(72, this.fov + Math.sign(e.deltaY) * Math.min(6, Math.abs(e.deltaY) * 0.04)));
  };

  private keyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^(Key[WASDQE]|Arrow(Up|Down|Left|Right))$/.test(e.code)) {
      e.preventDefault();
      this.keys.add(e.code);
    }
  };

  private interrupt(): void {
    if (this.glide) {
      this.glide = null;
    }
    this.onMoveStart();
  }

  private pose(view: View) {
    const p = new THREE.Vector3(...view.position);
    const d = new THREE.Vector3(...view.target).sub(p);
    return { p, yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)), fov: view.fov ?? 60 };
  }

  jump(view: View): void {
    const pose = this.pose(view);
    this.position.copy(pose.p);
    this.yaw = pose.yaw;
    this.pitch = pose.pitch;
    this.fov = pose.fov;
    this.glide = null;
  }

  goTo(view: View, duration = 1.5): void {
    const to = this.pose(view);
    // take the short way round
    to.yaw = this.yaw + Math.atan2(Math.sin(to.yaw - this.yaw), Math.cos(to.yaw - this.yaw));
    this.glide = {
      from: { p: this.position.clone(), yaw: this.yaw, pitch: this.pitch, fov: this.fov },
      to,
      t: 0,
      duration,
    };
  }

  /** Walks towards a spot on the floor, keeping the direction of view. */
  stepTo(x: number, z: number): void {
    const [cx, cz] = this.collide(x, z);
    const distance = Math.hypot(cx - this.position.x, cz - this.position.z);
    this.glide = {
      from: { p: this.position.clone(), yaw: this.yaw, pitch: this.pitch, fov: this.fov },
      to: { p: new THREE.Vector3(cx, EYE, cz), yaw: this.yaw, pitch: this.pitch, fov: this.fov },
      t: 0,
      duration: 0.45 + distance * 0.35,
    };
  }

  private collide(x: number, z: number): [number, number] {
    const limitX = 3.2 - 0.24;
    const limitZ = 2.8 - 0.24;
    x = Math.max(-limitX, Math.min(limitX, x));
    z = Math.max(-limitZ, Math.min(limitZ, z));
    for (let pass = 0; pass < 2; pass++) {
      for (const [x0, z0, x1, z1] of this.colliders) {
        const nx = Math.max(x0, Math.min(x1, x));
        const nz = Math.max(z0, Math.min(z1, z));
        const dx = x - nx;
        const dz = z - nz;
        const d = Math.hypot(dx, dz);
        if (d >= RADIUS) continue;
        if (d > 1e-5) {
          x = nx + (dx / d) * RADIUS;
          z = nz + (dz / d) * RADIUS;
        } else {
          // inside the box: leave by the nearest side
          const exits = [
            [x - x0, x0 - RADIUS, z],
            [x1 - x, x1 + RADIUS, z],
            [z - z0, x, z0 - RADIUS],
            [z1 - z, x, z1 + RADIUS],
          ].filter(([, ex, ez]) => Math.abs(ex) <= limitX && Math.abs(ez) <= limitZ);
          exits.sort((a, b) => a[0] - b[0]);
          if (exits[0]) [, x, z] = exits[0];
        }
      }
    }
    return [x, z];
  }

  update(dt: number): void {
    if (this.glide) {
      const g = this.glide;
      g.t += dt / g.duration;
      const k = g.t >= 1 ? 1 : g.t * g.t * g.t * (g.t * (g.t * 6 - 15) + 10);
      this.position.lerpVectors(g.from.p, g.to.p, k);
      this.yaw = g.from.yaw + (g.to.yaw - g.from.yaw) * k;
      this.pitch = g.from.pitch + (g.to.pitch - g.from.pitch) * k;
      this.fov = g.from.fov + (g.to.fov - g.from.fov) * k;
      if (g.t >= 1) this.glide = null;
    }
    if (!this.enabled || this.keys.size === 0) return;
    const turn = (this.keys.has("ArrowLeft") || this.keys.has("KeyQ") ? 1 : 0) - (this.keys.has("ArrowRight") || this.keys.has("KeyE") ? 1 : 0);
    const forward = (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) - (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
    const strafe = (this.keys.has("KeyD") ? 1 : 0) - (this.keys.has("KeyA") ? 1 : 0);
    if (turn || forward || strafe) this.interrupt();
    this.yaw += turn * dt * 1.7;
    if (!forward && !strafe) return;
    const length = Math.hypot(forward, strafe);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const step = (SPEED * dt) / length;
    const [x, z] = this.collide(
      this.position.x + (-sin * forward + cos * strafe) * step,
      this.position.z + (-cos * forward - sin * strafe) * step,
    );
    this.position.x = x;
    this.position.z = z;
    this.bob += dt * 7.5;
    this.position.y += (EYE + Math.sin(this.bob) * 0.014 - this.position.y) * Math.min(1, dt * 8);
  }

  apply(camera: THREE.PerspectiveCamera): void {
    camera.position.copy(this.position);
    camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
  }
}
