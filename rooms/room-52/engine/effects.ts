// Everything that glows, burns, falls or reflects. All of it is drawn in room
// coordinates and placed once per room level, so the miniature room and the
// giant one have their own fire, their own snow and their own fairy lights.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Anchors } from "./assets";
import type { LevelUniforms, Shared } from "./materials";
import { NOISE_GLSL } from "./shaders";
import { GLASS_CENTRE, GLASS_RADIUS, GROUND_RADIUS } from "./world";

type Uniform<T> = { value: T };

/** Values shared by the effects of all levels. */
export interface FxShared {
  /** Pixels per world unit at distance 1, for point sizes. */
  uPixelScale: Uniform<number>;
  /** How far the snow has been swirled round; only ever grows. */
  uSwirl: Uniform<number>;
  /** 0 calm … 1 the globe is being shaken. */
  uShake: Uniform<number>;
  /** Extra height of the flames. */
  uFlare: Uniform<number>;
  /** The visitor's breath on the pane, 0 … 1. */
  uBreath: Uniform<number>;
}

export interface Ctx {
  shared: Shared;
  level: LevelUniforms;
  fx: FxShared;
  order: number;
}

const additive = {
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
} as const;

function uniformsOf(ctx: Ctx, extra: Record<string, THREE.IUniform> = {}): Record<string, THREE.IUniform> {
  return {
    uTime: ctx.shared.uTime,
    uFire: ctx.shared.uFire,
    uAmbient: ctx.shared.uAmbient,
    uLamps: ctx.level.uLamps,
    uHaze: ctx.level.uHaze,
    uDissolve: ctx.level.uDissolve,
    uPixelScale: ctx.fx.uPixelScale,
    uSwirl: ctx.fx.uSwirl,
    uShake: ctx.fx.uShake,
    uFlare: ctx.fx.uFlare,
    uBreath: ctx.fx.uBreath,
    ...extra,
  };
}

function quads(count: number, attributes: Record<string, [Float32Array, number]>): THREE.InstancedBufferGeometry {
  const base = new THREE.PlaneGeometry(2, 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute("position", base.getAttribute("position"));
  geometry.setAttribute("uv", base.getAttribute("uv"));
  for (const [name, [data, size]] of Object.entries(attributes)) {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(data, size));
  }
  geometry.instanceCount = count;
  return geometry;
}

function finish<T extends THREE.Object3D>(object: T, ctx: Ctx, layer = 0): T {
  object.frustumCulled = false;
  object.renderOrder = 10 + ctx.order * 4 + layer;
  return object;
}

// ───────────────────────────── glows and bulbs ───────────────────────────────

export const LAMPS = 0;
export const FIRELIGHT = 1;
export const ALWAYS = 2;
export const TWINKLE = 3;

export interface Glow {
  at: [number, number, number];
  color: THREE.ColorRepresentation;
  strength: number;
  size: number;
  kind: number;
  /** Goes out when the walls burn away. */
  shell?: boolean;
}

