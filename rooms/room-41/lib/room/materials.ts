import {
  AddEquation,
  Color,
  CustomBlending,
  DoubleSide,
  Euler,
  FrontSide,
  MeshStandardMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  Vector3,
  type Side,
  type Texture,
  type WebGLCubeRenderTarget,
  type WebGLRenderer,
} from "three";
import { loadTexture, type Progress } from "./assets";
import { GLSL_NOISE, GLSL_SEA, GLSL_UNIFORMS, GLSL_WAVES, LENS, LIGHT_RANGE, lightMaps, world } from "./world";

/** The browser's side of the palette in blender/lib.py. */
interface Paint {
  color: [number, number, number];
  metal?: number;
  rough: number;
  c?: string;
  n?: string;
  r?: string;
  bump?: number;
  side?: Side;
  /** Fabric catches light at grazing angles. */
  fuzz?: number;
}

const PAINTS: Record<string, Paint> = {
  walnut: { color: [1, 1, 1], rough: 1, c: "walnut_c", n: "walnut_n", r: "walnut_r", bump: 0.55 },
  floor: { color: [1, 1, 1], rough: 0.92, c: "floor_c", n: "floor_n", r: "floor_r", bump: 0.6 },
  iron: { color: [0.022, 0.05, 0.046], rough: 0.42, n: "cast_n", bump: 0.35 },
  cast: { color: [0.018, 0.018, 0.02], rough: 0.62, n: "cast_n", bump: 0.6 },
  brass: { color: [0.83, 0.56, 0.24], metal: 1, rough: 0.5, r: "metal_r" },
  bronze: { color: [0.36, 0.24, 0.13], metal: 1, rough: 0.8, r: "metal_r" },
  steel: { color: [0.56, 0.57, 0.58], metal: 1, rough: 0.6, r: "metal_r" },
  linen: { color: [0.86, 0.82, 0.74], rough: 0.92, c: "linen_c", n: "linen_n", bump: 0.5, fuzz: 0.25 },
  wool: { color: [0.74, 0.43, 0.1], rough: 0.95, c: "knit_c", n: "knit_n", bump: 1, fuzz: 0.5 },
  velvet: { color: [0.03, 0.105, 0.115], rough: 0.85, c: "velvet_c", fuzz: 1.6, side: DoubleSide },
  leather: { color: [0.24, 0.105, 0.045], rough: 0.5, c: "leather_c", n: "leather_n", bump: 0.7 },
  paper: { color: [0.8, 0.72, 0.56], rough: 0.88 },
  enamel: { color: [0.88, 0.86, 0.8], rough: 0.18 },
  black: { color: [0.012, 0.012, 0.013], rough: 0.35 },
  rope: { color: [0.42, 0.32, 0.19], rough: 0.95, n: "knit_n", bump: 0.6 },
  rug: { color: [1, 1, 1], rough: 0.97, c: "rug_c", fuzz: 0.35 },
  plaster: { color: [0.05, 0.108, 0.112], rough: 0.8, n: "plaster_n", bump: 0.6 },
  red: { color: [0.62, 0.008, 0.006], rough: 0.16 },
};

const TEXTURES = [...new Set(Object.values(PAINTS).flatMap((p) => [p.c, p.n, p.r].filter((t): t is string => !!t)))];

/** Mirror images of the room, one per light group, prefiltered for every roughness. */
export const mirrors: Record<"uMirrorLamp" | "uMirrorSea" | "uMirrorSun", { value: Texture | null }> = {
  uMirrorLamp: { value: null },
  uMirrorSea: { value: null },
  uMirrorSun: { value: null },
};
const MIRROR_AT = new Vector3(0, 1.7, 0.2);
/** Typical brightness of each baked group, to tell shaded corners from open floor. */
const typical = { value: new Vector3(0.12, 0.3, 0.2) };

