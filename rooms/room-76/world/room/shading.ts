// Materials for the suite. Surfaces are MeshStandardMaterial patched so that
// - diffuse light comes from three baked lightmaps mixed at runtime,
// - reflections come from a box projected probe of the room itself,
// - vertices follow rigid bodies stored in a small float texture,
// - as the room comes apart, baked light gives way to moonlight.
import * as THREE from 'three';

export const BODY_TEXELS = 5;
export const NUM_LIGHTS = 5;

export interface Shared {
  uBodies: { value: THREE.DataTexture };
  uTime: { value: number };
  uLamps: { value: number };
  /** 0..1 how far the room has come apart. */
  uUnwrap: { value: number };
  /** Multipliers of the three baked groups. */
  uLampsCol: { value: THREE.Color };
  uFireCol: { value: THREE.Color };
  uSkyCol: { value: THREE.Color };
  uEnvMix: { value: number };
  uBox: { value: number };
  uHemiSky: { value: THREE.Color };
  uHemiGround: { value: THREE.Color };
  uMoonDir: { value: THREE.Vector3 };
  uMoonCol: { value: THREE.Color };
  uLightPos: { value: THREE.Vector3[] };
  uLightCol: { value: THREE.Color[] };
  uFlash: { value: THREE.Color };
  uFire: { value: number };
  uGrunge: { value: THREE.Texture };
}

export function createShared(bodies: THREE.DataTexture, grunge: THREE.Texture): Shared {
  return {
    uBodies: { value: bodies },
    uTime: { value: 0 },
    uLamps: { value: 1 },
    uUnwrap: { value: 0 },
    uLampsCol: { value: new THREE.Color(1, 1, 1) },
    uFireCol: { value: new THREE.Color(1, 1, 1) },
    uSkyCol: { value: new THREE.Color(0.2, 0.3, 0.6) },
    uEnvMix: { value: 1 },
    uBox: { value: 1 },
    uHemiSky: { value: new THREE.Color(0.085, 0.125, 0.25) },
    uHemiGround: { value: new THREE.Color(0.115, 0.082, 0.056) },
    uMoonDir: { value: new THREE.Vector3(0.458, 0.47, -0.755).normalize() },
    uMoonCol: { value: new THREE.Color(0.2, 0.3, 0.55) },
    uLightPos: { value: Array.from({ length: NUM_LIGHTS }, () => new THREE.Vector3()) },
    uLightCol: { value: Array.from({ length: NUM_LIGHTS }, () => new THREE.Color()) },
    uFlash: { value: new THREE.Color(0, 0, 0) },
    uFire: { value: 1 },
    uGrunge: { value: grunge },
  };
}

export const BODY_VERTEX_PARS = /* glsl */ `
attribute float aBody;
uniform highp sampler2D uBodies;
mat4 bodyMatrix() {
  int b = int(aBody + 0.5);
  return mat4(texelFetch(uBodies, ivec2(0, b), 0), texelFetch(uBodies, ivec2(1, b), 0),
              texelFetch(uBodies, ivec2(2, b), 0), texelFetch(uBodies, ivec2(3, b), 0));
}
`;

export interface LightmapSet {
  lamps: THREE.Texture;
  fire: THREE.Texture;
  sky: THREE.Texture;
  ao: THREE.Texture;
  scale: THREE.Vector3;
}

export type Emit = 'none' | 'shade' | 'glow' | 'logs' | 'embers';

export interface LitOptions {
  name: string;
  lm: LightmapSet | null;
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  normalScale?: number;
  orm?: THREE.Texture;
  roughness?: number;
  metalness?: number;
  side?: THREE.Side;
  /** per-vertex colour (aColor) */
  vcolor?: boolean;
  /** per-vertex (metalness, roughness, variant) */
  vpbr?: boolean;
  sheen?: number;
  emit?: Emit;
  wood?: boolean;
  sparkle?: boolean;
  /** needles: the balcony firs get a key from the lit doors and the moon */
  foliage?: boolean;
  /** outdoor probe: no box projection */
  outdoor?: boolean;
  envIntensity?: number;
}

