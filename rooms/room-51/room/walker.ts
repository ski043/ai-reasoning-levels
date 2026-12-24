import * as THREE from "three";

export interface Pose {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

export const pose = (px: number, py: number, pz: number, tx: number, ty: number, tz: number): Pose => ({
  position: new THREE.Vector3(px, py, pz),
  target: new THREE.Vector3(tx, ty, tz),
});

const EYE = 1.62;
const RADIUS = 0.3;
const BOUNDS = { x0: -3.62, x1: 3.62, z0: -2.85, z1: 3.86 };
/** Furniture as seen from above: boxes [x0, x1, z0, z1] and circles [x, z, radius]. */
const BOXES = [[-4, -1.5, -2.8, -1.0], [-1.4, 1.4, -3.2, -2.45], [-4, -2.98, -0.75, 2.65], [-3.2, -1.1, 3.5, 4.2]];
const CIRCLES = [[2.75, -1.95, 1.22], [3.35, 0.1, 0.95], [1.95, 1.2, 0.58], [2.95, 2.75, 0.8], [2.05, 3.2, 0.42], [-3.45, 3.6, 0.42]];

const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** First-person movement: drag to look, keys or a click on the floor to walk, and smooth flights to things worth seeing. */
export class Walker {
  readonly position = new THREE.Vector3(0.9, EYE, 3.8);
  yaw = 0;
  pitch = 0;
  /** Called for every step taken, with true on wood and false on the rug. */
  onStep: (wood: boolean) => void = () => {};
  enabled = true;
  /** Things that only stand in the way for a while: circles [x, z, radius]. */
  obstacles: [number, number, number][] = [];
  readonly forward = new THREE.Vector3(0, 0, -1);
  #targetYaw = 0;
  #targetPitch = 0;
  readonly #velocity = new THREE.Vector3();
  readonly #keys = new Set<string>();
  #goal: THREE.Vector2 | null = null;
  #goalTime = 0;
  /** After a flight the guest stays exactly at the chosen view, at any height, until they walk on. */
  #perched = false;
  #flight: { from: THREE.Vector3; to: THREE.Vector3; yaw0: number; yaw1: number; pitch0: number; pitch1: number; t: number; seconds: number; done?: () => void } | null = null;
  #stride = 0;