const PARS = /* glsl */ `
${GLSL_UNIFORMS}
uniform samplerCube uMirrorLamp, uMirrorSea, uMirrorSun;
uniform float uFuzz;
uniform vec3 uTypical;
// How strongly each baked light fills the room.
#define LAMPS (uLamp * 2.4)
#define WATER (uSea * 1.35)
varying vec3 vRoom;
varying vec4 vTint;
#ifdef BAKED
uniform sampler2D uMapLamp, uMapSea, uMapSun;
varying vec2 vLight;
vec3 baked(sampler2D map) { vec3 e = texture2D(map, vLight).rgb; return pow(e, vec3(2.2)) * ${LIGHT_RANGE.toFixed(1)}; }
#endif
/** Bends a reflection so that it hits the room's own walls instead of infinity. */
vec3 roomReflection(vec3 p, vec3 d) {
  float a = max(dot(d.xz, d.xz), 1e-5), b = dot(p.xz, d.xz), c = min(dot(p.xz, p.xz) - 25.6, -.05);
  float t = (-b + sqrt(max(b * b - a * c, 0.))) / a;
  if (d.y < -1e-3) t = min(t, min(-p.y, -.02) / d.y);
  if (d.y > 1e-3) t = min(t, max(5.6 - p.y, .02) / d.y);
  return p + d * t - vec3(${MIRROR_AT.toArray().map((v) => v.toFixed(2)).join(", ")});
}
vec3 mirrored(vec3 dir, float lod) {
  vec3 d = envMapRotation * dir;
  vec3 c = LAMPS * textureLod(uMirrorLamp, d, lod).rgb + WATER * textureLod(uMirrorSea, d, lod).rgb;
  if (uSun.r > .001) c += uSun * textureLod(uMirrorSun, d, lod).rgb;
  return c;
}
/** The four beams crossing the inside of the room: rings of light from the bull's-eyes, split at the edges. */
vec3 sweep(vec3 p, vec3 n) {
  if (uBeam < .002) return vec3(0.);
  vec3 r = p - vec3(${LENS.toArray().map((v) => v.toFixed(2)).join(", ")});
  float dist = length(r); r /= dist;
  vec3 sum = vec3(0.);
  for (int i = 0; i < 4; i++) {
    float a = uBeamAngle + float(i) * 1.5707963;
    vec3 A = vec3(sin(a), 0., -cos(a));
    float c = dot(r, A);
    if (c < .72) continue;
    vec3 rho = vec3(acos(min(c, 1.))) * vec3(.985, 1., 1.02);
    vec3 rings = .55 + .45 * cos(rho * 92.);
    sum += (exp(-rho * rho * 190.) * 1.7 + rings * exp(-rho * rho * 26.) * .34);
  }
  return vec3(1., .74, .43) * sum * uBeam * max(dot(n, -r), 0.) * smoothstep(1., 2.4, dist);
}
`;

const RADIANCE = /* glsl */ `
#ifdef USE_ENVMAP
vec3 getIBLIrradiance(const in vec3 normal) {
  vec3 n = transformNormalByInverseViewMatrix(normal, viewMatrix);
  return PI * mirrored(roomReflection(vRoom, n), ENVMAP_MAX_LOD);
}
vec3 getIBLRadiance(const in vec3 viewDir, const in vec3 normal, const in float roughness) {
  vec3 r = reflect(-viewDir, normal);
  r = normalize(mix(r, normal, pow4(roughness)));
  r = transformDirectionByInverseViewMatrix(r, viewMatrix);
  return mirrored(roomReflection(vRoom, r), roughnessToMip(roughness));
}
#endif
`;

