import * as THREE from "three";
import { GLOBE } from "../layout";
import type { CatHeader, CatPart } from "./asset";

/** Uniforms that move the skin of one part (head and body share them, the paw has its own). */
export function poseUniforms(header: CatHeader, bones: THREE.Matrix4[]) {
  const [ox, oy, oz, ux, uy, uz, fx, fy, fz] = header.eye.axes;
  return {
    uBones: { value: bones },
    uBreath: { value: 0 },
    uSway: { value: new THREE.Vector3() },
    uHeadCentre: { value: new THREE.Vector3(...header.head.centre) },
    uEyeCentre: { value: new THREE.Vector3(...header.eye.centre) },
    uEyeAxes: { value: new THREE.Matrix3().set(ox, ux, fx, oy, uy, fy, oz, uz, fz) },
    uEyeShape: { value: new THREE.Vector4(header.eye.radius, header.eye.cornerZ, ...header.eye.lidRest) },
    /** Angles of the lids: lower left, lower right, upper left, upper right. */
    uLids: { value: new THREE.Vector4() },
    /** Where the paw meets the glass: radius of the inside-visible contact surface, 0 = no glass. */
    uGlass: { value: 0 },
    /** Length of the hair compared to the model; the paw is drawn smaller at rest. */
    uFurScale: { value: 1 },
  };
}

export type PoseUniforms = ReturnType<typeof poseUniforms>;

export const unpackUniforms = (part: CatPart) => ({
  uBoxMin: { value: new THREE.Vector3(...part.header.min) },
  uBoxSize: { value: new THREE.Vector3(...part.header.size) },
  uLongestFur: { value: part.header.longestFur },
  uUvSize: { value: part.header.uvSize },
});

/**
 * Vertex shader functions that take a point of the resting cat to its present pose.
 * `boneCount` is the size of the bone array.
 */
export const poseGlsl = (boneCount: number) => /* glsl */ `
uniform mat4 uBones[${boneCount}];
uniform float uBreath, uGlass;
uniform vec3 uSway, uHeadCentre, uEyeCentre;
uniform mat3 uEyeAxes;
uniform vec4 uEyeShape, uLids;
const vec3 GLOBE_CENTRE = vec3(${GLOBE.x.toFixed(1)}, ${GLOBE.y.toFixed(1)}, ${GLOBE.z.toFixed(1)});

/** Lids turn around the line through the eye corners and glide over the ball. See pose_lids in tools/cat/head.py. */
void poseLid(inout vec3 p, inout vec3 n, float weight) {
  float right = step(0.0, p.x - uHeadCentre.x);
  vec3 mirror = vec3(right * 2.0 - 1.0, 1.0, 1.0);
  vec3 e = ((p - uHeadCentre) * mirror - uEyeCentre) * uEyeAxes;
  float lower = mix(uLids.x, uLids.y, right), upper = mix(uLids.z, uLids.w, right);
  float turn = weight > 0.0 ? weight * (upper - uEyeShape.w) : -weight * (lower - uEyeShape.z);
  float a = atan(e.y, e.z - uEyeShape.y) + turn;
  float k = uEyeShape.y * cos(a);
  float s = -k + sqrt(max(k * k - (uEyeShape.y * uEyeShape.y + e.x * e.x - dot(e, e)), 0.0));
  e = vec3(e.x, s * sin(a), uEyeShape.y + s * cos(a));
  p = (uEyeAxes * e + uEyeCentre) * mirror + uHeadCentre;
  vec3 radial = (uEyeAxes * normalize(e)) * mirror;
  n = normalize(mix(n, radial, 0.55 * smoothstep(0.15, 0.7, abs(weight)) * (1.0 - smoothstep(0.97, 1.0, abs(weight)))));
}

vec3 posePoint(vec3 p, vec2 bone, float w) {
  vec4 q = vec4(p, 1.0);
  return mix((uBones[int(bone.x)] * q).xyz, (uBones[int(bone.y)] * q).xyz, w);
}

vec3 poseVector(vec3 d, vec2 bone, float w) {
  return mix(mat3(uBones[int(bone.x)]) * d, mat3(uBones[int(bone.y)]) * d, w);
}

/** Points that would be inside the globe are pressed flat on it and pushed sideways. Returns how deep they were. */
float pressOnGlass(inout vec3 p, vec3 n, float layer, float spread) {
  if (uGlass <= 0.0) return 0.0;
  vec3 g = p - GLOBE_CENTRE;
  float d = length(g), deep = uGlass - d;
  if (deep <= 0.0) return 0.0;
  vec3 outward = g / d;
  p = GLOBE_CENTRE + outward * (uGlass - layer);
  p += (n - outward * dot(n, outward)) * min(deep, 1.0) * spread;
  return deep;
}
`;

/** Vertex attributes of the baked skin, unpacked. */
export const UNPACK_GLSL = /* glsl */ `
attribute vec4 aPlace, aNormal, aComb, aColour, aLight, aBones;
attribute vec2 aUv, aCombUv;
uniform vec3 uBoxMin, uBoxSize;
uniform float uLongestFur, uUvSize;
vec3 toLinear(vec3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
`;
