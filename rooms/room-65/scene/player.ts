import * as THREE from "three";

const EYE = 1.62;
const CELL = 0.12;
const X0 = -4.4;
const Z0 = -6.2;
const COLS = Math.ceil(8.8 / CELL);
const ROWS = Math.ceil(9.6 / CELL);
const REACH = 0.24;

// Furniture footprints as [x0, x1, y0, y1] in the model's floor plan (y towards the stern).
const BLOCKS: [number, number, number, number][] = [
  [-4.2, -1.95, -1.66, 0.4], [-4.2, -3.6, -2.25, -1.6], [-4.2, -3.6, 0.4, 1.02],
  [-4.2, -3.35, 1.6, 2.3], [3.42, 4.2, -0.48, 1.32], [2.72, 3.3, 0.16, 0.7], [3.5, 4.2, -2.8, -1.25],
  [1.6, 2.5, -3.1, -2.15], [2.75, 4.2, -3.4, -2.8], [-4.2, -2.95, -3.4, -2.6], [-0.2, 0.2, 1.75, 2.15],
  [1.5, 2.0, 4.7, 5.25], [-2.3, -1.5, 4.0, 5.6],
];
const DOORS = [-3.05, 3.05];

function walkable(x: number, z: number): boolean {
  const y = -z;
  for (const [a, b, c, d] of BLOCKS) {
    if (x > a - REACH && x < b + REACH && y > c - REACH && y < d + REACH) return false;
  }
  if (y > -3.4 + 0.42 && y < 3.0 - 0.28) return Math.abs(x) < 4.2 - 0.36;
  if (y >= 2.7 && y <= 3.5) return DOORS.some((d) => Math.abs(x - d) < 0.27);
  return y > 3.2 && (x / 4.28) ** 2 + ((y - 3.2) / 2.5) ** 2 < 1;
}

export interface Pose {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
}

export class Player {
  readonly position = new THREE.Vector3(-0.15, EYE, 2.72);
  yaw = 0;
  pitch = 0.02;
  lift = 0;
  private velocity = new THREE.Vector2();
  private keys = new Set<string>();
  private path: THREE.Vector2[] = [];
  private arrive?: { yaw: number; pitch: number } | null;
  private onArrive?: () => void;
  private bob = 0;
  private free: Uint8Array;

