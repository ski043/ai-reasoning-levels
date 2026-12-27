// Layout of everything outside the suite. The same numbers are used on the CPU
// (placing buildings, lamps, cars) and inside the shaders (drawing the ground),
// so GLSL snippets are generated from these values in glsl.ts.
import * as THREE from 'three';

export const GROUND_Y = -180;

/** Rotation of the street grid around Y, so avenues do not run dead straight. */
export const CITY_YAW = 0.09;
export const GRID = { ox: 34, px: 70, oz: -38, pz: 60, street: 6.5, avenue: 11 };

/** The grand diagonal boulevard that leads the eye to the clock tower. */
export const BOULEVARD = { ax: -14, az: -40, bx: -427, bz: -950, half: 15 };

/** The clock tower, north-north-west, framed by the west window. */
export const CLOCK = {
  x: -88,
  z: -199,
  yaw: Math.atan2(88, 202),
  faceY: 20,
  faceR: 10,
  halfWidth: 13,
  plaza: 52,
};

export const FERRIS = { x: 70, z: -336, radius: 42, hub: 50 };
export const CATHEDRAL = { x: -318, z: -545 };
/** The wide tower that counts down the last ten seconds in its windows. */
export const COUNTDOWN = { x: -46, z: -556, w: 60, d: 22, h: 194 };
export const SUNBURST = { x: 112, z: -310, h: 196 };

export function riverZ(x: number): number {
  return -500 - 0.42 * x + 90 * Math.sin(x * 0.0042 + 1.2) + 40 * Math.sin(x * 0.011 + 0.3);
}
export function riverHalf(x: number): number {
  return 44 + 9 * Math.sin(x * 0.0061 + 2.0);
}

/** Azimuth in degrees east of north, elevation in degrees. */
export function dirFromAzEl(az: number, el: number): THREE.Vector3 {
  const a = THREE.MathUtils.degToRad(az);
  const e = THREE.MathUtils.degToRad(el);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

export const MOON_DIR = dirFromAzEl(27.6, 8.7);
export const MOON_RADIUS = THREE.MathUtils.degToRad(2.2);

export function gridToWorld(qx: number, qz: number): [number, number] {
  const c = Math.cos(CITY_YAW);
  const s = Math.sin(CITY_YAW);
  return [c * qx + s * qz, -s * qx + c * qz];
}
export function worldToGrid(x: number, z: number): [number, number] {
  const c = Math.cos(CITY_YAW);
  const s = Math.sin(CITY_YAW);
  return [c * x - s * z, s * x + c * z];
}

export function distToBoulevard(x: number, z: number): number {
  const { ax, az, bx, bz } = BOULEVARD;
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
