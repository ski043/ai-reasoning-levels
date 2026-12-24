import * as THREE from "three";
import { SEA, seaUniforms } from "./shared";

export type LightMaps = { lens: THREE.Texture; lamps: THREE.Texture; ocean: THREE.Texture };

/** The room is lit by three baked maps: the great lamp, the small lamps and the sea. */
const BAKED_PARS = /* glsl */ `
varying vec2 vLight; varying vec3 vWorld;
uniform sampler2D mapLens, mapLamps, mapOcean;
${SEA}
vec3 baked(sampler2D m, float range) { vec3 c = texture2D(m, vLight).rgb; return c * c * range; }
`;

const BAKED_LIGHT = /* glsl */ `
#include <lights_fragment_maps>
{
  vec3 toLamp = vec3(0., LAMP_Y, 0.) - vWorld; float dl = length(toLamp); toLamp /= dl;
  vec3 V = normalize(uCam - vWorld);
  vec3 N = inverseTransformDirection(normal, viewMatrix), G = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
  vec3 byLens = baked(mapLens, 6.), byLamps = baked(mapLamps, 3.), bySea = baked(mapOcean, 1.);
  // The bake knows nothing of the bumps; lean its light by how each bump faces the lamp.
  byLens *= clamp((dot(N, toLamp) + .35) / max(.2, dot(G, toLamp) + .35), .35, 1.8);
  bySea *= clamp(1. + dot(N - G, normalize(vec3(vWorld.x, .4, vWorld.z))) * .9, .4, 1.7);
  // Prisms throw slow bright bands around the room as the optic turns.
  float az = atan(-vWorld.z, vWorld.x) - uBeam, el = asin(clamp(-toLamp.y, -1., 1.));
  float bands = .5 + .5 * cos(az * 4.); bands = .62 + .75 * bands * bands * bands;
  float fine = .5 + .5 * sin(el * 46. + sin(az * 8.) * 1.4); bands *= .90 + .20 * fine;
  vec3 light = byLens * bands * uLamp + byLamps * uSmall + bySea * (.62 + .5 * uDark);
  // Her light comes in through the glass on the side where she is.
  vec2 vd = normalize(uVisitor.xz); float near = .5 + .5 * dot(normalize(vWorld.xz + vd * 2.2), vd);
  light += uVisitorColor * dot(bySea, vec3(.5, .5, .5)) * uVisitor.w * (.25 + 2.4 * near * near * near);
  reflectedLight.indirectDiffuse += light * diffuseColor.rgb * (1. - metalnessFactor);
  // Reflections: no light on the surface, nothing to reflect.
  float lum = dot(light, vec3(.3, .5, .2));
  iblIrradiance = vec3(0.);
  radiance *= mix(vec3(.05, .13, .18), vec3(1.), .85 * uLamp + .15 * uSmall) * smoothstep(-.02, .32, lum + .10 * uDark);
  radiance += uVisitorColor * uVisitor.w * near * near * .10;
  float nl = max(dot(N, toLamp), 0.);
  float open = smoothstep(.15, .9, dot(byLens, vec3(.33)) * dl * dl * .12 / max(nl, .15));
  vec3 lv = normalize((viewMatrix * vec4(toLamp, 0.)).xyz);
  vec3 dNx = dFdx(N), dNy = dFdy(N);
  material.roughness = sqrt(material.roughness * material.roughness + min(.45, 1.6 * (dot(dNx, dNx) + dot(dNy, dNy))));   // calm the sparkle of small bumps
  reflectedLight.directSpecular += LAMPLIGHT * uLamp * open * nl * min(BRDF_GGX(lv, geometryViewDir, normal, material), vec3(2.6)) * 5.5 / (dl * dl) * bands;
}
`;

