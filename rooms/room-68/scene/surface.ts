import * as THREE from "three";
import { NOISE, shared } from "./shared";

/**
 * One shader for everything solid.
 *
 * Still objects carry light maps made in Blender: the electric light in one,
 * and three separate night lights in the channels of the other. Mixing them
 * here is what lets the switch, the fire and every firework relight the room
 * with real shadows and bounced light. Moving objects use the same lights
 * without the maps.
 */
export interface SurfaceOptions {
  tint?: [number, number, number];
  colour?: THREE.Texture;
  detail?: THREE.Texture;
  /** Size of one texture tile in metres. */
  tile?: number;
  turn?: number;
  bump?: number;
  rough?: number;
  metal?: number;
  sheen?: [number, number, number];
  glow?: [number, number, number];
  /** Light that stays on when the switch is off. */
  glowAlways?: number;
  sparkle?: number;
  lamps?: THREE.Texture;
  night?: THREE.Texture;
  peakLamps?: number[];
  peakNight?: number[];
  mirror?: { value: THREE.Texture | null };
  /** Reads the picture once across the surface instead of tiling it. */
  picture?: boolean;
  /** A picture on a round plate. */
  disc?: boolean;
  round?: { x: number; z: number; r: number };
  /** How milky glass is. Its `metal` says how much it mirrors head-on. */
  glass?: number;
  doubleSided?: boolean;
  /** Extra vertex code that may change `position` and `normal` in room space. */
  move?: { uniforms?: Record<string, THREE.IUniform>; head?: string; body: string };
}

