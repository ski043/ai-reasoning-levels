/**
 * Surfaces lit by the light that was baked in Blender.
 *
 * The room has no real-time lamps. Every surface reads how much light the
 * room's lamps give it and how much falls in from the sea, either from the two
 * lightmaps or, for small parts, from two vertex attributes. That keeps the
 * light switch and the golden eye free to change either one at any time.
 */
import * as THREE from "three";
import type { Artwork } from "./artwork";
import type { Uniforms } from "./shared";
import type { Surface } from "./surfaces";

export type LightBake = { lamps: THREE.Texture; sea: THREE.Texture; lampsScale: number; seaScale: number };
export type LightMode = "map" | "vert";

type Look = {
  rough?: number;
  metal?: number;
  /** Strength of reflections. */
  env?: number;
  sheen?: number;
  coat?: number;
};

const LOOKS: Record<string, Look> = {
  floor: { env: 0.9 },
  ceiling: { rough: 0.45, env: 0.35 },
  beam: { rough: 0.5, env: 0.5 },
  wood: { rough: 0.3, env: 0.8 },
  wood_panel: { rough: 0.36, env: 0.7 },
  wallpaper: { env: 0.8 },
  reveal: { env: 1 },
  brass: { env: 1.5 },
  bronze: { env: 1.3 },
  copper: { env: 1.3 },
  iron: { env: 0.9 },
  velvet_green: { rough: 0.9, sheen: 0x6fd6b4, env: 0.2 },
  velvet_red: { rough: 0.9, sheen: 0xff7a6a, env: 0.2 },
  linen: { rough: 0.92, env: 0.25 },
  duvet: { rough: 0.9, env: 0.25 },
  blanket: { rough: 0.95, env: 0.15 },
  rug: { rough: 0.97, env: 0.1 },
  paper: { rough: 0.85, env: 0.3 },
  leather: { rough: 0.45, env: 0.6 },
  ivory: { rough: 0.3 },
  button_red: { rough: 0.16, coat: 1 },
  black: { rough: 0.3 },
  porcelain: { rough: 0.1, env: 1.2 },
  rope: { rough: 0.85, env: 0.3 },
  book0: { rough: 0.65, env: 0.4 },
  book1: { rough: 0.65, env: 0.4 },
  book2: { rough: 0.65, env: 0.4 },
  book3: { rough: 0.65, env: 0.4 },
  book4: { rough: 0.65, env: 0.4 },
  lamp_glass: { rough: 0.35 },
  lamp_shade: { rough: 0.9, env: 0.1 },
  lamp_green: { rough: 0.08, env: 1.2 },
  corridor: { rough: 0.05 },
  paint_hill: { rough: 0.55, env: 0.3 },
  chart: { rough: 0.6, env: 0.3 },
  photo: { rough: 0.3, env: 0.5 },
  plaque_button: { rough: 0.3, metal: 0.55 },
  plaque_lamps: { rough: 0.3, metal: 0.55 },
  plaque_door: { rough: 0.3, metal: 0.55 },
  slate: { rough: 0.8, env: 0.2 },
  tidecal: { rough: 0.7, env: 0.2 },
  ledger_page: { rough: 0.8, env: 0.1 },
  clock_face: { rough: 0.25, env: 0.4 },
  gauge_face: { rough: 0.25, env: 0.4 },
};

const DECLARATIONS = /* glsl */ `
uniform float uLamps;
uniform float uSeaGain;
uniform float uEyeMix;
uniform float uLampsScale;
uniform float uSeaScale;
uniform float uEnvBoost;
uniform vec3 uEyeColor;
uniform vec3 uNight;
#ifdef ROOM_VERTEX_LIGHT
  varying vec3 vLampsV;
  varying vec3 vSeaV;
#else
  uniform sampler2D uSeaMap;
#endif
`;

