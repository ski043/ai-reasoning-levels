import * as THREE from "three";
import * as tex from "./textures";

/*
 * The room's light was path traced ahead of time in three layers: lamps, fire and
 * moon. Light adds up, so the page can mix the layers live: the switch fades the
 * lamps and the fire flickers, and every soft shadow stays correct.
 */

export interface Bake {
  uniforms: {
    uLamps: { value: THREE.Texture };
    uFire: { value: THREE.Texture };
    uMoon: { value: THREE.Texture };
    uMix: { value: THREE.Vector3 };
    uTintLamps: { value: THREE.Color };
    uTintFire: { value: THREE.Color };
    uTintMoon: { value: THREE.Color };
  };
  scale: THREE.Vector3;
}

export async function loadBake(scales: Record<string, number>): Promise<Bake> {
  const loader = new THREE.TextureLoader();
  const load = async (name: string) => {
    const t = await loader.loadAsync(`/room/light_${name}.webp`);
    t.flipY = false;
    t.channel = 1;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const [lamps, fire, moon] = await Promise.all([load("lamps"), load("fire"), load("moon")]);
  return {
    uniforms: {
      uLamps: { value: lamps },
      uFire: { value: fire },
      uMoon: { value: moon },
      uMix: { value: new THREE.Vector3(1, 1, 1) },
      uTintLamps: { value: new THREE.Color(1, 1, 1) },
      uTintFire: { value: new THREE.Color(1, 1, 1) },
      uTintMoon: { value: new THREE.Color(1, 1, 1) },
    },
    scale: new THREE.Vector3(scales.lamps, scales.fire, scales.moon),
  };
}

/** Lit by the baked light and by reflections only; the real-time lights pass it by. */
function useBake(material: THREE.MeshStandardMaterial, bake: Bake) {
  material.lightMap = bake.uniforms.uLamps.value;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, bake.uniforms, { uBakeScale: { value: bake.scale } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRoomPos;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvRoomPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uLamps, uFire, uMoon;
        uniform vec3 uMix, uBakeScale, uTintLamps, uTintFire, uTintMoon;
        varying vec3 vRoomPos;`,
      )
      .replace(
        "#include <lights_fragment_begin>",
        `vec3 geometryPosition = - vViewPosition;
        vec3 geometryNormal = normal;
        vec3 geometryViewDir = normalize( vViewPosition );
        vec3 geometryClearcoatNormal = vec3( 0.0 );
        material.dfg = textureLod( dfgLUT, vec2( material.roughness, saturate( dot( geometryNormal, geometryViewDir ) ) ), 0.0 ).rg;
        vec3 irradiance = vec3( 0.0 );
        vec3 radiance = vec3( 0.0 );
        vec3 clearcoatRadiance = vec3( 0.0 );`,
      )
      .replace(
        "#include <lights_fragment_maps>",
        `vec3 bakeL = pow( texture2D( uLamps, vLightMapUv ).rgb, vec3( 2.2 ) ) * uBakeScale.x * uMix.x * uTintLamps;
        vec3 bakeF = pow( texture2D( uFire, vLightMapUv ).rgb, vec3( 2.2 ) ) * uBakeScale.y * uMix.y * uTintFire;
        vec3 bakeM = pow( texture2D( uMoon, vLightMapUv ).rgb, vec3( 2.2 ) ) * uBakeScale.z * uMix.z * uTintMoon;
        vec3 baked = bakeL + bakeF + bakeM;
        irradiance = baked * PI;
        #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
        {
          vec3 rv = reflect( - geometryViewDir, geometryNormal );
          rv = normalize( mix( rv, geometryNormal, pow4( material.roughness ) ) );
          vec3 dir = transformDirectionByInverseViewMatrix( rv, viewMatrix );
          vec3 lo = vec3( -4.5, 0.0, -3.6 ), hi = vec3( 4.5, 4.4, 3.6 );
          // Inside the room, bend the reflection so it matches where things really are.
          if ( all( greaterThan( vRoomPos, lo - 0.05 ) ) && all( lessThan( vRoomPos, hi + 0.05 ) ) ) {
            vec3 t = max( ( hi - vRoomPos ) / dir, ( lo - vRoomPos ) / dir );
            float d = min( t.x, min( t.y, t.z ) );
            dir = normalize( vRoomPos + dir * d - vec3( 0.0, 1.9, 0.0 ) );
          }
          float occlusion = clamp( dot( baked, vec3( 1.4 ) ) + 0.12, 0.0, 1.0 );
          radiance = textureLod( envMap, envMapRotation * dir, roughnessToMip( material.roughness ) ).rgb * envMapIntensity * occlusion;
        }
        #endif`,
      );
  };
  material.customProgramCacheKey = () => "baked";
}

interface Spec {
  color?: number;
  map?: () => THREE.Texture;
  roughness: number;
  metalness?: number;
  env?: number;
}

export interface Materials {
  baked: (name: string) => THREE.MeshStandardMaterial;
  moving: (name: string) => THREE.Material;
  /** Materials that shine by themselves, with the brightness they have when lit. */
  glows: { material: THREE.MeshStandardMaterial; lit: number; dark: number; group: "lamps" | "always" }[];
}

