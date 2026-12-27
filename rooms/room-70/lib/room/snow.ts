// The flakes of the snow globe (GlobeSnow) and the few that blow into the room (RoomSnow).
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { FLASH_GLSL } from "./flash.glsl";
import { flashUniforms, setFlashUniforms } from "./flashUniforms";
import { FLOW_GLSL, LiquidFlow } from "./fxFlowField";
import { approach, cloudNoiseTexture, type FxFrame, HASH_GLSL, PREMULTIPLIED, seededRandom, trackPixelScale } from "./fxShared";
import { BALCONY, DOOR, GLOBE, ROOM, type Quality } from "./layout";
import type { Flash } from "./types";

const MAX_KEEP_OUT = 6;

const COLUMNS = 256;

/**
 * Rows of the state textures; one texel is one flake. First the flakes around the balcony, then
 * those of the whole globe, then powder: finer snow that only leaves the ground in a storm.
 */
const FLAKE_ROWS: Record<Quality, { near: number; globe: number; powder: number }> = {
  low: { near: 12, globe: 28, powder: 60 },
  medium: { near: 28, globe: 60, powder: 200 },
  high: { near: 40, globe: 110, powder: 340 },
};
const VEIL_PUFFS: Record<Quality, number> = { low: 36, medium: 72, high: 120 };

/**
 * Around the balcony the snow has to be denser than in the rest of the globe to be felt.
 * These flakes live in a box that wraps around; they obey the same flow as all the others.
 */
const NEAR_BOX = { centre: new THREE.Vector3(0, 2.6, -11.6), half: new THREE.Vector3(12, 8, 7.7) };

// ---------------------------------------------------------------------------------------------
// Simulation

/**
 * State A: position, w = seconds in the air (> 0) or minus the seconds on the ground.
 * State B: velocity, w = tumbling angle.
 */
const SIMULATION_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uPosition;
uniform sampler2D uVelocity;
uniform float uDt;
uniform float uEnergy;
uniform float uCoarse;          // 1 if the textures only hold half floats
uniform float uStart;           // 1 in the very first step: make up the flakes
uniform uint uFrame;
uniform int uNearRows;
uniform int uPowderRow;         // first row of the powder
uniform vec3 uGravity;
uniform vec3 uNearCentre;
uniform vec3 uNearHalf;
uniform vec3 uBoxMin[${MAX_KEEP_OUT}];
uniform vec3 uBoxMax[${MAX_KEEP_OUT}];
uniform int uBoxCount;
layout(location = 0) out vec4 outPosition;
layout(location = 1) out vec4 outVelocity;
${HASH_GLSL}
${FLOW_GLSL}

vec3 somewhereInTheGlobe(vec4 rnd, float highest) {
  // Two of three flakes start in front of the hotel, where they are seen.
  float radius = sqrt(rnd.x) * GLOBE_RADIUS * 0.96;
  float angle = rnd.y * 6.2831853;
  vec2 xz = radius * vec2(cos(angle), sin(angle));
  if (xz.y > 5.0 && rnd.w < 0.6) xz.y = -xz.y;
  float top = sqrt(max(GLOBE_RADIUS * GLOBE_RADIUS - dot(xz, xz), 0.0)) * 0.985;
  float bottom = GROUND_Y - GLOBE_CENTRE.y;
  return GLOBE_CENTRE + vec3(xz.x, mix(bottom, top, mix(rnd.z, 1.0 - 0.06 * rnd.z, highest)), xz.y);
}

