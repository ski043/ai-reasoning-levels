import { FLASH_REACH, MAX_FLASHES } from "./types";

/** Diffuse light of all flashes at a world position. Declare the uniforms with `flashUniforms()`. */
export const FLASH_GLSL = /* glsl */ `
uniform vec3 uFlashPos[${MAX_FLASHES}];
uniform vec3 uFlashColor[${MAX_FLASHES}];
vec3 flashLight(vec3 worldPos, vec3 worldNormal, float wrap) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_FLASHES}; i++) {
    vec3 d = uFlashPos[i] - worldPos;
    float d2 = dot(d, d);
    float r2 = ${(FLASH_REACH * FLASH_REACH).toFixed(1)};
    float ndl = clamp((dot(worldNormal, d * inversesqrt(d2 + 1e-4)) + wrap) / (1.0 + wrap), 0.0, 1.0);
    sum += uFlashColor[i] * ndl * r2 / (r2 + d2);
  }
  return sum;
}
`;
