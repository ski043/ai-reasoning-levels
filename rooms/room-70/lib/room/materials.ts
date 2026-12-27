import * as THREE from "three";
import { ROOM } from "./layout";

/**
 * Looks of the suite. Diffuse light comes from baked lightmaps (three groups: lamps, night, fire),
 * reflections from two captured environments: one inside the room, one outside.
 */

/** Shared by all suite materials, so the light is changed in one place. */
export function suiteLight() {
  return {
    uLamps: { value: 1 },
    uNight: { value: 1 },
    uFire: { value: 1 },
    /** Light of fireworks that falls in through the windows. */
    uFlash: { value: new THREE.Color(0, 0, 0) },
    uEnvIn: { value: null as THREE.CubeTexture | null },
    uEnvOut: { value: null as THREE.CubeTexture | null },
    uEnvInGain: { value: 1 },
    uEnvOutGain: { value: 1 },
    uTime: { value: 0 },
    /** 0..1 how strongly curtains and garlands move. */
    uWind: { value: 0 },
  };
}
export type SuiteLight = ReturnType<typeof suiteLight>;

export interface Lightmaps {
  lamps: THREE.Texture;
  night: THREE.Texture;
  fire: THREE.Texture;
  /** Factors that undo the normalisation of the files. */
  scale: THREE.Vector3;
}

interface Look {
  color?: THREE.ColorRepresentation;
  /** Texture names without extension. */
  map?: string;
  normal?: string;
  rough?: string;
  metal?: string;
  /** Metres per texture tile. */
  tile?: number;
  roughness?: number;
  metalness?: number;
  normalScale?: number;
  /** Soft bright edge of velvet and wool, linear colour. */
  sheen?: [number, number, number];
  /** Multiplies the reflections. */
  gloss?: number;
  doubleSided?: boolean;
  wind?: "curtain" | "garland";
}

/** Not quite a perfect metal: hand-rubbed brass also scatters some of the light that falls on it. */
const BRASS: Look = { color: "#dcae62", rough: "metal_r", tile: 0.5, roughness: 1, metalness: 0.78 };