export function makeBaked(maps: LightMaps) {
  return (material: THREE.MeshStandardMaterial, extra?: { loose?: boolean; vertex?: string; pars?: string; map?: string; emissive?: string; uniforms?: Record<string, THREE.IUniform> }) => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, seaUniforms, extra?.uniforms, {
        mapLens: { value: maps.lens },
        mapLamps: { value: maps.lamps },
        mapOcean: { value: maps.ocean },
      });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 uv1; varying vec2 vLight; varying vec3 vWorld;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvLight = uv1; vWorld = (modelMatrix * vec4(transformed, 1.)).xyz;" + (extra?.vertex ?? ""));
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${BAKED_PARS}\n${extra?.pars ?? ""}`)
        .replace("#include <lights_fragment_maps>", extra?.loose ? BAKED_LIGHT.replace(/baked\(mapLens, 6\.\)/, "vec3(.62, .43, .24)").replace(/baked\(mapLamps, 3\.\)/, "vec3(.05, .03, .015)").replace(/baked\(mapOcean, 1\.\)/, "vec3(.012, .05, .075)") : BAKED_LIGHT);
      if (extra?.map) shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", extra.map);
      if (extra?.emissive)
        shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", extra.emissive);
      // One packed texture holds the bumps (rg) and the roughness (b).
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <roughnessmap_fragment>", `float roughnessFactor = roughness;\n#ifdef USE_NORMALMAP\nroughnessFactor *= texture2D(normalMap, vNormalMapUv).b * 2.;\n#endif`)
        .replace("#include <normal_fragment_maps>", THREE.ShaderChunk.normal_fragment_maps.replace("texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;", "vec3(texture2D(normalMap, vNormalMapUv).xy * 2. - 1., 0.); mapN.z = sqrt(max(.05, 1. - dot(mapN.xy, mapN.xy)));"));
    };
    material.customProgramCacheKey = () => `baked:${!!extra?.loose}${extra?.vertex ?? ""}${extra?.map ?? ""}${extra?.emissive ?? ""}`;
    return material;
  };
}

type Surface = { map?: string; bumps?: string; repeat?: number; bump?: number; rough?: number; metal?: number; env?: number; color?: number; vertex?: boolean; side?: THREE.Side };

/** What each material name from the Blender files looks like. `repeat`: metres one texture tile covers. */
export const SURFACES: Record<string, Surface> = {
  wood: { map: "wood", repeat: 0.9, bump: 0.5, rough: 0.66, env: 0.7 },
  floor: { map: "floor", repeat: 1, bump: 0.7, rough: 0.6, env: 0.7 },
  paint: { map: "paint", repeat: 0.8, bump: 0.5, rough: 0.66, env: 0.8 },
  iron: { map: "iron", repeat: 0.5, bump: 0.7, rough: 0.5, env: 1 },
  brass: { map: "brass", repeat: 0.6, bump: 0.35, rough: 0.5, metal: 1, env: 1.55 },
  copper: { map: "brass", repeat: 0.5, bump: 0.35, rough: 0.5, metal: 1, env: 1.3, color: 0xe08a62 },
  leather: { map: "leather", repeat: 0.55, bump: 0.28, rough: 0.72, env: 0.8 },
  leather2: { bump: 0, rough: 0.6, env: 0.5, color: 0xb0977a },
  linen: { map: "linen", repeat: 0.5, bump: 0.6, rough: 0.5, env: 0.15 },
  wool: { map: "wool", repeat: 0.34, bump: 1, rough: 0.5, env: 0.1 },
  rug: { map: "rug", repeat: 1, bump: 0.8, rough: 0.5, env: 0.08 },
  marble: { map: "marble", repeat: 0.8, bump: 0, rough: 0.35, env: 1 },
  crust: { map: "crust", repeat: 0.8, bump: 1.2, rough: 0.5, env: 0.3 },
  paper: { rough: 0.95, env: 0.1, color: 0xe6d8b8 },
  enamel: { rough: 0.16, env: 1, side: THREE.DoubleSide },
  oilskin: { bumps: "leather", repeat: 0.8, bump: 0.7, rough: 0.42, env: 0.8, color: 0xd9c9a0, side: THREE.DoubleSide },
};
