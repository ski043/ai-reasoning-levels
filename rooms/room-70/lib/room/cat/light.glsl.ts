import * as THREE from "three";
import { flashUniforms } from "../flashUniforms";
import { FLASH_GLSL } from "../flash.glsl";
import type { CatHeader } from "./asset";

/** Linear light that reaches the cat at normal brightness. */
const FIRE = new THREE.Color(1.75, 0.80, 0.33);
const NIGHT = new THREE.Color(0.30, 0.52, 1.25);
const GLOBE_GLOW = new THREE.Color(0.42, 0.32, 0.25);
/** The glowing hotel and snow inside the globe light the cat like a lantern from here. */
const LANTERN = new THREE.Vector3(0, -3, -24);

/** Uniforms that all materials of the cat share. Everything is in the space of the cat's group. */
export function lightUniforms(header: CatHeader) {
  return {
    ...flashUniforms(),
    uEye: { value: new THREE.Vector3() },
    uPixel: { value: 0.001 }, // size of a pixel at distance 1
    uTime: { value: 0 },
    uFireDir: { value: new THREE.Vector3(...header.lights.fire) },
    uTreeDir: { value: new THREE.Vector3(...header.lights.tree) },
    uNightDir: { value: new THREE.Vector3(...header.lights.night) },
    uFire: { value: FIRE.clone() },
    uTree: { value: new THREE.Color() },
    uNight: { value: NIGHT.clone() },
    uGlobe: { value: GLOBE_GLOW.clone() },
    uLantern: { value: LANTERN.clone() },
    uRoom: { value: 1 }, // light without a direction
  };
}

export type LightUniforms = ReturnType<typeof lightUniforms>;

const RED = new THREE.Color(0.75, 0.16, 0.1);
const GREEN = new THREE.Color(0.14, 0.5, 0.2);
const GOLD = new THREE.Color(0.8, 0.46, 0.14);

/**
 * `shown` 0..1: asleep, the cat keeps to the shadows and passes for a mountain; only the blue rim stays.
 */
export function setLightLevels(u: LightUniforms, fire: number, tree: number, night: number, shown: number, time: number) {
  u.uFire.value.copy(FIRE).multiplyScalar(fire * (0.025 + 0.975 * shown));
  u.uGlobe.value.copy(GLOBE_GLOW).multiplyScalar(0.02 + 0.98 * shown);
  u.uRoom.value = 0.12 + 0.88 * shown;
  u.uNight.value.copy(NIGHT).multiplyScalar(night);
  // The tree lights breathe slowly from colour to colour.
  const c = u.uTree.value.copy(GOLD).multiplyScalar(0.5);
  const red = 0.5 + 0.5 * Math.sin(time * 0.37);
  const add = (x: THREE.Color, k: number) => c.setRGB(c.r + x.r * k, c.g + x.g * k, c.b + x.b * k);
  add(RED, red * 0.7);
  add(GREEN, (1 - red) * 0.7);
  c.multiplyScalar(0.62 * tree * (0.1 + 0.9 * shown));
}

export const LIGHT_GLSL = /* glsl */ `
${FLASH_GLSL}
uniform vec3 uFireDir, uTreeDir, uNightDir, uLantern;
uniform vec3 uFire, uTree, uNight, uGlobe;
uniform float uRoom;

float wrapped(float ndl, float wrap) { return clamp((ndl + wrap) / (1.0 + wrap), 0.0, 1.0); }

vec3 lanternLight(vec3 p) {
  vec3 d = uLantern - p;
  return uGlobe * (3000.0 / (900.0 + dot(d, d)));
}

/** Diffuse light on fur or skin. seen: baked visibility of fire, tree, night and globe. */
vec3 softLight(vec3 p, vec3 n, vec4 seen, float open_, float wrap) {
  vec3 sum = uFire * seen.x * wrapped(dot(n, uFireDir), wrap);
  sum += uTree * seen.y * wrapped(dot(n, uTreeDir), wrap);
  sum += uNight * seen.z * wrapped(dot(n, uNightDir), wrap);
  sum += lanternLight(p) * seen.w * wrapped(dot(n, normalize(uLantern - p)), wrap);
  sum += flashLight(p, n, wrap) * mix(0.2, 0.55, seen.w);
  // The dim room itself: a little warmer from below, cooler from above.
  sum += mix(vec3(0.050, 0.036, 0.028), vec3(0.030, 0.036, 0.052), n.y * 0.5 + 0.5) * open_ * uRoom;
  return sum;
}

/** Light that shines through the ends of the hair around the outline when its source is behind the cat. */
vec3 throughLight(vec3 v, vec3 n, vec4 seen) {
  float edge = 1.0 - abs(dot(n, v));
  edge *= edge * edge;
  vec3 sum = uNight * seen.z * pow(clamp(0.5 - 0.5 * dot(v, uNightDir), 0.0, 1.0), 3.0);
  sum += uFire * seen.x * 0.55 * pow(clamp(0.62 - 0.38 * dot(v, uFireDir), 0.0, 1.0), 3.0);
  sum += uTree * seen.y * 0.45 * pow(clamp(0.62 - 0.38 * dot(v, uTreeDir), 0.0, 1.0), 3.0);
  return sum * edge;
}

/** Highlight across a hair with the tangent t (Kajiya and Kay). */
float hairGlint(vec3 t, vec3 v, vec3 l, float sharpness) {
  float th = dot(t, normalize(l + v));
  return smoothstep(-0.9, 0.0, dot(t, l) + 0.35) * pow(max(1.0 - th * th, 0.0), sharpness);
}

/** Two highlights as on real hair: a white one from the surface, a coloured, wider one from inside. */
vec3 hairShine(vec3 t, vec3 n, vec3 v, vec3 p, vec4 seen, vec3 tint, float shift) {
  vec3 t1 = normalize(t + n * (shift - 0.10));
  vec3 t2 = normalize(t + n * (shift + 0.16));
  vec3 lanternDir = normalize(uLantern - p);
  vec3 sum = uFire * seen.x * wrapped(dot(n, uFireDir), 0.12) * (0.021 * hairGlint(t1, v, uFireDir, 80.0) + tint * hairGlint(t2, v, uFireDir, 22.0));
  sum += uTree * seen.y * wrapped(dot(n, uTreeDir), 0.2) * (0.034 * hairGlint(t1, v, uTreeDir, 60.0) + tint * hairGlint(t2, v, uTreeDir, 14.0));
  sum += uNight * seen.z * wrapped(dot(n, uNightDir), 0.5) * (0.045 * hairGlint(t1, v, uNightDir, 40.0) + tint * hairGlint(t2, v, uNightDir, 12.0));
  sum += lanternLight(p) * seen.w * (0.022 * hairGlint(t1, v, lanternDir, 40.0) + tint * 0.5 * hairGlint(t2, v, lanternDir, 12.0));
  return sum;
}
`;
