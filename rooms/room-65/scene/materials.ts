import * as THREE from "three";

type Atlas = "a" | "b";
type Vec3 = [number, number, number];
export type LightmapScales = Record<`${"lamps" | "night"}_${Atlas}`, Vec3>;

/** The light in the room. Every baked surface reads these uniforms, so changing one relights everything. */
export const light = {
  uLamps: { value: 1 },
  uMoon: { value: new THREE.Color() },
  uSky: { value: new THREE.Color() },
  uEmber: { value: new THREE.Color() },
  uEnvTint: { value: new THREE.Color(1, 1, 1) },
};

interface Look {
  color?: string;
  map?: string;
  normal?: string;
  normalScale?: number;
  rm?: string;
  repeat?: number;
  rough?: number;
  metal?: number;
  pile?: number;
  double?: boolean;
}

// `repeat` is textures per metre. Surfaces without it carry their own picture.
const LOOKS: Record<string, Look> = {
  walnut: { map: "walnut", normal: "walnut_n", repeat: 1.1, rough: 0.42, normalScale: 0.5 },
  walnut_dark: { map: "walnut", normal: "walnut_n", repeat: 1.3, rough: 0.38, color: "#7d6a62", normalScale: 0.5 },
  parquet: { map: "parquet", normal: "parquet_n", repeat: 1 / 1.44, rough: 0.27, normalScale: 0.55, color: "#e8d6c8" },
  wallpaper: { map: "wallpaper", normal: "wallpaper_n", rm: "wallpaper_rm", repeat: 1 / 0.72, rough: 1, metal: 1, normalScale: 0.6 },
  canvas: { color: "#cdb795", normal: "weave_n", repeat: 1.6, rough: 0.95, normalScale: 0.35, double: true },
  rug: { map: "rug", rough: 1 },
  chart: { map: "chart", rough: 0.55 },
  plaque: { map: "plaque", rough: 0.35 },
  ledger: { map: "ledger", rough: 0.85 },
  velvet_coral: { map: "velvet", color: "#b1452b", repeat: 1.6, rough: 0.95, pile: 0.8 },
  velvet_teal: { map: "velvet", color: "#1c6266", repeat: 1.6, rough: 0.95, pile: 0.8 },
  linen: { color: "#dcd0ba", normal: "weave_n", repeat: 2.2, rough: 1, normalScale: 0.28, pile: 0.12, double: true },
  wool: { map: "velvet", color: "#c98a2c", normal: "weave_n", repeat: 3, rough: 1, normalScale: 0.8, pile: 0.3, double: true },
  marble: { map: "marble", repeat: 1.2, rough: 0.12, color: "#d8efe8" },
  leather: { color: "#7a3e20", normal: "weave_n", repeat: 2, rough: 0.5, normalScale: 0.12 },
  paper_gold: { color: "#d49a3c", rough: 0.4, metal: 0.5, double: true },
  paper_red: { color: "#a93524", rough: 0.6, double: true },
  paper_cream: { color: "#e6d6b2", rough: 0.7, double: true },
  iron: { color: "#1b1b1e", rough: 0.45, metal: 0.3 },
  teak: { map: "walnut", normal: "walnut_n", repeat: 1.6, rough: 0.6, color: "#ffd9b0" },
  balloon_gold: { color: "#d79a35", rough: 0.16, metal: 0.55 },
  balloon_cream: { color: "#eadcc0", rough: 0.2 },
  balloon_ink: { color: "#16304f", rough: 0.15 },
};

// Box-projected reflections: the environment was captured once in the middle of
// the room, and this bends rays so it lines up with the walls from anywhere.
const PARALLAX = /* glsl */ `
  if (vWorldPos.z > -3.2) {
    vec3 a = (vec3(4.2, 4.7, 3.4) - vWorldPos) / reflectVec;
    vec3 b = (vec3(-4.2, 0.0, -3.1) - vWorldPos) / reflectVec;
    vec3 f = max(a, b);
    reflectVec = vWorldPos + reflectVec * min(min(f.x, f.y), f.z) - vec3(0.0, 1.75, 0.2);
  }
  reflectVec = normalize(reflectVec);`;

