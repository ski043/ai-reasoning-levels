/*
 * The room's materials. Light comes from two baked lightmaps, one for the lamps
 * and one for the window, mixed here every frame. That is what lets the switch
 * fade, the lamps flicker and the window change colour at no extra cost.
 */
import * as THREE from "three";
import * as tex from "./textures";

/** Uniforms shared by every surface in the room. */
export interface LightUniforms {
  uWindowMap: { value: THREE.Texture | null };
  /** Baked scale × current level × colour. */
  uLampColor: { value: THREE.Color };
  uWindowColor: { value: THREE.Color };
  uCaustics: { value: number };
  uTime: { value: number };
}

export function createLightUniforms(): LightUniforms {
  return {
    uWindowMap: { value: null },
    uLampColor: { value: new THREE.Color(1, 1, 1) },
    uWindowColor: { value: new THREE.Color(1, 1, 1) },
    uCaustics: { value: 0 },
    uTime: { value: 0 },
  };
}

const PARS = /* glsl */ `
uniform sampler2D uWindowMap;
uniform vec3 uLampColor;
uniform vec3 uWindowColor;
uniform float uCaustics;
uniform float uTime;
varying vec3 vRoomPos;

// Light rippling in through moving water.
float roomCaustic(vec2 p) {
  vec2 q = p;
  float c = 0.0;
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    q += vec2(sin(q.y * 1.3 + uTime * (0.31 + f * 0.11)), cos(q.x * 1.1 - uTime * (0.27 + f * 0.07)));
    c += abs(sin(q.x + q.y * 0.5 + f));
  }
  c /= 3.0;
  return pow(1.0 - c, 2.2) * 2.4;
}
`;

const MAPS = /* glsl */ `
#ifdef USE_LIGHTMAP
  vec3 lampLight = texture2D(lightMap, vLightMapUv).rgb * uLampColor;
  vec3 windowLight = texture2D(uWindowMap, vLightMapUv).rgb * uWindowColor;
  float ripple = roomCaustic(vRoomPos.xz * 1.6 + vec2(vRoomPos.y * 1.1, -vRoomPos.y * 0.6));
  float low = 0.3 + 0.7 * smoothstep(2.8, 0.1, vRoomPos.y);
  windowLight *= 1.0 + uCaustics * low * (ripple * 1.5 - 0.35);
  irradiance += (lampLight + windowLight) * PI;
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
#endif
`;

function patch(material: THREE.MeshStandardMaterial, uniforms: LightUniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uWindowMap: uniforms.uWindowMap,
      uLampColor: uniforms.uLampColor,
      uWindowColor: uniforms.uWindowColor,
      uCaustics: uniforms.uCaustics,
      uTime: uniforms.uTime,
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRoomPos;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvRoomPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + PARS)
      .replace("#include <lights_fragment_maps>", MAPS);
  };
  material.customProgramCacheKey = () => "room14-lit";
}

export interface RoomMaterials {
  byName: Map<string, THREE.MeshStandardMaterial>;
  /** Lamp shades: their glow follows the switch. */
  glowing: { material: THREE.MeshStandardMaterial; intensity: number }[];
  /** Surfaces that reflect the room, and how strongly. */
  reflective: { material: THREE.MeshStandardMaterial; intensity: number }[];
  dispose(): void;
}

interface Spec {
  color: string;
  rough?: number;
  metal?: number;
  map?: THREE.Texture;
  bumpMap?: THREE.Texture;
  bump?: number;
  roughMap?: THREE.Texture;
  reflect?: number;
  glow?: [string, number];
}

