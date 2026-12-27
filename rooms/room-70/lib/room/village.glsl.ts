import { FLASH_GLSL } from "./flash.glsl";

/** Material layers of the static meshes; the first eight are slices of the detail texture array. */
const LAYERS = /* glsl */ `
#define SNOW 0
#define STUCCO 1
#define WOOD 2
#define PAINT 3
#define SHINGLE 4
#define STONE 5
#define METAL 6
#define WINDOW 7
#define BULB 8
#define GLASS 9
#define ICE 10
`;

const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

/**
 * Light that all village materials share. The baked "sky" light has three channels: r = the window behind the
 * mountain and the glow from above, g = the fire on the right, b = the Christmas tree on the left.
 */
const LIGHT = /* glsl */ `
uniform float uTime;
uniform float uLamps;
uniform vec3 uSky[3];
uniform sampler2D uEnvironment;
uniform float uHasEnvironment;
const vec3 DOME = vec3(0.0, 0.6, -0.8);
const vec3 FIRE = vec3(0.897, 0.233, -0.377);
const vec3 TREE = vec3(-0.91, 0.346, -0.228);
${FLASH_GLSL}

vec3 decodeLight(vec3 code, float range) { return code * code * code * range; }

/** The baked sky light, bent by the difference between the smooth normal and the bumpy one. */
vec3 skyLight(vec3 baked, vec3 smoothN, vec3 n) {
  vec3 before = vec3(dot(smoothN, DOME), dot(smoothN, FIRE), dot(smoothN, TREE)) + 0.7;
  vec3 after = vec3(dot(n, DOME), dot(n, FIRE), dot(n, TREE)) + 0.7;
  vec3 light = baked * clamp(after / max(before, 0.15), 0.2, 2.2);
  return uSky[0] * light.r + uSky[1] * light.g + uSky[2] * light.b;
}

/** What a glossy surface mirrors: the giant living room, or a sketch of it as long as there is no picture. */
vec3 reflectedRoom(vec3 dir, float rough) {
  if (uHasEnvironment > 0.5) {
    vec2 uv = vec2(atan(dir.z, dir.x) * 0.15915494 + 0.5, asin(clamp(dir.y, -1.0, 1.0)) * 0.31830989 + 0.5);
    return textureLod(uEnvironment, uv, rough * 7.0).rgb;
  }
  float sharp = mix(26.0, 2.0, rough);
  float peak = mix(9.0, 1.4, rough);
  return uSky[0] * (0.25 + peak * 0.5 * pow(max(dot(dir, DOME), 0.0), sharp)) + uSky[1] * peak * pow(max(dot(dir, FIRE), 0.0), sharp)
    + uSky[2] * peak * 0.6 * pow(max(dot(dir, TREE), 0.0), sharp);
}

float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 hash33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }

/** Mica flakes in the artificial snow: a few of them mirror a lamp into the eye. */
float sparkle(vec3 p, vec3 view, float distance) {
  float size = 0.017 * exp2(ceil(log2(max(distance * 0.06, 1.0))));
  vec3 cell = floor(p / size);
  vec3 h = hash33(cell);
  vec3 q = fract(p / size) - (0.3 + 0.4 * h);
  float flake = smoothstep(0.32, 0.05, length(q));
  vec3 facet = normalize(hash33(cell + 71.0) - 0.5);
  float tilt = abs(dot(facet, normalize(view + vec3(0.25, 0.8, -0.1))));
  return flake * smoothstep(0.965, 1.0, tilt) * (0.4 + 0.6 * h.x);
}
`;

const TRAIN = /* glsl */ `
uniform vec3 uTrack;       // x, z of the centre, radius
uniform float uTrainAngle; // middle of the train, radians, 0 = far edge

/** x: warm light that falls out of the carriages, y: shadow under them. */
vec2 trainOnSnow(vec3 p) {
  vec2 d = p.xz - uTrack.xy;
  float r = length(d);
  float along = abs(mod(atan(d.x, -d.y) - uTrainAngle + 9.42477796, 6.28318531) - 3.14159265) * uTrack.z;
  float aside = abs(r - uTrack.z);
  float body = smoothstep(7.9, 6.2, along);
  float reach = max(aside - 0.55, 0.0);
  return vec2(body * smoothstep(0.35, 0.9, aside) / (1.0 + reach * reach * 0.9), smoothstep(7.4, 6.9, along) * smoothstep(0.8, 0.45, aside));
}
`;

