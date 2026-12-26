import * as THREE from "three";

export interface MaterialSpec {
  color: string;
  rough: number;
  metal: number;
  tex: string | null;
  emit: string | null;
  role?: string;
  normal?: string;
  nscale?: number;
}

/** Everything that brightens or dims the room. Shared by every material, so one write changes the whole scene. */
export const light = {
  /** Fairy lights and the pendant: 0 off, 1 on. */
  lamps: { value: 1 },
  uLamps: { value: new THREE.Vector3() },
  uNight: { value: new THREE.Vector3() },
  uFlash: { value: new THREE.Vector3() },
  flash: new THREE.Color(0, 0, 0),
};

const PI = Math.PI;
const LAMP_GAIN = 1.2 * PI;
const NIGHT_GAIN = 2.2 * PI;
const FLASH_GAIN = 9 * PI;

/** The three baked light layers, mixed fresh every frame. */
export function updateLight(fireFlicker: number) {
  light.uLamps.value.set(0.96, 1, 1.12).multiplyScalar(light.lamps.value * LAMP_GAIN);
  light.uNight.value.set(0.72, 0.96, 1.34).multiplyScalar(NIGHT_GAIN * (0.94 + 0.06 * fireFlicker));
  light.uFlash.value.set(light.flash.r, light.flash.g, light.flash.b).multiplyScalar(FLASH_GAIN);
}

export interface Atlas {
  lamps: THREE.Texture;
  night: THREE.Texture;
  flash: THREE.Texture;
  range: THREE.Vector3;
}

/** Adds baked light to a standard material and keeps reflections from glowing in dark corners. */
function addBakedLight(material: THREE.MeshStandardMaterial, atlas: Atlas) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      bakeLamps: { value: atlas.lamps },
      bakeNight: { value: atlas.night },
      bakeFlash: { value: atlas.flash },
      bakeRange: { value: atlas.range },
      uLamps: light.uLamps,
      uNight: light.uNight,
      uFlash: light.uFlash,
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 uv1;\nvarying vec2 vBake;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvBake = uv1;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec2 vBake;
        uniform sampler2D bakeLamps, bakeNight, bakeFlash;
        uniform vec3 bakeRange, uLamps, uNight, uFlash;`,
      )
      .replace(
        "#include <lights_fragment_maps>",
        `
        vec3 bL = texture2D(bakeLamps, vBake).rgb, bN = texture2D(bakeNight, vBake).rgb;
        float bF = texture2D(bakeFlash, vBake).r;
        vec3 baked = bL * bL * bakeRange.x * uLamps + bN * bN * bakeRange.y * uNight + bF * bF * bakeRange.z * uFlash;
        irradiance += baked;
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          vec3 seen = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
          radiance += seen * clamp( dot( baked, vec3( .333 ) ) * .55 + .12, 0., 1.4 ) * mix( 1., 2.6, metalnessFactor );
        #endif`,
      );
  };
  material.customProgramCacheKey = () => "baked";
}

export function buildMaterials(
  specs: Record<string, MaterialSpec>,
  textures: Map<string, THREE.Texture>,
): (name: string, atlas?: Atlas) => THREE.Material {
  const made = new Map<string, THREE.Material>();
  return (name, atlas) => {
    const key = `${name}|${atlas ? atlas.lamps.uuid : ""}`;
    const known = made.get(key);
    if (known) return known;
    const s = specs[name];
    let m: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
    if (s.role === "glass") {
      m = new THREE.MeshStandardMaterial({ color: 0x8fa3b5, roughness: 0.03, metalness: 0.4, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
    } else if (s.role === "crystal") {
      m = new THREE.MeshStandardMaterial({ color: 0xdfe9f2, roughness: 0.04, metalness: 0.7, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
    } else {
      const tint = !s.tex || name.startsWith("stick");
      m = new THREE.MeshStandardMaterial({
        color: tint ? s.color : "#ffffff",
        roughness: s.rough,
        metalness: s.metal,
        map: s.tex ? textures.get(s.tex)! : null,
        normalMap: s.normal ? textures.get(s.normal)! : null,
      });
      if (s.normal) m.normalScale.setScalar(s.nscale ?? 1);
      if (s.emit) m.emissive.set(s.emit);
      if (s.role === "water") Object.assign(m, { normalMap: textures.get("snow_n")!, metalness: 0.2 });
      if (name === "fizz") Object.assign(m, { transparent: true, opacity: 0.85, emissive: new THREE.Color("#a86a18") });
    }
    m.name = name;
    if (atlas) addBakedLight(m, atlas);
    made.set(key, m);
    return m;
  };
}
