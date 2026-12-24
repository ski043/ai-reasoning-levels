import * as THREE from "three";
import { COMMON, OUTSIDE, REFLECT } from "./glsl";
import type { Uniforms } from "./light";

type Look = {
  colour?: string;
  rough?: number;
  metal?: number;
  image?: string;
  tile?: [number, number];
  normal?: string;
  bump?: number;
  /** green: roughness, blue: metal */
  gloss?: string;
  sheen?: number;
  tinted?: boolean;
  emitMask?: string;
};

/** The same names and sizes as in blender/materials.py. */
export const LOOKS: Record<string, Look> = {
  floor: { rough: 0.36, image: "floor_c", tile: [2.04, 2.04], normal: "floor_n", bump: 0.7, gloss: "floor_r" },
  walnut: { rough: 0.42, image: "walnut_c", tile: [1.7, 0.85], normal: "walnut_n", bump: 0.6 },
  wallpaper: { rough: 0.7, image: "wallpaper_c", tile: [0.74, 0.74], gloss: "wallpaper_r" },
  vault: { rough: 0.65, image: "vault_c", tile: [1.75, 1.75], gloss: "vault_r", emitMask: "vault_e" },
  rug: { rough: 0.95, image: "rug_c", tile: [1.92, 3.2], normal: "rug_n", sheen: 0.4 },
  blanket: { rough: 0.95, image: "blanket_c", tile: [1.12, 1.12], normal: "blanket_n", bump: 1.2, sheen: 0.5 },
  blanket_small: { rough: 0.95, image: "blanket_c", tile: [0.62, 0.62], normal: "blanket_n", bump: 1.2, sheen: 0.5 },
  stocking: { rough: 0.95, image: "stocking_c", tile: [0.36, 0.48], normal: "stocking_n", bump: 1.2, sheen: 0.5 },
  delft: { rough: 0.16, image: "delft_c", tile: [0.528, 0.528], normal: "delft_n" },
  wrap_fish: { rough: 0.42, image: "wrap_fish_c", tile: [0.3, 0.3] },
  wrap_stripe: { rough: 0.42, image: "wrap_stripe_c", tile: [0.24, 0.24] },
  wrap_snow: { rough: 0.42, image: "wrap_snow_c", tile: [0.4, 0.4] },
  brass: { colour: "#c8923f", rough: 0.27, metal: 1, gloss: "smudge_r", tile: [0.5, 0.5] },
  copper: { colour: "#b8683c", rough: 0.3, metal: 1, gloss: "smudge_r", tile: [0.5, 0.5] },
  gold: { colour: "#d9a94a", rough: 0.32, metal: 1 },
  gilt: { colour: "#e8bd63", rough: 0.36, metal: 0.35 },
  iron: { colour: "#1c4a4c", rough: 0.45 },
  iron_dark: { colour: "#25282b", rough: 0.45, metal: 0.6 },
  black: { colour: "#0b0c0d", rough: 0.42 },
  velvet_red: { colour: "#7d1016", rough: 0.85, normal: "velvet_n", tile: [0.4, 0.4], sheen: 1.6 },
  velvet_green: { colour: "#12402f", rough: 0.85, normal: "velvet_n", tile: [0.4, 0.4], sheen: 1.8 },
  linen: { colour: "#ece4d3", rough: 0.9, normal: "linen_n", tile: [0.16, 0.16], sheen: 0.2 },
  canvas: { colour: "#b39a6c", rough: 0.9, normal: "linen_n", tile: [0.12, 0.12] },
  leather: { colour: "#5b2413", rough: 0.46, normal: "leather_n", tile: [0.18, 0.18] },
  enamel: { colour: "#f0ece0", rough: 0.16 },
  plain: { rough: 0.5, tinted: true },
  cloth: { rough: 0.92, tinted: true, normal: "linen_n", tile: [0.14, 0.14], sheen: 0.3 },
  cloth_soft: { rough: 1, tinted: true, sheen: 1.1 },
  ribbon: { colour: "#a9141c", rough: 0.36, sheen: 1.2 },
  fur: { colour: "#f3efe6", rough: 1, sheen: 0.9 },
  shell_tint: { rough: 0.2, tinted: true },
  pearl: { colour: "#f4e8da", rough: 0.18 },
  ember: { colour: "#2a0d05", rough: 0.9 },
  print_sign: { rough: 0.2 },
  print_button: { rough: 0.2 },
  print_switch: { rough: 0.3 },
  print_gauge: { rough: 0.3 },
  print_dial: { rough: 0.3 },
  print_board: { rough: 0.32 },
  print_map: { rough: 0.45 },
  print_letter: { rough: 0.8 },
  print_ledger: { rough: 0.8 },
};

