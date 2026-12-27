import * as THREE from "three";
import type { CatPart } from "./asset";
import { LIGHT_GLSL, type LightUniforms } from "./light.glsl";
import { poseGlsl, UNPACK_GLSL, unpackUniforms, type PoseUniforms } from "./skin.glsl";
import { STRANDS } from "./strands";

export interface FurStyle {
  /** Distance between two hairs. */
  spacing: number;
  /** Size of the locks that the hairs gather in. */
  lock: number;
}

const FRAGMENT_END = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

/**
 * Bends a hair from the skin outwards: it leaves the skin steeply and lies down along the combing direction.
 * h is the height along the hair, 0..1.
 */
export const HAIR_CURVE_GLSL = /* glsl */ `
vec3 hairOffset(vec3 n, vec3 comb, float len, float h) {
  float lay = mix(0.94, 0.62, smoothstep(0.4, 1.8, len));
  return len * (n * (h * (1.0 - 0.32 * h)) * (1.36 - lay) + comb * lay * pow(h, 1.35));
}
vec3 hairTangent(vec3 n, vec3 comb, float len, float h) {
  float lay = mix(0.94, 0.62, smoothstep(0.4, 1.8, len));
  return normalize(n * (1.0 - 0.64 * h) * (1.36 - lay) + comb * (lay * 1.35 * pow(h + 0.02, 0.35)));
}
vec3 swayOffset(vec3 p, vec3 sway, float time, float len, float h) {
  vec3 breeze = vec3(sin(time * 0.9 + p.y * 0.31 + p.z * 0.2), 0.4 * sin(time * 1.3 + p.x * 0.4), sin(time * 0.7 + p.x * 0.23));
  return (breeze * 0.05 + sway) * len * h * h;
}
`;

function shellVertex(boneCount: number) {
  return /* glsl */ `
${UNPACK_GLSL}
${poseGlsl(boneCount)}
${LIGHT_GLSL}
${HAIR_CURVE_GLSL}
uniform vec3 uEye;
uniform float uShells, uLayers, uTime, uFurScale;
varying vec2 vUv;
centroid varying vec2 vSmear;
centroid varying float vHeight, vLength;
centroid varying vec3 vSoft, vThrough, vShineLow, vShineHigh;

void main() {
  vec3 p = aPlace.xyz * uBoxSize + uBoxMin;
  float len = aPlace.w * uLongestFur * uFurScale;
  vec3 n = aNormal.xyz, comb = aComb.xyz;
  // Shells closer together near the ends of the hair, where they are seen against the light.
  float h = 1.0 - pow(1.0 - (float(gl_InstanceID) + 1.0) * uLayers / uShells, 1.15);
  if (aNormal.w != 0.0) poseLid(p, n, aNormal.w);
  vec3 q = posePoint(p, aBones.xy * 255.0, aBones.z);
  n = normalize(poseVector(n, aBones.xy * 255.0, aBones.z));
  comb = normalize(poseVector(comb, aBones.xy * 255.0, aBones.z) + 1e-5);
  q += n * aComb.w * uBreath;
  vec3 root = q;
  q += hairOffset(n, comb, len, h) + swayOffset(p, uSway, uTime, len, h);
  float deep = pressOnGlass(q, normalize(n + comb * 0.6), h * 0.06, 0.75);

  vec3 v = normalize(uEye - q);
  vec3 tangent = hairTangent(n, comb, len, h);
  vHeight = h;
  vLength = len;
  vUv = aUv * uUvSize;
  // A hair moves sideways from one shell to the next; half that way, along the combing direction.
  vSmear = aCombUv * (0.5 * mix(0.94, 0.62, smoothstep(0.4, 1.8, len)) * 1.35 * pow(h, 0.35) * aPlace.w * uLongestFur * uLayers / uShells);
  vec3 albedo = toLinear(aColour.rgb);
  // The lids are baked half open, with their edges in the shade; shut they lie in the light.
  float open_ = mix(aBones.w, 1.0, 0.75 * abs(aNormal.w));
  // Hair is lit as a volume: the normal bends towards the end of the hair.
  vec3 volume = normalize(n + tangent * 0.35);
  vSoft = softLight(root, volume, aLight, open_, 0.10) * mix(0.15, 1.0, open_ * open_);
  vSoft *= albedo;
  vThrough = throughLight(v, n, aLight) * (0.03 + albedo) * 2.0;
  // The highlight for hairs that lean one way and for those that lean the other way; every hair takes its own mix.
  vec3 tint = albedo * vec3(1.35, 1.0, 0.8) * 0.5;
  vShineLow = hairShine(tangent, n, v, q, aLight, tint, -0.17);
  vShineHigh = hairShine(tangent, n, v, q, aLight, tint, 0.17);
  // Bare skin has no hair: collapse the shell.
  if (len < 0.02) q = root - n * 0.05;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
}
`;
}

