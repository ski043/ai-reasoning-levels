// The one surface shader. Baked light (lightmap or per vertex) or a probe's
// ambient cube, mixed live from three groups, plus highlights from the real
// light positions. Everything is computed in "room space" (the coordinates of
// one room), so the same code lights the miniature room inside the snow globe,
// the room you stand in, and the giant room around it.

export const NOISE_GLSL = /* glsl */ `
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x),
        mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x),
        mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`;

export const SURFACE_VERTEX = /* glsl */ `
uniform mat4 uLevelInv;
#ifdef LIGHT_MAP
attribute vec2 lmUv;
varying vec2 vLmUv;
#endif
#ifdef LIGHT_VERTEX
attribute vec3 light0;
attribute vec3 light1;
attribute vec3 light2;
uniform vec3 uVScale;
varying vec3 vL0;
varying vec3 vL1;
varying vec3 vL2;
#endif
#ifdef HAS_TINT
attribute vec3 tint;
varying vec3 vTint;
#endif
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vNormal;
varying vec3 vEye;
#ifdef USE_INSTANCING_COLOR
varying vec3 vInstanceColor;
#endif

void main() {
  vUv = uv;
#ifdef USE_INSTANCING
  mat4 model = modelMatrix * instanceMatrix;
#else
  mat4 model = modelMatrix;
#endif
#ifdef USE_INSTANCING_COLOR
  vInstanceColor = instanceColor;
#endif
  vec4 world = model * vec4(position, 1.0);
  vPos = (uLevelInv * world).xyz;
  vNormal = mat3(uLevelInv * model) * normal;
  vEye = (uLevelInv * vec4(cameraPosition, 1.0)).xyz;
#ifdef LIGHT_MAP
  vLmUv = lmUv;
#endif
#ifdef LIGHT_VERTEX
  vL0 = light0 * light0 * uVScale.x;
  vL1 = light1 * light1 * uVScale.y;
  vL2 = light2 * light2 * uVScale.z;
#endif
#ifdef HAS_TINT
  vTint = tint * tint;
#endif
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const SURFACE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uRough;
uniform float uMetal;
uniform float uSheen;
#ifdef HAS_MAP
uniform sampler2D uMap;
#endif
#ifdef HAS_NORMAL
uniform sampler2D uNormalMap;
#endif
#ifdef LIGHT_MAP
uniform sampler2D uLm0;
uniform sampler2D uLm1;
uniform sampler2D uLm2;
uniform vec3 uLmScale;
varying vec2 vLmUv;
#endif
#ifdef LIGHT_VERTEX
varying vec3 vL0;
varying vec3 vL1;
varying vec3 vL2;
#endif
#ifdef LIGHT_PROBE
uniform vec3 uCube0[6];
uniform vec3 uCube1[6];
uniform vec3 uCube2[6];
#endif
#ifdef HAS_TINT
varying vec3 vTint;
#endif
#ifdef USE_INSTANCING_COLOR
varying vec3 vInstanceColor;
#endif
#ifdef GLOW
uniform vec3 uGlow;
#endif
#ifdef SELF_LIT
uniform float uSelf;
#endif
#ifdef DISSOLVE
uniform float uDissolve;
#endif
#ifdef LOOSE
uniform float uFloat;
uniform vec3 uFillLamps, uFillFire, uFillAmbient;
#endif

// shared by every material
uniform float uTime;
uniform float uFire;
uniform float uAmbient;
// per room level
uniform float uLamps;
uniform float uHaze;
uniform vec3 uHazeColor;

varying vec2 vUv;
varying vec3 vPos;
varying vec3 vNormal;
varying vec3 vEye;

${NOISE_GLSL}

const vec3 CHANDELIER = vec3(-0.28, 2.3, 0.08);
const vec3 BEDSIDE = vec3(-3.0, 0.9, -1.66);
const vec3 SCONCE_L = vec3(-3.04, 1.74, 0.98);
const vec3 FIREPLACE = vec3(2.86, 0.55, -0.1);
const vec3 TREE = vec3(2.2, 1.5, -1.9);
const vec3 WARM = vec3(1.0, 0.64, 0.34);
const vec3 EMBER = vec3(1.0, 0.4, 0.1);
const vec3 MOON = vec3(0.42, 0.56, 1.0);

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

#ifdef LIGHT_PROBE
vec3 cube(vec3 c[6], vec3 n) {
  vec3 n2 = n * n;
  return n2.x * (n.x > 0.0 ? c[0] : c[1]) + n2.y * (n.y > 0.0 ? c[2] : c[3]) + n2.z * (n.z > 0.0 ? c[4] : c[5]);
}
#endif

#ifdef HAS_NORMAL
vec3 perturb(vec3 N, vec3 mapN, float face) {
  vec3 q0 = dFdx(vPos), q1 = dFdy(vPos);
  vec2 st0 = dFdx(vUv), st1 = dFdy(vUv);
  vec3 q1p = cross(q1, N), q0p = cross(N, q0);
  vec3 T = q1p * st0.x + q0p * st1.x;
  vec3 B = q1p * st0.y + q0p * st1.y;
  float det = max(dot(T, T), dot(B, B));
  float s = det == 0.0 ? 0.0 : face * inversesqrt(det);
  return normalize(T * (mapN.x * s) + B * (mapN.y * s) + N * mapN.z);
}
#endif

// GGX highlight times the cosine term
float highlight(vec3 N, vec3 V, vec3 L, float rough) {
  float a = max(0.04, rough * rough);
  float a2 = a * a;
  vec3 H = normalize(L + V);
  float nh = max(dot(N, H), 0.0);
  float d = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159 * d * d);
  float nl = max(dot(N, L), 0.0);
  float nv = max(dot(N, V), 1e-3);
  float k = a * 0.5;
  float G = 1.0 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  return D * G * 0.25 * nl;
}

vec3 pointSpec(vec3 N, vec3 V, vec3 at, vec3 color, float rough) {
  vec3 d = at - vPos;
  float dist2 = dot(d, d);
  return color * highlight(N, V, d * inversesqrt(dist2 + 1e-4), rough) / (1.0 + dist2 * 0.45);
}

// what a shiny thing sees of the room
vec3 surroundings(vec3 R, float rough) {
  vec3 c = mix(vec3(0.05, 0.03, 0.02), vec3(0.42, 0.27, 0.15), clamp(R.y * 0.6 + 0.45, 0.0, 1.0)) * uLamps;
  float focus = mix(20.0, 2.5, rough);
  c += EMBER * 0.9 * pow(max(dot(R, vec3(0.97, -0.2, -0.05)), 0.0), focus) * uFire;
  c += MOON * 0.35 * pow(max(dot(R, vec3(0.0, 0.1, -0.99)), 0.0), focus) * uAmbient;
  c += WARM * 1.2 * pow(max(dot(R, normalize(vec3(-0.1, 0.9, 0.1))), 0.0), focus * 4.0) * uLamps;
  c += vec3(0.035, 0.035, 0.06) * uAmbient;
  return c;
}

void main() {
#ifdef DISSOLVE
  float grain = noise3(vPos * 2.1) * 0.62 + noise3(vPos * 7.0) * 0.26
              + (1.0 - clamp(vPos.y / 3.8, 0.0, 1.0)) * 0.12;
  float edge = grain - (uDissolve * 1.16 - 0.08);
  if (edge < 0.0) discard;
#endif

  float face = 1.0;
#ifdef DOUBLE
  face = gl_FrontFacing ? 1.0 : -1.0;
#endif
  vec3 Ng = normalize(vNormal) * face;
  vec3 N = Ng;

  vec3 albedo = uColor;
#ifdef HAS_MAP
  vec4 texel = texture(uMap, vUv);
  #ifdef ALPHA_CUT
  if (texel.a < 0.5) discard;
  #endif
  albedo *= texel.rgb;
#endif
#ifdef HAS_TINT
  albedo *= vTint;
#endif
#ifdef USE_INSTANCING_COLOR
  albedo *= vInstanceColor;
#endif

#ifdef HAS_NORMAL
  vec3 mapN = texture(uNormalMap, vUv).xyz * 2.0 - 1.0;
  mapN.xy *= 0.85;
  N = perturb(Ng, mapN, face);
#endif

  // ── the three baked groups ──
  vec3 lamps, fire, ambient;
#if defined(LIGHT_MAP)
  lamps = pow(texture(uLm0, vLmUv).rgb, vec3(2.2)) * uLmScale.x;
  fire = pow(texture(uLm1, vLmUv).rgb, vec3(2.2)) * uLmScale.y;
  ambient = pow(texture(uLm2, vLmUv).rgb, vec3(2.2)) * uLmScale.z;
#elif defined(LIGHT_VERTEX)
  lamps = vL0;
  fire = vL1;
  ambient = vL2;
#elif defined(LIGHT_PROBE)
  lamps = cube(uCube0, N);
  fire = cube(uCube1, N);
  ambient = cube(uCube2, N);
#else
  lamps = vec3(0.0);
  fire = vec3(0.0);
  ambient = vec3(0.0);
#endif
#ifdef LOOSE
  // in mid-air the baked contact shadows no longer apply
  lamps = mix(lamps, max(lamps, uFillLamps), uFloat);
  fire = mix(fire, max(fire, uFillFire), uFloat);
  ambient = mix(ambient, max(ambient, uFillAmbient), uFloat);
#endif
#ifdef HAS_NORMAL
  // the bake knows nothing of the grain, so let the normal map shade it
  lamps *= clamp(1.0 + 1.1 * (dot(N, normalize(CHANDELIER - vPos)) - dot(Ng, normalize(CHANDELIER - vPos))), 0.35, 1.7);
  fire *= clamp(1.0 + 1.1 * (dot(N, normalize(FIREPLACE - vPos)) - dot(Ng, normalize(FIREPLACE - vPos))), 0.35, 1.7);
#endif

  vec3 irradiance = lamps * uLamps + fire * uFire + ambient * uAmbient;
  vec3 V = normalize(vEye - vPos);
  vec3 color = albedo * irradiance * (1.0 - uMetal * 0.82);

#ifndef MATTE
  vec3 F0 = mix(vec3(0.04), albedo, uMetal);
  float nv = clamp(dot(N, V), 0.0, 1.0);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - nv, 5.0) * (1.0 - uRough);
  float seeLamps = smoothstep(0.01, 0.3, luma(lamps)) * uLamps;
  float seeFire = smoothstep(0.01, 0.25, luma(fire)) * uFire;
  float seeSky = smoothstep(0.004, 0.12, luma(ambient)) * uAmbient;
  vec3 spec = vec3(0.0);
  spec += pointSpec(N, V, CHANDELIER, WARM * 2.6, uRough) * seeLamps;
  spec += pointSpec(N, V, BEDSIDE, WARM * 0.7, uRough) * seeLamps;
  spec += pointSpec(N, V, SCONCE_L, WARM * 0.6, uRough) * seeLamps;
  spec += pointSpec(N, V, FIREPLACE, EMBER * 3.4, uRough) * seeFire;
  spec += pointSpec(N, V, TREE, WARM * 0.5, uRough) * seeSky;
  spec += MOON * 0.55 * highlight(N, V, normalize(vec3(0.0, 0.3, -1.0)), uRough) * seeSky;
  color += spec * F;
  vec3 env = surroundings(reflect(-V, N), uRough);
  float occlusion = smoothstep(0.0, 0.5, luma(irradiance));
  color += env * F * mix(1.0 - uRough, 1.0, uMetal) * occlusion * (0.35 + uMetal * 0.9);
#endif

  if (uSheen > 0.0) {
    float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
    color += (albedo * 0.7 + 0.06) * irradiance * rim * uSheen * 1.4;
  }

#ifdef SPARKLE
  {
    vec3 cell = floor(vPos * 70.0);
    float h = hash13(cell);
    if (h > 0.955) {
      vec3 facet = normalize(vec3(hash13(cell + 1.7), hash13(cell + 5.1) + 0.6, hash13(cell + 9.3)) - 0.5);
      float s = pow(max(dot(reflect(-V, facet), normalize(vec3(0.25, 0.6, -0.75))), 0.0), 40.0);
      float near = clamp(1.6 - length(vEye - vPos) / 8.0, 0.0, 1.0);
      color += vec3(0.75, 0.85, 1.0) * s * 5.0 * near * (0.25 + luma(irradiance) * 2.0);
    }
  }
#endif

#ifdef SELF_LIT
  color += albedo * uSelf;
#endif

#ifdef GLOW
  #if defined(GLOW_LAMPS)
  color += uGlow * uLamps;
  #elif defined(GLOW_FIRE)
  color += uGlow * uFire * (0.75 + 0.5 * noise3(vPos * 24.0 + vec3(0.0, -uTime * 1.3, uTime * 0.7)));
  #else
  color += uGlow;
  #endif
#endif

#ifdef DISSOLVE
  color += vec3(1.0, 0.6, 0.18) * smoothstep(0.07, 0.0, edge) * 6.0 * step(0.0005, uDissolve);
#endif

  color = mix(color, uHazeColor, uHaze);
  gl_FragColor = vec4(color, 1.0);
}
`;
