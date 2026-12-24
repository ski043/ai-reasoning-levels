import * as THREE from "three";

/** Values that many shaders read. The engine updates them once per frame. */
export const U = {
  time: { value: 0 },
  /** Brightness of the lamps, 0..1. */
  lamp: { value: 1 },
  /** Colour and strength of the light coming in through the window. */
  windowTint: { value: new THREE.Color(1, 1, 1) },
  /** Strength of the bioluminescence outside. */
  glow: { value: 1 },
  /** 0..1, how far the sea life has fled. */
  flee: { value: 0 },
  /** Radius of the sonar ring travelling out from the window; negative when off. */
  ping: { value: -100 },
  /** Glow of the painted stars when she sings. */
  starPulse: { value: 0 },
};

export const WINDOW = { center: new THREE.Vector3(0, 1.9, -3.2), radius: 1.35 };

export const NOISE_GLSL = /* glsl */ `
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
float fbm3(vec3 p) {
  return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.07) + 0.15 * vnoise(p * 4.13);
}
`;

/** The colour of open water and how it swallows distant things. */
export const WATER_GLSL = /* glsl */ `
vec3 waterColor(vec3 dir) {
  float up = clamp(dir.y * 1.4 + 0.45, 0.0, 1.0);
  vec3 c = mix(vec3(0.0006, 0.0022, 0.0055), vec3(0.0028, 0.016, 0.038), up * up);
  return c + vec3(0.0, 0.004, 0.009) * pow(max(-dir.z, 0.0), 6.0) * up;
}
float waterFog(vec3 worldPos, float density) {
  float d = max(distance(worldPos, cameraPosition) - 4.0, 0.0);
  return 1.0 - exp(-d * density);
}
vec3 underwater(vec3 color, vec3 worldPos, float density) {
  float d = max(distance(worldPos, cameraPosition) - 4.0, 0.0);
  color *= exp(-d * density * vec3(1.5, 0.5, 0.25));
  return mix(color, waterColor(normalize(worldPos - cameraPosition)), 1.0 - exp(-d * density));
}
`;
