/**
 * Materials for the baked room.
 *
 * Diffuse light comes from two lightmap atlases rendered in Blender: one with
 * the electric lamps in colour, one with window light (red channel) and fire
 * light (green channel). Window and fire light are tinted live, so fireworks,
 * the whale and the flickering fire really light up the room.
 */
import * as THREE from "three";
import { GLSL_NOISE } from "./noise";
import * as paint from "./textures";

/** Must match RANGE_* in blender/build.py */
const RANGE_LAMP = 6.0;
const RANGE_SKY = 3.0;
const RANGE_FIRE = 4.0;

export interface LightState {
  uSkyFire: { value: THREE.Texture | null };
  uLamp: { value: number };
  uSkyTint: { value: THREE.Color };
  uFireTint: { value: THREE.Color };
  uAmbient: { value: THREE.Color };
  uTime: { value: number };
}

export function createLightState(): LightState {
  return {
    uSkyFire: { value: null },
    uLamp: { value: 1 },
    uSkyTint: { value: new THREE.Color(0.2, 0.3, 0.55) },
    uFireTint: { value: new THREE.Color(1.6, 0.66, 0.22) },
    uAmbient: { value: new THREE.Color(0.006, 0.008, 0.015) },
    uTime: { value: 0 },
  };
}

const BAKED_LIGHT = /* glsl */ `
float bakedOcclusion = 1.0;
#if defined( RE_IndirectDiffuse ) && defined( USE_LIGHTMAP )
  vec3 lampLight = pow( texture2D( lightMap, vLightMapUv ).rgb, vec3( 2.2 ) ) * ${RANGE_LAMP.toFixed(1)} * uLamp;
  vec2 skyFire = pow( texture2D( uSkyFire, vLightMapUv ).rg, vec2( 2.2 ) );
  vec3 baked = lampLight + uSkyTint * ( skyFire.r * ${RANGE_SKY.toFixed(1)} )
             + uFireTint * ( skyFire.g * ${RANGE_FIRE.toFixed(1)} ) + uAmbient;
  irradiance += baked * PI;
  bakedOcclusion = saturate( dot( baked, vec3( 0.6 ) ) * 2.2 );
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * bakedOcclusion;
  #ifdef USE_CLEARCOAT
    clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) * bakedOcclusion;
  #endif
#endif
`;

function bake<T extends THREE.MeshStandardMaterial>(material: T, lights: LightState, lampMap: THREE.Texture): T {
  material.lightMap = lampMap;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uSkyFire: lights.uSkyFire,
      uLamp: lights.uLamp,
      uSkyTint: lights.uSkyTint,
      uFireTint: lights.uFireTint,
      uAmbient: lights.uAmbient,
    });
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform sampler2D uSkyFire;\nuniform float uLamp;\nuniform vec3 uSkyTint;\nuniform vec3 uFireTint;\nuniform vec3 uAmbient;",
      )
      .replace("#include <lights_fragment_maps>", BAKED_LIGHT)
      .replace(
        "#include <lights_fragment_end>",
        // the real-time lights only add glints: their diffuse part is already baked
        "#include <lights_fragment_end>\nreflectedLight.directDiffuse *= 0.0;\nreflectedLight.directSpecular *= bakedOcclusion;",
      );
  };
  material.customProgramCacheKey = () => "room74-baked";
  return material;
}