const LOOKS: Record<string, Look> = {
  parquet: { map: "parquet", normal: "parquet_n", rough: "parquet_r", tile: 1.08, color: "#eee2d6", normalScale: 1.0 },
  walnut: { map: "walnut", normal: "walnut_n", rough: "walnut_r", tile: 1, gloss: 0.9 },
  walnut_wall: { map: "walnut", normal: "walnut_n", rough: "walnut_r", tile: 1.25, color: "#d9c8bd", gloss: 0.8 },
  wallpaper: { map: "wallpaper", normal: "wallpaper_n", rough: "wallpaper_r", metal: "wallpaper_m", tile: 0.64, metalness: 0.75 },
  rug: { map: "rug", normal: "weave_n", tile: 1, roughness: 1, gloss: 0.15, sheen: [0.05, 0.04, 0.035] },
  cornice: { color: "#e6dcc3", normal: "paint_n", map: "paint", tile: 1.2, roughness: 0.65, gloss: 0.6 },
  ceiling: { color: "#e9e0ca", normal: "paint_n", map: "paint", tile: 1.2, roughness: 0.85, gloss: 0.4 },
  ivory: { color: "#e6dcc6", normal: "paint_n", map: "paint", tile: 1.2, roughness: 0.32, normalScale: 0.8 },
  stone: { color: "#a89c88", normal: "snow_n", map: "paint", tile: 0.8, roughness: 0.85, normalScale: 0.5 },
  stucco: { color: "#d8c8a4", normal: "snow_n", map: "paint", tile: 1.1, roughness: 0.9, normalScale: 0.35 },
  shutter: { color: "#1f4a3c", normal: "paint_n", tile: 0.6, roughness: 0.45 },
  snow: { color: "#eef3fa", normal: "snow_n", map: "snow", tile: 0.7, roughness: 0.8, normalScale: 1.1, sheen: [0.06, 0.07, 0.09] },
  brass: BRASS,
  brass_dark: { ...BRASS, color: "#8a6a38" },
  brass_paint: { ...BRASS, color: "#b98f50", metalness: 0.9 },
  brass_horn: { ...BRASS, color: "#e0b064", doubleSided: true },
  gold_leaf: { ...BRASS, color: "#d8ab5c" },
  gold_frame: { ...BRASS, color: "#c2934a", metalness: 0.85 },
  gold_paper: { color: "#cfa552", roughness: 0.38, metalness: 0.65, normal: "leather_n", tile: 0.25, normalScale: 0.5, doubleSided: true, wind: "garland" },
  gold_cord: { color: "#b88d48", roughness: 0.6, metalness: 0.25, normal: "weave_n", tile: 0.05, wind: "garland" },
  // a little blue: in this warm room white metal would look like copper
  silver: { color: "#bccbdc", rough: "metal_r", tile: 0.4, roughness: 0.38, metalness: 0.8, gloss: 1.7 },
  iron: { color: "#1b1c1f", roughness: 0.42, metalness: 0.55, normal: "leather_n", tile: 0.3, normalScale: 0.4 },
  velvet_red: { color: "#7a1b2b", map: "velvet", normal: "velvet_n", tile: 0.8, roughness: 0.95, gloss: 0.12, sheen: [0.3, 0.05, 0.08], doubleSided: true, wind: "curtain" },
  velvet_green: { color: "#1d5140", map: "velvet", normal: "velvet_n", tile: 0.6, roughness: 0.95, gloss: 0.12, sheen: [0.06, 0.2, 0.15], doubleSided: true },
  linen: { color: "#ece5d6", map: "weave", normal: "weave_n", tile: 0.13, roughness: 0.95, gloss: 0.3, normalScale: 0.6 },
  duvet: { color: "#f1eadb", map: "weave", normal: "weave_n", tile: 0.09, roughness: 0.8, gloss: 0.45, normalScale: 0.35, sheen: [0.05, 0.045, 0.04] },
  wool: { color: "#2b6049", map: "weave", normal: "weave_n", tile: 0.42, roughness: 1, gloss: 0.1, normalScale: 1.6, sheen: [0.05, 0.12, 0.09], doubleSided: true },
  wool_cream: { color: "#e6dabf", normal: "weave_n", tile: 0.1, roughness: 1, gloss: 0.15, doubleSided: true },
  leather_red: { color: "#6b2025", map: "leather", normal: "leather_n", tile: 0.22, roughness: 0.42 },
  leather_green: { color: "#1f4a3a", map: "leather", normal: "leather_n", tile: 0.22, roughness: 0.42 },
  leather_brown: { color: "#7c4a28", map: "leather", normal: "leather_n", tile: 0.26, roughness: 0.4 },
  paper: { color: "#e8dec6", normal: "paint_n", tile: 0.3, roughness: 0.9, gloss: 0.4 },
  card: { color: "#b9a57c", normal: "weave_n", tile: 0.1, roughness: 0.9, gloss: 0.4 },
  paper_red: { color: "#9a2433", roughness: 0.75, normal: "leather_n", tile: 0.4, normalScale: 0.4, doubleSided: true, wind: "garland" },
  paper_cream: { color: "#eadec3", roughness: 0.75, normal: "leather_n", tile: 0.4, normalScale: 0.4, doubleSided: true, wind: "garland" },
  paper_green: { color: "#24604f", roughness: 0.75, normal: "leather_n", tile: 0.4, normalScale: 0.4, doubleSided: true, wind: "garland" },
  bakelite: { color: "#14120f", roughness: 0.16, metalness: 0 },
  record: { color: "#0b0b0c", roughness: 0.24 },
  wax: { color: "#efe4cb", roughness: 0.4 },
  tile: { color: "#1c6048", roughness: 0.12, gloss: 1.3 },
  grout: { color: "#4a4438", roughness: 0.95, gloss: 0.3 },
  bark: { color: "#6a4a31", normal: "leather_n", tile: 0.12, normalScale: 2.4, roughness: 0.95, gloss: 0.3 },
  brick: { color: "#7c4030", normal: "leather_n", tile: 0.1, roughness: 0.9 },
  fir: { color: "#24513c", roughness: 0.9, gloss: 0.4 },
  terracotta: { color: "#8f4e33", normal: "leather_n", tile: 0.5, normalScale: 0.4, roughness: 0.8 },
  signal_red: { color: "#d0161e", roughness: 0.14, gloss: 1.2 },
  bottle: { color: "#10261a", roughness: 0.05, gloss: 1.4 },
  ice: { color: "#dfe9f2", roughness: 0.1, gloss: 1.6 },
  lens: { color: "#0c1524", roughness: 0.03, metalness: 0.2, gloss: 2 },
};

/** Pictures drawn by lib/room/canvases.ts. */
const CANVAS_LOOK: Look = { roughness: 0.75, gloss: 0.5 };

const VERTEX_HEAD = /* glsl */ `
attribute vec2 lightmapUv;
varying vec2 vLm;
varying vec3 vWorld;
uniform float uTime, uWind;
`;