export type Extra = {
  lit: "map" | "vertex";
  map?: THREE.Texture;
  emitMap?: THREE.Texture;
  emit?: { value: THREE.Vector3 };
  /** drawn many times, each with its own place, light and tint */
  copies?: boolean;
  sway?: boolean;
  /** part of the chandelier, which moves when it is awake */
  jelly?: boolean;
  /** never gets wet */
  dry?: boolean;
};

const VERTEX = /* glsl */ `
${COMMON}
#ifdef MAP_LIGHT
attribute vec2 uv1;
varying vec2 vUv1;
#else
attribute vec4 light;
attribute vec2 light2;
varying vec4 vLight;
varying vec2 vLight2;
#endif
#ifdef TINTED
attribute vec3 tint;
varying vec3 vTint;
#endif
varying vec3 vPos;
varying vec3 vNormal;
varying vec2 vUv;
uniform float uSway;

void main() {
  vec4 p = vec4(position, 1.);
  vec3 n = normal;
  #ifdef JELLY
  p.xyz = jelly(position);
  #endif
  #ifdef USE_INSTANCING
  p = instanceMatrix * p;
  n = mat3(instanceMatrix) * n;
  #endif
  p = modelMatrix * p;
  n = mat3(modelMatrix) * n;
  #ifdef SWAY
  // things that hang in the tree move with it when the current gets hold of it
  vec2 q = p.xz - vec2(2.15, -2.38);
  float hold = smoothstep(1.25, .85, length(q)) * smoothstep(.35, 2.6, p.y) * uSway;
  p.x += hold * .055 * sin(uTime * .9 + p.y * 1.7) + hold * .02 * sin(uTime * 2.1 + p.z * 5.);
  p.z += hold * .045 * cos(uTime * .7 + p.y * 1.3);
  #endif
  vPos = p.xyz;
  vNormal = n;
  vUv = uv;
  #ifdef MAP_LIGHT
  vUv1 = uv1;
  #else
  vLight = light;
  vLight2 = light2;
  #endif
  #ifdef TINTED
  vTint = tint;
  #endif
  gl_Position = projectionMatrix * viewMatrix * p;
}
`;

