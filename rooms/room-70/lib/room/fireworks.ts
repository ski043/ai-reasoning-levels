// The village's own fireworks. A launch is one row of numbers in a small texture; everything that
// moves is computed from it in the vertex shader, so a hundred rockets cost the CPU nothing.
import * as THREE from "three";
import { FLASH_GLSL } from "./flash.glsl";
import { flashUniforms, setFlashUniforms } from "./flashUniforms";
import { cloudNoiseTexture, type FxFrame, HASH_GLSL, PREMULTIPLIED, seededRandom, trackPixelScale } from "./fxShared";
import { GLOBE, type Quality } from "./layout";
import { type Flash, MAX_FLASHES } from "./types";

export type FireworkKind = "peony" | "chrysanthemum" | "willow" | "ring" | "crackle" | "palm";
export type FireworkColor = "gold" | "silver" | "red" | "green" | "ice" | "amber";

export interface LaunchOptions {
  kind?: FireworkKind;
  color?: FireworkColor | THREE.Color;
  from?: THREE.Vector3;
  to?: THREE.Vector3;
  /** 1 is a burst of about 5 m radius. */
  size?: number;
}

export interface BurstEvent {
  position: THREE.Vector3;
  kind: FireworkKind;
  size: number;
}

/** Linear colours of the metals that burn: iron, titanium, strontium, barium, copper, charcoal. */
const COLORS: Record<FireworkColor, THREE.Color> = {
  gold: new THREE.Color(1, 0.4, 0.07),
  silver: new THREE.Color(0.95, 0.9, 0.84),
  red: new THREE.Color(1, 0.022, 0.014),
  green: new THREE.Color(0.07, 0.72, 0.13),
  ice: new THREE.Color(0.09, 0.3, 1),
  amber: new THREE.Color(1, 0.2, 0.02),
};

/** How each kind of shell is built. */
interface Recipe {
  stars: number;
  /** Share of the stars in a smaller second shell inside, in the second colour. */
  core: number;
  radius: number;
  drag: number;
  gravity: number;
  starLife: number;
  /** Seconds that the embers behind a star keep glowing. */
  trailLife: number;
  trailPieces: number;
  trailWidth: number;
  headLight: number;
  trailLight: number;
  /** 0 sphere, 1 ring, 2 palm (few thick arms, upwards) */
  shape: 0 | 1 | 2;
  /** Seconds until the loose sparks pop, 0 = they glitter in the trails. */
  crackle: number;
  secondColor: FireworkColor;
  flashSeconds: number;
}

const RECIPES: Record<FireworkKind, Recipe> = {
  peony: { stars: 170, core: 0.24, radius: 5, drag: 2.7, gravity: 2.6, starLife: 1.75, trailLife: 0.13, trailPieces: 3, trailWidth: 0.7, headLight: 12, trailLight: 4.5, shape: 0, crackle: 0, secondColor: "silver", flashSeconds: 0.5 },
  chrysanthemum: { stars: 92, core: 0, radius: 5.8, drag: 2.0, gravity: 2.8, starLife: 2.1, trailLife: 0.42, trailPieces: 9, trailWidth: 0.75, headLight: 10, trailLight: 4.2, shape: 0, crackle: 0, secondColor: "gold", flashSeconds: 0.65 },
  willow: { stars: 64, core: 0, radius: 5.6, drag: 1.45, gravity: 3.6, starLife: 3.5, trailLife: 1.05, trailPieces: 12, trailWidth: 0.7, headLight: 5, trailLight: 3.6, shape: 0, crackle: 0, secondColor: "gold", flashSeconds: 1.2 },
  ring: { stars: 120, core: 0.36, radius: 5.4, drag: 2.5, gravity: 2.0, starLife: 1.8, trailLife: 0.2, trailPieces: 4, trailWidth: 0.7, headLight: 12, trailLight: 4.5, shape: 1, crackle: 0, secondColor: "gold", flashSeconds: 0.5 },
  crackle: { stars: 52, core: 0, radius: 4.8, drag: 2.3, gravity: 2.4, starLife: 1.1, trailLife: 0.34, trailPieces: 6, trailWidth: 0.6, headLight: 6, trailLight: 2.6, shape: 0, crackle: 0.7, secondColor: "silver", flashSeconds: 0.9 },
  palm: { stars: 66, core: 0, radius: 6.4, drag: 1.5, gravity: 3.4, starLife: 2.5, trailLife: 0.6, trailPieces: 10, trailWidth: 1, headLight: 9, trailLight: 4.4, shape: 2, crackle: 0, secondColor: "gold", flashSeconds: 0.9 },
};

const SPARKS: Record<Quality, { launches: number; sparks: number; puffs: number }> = {
  low: { launches: 16, sparks: 560, puffs: 4 },
  medium: { launches: 22, sparks: 900, puffs: 6 },
  high: { launches: 28, sparks: 1300, puffs: 8 },
};

/** Launches that are remembered; the smoke of old ones is still in the air. */
const ROWS = 32;
const TEXELS = 7;
const SMOKE_LAUNCHES = 20;
/** Sparks at the start of each launch that belong to the rising rocket. */
const ROCKET_SPARKS = 72;

const LAUNCH_GLSL = /* glsl */ `
uniform highp sampler2D uLaunches;
uniform float uTime;
uniform int uNewest;            // number of the latest launch
vec4 launchData(int row, int i) { return texelFetch(uLaunches, ivec2(i, row), 0); }
int launchRow(int howLongAgo) { return (uNewest - howLongAgo + ${ROWS * 1024}) % ${ROWS}; }
`;