const SHELL_FRAGMENT = /* glsl */ `
uniform sampler2D uStrands;
uniform float uLayers;
uniform vec2 uScale; // tiles per metre for hairs and for locks
varying vec2 vUv;
centroid varying vec2 vSmear;
centroid varying float vHeight, vLength;
centroid varying vec3 vSoft, vThrough, vShineLow, vShineHigh;

void main() {
  float h = vHeight;
  float blur = max(fwidth(vUv.x) + fwidth(vUv.y), 1e-5) * 0.5 * uScale.x * ${STRANDS.toFixed(1)}; // pixel size in hairs
  // Locks: hairs lean to the middle of their lock, and the lock ends in a tip.
  vec4 lock = texture2D(uStrands, vUv * uScale.y);
  vec2 lean = (lock.ba - 0.5) * 2.55 / ${STRANDS.toFixed(1)} / uScale.y;
  float tip = clamp(lock.r * 1.25 - 0.12, 0.0, 1.0);
  // Short fur is sleek, long fur falls into locks.
  float shaggy = smoothstep(0.55, 1.5, vLength);
  float top = mix(mix(0.97, 0.66, shaggy), 1.0, tip) * mix(mix(0.98, 0.86, shaggy), 1.04, lock.g);

  vec2 uv = (vUv + lean * h * h * mix(0.35, 0.8, shaggy)) * uScale.x;
  vec4 hair = texture2D(uStrands, uv);
  float tall = top * mix(0.68, 1.0, hair.g);
  float rest = 1.0 - h / tall;
  if (rest <= 0.0) discard;
  // Hairs get thinner towards the end. d and r are in units of the distance between hairs.
  // Smeared from shell to shell, so that a hair is a line and not a row of dots.
  float r = mix(0.52, 0.43, shaggy) * sqrt(rest);
  vec2 off = (hair.ba - 0.5) * 2.55, smear = vSmear * uScale.x * ${STRANDS.toFixed(1)};
  float reach = max(length(smear), 1e-4);
  smear /= reach;
  float d = length(off - smear * clamp(dot(off, smear), -reach, reach));
  d = mix(d, 1.0 - hair.r, smoothstep(0.35, 0.8, blur)); // the direction is lost in the small mip levels
  float sharp = clamp((r - d) / max(blur, 0.14) + 0.5, 0.0, 1.0);
  float cover = mix(sharp, clamp(r * r * 3.0, 0.0, 1.0), smoothstep(0.5, 1.5, blur));
  cover *= smoothstep(0.0, 0.05, vLength);
  if (uLayers > 1.0) cover = 1.0 - (1.0 - cover) * (1.0 - cover); // stands for two layers
  if (cover < 0.012) discard;

  float relative = h / tall;
  // Roots lie in the dark, but there is no depth for that in the short fur of the face.
  float dark = mix(mix(0.55, 0.25, smoothstep(0.2, 0.45, vLength)), 0.08, shaggy);
  float shade = mix(dark, 1.0, smoothstep(0.0, 0.95, relative)) * mix(mix(0.90, 0.76, shaggy), mix(1.02, 1.18, shaggy), lock.g);
  // Each lock and each hair turns its highlight a little.
  float shift = 0.5 + (hair.g - 0.5) * 0.8 + (lock.g - 0.5) * mix(0.12, 0.9, shaggy);
  vec3 colour = vSoft * mix(0.8, 1.2, hair.g);
  colour += mix(vShineLow, vShineHigh, clamp(shift, 0.0, 1.0)) * mix(0.7, 1.4, hair.g);
  colour += vThrough * smoothstep(0.15, 1.0, relative);
  gl_FragColor = vec4(colour * shade, cover);
  ${FRAGMENT_END}
}
`;

export function shellMaterial(part: CatPart, light: LightUniforms, pose: PoseUniforms, strands: THREE.Texture, shells: number, layers: number, style: FurStyle) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...light, ...pose, ...unpackUniforms(part),
      uShells: { value: shells },
      uLayers: { value: layers },
      uStrands: { value: strands },
      uScale: { value: new THREE.Vector2(1 / (STRANDS * style.spacing), 1 / (STRANDS * style.lock)) },
    },
    vertexShader: shellVertex(pose.uBones.value.length),
    fragmentShader: SHELL_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
}

