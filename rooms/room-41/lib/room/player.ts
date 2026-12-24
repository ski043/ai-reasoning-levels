import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { clamp, damp, lerp } from "./world";

const EYE = 1.64;
const BODY = 0.24;
const KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

/** Furniture as circles on the floor: x, z, radius. */
const OBSTACLES: [number, number, number][] = [
  [-0.55, 3.45, 0.62], [0.55, 3.45, 0.62], [-0.5, 4.4, 0.7], [0.5, 4.4, 0.7], [0, 3.35, 0.62],
  [1.335, 4.66, 0.36], [-1.335, 4.66, 0.36],
  [-4.05, -1.68, 0.62], [-4.28, -1.05, 0.42], [-3.72, -2.3, 0.42],
  [-0.62, -3.35, 0.3], [2.14, -2.84, 0.4],
  [4.36, 1.81, 0.44], [3.35, 0.55, 0.5], [3.32, -0.52, 0.28],
  [-4.27, 1.77, 0.55], [-3.75, 3.1, 0.4], [-3.1, 3.75, 0.4], [-3.42, 3.42, 0.4],
];

export interface Pose {
  at: [number, number, number];
  look: [number, number, number];
  fov?: number;
  /** Standing poses let the guest simply walk away; the others are left by walking or Escape. */
  kind: "stand" | "sit" | "lie" | "scope";
}

/** Walks, looks round, and glides to things. Never needs pointer lock, so it also works inside a frame. */
export class Player {
  readonly camera = new PerspectiveCamera(66, 1, 0.05, 1600);
  yaw = 0;
  pitch = 0;
  enabled = true;
  /** Set while the guest is anywhere but on their own feet. */
  pose: Pose | null = null;
  reducedMotion = false;
  /** While the guest holds the view it follows the hand only; the swing left over starts on release. */
  grabbed = false;
  onStep: (() => void) | null = null;
  onLeave: (() => void) | null = null;
  moved = 0;
  looked = 0;
  private readonly position = new Vector3();
  private readonly velocity = new Vector3();
  private readonly held = new Set<string>();
  private walkTo: Vector3 | null = null;
  private stuck = 0;
  private yawSpeed = 0;
  private pitchSpeed = 0;
  private stride = 0;
  private eye = EYE;
  private baseFov = 66;
  private fov = 66;
  private glide: { t: number; time: number; from: Vector3; to: Vector3; yaw0: number; yaw1: number; pitch0: number; pitch1: number; fov0: number; fov1: number; then?: () => void } | null = null;

  constructor() {
    this.camera.rotation.order = "YXZ";
  }

  place(x: number, z: number, yaw: number, pitch: number) {
    this.position.set(x, EYE, z);
    this.yaw = yaw;
    this.pitch = pitch;
  }