void leaveBoxes(inout vec3 p, inout vec3 v) {
  for (int i = 0; i < uBoxCount; i++) {
    vec3 fromMin = p - uBoxMin[i], fromMax = uBoxMax[i] - p;
    vec3 depth = min(fromMin, fromMax);
    if (min(depth.x, min(depth.y, depth.z)) <= 0.0) continue;
    // Out through the nearest wall, and the flake keeps gliding along it.
    vec3 axis = step(depth.xyz, depth.yzx) * step(depth.xyz, depth.zxy);
    vec3 side = axis * sign(fromMin - fromMax);
    p += side * (dot(depth, axis) + 0.02);
    v -= side * min(dot(v, side), 0.0);
  }
}

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  bool near = cell.y < uNearRows, powder = cell.y >= uPowderRow;
  vec4 seed = hash4(uint(cell.x), uint(cell.y), 7u);
  vec4 rnd = hash4(uint(cell.x), uint(cell.y), uFrame + 11u);
  vec4 A = texelFetch(uPosition, cell, 0);
  vec4 B = texelFetch(uVelocity, cell, 0);

  if (uStart > 0.5) {
    vec3 start = near ? uNearCentre + (rnd.xyz * 2.0 - 1.0) * uNearHalf : somewhereInTheGlobe(rnd, 0.0);
    bool resting = powder || (!near && seed.w > 0.45);
    if (resting) start.y = GROUND_Y;
    outPosition = vec4(start, resting ? -9.0 : 9.0);
    outVelocity = vec4(0.0, -0.5, 0.0, seed.x * 40.0);
    return;
  }

  vec3 p = A.xyz, v = B.xyz;
  float age = A.w;

  if (age <= 0.0) {
    // On the ground. The current picks flakes up, sheet by sheet; at rest they start again at the top.
    age -= uDt;
    v = vec3(0.0);
    vec3 current = liquidVelocity(p + vec3(0.0, 2.0, 0.0));
    float pull = length(current);
    if (pull > 1.6 + 3.5 * seed.y && rnd.x < 7.0 * uDt) {
      v = vec3(current.x, min(pull, 13.0) * (0.35 + 1.1 * rnd.y * rnd.y), current.z);
      p.y += 0.1;
      age = uDt;
    } else if (!powder && uEnergy < 0.06 && rnd.x < uDt / 70.0) {
      p = somewhereInTheGlobe(hash4(uint(cell.x), uint(cell.y), uFrame + 12u), 1.0);
      age = uDt;
    }
    outPosition = vec4(p, age);
    outVelocity = vec4(v, B.w);
    return;
  }

  age += uDt;
  float fallSpeed = powder ? mix(0.3, 0.6, seed.x) : mix(0.38, 0.95, seed.x * seed.x);
  float reaction = mix(0.07, 0.38, seed.z);     // seconds until a flake moves with the liquid
  vec3 goal = liquidVelocity(p) + uGravity * fallSpeed;
  // Chips do not fall straight, they glide from side to side.
  float glide = B.w * 0.55 + seed.w * 6.2831853;
  goal.xz += 0.22 * fallSpeed * vec2(cos(glide), sin(glide * 0.83));
  v += (goal - v) * (1.0 - exp(-uDt / reaction));
  v += (rnd.xyz - 0.5) * 2.2 * sqrt(uDt) * (0.4 + uEnergy);   // too small for the flow field, but it keeps flakes from gathering
  p += v * uDt;

  if (near) {
    vec3 q = (p - uNearCentre) / uNearHalf;
    if (any(greaterThan(abs(q), vec3(1.0)))) {
      // Leaves on one side, comes back on the other at any place; otherwise the flakes gather in columns.
      vec3 anywhere = hash4(uint(cell.x), uint(cell.y), uFrame + 13u).xyz * 2.0 - 1.0;
      p = uNearCentre + uNearHalf * mix(anywhere, -clamp(q, -1.0, 1.0), step(vec3(1.0), abs(q)));
    }
  } else {
    vec3 q = p - GLOBE_CENTRE;
    float r = length(q), limit = GLOBE_RADIUS - 0.25;
    if (r > limit) {
      q /= r;
      p = GLOBE_CENTRE + q * limit;
      v -= q * max(dot(v, q), 0.0);
    }
    if (p.y < GROUND_Y + 0.02) {
      p.y = GROUND_Y;
      age = -uDt;
    }
    leaveBoxes(p, v);
  }
  // Half floats are too coarse for slow flakes far away; rounding up and down by chance keeps the average right.
  p += uCoarse * (rnd.wxy - 0.5) * exp2(floor(log2(abs(p) + 1e-3)) - 10.0);
  float tumbling = (0.6 + 2.2 * seed.y) * (seed.w < 0.5 ? -1.0 : 1.0) * (1.0 + 0.45 * length(v));
  outPosition = vec4(p, age);
  outVelocity = vec4(v, B.w + min(abs(tumbling), 14.0) * sign(tumbling) * uDt);
}
`;

// ---------------------------------------------------------------------------------------------
// Drawing, shared by both kinds of snow

/**
 * A flake is a small chip that tumbles. Its projection, the blur of the lens and the way it
 * moves while the shutter is open are added up as 2D covariances; the result is an ellipse, which
 * is exactly as bright as the chip itself, just spread out.
 */
const FLAKE_VERTEX = /* glsl */ `
precision highp float;
precision highp int;
#ifdef FROM_TEXTURES
  uniform highp sampler2D uPosition;
  uniform highp sampler2D uVelocity;
  uniform int uNearRows;
  uniform vec3 uNearCentre;
  uniform vec3 uNearHalf;
  uniform float uAirborne;
  uniform int uFirstFlake;
#else
  attribute vec4 aPosition;   // w: opacity
  attribute vec4 aVelocity;   // w: tumbling angle
#endif
uniform float uPixelScale;
uniform float uShutter;       // seconds
uniform float uGlitter;
uniform float uScale;
uniform vec3 uAmbient;
uniform vec3 uVillageGlow;
uniform vec3 uRoomGlow;
uniform vec3 uLightDirection[3];
uniform vec3 uLightColor[3];
#ifdef POWDER
  // Powder is so small that points do; that saves three of four vertices.
  varying vec4 vEllipse;      // the two axes of the ellipse, inverted