const GLOW_VERTEX = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
attribute vec4 iData;
uniform float uTime, uFire, uLamps, uDissolve, uHaze;
varying vec2 vQ;
varying vec3 vColor;
void main() {
  float kind = iData.y;
  float power = kind < 0.5 ? uLamps : kind < 1.5 ? uFire : 1.0;
  if (kind > 2.5) power = 0.72 + 0.28 * sin(uTime * (1.1 + fract(iData.z * 7.31) * 1.6) + iData.z * 6.283);
  if (iData.w > 0.5) power *= 1.0 - smoothstep(0.02, 0.35, uDissolve);
  power *= 1.0 - uHaze * 0.35;
  float s = length(modelMatrix[0].xyz);
  vec4 mv = viewMatrix * modelMatrix * vec4(iPos, 1.0);
  float size = iData.x * s;
  // bring the halo a little towards the eye so it doesn't sink into surfaces
  float pull = 1.0 - min(0.4, size * 0.7 / max(length(mv.xyz), 1e-4));
  mv.xyz *= pull;
  mv.xy += position.xy * size * pull;
  vQ = position.xy;
  vColor = iColor * power;
  gl_Position = projectionMatrix * mv;
}
`;

const GLOW_FRAGMENT = /* glsl */ `
uniform float uCore, uHalo;
varying vec2 vQ;
varying vec3 vColor;
void main() {
  float r2 = dot(vQ, vQ);
  if (r2 > 1.0) discard;
  float halo = exp(-r2 * 4.5) - exp(-4.5);
  float core = smoothstep(0.030, 0.006, r2);
  gl_FragColor = vec4(vColor * (halo * uHalo + core * uCore), 1.0);
}
`;

export function glowCloud(ctx: Ctx, list: Glow[], core: number, halo: number): THREE.Mesh {
  const pos = new Float32Array(list.length * 3);
  const color = new Float32Array(list.length * 3);
  const data = new Float32Array(list.length * 4);
  const c = new THREE.Color();
  list.forEach((g, i) => {
    pos.set(g.at, i * 3);
    c.set(g.color).multiplyScalar(g.strength);
    color.set([c.r, c.g, c.b], i * 3);
    data.set([g.size, g.kind, (i * 0.618034) % 1, g.shell ? 1 : 0], i * 4);
  });
  const material = new THREE.ShaderMaterial({
    uniforms: uniformsOf(ctx, { uCore: { value: core }, uHalo: { value: halo } }),
    vertexShader: GLOW_VERTEX,
    fragmentShader: GLOW_FRAGMENT,
    ...additive,
  });
  return finish(
    new THREE.Mesh(quads(list.length, { iPos: [pos, 3], iColor: [color, 3], iData: [data, 4] }), material),
    ctx,
    3,
  );
}

// ─────────────────────────────── candle flames ───────────────────────────────

const FLAME_VERTEX = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iData; // height, phase, kind, shell
uniform float uTime, uLamps, uDissolve, uShake;
varying vec2 vQ;
varying float vPower;
void main() {
  float power = iData.z < 0.5 ? uLamps : 1.0;
  if (iData.w > 0.5) power *= 1.0 - smoothstep(0.02, 0.3, uDissolve);
  float s = length(modelMatrix[0].xyz);
  vec3 c = (modelMatrix * vec4(iPos, 1.0)).xyz;
  vec3 up = vec3(0.0, 1.0, 0.0);
  vec3 right = normalize(cross(up, cameraPosition - c));
  float t = uTime + iData.y * 37.0;
  float flick = 1.0 + 0.09 * sin(t * 11.0) + 0.06 * sin(t * 23.0 + 1.3) + uShake * 0.25 * sin(t * 41.0);
  float h = iData.x * s * flick * step(0.01, power);
  float y = position.y * 0.5 + 0.5;
  vec3 p = c + right * position.x * iData.x * 0.3 * s + up * (y - 0.08) * h;
  p += right * (sin(t * 6.3) * 0.07 + uShake * sin(t * 17.0) * 0.5) * h * y;
  vQ = vec2(position.x, y);
  vPower = power;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const FLAME_FRAGMENT = /* glsl */ `