const LIGHTING = /* glsl */ `
{
  vec3 worldN = transformNormalByInverseViewMatrix(geometryNormal, viewMatrix);
  vec3 mirrorLight = getIBLRadiance(geometryViewDir, geometryNormal, material.roughness);
  float open = 1.;
  #ifdef BAKED
    vec3 lamp = baked(uMapLamp), sea = baked(uMapSea), sun = baked(uMapSun);
    vec3 light = lamp * LAMPS + sea * WATER + sun * uSun;
    vec3 usual = uTypical.x * LAMPS + uTypical.y * WATER + uTypical.z * uSun;
    // Where little light arrives, little is reflected: keeps shaded corners from shining.
    open = clamp(luminance(light) / max(luminance(usual), 1e-4), 0., 1.25);
    mirrorLight *= mix(.12, 1., smoothstep(0., .8, open));
    irradiance += PI * light;
  #else
    irradiance += getIBLIrradiance(geometryNormal);
  #endif
  irradiance += PI * sweep(vRoom, worldN);
  if (uFire > .002) {
    vec3 toFire = vec3(-4.02, .54, 1.67) - vRoom;
    float near = dot(toFire, toFire);
    toFire /= sqrt(near);
    float spread = saturate(.12 - dot(toFire, vec3(.924, 0., -.383)) * 1.1);
    irradiance += vec3(1., .27, .055) * uFire * spread * saturate(dot(worldN, toFire) * .8 + .2) / (near + .25);
  }
  radiance += mirrorLight;
  // The great lens is bright enough to leave a highlight on everything polished.
  if (uLamp.r > .002) {
    vec3 toLens = vec3(0., 3.1, 0.) - vRoom;
    float apart = max(length(toLens), .7);
    vec3 l = normalize((viewMatrix * vec4(toLens, 0.)).xyz);
    float lift = saturate(dot(geometryNormal, l));
    PhysicalMaterial wide = material;
    wide.roughness = min(material.roughness + .32 / apart, 1.); // it is half a metre across
    vec3 gleam = vec3(1., .62, .30) * LAMPS * 36. / (apart * apart) * lift * BRDF_GGX(l, geometryViewDir, geometryNormal, wide);
    #ifdef BAKED
      gleam *= smoothstep(.05, .45, open);
    #endif
    reflectedLight.directSpecular += gleam;
  }
  // Pile of velvet and wool: a soft rim where the surface turns away.
  float rim = pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 3.) * uFuzz;
  totalEmissiveRadiance += material.diffuseColor * irradiance * rim * .55;
}
`;

type Shader = Parameters<MeshStandardMaterial["onBeforeCompile"]>[0];