const DETAIL = /* glsl */ `
uniform sampler2DArray uDetail;
uniform sampler2DArray uSurface;

/** Bends a normal by a tangent-space slope, with the frame taken from the UVs on screen. */
vec3 bend(vec3 n, vec2 slope, vec3 p, vec2 uv) {
  vec3 px = dFdx(p), py = dFdy(p);
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 a = cross(py, n), b = cross(n, px);
  vec3 t = a * ux.x + b * uy.x, s = a * ux.y + b * uy.y;
  float scale = inversesqrt(max(max(dot(t, t), dot(s, s)), 1e-20));
  return normalize(n + (t * slope.x + s * slope.y) * scale);
}
`;

// ---- houses, hotel, street furniture, train and skaters ------------------------------------------------------------------

/** MOVERS: every vertex belongs to one of six moving pieces and takes its light from the snow it stands on. */
export const STATIC_VERTEX = /* glsl */ `
attribute vec4 _tint;
uniform float uUvRepeats;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec3 vTint;
flat varying int vLayer;
#ifdef MOVERS
  attribute vec4 _part;
  uniform mat4 uPart[6];
  uniform sampler2D uGroundLamps;
  uniform float uGroundLampsRange;
  varying vec3 vLampLight;
  varying float vShade;
#else
  attribute vec2 uv1;
  varying vec2 vLightUv;
#endif

void main() {
  vUv = uv * uUvRepeats;
  vTint = pow(_tint.rgb, vec3(2.2));
  vLayer = int(_tint.a * 15.0 + 0.5);
  #ifdef MOVERS
    mat4 place = uPart[int(_part.x * 255.0 + 0.5)];
    vec4 world = place * vec4(position, 1.0);
    vNormal = mat3(place) * normal;
    vShade = _part.y;
    vec2 groundUv = (world.xz - vec2(0.0, -10.0)) / 70.0 + 0.5 + normalize(vNormal).xz * 0.014;
    vec3 code = textureLod(uGroundLamps, groundUv, 4.5).rgb;
    vLampLight = code * code * code * uGroundLampsRange;
  #else
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormal = normal;
    vLightUv = uv1;
  #endif
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const STATIC_FRAGMENT = /* glsl */ `
${LAYERS}${LIGHT}${DETAIL}
uniform float uDetailGain[8];
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec3 vTint;
flat varying int vLayer;
#ifdef MOVERS
  varying vec3 vLampLight;
  varying float vShade;
#else
  varying vec2 vLightUv;
  uniform sampler2D uLampMap;
  uniform sampler2D uSkyMap;
  uniform vec2 uLightRange;
#endif