#else
  varying vec2 vShape;
#endif
varying vec4 vColor;          // premultiplied
varying vec3 vOutline;        // softness, irregularity, phase
${HASH_GLSL}
${FLASH_GLSL}

vec3 turn(vec3 v, vec3 axis, float angle) {
  float c = cos(angle), s = sin(angle);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

void main() {
  float opacity = 1.0;
#ifdef FROM_TEXTURES
  #ifdef POWDER
    int flake = uFirstFlake + gl_VertexID;
  #else
    int flake = uFirstFlake + gl_InstanceID;
  #endif
  ivec2 cell = ivec2(flake % ${COLUMNS}, flake / ${COLUMNS});
  vec4 A = texelFetch(uPosition, cell, 0);
  vec4 B = texelFetch(uVelocity, cell, 0);
  vec4 seed = hash4(uint(cell.x), uint(cell.y), 7u);
  vec4 seed2 = hash4(uint(cell.x), uint(cell.y), 8u);
  if (cell.y < uNearRows) {
    vec3 toWall = 1.0 - abs(A.xyz - uNearCentre) / uNearHalf;
    opacity = smoothstep(0.0, 0.14, min(toWall.x, min(toWall.y, toWall.z)));
    opacity *= smoothstep(-0.12, 0.0, uAirborne - seed2.w);
  } else {
    opacity = A.w > 0.0 ? smoothstep(0.0, 0.4, A.w) : 1.0 + A.w * 1.2;   // rests, then belongs to the ground
  }
#else
  vec4 A = aPosition, B = aVelocity;
  vec4 seed = hash4(uint(gl_InstanceID), 3u, 7u);
  vec4 seed2 = hash4(uint(gl_InstanceID), 3u, 8u);
  opacity = A.w;
#endif

  vec3 viewPos = (viewMatrix * vec4(A.xyz, 1.0)).xyz;
  float dist = -viewPos.z;
  opacity *= smoothstep(0.35, 0.9, dist);
  if (opacity <= 0.003) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  bool gold = seed2.x < uGlitter;
#ifdef POWDER
  float radius = 0.5 * mix(0.02, 0.036, seed.x);
#else
  float radius = 0.5 * mix(0.028, 0.07, seed.x * seed.x) * (gold ? 0.8 : 1.0) * uScale;
#endif
  float px = uPixelScale / dist;

  // The chip and its normal
  vec3 axis = normalize(seed2.yzw - 0.5 + vec3(0.001));
  vec3 helper = normalize(cross(axis, axis.y < 0.7 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  float lean = 0.5 + 0.9 * seed.y;
  vec3 normal = turn(normalize(mix(axis, helper, lean)), axis, B.w);
  vec3 sideA = normalize(cross(normal, axis)), sideB = cross(normal, sideA);

  // Everything that spreads the flake on the screen, in square pixels
  vec2 a = (viewMatrix * vec4(sideA, 0.0)).xy * radius * px;
  vec2 b = (viewMatrix * vec4(sideB, 0.0)).xy * radius * px * mix(0.65, 1.0, seed.w);
  vec3 viewVelocity = (viewMatrix * vec4(B.xyz, 0.0)).xyz;
  vec2 streak = (viewVelocity.xy + viewPos.xy / dist * viewVelocity.z) * px * uShutter * 0.5;
  float blur = 0.62 + uPixelScale * 0.0062 * max(1.0 / dist - 1.0 / 14.0, 0.0);
  float xx = a.x * a.x + b.x * b.x, xy = a.x * a.y + b.x * b.y, yy = a.y * a.y + b.y * b.y;
  float ownArea = sqrt(max(xx * yy - xy * xy, 0.0)) + 0.12 * radius * radius * px * px;
  float ownSize = sqrt(ownArea);
  xx += streak.x * streak.x + blur * blur;
  yy += streak.y * streak.y + blur * blur;
  xy += streak.x * streak.y;
  float mean = 0.5 * (xx + yy), spread = sqrt(max(0.25 * (xx - yy) * (xx - yy) + xy * xy, 1e-8));
  float longAxis = sqrt(mean + spread), shortAxis = sqrt(max(mean - spread, 1e-4));
  vec2 along = abs(xy) > 1e-5 ? normalize(vec2(mean + spread - yy, xy)) : (xx >= yy ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  float cover = min(1.0, ownArea / (longAxis * shortAxis));

  // Light
  vec3 toEye = normalize(cameraPosition - A.xyz);
  vec3 light = uAmbient;
  float height = max(A.y + 9.0, 0.0);
  vec2 fromVillage = A.xz - vec2(0.0, -24.0);
  light += uVillageGlow * exp(-height / 5.0) * exp(-dot(fromVillage, fromVillage) / 420.0);
  vec3 fromDoor = A.xyz - vec3(0.0, 1.4, -3.7);
  light += uRoomGlow * clamp(1.0 - A.z - 3.7, 0.0, 1.0) / (1.0 + dot(fromDoor, fromDoor) * 0.16);
  light += flashLight(A.xyz, normal, 0.7) + flashLight(A.xyz, -normal, 0.7) * 0.6;
  vec3 glint = vec3(0.0);
  float polish = gold ? 90.0 : 26.0;
  for (int i = 0; i < 3; i++) {
    float facing = dot(normal, uLightDirection[i]);
    float towardsLight = max(-dot(toEye, uLightDirection[i]), 0.0);   // thin chips glow against the light
    light += uLightColor[i] * (0.35 + 0.65 * abs(facing)) * (0.7 + 2.0 * towardsLight * towardsLight * towardsLight);
    float mirror = abs(dot(normal, normalize(uLightDirection[i] + toEye)));
    glint += uLightColor[i] * pow(mirror, polish);
  }
  for (int i = 0; i < 4; i++) {
    vec3 toFlash = uFlashPos[i] - A.xyz;
    float d2 = dot(toFlash, toFlash);
    float mirror = abs(dot(normal, normalize(toFlash * inversesqrt(d2) + toEye)));
    glint += uFlashColor[i] * pow(mirror, polish) * 144.0 / (144.0 + d2) * 0.3;
  }
  vec3 color = gold ? vec3(0.95, 0.62, 0.22) * (light * 0.45 + glint * 34.0) : vec3(0.84, 0.86, 0.9) * light + glint * 1.6;

  float alpha = cover * opacity * (gold ? 0.9 : 0.8);
  vColor = vec4(color * alpha, alpha);
  vOutline = vec3(clamp(1.0 - 0.8 * ownSize / longAxis, 0.22, 1.0), 0.16 * smoothstep(2.5, 6.0, ownSize) * smoothstep(0.5, 0.9, ownSize / longAxis), seed.z * 6.28);

  // The ellipse is drawn 1.45 times as large, because its edge is soft.
  vec2 across = vec2(-along.y, along.x);
#ifdef POWDER
  gl_PointSize = min(2.9 * longAxis + 1.0, 64.0);
  vEllipse = vec4(along / longAxis, across / shortAxis) * gl_PointSize / 1.45;
  gl_Position = projectionMatrix * vec4(viewPos, 1.0);
#else
  vShape = position.xy;
  vec2 offset = (along * position.x * longAxis + across * position.y * shortAxis) * 1.45;
  gl_Position = projectionMatrix * vec4(viewPos + vec3(offset / px, 0.0), 1.0);
#endif
}
`;

const FLAKE_FRAGMENT = /* glsl */ `
#ifdef POWDER
  varying vec4 vEllipse;
#else
  varying vec2 vShape;
#endif
varying vec4 vColor;
varying vec3 vOutline;
void main() {
#ifdef POWDER
  vec2 place = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
  vec2 vShape = vec2(dot(place, vEllipse.xy), dot(place, vEllipse.zw));
#endif
  float r = length(vShape);
  if (vOutline.y > 0.0) {
    float angle = atan(vShape.y, vShape.x) + vOutline.z;
    r *= 1.0 + vOutline.y * (cos(angle * 3.0) * 0.6 + cos(angle * 5.0 + vOutline.z) * 0.6);
  }
  float edge = 1.0 - smoothstep(0.72 - 0.72 * vOutline.x, 0.72 + 0.28 * vOutline.x, r);
  gl_FragColor = vColor * edge;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** In a storm the finest snow is a veil. A few big soft puffs travel with some of the powder flakes. */
const VEIL_VERTEX = /* glsl */ `
precision highp float;
precision highp int;
uniform highp sampler2D uPosition;
uniform int uPowderRow;
uniform float uDensity;
uniform vec3 uAmbient;
uniform vec3 uVillageGlow;
uniform vec3 uLightDirection[3];
uniform vec3 uLightColor[3];
varying vec2 vShape;
varying vec2 vNoise;
varying vec4 vColor;
${HASH_GLSL}
${FLASH_GLSL}
void main() {
  ivec2 cell = ivec2(gl_InstanceID % ${COLUMNS}, uPowderRow + 1 + gl_InstanceID / ${COLUMNS});
  vec4 A = texelFetch(uPosition, cell, 0);
  vec4 seed = hash4(uint(gl_InstanceID), 5u, 9u);
  vec3 viewPos = (viewMatrix * vec4(A.xyz, 1.0)).xyz;
  float height = A.y + 9.0;
  float opacity = uDensity * smoothstep(0.1, 1.6, A.w) * smoothstep(0.3, 2.5, height) * smoothstep(5.0, 13.0, -viewPos.z) * mix(0.5, 1.0, seed.x);
  if (opacity < 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  vec3 viewDirection = normalize(A.xyz - cameraPosition);
  vec3 light = uAmbient;
  vec2 fromVillage = A.xz - vec2(0.0, -24.0);
  light += uVillageGlow * exp(-height / 6.0) * exp(-dot(fromVillage, fromVillage) / 420.0);
  for (int i = 0; i < 3; i++) {
    float towardsLight = max(dot(viewDirection, uLightDirection[i]), 0.0);
    light += uLightColor[i] * (0.45 + 1.8 * towardsLight * towardsLight * towardsLight);
  }
  light += flashLight(A.xyz, -viewDirection, 1.0);
  vColor = vec4(light * 0.8, 1.0) * opacity;

  float turn = seed.y * 6.2832 + (seed.z - 0.5) * A.w * 0.3;
  mat2 rotation = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  float size = mix(3.4, 6.4, seed.w) * (1.0 + 0.08 * min(A.w, 12.0));
  vShape = position.xy;
  vNoise = rotation * position.xy * 0.24 + seed.zw;
  gl_Position = projectionMatrix * vec4(viewPos + vec3(position.xy * size, 0.0), 1.0);
}
`;

const VEIL_FRAGMENT = /* glsl */ `
uniform sampler2D uNoise;
varying vec2 vShape;
varying vec2 vNoise;
varying vec4 vColor;
void main() {
  float r2 = dot(vShape, vShape);
  if (r2 > 1.0) discard;
  float wisps = smoothstep(0.32, 0.9, texture2D(uNoise, vNoise).r);
  gl_FragColor = vColor * wisps * (1.0 - r2) * (1.0 - r2);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Main lights outside: fire at +X, tree at -X, the big cold window behind the cat. */
function keyLights() {
  return {
    uLightDirection: {
      value: [new THREE.Vector3(0.93, 0.22, 0.28), new THREE.Vector3(-0.9, 0.36, -0.2), new THREE.Vector3(-0.1, 0.42, -0.9)].map((v) => v.normalize()),
    },
    uLightColor: { value: [new THREE.Color(0.3, 0.13, 0.042), new THREE.Color(0.05, 0.043, 0.036), new THREE.Color(0.05, 0.075, 0.14)] },
  };
}

function flakeGeometry(count: number): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = count;
  return geometry;
}

export interface SnowFrame extends FxFrame {
  flashes: readonly Flash[];
}

/**
 * All the snow of the globe. The simulation runs on the GPU: each step draws the next positions
 * and velocities into two textures, and the flakes are drawn straight from them.
 */
export class GlobeSnow {
  readonly object: THREE.Object3D = new THREE.Group();
  /** 0..1, energy that goes into the liquid now. Set it to 0 again and everything settles by itself. */
  stir = 0;
  /** Direction in which flakes fall in globe space. Its length is 1 at rest. */
  readonly gravity = new THREE.Vector3(0, -1, 0);
  /** Rotation of the globe that drags the liquid along, in rad/s. */
  spin = 0;
  /** 0..1, more gold among the white. */
  glitter = 0;
  /** Light that reaches the flakes from everywhere. */
  readonly ambient: THREE.Color;
  /** Lamps of the village, seen on the flakes low above it. */
  readonly villageGlow: THREE.Color;
  /** Light that falls out of the room onto the balcony. */
  readonly roomGlow: THREE.Color;

  private readonly flow = new LiquidFlow();
  private readonly states: THREE.WebGLRenderTarget[];
  private readonly simulation: THREE.RawShaderMaterial;
  private readonly simulationQuad: FullScreenQuad;
  private readonly flakes: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly powder: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly veil: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly flashUniforms = flashUniforms();
  /** The two state textures with the newest positions and velocities. */
  private readonly newest = { uPosition: { value: null as THREE.Texture | null }, uVelocity: { value: null as THREE.Texture | null } };
  private current = 0;
  private pendingTime = 0;
  private started = false;
  private airborne = 0.3;
  private veilDensity = 0;
  private frameNumber = 0;
  /** Seconds since the last storm; when it is long over, all powder lies on the ground and is not drawn. */
  private calmTime = Infinity;

  constructor(opts: { quality: Quality; keepOut: THREE.Box3[] }) {
    const { near, globe, powder } = FLAKE_ROWS[opts.quality];
    this.states = [0, 1].map(() => new THREE.WebGLRenderTarget(COLUMNS, near + globe + powder, {
      count: 2,
      type: THREE.FloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      generateMipmaps: false,
    }));

    const boxes = opts.keepOut.slice(0, MAX_KEEP_OUT);
    const boxCorner = (corner: "min" | "max") =>
      Array.from({ length: MAX_KEEP_OUT }, (_, i) => boxes[i]?.[corner].clone() ?? new THREE.Vector3());
    const groups = {
      uNearRows: { value: near },
      uPowderRow: { value: near + globe },
      uNearCentre: { value: NEAR_BOX.centre },
      uNearHalf: { value: NEAR_BOX.half },
    };

    this.simulation = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: "in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: SIMULATION_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        ...this.flow.uniforms,
        ...groups,
        uPosition: { value: null },
        uVelocity: { value: null },
        uDt: { value: 0 },
        uEnergy: { value: 0 },
        uCoarse: { value: 0 },
        uStart: { value: 1 },
        uFrame: { value: 0 },
        uGravity: { value: this.gravity },
        uBoxMin: { value: boxCorner("min") },
        uBoxMax: { value: boxCorner("max") },
        uBoxCount: { value: boxes.length },
      },
    });
    this.simulationQuad = new FullScreenQuad(this.simulation);

    const material = new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      defines: { FROM_TEXTURES: "" },
      vertexShader: FLAKE_VERTEX,
      fragmentShader: FLAKE_FRAGMENT,
      uniforms: {
        ...groups,
        ...this.flashUniforms,
        ...this.newest,
        ...keyLights(),
        uAirborne: { value: 0.3 },
        uFirstFlake: { value: 0 },
        uPixelScale: { value: 1 },
        uShutter: { value: 0.022 },
        uScale: { value: 1 },
        uGlitter: { value: 0 },
        uAmbient: { value: new THREE.Color(0.06, 0.074, 0.105) },
        uVillageGlow: { value: new THREE.Color(0.34, 0.17, 0.06) },
        uRoomGlow: { value: new THREE.Color(0.55, 0.32, 0.14) },
      },
    });
    this.ambient = material.uniforms.uAmbient.value;
    this.villageGlow = material.uniforms.uVillageGlow.value;
    this.roomGlow = material.uniforms.uRoomGlow.value;

    this.flakes = new THREE.Mesh(flakeGeometry(COLUMNS * (near + globe)), material);
    this.flakes.name = "snow flakes";
    this.flakes.frustumCulled = false;
    this.flakes.renderOrder = 20;
    trackPixelScale(this.flakes, material.uniforms.uPixelScale);

    const powderGeometry = new THREE.BufferGeometry();
    powderGeometry.setAttribute("position", new THREE.BufferAttribute(new Uint8Array(COLUMNS * powder), 1)); // only counts the points
    powderGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(GLOBE.x, GLOBE.y, GLOBE.z), GLOBE.radius);
    this.powder = new THREE.Points(powderGeometry, new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      defines: { FROM_TEXTURES: "", POWDER: "" },
      vertexShader: FLAKE_VERTEX,
      fragmentShader: FLAKE_FRAGMENT,
      uniforms: { ...material.uniforms, uFirstFlake: { value: COLUMNS * (near + globe) } },
    }));
    this.powder.name = "snow powder";
    this.powder.frustumCulled = false;
    this.powder.renderOrder = 20;
    trackPixelScale(this.powder, material.uniforms.uPixelScale);

    const { uAmbient, uVillageGlow, uLightDirection, uLightColor } = material.uniforms;
    this.veil = new THREE.Mesh(flakeGeometry(VEIL_PUFFS[opts.quality]), new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      vertexShader: VEIL_VERTEX,
      fragmentShader: VEIL_FRAGMENT,
      uniforms: {
        ...this.flashUniforms,
        ...this.newest,
        uPowderRow: groups.uPowderRow,
        uAmbient, uVillageGlow, uLightDirection, uLightColor,
        uDensity: { value: 0 },
        uNoise: { value: cloudNoiseTexture() },
      },
    }));
    this.veil.name = "snow veil";
    this.veil.frustumCulled = false;
    this.veil.renderOrder = 19;

    // Runs the simulation at the very start of a frame, in case nobody called simulate() before.
    const starter = new THREE.Mesh(new THREE.PlaneGeometry(1e-4, 1e-4), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    starter.name = "snow simulation";
    starter.frustumCulled = false;
    starter.renderOrder = -1000;
    starter.onBeforeRender = (renderer) => this.simulate(renderer);
    this.object.add(starter, this.veil, this.powder, this.flakes);
  }

  update(frame: SnowFrame) {
    const dt = Math.min(frame.dt, 0.1);
    this.flow.update(dt, THREE.MathUtils.clamp(this.stir, 0, 1), this.spin);
    const energy = this.flow.energy;
    // Around the balcony the air fills quickly and empties slowly.
    const goal = Math.max(0.3, Math.min(1, energy * 2.2));
    this.airborne = approach(this.airborne, goal, goal > this.airborne ? 2.8 : 0.06, dt);
    this.pendingTime = Math.min(this.pendingTime + dt, 0.2);
    this.calmTime = energy > 0.1 ? 0 : this.calmTime + dt;
    this.powder.visible = this.calmTime < 90;

    this.veilDensity = approach(this.veilDensity, Math.min(1, energy * 1.8), energy * 1.8 > this.veilDensity ? 3 : 0.25, dt);
    this.veil.material.uniforms.uDensity.value = 0.085 * this.veilDensity;
    this.veil.visible = this.veilDensity > 0.02;

    const uniforms = this.flakes.material.uniforms;
    uniforms.uAirborne.value = this.airborne;
    uniforms.uGlitter.value = 0.035 + 0.3 * this.glitter;
    this.simulation.uniforms.uEnergy.value = energy;
    setFlashUniforms(this.flashUniforms, frame.flashes);
  }

  /**
   * Moves the flakes by the time collected in update(). Call it before rendering the scene if you
   * can; otherwise it runs by itself when the scene is drawn.
   */
  simulate(renderer: THREE.WebGLRenderer) {
    if (this.pendingTime <= 0 && this.started) return;
    if (!this.started && !renderer.extensions.has("EXT_color_buffer_float")) {
      for (const state of this.states) for (const texture of state.textures) texture.type = THREE.HalfFloatType;
      this.simulation.uniforms.uCoarse.value = 1;
    }
    const target = renderer.getRenderTarget();
    const cubeFace = renderer.getActiveCubeFace();
    const mipLevel = renderer.getActiveMipmapLevel();
    const autoClear = renderer.autoClear;
    const xrEnabled = renderer.xr.enabled;
    renderer.autoClear = false;
    renderer.xr.enabled = false;
    if (!this.started) this.step(renderer, 0);
    this.started = true;
    const steps = Math.max(1, Math.ceil(this.pendingTime / 0.034));
    for (let i = 0; i < steps; i++) this.step(renderer, this.pendingTime / steps);
    this.pendingTime = 0;
    renderer.setRenderTarget(target, cubeFace, mipLevel);
    renderer.autoClear = autoClear;
    renderer.xr.enabled = xrEnabled;

    [this.newest.uPosition.value, this.newest.uVelocity.value] = this.states[this.current].textures;
  }

  dispose() {
    this.states.forEach((state) => state.dispose());
    this.simulation.dispose();
    this.simulationQuad.dispose();
    this.flow.dispose();
    this.object.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
  }

  private step(renderer: THREE.WebGLRenderer, dt: number) {
    const from = this.states[this.current];
    const to = this.states[1 - this.current];
    const uniforms = this.simulation.uniforms;
    uniforms.uPosition.value = from.textures[0];
    uniforms.uVelocity.value = from.textures[1];
    uniforms.uStart.value = this.started ? 0 : 1;
    uniforms.uDt.value = dt;
    uniforms.uFrame.value = this.frameNumber = (this.frameNumber + 1) % 0x40000000;
    renderer.setRenderTarget(to);
    this.simulationQuad.render(renderer);
    this.current = 1 - this.current;
  }
}

// ---------------------------------------------------------------------------------------------
// Snow in the room

const ROOM_FLAKES: Record<Quality, number> = { low: 160, medium: 320, high: 520 };

/** The open balcony door, and the part of the room that the snow reaches. */
export const DOOR_EMITTER = new THREE.Box3(
  new THREE.Vector3(DOOR.minX + 0.1, 0.3, BALCONY.maxZ - 0.5),
  new THREE.Vector3(DOOR.maxX - 0.1, DOOR.maxY - 0.1, ROOM.minZ),
);
export const ROOM_BOUNDS = new THREE.Box3(new THREE.Vector3(ROOM.minX, 0, BALCONY.maxZ - 0.6), new THREE.Vector3(ROOM.maxX, ROOM.height, ROOM.maxZ));

/** Flakes that blow through the open balcony door and melt in the warm room. */
export class RoomSnow {
  readonly object: THREE.Object3D;
  /** 0..1, how much snow comes in now. */
  amount = 0;
  /** Lamp light in the room (white paper is about 1). */
  readonly light: THREE.Color;

  private readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly position: THREE.InstancedBufferAttribute;
  private readonly velocity: THREE.InstancedBufferAttribute;
  /** Seconds that each flake has left; 0 = not in the air. */
  private readonly life: Float32Array;
  private readonly random = seededRandom(1212);
  private readonly emitter: THREE.Box3;
  private readonly bounds: THREE.Box3;
  private readonly count: number;
  private next = 0;
  private backlog = 0;

  constructor(opts: { quality: Quality; emitter?: THREE.Box3; bounds?: THREE.Box3 }) {
    this.count = ROOM_FLAKES[opts.quality];
    this.emitter = opts.emitter ?? DOOR_EMITTER;
    this.bounds = opts.bounds ?? ROOM_BOUNDS;
    this.life = new Float32Array(this.count);
    this.position = new THREE.InstancedBufferAttribute(new Float32Array(this.count * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.velocity = new THREE.InstancedBufferAttribute(new Float32Array(this.count * 4), 4).setUsage(THREE.DynamicDrawUsage);

    const geometry = flakeGeometry(this.count);
    geometry.setAttribute("aPosition", this.position);
    geometry.setAttribute("aVelocity", this.velocity);
    const material = new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      vertexShader: FLAKE_VERTEX,
      fragmentShader: FLAKE_FRAGMENT,
      uniforms: {
        ...flashUniforms(),
        uLightDirection: { value: [new THREE.Vector3(0.4, 0.9, 0.2).normalize(), new THREE.Vector3(-0.6, 0.5, 0.6).normalize(), new THREE.Vector3(0, 0.3, -1).normalize()] },
        uLightColor: { value: [new THREE.Color(0.3, 0.22, 0.14), new THREE.Color(0.2, 0.13, 0.07), new THREE.Color(0.03, 0.04, 0.07)] },
        uPixelScale: { value: 1 },
        uShutter: { value: 0.022 },
        uScale: { value: 0.6 },
        uGlitter: { value: 0.05 },
        uAmbient: { value: new THREE.Color(0.5, 0.42, 0.33) },
        uVillageGlow: { value: new THREE.Color(0, 0, 0) },
        uRoomGlow: { value: new THREE.Color(0, 0, 0) },
      },
    });
    this.light = material.uniforms.uAmbient.value;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = "snow in the room";
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 21;
    trackPixelScale(this.mesh, material.uniforms.uPixelScale);
    this.object = this.mesh;
  }

  update(frame: FxFrame) {
    const dt = Math.min(frame.dt, 0.05);
    this.backlog = Math.min(this.backlog + this.amount * this.count * 0.42 * dt, 40);
    for (; this.backlog >= 1; this.backlog--) this.emit();

    const { array: p } = this.position;
    const { array: v } = this.velocity;
    let flying = false;
    for (let i = 0, k = 0; i < this.count; i++, k += 4) {
      if (this.life[i] <= 0) continue;
      flying = true;
      this.life[i] -= dt;
      // The draught comes in low and fast, spreads and curls, and dies within a few metres.
      const inside = Math.max(0, p[k + 2] - ROOM.minZ);
      const draught = (0.4 + 3.4 * this.amount) * Math.exp(-inside / 2.6);
      const curl = p[k + 1] * 2.1 + frame.time * 1.3 + i * 0.013;
      const goalX = draught * (0.55 * Math.sin(curl + p[k + 2] * 1.7) + 0.28 * p[k] * inside * 0.5) + 0.1 * Math.sin(v[k + 3]);
      const goalY = -0.42 + draught * 0.42 * Math.sin(p[k] * 2.3 - frame.time * 1.9 + p[k + 2] * 1.3) + 0.12 * inside * draught * 0.4;
      const goalZ = draught * (0.85 + 0.35 * Math.sin(curl * 0.7));
      const follow = 1 - Math.exp(-dt * 4);
      v[k] += (goalX - v[k]) * follow;
      v[k + 1] += (goalY - v[k + 1]) * follow;
      v[k + 2] += (goalZ - v[k + 2]) * follow;
      v[k + 3] += dt * (1.5 + (i % 7) * 0.5 + 1.5 * Math.hypot(v[k], v[k + 1], v[k + 2]));
      p[k] += v[k] * dt;
      p[k + 1] += v[k + 1] * dt;
      p[k + 2] += v[k + 2] * dt;

      const floor = p[k + 2] > ROOM.minZ ? this.bounds.min.y : this.bounds.min.y + BALCONY.floorY;
      if (p[k + 1] < floor + 0.008) {
        p[k + 1] = floor + 0.008;
        v[k] = v[k + 1] = v[k + 2] = 0;
        this.life[i] = Math.min(this.life[i], 1.4); // melts on the carpet
      }
      const outside = p[k] < this.bounds.min.x || p[k] > this.bounds.max.x || p[k + 2] > this.bounds.max.z || p[k + 1] > this.bounds.max.y;
      if (outside) this.life[i] = 0;
      p[k + 3] = THREE.MathUtils.clamp(this.life[i] / 1.4, 0, 1);
    }
    this.mesh.visible = flying;
    if (flying) this.position.needsUpdate = this.velocity.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private emit() {
    const i = this.next;
    this.next = (this.next + 1) % this.count;
    if (this.life[i] > 0) return;
    const { min, max } = this.emitter;
    const { random } = this;
    this.life[i] = 2.6 + random() * 3.6;
    this.position.setXYZW(i, min.x + random() * (max.x - min.x), min.y + random() * (max.y - min.y), min.z + random() * (max.z - min.z), 0);
    this.velocity.setXYZW(i, (random() - 0.5) * 1.2, (random() - 0.4) * 0.8, 1.5 + 2.5 * random(), random() * 40);
  }
}
