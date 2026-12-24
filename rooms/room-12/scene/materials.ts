import * as THREE from "three";
import { U } from "./shared";
import * as T from "./textures";

/** Must match the scales in blender/build_room.py. */
const LAMP_SCALE = 1.6;
const WINDOW_SCALE = 1.0;
/** How much brighter the lamps are shown than baked: the bake is physically dim. */
const LAMP_GAIN = 3.0;

/**
 * A standard material lit by the two baked lightmaps instead of real-time lights:
 * one holds what the lamps do, one what the window does, so the switch and the
 * sea outside can change the light independently.
 */
function lightmapped<M extends THREE.MeshStandardMaterial>(
  material: M,
  lamps: THREE.Texture,
  windowMap: THREE.Texture,
): M {
  material.lightMap = lamps;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      lightMapWindow: { value: windowMap },
      uLamp: U.lamp,
      uWindowTint: U.windowTint,
      uTime: U.time,
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBakedWorld;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvBakedWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        uniform sampler2D lightMapWindow;
        uniform float uLamp;
        uniform float uTime;
        uniform vec3 uWindowTint;
        varying vec3 vBakedWorld;
        // slow bright lines, as if light were wobbling through thick curved glass
        float ripples(vec3 p) {
          vec2 q = p.xz * 2.1 + p.y * vec2(1.3, -0.9);
          q += vec2(sin(q.y * 0.9 + uTime * 0.31), sin(q.x * 1.1 - uTime * 0.27));
          float a = 1.0 - abs(sin(q.x * 1.4 + uTime * 0.43));
          float b = 1.0 - abs(sin(q.y * 1.6 - uTime * 0.37 + q.x * 0.6));
          return a * a * a * b + pow(a * b, 2.0);
        }`,
      )
      .replace(
        "#include <lights_fragment_maps>",
        /* glsl */ `
        vec3 bakedA = texture2D(lightMap, vLightMapUv).rgb;
        vec3 bakedB = texture2D(lightMapWindow, vLightMapUv).rgb;
        float reach = smoothstep(2.6, -2.8, vBakedWorld.z);
        vec3 lamp = bakedA * bakedA * ${(LAMP_SCALE * LAMP_GAIN).toFixed(2)};
        // soft shoulder, so paper right beside a bulb does not glare
        lamp /= 1.0 + dot(lamp, vec3(0.33)) * 0.32;
        vec3 baked = (lamp * 1.08 + vec3(0.011, 0.0075, 0.005)) * uLamp
          + bakedB * bakedB * ${WINDOW_SCALE.toFixed(2)} * uWindowTint
            * (0.82 + ripples(vBakedWorld) * 0.9 * reach);
        irradiance += PI * (baked + vec3(0.0012, 0.0022, 0.0042));
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          // Corners the light never reaches should not mirror the lit room.
          float occlusion = clamp(dot(baked, vec3(0.33)) * 4.0 + 0.04, 0.0, 1.0);
          radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * occlusion;
          #ifdef USE_CLEARCOAT
            clearcoatRadiance += getIBLRadiance(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness) * occlusion;
          #endif
        #endif
        `,
      );
  };
  material.customProgramCacheKey = () => "baked";
  return material;
}

/** The corridor beyond the door: red after midnight, and now and then somebody passes. */
function hallGlass() {
  const material = new THREE.MeshStandardMaterial({ color: 0x180403, roughness: 0.08 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = U.time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vHall;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvHall = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec3 vHall;")
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `
        vec2 p = (vHall.xy - vec2(-1.05, 1.82)) / 0.2;
        vec2 bulb = p - vec2(0.25, 0.42);
        totalEmissiveRadiance = vec3(0.045, 0.003, 0.0015) * (0.4 + 0.9 * smoothstep(1.3, 0.0, length(p)))
          + vec3(0.42, 0.05, 0.015) * exp(-dot(bulb, bulb) * 9.0)
          + vec3(0.06, 0.006, 0.002) * step(abs(p.x + 0.45), 0.02);
        // four seconds in every forty, a silhouette crosses
        float walk = mod(uTime + 20.0, 40.0);
        vec2 q = p - vec2((walk - 2.0) * 1.1, abs(sin(walk * 5.0)) * 0.07);
        float head = length(q - vec2(0.0, 0.12)) - 0.3;
        float shoulders = (length((q - vec2(0.0, -0.85)) / vec2(0.62, 0.68)) - 1.0) * 0.62;
        totalEmissiveRadiance *= 0.04 + 0.96 * smoothstep(-0.03, 0.08, min(head, shoulders));
        `,
      );
  };
  material.customProgramCacheKey = () => "hallway";
  return material;
}

export type RoomMaterials = {
  get: (name: string) => THREE.Material;
  emissive: { material: THREE.MeshStandardMaterial; strength: number }[];
  drawCard: (title: string, name: string, note: string) => void;
};

export function createMaterials(lamps: THREE.Texture, windowMap: THREE.Texture): RoomMaterials {
  const cache = new Map<string, THREE.Material>();
  const emissive: RoomMaterials["emissive"] = [];
  const surfaces = new Map<string, T.Surface>();
  const surface = (key: string, make: () => T.Surface) => {
    if (!surfaces.has(key)) surfaces.set(key, make());
    return surfaces.get(key)!;
  };
  const card = T.cardArt();
  const smudge = T.smudges();

  const baked = (params: THREE.MeshStandardMaterialParameters) =>
    lightmapped(new THREE.MeshStandardMaterial(params), lamps, windowMap);

  const cloth = (s: T.Surface, sheen: number) =>
    lightmapped(
      new THREE.MeshPhysicalMaterial({
        map: s.map,
        roughness: 0.95,
        sheen: 0.6,
        sheenColor: new THREE.Color(sheen),
        sheenRoughness: 0.45,
        side: THREE.DoubleSide,
        envMapIntensity: 0.35,
      }),
      lamps,
      windowMap,
    );

  const picture = (map: THREE.Texture, roughness = 0.85) => baked({ map, roughness, envMapIntensity: 0.4 });

  const plain = (color: number, roughness: number) => baked({ color, roughness });

  const metal = (color: number, roughness: number) =>
    new THREE.MeshStandardMaterial({
      color,
      metalness: 1,
      roughness,
      roughnessMap: smudge,
      envMapIntensity: 1.25,
    });

  const lit = (color: number, emit: number, strength: number, side: THREE.Side = THREE.FrontSide) => {
    const material = new THREE.MeshStandardMaterial({ color, emissive: emit, roughness: 0.45, side });
    emissive.push({ material, strength });
    return material;
  };

  const book = (color: number) => plain(color, 0.62);

  const factories: Record<string, () => THREE.Material> = {
    floor: () => {
      const s = surface("floor", T.floorPlanks);
      return baked({ ...s, roughness: 1, envMapIntensity: 0.55, normalScale: new THREE.Vector2(0.5, 0.5) });
    },
    walnut: () => baked({ map: surface("walnut", () => T.walnut()).map, roughness: 0.42, envMapIntensity: 0.6 }),
    walnut_dark: () =>
      baked({ map: surface("walnutDark", () => T.walnut(true)).map, roughness: 0.38, envMapIntensity: 0.6 }),
    teal: () => baked({ map: surface("wallpaper", T.wallpaper).map, roughness: 0.82, envMapIntensity: 0.3 }),
    ceiling: () =>
      baked({
        map: surface("ceiling", () => T.mottled([15, 28, 48], [28, 46, 70], 2.4)).map,
        roughness: 0.75,
        envMapIntensity: 0.3,
      }),
    velvet_red: () => cloth(surface("red", () => T.velvet([112, 14, 30], 4)), 0x9a2438),
    velvet_teal: () => cloth(surface("tealVelvet", () => T.velvet([20, 82, 86], 8)), 0x2c8a8c),
    linen: () => {
      const s = surface("linen", T.linen);
      return baked({ map: s.map, normalMap: s.normalMap, roughness: 0.92, envMapIntensity: 0.25, side: THREE.DoubleSide });
    },
    paper: () => baked({ map: surface("paper", () => T.mottled([188, 166, 122], [224, 206, 166], 0.5)).map, roughness: 0.9 }),
    leather: () => {
      const s = surface("leather", T.leather);
      return baked({ map: s.map, normalMap: s.normalMap, roughness: 0.5, envMapIntensity: 0.6 });
    },
    rug: () => plain(0x5c2a22, 1),
    ceramic: () => baked({ color: 0xd9ded8, roughness: 0.16, envMapIntensity: 0.9 }),
    plant: () => plain(0x2f6b3a, 0.65),
    black: () => baked({ color: 0x0c0c10, roughness: 0.14 }),
    book_red: () => book(0x6e1c1c),
    book_green: () => book(0x1f5137),
    book_blue: () => book(0x1f3260),
    book_tan: () => book(0x8f6a36),
    brass: () => metal(0xd9ac5c, 0.34),
    brass_dark: () => metal(0x96733c, 0.52),
    iron: () => metal(0x55585e, 0.6),
    red_lacquer: () =>
      new THREE.MeshPhysicalMaterial({
        color: 0xc3080c,
        roughness: 0.22,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
        emissive: 0x2a0000,
        envMapIntensity: 1.2,
      }),
    shade: () => lit(0x7a5832, 0xffa851, 1.25, THREE.DoubleSide),
    bulb: () => lit(0x221a10, 0xffd9a0, 9),
    green_glass: () => lit(0x073a22, 0x18b86a, 0.22, THREE.DoubleSide),
    lantern_glass: () => lit(0x3a2a14, 0xffb45e, 2.6),
    hall_glass: hallGlass,
    art_rules: () => picture(T.rulesArt()),
    art_postcard: () => picture(T.postcardArt()),
    art_card: () => picture(card.texture),
    art_eye: () => picture(T.eyeSketch(), 0.7),
    art_body: () => picture(T.bodyStudy(), 0.7),
    art_chart: () => picture(T.seaChart(), 0.7),
    art_gauge: () => picture(T.gaugeArt(), 0.25),
    art_clock: () => picture(T.clockArt(), 0.25),
    art_plaque: () => picture(T.plaqueArt(), 0.3),
    art_number: () => picture(T.numberArt(), 0.3),
    art_switch: () => picture(T.switchArt(), 0.3),
    art_ledger: () => picture(T.ledgerArt()),
    art_globe: () => picture(T.globeArt(), 0.3),
    art_rug: () => picture(T.rugArt(), 1),
  };

  return {
    get(name) {
      let material = cache.get(name);
      if (!material) {
        material = factories[name]?.() ?? new THREE.MeshStandardMaterial({ color: 0x888888 });
        material.name = name;
        cache.set(name, material);
      }
      return material;
    },
    emissive,
    drawCard: card.draw,
  };
}