uniform float uHaze;
varying vec2 vQ;
varying float vPower;
void main() {
  float y = vQ.y;
  float width = 2.3 * sqrt(max(y, 0.0)) * max(0.0, 1.0 - y);
  float d = abs(vQ.x) / max(width, 0.001);
  float a = smoothstep(1.0, 0.25, d);
  if (a <= 0.001) discard;
  vec3 col = mix(vec3(1.0, 0.36, 0.04), vec3(1.0, 0.86, 0.55), smoothstep(0.75, 0.05, d) * smoothstep(0.75, 0.2, y));
  col = mix(col, vec3(0.15, 0.3, 1.0), smoothstep(0.2, 0.02, y) * 0.75);
  gl_FragColor = vec4(col * a * 5.0 * vPower * (1.0 - uHaze * 0.3), 1.0);
}
`;

export interface Flame {
  at: [number, number, number];
  height: number;
  /** Follows the light switch. */
  lamps?: boolean;
  shell?: boolean;
}

export function flameCloud(ctx: Ctx, list: Flame[]): THREE.Mesh {
  const pos = new Float32Array(list.length * 3);
  const data = new Float32Array(list.length * 4);
  list.forEach((f, i) => {
    pos.set(f.at, i * 3);
    data.set([f.height, (i * 0.7548) % 1, f.lamps ? 0 : 2, f.shell ? 1 : 0], i * 4);
  });
  const material = new THREE.ShaderMaterial({
    uniforms: uniformsOf(ctx),
    vertexShader: FLAME_VERTEX,
    fragmentShader: FLAME_FRAGMENT,
    ...additive,
  });
  return finish(new THREE.Mesh(quads(list.length, { iPos: [pos, 3], iData: [data, 4] }), material), ctx, 2);
}

/** Moves and resizes one flame of a cloud (used for the hold candles). */
export function setFlame(mesh: THREE.Mesh, i: number, at: [number, number, number], height: number): void {
  const geometry = mesh.geometry as THREE.InstancedBufferGeometry;
  const pos = geometry.getAttribute("iPos") as THREE.InstancedBufferAttribute;
  const data = geometry.getAttribute("iData") as THREE.InstancedBufferAttribute;
  pos.setXYZ(i, at[0], at[1], at[2]);
  data.setX(i, height);
  pos.needsUpdate = true;
  data.needsUpdate = true;
}

// ───────────────────────────────── the fire ──────────────────────────────────

const FIRE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FIRE_FRAGMENT = /* glsl */ `
uniform float uTime, uFlare, uSeed, uPower, uHaze, uShake;
varying vec2 vUv;
${NOISE_GLSL}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * noise3(vec3(p, 0.37));
    p = p * 2.03 + 11.7;
    a *= 0.5;
  }
  return s;
}
void main() {
  float x = vUv.x * 2.0 - 1.0;
  float y = vUv.y;
  float t = uTime * (1.0 + uFlare * 0.3);
  float warp = fbm(vec2(vUv.x * 2.4 + uSeed, y * 1.8 - t * 1.3));
  float x2 = x + (warp - 0.5) * 1.1 * y + uShake * sin(t * 13.0 + y * 6.0) * 0.25 * y;
  float tongues = fbm(vec2(x2 * 2.6 + uSeed * 3.1, y * 2.3 - t * 2.1));
  float fine = fbm(vec2(x2 * 7.0 - uSeed, y * 5.5 - t * 4.2));
  float envelope = 1.0 - smoothstep(0.55, 0.98, abs(x));
  float height = (0.36 + 0.34 * (1.0 - x * x)) * (1.0 + uFlare * 0.55);
  float v = (1.0 - y / height) + (tongues - 0.47) * 2.0 + (fine - 0.47) * 0.8;
  v = clamp(v, 0.0, 1.35) * envelope * smoothstep(0.0, 0.07, y);
  vec3 col = mix(vec3(0.3, 0.015, 0.0), vec3(1.0, 0.24, 0.015), smoothstep(0.22, 0.55, v));
  col = mix(col, vec3(1.0, 0.62, 0.12), smoothstep(0.55, 0.88, v));
  col = mix(col, vec3(1.0, 0.9, 0.6), smoothstep(0.92, 1.3, v));
  float a = smoothstep(0.1, 0.42, v);
  gl_FragColor = vec4(col * a * uPower * (1.0 - uHaze * 0.3), 1.0);
}
`;

export function fire(ctx: Ctx, anchors: Anchors): THREE.Group {
  const group = new THREE.Group();
  const [cx, , cz] = anchors.fire.c;
  const base = 0.3;
  const sheets = [
    { x: cx - 0.07, w: 0.6, h: 0.66, seed: 1.3, power: 2.1 },
    { x: cx + 0.01, w: 0.7, h: 0.78, seed: 7.9, power: 1.7 },
    { x: cx + 0.09, w: 0.62, h: 0.72, seed: 4.2, power: 1.4 },
  ];
  for (const s of sheets) {
    const material = new THREE.ShaderMaterial({
      uniforms: uniformsOf(ctx, { uSeed: { value: s.seed }, uPower: { value: s.power } }),
      vertexShader: FIRE_VERTEX,
      fragmentShader: FIRE_FRAGMENT,
      side: THREE.DoubleSide,
      ...additive,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), material);
    mesh.rotation.y = -Math.PI / 2;
    mesh.position.set(s.x, base + s.h / 2, cz);
    group.add(finish(mesh, ctx, 1));
  }
  group.add(embers(ctx, [cx - 0.04, base + 0.12, cz]));
  return group;
}

const EMBER_VERTEX = /* glsl */ `
attribute vec4 iData; // phase, x, z, rate
uniform float uTime, uFlare, uShake;
uniform vec3 uOrigin;
varying vec2 vQ;
varying float vFade;
void main() {
  float life = fract(uTime * iData.w * (1.0 + uFlare) + iData.x);
  float rise = 0.45 + 0.45 * fract(iData.x * 7.13) + uFlare * 0.3;
  vec3 p = uOrigin;
  p.x += iData.y * 0.11 + sin(life * 9.0 + iData.x * 20.0) * 0.03 - life * 0.04;
  p.y += life * rise;
  p.z += iData.z * 0.3 * (1.0 - life * 0.5) + sin(life * 13.0 + iData.x * 7.0) * 0.035;
  p.z += uShake * sin(uTime * 9.0 + iData.x * 30.0) * 0.1 * life;
  float s = length(modelMatrix[0].xyz);
  vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
  mv.xy += position.xy * 0.0075 * (1.0 - life * 0.55) * s;
  vQ = position.xy;
  vFade = smoothstep(0.0, 0.08, life) * (1.0 - life);
  gl_Position = projectionMatrix * mv;
}
`;

const EMBER_FRAGMENT = /* glsl */ `
varying vec2 vQ;
varying float vFade;
void main() {
  float a = smoothstep(1.0, 0.1, dot(vQ, vQ));
  gl_FragColor = vec4(vec3(1.0, 0.45, 0.08) * 6.0 * a * vFade, 1.0);
}
`;

function embers(ctx: Ctx, origin: [number, number, number]): THREE.Mesh {
  const count = 46;
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    data.set([(i * 0.618034) % 1, ((i * 0.7548) % 1) - 0.5, ((i * 0.5698) % 1) - 0.5, 0.22 + ((i * 0.317) % 1) * 0.35], i * 4);
  }
  const material = new THREE.ShaderMaterial({
    uniforms: uniformsOf(ctx, { uOrigin: { value: new THREE.Vector3(...origin) } }),
    vertexShader: EMBER_VERTEX,
    fragmentShader: EMBER_FRAGMENT,
    ...additive,
  });
  return finish(new THREE.Mesh(quads(count, { iData: [data, 4] }), material), ctx, 2);
}

// ────────────────────────────────── snow ─────────────────────────────────────

const SNOW_VERTEX = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime, uSwirl, uShake, uPixelScale, uAmbient, uHaze;
varying float vAlpha;
void main() {
  const vec3 C = vec3(0.0, 2.2, 0.0);
  const float R = 7.0;
  float speed = 0.14 + 0.2 * aSeed.w;
  float span = C.y + R - 0.3;
  float y = mod(aSeed.y * span - uTime * speed + uSwirl * 0.45 * (aSeed.w - 0.25), span) - 0.05;
  float a = aSeed.x * 6.28318 + uSwirl * (0.35 + aSeed.y * 0.9);
  float r = sqrt(aSeed.z) * R;
  vec3 p = vec3(cos(a) * r, y, sin(a) * r);
  p.x += sin(uTime * 0.7 + aSeed.y * 31.0) * 0.17;
  p.z += cos(uTime * 0.55 + aSeed.x * 27.0) * 0.17;
  p += uShake * 0.45 * vec3(sin(uTime * 5.1 + aSeed.x * 40.0), sin(uTime * 4.3 + aSeed.z * 50.0), cos(uTime * 4.7 + aSeed.w * 60.0));
  float show = step(length(p - C), R - 0.12);
  // no snow inside the cabin
  float roof = 4.15 - abs(p.x) * 0.36;
  if (abs(p.x) < 3.5 && abs(p.z) < 3.1 && p.y < roof) show = 0.0;
  float s = length(modelMatrix[0].xyz);
  vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
  float size = (0.018 + 0.03 * aSeed.w * aSeed.w) * s * uPixelScale / max(-mv.z, 1e-4);
  vAlpha = show * min(1.0, size / 1.6) * (1.0 - uHaze * 0.4);
  gl_PointSize = show > 0.0 ? clamp(size, 1.6, 26.0) : 0.0;
  gl_Position = show > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const SNOW_FRAGMENT = /* glsl */ `