const SPARK_VERTEX = /* glsl */ `
precision highp float;
precision highp int;
uniform int uSparks;
uniform float uPixelScale;
varying vec2 vPoint;            // position on the streak in units of its half width
varying float vLength;
varying vec3 vColor;
varying vec4 vStyle;            // 0 streak, 1 glow; white core; grain; place along the trail
${HASH_GLSL}
${LAUNCH_GLSL}

const vec3 HOT = vec3(1.0, 0.82, 0.58);

vec3 rocketPosition(vec3 from, vec3 to, float part, float seed) {
  float rise = 1.0 - pow(1.0 - clamp(part, 0.0, 1.0), 1.7);
  float sway = sin(part * 3.14159) * (0.5 + 0.5 * seed);
  float wobble = 0.07 * sin(part * 31.0 + seed * 40.0) * part;
  return mix(from, to, rise) + vec3(sway * (seed - 0.5) * 2.0 + wobble, 0.0, sway * 0.4 + wobble * 0.7);
}

vec3 anyDirection(vec2 rnd) {
  float y = rnd.x * 2.0 - 1.0, a = rnd.y * 6.2831853;
  return vec3(sqrt(1.0 - y * y) * vec2(cos(a), sin(a)), y).xzy;
}

void hide() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }

void main() {
  int row = launchRow(gl_InstanceID / uSparks);
  int index = gl_InstanceID % uSparks;
  vec4 d0 = launchData(row, 0), d1 = launchData(row, 1);
  float sinceLaunch = uTime - d0.w, ascent = d1.w;
  float t = sinceLaunch - ascent;
  vec4 d4 = launchData(row, 4);
  if (sinceLaunch < 0.0 || t > d4.z + d4.w * 4.0 + 1.2) { hide(); return; }
  vec4 d2 = launchData(row, 2), d3 = launchData(row, 3), d5 = launchData(row, 5), d6 = launchData(row, 6);
  vec3 to = d0.xyz, from = d1.xyz;
  vec3 colorA = d2.rgb, colorB = d3.rgb;
  float shape = floor(d2.w), launchSeed = fract(d2.w);
  float radius = d3.w, drag = d4.x, gravity = d4.y, life = d4.z, trailLife = d4.w;
  float starCount = d5.x, core = d5.y, pieces = d5.z, crackle = d5.w;
  float headLight = d6.x, trailLight = d6.y, trailWidth = d6.z, size = d6.w;
  vec4 rnd = hash4(uint(index), uint(launchSeed * 65536.0), 3u);

  vec3 tail, head, color;
  float halfWidth = 0.042, caps = 1.0, brightTail = 1.0, brightHead = 1.0;
  vStyle = vec4(0.0, 0.0, 0.0, 0.0);

  if (index < 2) {
    // The burst itself: a hot flash, and a wide glow that hangs in the liquid
    if (t < 0.0) { hide(); return; }
    float strength = index == 0 ? 22.0 * exp(-t * 18.0) : 0.16 * exp(-t * 3.0) * min(1.0, t * 40.0);
    if (strength < 0.004) { hide(); return; }
    head = tail = to;
    halfWidth = radius * (index == 0 ? 0.3 + t : 1.25);
    color = mix(colorA, HOT, index == 0 ? 0.7 : 0.1) * strength;
    vStyle.x = 1.0;
  } else if (index < ${ROCKET_SPARKS}) {
    float part = sinceLaunch / ascent;
    int k = index - 2;
    if (k < 26) {
      // The rocket and its tail of burning charcoal
      float window = min(0.62, sinceLaunch);
      float age0 = k == 0 ? 0.0 : float(k - 1) / 25.0 * window, age1 = k == 0 ? 0.03 : float(k) / 25.0 * window;
      float t0 = sinceLaunch - age0, t1 = sinceLaunch - age1;
      if (t1 > ascent || (k == 0 && t > 0.0)) { hide(); return; }
      head = rocketPosition(from, to, min(t0, ascent) / ascent, launchSeed) - vec3(0.0, 0.9 * age0 * age0 + 0.2 * age0, 0.0);
      tail = rocketPosition(from, to, t1 / ascent, launchSeed) - vec3(0.0, 0.9 * age1 * age1 + 0.2 * age1, 0.0);
      brightHead = exp(-age0 * 6.5); brightTail = exp(-age1 * 6.5);
      if (k == 0) { color = vec3(1.0, 0.72, 0.4) * 24.0; vStyle.y = 1.0; }
      else { color = vec3(1.0, 0.42, 0.1) * 7.0; caps = 0.0; halfWidth = 0.03 + 0.05 * age0; vStyle.z = 0.8; vStyle.w = t0; }
    } else {
      // Sparks that drop from it
      float born = rnd.x * ascent, age = sinceLaunch - born, ownLife = 0.25 + 0.6 * rnd.y * rnd.y;
      if (age < 0.0 || age > ownLife) { hide(); return; }
      vec3 drift = (anyDirection(rnd.zw) * 0.7 - vec3(0.0, 0.8, 0.0)) * size;
      head = rocketPosition(from, to, born / ascent, launchSeed) + drift * age - vec3(0.0, 1.3 * age * age, 0.0);
      tail = head - (drift - vec3(0.0, 2.6 * age, 0.0)) * 0.03;
      color = mix(vec3(1.0, 0.75, 0.4), vec3(1.0, 0.25, 0.04), age / ownLife) * 11.0 * (1.0 - age / ownLife);
      halfWidth = 0.02;
      vStyle.y = 0.3;
    }
  } else {
    if (t < 0.0) { hide(); return; }
    int k = index - ${ROCKET_SPARKS}, stars = int(starCount);
    int star = k % stars, child = k / stars;
    vec4 starRnd = hash4(uint(star), uint(launchSeed * 65536.0), 5u);
    bool inner = float(star) < core * starCount;

    // Direction of the star: evenly spread, then a little human error
    vec3 direction;
    float speed = 1.0 + (starRnd.w - 0.5) * 0.1;
    float n = (float(star) + 0.5) / starCount;
    vec3 axis = normalize(vec3(launchSeed - 0.5, 0.75, fract(launchSeed * 7.31) - 0.1));
    vec3 sideA = normalize(cross(axis, vec3(0.3, 0.1, 1.0))), sideB = cross(axis, sideA);
    if (shape == 1.0 && !inner) {
      float a = (float(star) - core * starCount) / (starCount * (1.0 - core)) * 6.2831853;
      direction = sideA * cos(a) + sideB * sin(a) + axis * (starRnd.z - 0.5) * 0.04;
      speed = 1.0 + (starRnd.w - 0.5) * 0.03;
    } else if (shape == 2.0) {
      // Eleven fronds, each one a brush of several stars
      float frond = floor(n * 11.0);
      vec4 frondRnd = hash4(uint(frond), uint(launchSeed * 65536.0), 13u);
      float a = (frond / 11.0 + launchSeed + 0.05 * frondRnd.x) * 6.2831853 * 2.0;
      float up = 0.05 + 0.85 * frondRnd.y;
      direction = vec3(cos(a) * sqrt(1.0 - up * up), up, sin(a) * sqrt(1.0 - up * up));
      direction = normalize(direction + (starRnd.xyz - 0.5) * 0.17);
      speed = (0.85 + 0.25 * frondRnd.w) * (0.72 + 0.34 * starRnd.w);
    } else {
      float m = inner ? (float(star) + 0.5) / (core * starCount) : (float(star) + 0.5 - core * starCount) / (starCount * (1.0 - core));
      float y = 1.0 - 2.0 * m, a = float(star) * 2.39996 + launchSeed * 50.0;
      vec3 even = vec3(sqrt(max(1.0 - y * y, 0.0)) * vec2(cos(a), sin(a)), y);
      direction = normalize(sideA * even.x + axis * even.y + sideB * even.z + (starRnd.xyz - 0.5) * 0.16);
    }
    if (inner) speed *= shape == 1.0 ? 0.34 : 0.46;
    float starLife = life * (0.86 + 0.28 * starRnd.x) * (inner ? 0.9 : 1.0);
    vec3 burn = inner ? colorB : colorA;

    // Where the star is at a time: drag stops it, gravity takes over
    #define STAR_AT(s) (to + direction * (radius * speed * (1.0 - exp(-drag * (s)))) - vec3(0.0, gravity / drag * ((s) - (1.0 - exp(-drag * (s))) / drag), 0.0))
    #define EMBER_AT(s, a) (STAR_AT(s) + (direction * radius * speed * drag * exp(-drag * (s)) * 0.05 - vec3(0.0, 0.42, 0.0)) * (a) + 0.035 * (a) * vec3(sin((s) * 4.0 + starRnd.x * 60.0), 0.0, cos((s) * 3.3 + starRnd.y * 60.0)))

    if (child == 0) {
      if (t > starLife) { hide(); return; }
      float part = t / starLife;
      head = STAR_AT(t);
      tail = STAR_AT(max(t - 0.028, 0.0));
      float fade = pow(1.0 - part, 0.55);
      float flicker = part > 0.68 ? 0.35 + 1.3 * step(0.45, hash4(uint(star), uint(uTime * 26.0), 9u).x) : 1.0;
      // White-hot at first, then the colour of the metal, some shells change it half way
      vec3 metal = shape == 0.0 && !inner && crackle == 0.0 ? mix(burn, colorB, smoothstep(0.5, 0.66, part + 0.1 * (starRnd.z - 0.5)) * step(pieces, 4.0) * step(launchSeed, 0.5)) : burn;
      color = mix(metal, HOT, exp(-t * 9.0) * 0.7) * headLight * fade * flicker;
      halfWidth = 0.038 * (inner ? 0.85 : 1.0);
      vStyle.y = 0.25 * fade;
    } else if (float(child) <= pieces) {
      // A piece of the glowing trail. It slides along the path, the embers in it stay where they are.
      float now = min(t, starLife);
      float window = min(trailLife * 3.2, t);
      float s0 = t - float(child - 1) / pieces * window, s1 = t - float(child) / pieces * window;
      if (s1 >= now) { hide(); return; }
      s0 = min(s0, now);
      float age0 = t - s0, age1 = t - s1;
      head = EMBER_AT(s0, age0);
      tail = EMBER_AT(s1, age1);
      float along = 1.0 - 0.5 * now / starLife;
      brightHead = exp(-age0 / trailLife * 1.5) * smoothstep(0.0, 0.05, s0);
      brightTail = exp(-age1 / trailLife * 1.5) * smoothstep(0.0, 0.05, s1);
      vec3 ember = mix(burn, vec3(1.0, 0.3, 0.045), 0.2 + 0.5 * float(pieces > 4.0) * smoothstep(0.0, trailLife * 1.5, age0));
      color = mix(ember, HOT, exp(-t * 6.0) * 0.6) * trailLight * along;
      caps = 0.0;
      halfWidth = 0.03 * trailWidth * (1.0 + 1.3 * age0 / (trailLife + 0.3));
      vStyle.z = pieces > 4.0 ? 0.85 : 0.0;
      vStyle.w = s0 * 1.7 + starRnd.x * 9.0;
    } else if (crackle > 0.0) {
      // Each loose spark pops once, very short and very bright
      float pop = crackle + 1.35 * pow(rnd.x, 1.35), age = t - pop;
      if (age < 0.0 || age > 0.22) { hide(); return; }
      vec3 fling = anyDirection(rnd.yz);
      float reach = 0.55 * size * (0.4 + rnd.w);
      vec3 centre = STAR_AT(min(pop, starLife * 1.35)) + (starRnd.xyz - 0.5) * 0.3 + (rnd.wyz - 0.5) * 1.4 * size;
      head = centre + fling * reach * (1.0 - exp(-age * 14.0));
      tail = centre + fling * reach * (1.0 - exp(-max(age - 0.02, 0.0) * 14.0));
      color = mix(vec3(1.0, 0.9, 0.72), burn, smoothstep(0.0, 0.16, age)) * 40.0 * exp(-age * 19.0);
      halfWidth = 0.022;
      vStyle.y = 1.0;
    } else {
      // Loose glitter that falls out of the trails
      if (pieces < 4.0 || t < 0.12) { hide(); return; }
      float born = rnd.x * starLife * 0.95, age = t - born, ownLife = trailLife * (0.6 + 1.9 * rnd.y * rnd.y) + 0.1;
      if (age < 0.0 || age > ownLife) { hide(); return; }
      vec3 drift = anyDirection(rnd.zw) * 0.34 * trailWidth - vec3(0.0, 0.55, 0.0);
      head = EMBER_AT(born, age) + drift * age;
      tail = head - vec3(drift.x, drift.y - 0.42, drift.z) * 0.03;
      float twinkle = step(0.5, hash4(uint(index), uint(uTime * 22.0 + rnd.w * 20.0), 9u).x);
      color = mix(mix(burn, HOT, 0.5), vec3(1.0, 0.3, 0.05), smoothstep(0.2, 1.0, age / ownLife)) * trailLight * 2.6 * (1.0 - age / ownLife) * (0.15 + 1.5 * twinkle);
      halfWidth = 0.02;
      vStyle.y = 0.4;
    }
  }

  vec3 a = (viewMatrix * vec4(tail, 1.0)).xyz, b = (viewMatrix * vec4(head, 1.0)).xyz;
  if (a.z > -0.5 || b.z > -0.5) { hide(); return; }
  if (vStyle.x < 0.5) {
    halfWidth *= mix(1.0, size, 0.5);
    // Never thinner than a pixel; a thin spark gets dimmer instead.
    float px = uPixelScale / -b.z, atLeast = 0.85 / px;
    color *= mix(1.0, min(1.0, halfWidth / atLeast), 0.8);
    halfWidth = max(halfWidth, atLeast);
  }
  // Streak on the screen, facing the eye
  vec3 along = b - a;
  vec3 view = normalize(b);
  along -= view * dot(along, view);
  float len = length(along);
  vec3 forward = len > 1e-4 ? along / len : vec3(0.0, 1.0, 0.0);
  vec3 side = normalize(cross(view, forward));
  float reach = vStyle.x > 0.5 ? 1.0 : 3.6;
  float end = position.x > 0.0 ? 1.0 : 0.0;
  vec3 corner = mix(a, b, end) + (forward * position.x * caps + side * position.y) * halfWidth * reach;
  vLength = len / halfWidth;
  vPoint = vec2(end * vLength + position.x * caps * reach, position.y * reach);
  vColor = color * mix(brightTail, brightHead, end);
  gl_Position = projectionMatrix * vec4(corner, 1.0);
}
`;