function patch(material: MeshStandardMaterial, baked: boolean, fuzz = 0, extra?: (shader: Shader) => void): MeshStandardMaterial {
  material.envMap = mirrors.uMirrorLamp.value;
  material.defines = { ...material.defines, ...(baked ? { BAKED: "" } : {}) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, world, mirrors, baked ? lightMaps : {}, { uFuzz: { value: fuzz }, uTypical: typical });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec4 tint;\nvarying vec4 vTint;\nvarying vec3 vRoom;\n#ifdef BAKED\nattribute vec2 light;\nvarying vec2 vLight;\n#endif`)
      .replace("#include <project_vertex>", `#include <project_vertex>\nvTint = vec4(tint.rgb * tint.rgb, tint.a);\nvRoom = (modelMatrix * vec4(transformed, 1.)).xyz;\n#ifdef BAKED\nvLight = light;\n#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <envmap_physical_pars_fragment>", PARS + RADIANCE)
      .replace("#include <color_fragment>", "diffuseColor.rgb *= vTint.rgb;")
      .replace("#include <lights_fragment_maps>", LIGHTING);
    extra?.(shader);
  };
  material.customProgramCacheKey = () => `room-${baked}-${extra?.toString().length ?? 0}`;
  return material;
}

export class Materials {
  private readonly textures = new Map<string, Texture>();
  private readonly made: MeshStandardMaterial[] = [];

  async load(progress: Progress, anisotropy: number): Promise<void> {
    await Promise.all([
      ...TEXTURES.map(async (name) => {
        this.textures.set(name, await loadTexture(`tex/${name}`, { srgb: name.endsWith("_c"), repeat: true, anisotropy }, progress));
      }),
      ...(["Lamp", "Sea", "Sun"] as const).map(async (group) => {
        // No mipmaps: neighbouring patches of the atlas belong to different walls.
        lightMaps[`uMap${group}`].value = await loadTexture(`light_${group.toLowerCase()}`, { mipmaps: false }, progress);
      }),
    ]);
  }

  /** `map` replaces the colour, for things whose picture is drawn at run time. */
  make(name: string, baked: boolean, options: { map?: Texture; extra?: (shader: Shader) => void; color?: Color; rough?: number } = {}): MeshStandardMaterial {
    const p = PAINTS[name] ?? PAINTS.enamel;
    const m = new MeshStandardMaterial({
      color: options.color ?? (options.map ? new Color(1, 1, 1) : new Color(...p.color)),
      metalness: p.metal ?? 0,
      roughness: options.rough ?? p.rough,
      map: options.map ?? (p.c ? this.textures.get(p.c) : null) ?? null,
      normalMap: (p.n && this.textures.get(p.n)) || null,
      roughnessMap: (p.r && this.textures.get(p.r)) || null,
      side: p.side ?? FrontSide,
    });
    m.normalScale.setScalar(p.bump ?? 1);
    patch(m, baked, p.fuzz ?? 0, options.extra);
    this.made.push(m);
    return m;
  }

  /** Lamp glass: burns with the lamps, turns to milk when they go out. */
  glow(kind: "glow" | "ember"): ShaderMaterial {
    return new ShaderMaterial({
      uniforms: { ...world, uKind: { value: kind === "ember" ? 1 : 0 } },
      vertexShader: /* glsl */ `varying vec3 vN, vV, vP; void main() { vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `${GLSL_UNIFORMS}${GLSL_NOISE}
        uniform float uKind; varying vec3 vN, vV, vP;
        void main() {
          float facing = clamp(dot(normalize(vN), normalize(vV)), 0., 1.);
          vec3 milk = (uSea * .55 + uSun * .5) * (.35 + .65 * facing) + pow(max(1. - facing, 0.), 4.) * uSea * .5;
          vec3 c;
          if (uKind < .5) c = mix(vec3(1.9, .82, .27), vec3(3.4, 2.2, 1.15), facing * facing) * uLamp.r * 1.25 + milk;
          else {
            // The stove does not care about the light switch.
            float f = noise3(vP * vec3(22., 9., 22.) - vec3(0., uTime * 1.7, 0.)) * .7 + noise3(vP * 41. - vec3(0., uTime * 3.1, 0.)) * .4;
            c = mix(vec3(.55, .05, .004), vec3(3.6, 1.15, .20), smoothstep(.25, .85, f));
          }
          gl_FragColor = vec4(c, 1.);
        }`,
    });
  }

  /** Small clear things: tumblers, bottles, dial covers. Only what they reflect is drawn. */
  clearGlass(strength = 0.1): MeshStandardMaterial {
    const m = new MeshStandardMaterial({ color: 0x000000, roughness: 0.04, metalness: 0, transparent: true, depthWrite: false });
    m.blending = CustomBlending;
    m.blendEquation = AddEquation;
    m.blendSrc = OneFactor;
    m.blendDst = OneMinusSrcAlphaFactor;
    patch(m, false, 0, (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        /* glsl */ `float edge = pow(1. - saturate(abs(dot(normal, normalize(vViewPosition)))), 2.5);
        outgoingLight *= 1.6;
        gl_FragColor = vec4(outgoingLight + vTint.rgb * (uLamp * vec3(.10, .062, .03) + uSea * .05) * edge, ${strength.toFixed(3)} + edge * .28);`,
      );
    });
    this.made.push(m);
    return m;
  }

  /** Photograph the furnished room three times, once in each light, for everything that shines. */
  capture(renderer: WebGLRenderer, room: Scene, before: (group: "lamp" | "sea" | "sun") => void): void {
    const generator = new PMREMGenerator(renderer);
    const saved = [world.uLamp.value.clone(), world.uSea.value.clone(), world.uSun.value.clone(), world.uBeam.value] as const;
    world.uBeam.value = 0;
    const targets: WebGLCubeRenderTarget[] = [];
    // A black stand-in lets the first photographs be taken before any mirror exists.
    const blank = generator.fromScene(new Scene(), 0, 0.1, 10, { size: 64 });
    for (const key of ["uMirrorLamp", "uMirrorSea", "uMirrorSun"] as const) mirrors[key].value = blank.texture;
    this.refresh();
    for (const [i, group] of (["lamp", "sea", "sun"] as const).entries()) {
      world.uLamp.value.setScalar(i === 0 ? 1 / 2.4 : 0);
      world.uSea.value.setScalar(i === 1 ? 1 / 1.35 : 0);
      world.uSun.value.setScalar(i === 2 ? 1 : 0);
      before(group);
      targets.push(generator.fromScene(room, 0, 0.05, 60, { size: 256, position: MIRROR_AT }));
    }
    mirrors.uMirrorLamp.value = targets[0].texture;
    mirrors.uMirrorSea.value = targets[1].texture;
    mirrors.uMirrorSun.value = targets[2].texture;
    this.refresh();
    world.uLamp.value.copy(saved[0]);
    world.uSea.value.copy(saved[1]);
    world.uSun.value.copy(saved[2]);
    world.uBeam.value = saved[3];
    blank.dispose();
    generator.dispose();
  }

  private refresh() {
    for (const m of this.made) {
      m.envMap = mirrors.uMirrorLamp.value;
      m.envMapRotation = new Euler();
      m.needsUpdate = true;
    }
  }
}

