import * as THREE from "three";

/** Measurements of the room, in metres. They mirror blender/build_room.py. */
export const ROOM = { x0: -4.3, x1: 4.3, z0: -3.7, z1: 3.7, h: 4.3 } as const;
export const PORTHOLE = { x: 0, y: 2.25, z: -3.7, r: 1.68, glass: -4.12 } as const;
export const SKYLIGHT = { x: -3.0, y: 4.3, z: 0.5, r: 0.62 } as const;

/** Uniform objects shared by every material, so one write updates the whole room. */
export function createUniforms() {
  return {
    uTime: { value: 0 },
    /** Brightness of the room's own lamps, driven by the light switch. */
    uLamps: { value: 1 },
    /** Strength of the light that falls in from the sea. */
    uSeaGain: { value: 1 },
    /** 0: that light is blue sea. 1: it is the gold of an open eye. */
    uEyeMix: { value: 0 },
    uEyeColor: { value: new THREE.Color(1.0, 0.56, 0.13) },
    /** A faint floor of light so that a dark room is still a room. */
    uNight: { value: new THREE.Color(0.004, 0.009, 0.016) },
    /** The floodlight above the window that shows the hill. */
    uFlood: { value: 1 },
    /** How strongly things outside glow by themselves. */
    uBio: { value: 0.2 },
    /** Golden light of the open eye on the water and on her own skin. */
    uEyeLight: { value: 0 },
    uEyePos: { value: new THREE.Vector3(2, 1.8, -17) },
    uSway: { value: 1 },
    /** 0..1.4: lights the photophores from tail to head. */
    uWave: { value: 0 },
  };
}

export type Uniforms = ReturnType<typeof createUniforms>;

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (from: number, to: number, x: number) => {
  const t = clamp01((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** Frame-rate independent approach toward a target. */
export const damp = (current: number, target: number, rate: number, dt: number) =>
  target + (current - target) * Math.exp(-rate * dt);

export function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