const SPARK_FRAGMENT = /* glsl */ `
varying vec2 vPoint;
varying float vLength;
varying vec3 vColor;
varying vec4 vStyle;
void main() {
  vec3 light;
  if (vStyle.x > 0.5) {
    float r2 = dot(vPoint, vPoint);
    float fall = max(1.0 - r2, 0.0);
    light = vColor * fall * fall * (0.25 + 0.75 / (1.0 + 26.0 * r2));
  } else {
    vec2 d = vec2(vPoint.x - clamp(vPoint.x, 0.0, vLength), vPoint.y);
    float r2 = dot(d, d);
    float line = exp(-1.1 * r2);
    float halo = 0.05 * max(1.0 - r2 / 12.9, 0.0);
    // The middle of a burning star is almost white for the eye.
    float peak = max(vColor.r, max(vColor.g, vColor.b));
    light = mix(vColor, vec3(peak), 0.45 * vStyle.y * exp(-3.0 * r2)) * line + vColor * halo;
    if (vStyle.z > 0.0) {
      // Trails are not lines but thousands of glowing crumbs.
      float cell = floor(vPoint.x * 0.7 + vStyle.w * 40.0);
      float lane = floor(vPoint.y * 0.8 + fract(cell * 0.618) * 3.0);
      float crumb = fract(sin(cell * 12.9898 + lane * 37.719 + floor(vStyle.w * 7.0) * 78.233) * 43758.5453);
      light *= mix(1.0, 0.35 + 1.9 * crumb * crumb, vStyle.z);
    }
  }
  gl_FragColor = vec4(light, 0.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SMOKE_VERTEX = /* glsl */ `
