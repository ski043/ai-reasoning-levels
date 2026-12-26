import * as THREE from "three";
import { ease } from "./noise";

export const EYE = 1.62;
const RADIUS = 0.27;
/** Where feet can go: the room, the doorway, the balcony. [x0, x1, z0, z1] */
const FLOORS = [[-3.95, 3.95, -3.12, 3.33], [-0.72, 0.72, -4.0, -3.0], [-2.55, 2.55, -5.62, -3.86]];
/** Furniture. Circles are [x, z, r]; boxes are [x0, x1, z0, z1]. */
const CIRCLES = [[1.95, 0.45, 0.6], [2.2, -2.3, 0.33], [-2.55, -2.3, 0.62], [-3.72, -1.62, 0.32], [-3.25, 2.7, 0.55], [2.95, 2.62, 1.0], [1.75, -5.05, 0.4], [-1.85, -5.1, 0.3], [-1.2, -5.35, 0.28], [1.15, 0.75, 0.22], [2.55, 1.05, 0.22]];
const BOXES = [[-4.2, -1.36, -1.1, 0.9], [3.35, 4.2, -2.05, -0.3], [3.6, 4.2, 0.5, 1.5]];

export const outdoors = (z: number) => z < -3.55;

function walkable(x: number, z: number, r = RADIUS): boolean {
  if (!FLOORS.some(([a, b, c, d]) => x >= a && x <= b && z >= c && z <= d)) return false;
  if (CIRCLES.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr + r)) return false;
  return !BOXES.some(([a, b, c, d]) => x > a - r && x < b + r && z > c - r && z < d + r);
}

// --- A coarse grid is plenty for finding a way around the furniture. ---
const CELL = 0.2, GX = 42, GZ = 48, OX = -4.1, OZ = -5.8;
const cellAt = (x: number, z: number) => [Math.round((x - OX) / CELL), Math.round((z - OZ) / CELL)] as const;

function clearLine(a: THREE.Vector2, b: THREE.Vector2) {
  const n = Math.ceil(a.distanceTo(b) / 0.08);
  for (let i = 1; i <= n; i++) if (!walkable(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n, RADIUS * 0.8)) return false;
  return true;
}

function route(from: THREE.Vector2, to: THREE.Vector2): THREE.Vector2[] {
  if (clearLine(from, to)) return [to];
  const [sx, sz] = cellAt(from.x, from.y);
  const prev = new Int32Array(GX * GZ).fill(-1);
  const start = sz * GX + sx;
  let queue = [start], best = start, bestD = Infinity;
  prev[start] = start;
  while (queue.length) {
    const next: number[] = [];
    for (const c of queue) {
      const cx = c % GX, cz = (c / GX) | 0, d = Math.hypot(OX + cx * CELL - to.x, OZ + cz * CELL - to.y);
      if (d < bestD) (bestD = d), (best = c);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = cx + dx, nz = cz + dz, n = nz * GX + nx;
        if (nx < 0 || nz < 0 || nx >= GX || nz >= GZ || prev[n] >= 0 || !walkable(OX + nx * CELL, OZ + nz * CELL)) continue;
        prev[n] = c;
        next.push(n);
      }
    }
    queue = next;
  }
  const cells: THREE.Vector2[] = [];
  for (let c = best; c !== start; c = prev[c]) cells.unshift(new THREE.Vector2(OX + (c % GX) * CELL, OZ + ((c / GX) | 0) * CELL));
  if (walkable(to.x, to.y)) cells.push(to);
  const path: THREE.Vector2[] = [];
  let at = from;
  for (let i = 0; i < cells.length; i++) if (i === cells.length - 1 || !clearLine(at, cells[i + 1])) path.push((at = cells[i]));
  return path;
}

export class Player {
  position = new THREE.Vector3(0.1, EYE, 2.75);
  yaw = 0;
  pitch = 0.03;
  keys = new Set<string>();
  /** Set while the guest is sitting or lying somewhere. */
  seat: THREE.Vector3 | null = null;
  onStep: () => void = () => {};
  private path: THREE.Vector2[] = [];
  private arrive: (() => void) | null = null;
  private turnTo: { yaw: number; pitch: number } | null = null;
  private velocity = new THREE.Vector2();
  private stride = 0;
  private stuck = 0;
  private bob = 0;

