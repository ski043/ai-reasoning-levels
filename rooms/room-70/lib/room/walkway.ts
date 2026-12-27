import { BALCONY, DOOR, ROOM } from "./layout";

/**
 * Where one can walk. Furniture is a list of boxes, discs and capsules seen from above;
 * paths are found on a fine grid and then pulled straight.
 */

export interface Point {
  x: number;
  z: number;
}

type Obstacle =
  | { kind: "box"; x0: number; x1: number; z0: number; z1: number }
  | { kind: "disc"; x: number; z: number; r: number };

const box = (x0: number, x1: number, z0: number, z1: number): Obstacle => ({ kind: "box", x0, x1, z0, z1 });
const disc = (x: number, z: number, r: number): Obstacle => ({ kind: "disc", x, z, r });

const FURNITURE: readonly Obstacle[] = [
  box(-3.6, -1.36, -0.9, 1.1), // bed
  box(-3.6, -3.1, -1.42, -0.9),
  box(-3.6, -3.1, 1.1, 1.62),
  box(2.86, 3.6, -1.56, 0.26), // desk
  disc(2.42, -0.55, 0.27), // chair
  disc(-2.62, -2.25, 0.5), // armchair
  disc(-1.62, -2.72, 0.26), // champagne
  disc(2.62, -2.55, 0.3), // telescope
  box(-3.6, -2.08, 2.62, 3.4), // stove
  box(-1.38, 0.02, 2.92, 3.4), // gramophone
  box(0.6, 1.44, 2.76, 3.4), // cases
  // window wall on both sides of the door
  box(ROOM.minX, DOOR.minX, BALCONY.maxZ, ROOM.minZ),
  box(DOOR.maxX, ROOM.maxX, BALCONY.maxZ, ROOM.minZ),
  disc(-2.2, -5.12, 0.3), // little firs
  disc(2.2, -5.12, 0.3),
];

/** Half the width of a guest, seen from above. */
const GUEST = 0.24;
const CELL = 0.1;
const X0 = ROOM.minX, Z0 = BALCONY.minZ;
const COLS = Math.round((ROOM.maxX - X0) / CELL);
const ROWS = Math.round((ROOM.maxZ - Z0) / CELL);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Pushes a point out of one obstacle. */
function pushOut(p: Point, o: Obstacle, margin: number) {
  if (o.kind === "disc") {
    const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), r = o.r + margin;
    if (d >= r) return false;
    const k = d > 1e-6 ? r / d : 0;
    p.x = o.x + (k ? dx * k : r);
    p.z = o.z + dz * k;
    return true;
  }
  const nx = clamp(p.x, o.x0, o.x1), nz = clamp(p.z, o.z0, o.z1);
  const dx = p.x - nx, dz = p.z - nz, d = Math.hypot(dx, dz);
  if (d >= margin) return false;
  if (d > 1e-6) {
    p.x = nx + (dx / d) * margin;
    p.z = nz + (dz / d) * margin;
    return true;
  }
  // inside the box: leave through the nearest side
  const out = [p.x - o.x0, o.x1 - p.x, p.z - o.z0, o.z1 - p.z];
  const side = out.indexOf(Math.min(...out));
  if (side === 0) p.x = o.x0 - margin;
  else if (side === 1) p.x = o.x1 + margin;
  else if (side === 2) p.z = o.z0 - margin;
  else p.z = o.z1 + margin;
  return true;
}

export class Walkway {
  /** 0 shut .. 1 open. A shut door is a wall, an open one leaves its two wings standing on the balcony. */
  door = 0;
  private readonly free: Uint8Array;

  constructor() {
    this.free = new Uint8Array(COLS * ROWS);
    for (let j = 0; j < ROWS; j++)
      for (let i = 0; i < COLS; i++) {
        const p = { x: X0 + (i + 0.5) * CELL, z: Z0 + (j + 0.5) * CELL };
        const q = { ...p };
        this.keepOut(q, GUEST - 0.02, true);
        this.free[j * COLS + i] = Math.hypot(q.x - p.x, q.z - p.z) < 1e-4 ? 1 : 0;
      }
    this.forgetIslands(this.nearestFree({ x: 0.3, z: 1.9 }));
  }

  /** Corners behind the furniture that no way leads to are not floor. */
  private forgetIslands(middle: number) {
    const reached = new Uint8Array(this.free.length);
    const open = [middle];
    reached[middle] = 1;
    while (open.length) {
      const c = open.pop()!, i = c % COLS;
      for (const n of [i > 0 ? c - 1 : -1, i < COLS - 1 ? c + 1 : -1, c - COLS, c + COLS])
        if (n >= 0 && n < reached.length && this.free[n] && !reached[n]) {
          reached[n] = 1;
          open.push(n);
        }
    }
    this.free.set(reached);
  }

