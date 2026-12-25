// What the red button does.
//
// The globe is shaken: snow whirls, things float, the walls burn away, and the
// camera flies out of the cabin, out of the glass, into the enormous room on
// whose table the globe stands — and lands in exactly the same spot of that
// room. Every level is identical, so the flight is one turn of a logarithmic
// spiral around the point all levels converge on, and at its end the camera
// can be set back to where it started without anybody noticing.

import * as THREE from "three";
import { FIXED, N, PHI } from "./world";

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const smoother = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export const DURATION = 14.2;
const FLIGHT_FROM = 3.7;
const FLIGHT_TO = 11.6;

export interface SurpriseFrame {
  /** 0 … 1: loose things leave the floor. */
  float: number;
  /** 0 … 1: how much of the walls is gone. */
  dissolve: number;
  /** 0 … 1: the globe is being shaken (snow, flames). */
  shake: number;
  /** Camera tremble. */
  tremble: number;
  /** Progress of the flight, 0 … 1 (back to 0 once landed). */
  flight: number;
  /** Multiplier for the lamps (they flicker while being shaken). */
  lamps: number;
  button: number;
}

export function surpriseFrame(t: number): SurpriseFrame {
  const flight = t >= FLIGHT_TO ? 0 : smoother((t - FLIGHT_FROM) / (FLIGHT_TO - FLIGHT_FROM));
  const flicker = smooth(0.35, 0.8, t) * (1 - smooth(2.6, 3.4, t));
  return {
    float: smooth(0.85, 3.3, t) * (1 - smooth(11.3, 12.7, t)),
    dissolve: smooth(2.4, 4.6, t) * (1 - smooth(8.7, 11.1, t)),
    shake: smooth(0.25, 1.3, t) * (1 - smooth(9.0, 13.6, t)),
    tremble: smooth(0.35, 1.5, t) * (1 - smooth(2.9, 4.6, t)) + 0.6 * smooth(11.5, 11.65, t) * (1 - smooth(11.65, 12.4, t)),
    flight,
    lamps: 1 - flicker * 0.55 * (Math.sin(t * 47) * Math.sin(t * 31) > 0.2 ? 1 : 0),
    button: smooth(0, 0.09, t) * (1 - smooth(13.4, 13.9, t)),
  };
}

export interface FlightPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  /** Size factor at this moment, for the near and far planes. */
  scale: number;
  fov: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const CABIN = new THREE.Vector3(0, 1.35, 0);

export function flightPose(s: number, from: THREE.Vector3, facing: THREE.Quaternion, fov: number): FlightPose {
  const scale = N ** s;
  const turn = -PHI * s;
  const position = from.clone().sub(FIXED).applyAxisAngle(UP, turn).multiplyScalar(scale).add(FIXED);
  // rise over the roof on the way out
  position.y += 1.05 * scale * Math.sin(Math.PI * s);
  const path = new THREE.Quaternion().setFromAxisAngle(UP, turn).multiply(facing);
  const look = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(position, CABIN, UP));
  const gaze = smooth(0.02, 0.3, s) * (1 - smooth(0.66, 0.97, s));
  const bump = Math.sin(Math.PI * s) ** 2;
  return { position, quaternion: path.slerp(look, gaze), scale, fov: fov + 12 * bump };
}

export function captions(out: number): [number, string][] {
  const rooms = out === 1 ? "one room" : `${out} rooms`;
  return [
    [0.4, "You shook it."],
    [3.0, ""],
    [4.5, "The walls were never walls."],
    [7.0, "This room is a snow globe, on a table, in this room."],
    [10.2, ""],
    [11.9, `Welcome to Room 52. You are now ${rooms} further out.`],
    [14.1, ""],
  ];
}