const VERTEX = /* glsl */ `
  attribute vec2 uv1;
  uniform float uStory, uNow;
  varying vec2 vUv;
  varying vec2 vLight;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  #include <common>
  MOVE_HEAD
  void main() {
    vUv = uv;
    vLight = uv1;
    vec3 p = position;
    vec3 n = normal;
    #ifdef USE_INSTANCING
      mat4 place = modelMatrix * instanceMatrix;
    #else
      mat4 place = modelMatrix;
    #endif
    MOVE_LOCAL
    vec4 w = place * vec4(p, 1.);
    vec3 nw = mat3(place) * n;
    MOVE_BODY
    vWorld = w.xyz;
    vNormalW = normalize(nw);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uTint, uSheen, uGlow, uPeakLamps, uPeakNight;
  uniform float uTile, uTurn, uBump, uRough, uMetal, uLamp, uSparkle, uGlass, uGlowAlways, uNow, uStory, uPolish;
  uniform vec3 uLeft, uRight, uFire, uRound;
  uniform sampler2D tColour, tDetail, tLamps, tNight, tMirror;
  uniform samplerCube tRoom, tNightAir;
  uniform vec2 uView;
  varying vec2 vUv;
  varying vec2 vLight;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  ${NOISE}

  const vec3 LEFT = vec3(-.337, .492, -.803);
  const vec3 RIGHT = vec3(.406, .419, -.812);
  const vec3 LAMP = vec3(0., 4.55, -.4);
  const vec3 HEARTH = vec3(-4.6, .4, 0.);

  bool outdoors() { return vWorld.z < -4.95; }

  // The room is a box, so bend reflections as if they came from its walls.
  vec3 around(vec3 r, float lod) {
    if (outdoors()) return textureLod(tNightAir, r, lod).rgb;
    vec3 inv = 1. / (r + sign(r) * 1e-5);
    vec3 far = max((vec3(5., 5.6, 4.5) - vWorld) * inv, (vec3(-5., 0., -4.5) - vWorld) * inv);
    float d = max(min(min(far.x, far.y), far.z), 0.);
    vec3 q = vWorld + r * d - vec3(0., 2., 0.);
    return textureLod(tRoom, q, lod).rgb;
  }

  float shine(vec3 n, vec3 v, vec3 l, float rough) {
    vec3 h = normalize(v + l);
    float a = max(rough * rough, .004), nh = max(dot(n, h), 0.), d = nh * nh * (a * a - 1.) + 1.;
    return a * a / (PI * d * d) * max(dot(n, l), 0.) * .25;
  }

  void main() {
    vec2 uv = vUv;
    #ifdef DISC
      if (length(vUv - .5) > .497) discard;
    #endif
    #ifdef ROUND
      uv = (vWorld.xz - uRound.xy) / (2. * uRound.z) * vec2(1., -1.) + .5;
    #elif !defined(PICTURE)
      float c = cos(uTurn), s = sin(uTurn);
      uv = mat2(c, s, -s, c) * vUv / uTile;
    #endif

    vec3 albedo = uTint;
    #ifdef COLOUR
      albedo *= texture2D(tColour, uv).rgb;
    #endif
    vec3 flatN = normalize(vNormalW);
    vec3 v = normalize(cameraPosition - vWorld);
    #ifdef TWO_SIDED
      if (dot(flatN, v) < 0.) flatN = -flatN;
    #endif
    vec3 n = flatN;
    float rough = uRough, metal = uMetal;
    #ifdef DETAIL
      vec3 d = texture2D(tDetail, uv).xyz;
      rough = clamp(d.z * uRough, .04, 1.);
      #ifdef GILDED
        float gold = 1. - smoothstep(.34, .50, d.z);
        metal = max(metal, gold);
      #endif
      vec2 slope = (d.xy * 2. - 1.) * uBump;
      vec3 dx = dFdx(vWorld), dy = dFdy(vWorld);
      vec2 ux = dFdx(uv), uy = dFdy(uv);
      vec3 px = cross(dy, flatN), py = cross(flatN, dx);
      vec3 t = px * ux.x + py * uy.x, b = px * ux.y + py * uy.y;
      float k = inversesqrt(max(max(dot(t, t), dot(b, b)), 1e-12));
      n = normalize(flatN + (t * slope.x + b * slope.y) * k);
    #endif

    float nv = clamp(dot(n, v), 0.001, 1.);
    vec3 toLamp = LAMP - vWorld;
    float lampFar = dot(toLamp, toLamp);
    toLamp /= sqrt(lampFar);
    vec3 lampWarm = vec3(1., .62, .33) * uLamp;
    vec3 light;
    float open = 1.;

    #ifdef LIGHT_MAP
      vec3 lamps = texture2D(tLamps, vLight).rgb; lamps *= lamps * uPeakLamps;
      vec3 night = texture2D(tNight, vLight).rgb; night *= night * uPeakNight;
      // The maps know how much light arrives, not from where. Lean on the relief.
      float byLamp = 1. + 1.1 * (dot(n, toLamp) - dot(flatN, toLamp));
      float byLeft = 1. + 1.6 * (dot(n, LEFT) - dot(flatN, LEFT));
      float byRight = 1. + 1.6 * (dot(n, RIGHT) - dot(flatN, RIGHT));
      light = lamps * uLamp * byLamp + uLeft * night.r * byLeft + uRight * night.g * byRight + uFire * night.b;
      open = smoothstep(0., .10, lamps.r + lamps.g) * .75 + .25;
      if (outdoors()) open = smoothstep(0., .35, night.r + night.g);
    #else
      light = around(n, 6.) * .9;
      if (outdoors()) {
        light += uLeft * max(dot(n, LEFT), 0.) * .8 + uRight * max(dot(n, RIGHT), 0.) * .8 + lampWarm * max(n.z, 0.) * .06;
      } else {
        light += lampWarm * (max(dot(n, toLamp), 0.) * .8 + .2) * 2.4 / (2. + lampFar);
        float near = smoothstep(5.5, -4.5, vWorld.z) * .5 + .12;
        light += (uLeft * max(dot(n, LEFT), 0.) + uRight * max(dot(n, RIGHT), 0.)) * near;
        vec3 toFire = HEARTH - vWorld; float ff = dot(toFire, toFire);
        light += uFire * max(dot(n, toFire) / sqrt(ff), 0.) * 1.1 / (.6 + ff);
      }
    #endif

    vec3 f0 = mix(vec3(.045), albedo, metal);
    vec3 f = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - nv, 5.);
    vec3 r = reflect(-v, n);
    vec3 mirrored = around(r, rough * 6.5);
    #ifdef MIRROR
      // The floor has a true mirror image underneath it.
      vec2 screen = gl_FragCoord.xy / uView;
      float gloss = .8 + rough * 4.2;
      vec3 image = textureLod(tMirror, screen + n.xz * vec2(.05, .03), gloss).rgb;
      mirrored = mix(mirrored, image, uPolish);
      f = f * 1.9 + .035;
    #endif
    vec3 colour = albedo * (1. - metal) * light + mirrored * f * open;
    float hot = shine(n, v, toLamp, max(rough, .12));
    vec3 glint = lampWarm * hot * 5. / (3. + lampFar);
    glint += (uLeft * shine(n, v, LEFT, max(rough, .16)) + uRight * shine(n, v, RIGHT, max(rough, .16))) * (outdoors() ? 1. : .35);
    colour += glint * f0 * open * (metal > .5 ? 1. : 4.);
    #ifdef SHEEN
      colour += uSheen * light * pow(1. - nv, 2.6);
    #endif
    #ifdef SPARKLE
      vec2 grain = floor(vWorld.xz * 260.);
      float g = hash21(grain);
      float wink = pow(max(dot(normalize(vec3(hash21(grain + 3.1) - .5, .55, hash21(grain + 7.7) - .5)), normalize(v + (g > .5 ? LEFT : RIGHT))), 0.), 220.);
      colour += (uLeft + uRight) * wink * uSparkle * step(.72, g);
    #endif
    #ifdef GLOW
      #ifdef PICTURE
        vec3 core = albedo;
      #else
        float core = .55 + .45 * nv;
      #endif
      colour += uGlow * core * max(uLamp, uGlowAlways);
    #endif

    #ifdef GLASS
      float edge = pow(1. - nv, 2.5);
      gl_FragColor = vec4(mirrored * (uMetal + (.9 - uMetal) * edge) + glint * 6. + uTint * light * uGlass * .6, uGlass + (.45 - uGlass) * edge);
    #else
      gl_FragColor = vec4(colour, 1.);
    #endif
  }
`;