  look(dx: number, dy: number) {
    this.turnTo = null;
    this.yaw -= dx;
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - dy));
  }
  face(x: number, y: number, z: number, from = this.position) {
    const dx = x - from.x, dz = z - from.z;
    const yaw = Math.atan2(-dx, -dz);
    this.turnTo = { yaw: this.yaw + Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)), pitch: Math.atan2(y - from.y, Math.hypot(dx, dz)) };
  }
  walkTo(x: number, z: number, arrive?: () => void) {
    this.stand();
    this.path = route(new THREE.Vector2(this.position.x, this.position.z), new THREE.Vector2(x, z));
    this.arrive = arrive ?? null;
    this.stuck = 0;
  }
  sit(at: THREE.Vector3) {
    this.path = [];
    this.seat = at;
  }
  stand() {
    if (!this.seat) return;
    this.seat = null;
    // Step off the furniture to the nearest free spot.
    let best = new THREE.Vector2(0, 0), d = Infinity;
    for (let i = 0; i < GX * GZ; i++) {
      const x = OX + (i % GX) * CELL, z = OZ + ((i / GX) | 0) * CELL, q = Math.hypot(x - this.position.x, z - this.position.z);
      if (q < d && walkable(x, z)) (d = q), (best = new THREE.Vector2(x, z));
    }
    this.position.set(best.x, this.position.y, best.y);
  }
  get walking() {
    return this.path.length > 0;
  }

  update(dt: number) {
    const k = this.keys;
    const f = +(k.has("KeyW") || k.has("ArrowUp")) - +(k.has("KeyS") || k.has("ArrowDown"));
    const s = +k.has("KeyD") - +k.has("KeyA");
    const turn = +(k.has("ArrowLeft") || k.has("KeyQ")) - +(k.has("ArrowRight") || k.has("KeyE"));
    if (turn) this.look(-turn * dt * 1.9, 0);
    if (f || s) {
      this.path = [];
      this.arrive = null;
      this.stand();
    }
    const want = new THREE.Vector2();
    if (f || s) {
      const l = Math.hypot(f, s), v = k.has("ShiftLeft") || k.has("ShiftRight") ? 3.6 : 2.3;
      want.set((-Math.sin(this.yaw) * f + Math.cos(this.yaw) * s) / l, (-Math.cos(this.yaw) * f - Math.sin(this.yaw) * s) / l).multiplyScalar(v);
    } else if (this.path.length) {
      const target = this.path[0], here = new THREE.Vector2(this.position.x, this.position.z), d = target.distanceTo(here);
      if (d < (this.path.length > 1 ? 0.22 : 0.05)) {
        this.path.shift();
        if (!this.path.length) this.finish();
      } else want.copy(target).sub(here).normalize().multiplyScalar(Math.min(2.7, 0.35 + d * 3.2));
    }
    this.velocity.set(ease(this.velocity.x, want.x, 11, dt), ease(this.velocity.y, want.y, 11, dt));
    if (this.seat) {
      this.position.x = ease(this.position.x, this.seat.x, 4, dt);
      this.position.y = ease(this.position.y, this.seat.y, 4, dt);
      this.position.z = ease(this.position.z, this.seat.z, 4, dt);
    } else {
      const { x, z } = this.position, nx = x + this.velocity.x * dt, nz = z + this.velocity.y * dt;
      // Slide along whatever is in the way. If something already overlaps us, let us walk out.
      const inside = !walkable(x, z);
      if (inside || walkable(nx, z)) this.position.x = nx;
      if (inside || walkable(this.position.x, nz)) this.position.z = nz;
      if (inside && !walkable(this.position.x, this.position.z)) this.push();
      const moved = Math.hypot(this.position.x - x, this.position.z - z);
      if (this.path.length && moved < 0.2 * dt) {
        this.stuck += dt;
        if (this.stuck > 0.5) {
          this.path = [];
          this.finish();
        }
      }
      this.stride += moved;
      this.bob += moved;
      if (this.stride > 0.72) {
        this.stride = 0;
        this.onStep();
      }
      this.position.y = ease(this.position.y, EYE + Math.sin(this.bob * 8.6) * 0.012, 9, dt);
    }
    if (this.turnTo) {
      this.yaw = ease(this.yaw, this.turnTo.yaw, 4.5, dt);
      this.pitch = ease(this.pitch, this.turnTo.pitch, 4.5, dt);
      if (Math.abs(this.yaw - this.turnTo.yaw) + Math.abs(this.pitch - this.turnTo.pitch) < 0.003) this.turnTo = null;
    }
  }
  private finish() {
    const done = this.arrive;
    this.arrive = null;
    done?.();
  }
  private push() {
    for (let r = 0.05; r < 1.5; r += 0.05)
      for (let a = 0; a < 16; a++) {
        const x = this.position.x + Math.cos((a / 16) * 6.283) * r, z = this.position.z + Math.sin((a / 16) * 6.283) * r;
        if (walkable(x, z)) return void this.position.set(x, this.position.y, z);
      }
  }
}