void main() {
  vec3 toEye = cameraPosition - vWorld;
  float distance = length(toEye);
  vec3 view = toEye / distance;
  vec3 smoothN = normalize(vNormal);

  if (vLayer == BULB) {
    gl_FragColor = vec4(vTint * 6.5 * uLamps, 1.0);
    ${OUTPUT}
    return;
  }

  int slice = min(vLayer, 7);
  vec3 detail = texture(uDetail, vec3(vUv, slice)).rgb;
  vec3 surface = texture(uSurface, vec3(vUv, slice)).rgb;
  float gloss = 0.0, rough = surface.b;
  vec3 n = smoothN, albedo = vTint;
  if (vLayer < WINDOW) {
    n = bend(smoothN, (surface.rg - 0.502) * 2.0, vWorld, vUv);
    albedo *= detail * uDetailGain[slice];
  }

  #ifdef MOVERS
    vec3 lamps = vLampLight * (0.55 + 0.45 * vShade);
    vec3 baked = vec3(0.5, 0.42, 0.4) * vShade * (0.55 + 0.45 * vec3(dot(smoothN, DOME), dot(smoothN, FIRE), dot(smoothN, TREE))) * 1.6;
    float open = vShade;
  #else
    vec3 lamps = decodeLight(texture2D(uLampMap, vLightUv).rgb, uLightRange.x);
    vec3 baked = decodeLight(texture2D(uSkyMap, vLightUv).rgb, uLightRange.y);
    float open = clamp(dot(baked, vec3(0.75)), 0.0, 1.0);
  #endif
  vec3 light = lamps * uLamps + skyLight(baked, smoothN, n) + flashLight(vWorld, n, 0.35) * open;
  float facing = clamp(dot(n, view), 0.0, 1.0);
  float fresnel = pow(1.0 - facing, 5.0);
  vec3 color;

  if (vLayer == WINDOW) {
    // A lit pane: a little room behind old glass.
    vec3 room = detail * vec3(1.0, 0.57, 0.2);
    color = room * (0.35 + 1.4 * room.r) * vTint * 1.3 * uLamps + reflectedRoom(reflect(-view, n), 0.1) * (0.04 + 0.6 * fresnel) * open;
  } else if (vLayer == GLASS) {
    color = vTint * light + reflectedRoom(reflect(-view, n), 0.05) * (0.06 + 0.8 * fresnel) * open + lamps * uLamps * 0.05;
  } else if (vLayer == ICE) {
    // Epoxy icicles: the room shows through them upside down, and they mirror it at the rim.
    vec3 through = reflectedRoom(refract(-view, n, 0.7), 0.3) + light * 0.45, mirrored = reflect(-view, n);
    float glint = pow(max(dot(mirrored, vec3(0.28, -0.35, 0.89)), 0.0), 20.0) + pow(max(dot(mirrored, vec3(-0.5, 0.3, -0.81)), 0.0), 20.0);
    color = through * vec3(0.84, 0.95, 1.0) + (reflectedRoom(mirrored, 0.1) + light) * (0.06 + 0.94 * fresnel) + vec3(0.5, 0.32, 0.17) * glint * uLamps;
  } else {
    // Dry-brushed edges: on a chamfer the interpolated normal is shorter than one.
    float edge = smoothstep(0.955, 0.8, length(vNormal)) * smoothstep(0.35, 0.7, detail.g);
    if (vLayer == SNOW) {
      albedo *= vec3(0.86, 0.88, 0.91);
      light += light * vec3(1.6, 1.7, 1.9) * sparkle(vWorld, view, distance) * 5.0;
    } else if (vLayer == METAL) {
      vec3 mirror = reflectedRoom(reflect(-view, n), rough);
      color = albedo * (light * 0.5 + (lamps * uLamps * (0.6 + 1.6 * fresnel) + mirror * open) * 1.3);
    } else {
      albedo = mix(albedo, albedo * 1.35 + 0.035, edge * 0.8);
      gloss = 0.035 + 0.5 * fresnel;
    }
    if (vLayer != METAL) {
      color = albedo * light + gloss * (1.0 - rough) * (reflectedRoom(reflect(-view, n), rough) * open + lamps * uLamps * 0.7);
    }
  }
  gl_FragColor = vec4(color, 1.0);
  ${OUTPUT}
}
`;

// ---- snow ------------------------------------------------------------------------------------------------------------------

export const GROUND_VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const GROUND_LIGHT = /* glsl */ `
uniform sampler2D uGroundMap;  // normal x, normal z, wear
uniform sampler2D uLampMap;
uniform sampler2D uSkyMap;
uniform vec2 uLightRange;
varying vec3 vWorld;
vec2 groundUv(vec3 p) { return (p.xz - vec2(0.0, -10.0)) / 70.0 + 0.5; }

/** Lamp light on snow with more contrast than nature: warm pools with blue night between them. */
vec3 pools(vec3 lamps) {
  float level = dot(lamps, vec3(0.4, 0.55, 0.05));
  return lamps * vec3(1.08, 0.93, 0.68) * clamp(pow(level / 0.27, 0.9), 0.16, 1.5);
}
`;

export const GROUND_FRAGMENT = /* glsl */ `
${LIGHT}${TRAIN}${DETAIL}${GROUND_LIGHT}

