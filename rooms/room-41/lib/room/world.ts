import { Color, Vector2, Vector3, type Texture } from "three";

/**
 * One set of uniforms describes the state of the world, and every shader reads it:
 * the three light groups baked for the room, the great lamp's beams, the water
 * outside, and where the surface of the sea is.
 *
 * Coordinates: metres, Y up. The windows look towards -Z. The room never moves;
 * when the tower rises, the sea bed and the surface of the sea move instead.
 */
export const LENS = new Vector3(0, 3.36, 0);
export const GLASS_RADIUS = 5.2;
export const SEABED_Y = -3.1;
export const SUN_AZIMUTH = (-13 * Math.PI) / 180;

export const world = {
  uTime: { value: 0 },
  /** Weight and colour of each baked light group. */
  uLamp: { value: new Color(1, 1, 1) },
  uSea: { value: new Color(0, 0, 0) },
  uSun: { value: new Color(0, 0, 0) },
  /** 0..1, how bright the great lamp burns, its bearing, and how far its beams dip. */
  uBeam: { value: 1 },
  uBeamAngle: { value: 0.4 },
  uBeamDip: { value: 1 },
  /** Height of the sea surface above the room's floor. Far overhead when the tower is on the bottom. */
  uLevel: { value: 400 },
  uSwell: { value: 1 },
  uWaterTop: { value: new Color() },
  uWaterMid: { value: new Color() },
  uWaterLow: { value: new Color() },
  uDensity: { value: 0.05 },
  /** How strongly living light shows: 0 with the lamp on, 1 once the eyes have adjusted to the dark. */
  uBio: { value: 0 },
  /** Firelight from the stove, once the lamp no longer drowns it. */
  uFire: { value: 0 },
  uDawn: { value: 0 },
  uSunDir: { value: new Vector3(Math.sin(SUN_AZIMUTH), 0.05, -Math.cos(SUN_AZIMUTH)).normalize() },
  uSilt: { value: 0 },
  uWet: { value: 0 },
  uFoam: { value: 0 },
};

export type WorldUniforms = typeof world;

export const lightMaps: { uMapLamp: { value: Texture | null }; uMapSea: { value: Texture | null }; uMapSun: { value: Texture | null } } = {
  uMapLamp: { value: null },
  uMapSea: { value: null },
  uMapSun: { value: null },
};

/** Largest irradiance the 8-bit light maps can hold; must match blender/build.py. */
export const LIGHT_RANGE = 6;

export const GLSL_UNIFORMS = /* glsl */ `
uniform float uTime, uBeam, uBeamAngle, uBeamDip, uLevel, uSwell, uDensity, uBio, uFire, uDawn, uSilt, uWet, uFoam;
uniform vec3 uLamp, uSea, uSun, uWaterTop, uWaterMid, uWaterLow, uSunDir;
`;

export const GLSL_NOISE = /* glsl */ `
float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; return fract(p * (p + p)); }
float hash21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash31(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm2(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * noise2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; } return s; }
`;

/** The swell. `waveHeight` in TypeScript below must stay in step with this. */
export const GLSL_WAVES = /* glsl */ `
float waveHeight(vec2 p) {
  float t = uTime;
  float h = .34 * sin(dot(p, vec2(.10, .165)) + t * .82) + .20 * sin(dot(p, vec2(-.23, .19)) + t * 1.13 + 1.7)
          + .10 * sin(dot(p, vec2(.47, .33)) + t * 1.71 + .6) + .055 * sin(dot(p, vec2(-.61, .83)) + t * 2.35 + 4.);
  return uLevel + h * uSwell;
}
`;