const LIGHTMAP_LINES = /* glsl */ `
  vec3 lampTexel = texture2D( lightMap, vLightMapUv ).rgb;
  vec3 nightTexel = texture2D( uNight, vLightMapUv ).rgb;
  lampTexel *= lampTexel * uLampScale * uLamps;
  nightTexel *= nightTexel * uNightScale;
  vec3 lightMapIrradiance = PI * ( lampTexel + nightTexel.r * uMoon + nightTexel.g * uSky + nightTexel.b * uEmber );
  bakedLight = dot( lightMapIrradiance, vec3( 0.3333 ) );`;

function patch(material: THREE.MeshStandardMaterial, uniforms: Record<string, THREE.IUniform>, lit: boolean, pile = 0) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, light, { uPile: { value: pile } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorldPos;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    const envChunk = THREE.ShaderChunk.envmap_physical_pars_fragment
      .replace("return PI * envMapColor.rgb * envMapIntensity;", "return vec3( 0.0 );")
      .replace(
        "reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );",
        `reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );\n${PARALLAX}`,
      )
      .replace("return envMapColor.rgb * envMapIntensity;", "return envMapColor.rgb * envMapIntensity * uEnvTint;");
    let maps: string = THREE.ShaderChunk.lights_fragment_maps;
    if (lit) {
      maps = maps
        .replace("vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );", LIGHTMAP_LINES)
        .replace("vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;", "")
        // Reflections fade where hardly any light reaches: under the bed, behind the desk.
        .replace("radiance += iblRadiance;", "radiance += iblRadiance * smoothstep( 0.0, 0.30, bakedLight / ( 0.25 + uLamps ) );");
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWorldPos;
        uniform sampler2D uNight;
        uniform vec3 uLampScale, uNightScale, uMoon, uSky, uEmber, uEnvTint;
        uniform float uLamps, uPile;
        float bakedLight = 1.0;`,
      )
      .replace("#include <envmap_physical_pars_fragment>", envChunk)
      .replace("#include <lights_fragment_maps>", maps)
      .replace(
        "#include <opaque_fragment>",
        `outgoingLight += diffuseColor.rgb * uPile * bakedLight * pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 2.5 );
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => (lit ? "lit" : "plain");
  return material;
}

