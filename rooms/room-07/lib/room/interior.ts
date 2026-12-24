import * as THREE from "three";
import { BEAMS, NOISE, PERTURB, REFLECT, WATER } from "./glsl.ts";
import type { Assets } from "./load.ts";
import { uniforms } from "./shared.ts";

type RGB = [number, number, number];

type Look = {
  /** Tiling colour picture, or the one-off artwork. */
  map?: string;
  /** Tiling picture of slopes and roughness. */
  detail?: string;
  /** Repeats per metre. */
  tiles?: number;
  colour?: RGB;
  /** Scale and offset for the stored roughness. Without a picture only the offset counts. */
  rough?: [number, number];
  bump?: number;
  metal?: number;
  patina?: RGB;
  /** How far the patina has got, 0..1. */
  age?: number;
  /** Head-on reflectance of what is not metal. */
  shine?: number;
  sheen?: number;
  define?: string;
};

const brass: Look = { map: "tex/metal_c", detail: "tex/metal_n", tiles: 2.1, colour: [0.93, 0.66, 0.29], patina: [0.17, 0.1, 0.035], rough: [0.52, 0.06], bump: 0.35, metal: 1, age: 0.42, define: "METAL" };

/** Every material of the room by the name it has in the model. */
const LOOKS: Record<string, Look> = {
  oak: { map: "tex/oak_c", detail: "tex/oak_n", tiles: 1.75, colour: [1.12, 1.02, 0.94], rough: [0.8, 0.02], bump: 0.7, shine: 0.045 },
  mahogany: { map: "tex/mahogany_c", detail: "tex/mahogany_n", tiles: 1.6, colour: [1.05, 1, 1], rough: [0.75, 0.0], bump: 0.45, shine: 0.05 },
  paint_green: { map: "tex/paint_c", detail: "tex/paint_n", tiles: 0.9, colour: [0.21, 0.325, 0.262], rough: [0.8, 0.02], bump: 0.6, shine: 0.045 },
  paint_iron: { map: "tex/paint_c", detail: "tex/paint_n", tiles: 1.3, colour: [0.028, 0.062, 0.058], rough: [0.75, -0.02], bump: 0.8, shine: 0.05 },
  plaster: { map: "tex/paint_c", detail: "tex/paint_n", tiles: 0.6, colour: [0.6, 0.54, 0.43], rough: [0.4, 0.6], bump: 0.9, shine: 0.03 },
  brass,
  bronze: { ...brass, tiles: 1.3, colour: [0.52, 0.335, 0.16], patina: [0.055, 0.085, 0.068], rough: [0.6, 0.14], bump: 0.6, age: 0.9 },
  copper: { ...brass, tiles: 2.4, colour: [0.95, 0.5, 0.33], patina: [0.14, 0.055, 0.03], rough: [0.55, 0.07] },
  iron: { ...brass, tiles: 2.0, colour: [0.11, 0.108, 0.105], patina: [0.045, 0.026, 0.017], rough: [0.6, 0.24], bump: 0.7 },
  steel: { ...brass, colour: [0.62, 0.61, 0.6], patina: [0.1, 0.075, 0.055], rough: [0.5, 0.1] },
  stone: { map: "tex/rock_c", detail: "tex/rock_n", tiles: 0.9, colour: [1.15, 1.1, 1.05], rough: [0.7, 0.16], bump: 0.8, shine: 0.04 },
  frieze: { map: "tex/frieze", tiles: 1, rough: [0, 0.42], shine: 0.045, define: "LUMINOUS" },
  sky: { map: "tex/sky", tiles: 1, colour: [1.05, 1.08, 1.18], rough: [0, 0.62], shine: 0.035, define: "LUMINOUS" },
  linen: { map: "tex/linen_c", detail: "tex/linen_n", tiles: 5.5, colour: [0.79, 0.735, 0.64], rough: [0.2, 0.75], bump: 0.7, sheen: 0.25 },
  quilt: { map: "tex/quilt_c", detail: "tex/quilt_n", tiles: 1, colour: [1.02, 1, 0.98], rough: [0.2, 0.75], bump: 1.0, sheen: 0.22 },
  wool_navy: { map: "tex/wool_c", detail: "tex/wool_n", tiles: 4.5, colour: [0.035, 0.062, 0.125], rough: [0.1, 0.85], bump: 1.0, sheen: 0.7 },
  wool_mustard: { map: "tex/wool_c", detail: "tex/wool_n", tiles: 4.5, colour: [0.62, 0.345, 0.07], rough: [0.1, 0.85], bump: 1.0, sheen: 0.45 },
  leather: { map: "tex/leather_c", detail: "tex/leather_n", tiles: 2.3, colour: [0.2, 0.034, 0.024], rough: [0.72, -0.02], bump: 0.9, shine: 0.05 },
  leather_dark: { map: "tex/leather_c", detail: "tex/leather_n", tiles: 2.6, colour: [0.062, 0.034, 0.021], rough: [0.7, 0.05], bump: 0.7, shine: 0.045 },
  rug: { map: "tex/rug_c", detail: "tex/rug_n", tiles: 1, colour: [1.15, 1.12, 1.1], rough: [0.1, 0.86], bump: 1.0, sheen: 0.35 },
  paper: { map: "tex/paper_c", detail: "tex/paper_n", tiles: 3, rough: [0.2, 0.7], bump: 0.6 },
  printed: { map: "tex/printed", tiles: 1, rough: [0, 0.6] },
  books: { map: "tex/books", tiles: 1, colour: [1.1, 1.05, 1], rough: [0, 0.5], shine: 0.045 },
  porcelain: { colour: [0.8, 0.78, 0.71], rough: [0, 0.12], shine: 0.05 },
  wax: { colour: [0.86, 0.79, 0.62], rough: [0, 0.38], shine: 0.045, define: "WAX" },
  rope: { colour: [0.38, 0.27, 0.15], rough: [0, 0.9], detail: "tex/wool_n", tiles: 14, bump: 1.4 },
  red_button: { colour: [0.72, 0.012, 0.008], rough: [0, 0.16], shine: 0.055, define: "BUTTON" },
  ebony: { colour: [0.016, 0.014, 0.013], rough: [0, 0.24], shine: 0.05 },
  void: { colour: [0.003, 0.003, 0.004], rough: [0, 0.3], shine: 0.04 },
  glass_green: { colour: [0.012, 0.18, 0.075], rough: [0, 0.07], shine: 0.06, define: "SHADE" },
  opal: { colour: [0.9, 0.85, 0.7], rough: [0, 0.3], define: "OPAL" },
  ember: { colour: [0.02, 0.01, 0.006], rough: [0, 0.3], define: "EMBER" },
  shells: { colour: [0.74, 0.6, 0.49], rough: [0, 0.42], shine: 0.05 },
  nose: { colour: [0.42, 0.13, 0.1], rough: [0, 0.4], shine: 0.05 },
  log_leaves: { tiles: 1, rough: [0, 0.68], define: "PAGES" },
};