/** Everything outside the glass is seen through this: distance, colour, beams, and the line between air and water. */
export const GLSL_SEA = /* glsl */ `
const vec3 LENS = vec3(0., 3.36, 0.);
const float GLASS_R = 5.2;
const vec3 BEAM_COLOR = vec3(1., .80, .52);
vec3 beamAxis(int i) {
  float a = uBeamAngle + float(i) * 1.5707963;
  float dip = (i == 0 || i == 2 ? .075 : .21) * uBeamDip;
  return normalize(vec3(sin(a), -dip, -cos(a)));
}
float beamWidth(float s) { return .42 + .052 * s; }

float upTo(float x) { x = clamp(x, -3., 3.); return x * (27. + x * x) / (27. + 9. * x * x); }
/** Light scattered towards the eye by the four beams, along a ray of length tMax. Closed form, so it costs no geometry. */
vec3 beamScatter(vec3 o, vec3 d, float tMax, float extinction, float dust) {
  if (uBeam < .002) return vec3(0.);
  float sum = 0.;
  vec3 w0 = o - LENS;
  for (int i = 0; i < 4; i++) {
    vec3 A = beamAxis(i);
    float b = dot(d, A), e = dot(A, w0);
    // Only the part of the beam outside the glass counts: the ray meets it at 'start'.
    float start = (5.6 - e) / max(b, .001);
    if (b < .001 || start > tMax) continue;
    float den = max(1. - b * b, .009), sinA = sqrt(den);
    float t = (b * e - dot(d, w0)) / den, near = clamp(t, start, tMax), far = e + b * near;
    float w = beamWidth(far), k = sinA / w;
    vec3 gap = w0 + d * t - A * (e + b * t);
    float part = .5 * (upTo((tMax - t) * k) - upTo((start - t) * k));
    float motes = .72 + .56 * noise2(vec2(far * .55 - uTime * .12, float(i) * 7. + dot(gap, vec3(.7, 1.3, .4)) + uTime * .05)) * dust;
    sum += exp(-dot(gap, gap) / (w * w)) * part * exp(-(far + near * .8) * extinction) / (w * sinA) * motes;
  }
  sum *= .17;
  return BEAM_COLOR * uBeam * sum / (1. + .8 * sum);
}

vec3 waterColor(vec3 d) {
  vec3 c = mix(uWaterMid, uWaterTop, smoothstep(0., .95, d.y));
  return mix(c, uWaterLow, smoothstep(.05, -.65, d.y));
}

vec3 skyBase(vec3 d) {
  float h = max(d.y, 0.);
  vec2 az = normalize(d.xz + 1e-5), sunAz = normalize(uSunDir.xz);
  float toward = dot(az, sunAz) * .5 + .5;
  float first = smoothstep(0., .35, uDawn), full = smoothstep(.3, 1., uDawn);
  vec3 night = mix(vec3(.0065, .013, .032), vec3(.0016, .0036, .013), sqrt(h));
  vec3 blue = mix(vec3(.040, .095, .19), vec3(.008, .021, .075), pow(h, .45)) * first;
  vec3 morning = mix(vec3(.23, .32, .46), vec3(.045, .11, .29), pow(h, .5)) * full;
  float low = exp(-h * mix(9., 5.5, full));
  vec3 ember = mix(vec3(.13, .062, .11), vec3(.95, .27, .085), toward * toward * toward) * low * (first * .32 + full * .9);
  float halo = pow(max(dot(d, uSunDir), 0.), 14.);
  vec3 glow = vec3(1., .50, .20) * (halo * .8 * full + pow(max(dot(d, uSunDir), 0.), 180.) * 1.7 * full);
  return night * (1. - full * .8) + blue * (1. - full * .55) + morning * .62 + ember + glow;
}

/** Distance along d to the glass, for an eye inside the room. */
float glassExit(vec3 o, vec3 d) {
  float a = max(dot(d.xz, d.xz), 1e-5), b = dot(o.xz, d.xz), c = dot(o.xz, o.xz) - GLASS_R * GLASS_R;
  float disc = b * b - a * c;
  return disc > 0. ? max((-b + sqrt(disc)) / a, 0.) : 0.;
}

/** How far below the waterline the eye's ray passes through the glass; negative in air. */
float submergence(vec3 o, vec3 d, float tGlass) {
  if (uLevel > 60.) return 9.;
  vec3 g = o + d * tGlass;
  return waveHeight(g.xz) - g.y;
}

vec3 shafts(vec3 d) {
  // Daylight breaking through the moving surface, only near the top.
  float near = smoothstep(75., 6., uLevel) * step(-1., uLevel);
  if (near <= 0. || d.y < .02) return vec3(0.);
  vec2 q = d.xz / (d.y + .35) * 5.;
  float r = noise2(q + uTime * .25) * noise2(q * 1.9 - uTime * .19);
  return uWaterTop * r * r * near * d.y * 7.;
}

vec3 throughSea(vec3 col, vec3 P) {
  vec3 v = P - cameraPosition;
  float t = length(v);
  vec3 d = v / t;
  float tg = min(glassExit(cameraPosition, d), t);
  float under = smoothstep(-.012, .012, submergence(cameraPosition, d, tg));
  float path = max(t - tg, 0.);
  vec3 wet = exp(-path * uDensity * vec3(1.55, 1., .88));
  float dry = exp(-path * .0045);
  vec3 inWater = col * wet + (waterColor(d) + shafts(d)) * (1. - wet) + beamScatter(cameraPosition, d, t, uDensity * .55, 1.) * .95;
  vec3 inAir = mix(skyBase(vec3(d.x, max(d.y, .012), d.z)), col, dry) + beamScatter(cameraPosition, d, t, .012, .4) * .10;
  return mix(inAir, inWater, under);
}

/** Light falling on something in the sea. */
vec3 seaLight(vec3 P, vec3 N) {
  float air = smoothstep(uLevel - .4, uLevel + .4, P.y);
  vec3 sum = (uWaterTop * (.5 + .5 * N.y) + uWaterMid * .45 + uWaterLow * (.5 - .5 * N.y)) * 3.1 * (1. - air * .9);
  if (uBeam > .002) {
    for (int i = 0; i < 4; i++) {
      vec3 A = beamAxis(i);
      vec3 r = P - LENS;
      float s = dot(r, A);
      if (s < 2.) continue;
      vec3 gap = r - A * s;
      float w = beamWidth(s) * 1.25, q = dot(gap, gap) / (w * w);
      float face = max(dot(N, -A), 0.) * .8 + .2;
      sum += BEAM_COLOR * uBeam * (exp(-q) * 7. + exp(-q * .16) * .42) * face * exp(-s * uDensity * vec3(1.1, .72, .66)) ;
    }
  }
  vec3 c = vec3(0., 1.9, 0.) - P;
  float dist = length(c);
  sum += uLamp * vec3(1., .62, .30) * 2.6 * max(dot(N, c / dist) * .75 + .25, 0.) / (1. + .055 * dist * dist) * exp(-dist * .05);
  sum += air * (skyBase(normalize(vec3(N.x, abs(N.y) + .25, N.z))) * 1.6 + vec3(1., .52, .24) * 2.2 * uDawn * uDawn * max(dot(N, uSunDir), 0.));
  return sum;
}
`;

const SWELL: [number, number, number, number, number][] = [
  [0.34, 0.1, 0.165, 0.82, 0],
  [0.2, -0.23, 0.19, 1.13, 1.7],
  [0.1, 0.47, 0.33, 1.71, 0.6],
  [0.055, -0.61, 0.83, 2.35, 4],
];

export function waveHeight(x: number, z: number): number {
  const t = world.uTime.value;
  let h = 0;
  for (const [a, kx, kz, w, p] of SWELL) h += a * Math.sin(x * kx + z * kz + t * w + p);
  return world.uLevel.value + h * world.uSwell.value;
}

export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent approach to a target. */
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt));

/** Small seeded generator, so the sea bed and the sky are the same for every guest. */
export function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const tmp = { v: new Vector3(), v2: new Vector3(), v3: new Vector3(), p: new Vector2() };