const FRAGMENT = /* glsl */ `
${COMMON}
${REFLECT}
varying vec3 vPos;
varying vec3 vNormal;
varying vec2 vUv;
uniform vec3 uColour;
uniform float uRough;
uniform float uMetal;
uniform float uBump;
uniform float uSheen;
uniform vec2 uTile;
uniform float uLightScale;
uniform float uStars;
#ifdef MAP_LIGHT
uniform sampler2D uLampMap;
uniform sampler2D uGlowMap;
varying vec2 vUv1;
#else
varying vec4 vLight;
varying vec2 vLight2;
#endif
#ifdef TINTED
varying vec3 vTint;
#endif
#ifdef IMAGE
uniform sampler2D uImage;
#endif
#ifdef NORMAL_IMAGE
uniform sampler2D uNormalImage;
#endif
#ifdef GLOSS_IMAGE
uniform sampler2D uGlossImage;
#endif
#ifdef EMIT_MASK
uniform sampler2D uEmitMask;
#endif
#ifdef EMIT
uniform vec3 uEmit;
#endif
#ifdef EMIT_IMAGE
uniform sampler2D uEmitImage;
#endif

#ifdef SHINE
/** Highlights of the nine big lamps. Alpha is the light they would give if nothing stood in the way. */
vec4 lampShine(vec3 p, vec3 n, vec3 V, float rough, vec3 F0) {
  float a = rough * rough, k = (rough + 1.) * (rough + 1.) / 8., nv = max(dot(n, V), .03), open = 0.;
  vec3 sum = vec3(0.);
  for (int i = 0; i < 9; i++) {
    vec4 L = i < 8 ? vec4(i < 4 ? -2.83 : 2.83, 1.86, 2.7 - 1.8 * float(i % 4), 3.02) : vec4(0., 3.12, -.2, 11.14);
    vec3 d = L.xyz - p;
    float r2 = dot(d, d) + .01, r = sqrt(r2);
    vec3 l = d / r;
    float nl = dot(n, l);
    if (nl <= 0.) continue;
    float e = nl * L.w / r2;
    open += e;
    float w = min(a + (i < 8 ? .037 : .10) / r, 1.);
    vec3 h = normalize(l + V);
    float nh = dot(n, h), q = nh * nh * (w * w - 1.) + 1.;
    float D = w * w / (PI * q * q), G = .25 / ((nl * (1. - k) + k) * (nv * (1. - k) + k));
    sum += (F0 + (1. - F0) * power(1. - max(dot(l, h), 0.), 5.)) * (D * G * e);
  }
  return vec4(sum * vec3(1., .645, .352), open / PI);
}
#endif

void main() {
  #ifdef SMUDGE
  vec2 uv = vPos.xz * 1.9 + vPos.y * vec2(1.3, 2.1);
  #else
  vec2 uv = vUv / uTile;
  #endif
  vec3 albedo = uColour;
  float rough = uRough, metal = uMetal;
  #ifdef IMAGE
  albedo *= texture2D(uImage, uv).rgb;
  #endif
  #ifdef TINTED
  albedo *= vTint * vTint;
  #endif
  #ifdef GLOSS_IMAGE
  vec3 gloss = texture2D(uGlossImage, uv).rgb;
  #ifdef SMUDGE
  rough = clamp(rough + (gloss.g - .5) * .30, .06, 1.);
  #else
  rough = gloss.g;
  metal = max(metal, gloss.b);
  #endif
  #endif

  vec3 view = cameraPosition - vPos;
  vec3 V = normalize(view);
  vec3 g = normalize(vNormal);
  #ifdef DOUBLE_SIDED
  if (dot(g, V) < 0.) g = -g;
  #endif
  vec3 n = g;
  #ifdef NORMAL_IMAGE
  {
    vec3 q0 = dFdx(vPos), q1 = dFdy(vPos);
    vec2 s0 = dFdx(uv), s1 = dFdy(uv);
    vec3 a = cross(q1, g), b = cross(g, q0);
    vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
    float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
    vec3 m = texture2D(uNormalImage, uv).xyz * 2. - 1.;
    n = normalize(T * (m.x * k * uBump) + B * (m.y * k * uBump) + g * m.z);
  }
  #endif

  // ---- the light that was worked out beforehand
  #ifdef MAP_LIGHT
  vec3 a = texture2D(uLampMap, vUv1).rgb, b = texture2D(uGlowMap, vUv1).rgb;
  #else
  vec3 a = vLight.rgb, b = vec3(vLight.a, vLight2);
  #endif
  a *= a; b *= b;
  vec3 light = (a * uLamps + b.r * uTree + b.g * uSea + b.b * uFire) * uLightScale;
  // let bumps catch a little of it: most lamps hang above eye level near the middle of the room
  #ifdef NORMAL_IMAGE
  vec3 up = normalize(vec3(vPos.x * .55, 2.75, vPos.z * .75) - vPos);
  light *= clamp((1. + 1.1 * dot(n, up)) / (1. + 1.1 * dot(g, up) + .001), .35, 1.9);
  #endif

  // ---- water
  float under = 0.;
  if (uLevel > 0.) {
    float deep = uLevel + wave(vPos.xz) - vPos.y;
    under = smoothstep(-.004, .012, deep);
    float line = exp(-deep * deep / 1.96e-4);
    deep = max(deep, 0.);
    light = mix(light, light * exp(-deep * uAbsorb * .7) + uDeep * .55, under);
    light += under * caustic(vPos) * (uSea * .16 + uDeep * 1.7) * (.35 + .65 * max(g.y, 0.)) * exp(-deep * .22);
    light *= 1. + line * .8;
  }
  #ifndef DRY
  float wet = 1. - smoothstep(uWet - .06, uWet, vPos.y);
  rough = mix(rough, rough * .45, wet);
  albedo *= mix(1., .72, wet * (1. - metal));
  #endif

  light += movers(vPos, n);

  // ---- shine
  float nv = clamp(dot(n, V), .02, 1.);
  vec3 F0 = mix(vec3(.04), albedo, metal);
  vec3 r = normalize(mix(reflect(-V, n), n, power(rough, 4.)));
  vec2 ab = splitSum(rough, nv);
  float seen = clamp(luma(light) / (luma(uLamps) * .11 + luma(uTree) * .02 + luma(uSea) * .02 + .012), .0, 1.);
  float open = mix(.30, 1., seen) * clamp(1. + dot(r, g), .0, 1.);
  vec3 shine = reflection(vPos, r, rough) * (F0 * ab.x + ab.y) * open;
  #ifdef SHINE
  {
    vec4 s = lampShine(vPos, n, V, rough, F0);
    // the light map knows which lamps are hidden from here
    float lit = clamp(luma(a) * uLightScale / (s.a * .52 + .004), 0., 1.);
    shine += s.rgb * uLamps * lit * mix(1., exp(-max(uLevel - vPos.y, 0.) * .5), step(0., uLevel));
  }
  #endif
  vec3 c = albedo * (1. - metal) * light + shine;
  c += uSheen * power(1. - nv, 3.) * light * (albedo * .8 + .05);

  #ifdef JELLY
  // the ribs shine like everything else on her
  c += uAlive * mix(vec3(.10, .55, 1.), vec3(1., .30, .62), .5 + .5 * sin(vPos.y * 7. - uTime * 1.3)) * 1.1;
  #endif
  #ifdef EMIT
  c += uEmit;
  #endif
  #ifdef EMIT_IMAGE
  c += texture2D(uEmitImage, uv).rgb;
  #endif
  #ifdef EMIT_MASK
  {
    vec2 cell = floor(uv * 6.);
    float twinkle = .75 + .25 * sin(uTime * (.6 + hash(cell)) + hash(cell + 3.) * 6.28);
    c += texture2D(uEmitMask, uv).r * vec3(.30, .95, .62) * uStars * twinkle;
  }
  #endif
  gl_FragColor = vec4(throughWater(c, vPos), 1.);
}
`;