const WIND_CURTAIN = /* glsl */ `
{ // only the cloth at the window moves, the headboard does not
  vec3 w = (modelMatrix * vec4(transformed, 1.0)).xyz;
  float free = smoothstep(-3.05, -3.15, w.z) * smoothstep(3.0, 0.0, w.y);
  float wave = sin(w.x * 5.0 + uTime * 3.1) * 0.6 + sin(w.x * 11.0 - uTime * 5.3 + w.y * 2.0) * 0.4;
  transformed.z += free * (0.006 * wave + uWind * (0.10 + 0.13 * wave));
  transformed.x += free * uWind * 0.05 * sin(uTime * 2.3 + w.y * 3.0);
}
`;
const WIND_GARLAND = /* glsl */ `
#ifdef SWAY
{
  vec3 w = (modelMatrix * vec4(transformed, 1.0)).xyz;
  float t = clamp(length(w.xz) / 4.7, 0.0, 1.0);
  float belly = 4.0 * t * (1.0 - t);
  float s = sin(uTime * 1.7 + w.x) * 0.5 + sin(uTime * 2.9 + w.z * 2.0) * 0.5;
  transformed.x += belly * s * (0.01 + uWind * 0.22);
  transformed.y += belly * cos(uTime * 2.3 + w.x * 2.0) * (0.004 + uWind * 0.12);
  transformed.z += belly * sin(uTime * 2.1 + w.z) * (0.01 + uWind * 0.18);
}
#endif
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec2 vLm;
varying vec3 vWorld;
uniform float uLamps, uNight, uFire, uEnvInGain, uEnvOutGain, uGloss;
uniform vec3 uFlash, uLmScale, uSheen;
uniform sampler2D uLmLamps, uLmNight, uLmFire;
uniform samplerCube uEnvIn, uEnvOut;

const vec3 BOX_MIN = vec3(${ROOM.minX.toFixed(2)}, 0.0, ${ROOM.minZ.toFixed(2)});
const vec3 BOX_MAX = vec3(${ROOM.maxX.toFixed(2)}, ${ROOM.height.toFixed(2)}, ${ROOM.maxZ.toFixed(2)});
const vec3 PROBE_IN = vec3(0.0, 1.5, 0.0);

float suiteLevel(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

/** The baked light is physical, eyes are not: they open up in the dark. Lifts the shadows by "lift" and holds back what is bright. */
vec3 suiteEye(vec3 c, float lift, float hold) { return c * lift / (1.0 + hold * suiteLevel(c)); }

/** Reflections: the room's probe is projected onto the walls, the outside one is far away. */
vec3 suiteReflection(vec3 dir, float mip) {
  if (vWorld.z < -3.62) return textureLod(uEnvOut, dir, mip).rgb * uEnvOutGain;
  vec3 first = max((BOX_MAX - vWorld) / dir, (BOX_MIN - vWorld) / dir);
  float d = max(min(min(first.x, first.y), first.z), 0.0);
  vec3 r = vWorld + dir * d - PROBE_IN;
  return textureLod(uEnvIn, r, mip).rgb * uEnvInGain;
}
`;

const FRAGMENT_LIGHT = /* glsl */ `
vec3 lmLamps = vec3(0.0), lmNight = vec3(0.0), lmFire = vec3(0.0);
#ifdef BAKED
  lmLamps = suiteEye(texture2D(uLmLamps, vLm).rgb * uLmScale.x, 2.0, 1.0);
  float inside = smoothstep(-3.85, -3.55, vWorld.z);
  lmNight = suiteEye(texture2D(uLmNight, vLm).rgb * uLmScale.y, mix(1.05, 4.4, inside), mix(1.0, 3.4, inside)) * mix(vec3(0.97, 1.0, 1.06), vec3(0.84, 0.98, 1.2), inside);
  if (inside < 1.0) {
    // The lanterns of the neighbours' balconies hang just beyond both ends of this front.
    vec3 face = inverseTransformDirection(nonPerturbedNormal, viewMatrix) * vec3(sign(vWorld.x), 1.0, 1.0);
    vec3 toLantern = vec3(4.86, 1.42, -3.99) - vec3(abs(vWorld.x), vWorld.yz);
    float far = dot(toLantern, toLantern);
    lmNight += vec3(1.0, 0.6, 0.27) * 0.16 * (1.0 - inside) * (0.25 + max(dot(face, toLantern) / sqrt(far), 0.0)) / (0.12 + far);
  }
  lmFire = suiteEye(texture2D(uLmFire, vLm).rgb * uLmScale.z, 24.0, 20.0);
  // The baked light has a main direction; use it to bring out the relief of the normal maps.
  vec3 toLamp = normalize((viewMatrix * vec4(vec3(0.0, 2.6, -0.1) - vWorld, 0.0)).xyz);
  vec3 toSky = normalize((viewMatrix * vec4(vec3(1.5, 2.6, -7.0) - vWorld, 0.0)).xyz);
  float reliefLamp = 1.0 + 1.5 * (dot(normal, toLamp) - dot(nonPerturbedNormal, toLamp));
  float reliefSky = 1.0 + 1.5 * (dot(normal, toSky) - dot(nonPerturbedNormal, toSky));
  vec3 lit = lmLamps * uLamps * max(reliefLamp, 0.0)
           + (lmNight * uNight + suiteLevel(lmNight) * uFlash) * max(reliefSky, 0.0)
           + lmFire * uFire;
  irradiance += lit * PI;
  float soft = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.6);
  totalEmissiveRadiance += uSheen * soft * lit * 3.0;
  // Dark corners reflect less: they are dark because something is in the way.
  float open = 1.0 - exp(-7.0 * (suiteLevel(lmLamps) * 1.2 + suiteLevel(lmNight) * 3.0 + suiteLevel(lmFire) * 1.5));
#else
  float open = 1.0;
#endif
{
  vec3 v = normalize(vViewPosition);
  vec3 r = reflect(-v, normal);
  r = normalize(mix(r, normal, pow4(material.roughness)));
  r = transformDirectionByInverseViewMatrix(r, viewMatrix);
  float rr = clamp(material.roughness, 0.0, 1.0);
  radiance += suiteReflection(r, SUITE_MAX_LOD * rr * (2.0 - rr)) * uGloss * mix(0.25, 1.0, open);
}
`;