const BAKED_LIGHT = /* glsl */ `
#if defined( RE_IndirectDiffuse )
  #ifdef ROOM_VERTEX_LIGHT
    vec3 roomLamps = vLampsV;
    vec3 roomSea = vSeaV;
  #else
    vec3 roomLamps = pow( texture2D( lightMap, vLightMapUv ).rgb, vec3( 2.2 ) ) * uLampsScale;
    vec3 roomSea = pow( texture2D( uSeaMap, vLightMapUv ).rgb, vec3( 2.2 ) ) * uSeaScale;
  #endif
  float seaLuma = dot( roomSea, vec3( 0.2126, 0.7152, 0.0722 ) );
  roomSea = mix( roomSea, seaLuma * 2.2 * uEyeColor, uEyeMix ) * uSeaGain;
  vec3 roomLight = roomLamps * uLamps + roomSea;
  irradiance += ( roomLight + uNight ) * PI;
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  // reflections fade where the baked light says this spot lies in shadow
  // (metal keeps more of its reflection: small fittings that pass into other parts would blotch black)
  float roomShade = clamp( dot( roomLight, vec3( 0.34 ) ) * 1.6, mix( 0.07, 0.3, metalnessFactor ), 1.0 ) * uEnvBoost;
  radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * roomShade;
  // metal has no diffuse colour: without this, brass beside a lamp would not know the lamp is there.
  // Eased off where the light is strong, so that a fitting right under a bulb keeps its colour.
  radiance += roomLight / ( 1.0 + dot( roomLight, vec3( 0.34 ) ) * 1.6 ) * metalnessFactor * 0.55;
  #ifdef USE_CLEARCOAT
    clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) * roomShade;
  #endif
#endif
`;