/** Where the small lamps are; filled in from the model. */
export type Sources = { desk: THREE.Vector3; bedside: THREE.Vector3; candle: THREE.Vector3; stove: THREE.Vector3 };

const VERTEX = /* glsl */ `
attribute vec2 light;
attribute vec4 tint;
varying vec3 vPos;
varying vec3 vNor;
varying vec2 vUv;
varying vec2 vLight;
varying vec4 vTint;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vPos = p.xyz;
  vNor = mat3(modelMatrix) * normal;
  vUv = uv;
  vLight = light;
  vTint = tint;
  gl_Position = projectionMatrix * viewMatrix * p;
}
`;

/** The part of the shader that turns a surface into light. Fur and glass use it as well. */
export const LIGHTING = /* glsl */ `
uniform sampler2D uLightA;
uniform sampler2D uLightB;
uniform sampler2D uLightC;
uniform vec3 uRangeA;
uniform vec3 uRangeB;
uniform float uRangeC;
uniform sampler2D uCookie;
uniform float uPattern;
uniform vec3 uBounce;
uniform vec3 uSea;
uniform vec3 uFire;
uniform vec3 uDesk;
uniform vec3 uBedside;
uniform vec3 uCandle;
uniform vec3 uAtDesk;
uniform vec3 uAtBedside;
uniform vec3 uAtCandle;
uniform vec3 uAtStove;
uniform float uOutside;

/** What the prisms throw on the walls. It turns with the lens. */
vec3 prisms(vec3 p) {
  vec3 q = p - LENS;
  float bearing = atan(-q.z, q.x) - uTurn;
  float height = atan(q.y, length(q.xz));
  vec3 c = textureLod(uCookie, vec2(bearing * 0.63661977, height * 0.31830989 + 0.5), 0.0).rgb;
  return mix(vec3(1.0), c * c * 9.0, uPattern);
}

/** How a bump changes the light from a known direction. */
float lean(vec3 at, vec3 p, vec3 flat_, vec3 n) {
  vec3 l = normalize(at - p);
  return clamp((dot(n, l) + 0.28) / (max(dot(flat_, l), 0.0) + 0.28), 0.0, 2.0);
}

float ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159265 * d * d); }

vec3 glint(vec3 l, float spread, vec3 v, vec3 n, vec3 f0, float rough) {
  vec3 h = normalize(l + v);
  float a = max(rough * rough, 0.0025), wide = clamp(a + spread, 0.0, 1.0);
  float nl = clamp(dot(n, l), 0.0, 1.0), nv = clamp(dot(n, v), 0.03, 1.0);
  float k = a * 0.5 + 0.02;
  float vis = 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  vec3 f = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(h, v), 0.0, 1.0), 5.0);
  return f * (ggx(clamp(dot(n, h), 0.0, 1.0), wide) * (a * a) / (wide * wide) * vis * nl);
}

struct Lit { vec3 diffuse; vec3 gloss; float open; };

Lit lightUp(vec3 p, vec3 v, vec3 flat_, vec3 n, vec2 at, vec3 f0, float rough) {
  vec3 ra = texture2D(uLightA, at).rgb, rb = texture2D(uLightB, at).rgb, rc = texture2D(uLightC, at).rgb;
  vec3 a = ra * ra * uRangeA, b = rb * rb * uRangeB, c = rc * rc * uRangeC;
  Lit o;
  vec3 lamp = prisms(p) * uLampTint * uLamp;
  vec3 out_ = normalize(vec3(p.x, 0.0, p.z) + 1e-4);
  o.diffuse = lamp * (a.r * lean(LENS, p, flat_, n))
    + c * uBounce * uLamp
    + a.g * uSea * (0.8 + 0.4 * dot(n, out_))
    + a.b * uFire * lean(uAtStove, p, flat_, n)
    + b.r * uDesk * lean(uAtDesk, p, flat_, n)
    + b.g * uBedside * lean(uAtBedside, p, flat_, n)
    + b.b * uCandle * lean(uAtCandle, p, flat_, n);
  // The lens is a tall bright barrel: take the point of it that the mirror ray passes closest.
  vec3 r = reflect(-v, n);
  vec3 l0 = vec3(0.0, 1.75, 0.0) - p, ld = vec3(0.0, 1.45, 0.0);
  float rl = dot(r, ld);
  float t = clamp((dot(r, l0) * rl - dot(l0, ld)) / max(dot(ld, ld) - rl * rl, 1e-3), 0.0, 1.0);
  vec3 q = l0 + ld * t;
  vec3 off = dot(q, r) * r - q;
  q += off * clamp(0.30 / max(length(off), 1e-4), 0.0, 1.0);
  vec3 toLens = LENS - p;
  float r2 = dot(toLens, toLens);
  float seen = clamp(a.r * r2 / (10.2 * max(dot(flat_, toLens) / sqrt(r2), 0.12)), 0.0, 1.0);
  o.gloss = lamp * glint(normalize(q), 0.30 / (2.0 * sqrt(r2)), v, n, f0, rough) * (seen * 32.0 / r2);
  #ifdef FINE
  vec3 lights[4] = vec3[4](uAtStove, uAtDesk, uAtBedside, uAtCandle);
  vec3 tones[4] = vec3[4](uFire * a.b, uDesk * b.r, uBedside * b.g, uCandle * b.b);
  float sizes[4] = float[4](0.10, 0.03, 0.02, 0.012);
  for (int i = 0; i < 4; i++) {
    vec3 w = lights[i] - p;
    float d = length(w);
    w /= d;
    o.gloss += tones[i] * glint(w, sizes[i] / (2.0 * d), v, n, f0, rough) * (3.14159 / max(dot(flat_, w), 0.18));
  }
  #endif
  o.open = clamp(rc.g * 2.4 + ra.g * 0.9, 0.0, 1.0);
  return o;
}

vec3 finish(vec3 colour, vec3 p) {
  if (uOutside > 0.5) return throughWater(colour, p);
  vec3 d = p - cameraPosition;
  float t = length(d);
  return colour + beamsAlong(cameraPosition, d / t, t, vec2(0.0, t));
}
`;

