/** Where one can stand in the room and on the balcony, and how to get from one place to another. */
import type { Vector3 } from "./space";

export type Place = { x: number; z: number };

const BODY = 0.2; // half the width of a visitor
export const BALCONY_FLOOR = -0.04;

/** Things in the way: x from-to, z from-to, height. */
const BOXES = [
  [-1.08, 1.08, -3, -0.67, 0.8], // bed
  [-1.66, -1.14, -3, -2.52, 0.64],
  [1.14, 1.66, -3, -2.52, 0.64],
  [-3.6, -3.24, -1.5, 0.3, 1.05], // fireplace
  [-3.6, -3.0, -2.88, -1.58, 2.0], // wardrobe
  [2.94, 3.6, 0.36, 1.74, 0.78], // desk
  [3.3, 3.6, -0.78, -0.06, 0.5], // suitcase
];
/** Round things in the way: x, z, radius, height. */
const DISCS = [
  [0, 1.35, 0.58, 0.74], // the table with the globe
  [-1.98, 0.62, 0.4, 0.75],
  [-2.62, -0.36, 0.2, 0.38],
  [-2.92, 1.18, 0.22, 0.55],
  [-3.2, 2.28, 0.38, 0.9],
  [-3.42, 0.45, 0.1, 0.65],
  [2.6, 1.12, 0.2, 0.5],
  [2.42, 2.26, 0.16, 0.7],
  [2.12, 3.6, 0.22, 0.5],
];

export const onBalcony = (z: number) => z > 3.2;
export const floorAt = (z: number) => (z > 3.3 ? BALCONY_FLOOR : 0);

export function isFree(x: number, z: number) {
  const room = Math.abs(x) < 3.38 && z > -2.8 && z < 2.78;
  const doorway = Math.abs(x) < 0.58 && z > 2.6 && z < 3.7;
  const balcony = Math.abs(x) < 2.2 && z > 3.52 && z < 4.6;
  if (!room && !doorway && !balcony) return false;
  for (const [x0, x1, z0, z1] of BOXES) if (x > x0 - BODY && x < x1 + BODY && z > z0 - BODY && z < z1 + BODY) return false;
  for (const [cx, cz, r] of DISCS) if ((x - cx) ** 2 + (z - cz) ** 2 < (r + BODY) ** 2) return false;
  return true;
}

/** One small step. Whoever walks into something slides along it. */
export function step(from: Place, dx: number, dz: number): Place {
  for (const turn of [0, 0.35, -0.35, 0.75, -0.75, 1.15, -1.15]) {
    const c = Math.cos(turn), s = Math.sin(turn);
    const x = from.x + (dx * c - dz * s) * c, z = from.z + (dx * s + dz * c) * c;
    if (isFree(x, z)) return { x, z };
  }
  return from;
}

// a map of all places, ten centimetres apart
const CELL = 0.1, WIDE = 72, DEEP = 80, LEFT = -3.55, BACK = -2.95;
let map: Uint8Array | null = null;
const spotOf = (k: number): Place => ({ x: LEFT + (k % WIDE) * CELL, z: BACK + Math.floor(k / WIDE) * CELL });

function places() {
  if (!map) {
    map = new Uint8Array(WIDE * DEEP);
    for (let k = 0; k < map.length; k++) {
      const { x, z } = spotOf(k);
      map[k] = isFree(x, z) ? 1 : 0;
    }
  }
  return map;
}

/** The free place that is closest to a point. */
function nearest({ x, z }: Place) {
  const free = places();
  let best = -1, least = Infinity;
  for (let k = 0; k < free.length; k++) {
    if (!free[k]) continue;
    const p = spotOf(k), d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < least) { least = d; best = k; }
  }
  return best;
}

function straight(a: Place, b: Place) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05);
  for (let k = 1; k < n; k++) if (!isFree(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n)) return false;
  return true;
}

/** The shortest way around the furniture, as a few straight pieces. */
export function route(from: Place, to: Place): Place[] {
  const goal = isFree(to.x, to.z) ? to : spotOf(nearest(to));
  if (straight(from, goal)) return [goal];
  const free = places();
  const start = nearest(from), end = nearest(goal);
  const cost = new Float32Array(free.length).fill(Infinity), came = new Int32Array(free.length).fill(-1);
  const open = new Set([start]);
  const ahead = (k: number) => Math.hypot((k % WIDE) - (end % WIDE), Math.floor(k / WIDE) - Math.floor(end / WIDE));
  cost[start] = 0;
  while (open.size) {
    let k = -1, least = Infinity;
    for (const o of open) {
      const c = cost[o] + ahead(o);
      if (c < least) { least = c; k = o; }
    }
    if (k === end) break;
    open.delete(k);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = (k % WIDE) + dx, z = Math.floor(k / WIDE) + dz, n = z * WIDE + x;
        if ((!dx && !dz) || x < 0 || z < 0 || x >= WIDE || z >= DEEP || !free[n]) continue;
        const c = cost[k] + Math.hypot(dx, dz);
        if (c < cost[n]) { cost[n] = c; came[n] = k; open.add(n); }
      }
    }
  }
  if (came[end] < 0) return [goal];
  const steps: Place[] = [goal];
  for (let k = end; k !== start && k >= 0; k = came[k]) steps.unshift(spotOf(k));
  const way: Place[] = [];
  let at = from;
  for (let k = 0; k < steps.length; ) {
    let far = k;
    for (let n = steps.length - 1; n > k; n--) if (straight(at, steps[n])) { far = n; break; }
    way.push((at = steps[far]));
    k = far + 1;
  }
  return way;
}

/** Where on the floor somebody points: straight down the line of sight, or to the foot of whatever is in between. */
export function pointedAt(eye: Vector3, ray: Vector3): Place | null {
  for (let d = 0.2; d < 12; d += 0.05) {
    const x = eye.x + ray.x * d, y = eye.y + ray.y * d, z = eye.z + ray.z * d;
    const thing = BOXES.some(([x0, x1, z0, z1, high]) => y < high && x > x0 && x < x1 && z > z0 && z < z1) || DISCS.some(([cx, cz, r, high]) => y < high && (x - cx) ** 2 + (z - cz) ** 2 < r * r);
    if (y <= floorAt(z) || thing) return Math.abs(x) < 3.7 && z > -3.1 && z < 5.0 && (z < 3.3 || Math.abs(x) < 2.6) ? { x, z } : null;
    if (Math.abs(x) > 3.6 && z < 3.3) return null;
  }
  return null;
}