export function createMaterials(uniforms: Uniforms, surfaces: Record<string, Surface>, art: Artwork, bake: LightBake) {
  const cache = new Map<string, THREE.MeshStandardMaterial>();
  bake.lamps.channel = 1;
  bake.sea.channel = 1;

  function create(name: string, mode: LightMode) {
    const look = LOOKS[name] ?? {};
    const surface = surfaces[name];
    const map = surface?.map ?? art.maps[name] ?? null;
    const physical = look.sheen !== undefined || look.coat !== undefined;
    const material: THREE.MeshStandardMaterial = physical ? new THREE.MeshPhysicalMaterial() : new THREE.MeshStandardMaterial();
    material.name = name;
    material.map = map;
    material.roughness = surface?.orm ? 1 : (look.rough ?? 0.6);
    material.metalness = surface?.orm ? 1 : (look.metal ?? 0);
    if (surface?.orm) {
      material.roughnessMap = surface.orm;
      material.metalnessMap = surface.orm;
    }
    if (material instanceof THREE.MeshPhysicalMaterial) {
      if (look.sheen !== undefined) {
        material.sheen = 0.55;
        material.sheenColor.set(look.sheen);
        material.sheenRoughness = 0.42;
      }
      if (look.coat !== undefined) {
        material.clearcoat = look.coat;
        material.clearcoatRoughness = 0.06;
      }
    }
    if (name === "corridor" || name.startsWith("lamp_")) {
      material.emissive.set(0xffffff);
      material.emissiveMap = map;
      if (name === "corridor") material.color.set(0x111111);
    }
    if (name === "ceiling") {
      material.emissive.set(0xffffff);
      material.emissiveMap = art.ceilingGlow;
      material.emissiveIntensity = 0;
    }
    if (mode === "map") material.lightMap = bake.lamps;
    else material.defines = { ...material.defines, ROOM_VERTEX_LIGHT: "" };

    const envBoost = { value: look.env ?? 1 };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        uLamps: uniforms.uLamps,
        uSeaGain: uniforms.uSeaGain,
        uEyeMix: uniforms.uEyeMix,
        uEyeColor: uniforms.uEyeColor,
        uNight: uniforms.uNight,
        uEnvBoost: envBoost,
        uSeaMap: { value: bake.sea },
        uLampsScale: { value: bake.lampsScale },
        uSeaScale: { value: bake.seaScale },
      });
      if (mode === "vert") {
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nattribute vec3 _lamps;\nattribute vec3 _sea;\nvarying vec3 vLampsV;\nvarying vec3 vSeaV;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLampsV = _lamps;\nvSeaV = _sea;");
      }
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${DECLARATIONS}`)
        .replace("#include <lights_fragment_maps>", BAKED_LIGHT);
    };
    material.customProgramCacheKey = () => `room-${mode}`;
    return material;
  }

  const glowWarm = new THREE.Color(1.0, 0.86, 0.72);
  const glowAlive = new THREE.Color(0.06, 0.85, 0.95);
  const colour = new THREE.Color();

  return {
    /** `living` marks the jellyfish of the chandelier, which shine on their own. */
    get(name: string, mode: LightMode, living = false) {
      const key = `${name}:${mode}:${living}`;
      let material = cache.get(key);
      if (!material) {
        material = create(name, mode);
        material.userData.living = living;
        cache.set(key, material);
      }
      return material;
    },
    /** Follows the light switch with everything that shines. */
    update(time: number) {
      const lamps = uniforms.uLamps.value;
      for (const material of cache.values()) {
        const name = material.name;
        if (name === "lamp_glass") {
          if (material.userData.living) {
            const pulse = 0.55 + 0.2 * Math.sin(time * 1.3) + 0.1 * Math.sin(time * 2.9);
            colour.copy(glowAlive).multiplyScalar(pulse * (1 - lamps));
            material.emissive.copy(glowWarm).multiplyScalar(lamps * 1.7).add(colour);
          } else {
            material.emissive.copy(glowWarm).multiplyScalar(lamps * 2.4 + 0.015);
          }
        } else if (name === "lamp_shade") {
          material.emissive.copy(glowWarm).multiplyScalar(lamps * 0.85 + 0.012);
        } else if (name === "lamp_green") {
          material.emissive.copy(glowWarm).multiplyScalar(lamps * 0.3 + 0.02);
        } else if (name === "corridor") {
          material.emissiveIntensity = 0.6;
        } else if (name === "ceiling") {
          material.emissiveIntensity = Math.max(0, 1 - lamps * 1.6) * 0.75;
        }
      }
    },
    dispose() {
      for (const material of cache.values()) material.dispose();
    },
  };
}

export type Materials = ReturnType<typeof createMaterials>;

/** Panes of glass: nearly invisible head-on, bright with the room at a slant. */
export function createGlass(uniforms: Uniforms, reflection: { value: THREE.CubeTexture | null }, strength: number, tint: number) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uRoom: reflection,
      uLamps: uniforms.uLamps,
      uTime: uniforms.uTime,
      uStrength: { value: strength },
      uTint: { value: new THREE.Color(tint) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec4 world = modelMatrix * vec4( position, 1.0 );
        vWorld = world.xyz;
        vNormal = normalize( mat3( modelMatrix ) * normal );
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform samplerCube uRoom;
      uniform float uLamps;
      uniform float uTime;
      uniform float uStrength;
      uniform vec3 uTint;
      varying vec3 vWorld;
      varying vec3 vNormal;

      float hash( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 43758.5453 ); }
      float noise( vec2 p ) {
        vec2 i = floor( p ), f = fract( p );
        f = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + 1.0 ), f.x ), f.y );
      }

      void main() {
        vec3 view = normalize( vWorld - cameraPosition );
        vec3 n = normalize( vNormal );
        if ( dot( n, view ) > 0.0 ) n = -n;
        float fresnel = 0.035 + 0.965 * pow( 1.0 - max( dot( -view, n ), 0.0 ), 4.0 );
        vec3 mirrored = textureCube( uRoom, reflect( view, n ) * vec3( -1.0, 1.0, 1.0 ) ).rgb;
        float smudge = noise( vWorld.xy * 3.1 ) * noise( vWorld.yz * 7.7 + 3.0 );
        vec3 colour = mirrored * ( fresnel + smudge * 0.025 ) * uStrength * mix( 0.12, 1.0, uLamps );
        colour += uTint * fresnel * 0.3;
        gl_FragColor = vec4( colour, clamp( fresnel * 0.5 * uStrength, 0.0, 0.6 ) );
      }
    `,
  });
}
