// Walking around: keys, drag to look, click the floor to stroll there.

import * as THREE from "three";
import { COLLIDERS, EYE, HALF_D, HALF_W, SPAWN } from "../layout.ts";

const RADIUS = 0.2;

/** Pushes a standing spot out of walls and furniture. */
export function resolve(x: number, z: number): [number, number] {
  const clampX = (v: number) => Math.max(-HALF_W + RADIUS, Math.min(HALF_W - RADIUS, v));
  const clampZ = (v: number) => Math.max(-HALF_D + RADIUS, Math.min(HALF_D - RADIUS, v));
  for (let pass = 0; pass < 3; pass++) {
    // into the room first, or the nearest way out of furniture beside a wall
    // looks blocked and the guest is thrown to its far side
    x = clampX(x);
    z = clampZ(z);
    for (const c of COLLIDERS) {
      if (c.kind === "circle") {
        const dx = x - c.x;
        const dz = z - c.z;
        const d = Math.hypot(dx, dz);
        const min = c.r + RADIUS;
        if (d < min) {
          const k = d > 1e-5 ? min / d : 0;
          x = d > 1e-5 ? c.x + dx * k : c.x + min;
          z = d > 1e-5 ? c.z + dz * k : c.z;
        }
      } else {
        const x0 = c.x0 - RADIUS;
        const x1 = c.x1 + RADIUS;
        const z0 = c.z0 - RADIUS;
        const z1 = c.z1 + RADIUS;
        if (x > x0 && x < x1 && z > z0 && z < z1) {
          // leave by the nearest side that is still inside the room
          const exits: [number, number, number][] = [
            [x - x0, x0, z],
            [x1 - x, x1, z],
            [z - z0, x, z0],
            [z1 - z, x, z1],
          ];
          const open = exits.filter(
            ([, ex, ez]) => Math.abs(ex) <= HALF_W - RADIUS + 1e-6 && Math.abs(ez) <= HALF_D - RADIUS + 1e-6,
          );
          open.sort((a, b) => a[0] - b[0]);
          if (open.length) [, x, z] = open[0];
        }
      }
    }
    x = clampX(x);
    z = clampZ(z);
  }
  return [x, z];
}

export class Walker {
  x: number = SPAWN.x;
  z: number = SPAWN.z;
  yaw: number = SPAWN.yaw;
  pitch: number = SPAWN.pitch;
  height: number = EYE;
  readonly keys = new Set<string>();
  private target: [number, number] | null = null;
  private velocity = new THREE.Vector2();
  private stride = 0;

  look(dx: number, dy: number, scale: number) {
    this.yaw += dx * scale;
    this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch + dy * scale));
  }

  walkTo(x: number, z: number) {
    this.target = resolve(x, z);
  }

  stop() {
    this.target = null;
    this.velocity.set(0, 0);
    this.keys.clear();
  }

  get moving(): boolean {
    return ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].some((k) => this.keys.has(k));
  }

  update(dt: number) {
    const has = (...codes: string[]) => codes.some((c) => this.keys.has(c));
    let forward = (has("KeyW", "ArrowUp") ? 1 : 0) - (has("KeyS", "ArrowDown") ? 1 : 0);
    let strafe = (has("KeyD") ? 1 : 0) - (has("KeyA") ? 1 : 0);
    const turn = (has("ArrowLeft") ? 1 : 0) - (has("ArrowRight") ? 1 : 0);
    this.yaw += turn * dt * 2;
    const speed = has("ShiftLeft", "ShiftRight") ? 2.9 : 1.7;
    const want = new THREE.Vector2();
    if (forward || strafe) {
      this.target = null;
      const len = Math.hypot(forward, strafe);
      forward /= len;
      strafe /= len;
      want.set(
        -Math.sin(this.yaw) * forward + Math.cos(this.yaw) * strafe,
        -Math.cos(this.yaw) * forward - Math.sin(this.yaw) * strafe,
      );
      want.multiplyScalar(speed);
    } else if (this.target) {
      want.set(this.target[0] - this.x, this.target[1] - this.z);
      const d = want.length();
      if (d < 0.04) {
        this.target = null;
        want.set(0, 0);
      } else want.multiplyScalar(Math.min(speed, d * 3.5) / d);
    }
    this.velocity.lerp(want, 1 - Math.exp(-dt * 10));
    const [x, z] = resolve(this.x + this.velocity.x * dt, this.z + this.velocity.y * dt);
    // give up on a destination we can no longer get closer to
    if (this.target && Math.hypot(x - this.x, z - this.z) < speed * dt * 0.08) this.target = null;
    this.stride += Math.hypot(x - this.x, z - this.z);
    this.x = x;
    this.z = z;
    this.height += (EYE - this.height) * (1 - Math.exp(-dt * 1.5));
  }

  apply(camera: THREE.PerspectiveCamera) {
    const bob = Math.sin(this.stride * 6.5) * 0.016 * Math.min(1, this.velocity.length());
    camera.position.set(this.x, this.height + bob, this.z);
    camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
  }
}
