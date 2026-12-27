// Small helpers shared by the wonder module (whale, companions, celebration).
import * as THREE from 'three';

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const gauss = (x: number) => Math.exp(-x * x);

/** Deterministic random stream (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Monotone cubic (Fritsch-Carlson) interpolation through keyframes. No allocations per sample. */
export function monotone(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  const d = new Float64Array(n - 1);
  const m = new Float64Array(n);
  for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      m[i] = k * a * d[i];
      m[i + 1] = k * b * d[i];
    }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0] + m[0] * (x - xs[0]);
    if (x >= xs[n - 1]) return ys[n - 1] + m[n - 1] * (x - xs[n - 1]);
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] +
      (t3 - 2 * t2 + t) * h * m[i] +
      (-2 * t3 + 3 * t2) * ys[i + 1] +
      (t3 - t2) * h * m[i + 1]
    );
  };
}

/** Value noise and fbm, shared by several shaders. */
export const NOISE_GLSL = /* glsl */ `
float wHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.13));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float wNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3(1, 0, 0)), f.x),
                 mix(wHash(i + vec3(0, 1, 0)), wHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(wHash(i + vec3(0, 0, 1)), wHash(i + vec3(1, 0, 1)), f.x),
                 mix(wHash(i + vec3(0, 1, 1)), wHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float wFbm(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 3; i++) {
    s += a * wNoise(p);
    p = p * 2.03 + vec3(7.1, 3.7, 5.3);
    a *= 0.5;
  }
  return s / 0.875;
}
`;

/**
 * Shared "night sky" lighting used by everything the whale carries: cool moon from above,
 * warm city glow from below, firework light and a soft rim.
 */
export const LIGHT_GLSL = /* glsl */ `
uniform vec3 uMoonDir;
uniform vec3 uMoonCol;
uniform vec3 uSkyCol;
uniform vec3 uCityCol;
uniform vec3 uRoomCol;
uniform vec3 uFlash;
vec3 nightLight(vec3 N) {
  float moon = clamp((dot(N, uMoonDir) + 0.35) / 1.35, 0.0, 1.0);
  float up = N.y * 0.5 + 0.5;
  float down = max(-N.y, 0.0);
  vec3 l = uMoonCol * moon * moon;
  l += mix(uCityCol, uSkyCol, smoothstep(0.1, 0.9, up));
  l += uRoomCol * down * down;
  l += uFlash * (0.2 + 0.5 * max(dot(N, normalize(vec3(0.0, 0.35, -1.0))), 0.0) + 0.3 * max(N.y, 0.0));
  return l;
}
`;

export interface LightUniforms {
  uMoonDir: { value: THREE.Vector3 };
  uMoonCol: { value: THREE.Color };
  uSkyCol: { value: THREE.Color };
  uCityCol: { value: THREE.Color };
  uRoomCol: { value: THREE.Color };
  uFlash: { value: THREE.Color };
}

export function createLightUniforms(): LightUniforms {
  return {
    uMoonDir: { value: new THREE.Vector3(0.45, 0.72, 0.53).normalize() },
    uMoonCol: { value: new THREE.Color().setRGB(0.62, 0.86, 1.45) },
    uSkyCol: { value: new THREE.Color().setRGB(0.16, 0.24, 0.52) },
    uCityCol: { value: new THREE.Color().setRGB(0.15, 0.13, 0.25) },
    uRoomCol: { value: new THREE.Color().setRGB(0.55, 0.3, 0.12) },
    uFlash: { value: new THREE.Color(0, 0, 0) },
  };
}