export async function createMaterials(anisotropy: number, onProgress: () => void) {
  const loader = new THREE.TextureLoader().setPath("/room/");
  const cache = new Map<string, Promise<THREE.Texture>>();
  const load = (name: string, srgb: boolean, repeat = false) => {
    const key = `${name}${srgb}`;
    let texture = cache.get(key);
    if (!texture) {
      texture = loader.loadAsync(`${name}.webp`).then((t) => {
        t.flipY = false;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = anisotropy;
        onProgress();
        return t;
      });
      cache.set(key, texture);
    }
    return texture;
  };

  const scales: LightmapScales = await (await fetch("/room/lightmaps.json")).json();
  const atlases = Object.fromEntries(
    await Promise.all(
      (["a", "b"] as const).map(async (key) => {
        const [lamps, night] = await Promise.all([load(`lamps_${key}`, false), load(`night_${key}`, false)]);
        for (const t of [lamps, night]) {
          t.channel = 1;
          t.anisotropy = 4;
        }
        return [
          key,
          {
            lamps,
            uniforms: {
              uNight: { value: night },
              uLampScale: { value: new THREE.Vector3(...scales[`lamps_${key}`]) },
              uNightScale: { value: new THREE.Vector3(...scales[`night_${key}`]) },
            },
          },
        ] as const;
      }),
    ),
  );

  const materials = new Map<string, THREE.Material>();
  await Promise.all(
    Object.entries(LOOKS).flatMap(([name, look]) =>
      (["a", "b"] as const).map(async (key) => {
        const tile = look.repeat !== undefined;
        const scaled = async (texture: string | undefined, srgb: boolean) => {
          if (!texture) return null;
          const source = await load(texture, srgb, tile);
          if (!look.repeat) {
            source.flipY = false;
            return source;
          }
          const copy = source.clone();
          copy.repeat.setScalar(look.repeat);
          return copy;
        };
        const [map, normalMap, rm] = await Promise.all([scaled(look.map, true), scaled(look.normal, false), scaled(look.rm, false)]);
        if (map && !tile) {
          // Pictures use Blender's bottom-up v axis, which glTF has already flipped.
          map.needsUpdate = true;
        }
        const material = new THREE.MeshStandardMaterial({
          color: look.color ?? "#ffffff",
          map,
          normalMap,
          normalScale: new THREE.Vector2().setScalar(look.normalScale ?? 1),
          roughnessMap: rm,
          metalnessMap: rm,
          roughness: look.rough ?? 0.6,
          metalness: look.metal ?? 0,
          side: look.double ? THREE.DoubleSide : THREE.FrontSide,
          lightMap: atlases[key].lamps,
        });
        materials.set(`${name}/${key}`, patch(material, atlases[key].uniforms, true, look.pile));
      }),
    ),
  );

  const metal = (color: string, roughness: number, metalness = 1) =>
    patch(new THREE.MeshStandardMaterial({ color, roughness, metalness }), {}, false);
  materials.set("brass", metal("#d9a452", 0.24));
  materials.set("brass_dark", metal("#5b4222", 0.36));
  materials.set("silver", metal("#dfe3e6", 0.16));
  const red = metal("#c8110c", 0.18, 0.1);
  red.emissive.set("#ff1607");
  materials.set("red", red);
  materials.set("bottle", metal("#1c3a22", 0.08, 0.35));
  const glass = metal("#000000", 0.03, 0);
  Object.assign(glass, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  materials.set("glass", glass);
  materials.set("bulb", new THREE.MeshBasicMaterial());
  materials.set("opal", new THREE.MeshBasicMaterial());
  materials.set("ember", new THREE.MeshBasicMaterial());
  return materials;
}

/** Hull and engines: moonlight, a little sky, and whatever is exploding nearby. */
export function createHullMaterial(flashPos: THREE.IUniform, flashColor: THREE.IUniform, moonDir: THREE.Vector3) {
  const make = (color: string, glow = 0) =>
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color(color) }, uGlow: { value: glow }, uMoonDir: { value: moonDir }, uFlashPos: flashPos, uFlashColor: flashColor, uLamps: light.uLamps },
      vertexShader: /* glsl */ `
        varying vec3 vN, vP;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vP = w.xyz;
          vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vN, vP;
        uniform vec3 uColor, uMoonDir;
        uniform float uGlow, uLamps;
        uniform vec4 uFlashPos[12];
        uniform vec3 uFlashColor[12];
        void main() {
          vec3 n = normalize(gl_FrontFacing ? vN : -vN);
          vec3 l = vec3(0.30, 0.38, 0.52) * max(dot(n, uMoonDir), 0.0) * 0.8;
          l += mix(vec3(0.030, 0.045, 0.075), vec3(0.012, 0.06, 0.05), n.y * 0.5 + 0.5);
          l += vec3(1.0, 0.55, 0.24) * uLamps * 1.6 * max(-n.y, 0.0) / (1.0 + 0.03 * dot(vP - vec3(0.0, 2.0, -4.0), vP - vec3(0.0, 2.0, -4.0)));
          for (int i = 0; i < 12; i++) {
            vec3 v = uFlashPos[i].xyz - vP;
            float r2 = dot(v, v);
            l += uFlashColor[i] * uFlashPos[i].w * max(dot(n, v * inversesqrt(r2)), 0.0) * 5200.0 / (4000.0 + r2);
          }
          // Fabric over a frame: seams every few metres.
          vec2 q = vec2(vP.z / 3.4, atan(vP.x, vP.y - 24.5) * 5.0);
          vec2 w = fwidth(q) + 0.018;
          vec2 seam = smoothstep(vec2(0.0), w, abs(fract(q) - 0.5) - 0.5 + w);
          float far = smoothstep(9.0, 11.0, vP.y);
          l *= 1.0 - 0.42 * max(seam.x, seam.y) * far;
          gl_FragColor = vec4(uColor * l + uColor * uGlow, 1.0);
        }`,
    });
  return { hull: make("#8d8f92"), hull_trim: make("#6b4a2a"), nav: make("#ff5a3c", 3) };
}