/** Unlit, HDR: bright values bloom. */
function glowMaterial(
  lights: LightState,
  colour: THREE.ColorRepresentation,
  uniforms: { uOn: { value: number }; uOff: { value: number } },
  body: string,
  map?: THREE.Texture,
) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colour) },
      uTime: lights.uTime,
      uMap: { value: map ?? null },
      ...uniforms,
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal; varying vec3 vView; varying vec3 vWorld; varying vec2 vUv;
      void main(){
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz; vUv = uv;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vView = cameraPosition - world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uTime, uOn, uOff; uniform sampler2D uMap;
      varying vec3 vNormal; varying vec3 vView; varying vec3 vWorld; varying vec2 vUv;
      ${GLSL_NOISE}
      // round pits with bright rims, scattered through space
      float craters(vec3 p){
        vec3 cell = floor(p), f = fract(p);
        float sum = 0.0;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
          vec3 o = vec3(float(x), float(y), float(z));
          float h = hash13(cell + o);
          vec3 centre = o + vec3(h, fract(h * 13.1), fract(h * 37.7)) - f;
          float d = length(centre) / (0.12 + 0.34 * fract(h * 7.3));
          sum += smoothstep(1.25, 0.95, d) * (smoothstep(0.65, 1.0, d) * 0.55 - 0.22);
        }
        return sum;
      }
      void main(){
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        ${body}
      }`,
    side: THREE.DoubleSide,
  });
}

export interface RoomMaterials {
  get(name: string): THREE.Material;
  /** Lamp brightness 0..1, drives the glowing shades and moon too. */
  setLamp(level: number): void;
}

export function createMaterials(lights: LightState, lampMap: THREE.Texture): RoomMaterials {
  const cache = new Map<string, THREE.Material>();
  const floor = paint.parquet();
  const wall = paint.wallpaper();
  const cloth = paint.weaveNormal(0.35, 1.3, 5);
  const coarse = paint.weaveNormal(0.6, 2.2, 6);
  const on = { value: 1 };

  const std = (p: THREE.MeshStandardMaterialParameters) => bake(new THREE.MeshStandardMaterial(p), lights, lampMap);
  const phys = (p: THREE.MeshPhysicalMaterialParameters) => bake(new THREE.MeshPhysicalMaterial(p), lights, lampMap);
  const paintMap = (t: THREE.Texture, roughness = 0.6) => std({ map: t, roughness });
  const metal = (color: number, roughness: number) => std({ color, roughness, metalness: 1, envMapIntensity: 1.6 });
  const velvet = (color: number, sheen: number) =>
    phys({
      color,
      roughness: 0.92,
      sheen: 1,
      sheenColor: new THREE.Color(sheen),
      sheenRoughness: 0.42,
      normalMap: cloth,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
  const fabric = (color: number, normalMap = cloth) =>
    std({ color, roughness: 0.88, normalMap, normalScale: new THREE.Vector2(0.5, 0.5) });

  const factories: Record<string, () => THREE.Material> = {
    wallpaper: () => std({ map: wall.map, roughness: 0.62, metalness: 0.45, metalnessMap: wall.metalness }),
    wainscot: () => std({ map: paint.speckled([208, 192, 160], 14, 0.8, 41), roughness: 0.42 }),
    trim: () => std({ map: paint.speckled([222, 208, 176], 10, 0.6, 42), roughness: 0.34 }),
    ceiling: () => std({ map: paint.speckled([96, 112, 142], 22, 2.4, 43), roughness: 0.92 }),
    parquet: () =>
      phys({
        map: floor.map,
        normalMap: floor.normal,
        roughness: 0.34,
        clearcoat: 0.45,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.9,
      }),
    walnut: () => phys({ map: paint.walnut(), roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.2 }),
    brass: () => metal(0xd2a75c, 0.26),
    gold: () => metal(0xe6bd66, 0.32),
    silver: () => metal(0xd8dade, 0.2),
    foil: () => metal(0xe8c46c, 0.38),
    plaque: () => std({ map: paint.plaque(["CALL HER", "once, then wait"], 512, 190), roughness: 0.34, metalness: 0.7 }),
    key74: () => std({ map: paint.plaque(["74"], 260, 190), roughness: 0.3, metalness: 0.75 }),
    velvet_red: () => velvet(0x6d0f20, 0xc4485c),
    velvet_blue: () => velvet(0x14244f, 0x5c7cc8),
    linen: () => fabric(0xe6ddcb),
    duvet: () => fabric(0xded5c2),
    marble: () => std({ map: paint.marble(), roughness: 0.14 }),
    firebrick: () => std({ map: paint.bricks(), roughness: 0.92 }),
    log: () => std({ map: paint.speckled([78, 52, 34], 60, 0.25, 44, 32), roughness: 0.95 }),
    rug: () => std({ map: paint.rug(), roughness: 0.96, normalMap: coarse, normalScale: new THREE.Vector2(0.6, 0.6) }),
    stone: () => std({ map: paint.speckled([156, 152, 148], 40, 1.3, 45), roughness: 0.85 }),
    snow: () => std({ color: 0xe6edf8, roughness: 0.5, normalMap: coarse, normalScale: new THREE.Vector2(0.25, 0.25) }),
    iron: () => std({ color: 0x2b2e36, roughness: 0.42, metalness: 0.75 }),
    black: () => std({ color: 0x17171a, roughness: 0.3 }),
    leather: () =>
      std({ map: paint.speckled([96, 50, 28], 34, 0.3, 46, 48), roughness: 0.48, normalMap: coarse }),
    paper: () => paintMap(paint.paper(), 0.9),
    button_red: () =>
      phys({ color: 0xc01018, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.3 }),
    pine: () => std({ color: 0x1b3c2a, roughness: 0.92 }),
    leaf: () => std({ color: 0x2f5c34, roughness: 0.62, side: THREE.DoubleSide }),
    terracotta: () => std({ map: paint.speckled([150, 84, 56], 34, 0.4, 47), roughness: 0.8 }),
    bottle: () => phys({ color: 0x0d2a18, roughness: 0.08, clearcoat: 1, envMapIntensity: 2 }),
    book0: () => std({ color: 0x7c2420, roughness: 0.62, normalMap: cloth }),
    book1: () => std({ color: 0x1f4a5a, roughness: 0.62, normalMap: cloth }),
    book2: () => std({ color: 0x35542f, roughness: 0.62, normalMap: cloth }),
    book3: () => std({ color: 0xa0802e, roughness: 0.62, normalMap: cloth }),
    book4: () => std({ color: 0xb4a688, roughness: 0.62, normalMap: cloth }),
    painting: () => paintMap(paint.painting(), 0.55),
    sketch0: () => paintMap(paint.sketch(0), 0.9),
    sketch1: () => paintMap(paint.sketch(1), 0.9),
    sketch2: () => paintMap(paint.sketch(2), 0.9),
    photo: () => paintMap(paint.oldPhoto(), 0.5),
    clockface: () => paintMap(paint.clockFace(), 0.3),
    // the banker's lamp: green glass with its bulb shining through
    shade_green: () =>
      phys({ color: 0x14603a, roughness: 0.22, clearcoat: 0.8, side: THREE.DoubleSide, emissive: 0x1a8a48, emissiveIntensity: 0.36 }),

    glow_shade: () =>
      glowMaterial(
        lights,
        0xffb866,
        { uOn: on, uOff: { value: 0 } },
        `float pleat = 0.93 + 0.07 * vnoise(vWorld * 90.0);
         vec3 lit = uColor * (0.75 + 0.85 * facing) * 1.55 * pleat;
         vec3 unlit = vec3(0.045, 0.040, 0.042) * (0.5 + facing);
         gl_FragColor = vec4(mix(unlit, lit, uOn), 1.0);`,
      ),
    glow_moon: () =>
      glowMaterial(
        lights,
        0xffffff,
        { uOn: on, uOff: { value: 0 } },
        `vec3 n = normalize(vNormal);
         float maria = smoothstep(0.35, 0.68, fbm(n * 2.3 + 4.0));
         float shade = 0.58 + 0.34 * maria + 0.16 * (fbm(n * 11.0) - 0.5) + craters(n * 4.0) * 0.55 + craters(n * 11.0) * 0.3;
         vec3 tex = vec3(1.0, 0.95, 0.86) * clamp(shade, 0.12, 1.15);
         vec3 lit = tex * vec3(1.22, 1.0, 0.72) * (0.55 + 0.55 * facing);
         vec3 unlit = tex * vec3(0.055, 0.07, 0.12) * (0.4 + facing);
         gl_FragColor = vec4(mix(unlit, lit, uOn), 1.0);`,
      ),
    glow_bulb: () =>
      glowMaterial(
        lights,
        0xffc888,
        { uOn: on, uOff: { value: 0 } },
        `gl_FragColor = vec4(uColor * mix(0.05, 6.0, uOn), 1.0);`,
      ),
    glow_flame: () =>
      glowMaterial(
        lights,
        0xff9a3c,
        { uOn: on, uOff: { value: 0 } },
        `float f = 0.75 + 0.5 * vnoise(vec3(vWorld.xz * 31.0, uTime * 9.0));
         gl_FragColor = vec4(uColor * (2.5 + 5.0 * facing) * f, 1.0);`,
      ),
    glow_fairy: () =>
      glowMaterial(
        lights,
        0xffd59a,
        { uOn: on, uOff: { value: 0 } },
        `float tw = 0.65 + 0.35 * sin(uTime * 1.7 + hash13(floor(vWorld * 9.0)) * 40.0);
         gl_FragColor = vec4(uColor * 4.2 * tw, 1.0);`,
      ),
    glass: () =>
      // only the reflections are drawn, added on top of the view
      new THREE.MeshStandardMaterial({
        color: 0x000000,
        roughness: 0.03,
        metalness: 0,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        envMapIntensity: 0.8,
        side: THREE.DoubleSide,
      }),
  };

  return {
    get(name) {
      let material = cache.get(name);
      if (!material) {
        material = (factories[name] ?? (() => std({ color: 0xff00ff })))();
        material.name = name;
        cache.set(name, material);
      }
      return material;
    },
    setLamp(level) {
      on.value = level;
      const shade = cache.get("shade_green") as THREE.MeshPhysicalMaterial | undefined;
      if (shade) shade.emissiveIntensity = 0.36 * level;
    },
  };
}