/** A material for things in the sea: painted per vertex, lit by the beams, seen through water. */
export function seaMaterial({
  vertex = "",
  vertexPars = "",
  fragment = "",
  uniforms = {},
  glow = 1,
  steady = false,
  side = FrontSide,
  instanced = false,
}: {
  vertex?: string;
  vertexPars?: string;
  fragment?: string;
  uniforms?: Record<string, { value: unknown }>;
  glow?: number;
  steady?: boolean;
  side?: Side;
  instanced?: boolean;
} = {}): ShaderMaterial {
  return new ShaderMaterial({
    side,
    uniforms: { ...world, ...uniforms },
    vertexShader: /* glsl */ `${GLSL_UNIFORMS}
      attribute vec4 tint; varying vec4 vTint; varying vec3 vP, vN; ${vertexPars}
      void main() {
        vec3 p = position; vec3 n = normal; vTint = vec4(tint.rgb * tint.rgb, 1. - tint.a);
        ${vertex}
        mat4 m = modelMatrix${instanced ? " * instanceMatrix" : ""};
        vec4 w = m * vec4(p, 1.);
        vP = w.xyz; vN = mat3(m) * n;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `${GLSL_UNIFORMS}${GLSL_NOISE}${GLSL_WAVES}${GLSL_SEA}
      varying vec4 vTint; varying vec3 vP, vN;
      void main() {
        vec3 N = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
        vec3 albedo = vTint.rgb; float glow = vTint.a;
        vec3 shine = vec3(0.);
        ${fragment}
        vec3 c = albedo * seaLight(vP, N) + shine;
        vec3 hue = albedo / max(max(albedo.r, max(albedo.g, albedo.b)), .02);
        float breath = ${steady ? "1." : ".72 + .28 * sin(uTime * .9 + vP.x * .8 + vP.z * .6 + vP.y * 1.7)"};
        c += hue * glow * breath * ${glow.toFixed(3)} * ${steady ? "1." : "(.05 + uBio)"};
        gl_FragColor = vec4(throughSea(c, vP), 1.);
      }`,
  });
}