precision highp float;
precision highp int;
uniform int uPuffs;
varying vec2 vShape;
varying vec2 vNoise;
varying vec2 vNoise2;
varying vec4 vColor;
varying float vErode;
${HASH_GLSL}
${LAUNCH_GLSL}
${FLASH_GLSL}
void main() {
  int row = launchRow(gl_InstanceID / uPuffs);
  int index = gl_InstanceID % uPuffs;
  vec4 d0 = launchData(row, 0), d1 = launchData(row, 1), d2 = launchData(row, 2), d3 = launchData(row, 3);
  float t = uTime - d0.w - d1.w;
  vec4 rnd = hash4(uint(index), uint(fract(d2.w) * 65536.0), 21u);
  float life = 4.2 + 2.6 * rnd.x;
  if (d1.w <= 0.0 || t < 0.0 || t > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  float radius = d3.w;
  vec3 away = normalize(rnd.yzw - 0.5) * (0.25 + 0.4 * rnd.x);
  vec3 centre = d0.xyz + away * radius * (1.0 - exp(-1.9 * t)) + vec3(0.28, -0.12, 0.05) * t;
  vec3 light = vec3(0.006, 0.007, 0.011) + d2.rgb * 0.05 * exp(-t * 1.2);
  vec3 toEye = normalize(cameraPosition - centre);
  light += flashLight(centre, toEye, 1.0) * 0.4;
  float opacity = 0.34 * smoothstep(0.0, 0.5, t) * pow(1.0 - t / life, 1.5);
  vColor = vec4(light, 1.0) * opacity;
  vErode = 0.12 + 0.4 * t / life;

  float turn = rnd.y * 6.2832 + t * 0.12 * (rnd.z - 0.5);
  mat2 rotation = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vShape = position.xy;
  vNoise = rotation * position.xy * 0.27 + rnd.xy;
  vNoise2 = rotation * position.xy * 0.6 - rnd.zw + vec2(0.03, 0.02) * t;
  float size = radius * (0.34 + 0.42 * (1.0 - exp(-0.8 * t))) * (0.8 + 0.5 * rnd.w);
  vec4 view = viewMatrix * vec4(centre, 1.0);
  view.xy += position.xy * size;
  gl_Position = projectionMatrix * view;
}
`;

const SMOKE_FRAGMENT = /* glsl */ `
uniform sampler2D uNoise;
varying vec2 vShape;
varying vec2 vNoise;
varying vec2 vNoise2;
varying vec4 vColor;
varying float vErode;
void main() {
  float r2 = dot(vShape, vShape);
  if (r2 > 1.0) discard;
  float cloud = texture2D(uNoise, vNoise).r * 0.65 + texture2D(uNoise, vNoise2).r * 0.35;
  float density = smoothstep(vErode, vErode + 0.4, cloud * (1.0 - 0.55 * r2)) * (1.0 - r2);
  gl_FragColor = vColor * density;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** What the CPU remembers of a launch: enough for light, sound and the eyes of the cat. */
interface Launch {
  from: THREE.Vector3;
  to: THREE.Vector3;
  color: THREE.Color;
  kind: FireworkKind;
  size: number;
  start: number;
  ascent: number;
  seed: number;
  burst: boolean;
  active: boolean;
}

/** One entry of a composed show. Places are given as degrees from the guest's view and a distance. */
interface Cue {
  at: number;
  kind: FireworkKind;
  color: FireworkColor;
  azimuth: number;
  elevation: number;
  distance: number;
  size: number;
}

/** The bells ring twelve times; a rocket that leaves on one bong bursts on the next. */
const BONG_SECONDS = 1.15;
const EYE = new THREE.Vector3(0, 1.62, -5);
const GLOBE_CENTRE = new THREE.Vector3(GLOBE.x, GLOBE.y, GLOBE.z);

export class Fireworks {
  readonly object = new THREE.Group();
  /** Always the four strongest lights, brightest moments first in time; the objects never change. */
  readonly flashes: readonly Flash[] = Array.from({ length: MAX_FLASHES }, () => ({ position: new THREE.Vector3(0, -50, -30), color: new THREE.Color(0, 0, 0) }));
  /** The rocket or burst that a cat would look at. */
  readonly focus = new THREE.Vector3(0, 6, -28);
  onLaunch?: (position: THREE.Vector3) => void;
  onBurst?: (event: BurstEvent) => void;

  private readonly random = seededRandom(31121931);
  private readonly launches: Launch[] = Array.from({ length: ROWS }, () => ({
    from: new THREE.Vector3(), to: new THREE.Vector3(), color: new THREE.Color(), kind: "peony", size: 1, start: 0, ascent: 1, seed: 0, burst: false, active: false,
  }));
  private readonly data = new Float32Array(ROWS * TEXELS * 4);
  private readonly dataTexture = new THREE.DataTexture(this.data, TEXELS, ROWS, THREE.RGBAFormat, THREE.FloatType);
  private readonly shared = { uLaunches: { value: this.dataTexture }, uTime: { value: 0 }, uNewest: { value: 0 } };
  private readonly flashUniforms = flashUniforms();
  private readonly flashOwner: (Launch | null)[] = Array(MAX_FLASHES).fill(null);
  private readonly sparks: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly smoke: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly scratch = new THREE.Vector3();
  private clock = 0;
  private newest = 0;
  private watched: Launch | null = null;
  private cues: Cue[] = [];
  private cueStart = 0;
  private launchPoints: THREE.Vector3[] = [];

  constructor(opts: { quality: Quality }) {
    const { launches, sparks, puffs } = SPARKS[opts.quality];
    this.dataTexture.needsUpdate = true;
    this.smoke = this.createSprites("firework smoke", SMOKE_LAUNCHES * puffs, 30, SMOKE_VERTEX, SMOKE_FRAGMENT, {
      ...this.flashUniforms,
      uPuffs: { value: puffs },
      uNoise: { value: cloudNoiseTexture() },
    });
    const uPixelScale = { value: 1 };
    this.sparks = this.createSprites("firework sparks", launches * sparks, 31, SPARK_VERTEX, SPARK_FRAGMENT, { uSparks: { value: sparks }, uPixelScale });
    trackPixelScale(this.sparks, uPixelScale);
    this.object.add(this.smoke, this.sparks);
  }

  /** Sends up one rocket. What is not given is chosen with taste. */
  launch(o: LaunchOptions = {}): void {
    const kinds = Object.keys(RECIPES) as FireworkKind[];
    const kind = o.kind ?? kinds[Math.floor(this.random() * kinds.length)];
    const size = o.size ?? 0.8 + 0.35 * this.random();
    const to = this.scratch;
    if (o.to) to.copy(o.to);
    else this.placeInView(to, (this.random() - 0.5) * 80, 10 + this.random() * 20, 17 + this.random() * 12);
    this.keepInside(to, RECIPES[kind].radius * size);
    const from = o.from ?? this.nearestLaunchPoint(to);
    this.start(kind, o.color ?? this.usualColor(kind), from, to, size, 0.95 + 0.035 * Math.max(0, to.y - from.y - 10));
  }

  /**
   * A composed programme. Up to twelve single rockets on the bongs of the clock, then groups that
   * come closer and closer, then the finale; the last golden willows fade out at the end.
   */
  show(seconds: number, launchPoints: THREE.Vector3[]): void {
    this.launchPoints = launchPoints.map((p) => p.clone());
    this.cues = composeShow(seconds, this.random);
    this.cueStart = this.clock;
  }

  /** Nothing new is launched; what flies burns out. */
  stop(): void {
    this.cues = [];
  }

  /** True while anything is still in the air or in the programme. */
  get busy(): boolean {
    return this.cues.length > 0 || this.launches.some((l) => l.active);
  }

  update(frame: FxFrame): void {
    this.clock += frame.dt;
    this.shared.uTime.value = this.clock;
    while (this.cues.length && this.clock - this.cueStart >= this.cues[0].at) this.play(this.cues.shift()!);

    let anything = false;
    for (const launch of this.launches) {
      if (!launch.active) continue;
      anything = true;
      const sinceBurst = this.clock - launch.start - launch.ascent;
      if (sinceBurst >= 0 && !launch.burst) {
        launch.burst = true;
        this.takeFlash(launch, true);
        this.onBurst?.({ position: launch.to, kind: launch.kind, size: launch.size });
      }
      if (sinceBurst > 7) launch.active = false;
    }
    this.sparks.visible = this.smoke.visible = anything;
    this.updateFlashes();
    this.updateFocus();
    setFlashUniforms(this.flashUniforms, this.flashes);
  }

  dispose(): void {
    this.dataTexture.dispose();
    for (const mesh of [this.sparks, this.smoke]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  private createSprites(name: string, count: number, renderOrder: number, vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = count;
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      ...PREMULTIPLIED, vertexShader, fragmentShader, side: THREE.DoubleSide, uniforms: { ...this.shared, ...uniforms },
    }));
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = renderOrder;
    return mesh;
  }

  private start(kind: FireworkKind, color: FireworkColor | THREE.Color, from: THREE.Vector3, to: THREE.Vector3, size: number, ascent: number) {
    const recipe = RECIPES[kind];
    this.newest++;
    const row = this.newest % ROWS;
    const launch = this.launches[row];
    launch.kind = kind;
    launch.from.copy(from);
    launch.to.copy(to);
    launch.color.copy(typeof color === "string" ? COLORS[color] : color);
    launch.size = size;
    launch.start = this.clock;
    launch.ascent = ascent;
    launch.seed = 0.001 + 0.998 * this.random();
    launch.burst = false;
    launch.active = true;

    const second = this.secondColor(recipe, color);
    this.data.set([
      ...to.toArray(), launch.start,
      ...from.toArray(), ascent,
      ...launch.color.toArray(), recipe.shape + launch.seed,
      ...second.toArray(), recipe.radius * size,
      recipe.drag, recipe.gravity * Math.sqrt(size), recipe.starLife, recipe.trailLife,
      recipe.stars, recipe.core, recipe.trailPieces, recipe.crackle,
      recipe.headLight, recipe.trailLight, recipe.trailWidth, size,
    ], row * TEXELS * 4);
    this.dataTexture.needsUpdate = true;
    this.shared.uNewest.value = this.newest;
    this.takeFlash(launch, false);
    this.onLaunch?.(launch.from);
  }

  private secondColor(recipe: Recipe, color: FireworkColor | THREE.Color): THREE.Color {
    if (color === recipe.secondColor) return COLORS[color === "gold" ? "silver" : "gold"];
    return COLORS[recipe.secondColor];
  }

  private usualColor(kind: FireworkKind): FireworkColor {
    const pick = (...colors: FireworkColor[]) => colors[Math.floor(this.random() * colors.length)];
    if (kind === "willow" || kind === "palm") return "gold";
    if (kind === "crackle") return pick("silver", "gold");
    if (kind === "chrysanthemum") return pick("gold", "silver", "red", "green");
    return pick("red", "gold", "silver", "ice", "green");
  }

  private placeInView(target: THREE.Vector3, azimuth: number, elevation: number, distance: number) {
    const a = THREE.MathUtils.degToRad(azimuth), e = THREE.MathUtils.degToRad(elevation);
    return target.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).multiplyScalar(distance).add(EYE);
  }

  /** Moves a burst so that no spark reaches the glass, the hotel or the roofs. */
  private keepInside(to: THREE.Vector3, radius: number) {
    to.z = Math.min(to.z, -6.5 - radius);
    to.y = Math.max(to.y, GLOBE.groundY + 5 + radius);
    const room = GLOBE.radius - 1.2 - radius;
    const distance = to.distanceTo(GLOBE_CENTRE);
    if (distance > room) to.sub(GLOBE_CENTRE).multiplyScalar(room / distance).add(GLOBE_CENTRE);
  }

  private nearestLaunchPoint(to: THREE.Vector3): THREE.Vector3 {
    let best: THREE.Vector3 | null = null;
    let bestDistance = Infinity;
    for (const p of this.launchPoints) {
      const d = Math.hypot(p.x - to.x * 0.8, p.z - to.z) * (0.7 + 0.6 * this.random());
      if (d < bestDistance) { best = p; bestDistance = d; }
    }
    return best ?? new THREE.Vector3(to.x * 0.82 + this.random() * 2 - 1, GLOBE.groundY + 0.6, to.z + this.random() * 3 - 1.5);
  }

  private play(cue: Cue) {
    const to = this.placeInView(this.scratch, cue.azimuth, cue.elevation, cue.distance);
    this.keepInside(to, RECIPES[cue.kind].radius * cue.size);
    this.start(cue.kind, cue.color, this.nearestLaunchPoint(to), to, cue.size, BONG_SECONDS);
  }

  /** A rocket may use a free light; a burst takes the weakest one if it has none yet. */
  private takeFlash(launch: Launch, insist: boolean) {
    if (this.flashOwner.includes(launch)) return;
    let weakest = 0;
    for (let i = 1; i < MAX_FLASHES; i++) if (brightness(this.flashes[i].color) < brightness(this.flashes[weakest].color)) weakest = i;
    if (insist || brightness(this.flashes[weakest].color) < 0.01) this.flashOwner[weakest] = launch;
  }

  private updateFlashes() {
    let total = 0;
    for (let i = 0; i < MAX_FLASHES; i++) {
      const launch = this.flashOwner[i];
      const { position, color } = this.flashes[i];
      if (!launch) {
        color.setRGB(0, 0, 0);
        continue;
      }
      const t = this.clock - launch.start - launch.ascent;
      if (t < 0) {
        this.rocketPosition(launch, position);
        color.setRGB(1, 0.5, 0.18).multiplyScalar(0.3 * Math.min(1, (t + launch.ascent) * 5));
        total += luminance(color);
        continue;
      }
      position.copy(launch.to);
      position.y -= 0.35 * t * t;
      const { flashSeconds, crackle } = RECIPES[launch.kind];
      let level = 2.2 * Math.exp(-t / 0.08) + 1.35 * Math.exp(-t / flashSeconds);
      if (crackle > 0 && t > crackle && t < 2.4) level += (0.35 + 0.5 * this.random()) * (1 - (t - crackle) / 1.65);
      color.copy(launch.color).lerp(WHITE_HOT, 0.06 + 0.7 * Math.exp(-t / 0.1));
      // Silver burns brighter than red, but the snow should not turn into a floodlight.
      color.multiplyScalar((level * launch.size * launch.size * 0.75) / (0.3 + 0.7 * luminance(launch.color)));
      total += luminance(color);
      if (level < 0.004) this.flashOwner[i] = null;
    }
    // In the finale the eye closes a little instead of seeing only white.
    for (const { color } of this.flashes) color.multiplyScalar(1 / (1 + 0.22 * total));
  }

  /** The cat looks at the newest burst for a moment, then at the next rocket that comes up. */
  private updateFocus() {
    let best: Launch | null = null;
    let most = 0;
    for (const launch of this.launches) {
      if (!launch.active) continue;
      const t = this.clock - launch.start - launch.ascent;
      let interest = t < 0 ? 0.45 + 0.35 * (1 + t / launch.ascent) : 1.25 * launch.size * Math.exp(-t / 0.7);
      if (launch === this.watched) interest *= 1.3;
      if (interest > most) { most = interest; best = launch; }
    }
    this.watched = best;
    if (best && most > 0.05) this.rocketPosition(best, this.focus);
  }

  /** The same path as in the vertex shader; stays at the burst afterwards. */
  private rocketPosition(launch: Launch, target: THREE.Vector3) {
    const part = THREE.MathUtils.clamp((this.clock - launch.start) / launch.ascent, 0, 1);
    const sway = Math.sin(part * Math.PI) * (0.5 + 0.5 * launch.seed);
    target.lerpVectors(launch.from, launch.to, 1 - (1 - part) ** 1.7);
    target.x += sway * (launch.seed - 0.5) * 2;
    target.z += sway * 0.4;
  }
}

