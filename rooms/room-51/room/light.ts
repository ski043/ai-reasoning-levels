import * as THREE from "three";
import { LightProbeGenerator } from "three/examples/jsm/lights/LightProbeGenerator.js";

/**
 * All light in the room is path-traced in Blender and stored in three layers: lamps, fire and window.
 * The runtime only decides how much of each layer to show. That gives real bounced light that can still
 * be switched, flicker, and be blocked by a very large cat.
 */
export const GROUPS = ["lamps", "fire", "window"] as const;
export type Atlas = "shell" | "west" | "east" | "outside";

const ROOM_MIN = new THREE.Vector3(-4, 0, -3.2);
const ROOM_MAX = new THREE.Vector3(4, 3.6, 4.2);
const ENV_CENTRE = new THREE.Vector3(0.3, 1.65, 0.5);

/** Uniforms shared by reference with every material. */
export const roomLight = {
  /** Strength of lamps, fire and window. 1 = as baked. */
  mix: { value: new THREE.Vector3(1, 1, 1) },
  /** Colour of the window layer: turns to moonlight when the lamps are out. */
  moon: { value: new THREE.Color(1, 1, 1) },
  /** Where each layer mainly comes from. Used for relief on normal maps and for highlights. */
  from: { value: [new THREE.Vector3(0, 2.55, 0.4), new THREE.Vector3(3.3, 0.8, 0.1), new THREE.Vector3(0, 1.9, -4.4)] },
  glint: { value: [new THREE.Color(1.0, 0.76, 0.5).multiplyScalar(9), new THREE.Color(1.0, 0.44, 0.14).multiplyScalar(5), new THREE.Color(1.0, 0.82, 0.62).multiplyScalar(9)] },
  time: { value: 0 },
  /** The paper star from the gift throws spots of light on everything: position and strength. */
  star: { value: new THREE.Vector4(0, 2, 0, 0) },
};

const COMMON_FRAGMENT = /* glsl */ `
  uniform vec3 uMix;
  uniform vec3 uMoon;
  uniform vec3 uFrom[3];
  uniform vec3 uGlint[3];
  uniform vec4 uStar;
  uniform float uTime;
  varying vec3 vWorldPos;
  // Light through a turning lantern with star-shaped holes.
  vec3 starLight(vec3 n) {
    if (uStar.w <= 0.001) return vec3(0.0);
    vec3 d = vWorldPos - uStar.xyz;
    float dist = length(d);
    d /= dist;
    float a = uTime * 0.35;
    vec3 q = vec3(cos(a) * d.x - sin(a) * d.z, d.y, sin(a) * d.x + cos(a) * d.z);
    float row = floor((q.y * 0.5 + 0.5) * 11.0);
    float ringY = (row + 0.5) / 11.0 * 2.0 - 1.0;
    float count = max(3.0, floor(19.0 * sqrt(1.0 - ringY * ringY)));
    float turn = atan(q.z, q.x) / 6.28318 + 0.5 + row * 0.37;
    float col = floor(turn * count);
    vec2 p = vec2((fract(turn * count) - 0.5) * 2.0, (fract((q.y * 0.5 + 0.5) * 11.0) - 0.5) * 2.0);
    float seed = fract(sin(row * 17.3 + mod(col, count) * 41.7) * 437.5);
    float ang = atan(p.y, p.x) + seed * 6.28 + a * 2.0;
    float edge = 0.34 + 0.2 * seed + 0.15 * cos(ang * 5.0);
    float spot = 1.0 - smoothstep(edge - 0.10, edge + 0.05, length(p));
    vec3 tint = seed < 0.55 ? vec3(1.0, 0.74, 0.36) : seed < 0.78 ? vec3(1.0, 0.28, 0.2) : vec3(0.42, 0.95, 0.55);
    return tint * spot * uStar.w * max(0.0, dot(n, -d) * 0.8 + 0.2) / (0.6 + dist * dist * 0.12);
  }
  vec3 roomRadiance(vec3 viewDir, vec3 n, float rough) {
    #ifdef USE_ENVMAP
      vec3 r = normalize(mix(reflect(-viewDir, n), n, pow4(rough)));
      r = transformDirectionByInverseViewMatrix(r, viewMatrix);
      // The reflection was captured in the middle of the room: bend it so that it fits the walls from here.
      vec3 far = max((ROOM_MAX - vWorldPos) / r, (ROOM_MIN - vWorldPos) / r);
      float d = max(min(min(far.x, far.y), far.z), 0.0);
      vec3 dir = vWorldPos + r * d - ENV_CENTRE;
      return textureLod(envMap, dir, roughnessToMip(rough)).rgb * envMapIntensity;
    #else
      return vec3(0.0);
    #endif
  }
`
  .replace(/ROOM_MAX/g, glslVec(ROOM_MAX))
  .replace(/ROOM_MIN/g, glslVec(ROOM_MIN))
  .replace(/ENV_CENTRE/g, glslVec(ENV_CENTRE));