export function createMaterials(bake: Bake, rugSize: number[], rugCentre: number[]): Materials {
  const maps = new Map<string, THREE.Texture>();
  const once = (key: string, make: () => THREE.Texture) => () => {
    if (!maps.has(key)) maps.set(key, make());
    return maps.get(key)!;
  };
  const walnut = once("walnut", () => tex.wood("#4b2a18", 3));
  const specs: Record<string, Spec> = {
    wallpaper: { map: once("wallpaper", tex.wallpaper), roughness: 0.72, env: 0.35 },
    walnut: { map: walnut, roughness: 0.34, env: 0.55 },
    floor: { map: once("floor", tex.herringbone), roughness: 0.27, env: 0.55 },
    ceiling: { map: once("ceiling", tex.ceiling), roughness: 0.9, env: 0.15 },
    plaster: { map: once("plaster", () => tex.stone("#c2b49c", 4)), roughness: 0.9, env: 0.15 },
    brass: { color: 0xd8a95a, roughness: 0.27, metalness: 1, env: 1.1 },
    gold: { color: 0xf3c56e, roughness: 0.22, metalness: 1, env: 1.2 },
    iron: { color: 0x2c2a2c, roughness: 0.42, metalness: 0.75, env: 0.6 },
    velvet: { map: once("velvet", () => tex.weave("#7e1226", 5, 0.1, 0.35)), roughness: 0.8, env: 0.18 },
    velvet_teal: { map: once("teal", () => tex.weave("#135457", 6, 0.1, 0.35)), roughness: 0.8, env: 0.18 },
    linen: { map: once("linen", () => tex.weave("#dbd1bd", 7, 0.09, 0.3)), roughness: 0.85, env: 0.2 },
    knit: { map: once("knit", tex.knit), roughness: 0.9, env: 0.1 },
    stone: { map: once("stone", () => tex.stone("#8d8175", 12)), roughness: 0.85, env: 0.15 },
    towerstone: { map: once("ashlar", tex.ashlar), roughness: 0.9, env: 0.1 },
    soot: { map: once("soot", () => tex.stone("#16110f", 13)), roughness: 0.95, env: 0.02 },
    rug: { map: once("rug", () => tex.rug(rugSize[0], rugSize[1], rugCentre[2])), roughness: 0.95, env: 0.08 },
    paint: { color: 0xffffff, roughness: 0.6, env: 0.25 },
    leather: { map: once("leather", () => tex.stone("#5c2a1c", 14, 0.25)), roughness: 0.45, env: 0.35 },
    snow: { color: 0xe8eefc, roughness: 0.65, env: 0.25 },
    marble: { map: once("marble", () => tex.stone("#b9b0a6", 15, 0.6)), roughness: 0.14, env: 0.55 },
    lacquer: { color: 0x14141a, roughness: 0.14, env: 0.8 },
    porcelain: { color: 0xeae6dc, roughness: 0.18, env: 0.5 },
    bark: { map: once("bark", () => tex.wood("#2c180c", 17)), roughness: 0.9, env: 0.05 },
    paper: { map: once("paper", () => tex.weave("#e3d3ac", 18, 0.05, 0.3)), roughness: 0.85, env: 0.1 },
    dial: { color: 0xeddcb4, roughness: 0.3, env: 0.4 },
    bottle: { color: 0x123d22, roughness: 0.07, metalness: 0.35, env: 1.4 },
    glass: { color: 0xbfd8e0, roughness: 0.03, env: 1.6 },
    shade: { map: once("shadecloth", () => tex.weave("#b98a55", 41, 0.35, 0.12)), roughness: 0.8, env: 0.1 },
    greenglass: { color: 0x0d5a32, roughness: 0.2, env: 0.6 },
    bulb: { color: 0x8a6a44, roughness: 0.4 },
    milkglass: { color: 0xd8c8a0, roughness: 0.3 },
  };

  const glows: Materials["glows"] = [];
  const bakedCache = new Map<string, THREE.MeshStandardMaterial>();
  const movingCache = new Map<string, THREE.Material>();

  const build = (name: string) => {
    const spec = specs[name] ?? specs.paint;
    return new THREE.MeshStandardMaterial({
      name,
      color: spec.color ?? 0xffffff,
      map: spec.map?.() ?? null,
      roughness: spec.roughness,
      metalness: spec.metalness ?? 0,
      envMapIntensity: spec.env ?? 0.4,
      vertexColors: true,
    });
  };

  return {
    glows,
    baked(name) {
      let material = bakedCache.get(name);
      if (!material) {
        material = build(name);
        useBake(material, bake);
        bakedCache.set(name, material);
      }
      return material;
    },
    moving(name) {
      let material = movingCache.get(name);
      if (material) return material;
      const made = build(name);
      const glow = (color: number, lit: number, dark: number, group: "lamps" | "always") => {
        made.emissive.setHex(color);
        made.emissiveMap = made.map; // cloth shows its weave when the bulb is behind it
        made.emissiveIntensity = lit;
        glows.push({ material: made, lit, dark, group });
      };
      if (name === "shade") {
        glow(0xffa24a, 1.9, 0.02, "lamps");
        made.side = THREE.DoubleSide;
      }
      if (name === "greenglass") {
        glow(0x1fbf66, 0.14, 0.008, "lamps");
        made.side = THREE.DoubleSide;
      }
      if (name === "bulb") glow(0xffa347, 1.15, 0.05, "lamps");
      if (name === "glass") {
        made.transparent = true;
        made.opacity = 0.22;
        made.depthWrite = false;
        made.side = THREE.DoubleSide;
      }
      if (name === "gold") made.side = THREE.DoubleSide; // the gramophone horn
      material = made;
      movingCache.set(name, material);
      return material;
    },
  };
}
