import * as THREE from "three";
import { type Ground, type Plan, type Spot, groundAt } from "./plan";
import { clamp01 } from "./time";

export interface Thing {
  id: string;
  /** What the pointer says. Null means there is nothing to do right now. */
  label: () => string | null;
  box: () => THREE.Box3;
  /** Where to stand to use it. Without a place it works from anywhere in sight. */
  stand?: Spot;
  reach: number;
  use: () => void;
}

export const EYE = 1.64;
const LOOK_LIMIT = 1.35;

/** Walking and looking with mouse, touch or keys. Works inside an iframe, without capturing the pointer. */
export class Walker {
  readonly body = new THREE.Vector3(0, 0, 1.85);
  yaw = 0;
  pitch = 0.12;
  /** When set, the camera belongs to someone else, and only looking around works. */
  held = false;
  sensitivity = 1;
  enabled = false;
  calm = false;
  onHover: (label: string | null, x: number, y: number) => void = () => {};
  onStep: (ground: Ground) => void = () => {};
  onEscape: () => void = () => {};
  private readonly keys = new Set<string>();
  private readonly speed = new THREE.Vector2();
  private turn = 0;
  private spinYaw = 0;
  private spinPitch = 0;
  private way: Spot[] = [];
  private arrive: (() => void) | null = null;
  private face: { yaw: number; pitch: number } | null = null;
  private stride = 0;
  private bob = 0;
  private drag: { id: number; x: number; y: number; far: number; at: number } | null = null;
  private pointer: { x: number; y: number } | null = null;
  private readonly ray = new THREE.Raycaster();
  private readonly abort = new AbortController();
  readonly marker: THREE.Mesh;
  private mark = 0;