const GLINTS = /* glsl */ `
  for (int i = 0; i < 3; i++) {
    vec3 toLight = uFrom[i] - vWorldPos;
    float d2 = max(dot(toLight, toLight), 0.05);
    vec3 l = normalize((viewMatrix * vec4(toLight, 0.0)).xyz);
    float ndl = saturate(dot(geometryNormal, l));
    reflectedLight.directSpecular += ndl * uGlint[i] * (i == 2 ? uMoon : vec3(1.0)) * uMix[i] * seen[i] / d2 * BRDF_GGX(l, geometryViewDir, geometryNormal, material);
  }
`;

const LIGHTMAP_FRAGMENT = /* glsl */ `
  {
    vec3 gN = transformDirectionByInverseViewMatrix(nonPerturbedNormal, viewMatrix);
    vec3 dN = transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix);
    vec3 texel[3];
    texel[0] = texture2D(uLamps, vLightUv).rgb * uScale.x;
    texel[1] = texture2D(uFire, vLightUv).rgb * uScale.y;
    texel[2] = texture2D(uWindow, vLightUv).rgb * uScale.z * uMoon;
    vec3 seen;
    vec3 baked = vec3(0.0);
    for (int i = 0; i < 3; i++) {
      vec3 l = normalize(uFrom[i] - vWorldPos);
      // Lightmaps know nothing about normal maps. Compare how the light meets the smooth and the detailed surface.
      float relief = clamp((max(dot(dN, l), 0.0) + 0.42) / (max(dot(gN, l), 0.0) + 0.42), 0.35, 1.9);
      baked += texel[i] * uMix[i] * relief;
      seen[i] = smoothstep(0.004, 0.09, dot(texel[i], vec3(0.33)));
    }
    iblIrradiance = (baked + starLight(dN)) * PI;
    float open = smoothstep(0.0, 0.16, dot(texel[0] + texel[1] + texel[2], vec3(0.33)));
    radiance = roomRadiance(geometryViewDir, geometryNormal, material.roughness) * mix(0.12, 1.0, open);
    ${GLINTS}
  }
`;

const PROBE_FRAGMENT = /* glsl */ `
  {
    vec3 dN = transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix);
    iblIrradiance = max(shGetIrradianceAt(dN, uProbe), vec3(0.0)) + starLight(dN) * PI;
    radiance = roomRadiance(geometryViewDir, geometryNormal, material.roughness) * uShine;
    vec3 seen = vec3(1.0);
    ${GLINTS}
  }
`;

function glslVec(v: THREE.Vector3) {
  return `vec3(${v.toArray().map((x) => x.toFixed(4)).join(", ")})`;
}

const VERTEX = [
  ["#include <common>", "#include <common>\nvarying vec3 vWorldPos;\n"],
  [
    "#include <project_vertex>",
    `#include <project_vertex>
    vec4 roomPos = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      roomPos = instanceMatrix * roomPos;
    #endif
    vWorldPos = (modelMatrix * roomPos).xyz;`,
  ],
] as const;

export interface LightmapSet {
  textures: THREE.Texture[];
  scale: THREE.Vector3;
}

function baseUniforms(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.uMix = roomLight.mix;
  shader.uniforms.uMoon = roomLight.moon;
  shader.uniforms.uFrom = roomLight.from;
  shader.uniforms.uGlint = roomLight.glint;
  shader.uniforms.uStar = roomLight.star;
  shader.uniforms.uTime = roomLight.time;
  for (const [from, to] of VERTEX) shader.vertexShader = shader.vertexShader.replace(from, to);
  shader.fragmentShader = shader.fragmentShader.replace("#include <envmap_physical_pars_fragment>", `#include <envmap_physical_pars_fragment>\n${COMMON_FRAGMENT}`);
}

/** Makes a copy of `source` that is lit by the baked layers of one atlas. */
export function bakedMaterial(source: THREE.MeshStandardMaterial, maps: LightmapSet): THREE.MeshStandardMaterial {
  const material = source.clone();
  material.onBeforeCompile = (shader) => {
    baseUniforms(shader);
    shader.uniforms.uLamps = { value: maps.textures[0] };
    shader.uniforms.uFire = { value: maps.textures[1] };
    shader.uniforms.uWindow = { value: maps.textures[2] };
    shader.uniforms.uScale = { value: maps.scale };
    shader.vertexShader = shader.vertexShader
      .replace("varying vec3 vWorldPos;", "varying vec3 vWorldPos;\n#ifndef USE_UV1\nattribute vec2 uv1;\n#endif\nvarying vec2 vLightUv;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvLightUv = uv1;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uLamps;\nuniform sampler2D uFire;\nuniform sampler2D uWindow;\nuniform vec3 uScale;\nvarying vec2 vLightUv;")
      .replace("#include <lights_fragment_maps>", LIGHTMAP_FRAGMENT);
  };
  material.customProgramCacheKey = () => "room-baked";
  return material;
}

