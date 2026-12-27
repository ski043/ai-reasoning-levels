/**
 * The guest: walking, looking around, collision, and finding a way to a spot
 * that was clicked.
 */
import * as THREE from "three";
import type { Obstacle } from "./context";
import { EYE, SPAWN } from "./layout";
import { clamp, damp } from "./util/random";

const RADIUS = 0.21;
/** The floor a guest may stand on: room, doorway and balcony. */
const REGIONS: { x0: number; x1: number; z0: number; z1: number }[] = [
  { x0: -4.76, x1: 4.76, z0: -3.96, z1: 3.96 },
  { x0: 4.6, x1: 5.7, z0: -2.62, z1: -1.38 },
  { x0: 5.56, x1: 7.56, z0: -6.26, z1: 0.56 },
  { x0: 5.2, x1: 7.56, z0: -6.26, z1: -4.76 },
];

const CELL = 0.18;
const GRID = { x0: -4.8, z0: -6.3, cols: Math.ceil(12.4 / CELL), rows: Math.ceil(10.3 / CELL) };

export class Player {
  readonly position = new THREE.Vector3(SPAWN.x, EYE, SPAWN.z);
  yaw: number = SPAWN.yaw;
  pitch: number = SPAWN.pitch;
  enabled = false;
  private keys = new Set<string>();
  private velocity = new THREE.Vector2();
  private path: THREE.Vector2[] = [];
  private arrive: { yaw: number; pitch: number } | null = null;
  private blockedFor = 0;
  private stride = 0;
  private bob = 0;
  onStep: (outside: boolean) => void = () => {};

  constructor(private obstacles: Obstacle[]) {}

  get outside() {
    return this.position.x > 5.2;
  }

  get walking() {
    return this.path.length > 0;
  }

  key(code: string, down: boolean) {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  releaseKeys() {
    this.keys.clear();
  }

  /** Turn by a drag, in radians. */
  look(dx: number, dy: number) {
    this.yaw += dx;
    this.pitch = clamp(this.pitch + dy, -1.25, 1.25);
    this.arrive = null;
  }

  reset() {
    this.position.set(SPAWN.x, EYE, SPAWN.z);
    this.yaw = SPAWN.yaw;
    this.pitch = SPAWN.pitch;
    this.path = [];
  }

  private walkable(x: number, z: number, planning = false) {
    let inside = false;
    for (const r of REGIONS) {
      if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) {
        inside = true;
        break;
      }
    }
    if (!inside) return false;
    for (const o of this.obstacles) {
      if (x > o.x0 - RADIUS && x < o.x1 + RADIUS && z > o.z0 - RADIUS && z < o.z1 + RADIUS) {
        if (planning && o.planned !== undefined ? o.planned : !o.active || o.active()) return false;
      }
    }
    return true;
  }

  /** Walks to a point, around the furniture, then turns to face `face`. */
  walkTo(x: number, z: number, face?: { yaw: number; pitch: number }) {
    this.path = this.findPath(x, z);
    this.arrive = face ?? null;
    this.blockedFor = 0;
    return this.path.length > 0;
  }

  stop() {
    this.path = [];
    this.arrive = null;
  }

  private cellOf(x: number, z: number) {
    const c = clamp(Math.floor((x - GRID.x0) / CELL), 0, GRID.cols - 1);
    const r = clamp(Math.floor((z - GRID.z0) / CELL), 0, GRID.rows - 1);
    return r * GRID.cols + c;
  }

  private centre(cell: number) {
    return new THREE.Vector2(
      GRID.x0 + ((cell % GRID.cols) + 0.5) * CELL,
      GRID.z0 + (Math.floor(cell / GRID.cols) + 0.5) * CELL,
    );
  }