  /** Moves a point that is inside something to the nearest place where a guest can stand. */
  resolve(p: Point) {
    for (let i = 0; i < 4; i++) if (!this.keepOut(p, GUEST, this.door > 0.55)) return;
  }

  private keepOut(p: Point, margin: number, doorOpen: boolean) {
    let moved = false;
    const wasInside = p.z > (BALCONY.maxZ + ROOM.minZ) / 2;
    for (const o of FURNITURE) moved = pushOut(p, o, margin) || moved;
    if (!doorOpen && p.z > BALCONY.maxZ - margin && p.z < ROOM.minZ + margin) {
      p.z = wasInside ? ROOM.minZ + margin : BALCONY.maxZ - margin;
      moved = true;
    }
    if (doorOpen && p.z < BALCONY.maxZ) {
      // the open wings stand almost straight out
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) moved = pushOut(p, disc(s * (0.86 + k * 0.05), -3.72 - k * 0.2, 0.05), margin * 0.75) || moved;
    }
    const outside = p.z < BALCONY.maxZ;
    const x = outside ? clamp(p.x, BALCONY.minX + 0.14 + margin, BALCONY.maxX - 0.14 - margin) : clamp(p.x, ROOM.minX + margin, ROOM.maxX - margin);
    const z = clamp(p.z, BALCONY.minZ + 0.12 + margin, ROOM.maxZ - margin);
    if (Math.abs(x - p.x) + Math.abs(z - p.z) > 1e-6) moved = true;
    p.x = x;
    p.z = z;
    return moved;
  }

  isFree(p: Point) {
    const i = Math.floor((p.x - X0) / CELL), j = Math.floor((p.z - Z0) / CELL);
    return i >= 0 && j >= 0 && i < COLS && j < ROWS && this.free[j * COLS + i] === 1;
  }

  private nearestFree(p: Point) {
    let best = -1, bestDistance = Infinity;
    for (let j = 0; j < ROWS; j++)
      for (let i = 0; i < COLS; i++) {
        if (!this.free[j * COLS + i]) continue;
        const d = (X0 + (i + 0.5) * CELL - p.x) ** 2 + (Z0 + (j + 0.5) * CELL - p.z) ** 2;
        if (d < bestDistance) [best, bestDistance] = [j * COLS + i, d];
      }
    return best;
  }

  private sees(a: Point, b: Point) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / (CELL * 0.5));
    for (let k = 1; k < n; k++) if (!this.isFree({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n })) return false;
    return true;
  }

  /** Way from a to b (the door counts as passable). Ends as close to b as one can stand. */
  path(a: Point, b: Point): Point[] {
    const start = this.nearestFree(a), goal = this.nearestFree(b);
    const at = (c: number): Point => ({ x: X0 + ((c % COLS) + 0.5) * CELL, z: Z0 + (Math.floor(c / COLS) + 0.5) * CELL });
    const end = this.isFree(b) ? { x: b.x, z: b.z } : at(goal);
    if (this.sees(a, end)) return [end];

    const cost = new Float32Array(COLS * ROWS).fill(Infinity);
    const from = new Int32Array(COLS * ROWS).fill(-1);
    const open: [number, number][] = [[0, start]];
    cost[start] = 0;
    const g = at(goal);
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[k][0]) k = i;
      const [, c] = open[k];
      open[k] = open[open.length - 1];
      open.pop();
      if (c === goal) break;
      const ci = c % COLS, cj = Math.floor(c / COLS);
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const i = ci + di, j = cj + dj;
          if ((!di && !dj) || i < 0 || j < 0 || i >= COLS || j >= ROWS) continue;
          const n = j * COLS + i;
          if (!this.free[n] || !this.free[cj * COLS + i] || !this.free[j * COLS + ci]) continue;
          const next = cost[c] + Math.hypot(di, dj) * CELL;
          if (next >= cost[n] - 1e-6) continue;
          cost[n] = next;
          from[n] = c;
          const p = at(n);
          open.push([next + Math.hypot(p.x - g.x, p.z - g.z), n]);
        }
    }
    if (from[goal] < 0) return start === goal ? [end] : [];
    const cells: Point[] = [end];
    for (let c = from[goal]; c >= 0 && c !== start; c = from[c]) cells.push(at(c));
    cells.push({ x: a.x, z: a.z });
    cells.reverse();
    // pull the string tight
    const way: Point[] = [];
    for (let i = 0; i < cells.length - 1; ) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.sees(cells[i], cells[j])) j--;
      way.push(cells[j]);
      i = j;
    }
    return way;
  }
}