  setAspect(aspect: number) {
    this.camera.aspect = aspect;
    // Keep a wide view on tall windows without going fish-eyed on wide ones.
    this.baseFov = clamp(MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(47)) / Math.max(aspect, 0.6))), 60, 82);
    if (!this.pose?.fov) this.fov = this.baseFov;
  }

  key(code: string, down: boolean): boolean {
    if (!KEYS[code]) return false;
    if (down && this.enabled) this.held.add(code);
    else this.held.delete(code);
    return true;
  }

  releaseKeys() {
    this.held.clear();
  }

  drag(dx: number, dy: number) {
    if (!this.enabled || this.glide) return;
    const k = 0.0030 * (this.camera.fov / 66);
    this.yaw += dx * k;
    this.pitch = clamp(this.pitch + dy * k, -1.35, 1.45);
    this.yawSpeed = lerp(this.yawSpeed, dx * k * 60, 0.4);
    this.pitchSpeed = lerp(this.pitchSpeed, dy * k * 60, 0.4);
    this.looked += Math.abs(dx) + Math.abs(dy);
  }

  zoom(delta: number) {
    if (this.pose?.kind !== "scope") return;
    this.fov = clamp(this.fov * (1 + delta * 0.0012), 5, 26);
  }

  walk(target: Vector3) {
    if (!this.enabled || this.glide) return;
    if (this.pose) this.leave();
    // Clicking on furniture or the wall means: as near to it as possible.
    this.walkTo = target.clone().setY(EYE);
    this.collide(this.walkTo);
    this.stuck = 0;
  }

  /** The direction from a to b as yaw and pitch. */
  private angles(from: Vector3, to: Vector3): [number, number] {
    const d = to.clone().sub(from).normalize();
    return [Math.atan2(-d.x, -d.z), Math.asin(clamp(d.y, -1, 1))];
  }

  go(pose: Pose, then?: () => void) {
    this.pose = pose;
    this.walkTo = null;
    this.held.clear();
    this.velocity.set(0, 0, 0);
    this.yawSpeed = this.pitchSpeed = 0;
    this.start(new Vector3(...pose.at), new Vector3(...pose.look), pose.fov ?? this.baseFov, then);
  }

  private start(to: Vector3, look: Vector3, fov: number, then?: () => void) {
    const from = this.camera.position.clone();
    const [yaw, pitch] = this.angles(to, look);
    let turn = (yaw - this.yaw) % (Math.PI * 2);
    if (turn > Math.PI) turn -= Math.PI * 2;
    if (turn < -Math.PI) turn += Math.PI * 2;
    const time = this.reducedMotion ? 0.01 : clamp(0.55 + from.distanceTo(to) * 0.22 + Math.abs(turn) * 0.18, 0.6, 2.1);
    this.glide = { t: 0, time, from, to, yaw0: this.yaw, yaw1: this.yaw + turn, pitch0: this.pitch, pitch1: pitch, fov0: this.fov, fov1: fov, then };
  }

  /** Back on the guest's own feet, near where they were. */
  leave() {
    const pose = this.pose;
    if (!pose) return;
    this.pose = null;
    this.onLeave?.();
    if (pose.kind === "stand") {
      this.position.copy(this.glide ? this.camera.position : new Vector3(...pose.at));
      this.eye = this.position.y;
      this.glide = null;
      this.fov = this.baseFov;
      return;
    }
    const spot = new Vector3(pose.at[0], EYE, pose.at[2]);
    if (pose.kind === "lie") spot.set(1.55, EYE, 3.1);
    if (pose.kind === "scope") spot.setLength(1).multiplyScalar(3).setY(EYE);
    this.collide(spot);
    const forward = new Vector3(-Math.sin(this.yaw), Math.sin(this.pitch) * 0.4, -Math.cos(this.yaw));
    this.position.copy(spot);
    this.eye = EYE;
    this.start(spot.clone(), spot.clone().add(forward), this.baseFov);
  }

  private collide(p: Vector3) {
    for (let pass = 0; pass < 2; pass++) {
      for (const [x, z, r] of OBSTACLES) {
        const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz), min = r + BODY;
        if (d < min && d > 1e-4) {
          p.x = x + (dx / d) * min;
          p.z = z + (dz / d) * min;
        }
      }
      const r = Math.hypot(p.x, p.z), bearing = Math.atan2(p.x, -p.z);
      const bench = bearing > 0.17 && bearing < 1.0;
      const limit = bench ? 4.12 : 4.52;
      if (r > limit) {
        p.x *= limit / r;
        p.z *= limit / r;
      }
    }
  }

  update(dt: number, shake: number, roll: number, time: number) {
    const cam = this.camera;
    if (this.held.size && this.pose && !this.glide) this.leave();
    if (this.glide) {
      const g = this.glide;
      g.t = Math.min(1, g.t + dt / g.time);
      const k = g.t * g.t * g.t * (g.t * (g.t * 6 - 15) + 10);
      cam.position.lerpVectors(g.from, g.to, k);
      this.yaw = lerp(g.yaw0, g.yaw1, k);
      this.pitch = lerp(g.pitch0, g.pitch1, k);
      this.fov = lerp(g.fov0, g.fov1, k);
      if (g.t >= 1) {
        this.glide = null;
        if (this.pose) this.position.copy(g.to);
        g.then?.();
      }
    } else {
      if (!this.grabbed) {
        this.yaw += this.yawSpeed * dt;
        this.pitch = clamp(this.pitch + this.pitchSpeed * dt, -1.35, 1.45);
      }
      this.yawSpeed = damp(this.yawSpeed, 0, 9, dt);
      this.pitchSpeed = damp(this.pitchSpeed, 0, 9, dt);
      if (!this.pose) {
        let x = 0, z = 0;
        for (const code of this.held) {
          x += KEYS[code][0];
          z += KEYS[code][1];
        }
        const wish = new Vector3();
        if (x || z) {
          this.walkTo = null;
          const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
          wish.set(x * c - z * s, 0, -x * s - z * c).normalize().multiplyScalar(2.15);
        } else if (this.walkTo) {
          wish.copy(this.walkTo).sub(this.position).setY(0);
          const d = wish.length();
          if (d < 0.06 || this.stuck > 0.35) this.walkTo = null;
          wish.multiplyScalar(Math.min(2.15, d * 3) / Math.max(d, 1e-4));
        }
        this.velocity.x = damp(this.velocity.x, wish.x, 9, dt);
        this.velocity.z = damp(this.velocity.z, wish.z, 9, dt);
        const before = this.position.clone();
        this.position.addScaledVector(this.velocity, dt);
        this.collide(this.position);
        const walked = Math.hypot(this.position.x - before.x, this.position.z - before.z);
        this.stuck = this.walkTo && walked < 0.25 * dt ? this.stuck + dt : 0;
        this.moved += walked;
        this.stride += walked;
        if (this.stride > 0.78) {
          this.stride = 0;
          this.onStep?.();
        }
        this.eye = damp(this.eye, EYE, 6, dt);
        this.position.y = this.eye;
      }
      cam.position.copy(this.position);
      if (!this.pose && !this.reducedMotion) cam.position.y += Math.sin((this.stride / 0.78) * Math.PI) * 0.018;
    }
    const calm = this.reducedMotion ? 0.12 : 1;
    const s = shake * calm * (this.pose?.kind === "scope" ? 0.25 : 1);
    const wobble = (f: number, p: number) => Math.sin(time * f + p) * 0.6 + Math.sin(time * f * 1.73 + p * 2.1) * 0.4;
    cam.position.x += wobble(31, 0) * 0.008 * s;
    cam.position.y += wobble(37, 1.7) * 0.013 * s + Math.sin(time * 0.9) * 0.02 * roll * calm;
    cam.rotation.set(this.pitch + wobble(29, 4) * 0.0045 * s + Math.sin(time * 0.62) * 0.006 * roll * calm, this.yaw + wobble(23, 2) * 0.003 * s, wobble(19, 3) * 0.006 * s + Math.sin(time * 0.74 + 1) * 0.011 * roll * calm);
    if (Math.abs(cam.fov - this.fov) > 0.001) {
      cam.fov = damp(cam.fov, this.fov, this.glide ? 60 : 14, dt);
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
