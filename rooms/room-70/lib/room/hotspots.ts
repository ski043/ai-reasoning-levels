import * as THREE from "three";
import { BALCONY, DOOR, ROOM } from "./layout";

/** Things a guest can use, and how to find the one under the pointer. */

export interface Hotspot {
  id: string;
  /** Text shown next to the pointer, or null while there is nothing to do here. */
  label(): string | null;
  act(): void;
  boxes?: THREE.Box3[];
  sphere?: THREE.Sphere;
  /** Farther away than this, the guest walks to `stand` first. */
  reach?: number;
  stand?: readonly [x: number, z: number];
  /** Where to look when standing there; the middle of the thing if left out. */
  look?: readonly [number, number, number];
}

export type Hit = { kind: "thing"; spot: Hotspot; distance: number; point: THREE.Vector3 } | { kind: "floor"; point: THREE.Vector3 } | null;

export const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
  new THREE.Box3(new THREE.Vector3(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), new THREE.Vector3(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)));

/** Things that hide what is behind them. */
const OPAQUE: readonly THREE.Box3[] = [
  // window wall: left of the left window, between windows and door, and so on
  box(-4.6, -2.85, -0.4, 3.7, -3.7, -3.4),
  box(-1.55, DOOR.minX, -0.4, 3.7, -3.7, -3.4),
  box(DOOR.maxX, 1.55, -0.4, 3.7, -3.7, -3.4),
  box(2.85, 4.6, -0.4, 3.7, -3.7, -3.4),
  box(-2.85, -1.55, -0.4, 0.45, -3.7, -3.4),
  box(1.55, 2.85, -0.4, 0.45, -3.7, -3.4),
  box(-4.6, 4.6, 2.75, 3.7, -3.7, -3.4),
  box(-3.6, -1.42, 0, 0.55, -0.9, 1.1), // bed
  box(-3.58, -3.45, 0, 1.3, -0.95, 1.15),
  box(2.9, 3.6, 0, 0.74, -1.5, 0.22), // desk
  box(-2.95, -2.3, 0, 0.98, -2.6, -1.95), // armchair
  box(-3.5, -2.2, 0, 2.1, 2.72, 3.4), // stove
  box(-1.34, -0.02, 0, 0.8, 2.96, 3.4),
  box(0.66, 1.38, 0, 0.44, 2.82, 3.4),
];

/** The longest side of a thing. */
function sizeOf(spot: Hotspot) {
  const side = new THREE.Vector3();
  return Math.max(spot.sphere ? spot.sphere.radius * 2 : 0, ...(spot.boxes ?? []).map((b) => Math.max(...b.getSize(side).toArray())));
}

const { clamp } = THREE.MathUtils;
const FLOOR = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

export class Picker {
  private readonly ray = new THREE.Raycaster();
  private readonly point = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();

  constructor(readonly spots: readonly Hotspot[]) {}

  private along(spot: Hotspot, ray: THREE.Ray) {
    let best = Infinity;
    for (const b of spot.boxes ?? []) if (ray.intersectBox(b, this.point)) best = Math.min(best, this.point.distanceTo(ray.origin));
    if (spot.sphere && ray.intersectSphere(spot.sphere, this.point)) best = Math.min(best, this.point.distanceTo(ray.origin));
    return best;
  }

  private wallAt(ray: THREE.Ray) {
    let best = Infinity;
    for (const b of OPAQUE) if (ray.intersectBox(b, this.point)) best = Math.min(best, this.point.distanceTo(ray.origin));
    return best;
  }

  /** What is under the pointer; `x`, `y` in -1..1. */
  pick(camera: THREE.Camera, x: number, y: number, isFree: (p: THREE.Vector3) => boolean): Hit {
    this.ray.setFromCamera(new THREE.Vector2(x, y), camera);
    const { ray } = this.ray;
    const hits = this.spots.map((s) => ({ s, d: this.along(s, ray) })).filter(({ s, d }) => d < Infinity && s.label() !== null);
    const first = Math.min(...hits.map(({ d }) => d));
    // a card on a door is meant, not the door
    const [best] = hits.filter(({ d }) => d < first + 0.25).sort((a, b) => sizeOf(a.s) - sizeOf(b.s));
    const spot = best?.s ?? null, distance = best?.d ?? Infinity;
    const wall = this.wallAt(ray);
    if (spot && distance < wall + 0.02) return { kind: "thing", spot, distance, point: ray.at(distance, new THREE.Vector3()) };
    if (ray.direction.y < -0.02 && ray.intersectPlane(FLOOR, this.point)) {
      const p = this.point.clone();
      const inside = p.z > ROOM.minZ - 0.4 && p.z < ROOM.maxZ && Math.abs(p.x) < ROOM.maxX;
      const balcony = p.z <= ROOM.minZ - 0.2 && p.z > BALCONY.minZ && Math.abs(p.x) < BALCONY.maxX;
      if ((inside || balcony) && p.distanceTo(ray.origin) < wall && isFree(p)) return { kind: "floor", point: p };
    }
    return null;
  }

  /** For the keyboard: the thing closest to the middle of the view, if it is near enough. */
  nearest(camera: THREE.Camera): Hotspot | null {
    camera.getWorldDirection(this.direction);
    const origin = this.point.setFromMatrixPosition(camera.matrixWorld).clone();
    let best: Hotspot | null = null, bestScore = 0.28;
    const aim = new THREE.Vector3();
    for (const s of this.spots) {
      if (s.label() === null) continue;
      const parts = s.boxes ? s.boxes.map((box) => ({ box, middle: box.getCenter(new THREE.Vector3()) })) : s.sphere ? [{ box: null, middle: s.sphere.center }] : [];
      for (const c of parts) {
        // big things are met by looking at any part of them, but the middle counts a little more
        const middle = aim.copy(c.middle).sub(origin);
        const fromMiddle = middle.angleTo(this.direction);
        aim.copy(this.direction).multiplyScalar(middle.length()).add(origin);
        (c.box ? c.box.clampPoint(aim, aim) : aim.copy(c.middle)).sub(origin);
        const d = aim.length();
        if (d > (s.reach ?? 2.4) + 0.6) continue;
        // what is far away gives way to what is within reach
        // and big things give way to small ones, which are harder to aim at
        const up = Math.asin(clamp(aim.y / d, -1, 1)) - Math.asin(clamp(this.direction.y, -1, 1));
        const off = d < 1.9 ? Math.hypot(Math.max(0, aim.angleTo(this.direction) - Math.abs(up)), up * 0.3) : aim.angleTo(this.direction);
        const score = off + 0.2 * fromMiddle * (d < 1.9 ? 0.6 : 1) + (c.box ? 0.045 * Math.min(2.2, sizeOf(s)) : 0.15);
        if (score >= bestScore) continue;
        this.ray.set(origin, aim.normalize());
        if (this.wallAt(this.ray.ray) < d - 0.25) continue;
        [best, bestScore] = [s, score];
      }
    }
    return best;
  }
}
