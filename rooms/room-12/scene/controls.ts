import * as THREE from "three";

const EYE = 1.62;
const RADIUS = 0.26;
const SPEED = 1.7;

// Furniture as [minX, maxX, minZ, maxZ].
const OBSTACLES: [number, number, number, number][] = [
  [-3.6, -1.3, -1.58, 0.36], // bed
  [-3.6, -2.98, 0.48, 1.02], // nightstand
  [-3.28, -2.74, -2.38, -1.84], // bonsai
  [2.82, 3.6, -1.28, 0.38], // desk
  [2.12, 2.64, -0.68, -0.16], // chair
  [3.18, 3.6, 0.74, 2.22], // bookshelf
  [2.4, 3.05, 2.3, 2.95], // gramophone
  [-1.8, 1.8, -3.2, -2.6], // window seat
  [1.7, 2.14, -2.54, -2.1], // button
  [-2.8, -1.9, 0.68, 1.22], // trunk
  [-2.64, -2.08, 2.54, 3.1], // helmet
  [-2.24, -1.66, -2.6, -2.02], // telescope
];

function clampToRoom(x: number, z: number): [number, number] {
  x = THREE.MathUtils.clamp(x, -3.6 + RADIUS, 3.6 - RADIUS);
  z = THREE.MathUtils.clamp(z, -3.2 + RADIUS, 3.4 - RADIUS);
  // the four cut corners
  for (const [sx, sz, limit] of [[1, -1, 5.8], [-1, -1, 5.8], [1, 1, 6.0], [-1, 1, 6.0]]) {
    const over = x * sx + z * sz - (limit - RADIUS * Math.SQRT2);
    if (over > 0) {
      x -= (sx * over) / 2;
      z -= (sz * over) / 2;
    }
  }
  return [x, z];
}

function blocked(x: number, z: number) {
  return OBSTACLES.some(
    ([x0, x1, z0, z1]) => x > x0 - RADIUS && x < x1 + RADIUS && z > z0 - RADIUS && z < z1 + RADIUS,
  );
}

type Pose = { position: THREE.Vector3; yaw: number; pitch: number; fov: number };

export class Controls {
  yaw = 0;
  pitch = 0.04;
  position = new THREE.Vector3(0.25, EYE, 2.55);
  fov = 68;
  /** Set while sitting, lying or looking through the telescope. */
  seated: null | { back: Pose; lookOnly: boolean } = null;
  onStep: () => void = () => {};
  onStandUp: () => void = () => {};
  onClick: (x: number, y: number) => void = () => {};
  enabled = true;

  private keys = new Set<string>();
  private drag: null | { x: number; y: number; moved: number; id: number } = null;
  private target: THREE.Vector3 | null = null;
  private flight: null | { from: Pose; to: Pose; t: number; duration: number } = null;
  private bob = 0;
  private stuck = 0;
  private cleanup: (() => void)[] = [];

  constructor(element: HTMLElement) {
    const listen = <K extends keyof WindowEventMap>(
      target: Window | HTMLElement,
      type: K,
      handler: (event: WindowEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      target.addEventListener(type, handler as EventListener, options);
      this.cleanup.push(() => target.removeEventListener(type, handler as EventListener, options));
    };

    listen(element, "pointerdown", (e) => {
      if (e.button !== 0) return;
      this.drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
      element.setPointerCapture(e.pointerId);
    });
    listen(element, "pointermove", (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      const dx = e.clientX - this.drag.x;
      const dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      this.drag.moved += Math.abs(dx) + Math.abs(dy);
      if (this.drag.moved > 4) {
        this.flight = null;
        const speed = 0.0031 * (this.fov / 68);
        this.yaw += dx * speed;
        this.pitch = THREE.MathUtils.clamp(this.pitch + dy * speed, -1.3, 1.45);
      }
    });
    listen(element, "pointerup", (e) => {
      if (this.drag && this.drag.moved < 7) this.onClick(e.clientX, e.clientY);
      this.drag = null;
    });
    listen(element, "pointercancel", () => (this.drag = null));
    listen(
      element,
      "wheel",
      (e) => {
        e.preventDefault();
        this.fov = THREE.MathUtils.clamp(this.fov + e.deltaY * 0.03, 34, 78);
      },
      { passive: false },
    );
    listen(window, "keydown", (e) => {
      const el = e.target as HTMLElement;
      if (el?.closest?.("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^(Key[WASDQE]|Arrow)/.test(e.code)) {
        this.keys.add(e.code);
        e.preventDefault();
      }
    });
    listen(window, "keyup", (e) => this.keys.delete(e.code));
    listen(window, "blur", () => this.keys.clear());
  }

  get dragging() {
    return !!this.drag && this.drag.moved >= 7;
  }

  private pose(): Pose {
    return { position: this.position.clone(), yaw: this.yaw, pitch: this.pitch, fov: this.fov };
  }

  flyTo(position: THREE.Vector3, yaw: number, pitch: number, fov = this.fov, duration = 1.4) {
    // turn the short way round
    const delta = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.flight = { from: this.pose(), to: { position: position.clone(), yaw: this.yaw + delta, pitch, fov }, t: 0, duration };
    this.target = null;
  }

  lookAt(position: THREE.Vector3, point: THREE.Vector3, fov = this.fov, duration = 1.4) {
    const d = point.clone().sub(position);
    this.flyTo(position, Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)), fov, duration);
  }

