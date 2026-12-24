import * as THREE from "three";

/** Walking around: drag to look, WASD or arrows to move, or click the floor. */

export interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; fov?: number }

const EYE = 1.62;
const CIRCLES: [number, number, number][] = [
  [0, -0.4, 1.95], [2.2, -3.15, 0.45], [-2, -3.3, 0.6], [2.6, 2.95, 0.82], [3.1, 2.2, 0.42], [3.5, 0.2 - 0.38, 0.45], [-3.45, -4.2, 0.5], [3.5, 4.25, 0.5],
];
const BOXES: [number, number, number, number][] = [[-5, -0.75, -2.75, 1.85], [3.4, -1.6, 5, 1.2], [-3.7, 4.15, -1.2, 6], [0.95, 4.2, 2.25, 6]];

export class Walker {
  readonly pos = new THREE.Vector3(0, EYE, 4.35);
  yaw = 0; pitch = 0.03; fov = 62;
  private vel = new THREE.Vector3();
  private keys = new Set<string>();
  private goal: THREE.Vector2 | null = null;
  private flight: { from: Pose; to: Pose; t: number; d: number; done?: () => void } | null = null;
  /** set while sitting, lying or looking through something */
  seated = false;
  private back: Pose | null = null;
  private lookYaw = 0; private lookPitch = 0;
  private travelled = 0;
  onStep?: () => void;
  onLeave?: () => void;
  enabled = false;
  freeLook = 1;

  constructor(private camera: THREE.PerspectiveCamera) {}

  key(e: KeyboardEvent, down: boolean) {
    const k = e.code;
    if (!/^(Key[WASD]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/.test(k)) return false;
    if (down) this.keys.add(k); else this.keys.delete(k);
    if (down && this.seated && !this.flight && !k.startsWith("Shift")) this.stand();
    return true;
  }
  release() { this.keys.clear(); }

  look(dx: number, dy: number) {
    if (this.flight) return;
    const s = (this.fov / 62) * 0.0031;
    this.lookYaw += dx * s; this.lookPitch += dy * s;
  }

  walkTo(x: number, z: number) { if (!this.seated && !this.flight) this.goal = new THREE.Vector2(x, z); }

  private pose(): Pose { return { x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw, pitch: this.pitch, fov: this.fov }; }

  flyTo(to: Pose, d = 1.6, seated = true, done?: () => void) {
    if (seated && !this.seated) this.back = { ...this.pose(), y: EYE, fov: 62 };
    this.seated = seated; this.goal = null; this.vel.set(0, 0, 0); this.lookYaw = this.lookPitch = 0;
    const from = this.pose();
    from.yaw = to.yaw + Math.atan2(Math.sin(from.yaw - to.yaw), Math.cos(from.yaw - to.yaw));
    this.flight = { from, to: { fov: 62, ...to }, t: 0, d, done };
  }

  stand() {
    if (!this.seated) return;
    const b = this.back ?? { x: 0, y: EYE, z: 3.4, yaw: 0, pitch: 0, fov: 62 };
    this.onLeave?.();
    this.flyTo({ ...b, yaw: this.yaw, pitch: Math.max(-0.4, Math.min(0.3, this.pitch)) }, 1.1, false);
    this.back = null;
  }

  update(dt: number) {
    if (this.flight) {
      const f = this.flight; f.t = Math.min(1, f.t + dt / f.d);
      const k = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2, m = (a: number, b: number) => a + (b - a) * k;
      this.pos.set(m(f.from.x, f.to.x), m(f.from.y, f.to.y), m(f.from.z, f.to.z));
      this.yaw = m(f.from.yaw, f.to.yaw); this.pitch = m(f.from.pitch, f.to.pitch); this.fov = m(f.from.fov!, f.to.fov!);
      if (f.t >= 1) { this.flight = null; f.done?.(); }
    } else {
      const e = 1 - Math.exp(-dt * 16), dy = this.lookYaw * e, dp = this.lookPitch * e;
      this.lookYaw -= dy; this.lookPitch -= dp;
      this.yaw += dy; this.pitch = Math.max(-1.25, Math.min(1.35, this.pitch + dp));
      if (!this.seated && this.enabled) this.walk(dt);
    }
    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
    if (this.camera.fov !== this.fov) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
  }

  private walk(dt: number) {
    const k = this.keys, f = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    const turn = (k.has("ArrowLeft") ? 1 : 0) - (k.has("ArrowRight") ? 1 : 0), s = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0);
    this.yaw += turn * dt * 1.7;
    const speed = k.has("ShiftLeft") || k.has("ShiftRight") ? 3.7 : 2.15;
    const want = new THREE.Vector3();
    if (f || s) {
      this.goal = null;
      const n = speed / Math.hypot(f, s);
      want.set((-Math.sin(this.yaw) * f + Math.cos(this.yaw) * s) * n, 0, (-Math.cos(this.yaw) * f - Math.sin(this.yaw) * s) * n);
    } else if (this.goal) {
      const dx = this.goal.x - this.pos.x, dz = this.goal.y - this.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.08) this.goal = null; else { const v = Math.min(2.4, d * 3); want.set((dx / d) * v, 0, (dz / d) * v); }
    }
    this.vel.lerp(want, 1 - Math.exp(-dt * 9));
    const ox = this.pos.x, oz = this.pos.z;
    let x = ox + this.vel.x * dt, z = oz + this.vel.z * dt;
    for (let i = 0; i < 2; i++) {
      for (const [cx, cz, r] of CIRCLES) {
        const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz) || 1e-4;
        if (d < r) {
          x = cx + (dx / d) * r; z = cz + (dz / d) * r;
          // Round things are walked around, not into.
          const v = Math.hypot(this.vel.x, this.vel.z), tx = -dz / d, tz = dx / d;
          if (v > 0.2) { const side = this.vel.x * tx + this.vel.z * tz >= 0 ? 1 : -1; x += tx * side * v * dt * 0.7; z += tz * side * v * dt * 0.7; }
        }
      }
      for (const [x0, z0, x1, z1] of BOXES) {
        if (x > x0 && x < x1 && z > z0 && z < z1) {
          const d = [x - x0, x1 - x, z - z0, z1 - z], m = Math.min(...d);
          if (m === d[0]) x = x0; else if (m === d[1]) x = x1; else if (m === d[2]) z = z0; else z = z1;
        }
      }
      x = Math.max(-3.85, Math.min(3.85, x)); z = Math.max(-4.65, Math.min(4.6, z));
    }
    this.pos.x = x; this.pos.z = z;
    const moved = Math.hypot(x - ox, z - oz);
    if (this.goal && moved < dt * 0.12) this.goal = null;
    this.travelled += moved;
    if (this.travelled > 0.78) { this.travelled = 0; this.onStep?.(); }
    const v = Math.min(1, moved / Math.max(dt, 1e-3) / 2);
    this.pos.y += (EYE + Math.sin((this.travelled / 0.78) * Math.PI * 2) * 0.012 * v - this.pos.y) * Math.min(1, dt * 12);
  }
}