uniform float uAmbient, uLamps;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.25, d) * vAlpha;
  gl_FragColor = vec4(vec3(0.5, 0.6, 0.85) * (0.75 + 0.2 * uLamps) * a * uAmbient, 1.0);
}
`;

export function snow(ctx: Ctx, count: number): THREE.Points {
  const seeds = new Float32Array(count * 4);
  let state = 52;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count * 4; i++) seeds[i] = random();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
  const material = new THREE.ShaderMaterial({
    uniforms: uniformsOf(ctx),
    vertexShader: SNOW_VERTEX,
    fragmentShader: SNOW_FRAGMENT,
    ...additive,
  });
  return finish(new THREE.Points(geometry, material), ctx, 1);
}

// ──────────────────────────── chimney smoke, steam ───────────────────────────

const PUFF_VERTEX = /* glsl */ `
attribute float iPhase;
uniform float uTime, uRate, uRise, uFrom, uTo, uWobble;
uniform vec3 uOrigin, uDrift;
varying vec2 vQ;
varying float vAge;
varying float vSeed;
void main() {
  float age = fract(uTime * uRate + iPhase);
  vec3 p = uOrigin + uDrift * age * age;
  p.y += uRise * age;
  p.x += sin(age * 6.0 + iPhase * 11.0) * uWobble * age;
  p.z += cos(age * 5.0 + iPhase * 17.0) * uWobble * age;
  float s = length(modelMatrix[0].xyz);
  vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
  mv.xy += position.xy * mix(uFrom, uTo, age) * s;
  vQ = position.xy;
  vAge = age;
  vSeed = iPhase;
  gl_Position = projectionMatrix * mv;
}
`;

const PUFF_FRAGMENT = /* glsl */ `
uniform float uOpacity, uTime, uHaze;
uniform vec3 uTint;
varying vec2 vQ;
varying float vAge;
varying float vSeed;
${NOISE_GLSL}
void main() {
  float r = dot(vQ, vQ);
  if (r > 1.0) discard;
  float n = noise3(vec3(vQ * 2.2 + vSeed * 13.0, vAge * 3.0));
  float a = (1.0 - r) * (1.0 - r) * (0.45 + n) * sin(3.14159 * vAge) * uOpacity;
  gl_FragColor = vec4(uTint * a * (1.0 - uHaze * 0.4), 1.0);
}
`;

interface PuffOptions {
  origin: [number, number, number];
  drift: [number, number, number];
  count: number;
  rate: number;
  rise: number;
  from: number;
  to: number;
  wobble: number;
  opacity: number;
  tint: THREE.ColorRepresentation;
}

export function puffs(ctx: Ctx, o: PuffOptions): THREE.Mesh {
  const phases = new Float32Array(o.count);
  for (let i = 0; i < o.count; i++) phases[i] = i / o.count;
  const material = new THREE.ShaderMaterial({
    uniforms: uniformsOf(ctx, {
      uOrigin: { value: new THREE.Vector3(...o.origin) },
      uDrift: { value: new THREE.Vector3(...o.drift) },
      uRate: { value: o.rate },
      uRise: { value: o.rise },
      uFrom: { value: o.from },
      uTo: { value: o.to },
      uWobble: { value: o.wobble },
      uOpacity: { value: o.opacity },
      uTint: { value: new THREE.Color(o.tint) },
    }),
    vertexShader: PUFF_VERTEX,
    fragmentShader: PUFF_FRAGMENT,
    ...additive,
  });
  return finish(new THREE.Mesh(quads(o.count, { iPhase: [phases, 1] }), material), ctx, 1);
}

// ───────────────────────────────── the glass ─────────────────────────────────

const ROOM_VERTEX = /* glsl */ `
uniform mat4 uLevelInv;
varying vec3 vPos;
varying vec3 vEye;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPos = (uLevelInv * world).xyz;
  vEye = (uLevelInv * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const GLOBE_FRAGMENT = /* glsl */ `
uniform float uAmbient, uLamps, uFire, uHaze;
varying vec3 vPos;
varying vec3 vEye;
void main() {
  const vec3 C = vec3(0.0, 2.2, 0.0);
  vec3 n = normalize(vPos - C);
  vec3 V = normalize(vEye - vPos);
  float outside = step(0.0, dot(n, V));
  n *= outside * 2.0 - 1.0;
  float nv = clamp(dot(n, V), 0.0, 1.0);
  float rim = pow(1.0 - nv, 3.0);
  vec3 r = reflect(-V, n);
  // the reflections of a warm room in curved glass
  float a = pow(max(dot(r, normalize(vec3(0.55, 0.62, 0.56))), 0.0), 220.0);
  float b = pow(max(dot(r, normalize(vec3(-0.72, 0.3, 0.62))), 0.0), 36.0);
  float c = pow(max(dot(r, normalize(vec3(-0.2, 0.9, -0.38))), 0.0), 12.0);
  float bars = smoothstep(0.93, 0.95, dot(r, normalize(vec3(0.62, 0.34, 0.71))))
             * step(0.012, abs(r.x - 0.62 * 0.99)) * step(0.012, abs(r.y - 0.34 * 0.99));
  vec3 col = vec3(0.32, 0.48, 0.85) * rim * 0.55 * uAmbient;
  col += vec3(1.0, 0.82, 0.58) * (a * 1.2 + b * 0.05 + bars * 0.1) * (0.25 + 0.75 * uLamps);
  col += vec3(0.5, 0.65, 1.0) * c * 0.04 * uAmbient;
  col *= mix(0.22, 1.0, outside) * (1.0 - uHaze * 0.3);
  gl_FragColor = vec4(col, 1.0);
}
`;

/** The snow globe's glass around one level. */
export function globeGlass(ctx: Ctx): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniformsOf(ctx), uLevelInv: ctx.level.uLevelInv },
    vertexShader: ROOM_VERTEX,
    fragmentShader: GLOBE_FRAGMENT,
    side: THREE.DoubleSide,
    ...additive,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(GLASS_RADIUS, 128, 80), material);
  mesh.position.copy(GLASS_CENTRE);
  return finish(mesh, ctx, 2);
}