export class MaterialLibrary {
  private textures = new Map<string, THREE.Texture>();
  private cache = new Map<string, THREE.Material>();
  private white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);

  constructor(
    readonly light: SuiteLight,
    private loadTexture: (name: string, srgb: boolean) => THREE.Texture,
    private canvases: (name: string) => THREE.Texture | null,
    private envMaxLod: number,
  ) {
    this.white.needsUpdate = true;
  }

  private tex(name: string, tile: number, srgb: boolean) {
    const key = `${name}@${tile}`;
    let t = this.textures.get(key);
    if (!t) {
      t = this.loadTexture(name, srgb);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(1 / tile, 1 / tile);
      this.textures.set(key, t);
    }
    return t;
  }

  /** The material for one mesh of room.glb. */
  get(name: string, lightmaps: Lightmaps | null, sway = false): THREE.Material {
    const key = `${name}|${lightmaps ? lightmaps.scale.x : "-"}|${sway}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const m = this.create(name, lightmaps, sway);
    m.name = name;
    this.cache.set(key, m);
    return m;
  }

  private create(name: string, lightmaps: Lightmaps | null, sway: boolean) {
    const canvas = this.canvases(name);
    const look = canvas ? CANVAS_LOOK : LOOKS[name];
    if (!look) throw new Error(`No look for material "${name}"`);
    const tile = look.tile ?? 1;
    const m = new THREE.MeshStandardMaterial({
      color: look.color ?? "#ffffff",
      roughness: look.roughness ?? (look.rough ? 1 : 0.6),
      metalness: look.metalness ?? 0,
      side: look.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      map: canvas ?? (look.map ? this.tex(look.map, tile, true) : null),
      normalMap: look.normal ? this.tex(look.normal, tile, false) : null,
      roughnessMap: look.rough ? this.tex(look.rough, tile, false) : null,
      metalnessMap: look.metal ? this.tex(look.metal, tile, false) : null,
    });
    if (look.normalScale) m.normalScale.setScalar(look.normalScale);
    this.patch(m, lightmaps, look, sway);
    return m;
  }

  /** Adds the suite's light to a standard material. */
  patch(m: THREE.MeshStandardMaterial, lightmaps: Lightmaps | null, look: Look = {}, sway = false) {
    const own = {
      uGloss: { value: look.gloss ?? 1 },
      uSheen: { value: new THREE.Vector3(...(look.sheen ?? [0, 0, 0])) },
      uLmScale: { value: lightmaps?.scale ?? new THREE.Vector3() },
      uLmLamps: { value: lightmaps?.lamps ?? this.white },
      uLmNight: { value: lightmaps?.night ?? this.white },
      uLmFire: { value: lightmaps?.fire ?? this.white },
    };
    m.defines = { ...m.defines, SUITE_MAX_LOD: this.envMaxLod.toFixed(1) };
    if (lightmaps) m.defines.BAKED = "";
    if (sway) m.defines.SWAY = "";
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.light, own);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\n${VERTEX_HEAD}`)
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>\nvLm = lightmapUv;\n${look.wind === "curtain" ? WIND_CURTAIN : look.wind === "garland" ? WIND_GARLAND : ""}`,
        )
        .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${FRAGMENT_HEAD}`)
        .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>\n${FRAGMENT_LIGHT}`);
    };
    m.customProgramCacheKey = () => `suite-${look.wind ?? ""}-${lightmaps ? 1 : 0}-${sway ? 1 : 0}`;
  }

  dispose() {
    for (const t of this.textures.values()) t.dispose();
    for (const m of this.cache.values()) m.dispose();
    this.white.dispose();
  }
}
