import * as THREE from "three";
import type { CatAsset } from "./asset";
import { RIBBON_FRAGMENT, RIBBON_GLSL } from "./hairs";
import { LIGHT_GLSL, type LightUniforms } from "./light.glsl";
import type { PoseUniforms } from "./skin.glsl";

const SEGMENTS = 14;
const FLOATS = 10;

export function whiskerUniforms() {
  return {
    /** x: pushed forward 0..1, y: raised, z: quick twitch, w: drooping in sleep 0..1. */
    uWhiskers: { value: new THREE.Vector4() },
    /** Lag behind the movements of the head, in head space. */
    uWhiskerLag: { value: new THREE.Vector3() },
  };
}

export type WhiskerUniforms = ReturnType<typeof whiskerUniforms>;

const vertex = (boneCount: number) => /* glsl */ `
attribute vec3 aRoot, aDirection;
attribute vec4 aShape; // length, bend, width, kind
uniform mat4 uBones[${boneCount}];
uniform vec3 uHeadCentre, uWhiskerLag;
uniform vec4 uWhiskers;
uniform float uTime;
${LIGHT_GLSL}
${RIBBON_GLSL}
centroid varying vec4 vColour;
centroid varying float vAcross;

vec3 onWhisker(vec3 d, float s) {
  float own = fract(aRoot.x * 7.31 + aRoot.y * 3.77);
  vec3 bend = vec3(0.0, -1.0 - 0.6 * uWhiskers.w, -0.45 + 0.5 * uWhiskers.x) * aShape.y;
  bend += uWhiskerLag * 0.5 + vec3(0.0, 0.012, 0.018) * sin(uTime * (1.1 + own) + own * 20.0);
  return aRoot - d * 0.12 + aShape.x * (d * s + bend * s * s);
}

void main() {
  float s = position.x;
  float onPad = step(aShape.w, 0.5);
  float side = sign(aRoot.x), own = fract(aRoot.y * 5.13 + aRoot.z * 2.7);
  vec3 d = aDirection + onPad * (vec3(-0.18 * side, 0.0, 0.72) * uWhiskers.x + vec3(0.0, 0.25, 0.0) * uWhiskers.y);
  d += vec3(0.0, 0.10, 0.16) * uWhiskers.z * (own - 0.2) + vec3(0.0, -0.16, -0.28) * uWhiskers.w * onPad;
  d = normalize(d);
  mat4 bone = aShape.w > 0.5 && aShape.w < 1.5 ? uBones[1] : uBones[4];
  vec3 p = (bone * vec4(onWhisker(d, s) + uHeadCentre, 1.0)).xyz;
  vec3 next = (bone * vec4(onWhisker(d, s + 0.02) + uHeadCentre, 1.0)).xyz;
  vec3 t = normalize(next - p);
  float fade;
  float width = aShape.z * mix(1.0, 0.12, pow(s, 0.8)) * mix(0.5, 1.0, smoothstep(0.0, 0.04, s));
  p = ribbon(p, t, position.y, width, fade);

  // A whisker is a clear, stiff rod: little body colour, long sharp highlights, bright against the light.
  vec3 v = normalize(uEye - p);
  vec3 n = normalize(v - t * dot(v, t));
  vec4 seen = vec4(clamp(side * 0.6 + 0.62, 0.0, 1.0), clamp(0.62 - side * 0.6, 0.0, 1.0), 1.0, 1.0);
  vec3 colour = vec3(0.075, 0.070, 0.066) * softLight(p, n, seen, 1.0, 0.9);
  colour += (uFire * seen.x * hairGlint(t, v, uFireDir, 26.0) + uTree * seen.y * hairGlint(t, v, uTreeDir, 26.0)) * 0.16;
  colour += uNight * 0.20 * hairGlint(t, v, uNightDir, 8.0) + lanternLight(p) * 0.16 * hairGlint(t, v, normalize(uLantern - p), 12.0);
  colour *= mix(0.08, 1.0, smoothstep(0.005, 0.10, s)); // the root sits between the hairs of the pad
  // Asleep the cat passes for a mountain, and a mountain has no whiskers.
  vColour = vec4(colour, fade * (1.0 - 0.92 * uWhiskers.w));
  vAcross = position.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

export function createWhiskers(asset: CatAsset, light: LightUniforms, pose: PoseUniforms, whiskers: WhiskerUniforms) {
  const g = new THREE.InstancedBufferGeometry();
  const strip: number[] = [], index: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    strip.push(i / SEGMENTS, -1, 0, i / SEGMENTS, 1, 0);
    if (i < SEGMENTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(strip, 3));
  g.setIndex(index);
  const data = new THREE.InstancedInterleavedBuffer(asset.whiskers, FLOATS);
  g.setAttribute("aRoot", new THREE.InterleavedBufferAttribute(data, 3, 0));
  g.setAttribute("aDirection", new THREE.InterleavedBufferAttribute(data, 3, 3));
  g.setAttribute("aShape", new THREE.InterleavedBufferAttribute(data, 4, 6));
  g.instanceCount = data.count;
  const material = new THREE.ShaderMaterial({
    uniforms: { ...light, ...pose, ...whiskers },
    vertexShader: vertex(pose.uBones.value.length),
    fragmentShader: RIBBON_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  return mesh;
}