  constructor(readonly camera: THREE.PerspectiveCamera) {
    this.free = new Uint8Array(COLS * ROWS);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) this.free[r * COLS + c] = walkable(X0 + (c + 0.5) * CELL, Z0 + (r + 0.5) * CELL) ? 1 : 0;
    }
  }

  get outside() {
    return THREE.MathUtils.smoothstep(-this.position.z, 2.7, 3.6);
  }

  key(code: string, down: boolean) {
    if (down) {
      this.keys.add(code);
      if (/^(Key[WASD]|Arrow)/.test(code)) this.stop();
    } else this.keys.delete(code);
  }

  releaseKeys() {
    this.keys.clear();
  }

  look(dx: number, dy: number) {
    this.arrive = null;
    this.yaw += dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy, -1.35, 1.35);
  }

  stop() {
    this.path = [];
    this.arrive = null;
    this.onArrive = undefined;
  }

  walkTo(x: number, z: number, pose?: { yaw: number; pitch: number }, onArrive?: () => void) {
    const path = this.route(x, z);
    if (!path) return false;
    this.path = path;
    this.arrive = pose ?? null;
    this.onArrive = onArrive;
    return true;
  }

  private nearest(x: number, z: number): number {
    let best = -1;
    let distance = Infinity;
    for (let i = 0; i < this.free.length; i++) {
      if (!this.free[i]) continue;
      const d = (X0 + ((i % COLS) + 0.5) * CELL - x) ** 2 + (Z0 + (Math.floor(i / COLS) + 0.5) * CELL - z) ** 2;
      if (d < distance) [best, distance] = [i, d];
    }
    return best;
  }

  /** Breadth-first flood from the goal, then a walk downhill with the corners pulled straight. */
  private route(x: number, z: number): THREE.Vector2[] | null {
    const start = this.nearest(this.position.x, this.position.z);
    const goal = this.nearest(x, z);
    const cost = new Float32Array(this.free.length).fill(Infinity);
    const queue = [goal];
    cost[goal] = 0;
    const steps = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      for (const [dc, dr, w] of steps) {
        const c = (i % COLS) + dc;
        const r = Math.floor(i / COLS) + dr;
        const n = r * COLS + c;
        if (c < 0 || r < 0 || c >= COLS || r >= ROWS || !this.free[n] || cost[n] <= cost[i] + w + 1e-3) continue;
        cost[n] = cost[i] + w;
        queue.push(n);
      }
    }
    if (cost[start] === Infinity) return null;
    const at = (i: number) => new THREE.Vector2(X0 + ((i % COLS) + 0.5) * CELL, Z0 + (Math.floor(i / COLS) + 0.5) * CELL);
    const cells = [at(start)];
    for (let i = start; i !== goal; ) {
      let next = i;
      for (const [dc, dr] of steps) {
        const n = i + dr * COLS + dc;
        if (cost[n] < cost[next]) next = n;
      }
      if (next === i) break;
      i = next;
      cells.push(at(i));
    }
    const path: THREE.Vector2[] = [];
    let from = new THREE.Vector2(this.position.x, this.position.z);
    for (let i = 0; i < cells.length; ) {
      let far = i;
      for (let j = cells.length - 1; j > i; j--) {
        if (this.clear(from, cells[j])) {
          far = j;
          break;
        }
      }
      from = cells[far];
      path.push(from);
      i = far + 1;
    }
    return path;
  }

  private clear(a: THREE.Vector2, b: THREE.Vector2) {
    const n = Math.ceil(a.distanceTo(b) / 0.06);
    for (let i = 0; i <= n; i++) {
      const t = i / Math.max(n, 1);
      if (!walkable(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
    }
    return true;
  }

  update(dt: number) {
    const held = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    const forward = held("KeyW", "ArrowUp") - held("KeyS", "ArrowDown");
    const side = held("KeyD", "ArrowRight") - held("KeyA", "ArrowLeft");
    const want = new THREE.Vector2();
    const speed = held("ShiftLeft", "ShiftRight") ? 3.6 : 2.1;
    if (forward || side) {
      const s = Math.sin(this.yaw);
      const c = Math.cos(this.yaw);
      want.set(side * c - forward * s, -side * s - forward * c).setLength(speed);
    } else if (this.path.length) {
      const p = this.path[0];
      want.set(p.x - this.position.x, p.y - this.position.z);
      const d = want.length();
      const last = this.path.length === 1;
      if (d < (last ? 0.05 : 0.14)) {
        this.path.shift();
        if (!this.path.length) {
          const done = this.onArrive;
          this.onArrive = undefined;
          done?.();
        }
        want.set(0, 0);
      } else {
        want.setLength(last ? Math.min(2.5, d * 3 + 0.15) : 2.5);
        if (d > 0.35 && this.arrive === undefined) this.turn(Math.atan2(-want.x, -want.y), 0, dt * 2.2);
        else if (this.arrive && !last) this.turn(Math.atan2(-want.x, -want.y), 0, dt * 2.6);
      }
    }
    if (this.arrive && this.path.length <= 1) {
      this.turn(this.arrive.yaw, this.arrive.pitch, dt * 3.4);
      if (!this.path.length && Math.abs(this.angle(this.arrive.yaw - this.yaw)) + Math.abs(this.arrive.pitch - this.pitch) < 0.004) this.arrive = null;
    }
    this.velocity.lerp(want, 1 - Math.exp(-dt * 11));
    const nx = this.position.x + this.velocity.x * dt;
    const nz = this.position.z + this.velocity.y * dt;
    const here = walkable(this.position.x, this.position.z);
    if (walkable(nx, this.position.z) || !here) this.position.x = nx;
    if (walkable(this.position.x, nz) || !here) this.position.z = nz;
    const pace = this.velocity.length();
    this.bob += dt * pace * 3.6;
    this.camera.position.set(
      this.position.x,
      EYE + this.lift + Math.sin(this.bob * 2) * 0.012 * Math.min(1, pace / 2),
      this.position.z,
    );
    this.camera.rotation.set(this.pitch, this.yaw, Math.sin(this.bob) * 0.0025 * Math.min(1, pace / 2), "YXZ");
  }

  private angle(a: number) {
    return Math.atan2(Math.sin(a), Math.cos(a));
  }

  private turn(yaw: number, pitch: number, k: number) {
    const f = 1 - Math.exp(-k);
    this.yaw += this.angle(yaw - this.yaw) * f;
    this.pitch += (pitch - this.pitch) * f;
  }
}