  constructor(private readonly element: HTMLElement, private readonly camera: THREE.PerspectiveCamera, private readonly plan: Plan, private readonly things: Thing[]) {
    const signal = this.abort.signal;
    element.addEventListener("pointerdown", this.down, { signal });
    element.addEventListener("pointermove", this.move, { signal });
    element.addEventListener("pointerup", this.up, { signal });
    element.addEventListener("pointercancel", () => { this.drag = null; }, { signal });
    element.addEventListener("pointerleave", () => { this.pointer = null; this.onHover(null, 0, 0); }, { signal });
    window.addEventListener("keydown", this.key, { signal });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code), { signal });
    window.addEventListener("blur", () => this.keys.clear(), { signal });
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.13, 0.155, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.0, 0.45), transparent: true, opacity: 0, depthWrite: false }),
    );
    this.marker.renderOrder = 9;
  }

  private readonly key = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Somebody writing their name in the book is not walking around.
    if (e.target instanceof Element && e.target.closest(".desk, input")) return;
    if (e.code === "Escape") {
      this.onEscape();
      return;
    }
    if (!this.enabled) return;
    if (/^(Arrow(Up|Down|Left|Right)|Key[WASDQE]|Shift(Left|Right))$/.test(e.code)) {
      if (e.code === "KeyE" && !e.repeat) {
        const thing = this.look(0, 0);
        if (thing) this.approach(thing);
      }
      this.keys.add(e.code);
      if (e.code.startsWith("Arrow")) e.preventDefault();
      this.stop();
    } else if ((e.code === "Enter" || e.code === "Space") && e.target === this.element) {
      const thing = this.look(0, 0);
      if (thing) this.approach(thing);
      e.preventDefault();
    }
  };

  private readonly down = (e: PointerEvent): void => {
    this.element.focus({ preventScroll: true });
    if (!this.enabled || e.button !== 0) return;
    this.element.setPointerCapture(e.pointerId);
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0, at: performance.now() };
    this.spinYaw = this.spinPitch = 0;
  };

  private readonly move = (e: PointerEvent): void => {
    this.pointer = { x: e.clientX, y: e.clientY };
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.far += Math.abs(dx) + Math.abs(dy);
    d.x = e.clientX;
    d.y = e.clientY;
    if (d.far < 5) return;
    // The picture follows the hand, as if it were pulled.
    const k = (this.camera.fov / 60) * 0.0034 * this.sensitivity;
    this.yaw += dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * k, -LOOK_LIMIT, LOOK_LIMIT);
    this.spinYaw = dx * k * 60 * 0.35;
    this.spinPitch = dy * k * 60 * 0.35;
    this.face = null;
  };

  private readonly up = (e: PointerEvent): void => {
    const d = this.drag;
    this.drag = null;
    if (!d || d.id !== e.pointerId) return;
    if (d.far >= 5 || performance.now() - d.at > 600) return;
    this.spinYaw = this.spinPitch = 0;
    const [x, y] = this.normal(e.clientX, e.clientY);
    const thing = this.look(x, y);
    if (thing) {
      this.approach(thing);
      return;
    }
    if (this.held) return;
    const hit = this.ground(x, y);
    if (hit) this.goTo(hit);
  };

  private normal(x: number, y: number): [number, number] {
    const r = this.element.getBoundingClientRect();
    return [((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2];
  }

  /** The thing under a point of the screen. */
  private look(x: number, y: number): Thing | null {
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    let best: Thing | null = null;
    let least = Infinity;
    const hit = new THREE.Vector3();
    const outside = this.camera.position.z < -4.75;
    for (const thing of this.things) {
      if (thing.label() === null) continue;
      const box = thing.box();
      if (!this.ray.ray.intersectBox(box, hit)) continue;
      const far = hit.distanceTo(this.ray.ray.origin);
      // Not through the wall.
      const beyond = (box.min.z + box.max.z) / 2 < -4.75;
      if (beyond !== outside && !thing.id.startsWith("door") && !this.throughDoor(hit)) continue;
      if (far < least) {
        least = far;
        best = thing;
      }
    }
    return best;
  }

  private throughDoor(hit: THREE.Vector3): boolean {
    const o = this.ray.ray.origin;
    const k = (-4.75 - o.z) / (hit.z - o.z);
    const x = o.x + (hit.x - o.x) * k;
    return Math.abs(Math.abs(x) - 3.75) < 0.75;
  }

  private ground(x: number, y: number): Spot | null {
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const { origin, direction } = this.ray.ray;
    if (direction.y > -0.02) return null;
    const k = -origin.y / direction.y;
    const hit = { x: origin.x + direction.x * k, z: origin.z + direction.z * k };
    if (Math.abs(hit.x) > 5.6 || hit.z > 4.6 || hit.z < -7.3) return null;
    return hit;
  }

  stop(): void {
    this.way = [];
    this.arrive = null;
    this.face = null;
  }

  goTo(goal: Spot, then?: () => void, face?: { yaw: number; pitch: number }): void {
    this.stop();
    this.way = this.plan.route({ x: this.body.x, z: this.body.z }, goal);
    this.arrive = then ?? null;
    this.face = face ?? null;
    const end = this.way[this.way.length - 1];
    if (end && !then) {
      this.marker.position.set(end.x, end.z < -4.8 ? 0.045 : 0.022, end.z);
      this.mark = 1;
    }
    if (!this.way.length) this.finish();
  }

  /** Uses a thing, after walking to it if it is out of reach. */
  approach(thing: Thing): void {
    const centre = thing.box().getCenter(new THREE.Vector3());
    const far = Math.hypot(centre.x - this.camera.position.x, centre.z - this.camera.position.z);
    if (far <= thing.reach || !thing.stand || this.held) {
      thing.use();
      return;
    }
    this.goTo(thing.stand, thing.use, this.facing(thing.stand, centre));
  }

  facing(from: Spot, target: THREE.Vector3): { yaw: number; pitch: number } {
    const dx = target.x - from.x;
    const dz = target.z - from.z;
    return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(target.y - EYE, Math.hypot(dx, dz)) };
  }

  private finish(): void {
    const then = this.arrive;
    this.arrive = null;
    this.way = [];
    then?.();
  }

  jump(spot: Spot, yaw: number, pitch: number): void {
    this.stop();
    this.body.set(spot.x, 0, spot.z);
    this.yaw = yaw;
    this.pitch = pitch;
    this.speed.set(0, 0);
    this.spinYaw = this.spinPitch = 0;
  }

  update(dt: number): void {
    const k = this.keys;
    const has = (...codes: string[]) => codes.some((c) => k.has(c));
    const ahead = (has("KeyW", "ArrowUp") ? 1 : 0) - (has("KeyS", "ArrowDown") ? 1 : 0);
    const right = (has("KeyD") ? 1 : 0) - (has("KeyA") ? 1 : 0);
    const turning = (has("ArrowLeft", "KeyQ") ? 1 : 0) - (has("ArrowRight") ? 1 : 0);
    this.turn += (turning - this.turn) * (1 - Math.exp(-dt * 10));
    this.yaw += this.turn * dt * 1.9 * (this.camera.fov / 60);

    // A little momentum after letting go of the picture.
    if (!this.drag && !this.calm) {
      this.yaw += this.spinYaw * dt;
      this.pitch = THREE.MathUtils.clamp(this.pitch + this.spinPitch * dt, -LOOK_LIMIT, LOOK_LIMIT);
    }
    const fade = Math.exp(-dt * 7);
    this.spinYaw *= fade;
    this.spinPitch *= fade;

    const wish = new THREE.Vector2();
    const pace = has("ShiftLeft", "ShiftRight") ? 3.2 : 1.9;
    if (!this.held && this.enabled) {
      if (ahead || right) {
        const s = Math.sin(this.yaw);
        const c = Math.cos(this.yaw);
        wish.set(-s * ahead + c * right, -c * ahead - s * right).normalize().multiplyScalar(pace);
      } else if (this.way.length) {
        const next = this.way[0];
        const dx = next.x - this.body.x;
        const dz = next.z - this.body.z;
        const d = Math.hypot(dx, dz);
        const lastOne = this.way.length === 1;
        if (d < (lastOne ? 0.05 : 0.16)) {
          this.way.shift();
          if (!this.way.length) this.finish();
        } else {
          const total = this.way.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - this.way[i - 1].x, p.z - this.way[i - 1].z) : d), 0);
          wish.set(dx, dz).multiplyScalar((Math.min(2.3, 0.35 + total * 2.0)) / d);
          // Look where the way leads, then at the goal.
          const target = this.face && total < 1.6 ? this.face.yaw : this.face ? Math.atan2(-dx, -dz) : null;
          if (target !== null) this.aim(target, this.face && total < 1.6 ? this.face.pitch : 0, dt, 3.2);
        }
      } else if (this.face) {
        this.aim(this.face.yaw, this.face.pitch, dt, 4.5);
        if (Math.abs(angle(this.face.yaw - this.yaw)) + Math.abs(this.face.pitch - this.pitch) < 0.012) this.face = null;
      }
    }
    this.speed.lerp(wish, 1 - Math.exp(-dt * (wish.lengthSq() > this.speed.lengthSq() ? 9 : 12)));
    const before = { x: this.body.x, z: this.body.z };
    if (this.speed.lengthSq() > 1e-5) {
      const after = this.plan.step(before, this.speed.x * dt, this.speed.y * dt);
      this.body.x = after.x;
      this.body.z = after.z;
      const moved = Math.hypot(after.x - before.x, after.z - before.z);
      if (this.way.length && moved < this.speed.length() * dt * 0.05) this.finish();
      this.stride += moved;
      if (this.stride > 0.72) {
        this.stride = 0;
        this.onStep(groundAt(after));
      }
    }
    const going = clamp01(this.speed.length() / 1.6);
    this.bob += (going - this.bob) * (1 - Math.exp(-dt * 8));
    const swing = (this.stride / 0.72) * Math.PI;
    const lift = this.calm ? 0 : -Math.abs(Math.cos(swing)) * 0.020 * this.bob + 0.01 * this.bob;
    this.body.y += ((this.body.z < -4.75 ? 0.03 : 0) - this.body.y) * (1 - Math.exp(-dt * 10));
    if (!this.held) this.camera.position.set(this.body.x, this.body.y + EYE + lift, this.body.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
    this.camera.updateMatrixWorld();

    this.mark = Math.max(0, this.mark - dt * (this.way.length ? 0.25 : 2.5));
    (this.marker.material as THREE.MeshBasicMaterial).opacity = this.mark * 0.8;
    this.marker.visible = this.mark > 0.01;
    this.hover();
  }

  turnTo(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.camera.rotation.set(pitch, yaw, 0, "YXZ");
  }

  private aim(yaw: number, pitch: number, dt: number, rate: number): void {
    const f = 1 - Math.exp(-dt * rate);
    this.yaw += angle(yaw - this.yaw) * f;
    this.pitch += (pitch - this.pitch) * f;
  }

  private hover(): void {
    if (!this.enabled || !this.pointer || (this.drag && this.drag.far >= 5)) {
      this.onHover(null, 0, 0);
      this.element.style.cursor = this.drag ? "grabbing" : "";
      return;
    }
    const [x, y] = this.normal(this.pointer.x, this.pointer.y);
    const thing = this.look(x, y);
    this.element.style.cursor = thing ? "pointer" : "grab";
    this.onHover(thing ? thing.label() : null, this.pointer.x, this.pointer.y);
  }

  dispose(): void {
    this.abort.abort();
  }
}

function angle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