export class Surfaces {
  private cache = new Map<string, THREE.ShaderMaterial>();
  constructor(
    private U: Uniforms,
    private texture: (name: string, colour?: boolean) => THREE.Texture,
  ) {}

  /** The material called `name`, lit from the light map or per vertex. */
  get(name: string, extra: Extra): THREE.ShaderMaterial {
    const key = name + extra.lit + (extra.copies ? "+" : "") + (extra.sway ? "~" : "") + (extra.jelly ? "j" : "") + (extra.dry ? "d" : "") + (extra.map?.uuid ?? "") + (extra.emit ? "!" : "");
    const known = this.cache.get(key);
    if (known) return known;
    const look = LOOKS[name] ?? {};
    const defines: Record<string, string> = {};
    const uniforms: Record<string, THREE.IUniform> = {
      ...this.U,
      uColour: { value: new THREE.Color(look.colour ?? "#ffffff") },
      uRough: { value: look.rough ?? 0.5 },
      uMetal: { value: look.metal ?? 0 },
      uBump: { value: look.bump ?? 1 },
      uSheen: { value: look.sheen ?? 0 },
      uTile: { value: new THREE.Vector2(...(look.tile ?? [1, 1])) },
    };
    if (extra.lit === "map") defines.MAP_LIGHT = "";
    if (look.tinted) defines.TINTED = "";
    if ((look.rough ?? 0.5) < 0.6) defines.SHINE = "";
    if (extra.sway) defines.SWAY = "";
    if (extra.jelly) defines.JELLY = "";
    if (extra.dry) defines.DRY = "";
    if (look.sheen || name === "linen") defines.DOUBLE_SIDED = "";
    const image = extra.map ?? (look.image ? this.texture(look.image, true) : null);
    if (image) {
      defines.IMAGE = "";
      uniforms.uImage = { value: image };
    }
    if (look.normal) {
      defines.NORMAL_IMAGE = "";
      uniforms.uNormalImage = { value: this.texture(look.normal) };
    }
    if (look.gloss) {
      defines.GLOSS_IMAGE = "";
      if (look.gloss === "smudge_r") defines.SMUDGE = "";
      uniforms.uGlossImage = { value: this.texture(look.gloss) };
    }
    if (look.emitMask) {
      defines.EMIT_MASK = "";
      uniforms.uEmitMask = { value: this.texture(look.emitMask) };
    }
    if (extra.emit) {
      defines.EMIT = "";
      uniforms.uEmit = extra.emit;
    }
    if (extra.emitMap) {
      defines.EMIT_IMAGE = "";
      uniforms.uEmitImage = { value: extra.emitMap };
    }
    const m = new THREE.ShaderMaterial({ name, defines, uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT });
    this.cache.set(key, m);
    return m;
  }
}

