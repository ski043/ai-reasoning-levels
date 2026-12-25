// Shared constants, noise, sky colours, fog and moonlight for the world outside
// the window. Everything is lit by these few functions, so distant things melt
// into the sky seamlessly.

import * as THREE from "three";

export const DEG = Math.PI / 180;
/** Height of the snow ground below the window. */
export const GROUND = -6.2;
export const EYE_Y = 1.62;

/** Azimuth (degrees, + = east of north) and elevation to a direction. */
export function dirFromAzEl(az: number, el: number): THREE.Vector3 {
  const a = az * DEG;
  const e = el * DEG;
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

/** Ground position from azimuth and horizontal distance, as [x, z]. */
export function polar(az: number, r: number): [number, number] {
  return [r * Math.sin(az * DEG), -r * Math.cos(az * DEG)];
}

export const MOON_AZ = 3.7;
export const MOON_EL = 5.15;
export const MOON_RADIUS = 1.9; // degrees
export const MOON_DIR = dirFromAzEl(MOON_AZ, MOON_EL);
/** The "key" moonlight. Cheated high and to the left so snow reads well. */
export const KEY_DIR = dirFromAzEl(-52, 30);

export const LANE: ReadonlyArray<readonly [number, number]> = [
  [3.6, -5],
  [4.4, -18],
  [2.8, -32],
  [0.4, -46],
  [-3.4, -58],
  [-8.2, -68],
  [-10.6, -80],
  [-13.6, -91],
];

export const SQUARE = { x: polar(-1.3, 72)[0], z: polar(-1.3, 72)[1], r: 9.5 } as const;
export const POND = { x: polar(6.6, 89)[0], z: polar(6.6, 89)[1], rx: 11.5, rz: 13.5, y: GROUND - 0.22 } as const;
export const CHURCH = { x: polar(-8.7, 97)[0], z: polar(-8.7, 97)[1] } as const; // the tower
export const RAIL = { z: -150, deck: 1.05 } as const;

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1]. */
export function noise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

export const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
};

export type Uniforms = {
  uTime: { value: number };
  uMoonDir: { value: THREE.Vector3 };
  uKeyDir: { value: THREE.Vector3 };
  /** Height in pixels of the viewport being drawn, for point sizes. */
  uViewH: { value: number };
};

export function makeUniforms(): Uniforms {
  return {
    uTime: { value: 0 },
    uMoonDir: { value: MOON_DIR.clone() },
    uKeyDir: { value: KEY_DIR.clone() },
    uViewH: { value: 900 },
  };
}

/** A warm lamp, window, ... baked into vertex colours and the ground light map. */
export type WarmLight = {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  /** Distance at which the light has roughly halved. */
  size: number;
  /** Hard cut-off distance. */
  reach: number;
};

export function bakeAt(
  out: [number, number, number],
  lights: readonly WarmLight[],
  px: number,
  py: number,
  pz: number,
  nx: number,
  ny: number,
  nz: number,
): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const l of lights) {
    const dx = l.x - px;
    if (dx > l.reach || dx < -l.reach) continue;
    const dz = l.z - pz;
    if (dz > l.reach || dz < -l.reach) continue;
    const dy = l.y - py;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > l.reach * l.reach) continue;
    const d = Math.sqrt(d2) + 1e-4;
    const facing = Math.max(((nx * dx + ny * dy + nz * dz) / d) * 0.75 + 0.25, 0);
    const edge = 1 - d2 / (l.reach * l.reach);
    const f = (facing * edge * edge) / (1 + d2 / (l.size * l.size));
    r += l.r * f;
    g += l.g * f;
    b += l.b * f;
  }
  out[0] = r;
  out[1] = g;
  out[2] = b;
  return out;
}

export const GLSL_NOISE = /* glsl */ `
float hash11(float p){ p = fract(p*.1031); p *= p+33.33; p *= p+p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float hash31(vec3 p){ p = fract(p*.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec3 hash33(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float noise1(float x){ float i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(hash11(i), hash11(i+1.), f); }
float noise2(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash21(i), hash21(i+vec2(1,0)), f.x), mix(hash21(i+vec2(0,1)), hash21(i+vec2(1,1)), f.x), f.y);
}
float fbm2(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a*noise2(p); p = p*2.03 + 17.1; a *= .5; } return s; }
`;

/** Needs `uniform vec3 uMoonDir`. */
export const GLSL_SKY = /* glsl */ `
vec3 skyGradient(vec3 d){
  float h = d.y;
  vec3 c = mix(vec3(0.022,0.052,0.112), vec3(0.0048,0.0150,0.050), smoothstep(-0.01, 0.17, h));
  c = mix(c, vec3(0.0010,0.0025,0.0115), smoothstep(0.10, 0.62, h));
  float m = max(dot(d, uMoonDir), 0.0);
  c += vec3(0.040,0.062,0.110)*pow(m, 70.0) + vec3(0.005,0.011,0.027)*pow(m, 7.0);
  // the warm breath of the village on the horizon
  float north = smoothstep(0.35, 1.0, -d.z);
  c += vec3(0.026,0.009,0.006) * exp(-max(h, 0.0)*30.0) * north;
  return c;
}
`;

/** Needs GLSL_SKY. Uses the built-in cameraPosition. */
export const GLSL_FOG = /* glsl */ `
vec3 fogColor(vec3 d){ return skyGradient(normalize(vec3(d.x, max(d.y, 0.0) + 0.012, d.z))); }
float fogFactor(float dist){ return 1.0 - exp(-max(dist - 45.0, 0.0)*0.0031); }
vec3 applyFog(vec3 col, vec3 wp){
  vec3 v = wp - cameraPosition;
  float dist = length(v);
  vec3 fc = fogColor(v/dist);
  col = mix(col, fc, fogFactor(dist));
  // low mist lying in the river valley
  float mist = smoothstep(-3.0, -9.5, wp.y) * smoothstep(95.0, 165.0, dist);
  return mix(col, fc*1.3 + vec3(0.006,0.012,0.026), mist*0.6);
}
`;

/** Needs `uniform vec3 uKeyDir`. */
export const GLSL_LIGHT = /* glsl */ `
const vec3 AMB_UP = vec3(0.030,0.062,0.165);
const vec3 AMB_DOWN = vec3(0.009,0.013,0.030);
const vec3 KEY_COL = vec3(0.115,0.190,0.370);
const vec3 FILL_COL = vec3(0.012,0.014,0.026);
vec3 moonLight(vec3 n){
  return mix(AMB_DOWN, AMB_UP, n.y*0.5+0.5) + KEY_COL*max(dot(n, uKeyDir), 0.0) + FILL_COL*max(n.z, 0.0);
}
`;

/** Everything created for the world is registered here so it can be freed. */
export class Bin {
  private items: Array<{ dispose(): void }> = [];
  add<T extends { dispose(): void }>(item: T): T {
    this.items.push(item);
    return item;
  }
  dispose(): void {
    for (const item of this.items) item.dispose();
    this.items.length = 0;
  }
}
