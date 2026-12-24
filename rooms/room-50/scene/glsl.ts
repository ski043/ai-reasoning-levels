/** Shader code that every surface shares: the light of the room, and the water in it. */

export const COMMON = /* glsl */ `
#define PI 3.14159265
uniform float uTime;
uniform vec3 uLamps;            // brightness and colour of each group of lights
uniform vec3 uTree;
uniform vec3 uSea;
uniform vec3 uFire;
uniform vec4 uMover[4];         // small lights that move: position, size
uniform vec3 uMoverColour[4];
uniform float uLevel;           // height of the water in the room; below zero when dry
uniform float uWet;             // how high the walls are still wet
uniform float uWaves;
uniform vec3 uAbsorb;           // colours that water swallows, per metre
uniform vec3 uDeep;             // the glow of the water itself
uniform sampler2D uCaustics;

// interpolation can push a value just past its end, and a power of something negative is a hole in the picture
float power(float x, float e) { return pow(max(x, 0.), e); }
float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash3(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }

float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }

float wave(vec2 p) {
  return uWaves * (sin(p.x * 2.1 + uTime * 1.5) * .5 + sin(p.y * 2.9 - uTime * 1.9) * .3 + sin((p.x + p.y) * 4.3 + uTime * 2.6) * .16 + sin((p.x * .7 - p.y) * 7.1 - uTime * 3.3) * .07);
}

float caustic(vec3 p) {
  vec2 q = p.xz + p.y * vec2(.21, .13);
  float a = texture2D(uCaustics, q * .34 + uTime * vec2(.021, .013)).r;
  float b = texture2D(uCaustics, q * .41 - uTime * vec2(.017, .023) + .37).r;
  return min(a, b) * 2.2;
}

/** How much of the way from the eye to p lies under water, in metres. The sea behind the glass is another matter. */
float wetPath(vec3 p) {
  if (uLevel < 0.) return 0.;
  vec3 way = p - cameraPosition + 1e-5, walls = (sign(way) * vec3(3.1, 99., 3.6) - cameraPosition) / way;
  way *= clamp(min(walls.x, walls.z), 0., 1.);
  float a = cameraPosition.y, b = a + way.y;
  return length(way) * clamp((uLevel - min(a, b)) / max(abs(way.y), 1e-3), 0., 1.);
}

/** For solid things. */
vec3 throughWater(vec3 c, vec3 p) {
  float s = wetPath(p);
  if (s <= 0.) return c;
  return c * exp(-s * uAbsorb) + uDeep * (1. - exp(-s * .16));
}
/** For see-through things whose colour is already multiplied by their alpha. */
vec4 throughWater(vec4 c, vec3 p) {
  float s = wetPath(p);
  if (s <= 0.) return c;
  return vec4(c.rgb * exp(-s * uAbsorb) + uDeep * (1. - exp(-s * .16)) * c.a, c.a);
}
/** For light that is only added on top. */
vec4 glowThroughWater(vec3 c, vec3 p) { return vec4(c * exp(-wetPath(p) * uAbsorb), 1.); }

/** The chandelier is a jellyfish. Out of water it only pretends to be a lamp. p counts from its hem, uAlive says how awake it is. */
uniform float uAlive;
uniform vec3 uDrag;             // which way its strings trail
vec3 jelly(vec3 p) {
  float beat = sin(uTime * 2.6), a = atan(p.z, p.x), down = max(-p.y, 0.), up = clamp(p.y / .3, 0., 1.);
  float squeeze = 1. + uAlive * (.13 * beat * (1. - up * .8) + .03 * sin(a * 8. + uTime * 3.) * (1. - up));
  vec3 q = p;
  q.xz *= mix(squeeze, 1. + uAlive * .07 * beat, smoothstep(0., .4, down));
  q.y *= 1. - uAlive * .10 * beat * up;
  float t = down * down * 2.2 + down * .35;
  q.xz += uAlive * t * vec2(.30 * sin(uTime * 2.6 - down * 7. + a * 2.), .30 * cos(uTime * 2.1 - down * 6. + a * 3.));
  q += uDrag * t * 1.5;
  q.y -= uAlive * down * .55;
  // the draught of the room
  q.xz += (1. - uAlive) * down * down * .05 * vec2(sin(uTime * .9 + a), cos(uTime * .7 + a * 2.));
  return q;
}

vec3 movers(vec3 p, vec3 n) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec3 d = uMover[i].xyz - p;
    float r2 = dot(d, d);
    sum += uMoverColour[i] * max(dot(n, d) * inversesqrt(r2 + 1e-4) * .75 + .25, 0.) / (r2 + uMover[i].w);
  }
  return sum;
}
`;

