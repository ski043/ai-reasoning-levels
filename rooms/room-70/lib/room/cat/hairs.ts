import * as THREE from "three";
import type { CatAsset, CatPart } from "./asset";
import { HAIR_CURVE_GLSL } from "./fur";
import { LIGHT_GLSL, type LightUniforms } from "./light.glsl";
import { poseGlsl, type PoseUniforms } from "./skin.glsl";
import { ease } from "./springs";
import { randomizer } from "./strands";

/** Single guard hairs on top of the shells. They break the outline and catch the light one by one. */
class HairBuffers {
  readonly root: Float32Array; // xyz, length
  readonly normal: Float32Array; // xyz, random
  readonly comb: Float32Array; // xyz, width
  readonly colour: Float32Array; // linear rgb, breathing
  readonly light: Float32Array;
  readonly bones: Float32Array; // bone, bone, weight, openness
  count = 0;
  constructor(capacity: number) {
    this.root = new Float32Array(capacity * 4);
    this.normal = new Float32Array(capacity * 4);
    this.comb = new Float32Array(capacity * 4);
    this.colour = new Float32Array(capacity * 4);
    this.light = new Float32Array(capacity * 4);
    this.bones = new Float32Array(capacity * 4);
  }
}

const toLinear = (c: number) => (c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** Spreads `count` hairs over a part; long fur gets more of them than short fur. */
function scatter(out: HairBuffers, part: CatPart, count: number, seed: number, width: number, stretch: number) {
  const random = randomizer(seed);
  const { min, size, longestFur } = part.header;
  const read = (name: string) => part.geometry.getAttribute(name) as THREE.BufferAttribute;
  const position = read("aPlace"), normal = read("aNormal"), comb = read("aComb"), colour = read("aColour"), light = read("aLight"), bones = read("aBones");
  const index = part.geometry.index!;
  const at = (i: number, k: number) => position.getComponent(i, k) * size[k] + min[k];

  const sum = new Float32Array(index.count / 3);
  let total = 0;
  for (let t = 0; t < sum.length; t++) {
    const a = index.getX(t * 3), b = index.getX(t * 3 + 1), c = index.getX(t * 3 + 2);
    const ux = at(b, 0) - at(a, 0), uy = at(b, 1) - at(a, 1), uz = at(b, 2) - at(a, 2);
    const vx = at(c, 0) - at(a, 0), vy = at(c, 1) - at(a, 1), vz = at(c, 2) - at(a, 2);
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    const fur = ((position.getW(a) + position.getW(b) + position.getW(c)) / 3) * longestFur;
    const onLid = Math.abs(normal.getW(a)) + Math.abs(normal.getW(b)) + Math.abs(normal.getW(c)) > 0.05;
    // Nobody sees the back of the cat.
    const seen = 0.12 + 0.88 * Math.min(1, Math.max(0, (normal.getZ(a) + 0.75) * 1.6));
    if (!onLid && fur > 0.11) total += area * seen * (0.35 + fur);
    sum[t] = total;
  }

  for (let i = 0; i < count; i++) {
    const pick = random() * total;
    let lo = 0, hi = sum.length - 1;
    while (lo < hi) {
      const middle = (lo + hi) >> 1;
      if (sum[middle] < pick) lo = middle + 1;
      else hi = middle;
    }
    let u = random(), v = random();
    if (u + v > 1) (u = 1 - u), (v = 1 - v);
    const w = 1 - u - v;
    const a = index.getX(lo * 3), b = index.getX(lo * 3 + 1), c = index.getX(lo * 3 + 2);
    const blend = (from: THREE.BufferAttribute, k: number) => from.getComponent(a, k) * w + from.getComponent(b, k) * u + from.getComponent(c, k) * v;
    const o = out.count++ * 4;
    const length = blend(position, 3) * longestFur * stretch * (0.85 + 0.5 * random() ** 2);
    for (let k = 0; k < 3; k++) {
      out.root[o + k] = blend(position, k) * size[k] + min[k];
      out.normal[o + k] = blend(normal, k) + (random() - 0.5) * 0.5;
      out.comb[o + k] = blend(comb, k) + (random() - 0.5) * 0.55;
      out.colour[o + k] = toLinear(blend(colour, k)) * (0.75 + 0.6 * random());
    }
    out.root[o + 3] = length;
    out.normal[o + 3] = random();
    out.comb[o + 3] = width * (0.75 + 0.5 * random());
    out.colour[o + 3] = blend(comb, 3);
    for (let k = 0; k < 4; k++) out.light[o + k] = blend(light, k);
    out.bones[o] = Math.round(bones.getX(a) * 255);
    out.bones[o + 1] = Math.round(bones.getY(a) * 255);
    out.bones[o + 2] = bones.getZ(a);
    out.bones[o + 3] = blend(bones, 3);
  }
}

/** The long soft hair inside the ears. */
function addEarTufts(out: HairBuffers, asset: CatAsset) {
  const random = randomizer(3);
  const data = asset.earTufts, centre = asset.header.head.centre;
  for (let i = 0; i < data.length; i += 11) {
    const o = out.count++ * 4;
    const pale = 0.018 + 0.03 * random();
    for (let k = 0; k < 3; k++) {
      out.root[o + k] = data[i + k] + centre[k];
      out.normal[o + k] = data[i + 3 + k];
      out.comb[o + k] = data[i + 6 + k];
    }
    out.root[o + 3] = data[i + 9];
    out.normal[o + 3] = random();
    out.comb[o + 3] = 0.032 + 0.02 * random();
    out.colour.set([pale, pale * 0.82, pale * 0.7, 0], o);
    out.light.set([0.75, 0.75, 0.9, 0.9], o);
    out.bones.set([1, data[i + 10], 1, 0.8], o);
  }
}

/** Random order, so that any first part of the hairs is an even selection. */
function shuffle(b: HairBuffers) {
  const random = randomizer(9);
  const swap = (data: Float32Array, i: number, j: number) => {
    for (let k = 0; k < 4; k++) [data[i * 4 + k], data[j * 4 + k]] = [data[j * 4 + k], data[i * 4 + k]];
  };
  for (let i = b.count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    for (const data of [b.root, b.normal, b.comb, b.colour, b.light, b.bones]) swap(data, i, j);
  }
}

/** Seen from far away, half of the hairs are enough. `pixel` is the size of a pixel at the cat in metres. */
export function thinOut(mesh: THREE.Mesh, pixel: number) {
  const g = mesh.geometry as THREE.InstancedBufferGeometry;
  g.instanceCount = Math.round(g.getAttribute("aRoot").count * (1 - 0.55 * ease(0.02, 0.075, pixel)));
}

function hairGeometry(b: HairBuffers, segments: number) {
  const g = new THREE.InstancedBufferGeometry();
  const strip: number[] = [], index: number[] = [];
  for (let i = 0; i <= segments; i++) {
    strip.push(i / segments, -1, 0, i / segments, 1, 0);
    if (i < segments) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(strip, 3));
  g.setIndex(index);
  const add = (name: string, data: Float32Array) => g.setAttribute(name, new THREE.InstancedBufferAttribute(data.subarray(0, b.count * 4), 4));
  add("aRoot", b.root);
  add("aHairNormal", b.normal);
  add("aHairComb", b.comb);
  add("aHairColour", b.colour);
  add("aHairLight", b.light);
  add("aHairBones", b.bones);
  g.instanceCount = b.count;
  return g;
}

/** Turns a ribbon to the camera and never lets it get thinner than a pixel; it gets fainter instead. */
export const RIBBON_GLSL = /* glsl */ `
uniform vec3 uEye;
uniform float uPixel;
vec3 ribbon(vec3 p, vec3 tangent, float side, float width, out float fade) {
  vec3 toEye = uEye - p;
  float smallest = uPixel * length(toEye) * 1.15;
  float shown = max(width, smallest);
  fade = width / shown;
  return p + normalize(cross(tangent, toEye)) * side * shown * 0.5;
}
`;

const vertex = (boneCount: number) => /* glsl */ `
attribute vec4 aRoot, aHairNormal, aHairComb, aHairColour, aHairLight, aHairBones;
${poseGlsl(boneCount)}
${LIGHT_GLSL}
${HAIR_CURVE_GLSL}
${RIBBON_GLSL}
uniform float uTime, uFurScale;
centroid varying vec4 vColour;
centroid varying float vAcross;

void main() {
  float h = position.x, len = aRoot.w * uFurScale, random = aHairNormal.w;
  vec2 bones = aHairBones.xy;
  vec3 n = normalize(poseVector(aHairNormal.xyz, bones, aHairBones.z));
  vec3 comb = normalize(poseVector(aHairComb.xyz, bones, aHairBones.z));
  vec3 q = posePoint(aRoot.xyz, bones, aHairBones.z) + n * aHairColour.w * uBreath;
  vec3 root = q;
  // A slight wave makes hairs differ from each other.
  vec3 wave = cross(n, comb) * sin(h * (2.0 + random * 3.0) + random * 40.0) * 0.07 * h;
  q += hairOffset(n, comb, len, h) + swayOffset(aRoot.xyz, uSway, uTime, len, h) + wave * len;
  pressOnGlass(q, normalize(n + comb * 0.6), 0.05 + 0.05 * random, 0.8);

  vec3 t = hairTangent(n, comb, len, h);
  float fade;
  q = ribbon(q, t, position.y, aHairComb.w * uFurScale * (1.0 - 0.85 * h * h), fade);

  vec3 v = normalize(uEye - q);
  vec3 volume = normalize(n + t * 0.4);
  vec3 colour = aHairColour.rgb * softLight(root, volume, aHairLight, aHairBones.w, 0.5);
  colour += hairShine(t, volume, v, q, aHairLight, aHairColour.rgb * vec3(1.4, 1.0, 0.76) * 0.8, (random - 0.5) * 0.3) * 1.2;
  colour += throughLight(v, n, aHairLight) * (0.04 + aHairColour.rgb) * 2.0;
  colour *= mix(0.15, 1.0, smoothstep(0.05, 0.8, h));
  vColour = vec4(colour, fade * smoothstep(0.0, 0.25, h) * (1.0 - smoothstep(0.8, 1.0, h) * 0.6));
  vAcross = position.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
}
`;

export const RIBBON_FRAGMENT = /* glsl */ `
centroid varying vec4 vColour;
centroid varying float vAcross;
void main() {
  float a = vColour.a * (1.0 - vAcross * vAcross * 0.65);
  gl_FragColor = vec4(vColour.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function hairMesh(buffers: HairBuffers, segments: number, light: LightUniforms, pose: PoseUniforms) {
  shuffle(buffers);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...light, ...pose },
    vertexShader: vertex(pose.uBones.value.length),
    fragmentShader: RIBBON_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(hairGeometry(buffers, segments), material);
  mesh.frustumCulled = false;
  return mesh;
}

export function createCatHairs(asset: CatAsset, light: LightUniforms, pose: PoseUniforms, count: number, segments: number) {
  const forHead = Math.round(count * 0.55), tufts = asset.earTufts.length / 11;
  const buffers = new HairBuffers(count + tufts);
  scatter(buffers, asset.parts.body, count - forHead, 21, 0.060, 1.25);
  scatter(buffers, asset.parts.head, forHead, 22, 0.042, 1.3);
  addEarTufts(buffers, asset);
  return hairMesh(buffers, segments, light, pose);
}

export function createPawHairs(asset: CatAsset, light: LightUniforms, pose: PoseUniforms, count: number, segments: number) {
  const buffers = new HairBuffers(count);
  scatter(buffers, asset.parts.paw, count, 23, 0.045, 1.35);
  return hairMesh(buffers, segments, light, pose);
}
