/** The program that draws all solid things, in every scale. */
import { BULBS, LIGHTS, NOISE, REFLECTIONS, SQUASH } from "./common";

export const KINDS = ["plain", "mural", "stars", "print", "lamp", "moon", "fairy", "window", "ember", "glass"];

export const placing = (bones: number) => /* glsl */ `
#define BONES ${bones}
uniform mat4 uView;
uniform vec3 uOrigin, uExtent;
uniform vec4 uBone[BONES * 2];
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;

export const worldVertex = (bones: number) => /* glsl */ `
${placing(bones)}
layout(location = 0) in vec4 aPlace;
layout(location = 1) in vec4 aNormal;
layout(location = 2) in vec4 aTint;
layout(location = 3) in vec2 aUv;
layout(location = 4) in vec2 aLight;
uniform ivec2 uAbsent;  // bones that are not drawn, such as the visitor's own body
out vec3 vSpot;
out vec3 vNormal;
out vec3 vTint;
out vec2 vUv;
out vec2 vLight;
flat out int vMaterial;
void main() {
  int bone = int(aPlace.w + 0.5);
  vec4 q = uBone[bone * 2], move = uBone[bone * 2 + 1];
  vSpot = turn(q, (aPlace.xyz / 65535.0 * uExtent + uOrigin) * move.w) + move.xyz;
  vNormal = turn(q, aNormal.xyz);
  vTint = aTint.rgb / 255.0;
  vTint *= vTint * (vTint * 0.305306 + 0.682171) + 0.012523;  // sRGB to linear
  vUv = aUv * 16.0;
  vLight = aLight;
  vMaterial = int(aTint.a + 0.5);
  gl_Position = uView * vec4(vSpot, 1.0);
  if (bone >= uAbsent.x && bone <= uAbsent.y) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

/** Repeats a piece of code for every bulb. Graphics drivers handle that much better than a loop. */
const eachBulb = (code: (k: number) => string) => Array.from({ length: BULBS }, (_, k) => code(k)).join("\n");

export const worldFragment = (materials: number) => /* glsl */ `
#define MATERIALS ${materials}
in vec3 vSpot;
in vec3 vNormal;
in vec3 vTint;
in vec2 vUv;
in vec2 vLight;
flat in int vMaterial;
out vec4 color;

uniform vec4 uSurface[MATERIALS];  // layer, relief, roughness, metal
uniform vec4 uNature[MATERIALS];   // sheen, sparkle, kind
uniform sampler2DArray uColor, uRelief;
uniform sampler2D uLampMap, uGlowMap, uRestMap, uMural, uPrints;
uniform vec3 uLampScale, uGlowScale;
uniform float uFlashScale;
uniform vec3 uEye;
uniform float uTime, uHaze, uStars;
uniform vec3 uHazeColor;
uniform bool uUnmapped;  // the doll moves, so its light is worked out on the spot
uniform bool uSimple;    // no reflections: far away, or while a reflection is being painted
uniform bool uReflection;
${LIGHTS}
${NOISE}
${SQUASH}
${REFLECTIONS}

/** The mural from very close: rounds off its pixels instead of showing little steps. */
vec3 mural(vec2 uv) {
  vec2 size = vec2(textureSize(uMural, 0)), p = uv * size - 0.5, f = fract(p);
  float zoom = length(fwidth(uv * size));
  vec3 plain = texture(uMural, uv).rgb;
  if (zoom > 1.0) return plain;
  p -= f;
  vec2 g = 1.0 - f, a = g * g * g / 6.0, b = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, d = f * f * f / 6.0, c = 1.0 - a - b - d;
  vec2 low = (p + b / (a + b) - 0.5) / size, high = (p + d / (c + d) + 1.5) / size, share = c + d;
  vec3 soft = mix(mix(textureLod(uMural, low, 0.0).rgb, textureLod(uMural, vec2(high.x, low.y), 0.0).rgb, share.x),
                  mix(textureLod(uMural, vec2(low.x, high.y), 0.0).rgb, textureLod(uMural, high, 0.0).rgb, share.x), share.y);
  return mix(soft, plain, smoothstep(0.55, 1.0, zoom));
}

float bright(vec3 c) { return dot(c, vec3(0.25, 0.6, 0.15)); }

/** Leans a normal by the slopes painted in a relief texture, without needing stored tangents. */
vec3 lean(vec3 n, vec2 uv, vec2 slope) {
  vec3 px = dFdx(vSpot), py = dFdy(vSpot);
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 a = cross(py, n), b = cross(n, px);
  vec3 t = a * ux.x + b * uy.x, s = a * ux.y + b * uy.y;
  float k = max(dot(t, t), dot(s, s));
  return k > 0.0 ? normalize(n + (t * slope.x + s * slope.y) * inversesqrt(k)) : n;
}

/** Five-pointed stars, some large, most small, scattered over the ceiling. */
float stars(vec2 p, out float glow) {
  float shape = 0.0;
  float soft = max(length(dFdx(p)), length(dFdy(p))) * 1.1 + 0.0008; // taken from the whole ceiling: r jumps from cell to cell
  glow = 0.0;
  for (int layer = 0; layer < 2; layer++) {
    float cell = layer == 0 ? 0.46 : 0.19;
    vec2 id = floor(p / cell);
    vec2 spot = (vec2(hash(id + 3.1), hash(id + 17.7)) * 0.6 + 0.2) * cell;
    float dice = hash(id + 41.3);
    vec2 d = p - id * cell - spot;
    float size = (layer == 0 ? 0.034 : 0.013) * (0.6 + 0.7 * dice);
    float a = atan(d.x, d.y) + dice * 6.0, r = length(d);
    float edge = size * (0.62 + 0.38 * cos(5.0 * a));
    float on = step(layer == 0 ? 0.35 : 0.45, dice);
    float body = on * (1.0 - smoothstep(edge - soft, edge + soft, r));
    shape = max(shape, body);
    glow += on * exp(-r / size * 1.5) * 0.10;
  }
  return shape;
}

void main() {
  vec4 surface = uSurface[vMaterial], nature = uNature[vMaterial];
  int kind = int(nature.z + 0.5);
  vec3 toEye = uEye - vSpot;
  float far = length(toEye);
  vec3 v = toEye / far;
  vec3 flatNormal = normalize(vNormal);
  if (!gl_FrontFacing) flatNormal = -flatNormal;

  vec3 paint = texture(uColor, vec3(vUv, surface.x)).rgb;
  vec4 relief = texture(uRelief, vec3(vUv, surface.x));
  if (kind == 1) paint = mural(vUv) * (0.9 + 0.2 * relief.b);
  else if (kind == 3 || kind == 5) paint = texture(uPrints, vUv).rgb;
  vec3 albedo = paint * vTint;
  float rough = kind == 1 ? 1.0 : clamp(relief.b * surface.z, 0.07, 1.0);
  float metal = surface.w;
  float glowing = 0.0;
  float star = 0.0;
  if (kind == 2) {
    albedo = vec3(0.012, 0.020, 0.062) * (0.8 + 0.5 * paint.g);
    star = stars(vUv - 4.0, glowing);
    albedo = mix(albedo, vec3(0.62, 0.55, 0.36), star);
    rough = 0.8;
  }
  vec3 n = surface.y > 0.0 && kind != 1 ? lean(flatNormal, vUv, (relief.rg - 0.5) * 2.0 * surface.y) : flatNormal;

  float a = rough * rough;
  vec3 base = mix(vec3(0.04), albedo, metal);

  // every lamp: where its light comes from and how much could arrive here
  vec3 toLight = vec3(0.0), lamps = vec3(0.0), gleam = vec3(0.0), rest;
  float straight = 1e-4, near, nv = max(dot(n, v), 0.02);
${eachBulb((k) => /* glsl */ `  {
    vec3 l = uBulb[${k}].xyz - vSpot;
    float i = inversesqrt(dot(l, l) + 0.004), power = uBulbColor[${k}].g * i * i, facing = max(dot(flatNormal, l * i), 0.0);
    toLight += l * (power * i);
    straight += power * facing;
    if (uUnmapped) lamps += uBulbColor[${k}] / (1.0 / (i * i) + 0.2) * (facing * 0.62 + 0.16 + 0.10 * flatNormal.y);
  }`)}
  if (rough < 0.85 && uLamp > 0.01) {  // how each of them gleams on this surface
${eachBulb((k) => /* glsl */ `    {
      vec3 l = uBulb[${k}].xyz - vSpot;
      float i = inversesqrt(dot(l, l) + 0.004);
      l *= i;
      float nl = max(dot(n, l), 0.0), lh = 0.5 + 0.5 * dot(l, v), wide = min(a + uBulb[${k}].w * 0.5 * i, 1.0), nh = nl + nv;
      float t = nh * nh / (4.0 * lh + 1e-4) * (wide * wide - 1.0) + 1.0;
      gleam += uBulbColor[${k}] * (nl * i * i * a * a / (t * t * (lh + 0.02)));
    }`)}
    gleam *= 0.25 * (base + (1.0 - base) * pow(1.0 - nv, 5.0));
  }

  // light that was worked out beforehand, one part per group of lamps
  if (uUnmapped) {
    vec3 hearth = vec3(-3.4, 0.5, -0.6) - vSpot;
    float q = dot(hearth, hearth) + 0.3;
    float fire = max(dot(flatNormal, hearth) / sqrt(q), 0.0) * 1.2 / q;
    vec3 moon = vec3(0.0, 2.5, -2.9) - vSpot;
    float cool = (0.35 + 0.65 * max(dot(flatNormal, normalize(moon)), 0.0)) * 0.10;
    rest = uFire * fire + uCool * cool + uFlash * (0.15 + 0.15 * flatNormal.y);
    near = 0.75 + 0.25 * flatNormal.y;
  } else {
    lamps = texture(uLampMap, vLight).rgb;
    lamps = lamps * lamps * lamps * uLampScale;
    vec3 glow = texture(uGlowMap, vLight).rgb;
    glow = glow * glow * glow * uGlowScale;
    glow.g /= 1.0 + 0.30 * glow.g;  // the lights in the rim of the globe are very close to the snow
    vec3 more = texture(uRestMap, vLight).rgb;
    more = more * more * more;
    near = more.g;
    rest = uFire * glow.r + uCool * glow.g + uWarm * glow.b + uFlash * more.r * uFlashScale;
  }
  float share = uUnmapped ? 0.8 : clamp(bright(lamps) / straight, 0.0, 1.0);  // how much of the lamps reaches this spot directly
  vec3 light = lamps * uLamp + rest + uAmbient * near;

  // painted relief catches the light on the side of the nearest lamp
  vec3 from = normalize(toLight * inversesqrt(dot(toLight, toLight) + 1e-6) * (0.15 + uLamp) + vec3(0.0, 0.35, 0.0));
  float bend = (0.42 + 0.58 * max(dot(n, from), 0.0)) / (0.42 + 0.58 * max(dot(flatNormal, from), 0.0));
  light *= clamp(bend, 0.35, 1.7);

  vec3 result = albedo * (1.0 - metal) * light + min(gleam * uLamp * share, vec3(12.0));

  if (!uSimple) {
    vec3 r = reflect(-v, n);
    vec4 k = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
    float m = min(k.x * k.x, exp2(-9.28 * nv)) * k.x + k.y;
    vec2 ab = vec2(-1.04, 1.04) * m + k.zw;
    float seen = bright(light) + 0.012;
    float open = min(1.15, seen / (seen + 0.07)) * mix(1.0, near, 0.6);
    result += surroundings(vSpot, r, rough) * (base * ab.x + ab.y) * open;
  }

  if (nature.x > 0.0) result += light * mix(albedo, vec3(bright(albedo)), 0.3) * nature.x * pow(1.0 - nv, 2.5) * 1.1;

  if (nature.y > 0.0 && far < 30.0) {  // crystals in the snow
    vec3 q = floor(vSpot * 230.0);
    float dice = hash(q);
    vec3 facet = normalize(vec3(hash(q + 5.1), hash(q + 9.7), hash(q + 2.3)) - 0.5 + n * 0.4);
    result += light * step(0.955, dice) * pow(max(dot(facet, normalize(v + from)), 0.0), 38.0) * 9.0 * smoothstep(14.0, 2.0, far);
  }

  if (kind == 1) {
    // the painted windows of the village and the grand hotel light up when it gets dark
    float pane = smoothstep(0.50, 0.70, paint.r - paint.b) * smoothstep(0.50, 0.58, paint.g / max(paint.r, 0.01)) * smoothstep(0.45, 0.7, paint.r);
    pane *= float(vUv.x < 0.16 || (vUv.x > 0.782 && vUv.x < 0.856));
    result += vec3(1.0, 0.62, 0.22) * pane * (0.05 + 0.85 * (1.0 - uLamp));
  } else if (kind == 2) {
    float breath = 0.82 + 0.18 * sin(uTime * 0.9 + hash(floor(vUv * 5.0)) * 6.3);
    result += vec3(0.42, 0.95, 0.80) * (star * 0.62 + glowing) * uStars * breath;
  } else if (kind == 4) {
    float shine = 0.0;
    for (int k = 0; k < BULBS; k++) { vec3 l = uBulb[k].xyz - vSpot; shine += uBulbColor[k].r / (dot(l, l) + 0.0008); }
    bool bulb = surface.y == 0.0;
    result += vTint * paint * uLamp * (bulb ? 5.0 * (0.55 + 0.45 * nv) : min(shine * 0.066, 3.2));
  } else if (kind == 5) {
    result = result * 0.8 + paint * (vec3(0.34, 0.33, 0.30) + vec3(0.44, 0.56, 0.72) * (1.0 - uLamp)) + uFlash * paint * 0.05;
  } else if (kind == 6) {
    float mine = hash(floor(vSpot * 7.0));
    float pulse = 0.72 + 0.28 * sin(uTime * (1.3 + mine) + mine * 40.0);
    result += vTint * (2.6 + 1.6 * nv) * pulse;
  } else if (kind == 7) {
    vec2 uv = clamp(vUv, 0.0, 1.0);
    float drawn = 0.17 + 0.05 * sin(uv.y * 5.0) + 0.04 * (1.0 - uv.y);
    float curtain = smoothstep(drawn + 0.03, drawn - 0.03, min(uv.x, 1.0 - uv.x));
    float folds = 0.75 + 0.25 * sin(uv.x * 90.0);
    float lampAt = exp(-3.0 * length((uv - vec2(0.62, 0.55)) * vec2(1.0, 1.2)));
    result += vTint * mix(0.75 + 1.5 * lampAt, 0.55 * folds, curtain) * 1.15;
  } else if (kind == 8) {
    float heat = cloud(vUv * 9.0 + vec2(0.0, -uTime * 0.03)) * 0.7 + 0.3 * noise(vUv * 31.0);
    float below = smoothstep(0.40, 0.16, vSpot.y);
    float crack = smoothstep(0.47, 0.68, heat + below * 0.16);
    result += vec3(1.0, 0.22, 0.03) * crack * (0.5 + 1.1 * below) * (uFire.r * 0.16 + 0.35);
  }

  float haze = 1.0 - exp(-far * uHaze);
  result = mix(result, uHazeColor, haze);
  color = vec4(uReflection ? min(result, 14.0) : squash(result), 1.0);
}
`;
