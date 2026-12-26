import * as THREE from "three";

/** Uniforms that many materials read. Changing one here changes it everywhere. */
export const shared = {
  uStory: { value: -1 },
  uNow: { value: 0 },
  /** How bright the electric light is, from 0 to 1. */
  uLamp: { value: 1 },
  /** Fireworks to the left and right of the clock, and the fire. */
  uLeft: { value: new THREE.Color(1, 0.6, 0.25) },
  uRight: { value: new THREE.Color(0.3, 0.5, 1) },
  uFire: { value: new THREE.Color(1, 0.45, 0.14) },
  /** What the room looks like from its centre, for reflections. */
  tRoom: { value: null as THREE.CubeTexture | null },
  tNightAir: { value: null as THREE.CubeTexture | null },
  /** Where the visitor stands, so that hanging paper can make way. */
  uBody: { value: new THREE.Vector3(0, 1.6, 2) },
  /** 1 while the floor has a true mirror image. */
  uPolish: { value: 1 },
  /** Pixels per world unit at distance one, for points and thin lines. */
  uPixels: { value: 900 },
  uView: { value: new THREE.Vector2(1, 1) },
};

export type Shared = typeof shared;

/** Blender coordinates (x right, y to the city, z up) in the browser's axes. */
export const at = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

export const NOISE = /* glsl */ `
  float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
  float hash21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise2(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
`;
