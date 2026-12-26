/** The floor plan: where a visitor can stand, and how to get from one spot to another. */

type Box = [x0: number, x1: number, z0: number, z1: number];
type Disc = [x: number, z: number, r: number];

const BODY = 0.2;

const BOXES: Box[] = [
  [-1.02, 1.02, 2.14, 4.5], // bed
  [-5, -4.56, -1.24, 1.24], [-5, -4.02, -0.95, 0.95], // chimney and hearth
  [-5, -4.28, 2.2, 2.95], // suitcases
  [3.98, 5, -2.38, -0.52], // chaise
  [4.18, 5, 0.92, 2.58], // desk
  [2.58, 3.96, 3.98, 4.5], // console
  [-3.05, -2.95, -4.7, -4.0], [-4.55, -4.45, -4.7, -4.0], // open doors on the left
  [2.95, 3.05, -4.7, -4.0], [4.45, 4.55, -4.7, -4.0], // and on the right
];
const DISCS: Disc[] = [
  [-1.5, 4.16, 0.27], [1.5, 4.16, 0.27],
  [-3.02, -1.42, 0.46], [-3.05, 1.35, 0.46], [-3.18, -0.62, 0.25],
  [-4.52, -3.3, 0.24], // palm
  [-2.3, -2.62, 0.46], // champagne
  [0, -3.72, 0.24], [-0.4, -4.12, 0.06], [0.4, -4.12, 0.06],
  [3.70, 1.62, 0.26],
  [-1.9, -6.15, 0.31], [-2.55, -6.35, 0.24], [-1.3, -6.3, 0.24], [1.75, -6.45, 0.28],
];

export interface Spot {
  x: number;
  z: number;
}

const CELL = 0.13;
const X0 = -5.4;
const Z0 = -7.0;
const COLS = Math.ceil(10.8 / CELL);
const ROWS = Math.ceil(11.4 / CELL);

export class Plan {
  constructor(private readonly open: () => [boolean, boolean]) {}

  free(x: number, z: number): boolean {
    const inside = x > -5 + BODY && x < 5 - BODY && z > -4.5 + BODY && z < 4.5 - BODY;
    const outside = x > -5.5 + BODY && x < 5.5 - BODY && z > -7.04 + BODY && z < -5.0 - BODY;
    if (!inside && !outside) {
      const [left, right] = this.open();
      const passage = z <= -4.5 + BODY && z >= -5.0 - BODY && Math.abs(Math.abs(x) - 3.75) < 0.75 - BODY * 0.8;
      if (!passage || !(x < 0 ? left : right)) return false;
    }
    for (const [x0, x1, z0, z1] of BOXES) if (x > x0 - BODY && x < x1 + BODY && z > z0 - BODY && z < z1 + BODY) return false;
    for (const [cx, cz, r] of DISCS) if ((x - cx) ** 2 + (z - cz) ** 2 < (r + BODY) ** 2) return false;
    return true;
  }

  /** Moves a step, sliding along whatever is in the way. */
  step(from: Spot, dx: number, dz: number): Spot {
    const length = Math.hypot(dx, dz);
    if (length < 1e-6) return from;
    // Whoever has ended up a little too close to something may always walk away from it.
    const away = 0.3 / length;
    if (!this.free(from.x, from.z) && this.free(from.x + dx * away, from.z + dz * away)) return { x: from.x + dx, z: from.z + dz };
    for (const turn of [0, 0.35, -0.35, 0.75, -0.75, 1.15, -1.15, 1.45, -1.45]) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const x = from.x + (dx * c - dz * s) * c;
      const z = from.z + (dx * s + dz * c) * c;
      if (this.free(x, z)) return { x, z };
    }
    return from;
  }

  clear(a: Spot, b: Spot): boolean {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.06);
    for (let i = 1; i <= n; i++) if (!this.free(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
    return true;
  }

  /** The shortest way round the furniture; ends as near to the goal as one can stand. */
  route(from: Spot, goal: Spot): Spot[] {
    if (this.free(goal.x, goal.z) && this.clear(from, goal)) return [goal];
    const count = COLS * ROWS;
    const spot = (i: number): Spot => ({ x: X0 + ((i % COLS) + 0.5) * CELL, z: Z0 + (Math.floor(i / COLS) + 0.5) * CELL });
    const near = (s: Spot, reach: number): number => {
      let best = -1;
      let least = Infinity;
      for (let i = 0; i < count; i++) {
        const p = spot(i);
        const d = Math.hypot(p.x - s.x, p.z - s.z);
        if (d < least && d < reach && this.free(p.x, p.z)) {
          least = d;
          best = i;
        }
      }
      return best;
    };
    const first = near(from, 1);
    const last = near(goal, 2.5);
    if (first < 0 || last < 0) return [];
    const cost = new Float32Array(count).fill(Infinity);
    const back = new Int32Array(count).fill(-1);
    const open: [number, number][] = [[0, first]];
    const end = spot(last);
    cost[first] = 0;
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[k][0]) k = i;
      const [, here] = open.splice(k, 1)[0];
      if (here === last) break;
      const hx = here % COLS;
      const hy = Math.floor(here / COLS);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = hx + dx;
          const ny = hy + dy;
          if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          const there = ny * COLS + nx;
          const p = spot(there);
          const c = cost[here] + (dx && dy ? 1.414 : 1) * CELL;
          if (c >= cost[there] || !this.free(p.x, p.z)) continue;
          cost[there] = c;
          back[there] = here;
          open.push([c + Math.hypot(p.x - end.x, p.z - end.z), there]);
        }
      }
    }
    if (back[last] < 0 && last !== first) return [];
    const way: Spot[] = [];
    for (let i = last; i >= 0; i = back[i]) way.unshift(spot(i));
    if (this.free(goal.x, goal.z)) way.push(goal);
    // Cut the corners the grid put in.
    const short: Spot[] = [];
    let here = from;
    let i = 0;
    while (i < way.length) {
      let j = way.length - 1;
      while (j > i && !this.clear(here, way[j])) j--;
      here = way[j];
      short.push(here);
      i = j + 1;
    }
    return short;
  }
}

export type Ground = "wood" | "rug" | "snow";

export function groundAt({ x, z }: Spot): Ground {
  if (z < -4.8) return "snow";
  return Math.hypot(x, z + 0.65) < 2.13 ? "rug" : "wood";
}