const FRAGMENT = /* glsl */ `
varying vec3 vPos;
varying vec3 vNor;
varying vec2 vUv;
varying vec2 vLight;
varying vec4 vTint;
uniform sampler2D uMap;
uniform sampler2D uDetail;
uniform float uTiles;
uniform vec3 uColour;
uniform vec3 uPatina;
uniform float uAge;
uniform vec2 uRough;
uniform float uBump;
uniform float uMetal;
uniform float uShine;
uniform float uSheen;
uniform float uPressed;
uniform float uFlameAt;
${NOISE}
${BEAMS}
${WATER}
${PERTURB}
${REFLECT}
${LIGHTING}

vec3 embers(vec2 p) {
  float t = uTime;
  vec2 q = p * vec2(16.0, 11.0);
  float body = fbm2(vec2(q.x * 0.8, q.y - t * 1.9) + fbm2(q * 0.7 - vec2(0.0, t * 1.1)) * 1.4);
  float rise = 1.0 - smoothstep(0.0, 1.0, p.y / 0.16);
  float heat = clamp(body * 1.25 * (0.45 + rise) + rise * 0.35 - 0.22, 0.0, 1.0);
  float coal = smoothstep(0.42, 0.75, fbm2(q * 1.9 + 3.0)) * smoothstep(0.35, 0.9, rise) * (0.7 + 0.3 * sin(t * 1.3 + q.x));
  heat = max(heat, coal * 0.75);
  return vec3(1.0, 0.27, 0.045) * heat * heat * 5.0 + vec3(1.0, 0.58, 0.16) * pow(heat, 6.0) * 6.5;
}

void main() {
  vec3 v = normalize(cameraPosition - vPos);
  vec3 flat_ = normalize(vNor);
  vec3 n = flat_;
  vec2 uv = vUv * uTiles;
  float rough = uRough.y;
  vec3 base = uColour * vTint.rgb;
  float metal = uMetal;
  #ifdef DETAIL
    vec3 d = texture2D(uDetail, uv).rgb;
    vec2 slope = (d.xy * 2.0 - 1.0);
    n = perturb(flat_, vPos, uv, slope / sqrt(max(1.0 - dot(slope, slope), 0.05)) * uBump);
    rough = clamp(d.b * uRough.x + uRough.y, 0.045, 1.0);
  #endif
  #ifdef METAL
    vec3 wear = texture2D(uMap, uv).rgb;
    float age = clamp(wear.g * uAge + wear.b * 0.4, 0.0, 1.0);
    base = mix(base, uPatina * vTint.rgb, age);
    metal = 1.0 - 0.75 * age;
  #elif defined(MAP)
    vec3 picture = texture2D(uMap, uv).rgb;
    base *= picture;
  #endif
  // Keeps thin bright edges from sparkling when they are smaller than a pixel.
  vec3 du = dFdx(n), dv = dFdy(n);
  rough = sqrt(sqrt(clamp(rough * rough * rough * rough + min(0.5 * (dot(du, du) + dot(dv, dv)), 0.18), 0.0, 1.0)));

  float nv = clamp(dot(n, v), 0.02, 1.0);
  vec3 f0 = mix(vec3(uShine), base, metal);
  Lit lit = lightUp(vPos, v, flat_, n, vLight, f0, rough);
  vec3 colour = base * (1.0 - metal) * lit.diffuse + lit.gloss;
  colour += room(vPos, reflect(-v, n), rough) * gloss(f0, rough, nv) * lit.open;
  #ifdef SHEEN
    colour += base * uSheen * pow(1.0 - nv, 3.0) * lit.diffuse * 1.6;
  #endif
  #ifdef LUMINOUS
    // Gold leaf over radium paint: it stores the lamp's light and gives it back in the dark.
    float leaf = smoothstep(0.02, 0.22, picture.r - picture.b * 0.55);
    float flick = 0.75 + 0.25 * sin(uTime * (0.6 + 1.7 * hash12(floor(vUv * 160.0))) + 40.0 * hash12(floor(vUv * 160.0) + 7.0));
    colour += vec3(0.16, 0.95, 0.60) * leaf * uGlow * flick * 0.115;
  #endif
  #ifdef EMBER
    colour += embers(vec2(vUv.x, vPos.y - 0.448)) * uFire.r;
  #endif
  #ifdef SHADE
    float under = smoothstep(0.25, -0.35, flat_.y);
    colour += uDesk * vec3(0.030, 0.30, 0.115) * (0.35 + 0.65 * nv) * (0.30 + 0.70 * under) * 1.5;
  #endif
  #ifdef OPAL
    colour += uDesk * vec3(1.0, 0.86, 0.60) * 3.4;
  #endif
  #ifdef WAX
    colour += uCandle * vec3(1.0, 0.50, 0.20) * 1.5 * exp(-max(uFlameAt - vPos.y, 0.0) * 34.0);
  #endif
  #ifdef BUTTON
    colour += vec3(0.9, 0.02, 0.01) * (0.05 + 0.03 * sin(uTime * 1.6) + uPressed * 1.6) * (0.4 + 0.6 * nv);
  #endif
  if (uOutside > 0.5) {
    // A century of sea on the shell: verdigris, silt and what little light there is.
    vec3 away = vec3(vPos.x, (vPos.y - 3.0) * 1.2, vPos.z);
    float shell = smoothstep(4.86, 4.98, max(length(vPos.xz), vPos.y * 1.15)) * smoothstep(0.0, 0.35, dot(flat_, normalize(away)));
    float patch_ = fbm3(vPos * 1.7);
    vec3 skin = mix(vec3(0.075, 0.20, 0.165), vec3(0.17, 0.15, 0.11), smoothstep(0.42, 0.66, patch_)) * (0.55 + 0.9 * noise3(vPos * 9.0));
    skin = mix(skin, vec3(0.19, 0.185, 0.165), smoothstep(0.75, 1.0, n.y + 0.4 * (patch_ - 0.5)) * 0.5);
    colour = mix(colour, skin * (lampUnderWater(vPos, n) * 0.8 + uMoon * (0.42 + 0.58 * n.y + 0.9 * pow(1.0 - nv, 3.0))) + colour * 0.35, shell);
  }
  gl_FragColor = vec4(finish(colour, vPos), 1.0);
}
`;

