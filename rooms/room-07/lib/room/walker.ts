import * as THREE from "three";
import { clamp, ease } from "./shared.ts";

export type Pose = { at: THREE.Vector3; look: THREE.Vector3; fov?: number };

export type WalkerHooks = {
  /** A click or tap that was not a drag. */
  onTap: (x: number, y: number) => void;
  onStep: () => void;
  /** The guest did something: any press, key or drag. */
  onStir: () => void;
  /** Movement keys end a visit to a fixed view. */
  onLeave: () => void;
};

const EYES = 1.65;
const BODY = 0.14;
const OUTER = 4.34;
const MOVES: Record<string, [number, number]> = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** True if a key belongs to a field or a dialog. The path is asked, because the pressed button may already be gone from the page. */
export const isTyping = (e: KeyboardEvent) => e.defaultPrevented || e.composedPath().some((n) => n instanceof HTMLElement && n.matches("input, select, textarea, dialog"));

/** The guest: looks by dragging, walks with the keys or to where they click, slides along furniture. */
export class Walker {
  readonly position = new THREE.Vector3(-0.21, EYES, 4.0);
  yaw = 0.05;
  pitch = 0.07;
  fov = 62;
  /** 0..1: how violently the room shakes. */
  shake = 0;
  /** Extra zoom while looking through something. */
  zoom = 1;
  calm = false;
  enabled = true;
  /** Limits for looking around during a visit, radians. */
  private reach: [number, number] | null = null;
  private home = { yaw: 0, pitch: 0 };
  private wantYaw = this.yaw;
  private wantPitch = this.pitch;
  private readonly keys = new Set<string>();
  private readonly velocity = new THREE.Vector3();
  private goal: THREE.Vector3 | null = null;
  private stuck = 0;
  private walked = 0;
  private bob = 0;
  private flight: { from: Pose & { yaw: number; pitch: number; fov: number }; to: { at: THREE.Vector3; yaw: number; pitch: number; fov: number }; t: number; seconds: number; done?: () => void } | null = null;
  private before: { at: THREE.Vector3; yaw: number; pitch: number } | null = null;
  /** Set while the guest is on the way back from a visit. */
  private returning: { at: THREE.Vector3; yaw: number; pitch: number } | null = null;
  private visiting = false;
  private clock = 0;
  private baseFov = 62;
  private drag: { id: number; x: number; y: number; moved: number; time: number } | null = null;
  private readonly undo: (() => void)[] = [];

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private readonly surface: HTMLElement,
    private readonly obstacles: [number, number, number][],
    private readonly hooks: WalkerHooks,
  ) {
    const on = <K extends keyof WindowEventMap>(target: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, fn as EventListener, options);
      this.undo.push(() => target.removeEventListener(type, fn as EventListener, options));
    };
    on(surface, "pointerdown", (e) => {
      if (e.button !== 0) return;
      this.hooks.onStir();
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, time: performance.now() };
      surface.setPointerCapture(e.pointerId);
    });
    on(surface, "pointermove", (e) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      d.moved += Math.abs(dx) + Math.abs(dy);
      const k = (this.camera.fov / 62) * 0.0034;
      if (d.moved > 4) this.look(dx * k, dy * k);
    });
    const end = (e: PointerEvent) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      this.drag = null;
      if (e.type === "pointerup" && d.moved <= 5 && performance.now() - d.time < 600) this.hooks.onTap(e.clientX, e.clientY);
    };
    on(surface, "pointerup", end);
    on(surface, "pointercancel", end);
    on(window, "keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !MOVES[e.code]) return;
      if (isTyping(e)) return;
      e.preventDefault();
      this.hooks.onStir();
      this.keys.add(e.code);
      this.goal = null;
      if (this.visiting && !this.flight) this.hooks.onLeave();
    });
    on(window, "keyup", (e) => void this.keys.delete(e.code));
    on(window, "blur", () => this.keys.clear());
  }

  get dragging() {
    return !!this.drag && this.drag.moved > 5;
  }

  get busy() {
    return !!this.flight;
  }

  look(dx: number, dy: number) {
    if (!this.enabled) return;
    this.wantYaw += dx;
    this.wantPitch = clamp(this.wantPitch + dy, -1.35, 1.45);
    if (this.reach) {
      this.wantYaw = this.home.yaw + clamp(wrap(this.wantYaw - this.home.yaw), -this.reach[0], this.reach[0]);
      this.wantPitch = clamp(this.wantPitch, this.home.pitch - this.reach[1], this.home.pitch + this.reach[1]);
    }
  }

  /** Turns towards a bearing without moving, for example when something comes to the window. */
  nudge(yaw: number, pitch: number, amount: number) {
    this.wantYaw += wrap(yaw - this.wantYaw) * amount;
    this.wantPitch += (pitch - this.wantPitch) * amount;
  }

  /** Walks to a place on the floor. */
  walkTo(p: THREE.Vector3) {
    this.goal = p.clone().setY(0);
    this.stuck = 0;
  }

  static aim(at: THREE.Vector3, look: THREE.Vector3): { yaw: number; pitch: number } {
    const d = look.clone().sub(at);
    return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) };
  }

  /** Glides to a fixed view. `reach` says how far one may look around there. */
  visit(pose: Pose, seconds: number, reach: [number, number], done?: () => void) {
    if (!this.visiting) this.before = this.returning ?? { at: this.position.clone(), yaw: this.yaw, pitch: this.pitch };
    this.visiting = true;
    const aim = Walker.aim(pose.at, pose.look);
    this.fly(pose.at, aim.yaw, aim.pitch, pose.fov ?? 62, seconds, () => {
      this.home = { ...aim };
      this.reach = reach;
      done?.();
    });
  }

  /** Steps back to where the guest stood before. */
  leave(seconds = 1.1, done?: () => void) {
    if (!this.visiting || !this.before) return;
    const b = this.before;
    this.visiting = false;
    this.before = null;
    this.fly(b.at, b.yaw, b.pitch, 62, seconds, () => {
      this.returning = null;
      done?.();
    });
    this.returning = b;
  }

  get away() {
    return this.visiting;
  }

  fly(at: THREE.Vector3, yaw: number, pitch: number, fov: number, seconds: number, done?: () => void) {
    this.goal = null;
    this.reach = null;
    this.returning = null;
    this.velocity.set(0, 0, 0);
    this.flight = {
      from: { at: this.position.clone(), look: at, yaw: this.yaw, pitch: this.pitch, fov: this.baseFov },
      to: { at: at.clone(), yaw: this.yaw + wrap(yaw - this.yaw), pitch, fov },
      t: 0,
      seconds: this.calm ? Math.min(seconds, 0.35) : seconds,
      done,
    };
  }

  place(at: THREE.Vector3, yaw: number, pitch: number, fov = 62) {
    this.position.copy(at);
    this.yaw = this.wantYaw = yaw;
    this.pitch = this.wantPitch = pitch;
    this.baseFov = fov;
  }

  update(dt: number) {
    this.clock += dt;
    if (this.flight) this.glide(dt);
    else {
      if (!this.visiting && this.enabled) this.walk(dt);
      const quick = this.drag ? 26 : 12;
      this.yaw = ease(this.yaw, this.wantYaw, quick, dt);
      this.pitch = ease(this.pitch, this.wantPitch, quick, dt);
    }
    const c = this.camera;
    c.position.copy(this.position);
    let roll = 0;
    let yaw = this.yaw;
    let pitch = this.pitch;
    if (!this.calm) {
      const t = this.clock;
      c.position.y += Math.sin(this.bob * Math.PI * 2) * 0.011 * clamp(this.velocity.length() / 1.2) + Math.sin(t * 0.9) * 0.0022;
      yaw += Math.sin(t * 0.37) * 0.0011;
      pitch += Math.sin(t * 0.53) * 0.0009;
      if (this.shake > 0.001) {
        const s = this.shake * this.shake;
        const n = (f: number, o: number) => Math.sin(t * f + o) * 0.6 + Math.sin(t * f * 1.83 + o * 2.1) * 0.4;
        c.position.x += n(47, 1) * 0.010 * s;
        c.position.y += n(53, 2) * 0.012 * s;
        yaw += n(39, 3) * 0.006 * s;
        pitch += n(43, 4) * 0.007 * s;
        roll = n(31, 5) * 0.008 * s;
      }
    }
    c.rotation.set(pitch, yaw, roll, "YXZ");
    const fov = (2 * Math.atan(Math.tan((this.baseFov * Math.PI) / 360) / this.zoom) * 180) / Math.PI;
    if (Math.abs(fov - c.fov) > 1e-4) {
      c.fov = fov;
      c.updateProjectionMatrix();
    }
  }

  private glide(dt: number) {
    const f = this.flight;
    if (!f) return;
    f.t = Math.min(1, f.t + dt / f.seconds);
    const k = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
    this.position.lerpVectors(f.from.at, f.to.at, k);
    // Go round the lens, not through it.
    const flat = Math.hypot(this.position.x, this.position.z);
    const most = Math.min(Math.hypot(f.from.at.x, f.from.at.z), Math.hypot(f.to.at.x, f.to.at.z), 1.75);
    if (flat < most && flat > 1e-3) {
      this.position.x *= most / flat;
      this.position.z *= most / flat;
    }
    this.yaw = this.wantYaw = f.from.yaw + (f.to.yaw - f.from.yaw) * k;
    this.pitch = this.wantPitch = f.from.pitch + (f.to.pitch - f.from.pitch) * k;
    this.baseFov = f.from.fov + (f.to.fov - f.from.fov) * k;
    if (f.t >= 1) {
      this.flight = null;
      f.done?.();
    }
  }

  private walk(dt: number) {
    let x = 0;
    let z = 0;
    for (const k of this.keys) {
      const m = MOVES[k];
      if (m) {
        x += m[0];
        z += m[1];
      }
    }
    const want = new THREE.Vector3();
    if (x || z) {
      const l = Math.hypot(x, z);
      const s = Math.sin(this.yaw);
      const c = Math.cos(this.yaw);
      want.set((x * c - z * s) / l, 0, (-x * s - z * c) / l).multiplyScalar(1.9);
    } else if (this.goal) {
      want.copy(this.steer(this.goal));
      if (want.lengthSq() === 0) this.goal = null;
    }
    this.velocity.lerp(want, 1 - Math.exp(-9 * dt));
    if (this.velocity.lengthSq() < 1e-5) {
      this.velocity.set(0, 0, 0);
      return;
    }
    const from = this.position.clone();
    this.position.addScaledVector(this.velocity, dt);
    this.position.y = ease(this.position.y, EYES, 6, dt);
    this.keepOut();
    const moved = Math.hypot(this.position.x - from.x, this.position.z - from.z);
    this.bob += moved / 0.72;
    this.walked += moved;
    if (this.walked > 0.72) {
      this.walked = 0;
      this.hooks.onStep();
    }
    if (this.goal) {
      this.stuck = moved < 0.35 * dt ? this.stuck + dt : 0;
      if (this.stuck > 0.5) this.goal = null;
    }
  }

  /** Heads for the goal, round the lens on the shorter side. */
  private steer(goal: THREE.Vector3): THREE.Vector3 {
    const p = this.position;
    const d = new THREE.Vector3(goal.x - p.x, 0, goal.z - p.z);
    const far = d.length();
    if (far < 0.12) return d.set(0, 0, 0);
    d.divideScalar(far);
    const along = clamp(-(p.x * d.x + p.z * d.z), 0, far);
    const miss = Math.hypot(p.x + d.x * along, p.z + d.z * along);
    if (miss < 1.62 && along > 0) {
      const r = Math.hypot(p.x, p.z);
      const side = p.x * goal.z - p.z * goal.x > 0 ? 1 : -1;
      d.set((-p.z / r) * side, 0, (p.x / r) * side);
      const pull = clamp((2.35 - r) * 1.2, -0.8, 0.8);
      d.x += (p.x / r) * pull;
      d.z += (p.z / r) * pull;
      d.normalize();
    }
    return d.multiplyScalar(Math.min(1.9, far * 3.2));
  }

  private keepOut() {
    const p = this.position;
    for (let pass = 0; pass < 3; pass++) {
      for (const [x, z, r] of this.obstacles) {
        const dx = p.x - x;
        const dz = p.z - z;
        const l = Math.hypot(dx, dz);
        const least = r + BODY;
        if (l < least) {
          const k = l < 1e-4 ? 1 : least / l;
          p.x = x + (l < 1e-4 ? least : dx * k);
          p.z = z + (l < 1e-4 ? 0 : dz * k);
        }
      }
      const r = Math.hypot(p.x, p.z);
      if (r > OUTER) {
        p.x *= OUTER / r;
        p.z *= OUTER / r;
      }
    }
  }

  dispose() {
    for (const f of this.undo) f();
  }
}
