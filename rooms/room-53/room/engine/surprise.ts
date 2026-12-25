// The red button. The room is shaken, then the camera is pulled out of the
// room, out of the snow globe it turns out to be standing in, and into an
// identical room around it: a zoom that ends exactly where it began.

import * as THREE from "three";
import { rng } from "../scene/geo.ts";
import { FLOATERS, GLOBE, MINI_SCALE, ROOM_CENTER } from "../layout.ts";

const globe = new THREE.Vector3(GLOBE.x, GLOBE.y, GLOBE.z);
const centre = new THREE.Vector3(ROOM_CENTER.x, ROOM_CENTER.y, ROOM_CENTER.z);

/** Room-inside-the-globe placement: a point p of the room appears at this. */
export const miniPosition = globe.clone().addScaledVector(centre, -MINI_SCALE);
/** The inverse: the room around this room. */
export const giantPosition = miniPosition.clone().multiplyScalar(-1 / MINI_SCALE);

/** The point that stays put while zooming from one room to the next. */
export const fixedPoint = miniPosition.clone().multiplyScalar(1 / (1 - MINI_SCALE));

/** Where the camera watches the globe from before it is pulled out. */
export const viewPoint = fixedPoint.clone().add(new THREE.Vector3(0, 0.43, 1.05));

export const viewPitch = Math.atan2(fixedPoint.y - viewPoint.y, viewPoint.z - fixedPoint.z);

export const TIMING = {
  shake: [0.45, 6.2],
  lift: [0.7, 3.2],
  glide: [2.2, 5.2],
  zoom: [5.6, 15.4],
  settle: [15.8, 18.6],
  end: 19.4,
} as const;

export const CAPTIONS: [at: number, until: number, text: string][] = [
  [0.5, 3.0, "Oh. You shook it."],
  [3.3, 5.7, "Somewhere, somebody just picked up your room."],
  [7.4, 10.4, "It is a very small room."],
  [11.2, 14.4, "And you are still standing in it."],
  [15.9, 19.2, "Wave back."],
];

export const smooth = (a: number, b: number, t: number) => {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/** How far objects are off the floor, 0..1; they drop with a little bounce. */
export function lift(t: number): number {
  const up = smooth(TIMING.lift[0], TIMING.lift[1], t);
  const [from, to] = TIMING.settle;
  if (t < from) return up;
  const x = Math.min(1, (t - from) / (to - from));
  if (x < 0.6) return 1 - (x / 0.6) ** 2;
  if (x < 0.85) return Math.sin(((x - 0.6) / 0.25) * Math.PI) * 0.06;
  return Math.sin(((x - 0.85) / 0.15) * Math.PI) * 0.012;
}

/** Camera scale factor: 1 inside this room, 1/MINI_SCALE in the next one. */
export function zoomFactor(t: number): number {
  return Math.pow(1 / MINI_SCALE, smooth(TIMING.zoom[0], TIMING.zoom[1], t));
}

type Floater = { lift: number; drift: THREE.Vector3; axis: THREE.Vector3; spin: number; phase: number };

/** Gives every loose object its own way of floating. */
export class Weightless {
  private readonly floaters: { name: string; rest: THREE.Vector3; turn: THREE.Quaternion; f: Floater }[] = [];

  constructor(parts: Map<string, THREE.Group>) {
    const rand = rng(1225);
    for (const [name, object] of parts) {
      const pattern = FLOATERS.find(([prefix]) => name.startsWith(prefix));
      if (!pattern) continue;
      const [, [lo, hi], spin] = pattern;
      const rest = object.position.clone();
      const drift = new THREE.Vector3(-rest.x, 0, -rest.z).multiplyScalar(rand.range(0.04, 0.2));
      // the dancer stays on its music box
      const f: Floater = {
        lift: rand.range(lo, hi),
        drift,
        axis: new THREE.Vector3(rand.range(-1, 1), rand.range(-0.4, 1), rand.range(-1, 1)).normalize(),
        spin: spin * rand.range(0.5, 1) * (rand.next() < 0.5 ? -1 : 1),
        phase: rand.range(0, 7),
      };
      this.floaters.push({ name, rest, turn: object.quaternion.clone(), f });
    }
    const box = this.floaters.find((x) => x.name === "musicbox");
    const dancer = this.floaters.find((x) => x.name === "musicbox_dancer");
    if (box && dancer) dancer.f = box.f;
  }

  apply(parts: Map<string, THREE.Group>, amount: number, time: number): void {
    const q = new THREE.Quaternion();
    for (const { name, rest, turn, f } of this.floaters) {
      const object = parts.get(name);
      if (!object) continue;
      const bob = Math.sin(time * 1.3 + f.phase) * 0.06 * amount;
      object.position.copy(rest).addScaledVector(f.drift, amount);
      object.position.y += f.lift * amount + bob;
      if (name === "musicbox_dancer") continue;
      q.setFromAxisAngle(f.axis, f.spin * amount * (1 + 0.35 * Math.sin(time * 0.8 + f.phase)));
      object.quaternion.copy(q).multiply(turn);
    }
  }
}