void main() {
  vec3 toEye = cameraPosition - vWorld;
  float distance = length(toEye);
  vec3 view = toEye / distance;
  vec2 uv = groundUv(vWorld);
  vec3 map = texture2D(uGroundMap, uv).rgb;
  vec3 smoothN = vec3(map.r * 2.0 - 1.004, 0.0, map.g * 2.0 - 1.004);
  smoothN.y = sqrt(max(1.0 - dot(smoothN, smoothN), 0.05));
  float wear = map.b;

  // Two scales of flocking, so that the repeat does not show.
  vec2 fine = vWorld.xz / 1.1, coarse = mat2(0.8, 0.6, -0.6, 0.8) * vWorld.xz / 3.7;
  vec3 a = texture(uSurface, vec3(fine, 0)).rgb, b = texture(uSurface, vec3(coarse, 0)).rgb;
  vec2 slope = (a.rg - 0.502) * 1.7 + (b.rg - 0.502) * 2.2;
  vec3 n = normalize(smoothN + vec3(slope.x, 0.0, slope.y) * (1.0 - 0.4 * wear));
  float grain = texture(uDetail, vec3(fine, 0)).g * texture(uDetail, vec3(coarse, 0)).g;

  vec3 lampCode = texture2D(uLampMap, uv).rgb;
  vec3 lamps = pools(decodeLight(lampCode, uLightRange.x));
  // The direction in which the lamp light grows tells roughly where it comes from.
  float e = 6.0 / 2048.0;
  vec2 toLamp = vec2(texture2D(uLampMap, uv + vec2(e, 0.0)).g - texture2D(uLampMap, uv - vec2(e, 0.0)).g,
                     texture2D(uLampMap, uv + vec2(0.0, e)).g - texture2D(uLampMap, uv - vec2(0.0, e)).g);
  toLamp /= length(toLamp) + 0.015;
  lamps *= clamp(1.0 + dot((n - smoothN).xz, toLamp) * 1.5, 0.35, 1.8);

  vec3 baked = decodeLight(texture2D(uSkyMap, uv).rgb, uLightRange.y);
  float open = clamp(dot(baked, vec3(0.75)), 0.0, 1.0);
  vec2 train = trainOnSnow(vWorld);
  vec3 light = lamps * uLamps + skyLight(baked, smoothN, n) * (1.0 - 0.75 * train.y) + flashLight(vWorld, n, 0.3) * open;
  light += vec3(0.2, 0.105, 0.04) * train.x * uLamps * (0.7 + 0.6 * dot(n - smoothN, vec3(1.0)));

  vec3 albedo = mix(vec3(0.88, 0.9, 0.93), vec3(0.6, 0.61, 0.64), wear) * (0.25 + 0.83 * grain);
  vec3 color = albedo * light;
  color += light * vec3(1.0, 1.05, 1.15) * sparkle(vWorld, view, distance) * 5.0 * (1.0 - 0.7 * wear);
  // Trodden snow is slightly icy.
  float fresnel = pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 5.0);
  color += reflectedRoom(reflect(-view, n), 0.55) * (0.02 + 0.25 * fresnel) * (0.3 + wear) * open;
  gl_FragColor = vec4(color, 1.0);
  ${OUTPUT}
}
`;

// ---- ice -------------------------------------------------------------------------------------------------------------------

export const ICE_FRAGMENT = /* glsl */ `
${LIGHT}${DETAIL}${GROUND_LIGHT}
uniform sampler2D uReflection;
uniform mat4 uReflectionMatrix;
uniform vec3 uPond;       // x, z, radius
uniform vec4 uSkaters[2]; // x, z, radius of the shadow

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash13(vec3(i, 1.0)), hash13(vec3(i + vec2(1.0, 0.0), 1.0)), f.x),
             mix(hash13(vec3(i + vec2(0.0, 1.0), 1.0)), hash13(vec3(i + vec2(1.0, 1.0), 1.0)), f.x), f.y);
}

/** One thin scratch along the circle around c. */
float scratch(vec2 p, vec2 c, float radius, float width) {
  float d = abs(length(p - c) - radius);
  float w = max(width, fwidth(d));
  return (1.0 - smoothstep(0.0, w, d)) * width / w;
}