const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
blank.needsUpdate = true;

export function surface(o: SurfaceOptions): THREE.ShaderMaterial {
  const defines: Record<string, string> = {};
  if (o.colour) defines.COLOUR = "";
  if (o.detail) defines.DETAIL = "";
  if (o.lamps) defines.LIGHT_MAP = "";
  if (o.mirror) defines.MIRROR = "";
  if (o.sheen) defines.SHEEN = "";
  if (o.glow) defines.GLOW = "";
  if (o.sparkle) defines.SPARKLE = "";
  if (o.picture) defines.PICTURE = "";
  if (o.disc) defines.DISC = "";
  if (o.round) defines.ROUND = "";
  if (o.glass !== undefined) defines.GLASS = "";
  if (o.doubleSided || o.glass !== undefined) defines.TWO_SIDED = "";
  if (o.metal === -1) defines.GILDED = "";
  const material = new THREE.ShaderMaterial({
    defines,
    uniforms: {
      ...shared,
      uTint: { value: new THREE.Color(...(o.tint ?? [1, 1, 1])) },
      uSheen: { value: new THREE.Color(...(o.sheen ?? [0, 0, 0])) },
      uGlow: { value: new THREE.Color(...(o.glow ?? [0, 0, 0])) },
      uGlowAlways: { value: o.glowAlways ?? 0 },
      uTile: { value: o.tile ?? 1 },
      uTurn: { value: o.turn ?? 0 },
      uBump: { value: o.bump ?? 1 },
      uRough: { value: o.rough ?? (o.detail ? 1 : 0.8) },
      uMetal: { value: Math.max(o.metal ?? 0, 0) },
      uSparkle: { value: o.sparkle ?? 0 },
      uGlass: { value: o.glass ?? 0 },
      uRound: { value: new THREE.Vector3(o.round?.x ?? 0, o.round?.z ?? 0, o.round?.r ?? 1) },
      uPeakLamps: { value: new THREE.Vector3(...(o.peakLamps ?? [1, 1, 1])) },
      uPeakNight: { value: new THREE.Vector3(...(o.peakNight ?? [1, 1, 1])) },
      tColour: { value: o.colour ?? blank },
      tDetail: { value: o.detail ?? blank },
      tLamps: { value: o.lamps ?? blank },
      tNight: { value: o.night ?? blank },
      tMirror: o.mirror ?? { value: blank },
      ...o.move?.uniforms,
    },
    vertexShader: VERTEX.replace("MOVE_HEAD", o.move?.head ?? "")
      .replace("MOVE_BODY", o.move?.body ?? "")
      .replace("MOVE_LOCAL", ""),
    fragmentShader: `#define PI 3.14159265\n${FRAGMENT}`,
    side: o.doubleSided || o.glass !== undefined ? THREE.DoubleSide : THREE.FrontSide,
  });
  if (o.glass !== undefined) {
    material.transparent = true;
    material.depthWrite = false;
    material.blending = THREE.CustomBlending;
    material.blendSrc = THREE.OneFactor;
    material.blendDst = THREE.OneMinusSrcAlphaFactor;
  }
  return material;
}