/** Makes a copy of `source` that is lit by a light probe, for things that move around. */
export function probeMaterial(source: THREE.MeshStandardMaterial, probe: RoomProbe, extra?: (shader: THREE.WebGLProgramParametersWithUniforms) => void, key = ""): THREE.MeshStandardMaterial {
  const material = source.clone();
  material.onBeforeCompile = (shader) => {
    baseUniforms(shader);
    shader.uniforms.uProbe = probe.uniform;
    shader.uniforms.uShine = probe.shine;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uProbe[9];\nuniform float uShine;")
      .replace("#include <lights_fragment_maps>", PROBE_FRAGMENT);
    extra?.(shader);
  };
  material.customProgramCacheKey = () => "room-probe" + key;
  return material;
}

/** The light that reaches one point, from every direction, kept separately for each layer. */
export class RoomProbe {
  readonly uniform = { value: Array.from({ length: 9 }, () => new THREE.Vector3()) };
  readonly shine = { value: 1 };
  readonly #layers = GROUPS.map(() => Array.from({ length: 9 }, () => new THREE.Vector3()));
  readonly position: THREE.Vector3;

  constructor(position: THREE.Vector3) {
    this.position = position;
  }

  async capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.CubeCamera, target: THREE.WebGLCubeRenderTarget) {
    const before = roomLight.mix.value.clone();
    const colour = roomLight.moon.value.clone();
    roomLight.moon.value.set(1, 1, 1);
    for (let i = 0; i < GROUPS.length; i++) {
      roomLight.mix.value.set(0, 0, 0).setComponent(i, 1);
      camera.position.copy(this.position);
      camera.update(renderer, scene);
      const probe = await LightProbeGenerator.fromCubeRenderTarget(renderer, target);
      probe.sh.coefficients.forEach((c, k) => this.#layers[i][k].copy(c));
    }
    roomLight.mix.value.copy(before);
    roomLight.moon.value.copy(colour);
  }

  update() {
    const mix = roomLight.mix.value;
    const { r, g, b } = roomLight.moon.value;
    this.uniform.value.forEach((out, k) => {
      const window = this.#layers[2][k];
      out.set(window.x * r, window.y * g, window.z * b).multiplyScalar(mix.z);
      out.addScaledVector(this.#layers[0][k], mix.x).addScaledVector(this.#layers[1][k], mix.y);
    });
  }

  /** Average light arriving here, as a colour. */
  ambient(into: THREE.Color): THREE.Color {
    const c = this.uniform.value[0];
    return into.setRGB(Math.max(0, c.x), Math.max(0, c.y), Math.max(0, c.z)).multiplyScalar(0.282);
  }
}

/** Reflections of the room, captured once with the lamps on and once with the lamps off. */
export class Reflections {
  readonly #pmrem: THREE.PMREMGenerator;
  readonly #targets: { cube: THREE.WebGLCubeRenderTarget; env: THREE.Texture }[] = [];
  readonly placeholder: THREE.Texture;
  /** The sharp version, for crystals and glass. */
  readonly cube = { value: null as THREE.CubeTexture | null };

  constructor(renderer: THREE.WebGLRenderer) {
    this.#pmrem = new THREE.PMREMGenerator(renderer);
    this.placeholder = this.#pmrem.fromScene(new THREE.Scene()).texture;
  }

  capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, index: 0 | 1) {
    const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const camera = new THREE.CubeCamera(0.05, 300, cube);
    camera.position.copy(ENV_CENTRE);
    camera.update(renderer, scene);
    this.#targets[index] = { cube, env: this.#pmrem.fromCubemap(cube.texture).texture };
  }

  use(materials: Iterable<THREE.Material>, index: 0 | 1) {
    const target = this.#targets[index];
    if (!target) return;
    this.cube.value = target.cube.texture;
    for (const material of materials) if (material instanceof THREE.MeshStandardMaterial) material.envMap = target.env;
  }

  dispose() {
    this.#targets.forEach((t) => (t.cube.dispose(), t.env.dispose()));
    this.placeholder.dispose();
    this.#pmrem.dispose();
  }
}
