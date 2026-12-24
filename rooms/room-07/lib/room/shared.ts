import * as THREE from "three";

/** One set of uniforms for the whole room, so that a lamp goes out everywhere at once. */
export const shared = {
  uTime: { value: 0 },
  /** Bearing of the first beam, radians, counted like the compass of the room (0 = east, 90 = north). */
  uTurn: { value: 0.35 },
  uLamp: { value: 1 },
  uLampTint: { value: new THREE.Color(1.45, 1.13, 0.76) },
  uBounce: { value: new THREE.Color(4.2, 3.7, 3.1) },
  uSea: { value: new THREE.Color(0.045, 0.115, 0.135) },
  uFire: { value: new THREE.Color(1.0, 0.36, 0.1) },
  uDesk: { value: new THREE.Color(1.0, 0.78, 0.48) },
  uBedside: { value: new THREE.Color(1.0, 0.62, 0.3) },
  uCandle: { value: new THREE.Color(0, 0, 0) },
  /** How far the eye has opened to the living light: 0 under the lamp, 1 in the dark. */
  uGlow: { value: 0 },
  uFade: { value: new THREE.Color(0.085, 0.0245, 0.0205) },
  uDeep: { value: new THREE.Color(0.0001, 0.0008, 0.0018) },
  uDusk: { value: new THREE.Color(0.0003, 0.0032, 0.0062) },
  uMurk: { value: 0.03 },
  uDust: { value: 0.0045 },
  /** Distance at which a beam has become visible in the water. Closer, it would only be glare on the glass. */
  uClear: { value: 19 },
  /** Seen from outside the beams are slimmer: 1 inside, less on the way in. */
  uSlim: { value: 1 },
  /** What little light comes down from the surface. Only the guest who is still out there notices it. */
  uMoon: { value: new THREE.Color(0, 0, 0) },
  /** A shell of pressure running outwards through the water: radius, strength, tint, unused. */
  uRing: { value: new THREE.Vector4(0, 0, 0, 0) },
  uCookie: { value: null as THREE.Texture | null },
  /** 1 while the prism pattern is on the walls, 0 while reflections are being recorded. */
  uPattern: { value: 1 },
  uEnvLit: { value: null as THREE.Texture | null },
  uEnvDark: { value: null as THREE.Texture | null },
  uEnvMix: { value: 1 },
  uEnvLod: { value: 4 },
};

export type Shared = typeof shared;

/** Uniform object of a material: everything shared, by reference, plus its own. */
export function uniforms<T extends Record<string, THREE.IUniform>>(own: T): Shared & T {
  return { ...shared, ...own };
}

export const LENS_Y = 2.45;
export const GLASS_R = 5.0;

/** Room bearing (degrees) and distance to a point on the floor plan. */
export function polar(r: number, degrees: number, y = 0): THREE.Vector3 {
  const a = (degrees * Math.PI) / 180;
  return new THREE.Vector3(r * Math.cos(a), y, -r * Math.sin(a));
}

export function bearing(x: number, z: number): number {
  return Math.atan2(-z, x);
}

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Moves towards a goal at a rate that does not depend on the frame rate. */
export const ease = (from: number, to: number, speed: number, dt: number) => to + (from - to) * Math.exp(-speed * dt);

/** Repeatable random numbers, so the sea looks the same on every visit. */
export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
