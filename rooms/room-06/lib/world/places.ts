import * as THREE from "three";
import { polar } from "./shared";

export type PlaceId = "door" | "lamp" | "horn" | "desk" | "bed" | "telescope" | "chair" | "chart";
export type Place = { eye: THREE.Vector3; look: THREE.Vector3; fov?: number; still?: boolean };

/** Where the guest stands, sits or lies for each thing worth going to. */
export const PLACES: Record<PlaceId, Place> = {
  door: { eye: new THREE.Vector3(0.95, 1.65, 3.95), look: new THREE.Vector3(-0.35, 2.12, -1.2) },
  lamp: { eye: new THREE.Vector3(0.1, 1.62, 2.05), look: new THREE.Vector3(0, 1.36, 0.6) },
  horn: { eye: polar(3.3, 6, 1.66), look: polar(4.75, 12, 1.27) },
  desk: { eye: polar(3.74, 150, 1.46), look: polar(4.36, 150, 0.84), still: true },
  bed: { eye: polar(4.28, 50, 1.02), look: polar(0.4, 62, 4.35), still: true, fov: 70 },
  telescope: { eye: polar(5.75, 100, 1.9), look: polar(40, 100.2, -2.4), still: true, fov: 27 },
  chair: { eye: polar(3.42, 205, 1.12), look: polar(4.4, 236, 1.25), still: true },
  chart: { eye: polar(3.75, -57, 1.86), look: polar(5.1, -57, 1.95) },
};

// Things you cannot walk through, in the measures of tools/blender/room.py.
type Round = { at: [number, number]; r: number };
type Square = { at: [number, number]; middle: [number, number]; half: [number, number] };
const ROUND: Round[] = [
  { at: [0, 0], r: 1.02 }, { at: [4.42, 23], r: 0.3 }, { at: [3.42, 150], r: 0.32 }, { at: [3.95, 100], r: 0.42 }, { at: [4.3, 8], r: 0.32 },
  { at: [4.38, -130], r: 0.46 }, { at: [3.35, 205], r: 0.5 }, { at: [4.32, 178], r: 0.4 }, { at: [5.1, -73.5], r: 0.3 },
];
const SQUARE: Square[] = [
  { at: [4.96, 50], middle: [0, 1.07], half: [0.98, 1.14] }, { at: [4.33, 150], middle: [0, 0], half: [0.86, 0.4] },
  { at: [5.1, -110], middle: [0, 0.15], half: [0.66, 0.2] }, { at: [4.8, -57], middle: [0, 0], half: [0.45, 0.26] },
];
const BODY = 0.24, WALL = 4.5;

/** Pushes a walker out of the furniture and keeps them inside the walls. */
export function settle(p: THREE.Vector3) {
  for (let pass = 0; pass < 2; pass++) {
    for (const o of ROUND) {
      const c = polar(o.at[0], o.at[1]), dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz) || 1e-4, min = o.r + BODY;
      if (d < min) { p.x = c.x + (dx / d) * min; p.z = c.z + (dz / d) * min; }
    }
    for (const o of SQUARE) {
      // Local y points to the middle of the room, local x counter-clockwise.
      const c = polar(o.at[0], o.at[1]), a = ((o.at[1] + 90) * Math.PI) / 180, bx = p.x - c.x, by = -(p.z - c.z), cos = Math.cos(a), sin = Math.sin(a);
      let x = bx * cos + by * sin - o.middle[0], y = -bx * sin + by * cos - o.middle[1];
      const hx = o.half[0] + BODY, hy = o.half[1] + BODY;
      if (Math.abs(x) >= hx || Math.abs(y) >= hy) continue;
      if (hx - Math.abs(x) < hy - Math.abs(y)) x = Math.sign(x || 1) * hx; else y = Math.sign(y || 1) * hy;
      x += o.middle[0]; y += o.middle[1];
      p.x = c.x + x * cos - y * sin; p.z = c.z - (x * sin + y * cos);
    }
    const r = Math.hypot(p.x, p.z);
    if (r > WALL) { p.x *= WALL / r; p.z *= WALL / r; }
  }
}
