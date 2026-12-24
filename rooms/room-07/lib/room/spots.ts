import * as THREE from "three";

export type SpotId =
  | "lever" | "button" | "log" | "letter" | "desk_lamp" | "bedside" | "candle" | "clock" | "stove" | "kettle" | "armchair" | "telescope" | "gramophone" | "helmet" | "bed" | "cat" | "lens" | "bottle" | "chart" | "books" | "hatch";

export type Spot = { id: SpotId; at: THREE.Vector3; radius: number };

/** What a click hits: a thing, a place on the floor, or a window. */
export type Hit = { spot: SpotId } | { floor: THREE.Vector3 } | { window: THREE.Vector3 } | null;

export function spotsFrom(anchors: Record<string, [number, number, number]>, bottle: THREE.Vector3 | null): Spot[] {
  const at = (k: string, dy = 0) => new THREE.Vector3(...anchors[k]).add(new THREE.Vector3(0, dy, 0));
  const list: Spot[] = [
    { id: "lever", at: at("lever"), radius: 0.125 },
    { id: "button", at: at("button"), radius: 0.105 },
    { id: "log", at: at("log"), radius: 0.27 },
    { id: "letter", at: at("letter"), radius: 0.14 },
    { id: "desk_lamp", at: at("desk_lamp", -0.06), radius: 0.19 },
    { id: "bedside", at: at("bedside_flame", 0.02), radius: 0.17 },
    { id: "candle", at: at("candle", 0.05), radius: 0.09 },
    { id: "clock", at: new THREE.Vector3(4.5, 0.915, -1.68), radius: 0.11 },
    { id: "chart", at: new THREE.Vector3(4.22, 0.785, -0.56), radius: 0.2 },
    { id: "stove", at: at("stove", 0.02), radius: 0.3 },
    { id: "kettle", at: at("kettle", 0.02), radius: 0.15 },
    { id: "armchair", at: at("armchair", -0.1), radius: 0.5 },
    { id: "telescope", at: at("telescope_pivot"), radius: 0.4 },
    { id: "gramophone", at: at("gramophone", 0.22), radius: 0.42 },
    { id: "helmet", at: at("helmet"), radius: 0.24 },
    { id: "bed", at: new THREE.Vector3(-3.55, 0.6, 0), radius: 0.85 },
    { id: "cat", at: at("cat"), radius: 0.22 },
    { id: "books", at: new THREE.Vector3(-1.05, 0.62, -4.42), radius: 0.62 },
    { id: "hatch", at: new THREE.Vector3(3.78 * Math.cos(-0.838), 0.02, -3.78 * Math.sin(-0.838)), radius: 0.62 },
  ];
  if (bottle) list.push({ id: "bottle", at: bottle, radius: 0.2 });
  return list;
}

const LENS_R = 0.95;

/** Finds what lies under a ray from the eye of the guest. */
export function pick(ray: THREE.Ray, spots: Spot[]): Hit {
  const { origin: o, direction: d } = ray;
  // The lens hides what is behind it.
  const a = d.x * d.x + d.z * d.z;
  const b = o.x * d.x + o.z * d.z;
  const c = o.x * o.x + o.z * o.z - LENS_R * LENS_R;
  let wall = Number.POSITIVE_INFINITY;
  if (a > 1e-6 && b * b - a * c > 0) {
    const t = (-b - Math.sqrt(b * b - a * c)) / a;
    const y = o.y + d.y * t;
    if (t > 0 && y > 1.0 && y < 4.2) wall = t;
  }
  const near: { spot: Spot; t: number }[] = [];
  const v = new THREE.Vector3();
  for (const spot of spots) {
    v.subVectors(spot.at, o);
    const along = v.dot(d);
    const miss = v.lengthSq() - along * along;
    const r = spot.radius;
    if (along < 0 || miss > r * r) continue;
    const t = along - Math.sqrt(r * r - miss);
    if (t < wall && t < 9) near.push({ spot, t });
  }
  if (near.length) {
    // Of things that lie in one another, such as the cat on the bed, the small one is meant.
    near.sort((p, q) => p.t - q.t);
    const first = near[0];
    const best = near.filter((n) => n.t < first.t + 1.2).sort((p, q) => p.spot.radius - q.spot.radius)[0];
    return { spot: best.spot.id };
  }
  if (wall < Number.POSITIVE_INFINITY) return { spot: "lens" };
  if (d.y < -0.02) {
    const t = -o.y / d.y;
    const p = new THREE.Vector3().copy(d).multiplyScalar(t).add(o);
    if (Math.hypot(p.x, p.z) < 4.9) return { floor: p };
  }
  if (a > 1e-6) {
    const out = o.x * o.x + o.z * o.z - 25;
    const t = (-b + Math.sqrt(Math.max(b * b - a * out, 0))) / a;
    const y = o.y + d.y * t;
    if (y > 0.2 && y < 4.1) return { window: new THREE.Vector3(o.x + d.x * t, 0, o.z + d.z * t) };
  }
  return null;
}