void main() {
  vec3 view = normalize(cameraPosition - vWorld);
  vec2 uv = groundUv(vWorld), p = vWorld.xz - uPond.xy;
  vec3 lamps = pools(decodeLight(texture2D(uLampMap, uv).rgb, uLightRange.x));
  vec3 baked = decodeLight(texture2D(uSkyMap, uv).rgb, uLightRange.y);
  float open = clamp(dot(baked, vec3(0.75)), 0.0, 1.0);

  // Skate marks: many arcs, denser where the figures turn.
  float marks = 0.0;
  for (int i = 0; i < 26; i++) {
    vec3 h = hash33(vec3(float(i), 3.0, 7.0));
    vec2 c = (h.xy - 0.5) * uPond.z * 1.5;
    float along = atan(p.y - c.y, p.x - c.x) + h.z * 6.283;
    marks += scratch(p, c, 0.5 + h.z * 3.4, 0.012) * smoothstep(0.1, 0.6, sin(along) + 0.25 * noise(p * 6.0)) * (0.35 + 0.65 * h.x);
  }
  float cloudy = noise(p * 0.9) * 0.6 + noise(p * 2.7 + 4.0) * 0.4;
  float crack = smoothstep(0.03, 0.0, abs(noise(p * 0.75 + 9.0) - 0.5)) * smoothstep(0.45, 0.7, noise(p * 1.7));
  // Loose snow: swept to the edge, a few thin drifts further in, always with a crumbly border.
  float crumbs = texture(uDetail, vec3(vWorld.xz / 0.9, 0)).g * 3.0 - 2.4 + noise(p * 9.0) * 0.5;
  float drift = smoothstep(uPond.z - 2.0, uPond.z + 0.3, length(p) + (noise(p * 1.1) - 0.5) * 1.6);
  drift = max(drift, 0.75 * smoothstep(0.6, 0.95, noise(p * vec2(0.6, 1.5) + 20.0)));
  float dust = smoothstep(0.42, 0.62, drift + (crumbs - 0.6) * 0.45);
  float white = clamp(marks * 0.7 + crack * 0.35 + dust * 0.9, 0.0, 1.0);

  vec2 slope = (texture(uSurface, vec3(vWorld.xz / 2.3, 3)).rg - 0.502) * 0.1 + (vec2(noise(p * 3.0), noise(p * 3.0 + 7.0)) - 0.5) * 0.02;
  vec2 fluff = texture(uSurface, vec3(vWorld.xz / 1.1, 0)).rg - 0.502;
  vec3 n = normalize(vec3(slope.x, 1.0, slope.y) + vec3(fluff.x, 0.0, fluff.y) * 2.6 * dust);
  float shadow = 1.0;
  for (int i = 0; i < 2; i++) shadow *= 1.0 - 0.6 * smoothstep(uSkaters[i].z, uSkaters[i].z * 0.35, length(vWorld.xz - uSkaters[i].xy));

  vec3 light = (lamps * uLamps + skyLight(baked, vec3(0.0, 1.0, 0.0), n)) * shadow + flashLight(vWorld, n, 0.3) * open;
  vec3 deep = mix(vec3(0.02, 0.066, 0.086), vec3(0.1, 0.2, 0.225), cloudy * cloudy);
  vec3 color = mix(deep, vec3(0.82, 0.86, 0.9), white * 0.85) * light;

  float fresnel = 0.05 + 0.95 * pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 4.0);
  vec4 mirror = uReflectionMatrix * vec4(vWorld, 1.0);
  vec2 at = mirror.xy / mirror.w + slope * 0.45;
  float blur = 1.3 + 1.6 * cloudy + 3.0 * white;
  vec3 seen = texture2D(uReflection, at, blur).rgb * 0.7 + texture2D(uReflection, at, blur + 2.0).rgb * 0.3;
  float grain = texture(uDetail, vec3(vWorld.xz / 1.1, 0)).g * texture(uDetail, vec3(vWorld.xz / 3.1, 0)).g;
  color *= mix(1.0, 0.1 + 1.05 * grain, dust);
  color += light * vec3(1.0, 1.05, 1.15) * sparkle(vWorld, view, length(cameraPosition - vWorld)) * 5.0 * dust;
  color += (seen + reflectedRoom(reflect(-view, n), 0.15) * open * 0.6) * fresnel * (1.0 - 0.75 * white) * 1.3;
  gl_FragColor = vec4(color, 1.0);
  ${OUTPUT}
}
`;

// ---- bottle-brush trees ----------------------------------------------------------------------------------------------------

export const TREE_VERTEX = /* glsl */ `
attribute vec4 _kind;
attribute vec4 aPlace; // x, y, z, height
attribute vec4 aLook;  // turn, frost, hue, tile of the light map
uniform float uTime;
uniform float uSpring;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vOnTree;
varying vec3 vUv; // z: how far out a fur cone lies
varying vec4 vLook;
flat varying int vKind;

