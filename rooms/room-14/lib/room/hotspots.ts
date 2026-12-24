/* The things that can be touched: an invisible box around each. */
import * as THREE from "three";
import { WINDOW_CENTER, WINDOW_RADIUS } from "./types";

export type HotspotId =
  | "switch" | "button" | "ledger" | "guestbook" | "gramophone" | "armchair"
  | "bed" | "door" | "chart" | "drawing" | "gauge" | "window";

const box = (x: number, y: number, z: number, w: number, h: number, d: number) =>
  new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, y, z), new THREE.Vector3(w, h, d));

const BOXES: [HotspotId, THREE.Box3][] = [
  ["switch", box(3.52, 1.4, 2.25, 0.2, 0.46, 0.34)],
  ["button", box(1.98, 1.07, -2.72, 0.44, 0.3, 0.44)],
  ["ledger", box(3.0, 0.84, 0.08, 0.42, 0.14, 0.62)],
  ["guestbook", box(-0.17, 0.66, 3.47, 0.3, 0.14, 0.34)],
  ["gramophone", box(-2.96, 0.96, -0.68, 0.6, 0.62, 0.5)],
  ["armchair", box(-2.4, 0.66, -1.75, 0.85, 0.9, 0.85)],
  ["bed", box(-1.55, 0.55, 2.55, 1.9, 0.34, 1.7)],
  ["door", box(2.1, 1.2, 3.92, 1.25, 2.3, 0.2)],
  ["chart", box(3.55, 1.86, -0.18, 0.1, 0.76, 1.14)],
  ["drawing", box(-3.55, 1.88, -0.35, 0.1, 0.48, 0.62)],
  ["gauge", box(3.52, 1.8, 0.98, 0.14, 0.5, 0.5)],
];

export interface Hit {
  id: HotspotId;
  point: THREE.Vector3;
}

const point = new THREE.Vector3();
const windowPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 4);

/** The nearest touchable thing along the ray, if any. */
export function pick(ray: THREE.Ray): Hit | null {
  let best: Hit | null = null;
  let distance = Infinity;
  for (const [id, bounds] of BOXES) {
    if (ray.intersectBox(bounds, point)) {
      const d = point.distanceTo(ray.origin);
      if (d < distance) {
        distance = d;
        best = { id, point: point.clone() };
      }
    }
  }
  if (ray.intersectPlane(windowPlane, point)) {
    const d = point.distanceTo(ray.origin);
    if (d < distance && Math.hypot(point.x - WINDOW_CENTER.x, point.y - WINDOW_CENTER.y) < WINDOW_RADIUS) {
      best = { id: "window", point: point.clone() };
    }
  }
  return best;
}