function skinVertex(boneCount: number) {
  return /* glsl */ `
${UNPACK_GLSL}
${poseGlsl(boneCount)}
varying vec2 vUv;
varying vec3 vPoint;
centroid varying vec3 vNormal, vAlbedo;
centroid varying vec4 vSeen;
centroid varying float vOpen, vWet, vPress, vFur;
centroid varying float vDeep;

void main() {
  vec3 p = aPlace.xyz * uBoxSize + uBoxMin;
  vec3 n = aNormal.xyz;
  if (aNormal.w != 0.0) poseLid(p, n, aNormal.w);
  vec3 q = posePoint(p, aBones.xy * 255.0, aBones.z);
  n = normalize(poseVector(n, aBones.xy * 255.0, aBones.z));
  q += n * aComb.w * uBreath;
  float deep = pressOnGlass(q, n, 0.0, 0.55);
  vPress = smoothstep(0.0, 0.22, deep);
  vDeep = deep;
  if (deep > 0.0) n = normalize(mix(n, normalize(GLOBE_CENTRE - q), vPress));
  vNormal = n;
  vPoint = q;
  vAlbedo = toLinear(aColour.rgb);
  vWet = aColour.w;
  vSeen = aLight;
  vOpen = aBones.w;
  vFur = aPlace.w * uLongestFur;
  vUv = aUv * uUvSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
}
`;
}

const SKIN_FRAGMENT = /* glsl */ `
${LIGHT_GLSL}
uniform sampler2D uStrands;
uniform vec3 uEye;
varying vec2 vUv;
varying vec3 vPoint;
centroid varying vec3 vNormal, vAlbedo;
centroid varying vec4 vSeen;
centroid varying float vOpen, vWet, vPress, vFur;
centroid varying float vDeep;

vec3 gloss(vec3 n, vec3 v, float sharpness) {
  vec3 r = reflect(-v, n);
  vec3 lantern = normalize(uLantern - vPoint);
  vec3 sum = uFire * vSeen.x * pow(max(dot(r, uFireDir), 0.0), sharpness);
  sum += uTree * vSeen.y * pow(max(dot(r, uTreeDir), 0.0), sharpness);
  sum += uNight * vSeen.z * pow(max(dot(r, uNightDir), 0.0), sharpness) * 0.5;
  sum += lanternLight(vPoint) * pow(max(dot(r, lantern), 0.0), sharpness * 0.4);
  return sum;
}

void main() {
  vec3 n = normalize(vNormal), v = normalize(uEye - vPoint);
  float bare = 1.0 - smoothstep(0.02, 0.12, vFur);
  // Fine leather grain, read from the hair pattern.
  vec2 grainUv = vUv * 0.9;
  float grain = texture2D(uStrands, grainUv).r;
  vec3 dx = dFdx(vPoint), dy = dFdy(vPoint);
  float gx = dFdx(grain), gy = dFdy(grain);
  vec3 bump = cross(dy, n) * gx + cross(n, dx) * gy;
  float cell = abs(dot(dx, cross(dy, n))) + 1e-7;
  n = normalize(n - bump / cell * 0.0009 * bare * smoothstep(0.36, 0.5, vWet) * (1.0 - vPress));

  vec3 light = softLight(vPoint, n, vSeen, vOpen, 0.3) * mix(0.3, 1.0, vOpen);
  // Pressed skin loses its blood where it is flattest; around that it stays pink, with a damp seam at the edge.
  float pale = smoothstep(0.35, 1.25, vDeep) * step(0.3, vWet);
  vec3 albedo = mix(vAlbedo, vec3(dot(vAlbedo, vec3(0.5, 0.4, 0.1))) * vec3(1.25, 0.98, 0.90), pale * 0.6);
  albedo *= 1.0 - 0.45 * vPress * (1.0 - smoothstep(0.0, 0.5, vDeep)) * step(0.3, vWet);
  vec3 colour = albedo * max(light, 0.0) * mix(mix(0.6, 0.16, smoothstep(0.4, 1.3, vFur)), 1.0, bare);
  float fresnel = 0.035 + 0.5 * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 5.0);
  colour += gloss(n, v, mix(18.0, 60.0, vWet)) * vWet * bare * (fresnel * 5.0);
  colour += throughLight(v, n, vSeen) * bare * 0.12;
  gl_FragColor = vec4(colour, 1.0);
  ${FRAGMENT_END}
}
`;

export function skinMaterial(part: CatPart, light: LightUniforms, pose: PoseUniforms, strands: THREE.Texture) {
  return new THREE.ShaderMaterial({
    uniforms: { ...light, ...pose, ...unpackUniforms(part), uStrands: { value: strands } },
    vertexShader: skinVertex(pose.uBones.value.length),
    fragmentShader: SKIN_FRAGMENT,
  });
}

/**
 * The same skin many times; the vertex shader moves each copy out to its height in the coat.
 * Short and long fur are drawn apart, because short fur looks the same with every second layer only.
 */
export function shellGeometry(part: CatPart, shells: number, fur: "short" | "long" | "all") {
  const g = new THREE.InstancedBufferGeometry();
  const index = part.geometry.index!, short = part.header.shortFur;
  g.index = index;
  for (const [name, attribute] of Object.entries(part.geometry.attributes)) g.setAttribute(name, attribute);
  if (fur === "short") g.setDrawRange(0, short);
  if (fur === "long") g.setDrawRange(short, index.count - short);
  g.instanceCount = shells;
  return g;
}