  sit(position: THREE.Vector3, point: THREE.Vector3, fov = 68, lookOnly = false) {
    const back = this.seated?.back ?? this.pose();
    this.seated = { back, lookOnly };
    this.lookAt(position, point, fov);
  }

  stand() {
    if (!this.seated) return;
    const { back } = this.seated;
    this.seated = null;
    this.flyTo(back.position, this.yaw, THREE.MathUtils.clamp(this.pitch, -0.4, 0.4), back.fov, 0.9);
    this.onStandUp();
  }

  walkTo(x: number, z: number) {
    if (this.seated) this.stand();
    const [cx, cz] = clampToRoom(x, z);
    this.target = new THREE.Vector3(cx, EYE, cz);
    this.stuck = 0;
  }

  update(dt: number, camera: THREE.PerspectiveCamera) {
    let forward = 0;
    let side = 0;
    if (this.enabled) {
      const k = this.keys;
      forward = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
      side = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
      this.yaw += ((k.has("KeyQ") ? 1 : 0) - (k.has("KeyE") ? 1 : 0)) * dt * 1.8;
    }
    if ((forward || side) && this.seated) this.stand();

    if (this.flight && !(forward || side)) {
      const f = this.flight;
      f.t = Math.min(f.t + dt / f.duration, 1);
      const e = f.t * f.t * (3 - 2 * f.t);
      this.position.lerpVectors(f.from.position, f.to.position, e);
      this.yaw = THREE.MathUtils.lerp(f.from.yaw, f.to.yaw, e);
      this.pitch = THREE.MathUtils.lerp(f.from.pitch, f.to.pitch, e);
      this.fov = THREE.MathUtils.lerp(f.from.fov, f.to.fov, e);
      if (f.t >= 1) this.flight = null;
    } else {
      let dx = 0;
      let dz = 0;
      if (forward || side) {
        this.flight = null;
        this.target = null;
        const length = Math.hypot(forward, side);
        const sin = Math.sin(this.yaw);
        const cos = Math.cos(this.yaw);
        dx = ((-sin * forward + cos * side) / length) * SPEED * dt;
        dz = ((-cos * forward - sin * side) / length) * SPEED * dt;
      } else if (this.target) {
        const tx = this.target.x - this.position.x;
        const tz = this.target.z - this.position.z;
        const distance = Math.hypot(tx, tz);
        if (distance < 0.05 || this.stuck > 0.5) this.target = null;
        else {
          const step = Math.min(SPEED * dt, distance);
          dx = (tx / distance) * step;
          dz = (tz / distance) * step;
        }
      }
      if (dx || dz) {
        const before = this.position.clone();
        // slide along whatever is in the way
        let [x, z] = clampToRoom(this.position.x + dx, this.position.z);
        const free = !blocked(this.position.x, this.position.z);
        if (!free || !blocked(x, z)) this.position.x = x;
        [x, z] = clampToRoom(this.position.x, this.position.z + dz);
        if (!free || !blocked(x, z)) this.position.z = z;
        const moved = before.distanceTo(this.position);
        if (moved < dt * 0.15) this.stuck += dt;
        else this.stuck = 0;
        const previous = this.bob;
        this.bob += moved * 3.9;
        if (Math.floor(previous / Math.PI) !== Math.floor(this.bob / Math.PI)) this.onStep();
        this.position.y += (EYE - this.position.y) * Math.min(1, dt * 6);
      }
    }

    camera.position.copy(this.position);
    if (!this.seated) camera.position.y += Math.sin(this.bob * 2) * 0.012;
    camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
    if (Math.abs(camera.fov - this.fov) > 0.01) {
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }
  }

  dispose() {
    this.cleanup.forEach((fn) => fn());
  }
}
