/** Uniforms and shader snippets shared by everything out of doors. */
import * as THREE from "three";

export const sky = {
  /** Colour thrown across town and clouds by bursting fireworks. */
  flash: { value: new THREE.Color(0, 0, 0) },
  time: { value: 0 },
  /** Pixels per metre at one metre distance, for point sprites. */
  scale: { value: 700 },
};

export const MOON = new THREE.Vector3(-0.27, 0.335, -0.9).normalize();

export const FOG = /* glsl */ `
  uniform vec3 uFlash;
  vec3 fogColor() { return vec3(0.020, 0.030, 0.068) + uFlash * 0.05; }
  vec3 withFog(vec3 color, vec3 world) {
    float d = length(world - cameraPosition);
    float f = 1.0 - exp(-pow(d * 0.00185, 1.35));
    // a warm haze sits low over the streets
    vec3 haze = fogColor() + vec3(0.05, 0.022, 0.006) * exp(-max(world.y + 34.0, 0.0) * 0.06);
    return mix(color, haze, clamp(f, 0.0, 0.93));
  }
`;

export const HASH = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x),
               mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
`;

export const moonUniform = { value: MOON };
