// Material for things that move (cat, guest figure): soft lighting that follows
// the light switch and the fire. It only uses the surface normal, so it looks
// the same at every scale (the room also exists tiny, inside the snow globe).

import * as THREE from "three";
import { lightLevels } from "./lighting.ts";

export type CharacterMaterialOptions = {
  color: THREE.ColorRepresentation;
  /** Self-lit amount, e.g. 1 for eyes that glint. */
  emissive?: number;
  /** Strength of the soft rim highlight (fur, wool). */
  rim?: number;
  /** Set true to use per-vertex colours from the geometry's `color` attribute. */
  vertexColors?: boolean;
};

const vertexShader = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vView;
  varying vec3 vColor;
  void main() {
    #ifdef USE_COLOR
      vColor = color;
    #else
      vColor = vec3(1.0);
    #endif
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vView = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uLevels;
  uniform float uEmissive;
  uniform float uRim;
  uniform float uReveal;
  varying vec3 vNormalW;
  varying vec3 vView;
  varying vec3 vColor;

  float wrap(vec3 n, vec3 l) { return clamp((dot(n, l) + 0.4) / 1.4, 0.0, 1.0); }

  void main() {
    // dissolve in, pixel by pixel
    if (uReveal < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= uReveal) discard;
    vec3 n = normalize(vNormalW);
    vec3 v = normalize(vView);
    vec3 albedo = uColor * vColor;
    // moon from the window, lamps from above, fire from the west
    vec3 light = vec3(0.10, 0.13, 0.22) * (0.6 + 0.9 * wrap(n, normalize(vec3(0.2, 0.5, -1.0)))) * uLevels.x
      + vec3(0.95, 0.68, 0.42) * (0.25 + 0.75 * wrap(n, normalize(vec3(0.1, 1.0, 0.25)))) * uLevels.y
      + vec3(1.0, 0.42, 0.13) * (0.08 + 0.92 * wrap(n, normalize(vec3(-1.0, 0.1, -0.1)))) * 0.8 * uLevels.z;
    float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0) * uRim;
    vec3 color = albedo * light + albedo * uEmissive + rim * light * (albedo + 0.08);
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function characterMaterial(
  options: CharacterMaterialOptions,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(options.color) },
      uEmissive: { value: options.emissive ?? 0 },
      uRim: { value: options.rim ?? 0.25 },
      uLevels: lightLevels,
      uReveal: { value: 1 },
    },
    vertexColors: options.vertexColors ?? false,
    vertexShader,
    fragmentShader,
  });
}
