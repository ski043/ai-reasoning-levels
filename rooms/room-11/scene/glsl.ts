import * as THREE from "three";

/** Uniforms shared by everything that lives in the water. */
export const sea = {
  uTime: { value: 0 },
  uFlood: { value: 1 }, // the hotel's outside floodlight
  uGlow: { value: 1 }, // how strongly living things shine
  uScare: { value: 0 }, // 1 while the small fry are fleeing
  uRoomLight: { value: 1 }, // lamplight spilling out of the porthole
  uPixel: { value: 1 }, // device pixels per CSS pixel, for point sizes
};

export const NOISE = /* glsl */ `
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm3(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise3(p); p *= 2.03; a *= 0.5; }
  return v;
}
`;

/**
 * The look of deep water: a floodlight mounted above the porthole, a little
 * blue ambient, lamplight from the room, and distance swallowing everything.
 */
export const OCEAN = /* glsl */ `
uniform float uTime, uFlood, uGlow, uScare, uRoomLight;
${NOISE}
vec3 abyssColor(vec3 dir) {
  float up = clamp(dir.y * 1.4 + 0.35, 0.0, 1.0);
  vec3 c = mix(vec3(0.0006, 0.004, 0.009), vec3(0.006, 0.036, 0.075), pow(up, 1.6));
  float haze = fbm3(dir * 2.3 + vec3(uTime * 0.008, 0.0, uTime * 0.005));
  return c * (0.65 + haze * 0.8);
}
vec3 floodLight(vec3 p, vec3 n) {
  vec3 lamp = vec3(0.0, 6.5, -5.2);
  vec3 L = lamp - p;
  float d = length(L);
  L /= d;
  vec3 axis = normalize(vec3(0.0, -0.75, -0.66));
  float cone = smoothstep(0.45, 0.9, dot(-L, axis));
  float shafts = 0.75 + 0.25 * noise3(vec3(p.xz * 0.7, uTime * 0.25));
  return vec3(0.55, 0.85, 0.95) * uFlood * cone * shafts * max(dot(n, L), 0.0) * 46.0 / (8.0 + d * d * 0.35);
}
vec3 waterLight(vec3 p, vec3 n) {
  vec3 ambient = vec3(0.012, 0.05, 0.085) * (0.55 + 0.45 * n.y);
  vec3 win = vec3(0.0, 1.85, -4.4) - p;
  float wd = length(win);
  vec3 spill = vec3(1.0, 0.6, 0.28) * uRoomLight * max(dot(n, win / wd), 0.0) * smoothstep(0.0, 1.5, -p.z - 4.4) * 2.4 / (1.0 + wd * wd * 0.5);
  return ambient + spill + floodLight(p, n);
}
vec3 waterFog(vec3 color, vec3 p) {
  vec3 v = p - cameraPosition;
  float d = max(0.0, length(p - vec3(0.0, 1.85, -4.4)) - 1.0);
  float f = 1.0 - exp(-d * 0.052);
  return mix(color, abyssColor(normalize(v)), f);
}
float fogKeep(vec3 p) {
  return exp(-max(0.0, length(p - vec3(0.0, 1.85, -4.4)) - 1.0) * 0.04);
}
`;

export function seaMaterial(params: THREE.ShaderMaterialParameters & { uniforms?: Record<string, THREE.IUniform> }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ ...params, uniforms: { ...sea, ...(params.uniforms ?? {}) } });
}
