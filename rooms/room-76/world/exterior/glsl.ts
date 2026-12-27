// Shader snippets shared by the exterior. All output is linear HDR.
import { BOULEVARD, CITY_YAW, GRID, GROUND_Y, MOON_DIR } from './constants';

export const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const v3 = (x: number, y: number, z: number) => `vec3(${x.toFixed(5)}, ${y.toFixed(5)}, ${z.toFixed(5)})`;

export const HASH = /* glsl */ `
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 hash32(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yzz) * p3.zyx); }
`;

/** Sky colour without stars or clouds. The haze of the city fades into exactly this. */
export const SKY = /* glsl */ `
const vec3 MOON_DIR = ${v3(MOON_DIR.x, MOON_DIR.y, MOON_DIR.z)};
vec3 skyGradient(vec3 d) {
  float h = max(d.y, 0.0);
  float hl = length(d.xz);
  float north = hl > 1e-4 ? 0.5 - 0.5 * d.z / hl : 0.5;
  vec3 zenith = vec3(0.0022, 0.0052, 0.0230);
  vec3 mid = vec3(0.0065, 0.0205, 0.0720);
  vec3 low = vec3(0.0230, 0.0520, 0.1350);
  vec3 c = mix(mid, zenith, smoothstep(0.18, 0.85, h));
  c = mix(low, c, smoothstep(0.04, 0.34, h));
  c = mix(c, vec3(0.062, 0.030, 0.082), exp(-h * 10.0) * 0.74);
  c += vec3(0.105, 0.046, 0.016) * exp(-h * 26.0) * (0.45 + 0.75 * north);
  float m = max(dot(d, MOON_DIR), 0.0);
  c += vec3(0.022, 0.036, 0.075) * pow(m, 16.0) + vec3(0.040, 0.052, 0.085) * pow(m, 260.0);
  return c;
}
`;

export const CLOUDS = /* glsl */ `
uniform sampler2D uNoise;
float cloudCover(vec3 d, float t) {
  float el = d.y;
  if (el <= 0.0) return 0.0;
  vec2 p = d.xz / (el + 0.2);
  vec2 q = vec2(p.x * 0.866 + p.y * 0.5, -p.x * 0.5 + p.y * 0.866);
  vec2 uv = q * vec2(0.075, 0.19) + vec2(t * 0.0019, t * 0.0005);
  float n = texture2D(uNoise, uv).r;
  n += (texture2D(uNoise, uv * 3.1 + n * 0.3 - vec2(t * 0.0012, 0.0)).g - 0.5) * 0.5;
  n += (texture2D(uNoise, uv * 9.7).b - 0.5) * 0.14;
  return smoothstep(0.50, 0.90, n) * smoothstep(0.012, 0.09, el) * (1.0 - 0.7 * smoothstep(0.35, 0.9, el));
}
`;

/** Distance and height haze. Needs SKY. */
export const HAZE = /* glsl */ `
uniform vec3 uFlash;
vec3 applyHaze(vec3 col, vec3 wp) {
  vec3 d = wp - cameraPosition;
  float dist = length(d);
  float lowness = exp(-max(wp.y - (${f(GROUND_Y)}), 0.0) / 70.0);
  float amt = 1.0 - exp(-pow(dist / 2300.0, 1.75) * (0.8 + 1.0 * lowness));
  vec2 hd = d.xz / max(length(d.xz), 1e-3);
  vec3 hz = skyGradient(vec3(hd.x, 0.004, hd.y)) * 0.93 + uFlash * 0.018;
  col = mix(col, hz, amt);
  // warm mist that gathers in the street canyons
  col += vec3(0.020, 0.0105, 0.0050) * lowness * lowness * (1.0 - exp(-dist / 520.0));
  return col;
}
`;

/** Lets the brightest fireworks light surfaces. Needs uBurstPos/uBurstCol. */
export const BURST_LIGHT = /* glsl */ `
uniform vec3 uBurstPos[4];
uniform vec3 uBurstCol[4];
vec3 burstLight(vec3 wp, vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 l = uBurstPos[i] - wp;
    float d2 = dot(l, l);
    float ndl = max(dot(n, l) * inversesqrt(d2 + 1.0), 0.0);
    sum += uBurstCol[i] * ndl * (1.0 / (1.0 + d2 / 42000.0));
  }
  // a tint rather than a repaint: partly neutral, and gently
  return mix(sum, vec3(dot(sum, vec3(0.33))), 0.3) * 0.7;
}
`;

export const CITY = /* glsl */ `
const float CITY_C = ${Math.cos(CITY_YAW).toFixed(6)};
const float CITY_S = ${Math.sin(CITY_YAW).toFixed(6)};
vec2 toGrid(vec2 p) { return vec2(CITY_C * p.x - CITY_S * p.y, CITY_S * p.x + CITY_C * p.y); }
float riverZ(float x) { return -500.0 - 0.42 * x + 90.0 * sin(x * 0.0042 + 1.2) + 40.0 * sin(x * 0.011 + 0.3); }
float riverHalf(float x) { return 44.0 + 9.0 * sin(x * 0.0061 + 2.0); }
float boulevardDist(vec2 p) {
  vec2 a = vec2(${f(BOULEVARD.ax)}, ${f(BOULEVARD.az)});
  vec2 b = vec2(${f(BOULEVARD.bx)}, ${f(BOULEVARD.bz)});
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  return length(p - a - ab * t);
}
const float GRID_OX = ${f(GRID.ox)}, GRID_PX = ${f(GRID.px)}, GRID_OZ = ${f(GRID.oz)}, GRID_PZ = ${f(GRID.pz)};
const float STREET_HW = ${f(GRID.street)}, AVENUE_HW = ${f(GRID.avenue)};
`;

/** For things infinitely far away: pin depth to the far plane. */
export const FAR_PLANE = /* glsl */ `
#ifdef USE_REVERSED_DEPTH_BUFFER
  gl_Position.z = gl_Position.w * 1e-6;
#else
  gl_Position.z = gl_Position.w * 0.999999;
#endif
`;
export const FAR_PLANE_FRAG = /* glsl */ `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
  gl_FragDepth = 0.999999;
#endif
`;

export const LOG_VPARS = '#include <common>\n#include <logdepthbuf_pars_vertex>\n';
export const LOG_V = '#include <logdepthbuf_vertex>\n';
export const LOG_FPARS = '#include <logdepthbuf_pars_fragment>\n';
export const LOG_F = '#include <logdepthbuf_fragment>\n';