void main() {
  vKind = int(_kind.x * 255.0 + 0.5);
  float c = cos(aLook.x), s = sin(aLook.x);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  vec3 p = turn * position;
  vOnTree = p;
  vNormal = turn * normal;
  // All brushes are made of the same bristles, so tall trees have more of them.
  vec2 repeats = vKind == 4 ? floor(vec2(0.95, 1.5) * aPlace.w + 1.0) : vKind == 0 ? vec2(max(1.0, floor(aPlace.w * 0.34)), 1.0) : vec2(1.0);
  vUv = vec3(uv * 32.0 * repeats, _kind.y);
  vLook = aLook;
  // A wire with a foot: small trees swing fast, tall ones slowly. The wire bends, the foot rattles a little.
  float speed = 13.0 / sqrt(aPlace.w), phase = aLook.w * 2.4;
  vec2 swing = vec2(sin(uTime * speed + phase), cos(uTime * speed * 0.87 + phase * 1.7));
  float bend = pow(max(p.y - 0.03, 0.0), 1.5) * (0.24 * uSpring + 0.0012);
  p.xz += swing * bend;
  p.y -= bend * bend * 0.6;
  p.y += 0.012 * uSpring * abs(sin(uTime * 19.0 + phase));
  vWorld = aPlace.xyz + p * aPlace.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const TREE_FRAGMENT = /* glsl */ `
${LIGHT}${DETAIL}
uniform sampler2D uBristles;
uniform sampler2D uFur;
uniform sampler2D uLampMap;
uniform sampler2D uSkyMap;
uniform vec2 uLightRange;
uniform float uTiles;
uniform float uTurns;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vOnTree;
varying vec3 vUv;
varying vec4 vLook;
flat varying int vKind;

float mipLevel(vec2 texel) { return max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel))))); }

void main() {
  vec3 toEye = cameraPosition - vWorld;
  float distance = length(toEye);
  vec3 view = toEye / distance;
  vec3 n = normalize(vNormal);
  float along = clamp((vOnTree.y - 0.085) / 0.9, 0.0, 1.0);

  float around = fract(atan(vOnTree.z, vOnTree.x) * 0.15915494 + 1.0);
  vec2 tile = vec2(mod(vLook.w, uTiles), floor(vLook.w / uTiles));
  vec2 lightUv = (tile + 0.06 + 0.88 * vec2(around, along)) / uTiles;
  vec3 lamps = decodeLight(texture2D(uLampMap, lightUv).rgb, uLightRange.x);
  vec3 baked = decodeLight(texture2D(uSkyMap, lightUv).rgb, uLightRange.y);

  vec3 albedo;
  float alpha = 1.0, depth = 1.0, frosted = 0.0;
  if (vKind == 0 || vKind == 4) {
    float out01, frost, tone;
    if (vKind == 0) {
      vec3 brush = texture2D(uBristles, vUv.xy).rgb;
      alpha = brush.r * (1.0 + mipLevel(vUv.xy * vec2(512.0, 256.0)) * 0.22);
      out01 = vUv.y;
      frost = brush.g;
      tone = brush.b;
    } else {
      // The wire winds round and round: between two turns the bristles are thinner.
      float winding = 0.5 + 0.5 * cos((along * uTurns * 2.0 - around * 2.0) * 6.2831853);
      vec3 fur = texture2D(uFur, vUv.xy).rgb;
      float level = mipLevel(vUv.xy * 256.0);
      float reach = fur.r * (0.84 + 0.19 * winding) + 0.02 * level;
      alpha = 0.5 + (reach - vUv.z * 0.93) * mix(9.0, 4.0, min(level * 0.4, 1.0));
      out01 = vUv.z;
      frost = fur.g * smoothstep(0.72, 1.0, vUv.z);
      tone = fur.b;
    }
    alpha = clamp((alpha - 0.5) / max(fwidth(alpha), 0.001) + 0.5, 0.0, 1.0);
    if (alpha < 0.3) discard;
    vec3 green = mix(vec3(0.02, 0.085, 0.046), vLook.z > 0.0 ? vec3(0.062, 0.088, 0.022) : vec3(0.012, 0.068, 0.074), abs(vLook.z));
    // Frost sits on the tips, thicker on bristles that look up and in patches where the brush was dipped.
    float dipped = vLook.y + 0.35 * sin(along * 9.0 + vLook.x) * sin(around * 12.566 + vLook.w);
    frosted = clamp(frost * (0.25 + 1.25 * dipped) + smoothstep(0.75, 1.0, out01) * (dipped - 0.45) * 0.8, 0.0, 1.0);
    albedo = mix(green * (0.5 + 1.4 * tone), vec3(0.8, 0.84, 0.87) * (0.65 + 0.35 * tone), frosted);
    depth = mix(0.05, 1.0, pow(clamp(out01, 0.0, 1.0), 2.6));
  } else if (vKind == 1) {
    albedo = vec3(0.13, 0.12, 0.1);
  } else if (vKind == 2) {
    albedo = vec3(0.42, 0.22, 0.09) * texture(uDetail, vec3(vUv.xy * 0.6, 2)).rgb * 1.7;
  } else {
    albedo = vec3(0.004, 0.012, 0.008);
    depth = 0.2;
  }

  float wrap = 0.75 + 0.5 * dot(n, DOME);
  vec3 light = lamps * uLamps * 1.15 + (uSky[0] * baked.r * wrap + uSky[1] * baked.g + uSky[2] * baked.b) + flashLight(vWorld, n, 0.55) * 0.85;
  light *= depth;
  vec3 color = albedo * light;
  if (vKind == 0 || vKind == 4) {
    // Nylon bristles shine along their edge.
    float rim = pow(1.0 - abs(dot(n, view)), 3.0);
    color += (light * 0.06 + reflectedRoom(reflect(-view, n), 0.5) * 0.05 * depth) * rim * (1.0 - frosted);
    color += light * sparkle(vWorld, view, distance) * 4.0 * frosted;
  }
  gl_FragColor = vec4(color, alpha);
  ${OUTPUT}
}
`;

// ---- strings of bulbs -------------------------------------------------------------------------------------------------------

const HANGING = /* glsl */ `
attribute vec3 aFrom;
attribute vec3 aTo;
attribute vec4 aHang; // t, sag, phase, free for the user
uniform float uTime;
uniform float uSpring;

/** A point on a slack wire that swings around the line between its ends. */
vec3 onWire(float t, out vec3 down) {
  vec3 span = aTo - aFrom;
  vec3 side = normalize(vec3(-span.z, 0.0, span.x) + vec3(1e-5));
  float angle = 0.035 * sin(uTime * 1.1 + aHang.z) + 1.25 * uSpring * sin(uTime * (4.6 + 0.35 * sin(aHang.z)) + aHang.z);
  down = side * sin(angle) - vec3(0.0, 1.0, 0.0) * cos(angle);
  float ripple = uSpring * 0.12 * sin(t * 12.566 + uTime * 11.0 + aHang.z);
  return aFrom + span * t + down * (aHang.y * 4.0 * t * (1.0 - t) + ripple * step(0.001, aHang.y));
}
`;

export const BULB_VERTEX = /* glsl */ `
${HANGING}
attribute vec3 aColor;
varying vec3 vColor;
varying float vSocket;
void main() {
  vec3 down;
  vec3 p = onWire(aHang.x, down);
  vec3 up = -down, right = normalize(cross(up, vec3(0.36, 0.12, 0.93)));
  vec3 q = position * aHang.w;
  p += right * q.x + cross(right, up) * q.z + up * (q.y - aHang.w);
  vSocket = smoothstep(0.55, 0.75, position.y);
  vColor = aColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const BULB_FRAGMENT = /* glsl */ `
uniform float uLamps;
varying vec3 vColor;
varying float vSocket;
void main() {
  gl_FragColor = vec4(mix(vColor * uLamps, vec3(0.01), vSocket), 1.0);
  ${OUTPUT}
}
`;

export const WIRE_VERTEX = /* glsl */ `
${HANGING}
uniform vec2 uPixel; // size of one pixel at distance 1
void main() {
  vec3 down;
  vec3 p = onWire(aHang.x, down);
  vec3 along = normalize(aTo - aFrom);
  vec3 toEye = cameraPosition - p;
  float distance = length(toEye);
  p += normalize(cross(along, toEye)) * aHang.w * max(0.012, 0.6 * uPixel.y * distance);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const WIRE_FRAGMENT = /* glsl */ `
uniform vec3 uSky[3];
void main() {
  gl_FragColor = vec4(vec3(0.004) + uSky[0] * 0.02 + uSky[1] * 0.02, 1.0);
  ${OUTPUT}
}
`;

// ---- smoke and halos ---------------------------------------------------------------------------------------------------------

export const SMOKE_VERTEX = /* glsl */ `
attribute vec3 aFrom;
attribute vec4 aPuff; // age offset, size, random, 1 = comes out of the locomotive
uniform float uTime;
uniform float uSpring;
uniform vec3 uTrack;
uniform float uLocomotive; // angle, radians
uniform float uTrainSpeed; // radians per second
varying vec2 vUv;
varying vec3 vWorld;
varying float vAge;
varying float vSeed;
void main() {
  float life = mix(11.0, 5.0, aPuff.w);
  float age = fract(uTime / life + aPuff.x);
  vec3 p = aFrom;
  if (aPuff.w > 0.5) {
    float angle = uLocomotive - uTrainSpeed * age * life;
    float lead = 1.15 / uTrack.z;
    p = vec3(uTrack.x + uTrack.z * sin(angle + lead), aFrom.y, uTrack.y - uTrack.z * cos(angle + lead));
  }
  float rise = age * (1.0 + 0.6 * age);
  vec2 drift = vec2(0.5, 0.18) * rise + 0.22 * vec2(sin(age * 7.0 + aPuff.z * 6.28), cos(age * 6.0 + aPuff.z * 9.0)) * age;
  drift += uSpring * 2.2 * vec2(sin(uTime * 3.0 + aPuff.z * 20.0), cos(uTime * 2.6 + aPuff.z * 14.0)) * age;
  p += vec3(drift.x, rise * mix(2.3, 1.2, aPuff.w), drift.y) * mix(1.0, 0.8, aPuff.w);
  float size = aPuff.y * (0.32 + 1.5 * age);
  vWorld = p;
  vAge = age;
  vSeed = aPuff.z;
  vUv = position.xy;
  float spin = aPuff.z * 6.28 + age * 1.3;
  vec2 corner = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * position.xy * size;
  vec4 eye = viewMatrix * vec4(p, 1.0);
  eye.xy += corner;
  gl_Position = projectionMatrix * eye;
}
`;

export const SMOKE_FRAGMENT = /* glsl */ `
${LIGHT}
varying vec2 vUv;
varying vec3 vWorld;
varying float vAge;
varying float vSeed;
float soft(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash13(vec3(i, vSeed * 90.0)), hash13(vec3(i + vec2(1.0, 0.0), vSeed * 90.0)), f.x),
             mix(hash13(vec3(i + vec2(0.0, 1.0), vSeed * 90.0)), hash13(vec3(i + vec2(1.0, 1.0), vSeed * 90.0)), f.x), f.y);
}
void main() {
  float r = length(vUv);
  float wool = soft(vUv * 1.8 + 5.0) * 0.55 + soft(vUv * 4.1 + 9.0) * 0.3 + soft(vUv * 8.7) * 0.15;
  float density = smoothstep(1.0, 0.1, r + (0.5 - wool) * 0.95);
  float alpha = density * 0.4 * smoothstep(0.0, 0.08, vAge) * pow(1.0 - vAge, 1.5);
  vec3 puffy = normalize(vec3(vUv.x, 0.5 + vUv.y, 0.5) + 1e-4);
  vec3 light = uSky[0] * 0.5 + uSky[1] * (0.45 + 0.4 * vUv.x) + uSky[2] * (0.35 - 0.3 * vUv.x);
  light += vec3(0.11, 0.055, 0.02) * uLamps * (1.0 - vAge) + flashLight(vWorld, puffy, 0.8) * 0.7;
  gl_FragColor = vec4(light * (0.6 + 0.5 * wool), alpha);
  ${OUTPUT}
}
`;

export const HALO_VERTEX = /* glsl */ `
attribute vec4 aPlace; // x, y, z, size
varying vec2 vUv;
varying float vSize;
void main() {
  vUv = position.xy;
  vSize = aPlace.w;
  vec4 eye = viewMatrix * vec4(aPlace.xyz, 1.0);
  eye.xy += position.xy * (0.7 + 1.3 * aPlace.w);
  eye.z += 0.25 + 0.4 * aPlace.w; // in front of the lantern with its cap of snow
  gl_Position = projectionMatrix * eye;
}
`;

export const HALO_FRAGMENT = /* glsl */ `
uniform float uLamps;
varying vec2 vUv;
varying float vSize;
void main() {
  float r = length(vUv);
  float glow = exp(-r * r * 7.0) * 0.6 + 0.4 * exp(-r * 5.0);
  gl_FragColor = vec4(vec3(1.0, 0.44, 0.11) * uLamps * 0.3 * glow * smoothstep(1.0, 0.6, r) * mix(0.6, 1.0, vSize), 1.0);
  ${OUTPUT}
}
`;