export function createMaterials(uniforms: LightUniforms): RoomMaterials {
  const wood = tex.woodGrain(1);
  const walnut = tex.woodGrain(2);
  const paper = tex.scallopPaper();
  const ceiling = tex.plaster(3);
  const velvet = tex.fabric(4);
  const linen = tex.fabric(5, 4);
  const hide = tex.leather();
  const patina = tex.tarnish();
  const rug = tex.rug();
  const art = {
    chart: tex.pictureTexture(tex.chart()),
    drawing: tex.pictureTexture(tex.childDrawing()),
    plaque: tex.pictureTexture(tex.engraved(["RING FOR THE NEIGHBOUR", "once is enough. she is never far."], 1024, 384, 76)),
    lamps: tex.pictureTexture(tex.engraved(["LAMPS"], 512, 180, 96)),
    ledger: tex.pictureTexture(tex.ledgerPages()),
    gauge: tex.pictureTexture(tex.gaugeFace()),
    number: tex.pictureTexture(tex.engraved(["14"], 384, 244, 150)),
  };
  // The room's geometry comes from glTF, whose V axis runs downwards.
  for (const picture of [rug, ...Object.values(art)]) picture.flipY = false;

  const wooden = (color: string, rough: number): Spec => ({
    color, rough, map: wood, bumpMap: wood, bump: 0.6, reflect: 0.55,
  });
  const specs: Record<string, Spec> = {
    floor_a: wooden("#6b4429", 0.34),
    floor_b: wooden("#5c3a23", 0.38),
    floor_c: wooden("#775034", 0.32),
    walnut: { color: "#4a2c1b", rough: 0.36, map: walnut, bumpMap: walnut, bump: 0.5, reflect: 0.45 },
    walnut_dark: { color: "#2e1b10", rough: 0.36, map: walnut, reflect: 0.45 },
    teal: { color: "#175055", rough: 0.82, map: paper, bumpMap: paper, bump: 1.4, reflect: 0.25 },
    vault: { color: "#123843", rough: 0.92, map: ceiling, bumpMap: ceiling, bump: 1.2 },
    brass: { color: "#e0bb74", rough: 0.3, metal: 1, roughMap: patina, reflect: 1.6 },
    brass_dark: { color: "#8f7140", rough: 0.5, metal: 1, roughMap: patina, reflect: 1.3 },
    velvet_green: { color: "#11503f", rough: 0.96, map: velvet },
    velvet_coral: { color: "#a2412f", rough: 0.96, map: velvet },
    linen: { color: "#d9d0bf", rough: 0.92, map: linen, bumpMap: linen, bump: 0.8 },
    cream: { color: "#cbb88f", rough: 0.9, map: linen },
    leather: { color: "#5e2c1c", rough: 0.46, map: hide, bumpMap: hide, bump: 1.4, reflect: 0.4 },
    paper: { color: "#e4d9bd", rough: 0.85 },
    lacquer: { color: "#14110f", rough: 0.12, reflect: 1.0 },
    red: { color: "#c4141b", rough: 0.1, reflect: 1.0, glow: ["#ff1d14", 0.18] },
    porcelain: { color: "#e8e4da", rough: 0.1, reflect: 0.8 },
    bottle: { color: "#1f5a4c", rough: 0.05, metal: 0.5, reflect: 1.6 },
    coral: { color: "#b4503c", rough: 0.7 },
    shell: { color: "#c9a98a", rough: 0.4, map: linen, reflect: 0.5 },
    dark: { color: "#05080a", rough: 0.08, reflect: 1.0 },
    rug: { color: "#ffffff", rough: 1, map: rug, bumpMap: velvet, bump: 2 },
    art_chart: { color: "#ffffff", rough: 0.8, map: art.chart },
    art_drawing: { color: "#ffffff", rough: 0.85, map: art.drawing },
    art_plaque: { color: "#ffffff", rough: 0.32, metal: 0.55, map: art.plaque, reflect: 0.6 },
    art_lamps: { color: "#ffffff", rough: 0.32, metal: 0.55, map: art.lamps, reflect: 0.6 },
    art_ledger: { color: "#8f8a80", rough: 0.9, map: art.ledger },
    art_gauge: { color: "#ffffff", rough: 0.4, map: art.gauge },
    art_number: { color: "#ffffff", rough: 0.3, metal: 0.55, map: art.number, reflect: 0.7 },
    glow_opal: { color: "#f4e6c8", rough: 0.3, glow: ["#ffb86a", 1.35], reflect: 0.4 },
    glow_bead: { color: "#f4e6c8", rough: 0.2, glow: ["#ffc98a", 1.9] },
    glow_shade: { color: "#d8c49a", rough: 0.8, map: linen, glow: ["#ffa94f", 0.95] },
    glow_green: { color: "#145c40", rough: 0.12, glow: ["#1f8a5a", 0.75], reflect: 1.0 },
  };

  const byName = new Map<string, THREE.MeshStandardMaterial>();
  const glowing: RoomMaterials["glowing"] = [];
  const reflective: RoomMaterials["reflective"] = [];
  for (const [name, spec] of Object.entries(specs)) {
    const material = new THREE.MeshStandardMaterial({
      name,
      color: new THREE.Color(spec.color),
      roughness: spec.rough ?? 0.6,
      metalness: spec.metal ?? 0,
      map: spec.map ?? null,
      bumpMap: spec.bumpMap ?? null,
      bumpScale: spec.bump ?? 1,
      roughnessMap: spec.roughMap ?? null,
      side: name === "glow_green" || name.startsWith("velvet") || name === "linen" ? THREE.DoubleSide : THREE.FrontSide,
    });
    // Roughness maps multiply the value, so make up for their mid-grey average.
    if (spec.roughMap) material.roughness = (spec.rough ?? 0.6) * 1.35;
    if (spec.glow) {
      material.emissive = new THREE.Color(spec.glow[0]);
      material.emissiveIntensity = spec.glow[1];
      glowing.push({ material, intensity: spec.glow[1] });
    }
    if (spec.reflect) reflective.push({ material, intensity: spec.reflect });
    material.envMapIntensity = spec.reflect ?? 0;
    patch(material, uniforms);
    byName.set(name, material);
  }

  return {
    byName,
    glowing,
    reflective,
    dispose() {
      for (const material of byName.values()) {
        material.map?.dispose();
        material.roughnessMap?.dispose();
        material.dispose();
      }
    },
  };
}