  private clear(a: THREE.Vector2, b: THREE.Vector2) {
    const steps = Math.ceil(a.distanceTo(b) / 0.08);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!this.walkable(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, true)) return false;
    }
    return true;
  }

  /** A* over a floor grid, then pulled taut. */
  private findPath(tx: number, tz: number): THREE.Vector2[] {
    const { cols, rows } = GRID;
    const open = new Uint8Array(cols * rows);
    for (let i = 0; i < open.length; i++) {
      const p = this.centre(i);
      open[i] = this.walkable(p.x, p.y, true) ? 1 : 0;
    }
    const nearestOpen = (cell: number) => {
      if (open[cell]) return cell;
      const target = this.centre(cell);
      let best = -1;
      let bestD = 1.6;
      for (let i = 0; i < open.length; i++) {
        if (!open[i]) continue;
        const d = this.centre(i).distanceTo(target);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    };
    const start = nearestOpen(this.cellOf(this.position.x, this.position.z));
    const goal = nearestOpen(this.cellOf(tx, tz));
    if (start < 0 || goal < 0) return [];

    const cost = new Float32Array(open.length).fill(Infinity);
    const from = new Int32Array(open.length).fill(-1);
    const done = new Uint8Array(open.length);
    const frontier: [number, number][] = [[0, start]];
    cost[start] = 0;
    const goalP = this.centre(goal);
    while (frontier.length) {
      let bi = 0;
      for (let i = 1; i < frontier.length; i++) if (frontier[i][0] < frontier[bi][0]) bi = i;
      const [, cell] = frontier.splice(bi, 1)[0];
      if (cell === goal) break;
      if (done[cell]) continue;
      done[cell] = 1;
      const c = cell % cols;
      const r = Math.floor(cell / cols);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
          const next = nr * cols + nc;
          if (!open[next] || done[next]) continue;
          if (dr && dc && (!open[r * cols + nc] || !open[nr * cols + c])) continue;
          const g = cost[cell] + (dr && dc ? 1.414 : 1);
          if (g < cost[next]) {
            cost[next] = g;
            from[next] = cell;
            frontier.push([g + this.centre(next).distanceTo(goalP) / CELL, next]);
          }
        }
      }
    }
    if (goal !== start && from[goal] < 0) return [];
    const cells: THREE.Vector2[] = [];
    for (let at = goal; at !== -1 && at !== start; at = from[at]) cells.unshift(this.centre(at));
    if (this.walkable(tx, tz, true)) cells.push(new THREE.Vector2(tx, tz));
    // keep only the corners that matter
    const path: THREE.Vector2[] = [];
    let anchor = new THREE.Vector2(this.position.x, this.position.z);
    for (let i = 0; i < cells.length; i++) {
      if (i + 1 < cells.length && this.clear(anchor, cells[i + 1])) continue;
      path.push(cells[i]);
      anchor = cells[i];
    }
    return path;
  }

  private tryMove(dx: number, dz: number) {
    const x = this.position.x;
    const z = this.position.z;
    const stuck = !this.walkable(x, z);
    const free = (nx: number, nz: number) =>
      stuck
        ? REGIONS.some((r) => nx >= r.x0 && nx <= r.x1 && nz >= r.z0 && nz <= r.z1)
        : this.walkable(nx, nz);
    if (free(x + dx, z + dz)) this.position.set(x + dx, this.position.y, z + dz);
    else if (dx && free(x + dx, z)) this.position.x = x + dx;
    else if (dz && free(x, z + dz)) this.position.z = z + dz;
  }

  update(dt: number) {
    let ix = 0;
    let iz = 0;
    if (this.enabled) {
      const k = this.keys;
      if (k.has("KeyW") || k.has("ArrowUp")) iz -= 1;
      if (k.has("KeyS") || k.has("ArrowDown")) iz += 1;
      if (k.has("KeyA")) ix -= 1;
      if (k.has("KeyD")) ix += 1;
      if (k.has("ArrowLeft")) this.yaw += dt * 1.8;
      if (k.has("ArrowRight")) this.yaw -= dt * 1.8;
      if (k.has("KeyQ")) this.yaw += dt * 1.8;
      if (k.has("KeyR")) this.yaw -= dt * 1.8;
    }
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const speed = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 4.1 : 2.3;
    let wantX = 0;
    let wantZ = 0;
    if (ix || iz) {
      this.stop();
      const n = Math.hypot(ix, iz);
      wantX = ((ix * cos + iz * sin) / n) * speed;
      wantZ = ((-ix * sin + iz * cos) / n) * speed;
    } else if (this.path.length) {
      const target = this.path[0];
      const dx = target.x - this.position.x;
      const dz = target.y - this.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.12) {
        this.path.shift();
      } else {
        const pace = Math.min(2.5, this.path.length === 1 ? 0.6 + d * 2.4 : 2.5);
        wantX = (dx / d) * pace;
        wantZ = (dz / d) * pace;
        // drift the gaze toward where we are going
        const heading = Math.atan2(-dx, -dz);
        const turn = Math.atan2(Math.sin(heading - this.yaw), Math.cos(heading - this.yaw));
        if (d > 0.7) this.yaw += turn * Math.min(1, dt * 2.2);
        this.pitch = damp(this.pitch, -0.06, 1.2, dt);
      }
    } else if (this.arrive) {
      const turn = Math.atan2(Math.sin(this.arrive.yaw - this.yaw), Math.cos(this.arrive.yaw - this.yaw));
      this.yaw += turn * Math.min(1, dt * 4);
      this.pitch = damp(this.pitch, this.arrive.pitch, 4, dt);
      if (Math.abs(turn) < 0.01 && Math.abs(this.pitch - this.arrive.pitch) < 0.01) this.arrive = null;
    }

    this.velocity.x = damp(this.velocity.x, wantX, 12, dt);
    this.velocity.y = damp(this.velocity.y, wantZ, 12, dt);
    const beforeX = this.position.x;
    const beforeZ = this.position.z;
    // short sub-steps so a slow frame cannot tunnel through furniture
    const steps = Math.max(1, Math.ceil((this.velocity.length() * dt) / 0.08));
    for (let i = 0; i < steps; i++) this.tryMove((this.velocity.x * dt) / steps, (this.velocity.y * dt) / steps);
    const moved = Math.hypot(this.position.x - beforeX, this.position.z - beforeZ);

    if (this.path.length && moved < dt * 0.25) {
      this.blockedFor += dt;
      if (this.blockedFor > 1.6) this.stop();
    } else {
      this.blockedFor = 0;
    }

    if (moved > dt * 0.3) {
      this.stride += moved;
      this.bob += moved * 8.6;
      if (this.stride > 0.72) {
        this.stride = 0;
        this.onStep(this.outside);
      }
    }
    this.position.y = EYE + Math.sin(this.bob) * 0.018;
  }
}
