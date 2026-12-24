import * as THREE from "three";

/**
 * Values every shader in the room and in the sea can see. The world is steered by
 * changing these few numbers, never by touching materials one by one.
 * Axes: y up, the door at +z. Bearings are measured like in the Blender files:
 * counter-clockwise from +x when seen from above, so bearing 90° is -z.
 */
export const U = {
  time: { value: 0 },
  /** The great lamp, 0 to 1. */
  lamp: { value: 1 },
  /** Desk, bed, door and clockwork lamps, 0 to 1. */
  small: { value: 1 },
  /** 0 in lamplight, 1 when eyes and sea have got used to the dark. */
  dark: { value: 0 },
  /** Bearing of the first of the four beams, in radians. */
  beam: { value: 0.6 },
  /** How far the small lights of the sea are awake, 0 to 1. */
  life: { value: 0.25 },
  /** Ring of sound running outwards from the fog signal: radius in metres, strength. */
  shock: { value: new THREE.Vector2(0, 0) },
  /** Where she is (xyz) and how brightly she shines (w). */
  visitor: { value: new THREE.Vector4(0, 0, 60, 0) },
  visitorColor: { value: new THREE.Color(0.2, 0.85, 1) },
  /** The telescope sees through more water than the eye does, 0 to 1. */
  clear: { value: 0 },
  camera: { value: new THREE.Vector3() },
};

export const LAMP_HEIGHT = 3.42;

/** A point at a bearing in degrees. */
export function polar(radius: number, bearing: number, y = 0): THREE.Vector3 {
  const a = (bearing * Math.PI) / 180;
  return new THREE.Vector3(radius * Math.cos(a), y, -radius * Math.sin(a));
}

/** The bearing of a point, in radians. */
export const bearingOf = (p: { x: number; z: number }) => Math.atan2(-p.z, p.x);

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Moves `from` towards `to`; the same curve at every frame rate. */
export const approach = (from: number, to: number, rate: number, dt: number) =>
  to + (from - to) * Math.exp(-rate * dt);

export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const NOISE = /* glsl */ `
float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
/** Smooth noise, read from a small table: far cheaper than working it out. */
uniform mediump sampler3D uNoise;
float noise(vec3 p) { vec3 i = floor(p), f = p - i; return texture(uNoise, (i + f * f * (3. - 2. * f) + .5) / 32.).r; }
/** The same without the table, for slopes that must not show steps. */
float noiseExact(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return noise(p) * .5 + noise(p * 2.03 + 7.1) * .27 + noise(p * 4.1 + 3.3) * .15 + noise(p * 8.3) * .08; }
`;

