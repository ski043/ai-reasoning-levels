import * as THREE from "three";

/** One set of uniforms, shared by every material in the scene. */
export function makeUniforms() {
  const v = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) });
  const n = (x = 0) => ({ value: x });
  return {
    uTime: n(),
    uLamps: v(1, 1, 1),
    uTree: v(),
    uSea: v(),
    uFire: v(),
    uMover: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -50, 0, 1)) },
    uMoverColour: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
    uLevel: n(-1),
    uWet: n(-1),
    uWaves: n(0.02),
    uAbsorb: v(0.17, 0.072, 0.06),
    uDeep: v(0.006, 0.052, 0.1),
    uCaustics: { value: null as THREE.Texture | null },
    uEnv: { value: null as THREE.Texture | null },
    uEnvRest: { value: null as THREE.Texture | null },
    uEnvLod: n(5),
    uEnvLevel: n(1),
    uEnvAt: v(0, 1.55, 0.2),
    uMoonAt: v(5.2, 15.5, -62),
    uMoonColour: v(0.55, 0.78, 1.0),
    uVillageColour: v(1, 0.55, 0.2),
    uPane: v(),
    uFog: n(0.024),
    uDusk: n(1),
    uStars: n(0),
    uLampMap: { value: null as THREE.Texture | null },
    uGlowMap: { value: null as THREE.Texture | null },
    uLightScale: n(1.6),
    uSeaScale: n(2.5),
    uSway: n(0),
    uScare: n(0),
    uAlive: n(0),
    uDrag: v(),
  };
}

export type Uniforms = ReturnType<typeof makeUniforms>;

const hex = (c: string) => {
  const k = new THREE.Color(c); // Color converts to linear light
  return new THREE.Vector3(k.r, k.g, k.b);
};
export const BULB = hex("#ffb765");
export const SEA = hex("#86b6f2");
export const FIRE = hex("#ff7a2a");
export const WARM = hex("#ffd2a0");