export interface LitMaterial extends THREE.MeshStandardMaterial {
  userData: { envOff: { value: THREE.Texture | null }; outdoor: boolean };
}

const ENV_CHUNK = /* glsl */ `
#ifdef USE_ENVMAP
  uniform samplerCube uEnvOff;
  uniform float uEnvMix;
  uniform float uBox;
  vec3 probeDir(vec3 d) {
  #ifdef OUTDOOR
    return d;
  #else
    vec3 lo = vec3(-5.0, 0.0, -4.0), hi = vec3(5.0, 3.85, 4.0);
    vec3 p = clamp(vW, lo + 0.002, hi - 0.002);
    vec3 t = max((lo - p) / d, (hi - p) / d);
    float k = min(min(t.x, t.y), t.z);
    vec3 hit = p + d * k - vec3(0.0, 1.55, 0.0);
    return normalize(mix(d, normalize(hit), uBox));
  #endif
  }
  vec3 probeSample(vec3 d, float lod) {
    return mix(textureLod(uEnvOff, d, lod).rgb, textureLod(envMap, d, lod).rgb, uEnvMix);
  }
  vec3 getIBLIrradiance(const in vec3 normal) {
    vec3 n = transformNormalByInverseViewMatrix(normal, viewMatrix);
    return PI * probeSample(n, ENVMAP_MAX_LOD) * envMapIntensity;
  }
  vec3 getIBLRadiance(const in vec3 viewDir, const in vec3 normal, const in float roughness) {
    vec3 r = reflect(-viewDir, normal);
    r = normalize(mix(r, normal, pow4(roughness)));
    r = transformDirectionByInverseViewMatrix(r, viewMatrix);
    return probeSample(probeDir(r), roughnessToMip(roughness)) * envMapIntensity;
  }
#endif
`;

const FRAG_PARS = /* glsl */ `
varying vec3 vW;
varying vec3 vNw;
varying vec2 vLm;
varying float vAmb;
uniform float uTime;
uniform float uLamps;
uniform float uUnwrap;
uniform float uFire;
uniform vec3 uFlash;
uniform vec3 uLampsCol;
uniform vec3 uFireCol;
uniform vec3 uSkyCol;
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform vec3 uMoonDir;
uniform vec3 uMoonCol;
uniform vec3 uLightPos[${NUM_LIGHTS}];
uniform vec3 uLightCol[${NUM_LIGHTS}];
#ifdef LIGHTMAPPED
  uniform sampler2D lmLamps;
  uniform sampler2D lmFire;
  uniform sampler2D lmSky;
  uniform sampler2D lmAO;
  uniform vec3 lmScale;
  vec3 decodeLm(sampler2D t, float s) { return pow(texture2D(t, vLm).rgb, vec3(2.2)) * s; }
#endif
#ifdef VCOLOR
  varying vec3 vColorA;
#endif
#ifdef VPBR
  varying vec3 vPbr;
#endif
#if defined(EMIT_LOGS) || defined(EMIT_EMBERS) || defined(SPARKLE) || defined(FOLIAGE)
  uniform sampler2D uGrunge;
  varying vec3 vRest;
#endif

vec3 nightLight(vec3 N, vec3 P) {
  vec3 c = mix(uHemiGround, uHemiSky, N.y * 0.5 + 0.5);
  c += uMoonCol * max(dot(N, uMoonDir), 0.0);
  for (int i = 0; i < ${NUM_LIGHTS}; i++) {
    vec3 d = uLightPos[i] - P;
    float d2 = dot(d, d);
    c += uLightCol[i] * (max(dot(N, d * inversesqrt(d2 + 1e-4)), 0.0) * 0.85 + 0.15) / (0.45 + d2);
  }
  c += uFlash * (0.25 + 0.2 * N.y);
  return c;
}
`;

