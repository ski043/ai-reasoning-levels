/** Pieces of GLSL shared by several programs. */

export const NOISE = /* glsl */ `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float cloud(vec2 p) { return noise(p) * 0.5 + noise(p * 2.03 + 7.1) * 0.27 + noise(p * 4.1 + 3.7) * 0.15 + noise(p * 8.3 + 1.9) * 0.08; }
`;

/**
 * Pictures are drawn with squashed brightness, so that even a lamp keeps smooth edges when the samples of a pixel
 * are averaged. The final pass stretches it again.
 */
export const SQUASH = /* glsl */ `
vec3 squash(vec3 c) { c = clamp(c, 0.0, 60.0); return c / (1.0 + max(c.r, max(c.g, c.b))); }
vec3 stretch(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.01); }
`;

/** Everything that shines in a room. Positions are metres in that room, the last bulb is the giant's lamp far outside. */
export const BULBS = 6;
export const LIGHTS = /* glsl */ `
#define BULBS ${BULBS}
uniform vec4 uBulb[BULBS];
uniform vec3 uBulbColor[BULBS];
uniform float uLamp;
uniform vec3 uFire, uCool, uWarm, uFlash, uAmbient;
`;

/** Reflections: a picture of the room for things inside, one of the wide world for things outside. */
export const REFLECTIONS = /* glsl */ `
uniform samplerCube uRoomView, uYardView;
const vec3 ROOM_LOW = vec3(-3.6, 0.0, -3.0), ROOM_HIGH = vec3(3.6, 3.9, 3.1), ROOM_EYE = vec3(0.0, 1.55, 0.3);
bool indoors(vec3 p) { return abs(p.x) < 3.62 && p.z > -3.02 && p.z < 3.16 && p.y > -0.02 && p.y < 3.95; }
vec3 surroundings(vec3 p, vec3 r, float rough) {
  float lod = rough * 6.0;
  if (!indoors(p)) return textureLod(uYardView, r, lod).rgb;
  vec3 far = (mix(ROOM_LOW, ROOM_HIGH, step(0.0, r)) - p) / (r + sign(r) * 1e-4);
  vec3 hit = p + r * max(min(far.x, min(far.y, far.z)), 0.0);
  return textureLod(uRoomView, hit - ROOM_EYE, lod).rgb;
}
`;