export class Interior {
  readonly group = new THREE.Group();
  readonly moving = new Map<string, THREE.Mesh>();
  readonly pressed = { value: 0 };
  readonly flameAt = { value: 0 };
  readonly outside = { value: 0 };
  readonly pages = { value: null as THREE.Texture | null };
  readonly sources: Sources;
  private readonly cache = new Map<string, THREE.ShaderMaterial>();

  constructor(
    private readonly assets: Assets,
    private readonly fine: boolean,
  ) {
    const at = (k: string) => new THREE.Vector3(...assets.plan.anchors[k]);
    this.sources = { desk: at("desk_lamp"), bedside: at("bedside_flame"), candle: at("candle"), stove: at("stove").setY(0.525) };
    for (const { part, geometry } of assets.parts) {
      if (part.material === "glass_clear" || part.name === "cat") continue;
      const mesh = new THREE.Mesh(geometry, this.material(part.material, part.atlas));
      mesh.name = part.name || part.material;
      mesh.frustumCulled = part.name !== "";
      if (part.place) {
        mesh.position.set(part.place[0], part.place[1], part.place[2]);
        mesh.quaternion.set(part.place[3], part.place[4], part.place[5], part.place[6]);
        // A moving piece may be made of several materials.
        const group = this.moving.get(part.name);
        if (group) {
          mesh.position.set(0, 0, 0);
          mesh.quaternion.identity();
          group.add(mesh);
          continue;
        }
        this.moving.set(part.name, mesh);
      } else {
        mesh.matrixAutoUpdate = false;
      }
      this.group.add(mesh);
    }
  }