const PANE_FRAGMENT = /* glsl */ `
uniform sampler2D uFrost;
uniform float uAmbient, uLamps, uFire, uBreath, uDissolve, uHaze;
uniform vec2 uBreathAt;
varying vec3 vPos;
varying vec3 vEye;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec4 frost = texture(uFrost, vUv);
  vec3 V = normalize(vEye - vPos);
  float fres = pow(1.0 - abs(V.z), 4.0);
  vec3 light = vec3(0.09, 0.13, 0.27) * uAmbient + vec3(0.24, 0.15, 0.08) * uLamps + vec3(0.1, 0.04, 0.012) * uFire;
  vec3 col = frost.rgb * light * 1.9;
  float alpha = frost.a * 0.8 + fres * 0.08 + 0.012;
  // somebody outside is breathing on the glass
  vec2 d = (vPos.xy - uBreathAt) / vec2(0.17, 0.12);
  float cloud = exp(-dot(d, d) * (1.6 - uBreath * 0.6)) * uBreath * (0.65 + 0.7 * noise3(vec3(vPos.xy * 26.0, 0.0)));
  col = mix(col, light * 2.6, clamp(cloud, 0.0, 1.0));
  alpha = max(alpha, cloud * 0.55);
  alpha *= 1.0 - smoothstep(0.02, 0.3, uDissolve);
  gl_FragColor = vec4(mix(col, vec3(0.012, 0.018, 0.045), uHaze), alpha);
}
`;