// ------------------------------------------------------------------ outside

/** Painted things on the sea floor. */
export function seaMaterial(U: Uniforms, options: { baked?: boolean; copies?: boolean; vertex?: string; head?: string; wet?: boolean; uniforms?: Record<string, THREE.IUniform>; indoors?: { value: number }; self?: { value: number }; paint?: string } = {}) {
  return new THREE.ShaderMaterial({
    name: "sea",
    defines: { ...(options.baked ? { BAKED: "" } : {}), ...(options.wet ? { WET: "" } : {}) },
    uniforms: { ...U, uIndoors: options.indoors ?? { value: 0 }, uSelf: options.self ?? { value: 0 }, ...options.uniforms },
    vertexShader: /* glsl */ `
${COMMON}
attribute vec3 tint;
#ifdef BAKED
attribute vec4 light;
varying vec2 vBaked;
#endif
varying vec3 vTint;
varying vec3 vPos;
varying vec3 vLocal;
varying vec3 vNormal;
${options.head ?? ""}
void main() {
  vec3 p = position, n = normal;
  vLocal = position;
  vTint = tint * tint;
  ${options.vertex ?? ""}
  vec4 w = vec4(p, 1.);
  #ifdef USE_INSTANCING
  w = instanceMatrix * w;
  n = mat3(instanceMatrix) * n;
  #endif
  w = modelMatrix * w;
  vPos = w.xyz;
  vNormal = mat3(modelMatrix) * n;
  #ifdef BAKED
  vBaked = light.xy;
  #endif
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${OUTSIDE}
${REFLECT}
uniform float uSeaScale;
uniform float uIndoors;
uniform float uSelf;            // light of its own
#ifdef BAKED
varying vec2 vBaked;
#endif
varying vec3 vTint;
varying vec3 vPos;
varying vec3 vLocal;
varying vec3 vNormal;
void main() {
  vec3 V = normalize(cameraPosition - vPos);
  vec3 n = normalize(vNormal);
  vec3 skin = vTint;
  ${options.paint ?? ""}
  #ifndef BAKED
  if (dot(n, V) < 0.) n = -n;
  #endif
  vec3 moon = normalize(uMoonAt - vPos);
  float ml = max(dot(n, moon) * .7 + .3, 0.);
  #ifdef BAKED
  vec2 b = vBaked * vBaked * uSeaScale;
  float ripple = .72 + .75 * caustic(vPos * .55);
  vec3 light = b.x * uMoonColour * .34 * ripple + b.y * uVillageColour * 1.35;
  #else
  vec3 light = uMoonColour * (ml * ml * .30 + .05 + .06 * n.y) * (.8 + .5 * caustic(vPos * .8));
  #endif
  light += paneLight(vPos, n);
  if (uIndoors > 0.) light += uIndoors * (uLamps * .22 + uTree * .035 + uSea * .05 + uDeep * .8 * (1. + caustic(vPos)));
  light += movers(vPos, n);
  vec3 c = skin * (light + uSelf);
  float rim = power(1. - max(dot(n, V), 0.), 3.);
  c += rim * uMoonColour * .05 * (.3 + .7 * max(moon.y, 0.)) * (.4 + luma(vTint));
  #ifdef BAKED
  // snow glitters
  float white = smoothstep(.55, .8, min(vTint.r, vTint.b));
  vec3 cell = floor(vPos * 34.);
  float glint = step(.9972, hash3(cell)) * power(max(sin(dot(V, vec3(41., 23., 37.)) + hash3(cell + 7.) * 40.), 0.), 12.);
  c += white * glint * light * 9.;
  #endif
  #ifdef WET
  vec3 r = reflect(-V, n);
  float f = .04 + .96 * power(1. - max(dot(n, V), 0.), 5.);
  c += f * (uPane * .25 + uMoonColour * .10) + power(max(dot(r, normalize(vec3(-.35, .55, 1.))), 0.), 90.) * (uPane * 1.4 + uTree * .5 + uMoonColour * .5);
  #endif
  c = vPos.z < -3.62 ? seaFog(c, vPos) : c;
  gl_FragColor = vec4(throughWater(c, vPos), 1.);
}`,
  });
}