/** Water and light outside the glass, shared by everything that lives there. */
export const SEA = /* glsl */ `
uniform float uTime, uLamp, uSmall, uDark, uBeam, uLife, uClear;
uniform vec2 uShock;
uniform vec4 uVisitor;
uniform vec3 uVisitorColor, uCam;
const float LAMP_Y = ${LAMP_HEIGHT.toFixed(2)};
const float BEAM_TILT = .105, BEAM_W = .46, BEAM_K = .050, BEAM_Q = .42;
const vec3 LAMPLIGHT = vec3(1., .74, .43);
${NOISE}
/** Colour of open water in a direction. */
vec3 water(vec3 d) {
  float up = d.y * .5 + .5;
  vec3 c = mix(vec3(.0010, .0075, .0105), vec3(.0035, .030, .046), smoothstep(.28, .62, up));
  c = mix(c, vec3(.006, .042, .072), smoothstep(.62, 1., up));
  return c * mix(1., .72, uDark);
}
/** How much of one of the four beams reaches a point. */
float beamAt(vec3 p) {
  float r = length(p.xz);
  float a = atan(-p.z, p.x) - uBeam; a = mod(a + .7853982, 1.5707963) - .7853982;
  float along = r * cos(a), w = BEAM_W + BEAM_K * along;
  float side = r * sin(a), up = (p.y - LAMP_Y + BEAM_TILT * along) * BEAM_Q;
  return exp(-1.6 * (side * side + up * up) / (w * w)) * exp(-along * .021) * 4.2 / (1. + along * .055) * uLamp;
}
/** All light falling on a surface in the sea. */
vec3 seaLight(vec3 p, vec3 n) {
  vec3 L = normalize(vec3(0., LAMP_Y, 0.) - p); float d = length(p - vec3(0., LAMP_Y, 0.));
  vec3 c = vec3(.013, .062, .100) * (.35 + .65 * smoothstep(-.6, 1., n.y)) * mix(1., .55, uDark);
  c += LAMPLIGHT * beamAt(p) * (.25 + .75 * max(dot(n, L), 0.)) * 1.5;
  c += LAMPLIGHT * (uLamp * 2.6 + uSmall * .5) * (.2 + .8 * max(dot(n, L), 0.)) * exp(-d * .16) / (1. + d * d * .03);
  vec3 v = uVisitor.xyz - p; float dv = length(v);
  c += uVisitorColor * uVisitor.w * (.35 + .65 * max(dot(n, v / dv), 0.)) * 5. / (6. + dv * dv * .35);
  return c;
}
/**
 * The four shafts of lamplight between the eye and a point, added up along the line of sight.
 * Across a shaft the light is a bell curve, so the sum has a formula. Vertically squeezed
 * space turns each flat fan into a round cone.
 */
vec3 shafts(vec3 p) {
  vec3 sum = vec3(0.);
  if (uLamp < .004) return sum;
  const vec3 Q = vec3(1., BEAM_Q, 1.);
  vec3 dir = p - uCam; float len = length(dir); dir /= len;
  float flat2 = max(1e-4, length(dir.xz)); vec2 h = dir.xz / flat2; float g = dot(uCam.xz, h);
  vec3 rd = dir * Q; float squeeze = length(rd); rd /= squeeze;
  float glass = (-g + sqrt(max(0., g * g - dot(uCam.xz, uCam.xz) + 27.))) / flat2 * squeeze, end = min(len, 150.) * squeeze;
  vec3 w0 = (uCam - vec3(0., LAMP_Y, 0.)) * Q;
  vec2 turn = vec2(cos(uBeam), sin(uBeam)); float flatness = 1. / sqrt(1. + BEAM_TILT * BEAM_TILT * BEAM_Q * BEAM_Q);
  for (int i = 0; i < 4; i++) {
    if (i > 0) turn = vec2(-turn.y, turn.x);
    vec3 b = vec3(turn.x, -BEAM_TILT * BEAM_Q, -turn.y) * flatness;
    float bd = dot(rd, b), d = dot(rd, w0), e = dot(b, w0), den = max(1e-5, 1. - bd * bd);
    float s = (bd * e - d) / den, lo = 0., hi = end;
    if (bd > 1e-3) lo = max(lo, (.75 - e) / bd); else if (bd < -1e-3) hi = min(hi, (.75 - e) / bd);
    if (hi <= lo) continue;
    // Where the line is deepest in the shaft: near the closest point, but further out, because a shaft widens.
    vec3 near = w0 + rd * s; float beside = e + s * bd, miss2 = max(0., dot(near, near) - beside * beside);
    float w = BEAM_W + BEAM_K * max(.7, e + clamp(s, lo, hi) * bd);
    for (int j = 0; j < 2; j++) w = BEAM_W + BEAM_K * max(.7, e + clamp(s + miss2 * BEAM_K * bd / (den * w), lo, hi) * bd);
    float at = clamp(s + miss2 * BEAM_K * bd / (den * w), lo, hi), ti = max(.7, e + at * bd); w = BEAM_W + BEAM_K * ti;
    if (miss2 + den * (at - s) * (at - s) > 3.4 * w * w) continue;   // passes it by
    // Looking along a shaft its width changes too much for the formula: take steps instead.
    float inRoom = 0., inSea = 0., reach = 0., exact = smoothstep(.02, .11, den);
    if (exact > 0.) {
      float q2 = miss2 / (w * w);
      float sharp = 1.74 * sqrt(den) / w, core = exact * exp(-2.1 * q2) / (sqrt(den) * (.5 + w * 1.15));
      inRoom = core * max(0., tanh((min(hi, glass) - s) * sharp) - tanh((lo - s) * sharp)); inSea = core * max(0., tanh((hi - s) * sharp) - tanh((max(lo, glass) - s) * sharp));
      reach = max(at, glass) * inSea;
    }
    if (exact < 1.) {
      for (int j = 0; j < 9; j++) {
        float f = (float(j) + .5) / 9., x = lo + (hi - lo) * f * f, along = e + x * bd, v = BEAM_W + BEAM_K * max(.7, along); vec3 m = w0 + rd * x;
        float part = (1. - exact) * exp(-2.1 * max(0., dot(m, m) - along * along) / (v * v)) / (.61 * v * (.5 + v * 1.15)) * (hi - lo) * 2. * f / 9.;
        if (x < glass) inRoom += part; else { inSea += part; reach += part * x; }
      }
    }
    float far = reach / max(1e-5, inSea) / squeeze, fade = smoothstep(130., 50., ti); inRoom *= fade; inSea *= fade * (1. - .8 * uClear);
    if (inRoom + inSea < .002) continue;
    sum += LAMPLIGHT * inRoom * .011;
    if (inSea < .002) continue;
    vec3 m = uCam + dir * far, rel = m - vec3(0., LAMP_Y, 0.);
    vec3 drift = m * vec3(.30, .42, .30) + vec3(uTime * .05, -uTime * .03, 0.); float murk = .35 + 1.4 * (noise(drift) * .6 + noise(drift * 2.3 + 7.) * .4);
    // Fine rays, thrown by the prisms.
    float k = uBeam + float(i) * 1.5707963, a = atan(-rel.z, rel.x) - k; a -= 6.2831853 * floor(a / 6.2831853 + .5);
    float ray = noise(vec3(a * 34. + 60., rel.y / length(rel.xz) * 24. + 40., uTime * .15 + k));
    vec3 tint = mix(LAMPLIGHT, vec3(.40, .68, .80), smoothstep(3., 42., far)) * exp(-far * vec3(.030, .017, .018) * (1. - .6 * uClear));
    sum += tint * inSea * .15 * murk * (.55 + .9 * ray);
  }
  return sum * uLamp;
}
vec3 fogged(vec3 c, vec3 p) {
  vec3 d = p - uCam; float l = length(d); float under = max(0., l - 4.) * (1. - .72 * uClear);
  vec3 t = exp(-under * mix(vec3(.052, .024, .021), vec3(.024, .023, .022), uClear));
  return c * (1. + 1.8 * uClear) * t + water(d / l) * (1. - t.g) + shafts(p);
}
/** The fog signal running through the water. */
float shockAt(vec3 p) { float r = length(p - vec3(0., 3., 0.)); return uShock.y * exp(-pow((r - uShock.x) * .45, 2.)); }
`;

const noiseTable = (() => {
  const random = seeded(77), t = new THREE.Data3DTexture(Uint8Array.from({ length: 32 ** 3 }, () => random() * 256), 32, 32, 32);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
})();

export const seaUniforms = {
  uNoise: { value: noiseTable },
  uTime: U.time,
  uLamp: U.lamp,
  uSmall: U.small,
  uDark: U.dark,
  uBeam: U.beam,
  uLife: U.life,
  uShock: U.shock,
  uVisitor: U.visitor,
  uVisitorColor: U.visitorColor,
  uClear: U.clear,
  uCam: U.camera,
};