const WHITE_HOT = new THREE.Color(1, 0.82, 0.58);

function brightness(c: THREE.Color): number {
  return c.r + c.g + c.b;
}

function luminance(c: THREE.Color): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

/** Azimuth, elevation, distance and size; the middle is left to the cat's face. */
type Place = [azimuth: number, elevation: number, distance: number, size?: number];

function composeShow(seconds: number, random: () => number): Cue[] {
  const cues: Cue[] = [];
  const add = (at: number, kind: FireworkKind, color: FireworkColor, [azimuth, elevation, distance, size = 1]: Place) =>
    cues.push({ at, kind, color, azimuth, elevation, distance, size });

  // One shell for each bong, a little richer each time
  const opening: [FireworkKind, FireworkColor, Place][][] = [
    [["chrysanthemum", "gold", [0, 16, 25, 1.05]]],
    [["peony", "silver", [-24, 11, 23]]],
    [["peony", "red", [23, 13, 23]]],
    [["willow", "gold", [-9, 18, 24, 0.95]]],
    [["ring", "ice", [27, 9, 22]]],
    [["chrysanthemum", "silver", [-28, 14, 24]]],
    [["peony", "green", [12, 16, 26]], ["peony", "red", [-13, 7, 29, 0.7]]],
    [["crackle", "gold", [-34, 8, 20]]],
    [["ring", "red", [2, 18, 24, 1.05]]],
    [["palm", "gold", [31, 12, 23, 0.95]]],
    [["chrysanthemum", "red", [-22, 15, 24]], ["crackle", "silver", [24, 7, 26, 0.8]]],
    [["willow", "gold", [0, 19, 22, 1.2]], ["peony", "ice", [-30, 7, 26, 0.8]], ["peony", "ice", [30, 7, 26, 0.8]]],
  ];
  const finaleLength = Math.min(8.5, seconds * 0.35);
  const bongs = THREE.MathUtils.clamp(Math.floor((seconds - finaleLength) / BONG_SECONDS), 1, opening.length);
  for (let i = 0; i < bongs; i++) for (const [kind, color, place] of opening[i]) add(i * BONG_SECONDS, kind, color, place);

  // Groups in which one idea answers the other
  const groups: ((at: number) => void)[] = [
    (at) => [-36, -18, 18, 36].forEach((a, i) => add(at + i * 0.2, "peony", i % 2 ? "silver" : "red", [a, 9 + 4 * (i % 3), 24, 0.85])),
    (at) => { add(at, "palm", "gold", [-25, 13, 23]); add(at + 0.35, "palm", "gold", [22, 14, 23]); add(at + 1.2, "crackle", "silver", [0, 18, 25]); },
    (at) => { add(at, "ring", "green", [-20, 15, 24]); add(at + 0.3, "ring", "ice", [18, 10, 23]); add(at + 0.9, "chrysanthemum", "gold", [2, 17, 25, 1.1]); },
    (at) => [30, 10, -12, -32].forEach((a, i) => add(at + i * 0.24, "chrysanthemum", i % 2 ? "gold" : "silver", [a, 16 - 2.5 * i, 24, 0.85])),
    (at) => { add(at, "willow", "gold", [-20, 18, 23]); add(at + 0.5, "willow", "gold", [21, 17, 23]); add(at + 1.1, "peony", "red", [0, 10, 30, 0.8]); },
  ];
  const finaleStart = seconds - finaleLength;
  let at = bongs * BONG_SECONDS + 0.5;
  for (let i = 0, gap = 2.9; at < finaleStart - 1.6; i++, gap = Math.max(1.7, gap - 0.3)) {
    groups[i % groups.length](at);
    at += gap;
  }

  // Finale: a fan from left to right and back, everything at once, and gold that hangs in the air
  const fan: FireworkColor[] = ["gold", "red", "gold", "silver", "gold", "red", "gold"];
  fan.forEach((color, i) => add(finaleStart + i * 0.14, "peony", color, [-39 + 13 * i, 8 + 4 * (i % 2), 22, 0.72]));
  fan.forEach((color, i) => add(finaleStart + 1.5 + i * 0.12, i % 2 ? "crackle" : "chrysanthemum", i % 2 ? "silver" : color, [37 - 12.5 * i + 4 * random(), 13 + 5 * (i % 2), 23, 0.8]));
  [-16, 14, 0].forEach((a, i) => add(finaleStart + 2.6 + i * 0.25, "crackle", "silver", [a, 13 + 3.5 * i, 24, 1.05]));
  const last = finaleStart + finaleLength - 5.2;
  [-31, 31, 0].forEach((a, i) => add(last + (i === 2 ? 0.45 : 0), "willow", "gold", [a, i === 2 ? 21 : 17, 23, i === 2 ? 1.3 : 1.05]));
  return cues.sort((a, b) => a.at - b.at);
}