/**
 * Reflections: cube maps of the room, corrected so that they line up with the walls.
 * One shows the room lit by its lamps alone, the other by everything else.
 */
export const REFLECT = /* glsl */ `
uniform samplerCube uEnv;
uniform samplerCube uEnvRest;
uniform float uEnvLod;
uniform float uEnvLevel;
uniform vec3 uEnvAt;
const vec3 ROOM_MIN = vec3(-3.1, 0., -3.6), ROOM_MAX = vec3(3.1, 3.75, 3.6);

vec3 reflection(vec3 p, vec3 r, float rough) {
  vec3 a = (ROOM_MAX - p) / r, b = (ROOM_MIN - p) / r, m = max(a, b);
  float t = max(min(min(m.x, m.y), m.z), 0.);
  vec3 d = p + r * t - uEnvAt;
  d = mix(d, r * 3., smoothstep(.25, .8, rough) * .6);
  float lod = uEnvLod * rough * (2. - rough);
  return textureLod(uEnv, d, lod).rgb * uLamps + textureLod(uEnvRest, d, lod).rgb * uEnvLevel;
}

vec2 splitSum(float rough, float nv) {
  const vec4 c0 = vec4(-1., -.0275, -.572, .022), c1 = vec4(1., .0425, 1.04, -.04);
  vec4 r = rough * c0 + c1;
  float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a + r.zw;
}
`;

/** What lies outside the window: moonlight, village light, and a lot of water. */
export const OUTSIDE = /* glsl */ `
uniform vec3 uMoonAt;
uniform vec3 uMoonColour;
uniform vec3 uVillageColour;
uniform vec3 uPane;             // light that falls out of our window
uniform float uFog;
uniform float uDusk;            // brightness of the water itself

vec3 seaColour(vec3 dir) {
  vec3 moon = normalize(uMoonAt - vec3(0., 1.6, 0.));
  float m = max(dot(dir, moon), 0.);
  float up = clamp(dir.y * 1.6 + .32, 0., 1.);
  vec3 c = mix(vec3(.010, .034, .074), vec3(.012, .050, .118), up);
  c += uMoonColour * (.055 * power(m, 5.) + .16 * power(m, 40.) + .30 * power(m, 420.));
  c += uVillageColour * .020 * exp(-power(abs(dir.y + .01) * 9., 2.)) * smoothstep(.75, 1., -dir.z);
  return c * uDusk;
}

vec3 seaFog(vec3 c, vec3 p) {
  vec3 d = p - cameraPosition;
  float s = length(d);
  // only the part of the way behind the glass counts
  float inside = clamp((-3.6 - cameraPosition.z) / min(d.z, -1e-3), 0., 1.);
  float way = s * (1. - inside);
  vec3 keep = exp(-way * uFog * vec3(1.45, .92, .74));
  return c * keep + seaColour(d / s) * (1. - keep);
}

vec3 paneLight(vec3 p, vec3 n) {
  vec3 d = p - vec3(0., 1.9, -3.6);
  float r2 = dot(d, d);
  vec3 l = d * inversesqrt(r2);
  float beam = smoothstep(.12, .95, -l.z) * max(dot(n, -l) * .8 + .2, 0.);
  return uPane * beam * 3. / (r2 + 2.);
}
`;