  static angles(from: THREE.Vector3, to: THREE.Vector3) {
    const d = new THREE.Vector3().subVectors(to, from);
    return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) };
  }

  get moving() {
    return this.#flight !== null || this.#velocity.lengthSq() > 0.02;
  }

  get flying() {
    return this.#flight !== null;
  }

  key(code: string, down: boolean): boolean {
    if (!/^(Key[WASD]|Arrow(Up|Down|Left|Right)|KeyQ|KeyE|ShiftLeft|ShiftRight)$/.test(code)) return false;
    if (down) this.#keys.add(code);
    else this.#keys.delete(code);
    if (down && !code.startsWith("Shift")) {
      this.#goal = null;
      if (this.enabled) this.#flight = null;
    }
    return true;
  }

  releaseKeys() {
    this.#keys.clear();
  }

  look(dx: number, dy: number) {
    this.#targetYaw += dx;
    this.#targetPitch = THREE.MathUtils.clamp(this.#targetPitch + dy, -1.25, 1.3);
    if (this.#flight && this.enabled) {
      this.#flight = null;
      this.#targetYaw = this.yaw + dx;
      this.#targetPitch = this.pitch + dy;
    }
  }

  walkTo(x: number, z: number) {
    if (!this.enabled) return;
    const spot = new THREE.Vector3(x, EYE, z);
    this.#resolve(spot);
    // Some views are up on a shelf or in between the furniture: glide out of those.
    if (this.#perched && (Math.abs(this.position.y - EYE) > 0.2 || this.#resolve(this.position.clone()) > 0.05))
      return this.flyTo({ position: spot, target: spot.clone().add(this.forward) });
    this.#flight = null;
    this.#goal = new THREE.Vector2(spot.x, spot.z);
    this.#goalTime = 0;
  }

  jump(to: Pose) {
    const { yaw, pitch } = Walker.angles(to.position, to.target);
    this.position.copy(to.position);
    this.yaw = this.#targetYaw = yaw;
    this.pitch = this.#targetPitch = pitch;
    this.#flight = null;
    this.#goal = null;
  }

  flyTo(to: Pose, seconds?: number, done?: () => void) {
    const { yaw, pitch } = Walker.angles(to.position, to.target);
    const turn = Math.abs(wrap(yaw - this.yaw));
    this.#goal = null;
    this.#velocity.set(0, 0, 0);
    this.#flight = {
      from: this.position.clone(),
      to: to.position.clone(),
      yaw0: this.yaw,
      yaw1: this.yaw + wrap(yaw - this.yaw),
      pitch0: this.pitch,
      pitch1: pitch,
      t: 0,
      seconds: seconds ?? THREE.MathUtils.clamp(0.7 + this.position.distanceTo(to.position) * 0.2 + turn * 0.35, 0.9, 2.4),
      done,
    };
  }

  update(dt: number) {
    const f = this.#flight;
    if (f) {
      f.t = Math.min(1, f.t + dt / f.seconds);
      const k = ease(f.t);
      this.position.lerpVectors(f.from, f.to, k);
      this.yaw = this.#targetYaw = THREE.MathUtils.lerp(f.yaw0, f.yaw1, k);
      this.pitch = this.#targetPitch = THREE.MathUtils.lerp(f.pitch0, f.pitch1, k);
      if (f.t >= 1) {
        this.#flight = null;
        this.#perched = true;
        f.done?.();
      }
    } else {
      this.#walk(dt);
      const follow = 1 - Math.exp(-dt * 16);
      this.yaw += (this.#targetYaw - this.yaw) * follow;
      this.pitch += (this.#targetPitch - this.pitch) * follow;
    }
    this.forward.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  #walk(dt: number) {
    const key = (...codes: string[]) => codes.some((c) => this.#keys.has(c));
    if (this.enabled) this.#targetYaw += (Number(key("ArrowLeft", "KeyQ")) - Number(key("ArrowRight", "KeyE"))) * dt * 1.7;
    let ahead = this.enabled ? Number(key("KeyW", "ArrowUp")) - Number(key("KeyS", "ArrowDown")) : 0;
    const side = this.enabled ? Number(key("KeyD")) - Number(key("KeyA")) : 0;
    let speed = key("ShiftLeft", "ShiftRight") ? 4.2 : 2.5;
    let wanted: THREE.Vector3;
    if (this.#goal && this.enabled) {
      const to = new THREE.Vector3(this.#goal.x - this.position.x, 0, this.#goal.y - this.position.z);
      const distance = to.length();
      this.#goalTime += dt;
      if (distance < 0.08 || this.#goalTime > 5) this.#goal = null;
      speed = Math.min(2.9, distance * 3.2 + 0.2);
      wanted = to.normalize().multiplyScalar(speed);
      ahead = 1;
    } else {
      const s = Math.sin(this.yaw);
      const c = Math.cos(this.yaw);
      wanted = new THREE.Vector3(-s * ahead + c * side, 0, -c * ahead - s * side);
      if (wanted.lengthSq() > 1) wanted.normalize();
      wanted.multiplyScalar(speed);
    }
    if (this.#perched && wanted.lengthSq() === 0) return;
    this.#perched = false;
    this.#velocity.lerp(wanted, 1 - Math.exp(-dt * 9));
    const before = this.position.clone();
    this.position.addScaledVector(this.#velocity, dt);
    // Where a view was closer to the furniture than a walker can get, slide out instead of jumping.
    const free = this.position.clone();
    const push = this.#resolve(free);
    if (push > 0) this.position.lerp(free, Math.min(1, (dt * 6) / push));
    const moved = Math.hypot(this.position.x - before.x, this.position.z - before.z);
    if (this.#goal && moved < dt * 0.12) this.#goalTime += dt * 8;
    this.#stride += moved;
    if (this.#stride > 0.82) {
      this.#stride = 0;
      this.onStep(Math.hypot(this.position.x, this.position.z - 0.4) > 1.7);
    }
    const bob = Math.sin((this.#stride / 0.82) * Math.PI) * 0.028 * Math.min(1, this.#velocity.length() / 2);
    this.position.y += (EYE + bob - this.position.y) * (1 - Math.exp(-dt * 7));
  }

  /** Moves a point out of the furniture and into the room. Returns how far it had to go. */
  #resolve(p: THREE.Vector3): number {
    const { x: fromX, z: fromZ } = p;
    for (const [x0, x1, z0, z1] of BOXES) {
      const dx = Math.min(p.x - (x0 - RADIUS), x1 + RADIUS - p.x);
      const dz = Math.min(p.z - (z0 - RADIUS), z1 + RADIUS - p.z);
      if (dx <= 0 || dz <= 0) continue;
      if (dx < dz) p.x = p.x - (x0 - RADIUS) < x1 + RADIUS - p.x ? x0 - RADIUS : x1 + RADIUS;
      else p.z = p.z - (z0 - RADIUS) < z1 + RADIUS - p.z ? z0 - RADIUS : z1 + RADIUS;
    }
    for (const [x, z, r] of [...CIRCLES, ...this.obstacles]) {
      const dx = p.x - x;
      const dz = p.z - z;
      const d = Math.hypot(dx, dz);
      const min = r + RADIUS;
      if (d < min) {
        const k = d < 1e-4 ? 1 : min / d;
        p.x = x + (d < 1e-4 ? min : dx * k);
        p.z = z + dz * k;
      }
    }
    p.x = THREE.MathUtils.clamp(p.x, BOUNDS.x0, BOUNDS.x1);
    p.z = THREE.MathUtils.clamp(p.z, BOUNDS.z0, BOUNDS.z1);
    return Math.hypot(p.x - fromX, p.z - fromZ);
  }
}
