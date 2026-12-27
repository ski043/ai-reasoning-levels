/**
 * The room stands in a snow globe, and the globe stands on the table in the room.
 *
 * `SMALLER` takes a point in the room to the same point in the little room on the table. Applied again it leads
 * one world further in, its inverse one world further out. "Level 0" is always the world the visitor is in.
 */
import { Matrix4 } from "three/src/math/Matrix4.js";
import { Quaternion } from "three/src/math/Quaternion.js";
import { Vector3 } from "three/src/math/Vector3.js";

export { Matrix4, Quaternion, Vector3 };

export const SCALE = 45;
export const GLOBE = new Vector3(0, 0.875, 1.35); // where the ground under the dome is, on the table
export const GROUND = new Vector3(0, -2.8, 0.85); // the same place, seen from inside
export const DOME = { center: new Vector3(0, 0.6, 0.85), radius: 9.5 };
export const HALF_TURN = new Quaternion(0, 1, 0, 0);

export const SMALLER = new Matrix4()
  .makeTranslation(GLOBE.x, GLOBE.y, GLOBE.z)
  .multiply(new Matrix4().makeRotationY(Math.PI))
  .multiply(new Matrix4().makeScale(1 / SCALE, 1 / SCALE, 1 / SCALE))
  .multiply(new Matrix4().makeTranslation(-GROUND.x, -GROUND.y, -GROUND.z));
export const LARGER = SMALLER.clone().invert();

export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (low: number, high: number, value: number) => {
  const t = clamp((value - low) / (high - low));
  return t * t * (3 - 2 * t);
};
/** Moves towards a goal at a pace that does not depend on the frame rate. */
export const approach = (value: number, goal: number, pace: number, dt: number) => goal + (value - goal) * Math.exp(-pace * dt);
/** Moves towards a goal the way a head turns: it sets off gently, has a top speed, and slows down before it arrives. */
export function glide(value: number, speed: number, goal: number, pace: number, top: number, dt: number): [value: number, speed: number] {
  const far = clamp(value - goal, (-2 * top) / pace, (2 * top) / pace); // a goal further away than this is not hurried after
  const push = (speed + pace * far) * dt, fade = Math.exp(-pace * dt);
  return [value - far + (far + push) * fade, (speed - pace * push) * fade];
}

/** A repeatable random number in 0..1. */
export function chance(seed: number) {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