/** Frosted panes: the arched window and the round one in the gable. */
export function panes(ctx: Ctx, anchors: Anchors, frost: THREE.Texture): THREE.Group {
  const w = anchors.window;
  const shape = new THREE.Shape();
  const cx = (w.x0 + w.x1) / 2;
  const half = (w.x1 - w.x0) / 2;
  shape.moveTo(w.x0, w.sill);
  shape.lineTo(w.x1, w.sill);
  shape.lineTo(w.x1, w.spring);
  for (let i = 1; i <= 40; i++) {
    const a = (Math.PI * i) / 40;
    shape.lineTo(cx + half * Math.cos(a), w.spring + w.rise * Math.sin(a));
  }
  shape.lineTo(w.x0, w.sill);
  const geometry = new THREE.ShapeGeometry(shape);
  const pos = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) - w.x0) / (w.x1 - w.x0), (pos.getY(i) - w.sill) / (w.spring + w.rise - w.sill));
  }
  const material = (breathAt: THREE.Vector2) =>
    new THREE.ShaderMaterial({
      uniforms: {
        ...uniformsOf(ctx),
        uLevelInv: ctx.level.uLevelInv,
        uFrost: { value: frost },
        uBreathAt: { value: breathAt },
      },
      vertexShader: ROOM_VERTEX,
      fragmentShader: PANE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

  const group = new THREE.Group();
  const arch = new THREE.Mesh(geometry, material(new THREE.Vector2(anchors.deerNose[0] - 0.02, anchors.deerNose[1] + 0.03)));
  arch.position.z = w.z - 0.012;
  group.add(finish(arch, ctx, 0));

  const o = anchors.oculus;
  const round = new THREE.Mesh(new THREE.CircleGeometry(o.r, 40), material(new THREE.Vector2(100, 100)));
  round.position.set(o.x, o.y, o.z - 0.01);
  group.add(finish(round, ctx, 0));
  return group;
}

// ─────────────────────────── under the snow, footprints ──────────────────────

const SKIRT_FRAGMENT = /* glsl */ `
uniform float uAmbient, uHaze;
varying vec3 vPos;
varying vec3 vEye;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  float n = noise3(vPos * 1.7) * 0.6 + noise3(vPos * 6.0) * 0.4;
  float depth = clamp((-vPos.y) / 3.6, 0.0, 1.0);
  vec3 snow = vec3(0.07, 0.11, 0.23);
  vec3 earth = vec3(0.012, 0.012, 0.022);
  vec3 col = mix(snow, earth, smoothstep(0.05, 0.75, depth + (n - 0.5) * 0.35));
  col *= (0.8 + 0.4 * n) * uAmbient;
  gl_FragColor = vec4(mix(col, vec3(0.012, 0.018, 0.045), uHaze), 1.0);
}
`;

/** The mound the snowy ground sits on, down to the globe's wooden base. */
export function skirt(ctx: Ctx): THREE.Mesh {
  const points: THREE.Vector2[] = [new THREE.Vector2(0.01, -3.78)];
  for (let i = 0; i <= 14; i++) {
    const y = -3.77 + (3.69 * i) / 14;
    const r = Math.sqrt(GLASS_RADIUS ** 2 - (y - GLASS_CENTRE.y) ** 2) - 0.04;
    points.push(new THREE.Vector2(Math.min(r, GROUND_RADIUS - 0.01), y));
  }
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniformsOf(ctx), uLevelInv: ctx.level.uLevelInv },
    vertexShader: ROOM_VERTEX,
    fragmentShader: SKIRT_FRAGMENT,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(points, 96), material);
  mesh.renderOrder = ctx.order;
  return mesh;
}

export function footprints(ctx: Ctx, anchors: Anchors): THREE.Mesh {
  const parts = anchors.footprints.map(([x, y, z, yaw]) => {
    const g = new THREE.CircleGeometry(1, 14);
    g.scale(0.05, 0.085, 1);
    g.rotateX(-Math.PI / 2);
    g.rotateY(yaw);
    g.translate(x, y + 0.004, z);
    return g;
  });
  const material = new THREE.MeshBasicMaterial({
    color: 0x0a1024,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(mergeGeometries(parts), material);
  mesh.renderOrder = 10 + ctx.order * 4;
  return mesh;
}