/** Lit windows, lamps, lures: things that shine by themselves. */
export function glowMaterial(U: Uniforms, level: THREE.IUniform, options: { vertex?: string; head?: string; uniforms?: Record<string, THREE.IUniform>; flicker?: number } = {}) {
  return new THREE.ShaderMaterial({
    name: "glow",
    uniforms: { ...U, uGlow: level, uFlicker: { value: options.flicker ?? 0 }, ...options.uniforms },
    vertexShader: /* glsl */ `
${COMMON}
attribute vec3 tint;
varying vec3 vTint;
varying vec3 vPos;
uniform float uFlicker;
${options.head ?? ""}
void main() {
  vec3 p = position, n = normal;
  vTint = tint * tint;
  ${options.vertex ?? ""}
  vec4 w = vec4(p, 1.);
  #ifdef USE_INSTANCING
  w = instanceMatrix * w;
  #endif
  w = modelMatrix * w;
  vPos = w.xyz;
  float id = hash(floor(w.xz * .5));
  vTint *= 1. - uFlicker * (.5 + .5 * sin(uTime * (3. + id * 5.) + id * 40.)) * (.5 + .5 * sin(uTime * (7.3 + id * 3.)));
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${OUTSIDE}
varying vec3 vTint;
varying vec3 vPos;
uniform float uGlow;
void main() {
  vec3 c = vTint * uGlow;
  c = vPos.z < -3.62 ? seaFog(c, vPos) : c;
  gl_FragColor = vec4(throughWater(c, vPos), 1.);
}`,
  });
}