  part(name: string): { geometry: THREE.BufferGeometry; atlas: number } {
    const found = this.assets.parts.find((p) => p.part.name === name || p.part.material === name);
    if (!found) throw new Error(`The model has no part called ${name}`);
    return { geometry: found.geometry, atlas: found.part.atlas };
  }

  /** The uniforms anything lit by the baked lamps needs. */
  lightUniforms(atlas: number) {
    const { light, texture } = this.assets;
    const map = (k: string) => ({ value: texture(`light_${atlas}${k}`) });
    return {
      uLightA: map("a"),
      uLightB: map("b"),
      uLightC: map("c"),
      uRangeA: { value: new THREE.Vector3(light.lamp, light.sea, light.fire) },
      uRangeB: { value: new THREE.Vector3(light.desk, light.bedside, light.candle) },
      uRangeC: { value: light.bounce },
      uAtDesk: { value: this.sources.desk },
      uAtBedside: { value: this.sources.bedside },
      uAtCandle: { value: this.sources.candle },
      uAtStove: { value: this.sources.stove },
      uOutside: this.outside,
    };
  }

  material(name: string, atlas: number): THREE.ShaderMaterial {
    const key = `${name}:${atlas}`;
    const known = this.cache.get(key);
    if (known) return known;
    const look = LOOKS[name];
    if (!look) throw new Error(`No look for material ${name}`);
    const { texture } = this.assets;
    const defines: Record<string, string> = {};
    if (look.define) defines[look.define] = "";
    if (look.map || look.define === "PAGES") defines.MAP = "";
    if (look.detail) defines.DETAIL = "";
    if (look.sheen) defines.SHEEN = "";
    if (this.fine) defines.FINE = "";
    const m = new THREE.ShaderMaterial({
      name: `room:${name}`,
      defines,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: uniforms({
        ...this.lightUniforms(atlas),
        uMap: look.define === "PAGES" ? this.pages : { value: look.map ? texture(look.map) : null },
        uDetail: { value: look.detail ? texture(look.detail) : null },
        uTiles: { value: look.tiles ?? 1 },
        uColour: { value: new THREE.Vector3(...(look.colour ?? [1, 1, 1])) },
        uPatina: { value: new THREE.Vector3(...(look.patina ?? [0, 0, 0])) },
        uAge: { value: look.age ?? 0.8 },
        uRough: { value: new THREE.Vector2(...(look.rough ?? [0, 0.6])) },
        uBump: { value: look.bump ?? 1 },
        uMetal: { value: look.metal ?? 0 },
        uShine: { value: look.shine ?? 0.035 },
        uSheen: { value: look.sheen ?? 0 },
        uPressed: this.pressed,
        uFlameAt: this.flameAt,
      }),
    });
    this.cache.set(key, m);
    return m;
  }
}