export function litMaterial(shared: Shared, o: LitOptions): LitMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: o.orm || o.vpbr ? 1 : o.roughness ?? 0.7,
    metalness: o.orm || o.vpbr ? 1 : o.metalness ?? 0,
    side: o.side ?? THREE.FrontSide,
    dithering: true,
  }) as LitMaterial;
  m.name = o.name;
  if (o.map) m.map = o.map;
  if (o.normalMap) {
    m.normalMap = o.normalMap;
    m.normalScale.set(o.normalScale ?? 1, o.normalScale ?? 1);
  }
  if (o.orm) {
    m.roughnessMap = o.orm;
    m.metalnessMap = o.orm;
  }
  m.envMapIntensity = o.envIntensity ?? 1;
  m.userData = { envOff: { value: null }, outdoor: !!o.outdoor };
  const defines: Record<string, string | number> = {};
  if (o.lm) defines.LIGHTMAPPED = '';
  if (o.vcolor) defines.VCOLOR = '';
  if (o.vpbr) defines.VPBR = '';
  if (o.sheen) defines.SHEEN = o.sheen.toFixed(3);
  if (o.wood) defines.WOOD = '';
  if (o.sparkle) defines.SPARKLE = '';
  if (o.foliage) defines.FOLIAGE = '';
  if (o.outdoor) defines.OUTDOOR = '';
  if (o.emit && o.emit !== 'none') defines['EMIT_' + o.emit.toUpperCase()] = '';
  Object.assign((m.defines ??= {}), defines);
  const key = 'suite:' + Object.entries(defines).map(([k, v]) => k + v).join(',');
  m.customProgramCacheKey = () => key;

  m.onBeforeCompile = (shader) => {
    const u = shader.uniforms as Record<string, unknown>;
    Object.assign(u, shared);
    u.uEnvOff = m.userData.envOff;
    if (o.lm) {
      u.lmLamps = { value: o.lm.lamps };
      u.lmFire = { value: o.lm.fire };
      u.lmSky = { value: o.lm.sky };
      u.lmAO = { value: o.lm.ao };
      u.lmScale = { value: o.lm.scale };
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        ${BODY_VERTEX_PARS}
        attribute vec2 uv1;
        varying vec3 vW;
        varying vec3 vNw;
        varying vec2 vLm;
        varying float vAmb;
        #ifdef VCOLOR
          attribute vec3 aColor;
          varying vec3 vColorA;
        #endif
        #ifdef VPBR
          attribute vec3 aPbr;
          varying vec3 vPbr;
        #endif
        #if defined(EMIT_LOGS) || defined(EMIT_EMBERS) || defined(SPARKLE) || defined(FOLIAGE)
          varying vec3 vRest;
        #endif
      `)
      .replace('#include <beginnormal_vertex>', /* glsl */ `
        mat4 bM = bodyMatrix();
        vec3 objectNormal = mat3(bM) * normal;
      `)
      .replace('#include <begin_vertex>', /* glsl */ `
        vec3 transformed = (bM * vec4(position, 1.0)).xyz;
        vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vNw = normalize(mat3(modelMatrix) * objectNormal);
        vLm = uv1;
        vAmb = texelFetch(uBodies, ivec2(4, int(aBody + 0.5)), 0).x;
        #ifdef VCOLOR
          vColorA = aColor;
        #endif
        #ifdef VPBR
          vPbr = aPbr;
        #endif
        #if defined(EMIT_LOGS) || defined(EMIT_EMBERS) || defined(SPARKLE) || defined(FOLIAGE)
          vRest = position;
        #endif
      `);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <envmap_physical_pars_fragment>', ENV_CHUNK)
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <map_fragment>', /* glsl */ `
        #ifdef USE_MAP
          #ifdef WOOD
            vec4 wd = texture2D(map, vMapUv);
            diffuseColor.rgb *= mix(wd.r, wd.g, vPbr.z) * 1.4;
          #else
            diffuseColor *= texture2D(map, vMapUv);
          #endif
        #endif
        #ifdef VCOLOR
          diffuseColor.rgb *= vColorA;
        #endif
        #ifdef SPARKLE
          // Where the broom left only a skin of snow the stone greys it, in flecks,
          // so the swept path has no hard edge (rest height: the floor is y = 0).
          // (Not a discard: the stone under the drift was never lit by the bake.)
          vec4 grain = texture2D(uGrunge, vRest.xz * 2.3);
          float cover = smoothstep(-0.002, 0.02, vRest.y + (grain.g * 0.6 + grain.b * 0.4 - 0.5) * 0.022);
          diffuseColor.rgb *= mix(vec3(0.36, 0.34, 0.34), vec3(1.0), cover);
        #endif
      `)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `
        #include <roughnessmap_fragment>
        #ifdef VPBR
          roughnessFactor = vPbr.y;
          #ifdef WOOD
            roughnessFactor = clamp(vPbr.y + (texture2D(map, vMapUv).r - 0.55) * 0.18, 0.08, 1.0);
          #endif
        #endif
      `)
      .replace('#include <metalnessmap_fragment>', /* glsl */ `
        #include <metalnessmap_fragment>
        #ifdef VPBR
          metalnessFactor = vPbr.x;
        #endif
      `)
      .replace('#include <lights_fragment_maps>', /* glsl */ `
        vec3 Nw = normalize(vNw) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 baked;
        #ifdef LIGHTMAPPED
          baked = decodeLm(lmLamps, lmScale.x) * uLampsCol + decodeLm(lmFire, lmScale.y) * uFireCol + decodeLm(lmSky, lmScale.z) * uSkyCol;
          if (vAmb > 0.001) {
            float ao = texture2D(lmAO, vLm).r;
            baked = mix(baked, nightLight(Nw, vW) * ao * ao, vAmb);
          }
        #else
          // probe lit: the room (or balcony) itself lights these
          baked = getIBLIrradiance(geometryNormal) * RECIPROCAL_PI * 0.55 + nightLight(Nw, vW) * 0.55;
        #endif
        float lum = dot(baked, vec3(0.2126, 0.7152, 0.0722));
        #ifdef OUTDOOR
          float specOcc = clamp(lum * 2.5 + 0.45, 0.0, 1.0);
        #else
          float specOcc = clamp(lum * 2.2 + 0.16, 0.0, 1.0);
        #endif
        #if defined(RE_IndirectSpecular) && defined(USE_ENVMAP)
          radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * specOcc;
        #endif
      `)
      .replace('#include <lights_fragment_end>', /* glsl */ `
        #include <lights_fragment_end>
        reflectedLight.indirectDiffuse += baked * diffuseColor.rgb * (1.0 - metalnessFactor);
        if (vAmb > 0.001) {
          // Loose and drifting things catch the aurora along their edges, so
          // dark lacquer does not turn into a hole in the sky. Floors are spared.
          float edge = pow(1.0 - saturate(abs(dot(geometryNormal, geometryViewDir))), 2.4);
          vec3 aurora = mix(vec3(0.3, 0.16, 0.42), vec3(0.08, 0.42, 0.36), saturate(Nw.y * 0.5 + 0.5));
          totalEmissiveRadiance += aurora * (edge * 0.75 + 0.055) * vAmb * (1.0 - saturate(Nw.y)) * uUnwrap;
        }
        #ifdef SHEEN
          float rim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 2.6);
          reflectedLight.indirectDiffuse += baked * sqrt(diffuseColor.rgb) * rim * float(SHEEN);
        #endif
        #ifdef EMIT_SHADE
          float facing = saturate(abs(dot(geometryNormal, geometryViewDir)));
          totalEmissiveRadiance += diffuseColor.rgb * uLamps * vPbr.z * (0.55 + 0.6 * facing) * (gl_FrontFacing ? 1.0 : 1.6);
        #endif
        #ifdef EMIT_GLOW
          float f2 = saturate(abs(dot(geometryNormal, geometryViewDir)));
          totalEmissiveRadiance += diffuseColor.rgb * vPbr.z * mix(0.035, 1.0, uLamps) * (0.6 + 0.4 * f2);
        #endif
        #ifdef EMIT_LOGS
          vec2 q = vec2(vRest.z * 2.3 + vRest.x, vRest.y * 3.1 + vRest.x * 1.7);
          float n = texture2D(uGrunge, q).r;
          float n2 = texture2D(uGrunge, q * 2.7 + vec2(0.0, uTime * 0.012)).g;
          float crack = smoothstep(0.1, 0.0, abs(n - 0.5)) * smoothstep(0.3, 0.7, n2);
          float under = saturate(1.0 - (vRest.y - 0.1) * 4.0);
          totalEmissiveRadiance += vec3(1.0, 0.24, 0.035) * crack * (1.2 + 3.5 * under) * uFire * vPbr.z;
          diffuseColor.rgb *= 1.0 - 0.4 * vPbr.z;
        #endif
        #ifdef EMIT_EMBERS
          vec4 g1 = texture2D(uGrunge, vRest.zx * 3.7 + uTime * 0.018);
          vec4 g2 = texture2D(uGrunge, vRest.xz * 9.0 - uTime * 0.026);
          float hot = smoothstep(0.34, 0.72, g1.r * 0.65 + g2.g * 0.45);
          totalEmissiveRadiance += mix(vec3(0.25, 0.025, 0.004), vec3(3.4, 0.95, 0.12), hot * hot) * uFire;
        #endif
        #ifdef FOLIAGE
          // Dark needles under a dark sky are a flat black cut-out. Out on the balcony
          // (not the rose leaves indoors) the doors and the moon pick out the tips,
          // which also sets each tier apart from the shadowed one behind it.
          if (vRest.z < -4.2) {
            float f = saturate((vRest.y - 0.62) / 1.22);
            float cone = 0.46 * pow(1.0 - f, 0.9) + 0.07;
            float tip = smoothstep(0.4, 1.05, length(vec2(abs(vRest.x) - 4.45, vRest.z + 6.25)) / cone);
            float needle = 0.1 + 1.8 * texture2D(uGrunge, vec2(vRest.x + vRest.z, vRest.y * 1.7 - vRest.z) * 3.0).b;
            vec3 toDoor = normalize(vec3(0.0, 2.0, -4.0) - vW);
            vec3 door = vec3(1.25, 0.66, 0.26) * (0.15 + 0.85 * uLamps) * (0.2 + 0.8 * saturate(dot(Nw, toDoor)));
            vec3 moon = vec3(0.26, 0.45, 0.95) * (0.3 + 0.7 * saturate(Nw.y));
            float rim = pow(1.0 - saturate(abs(dot(geometryNormal, geometryViewDir))), 3.0);
            vec3 lift = diffuseColor.rgb * (door + moon + uFlash * 0.6) + vec3(0.006, 0.012, 0.022) * rim;
            totalEmissiveRadiance += lift * mix(0.05, 0.75, tip * tip) * needle;
            reflectedLight.indirectDiffuse *= mix(0.45, 1.1, tip);
          }
        #endif
        #ifdef SPARKLE
          vec3 cell = floor(vW * 130.0);
          float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          vec3 vdir = normalize(cameraPosition - vW);
          float tw = fract(h * 91.7 + dot(vdir, vec3(3.1, 5.3, 4.7)) * 2.0);
          float glint = step(0.987, h) * smoothstep(0.86, 1.0, tw);
          totalEmissiveRadiance += (vec3(0.6, 0.75, 1.0) * 1.8 + uFlash) * glint * (0.3 + saturate(lum * 3.0));
        #endif
      `);
  };
  return m;
}

// ------------------------------------------------------------------ glass
export interface GlassShared {
  envOn: { value: THREE.Texture | null };
  envOff: { value: THREE.Texture | null };
}

export function glassMaterial(shared: Shared, env: GlassShared, window: boolean, maxLod: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: window ? THREE.DoubleSide : THREE.FrontSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uBodies: shared.uBodies, uEnvOn: env.envOn, uEnvOff: env.envOff, uEnvMix: shared.uEnvMix,
      uSkyCol: shared.uSkyCol, uLamps: shared.uLamps, uFlash: shared.uFlash, uTime: shared.uTime, uGrunge: shared.uGrunge,
    },
    defines: { MAX_LOD: maxLod.toFixed(1), ...(window ? { WINDOW: '' } : {}) },
    vertexShader: /* glsl */ `
      ${BODY_VERTEX_PARS}
      attribute vec3 aColor;
      attribute vec3 aPbr;
      varying vec3 vW;
      varying vec3 vN;
      varying vec3 vC;
      varying vec3 vP;
      varying vec2 vUv;
      void main() {
        mat4 bM = bodyMatrix();
        vec4 w = modelMatrix * (bM * vec4(position, 1.0));
        vW = w.xyz;
        vN = mat3(modelMatrix) * mat3(bM) * normal;
        vC = aColor;
        vP = aPbr;
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      uniform samplerCube uEnvOn;
      uniform samplerCube uEnvOff;
      uniform float uEnvMix;
      uniform vec3 uSkyCol;
      uniform float uLamps;
      uniform vec3 uFlash;
      uniform sampler2D uGrunge;
      varying vec3 vW;
      varying vec3 vN;
      varying vec3 vC;
      varying vec3 vP;
      varying vec2 vUv;
      vec3 env(vec3 d, float lod) { return mix(textureLod(uEnvOff, d, lod).rgb, textureLod(uEnvOn, d, lod).rgb, uEnvMix); }
      void main() {
        vec3 V = normalize(cameraPosition - vW);
        vec3 N = normalize(vN);
        if (dot(N, V) < 0.0) N = -N;
        float nv = saturate(dot(N, V));
        float F = 0.045 + 0.955 * pow(1.0 - nv, 5.0);
        vec3 R = reflect(-V, N);
      #ifdef WINDOW
        // old glass: a little wavy
        vec2 w = texture2D(uGrunge, vUv * 1.3).rg - 0.5;
        R = normalize(R + vec3(w * 0.05, 0.0));
      #endif
      #ifdef WINDOW
        // a soft, capped glow of the room: sharp probe shapes on flat panes read as dirt
        vec3 refl = min(env(R, MAX_LOD * 0.3), vec3(0.9));
      #else
        // Clear display glass (the cloche: hardly any opacity) gets a blurred, capped
        // reflection. A sharp ceiling rosette and chandelier on a dome look like a
        // spider in its web, trapped with the button.
        float clear = step(vP.x, 0.03);
        vec3 refl = min(env(R, MAX_LOD * mix(0.08, 0.5, clear)), vec3(mix(1e3, 0.8, clear)));
      #endif
        float opacity = vP.x;
        vec3 col = refl * min(1.0, F * vP.y) + vC * opacity * (0.06 + 0.3 * env(N, MAX_LOD));
        float alpha = opacity + F * 0.35;
      #ifndef WINDOW
        // with its reflection blurred, a dome needs its edge drawn to still read as glass
        col += step(vP.x, 0.03) * pow(1.0 - nv, 4.0) * vec3(0.42, 0.3, 0.19) * (0.25 + 0.75 * uLamps);
      #endif
        // tight glints from the lamps
        float spec = pow(saturate(dot(R, normalize(vec3(0.25, 0.75, 0.45)))), 180.0) + 0.6 * pow(saturate(dot(R, normalize(vec3(-0.7, 0.45, -0.3)))), 300.0);
        col += vec3(1.0, 0.82, 0.6) * spec * uLamps * vP.z * 2.5;
      #ifdef WINDOW
        // frost: drifts in the lower corners, rime on the sill, a hairline down the sides
        // panes are tall: sample more often vertically so the crystals stay roughly isotropic
        vec4 n = texture2D(uGrunge, vUv * vec2(3.1, 7.0));
        vec4 n2 = texture2D(uGrunge, vUv * vec2(11.0, 26.0));
        float side = min(vUv.x, 1.0 - vUv.x);
        float up = 1.0 - vUv.y; // glTF coordinates run downwards
        float feather = (n.r - 0.5) * 0.26 + (n2.g - 0.5) * 0.16;
        float frost = smoothstep(0.34, 0.02, length(vec2(side * 1.6, up * 1.5)) + feather);
        frost += smoothstep(0.06, 0.0, up + feather * 0.4) * 0.8;
        frost += smoothstep(0.022, 0.0, side + (n2.g - 0.5) * 0.04) * 0.4;
        frost = saturate(frost) * (0.45 + 0.55 * n2.b);
        vec3 ice = vec3(0.30, 0.38, 0.52) * (uSkyCol + 0.1) + vec3(0.14, 0.09, 0.05) * uLamps + uFlash * 0.3;
        col = mix(col, ice, frost * 0.62);
        alpha = mix(alpha, 0.66, frost * 0.66);
      #endif
        gl_FragColor = vec4(col, saturate(alpha));
      }
    `,
  });
}
