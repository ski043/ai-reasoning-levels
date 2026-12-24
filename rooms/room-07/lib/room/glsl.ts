/** Shader code that several materials share. Distances are metres, colours are linear light. */

export const NOISE = /* glsl */ `
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm2(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s / 0.9375; }
float fbm3(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 3; i++) { s += a * noise3(p); p = p.yzx * 2.03 + 7.1; a *= 0.5; } return s / 0.875; }
`;

/**
 * The great lamp seen in water and in dusty air. The four beams are treated as
 * soft-edged pencils, so the light scattered along a line of sight has a closed form
 * and nothing has to be marched.
 */
export const BEAMS = /* glsl */ `
const vec3 LENS = vec3(0.0, 2.45, 0.0);
const float GLASS_R = 5.02;
uniform float uTime;
uniform float uTurn;
uniform float uLamp;
uniform vec3 uLampTint;
uniform vec3 uFade;
uniform float uMurk;
uniform float uDust;
uniform float uClear;
uniform float uSlim;

float softStep(float x) { return tanh(clamp(1.2 * x, -8.0, 8.0)); }

vec2 beamDir(int i) { float a = uTurn + float(i) * 1.5707963; return vec2(cos(a), -sin(a)); }
vec2 beamWidth(float x) { return (vec2(0.27, 0.36) + vec2(0.020, 0.046) * max(x, 0.0)) * uSlim; }

/** Where a line of sight enters and leaves the lantern room. */
vec2 roomSpan(vec3 o, vec3 d) {
  float a = dot(d.xz, d.xz) + 1e-6, b = dot(o.xz, d.xz), c = dot(o.xz, o.xz) - GLASS_R * GLASS_R;
  float h = b * b - a * c;
  if (h <= 0.0) return vec2(0.0);
  h = sqrt(h);
  return max(vec2(-b - h, -b + h) / a, 0.0);
}

/**
 * What reaches the eye from the stretch lo..hi of a line of sight through one beam. The line starts at a and
 * goes along b; both count x along the beam, y across it and z upwards. Gives the strength of the light, the
 * place on the line most of it comes from, and how far along the beam that is.
 */
vec3 strand(vec3 a, vec3 b, float lo, float hi) {
  float len = hi - lo;
  if (len <= 0.0) return vec3(0.0, lo, 0.0);
  // Of a line that runs along the beam rather than across it, no single point is the nearest. The middle of its light is what counts.
  float c = 0.5 * (lo + hi), q = dot(b.yz, b.yz), r = beamWidth(a.x + b.x * c).x;
  float near = clamp(c - (dot(a.yz, b.yz) + c * q) * len * len / (q * len * len + 12.0 * r * r), lo, hi);
  float x = max(a.x + b.x * near, 0.0);
  vec2 w = 1.0 / beamWidth(x), p = a.yz * w, e = b.yz * w;
  float A = dot(e, e) + 1e-4, B = dot(p, e), k = sqrt(0.5 * A), t = -B / A;
  return vec3(exp(-0.5 * max(dot(p, p) - B * B / A, 0.0)) * 0.8862 / k * (softStep(k * (hi - t)) - softStep(k * (lo - t))) * w.x * w.y, near, x);
}

/** Seen from inside the room: dust as far as the glass at s1, and water behind it. */
vec3 beamsFromInside(vec3 o, vec3 d, float t1, float s1) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 dir = beamDir(i), side = vec2(-dir.y, dir.x);
    vec3 a = vec3(dot(o.xz, dir), dot(o.xz, side), o.y - LENS.y), b = vec3(dot(d.xz, dir), dot(d.xz, side), d.y);
    // A beam begins at the face of the lens. Lines of sight that only graze that face see it begin softly.
    float steep = smoothstep(0.02, 0.30, abs(b.x));
    float start = clamp((mix(-0.6, 0.95, steep) - a.x) / (abs(b.x) < 1e-4 ? (b.x < 0.0 ? -1e-4 : 1e-4) : b.x), 0.0, s1);
    vec3 air = strand(a, b, b.x > 0.0 ? start : 0.0, b.x > 0.0 ? s1 : start);
    // Dust dazzles less than water, or nobody would see the room when the beam comes round.
    sum += air.x * uDust * (0.62 / pow(1.36 + 1.16 * b.x, 1.5) + 0.16) * mix(smoothstep(0.55, 1.4, air.z), 1.0, steep);
    if (b.x <= 0.0 || t1 <= s1) continue;
    // The beam widens on its way out. Across it one width will do, but along it the light has to be added up piece by piece.
    vec3 wet = vec3(0.0);
    float along = smoothstep(0.55, 0.75, b.x);
    if (along < 1.0) {
      vec3 l = strand(a, b, s1, t1);
      wet = (1.0 - along) * l.x * smoothstep(4.0, uClear, l.z) * exp(-uFade * (max(l.z - 5.0, 0.0) + l.y - s1));
    }
    if (along > 0.0) {
      float from = s1;
      for (int j = 0; j < 4; j++) {
        float to = min(s1 + (j == 0 ? 4.0 : j == 1 ? 11.0 : j == 2 ? 24.0 : 56.0), t1);
        vec3 l = strand(a, b, from, to);
        wet += along * l.x * smoothstep(4.0, uClear, l.z) * exp(-uFade * (max(l.z - 5.0, 0.0) + l.y - s1));
        from = to;
      }
    }
    float q = dot(b.yz, b.yz);
    vec3 there = o + d * clamp(-dot(a.yz, b.yz) / (q + 3e-4), s1, t1);
    float cloud = mix(1.0, 0.62 + 0.76 * noise3(there * vec3(0.32, 0.55, 0.32) + vec3(uTime * 0.05, uTime * 0.09, 0.0)), smoothstep(0.003, 0.1, q));
    sum += wet * uMurk * cloud * (0.70 / pow(1.49 + 1.40 * b.x, 1.5) + 0.16);
  }
  return max(sum, 0.0) * uLampTint * uLamp;
}

/** Light the beams send to the eye from the stretch 0..t1, less of it where the air of the room is. */
vec3 beamsAlong(vec3 o, vec3 d, float t1, vec2 span) {
  float s0 = min(span.x, t1), s1 = min(span.y, t1);
  if (dot(o.xz, o.xz) <= GLASS_R * GLASS_R) return beamsFromInside(o, d, t1, s1);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 dir = beamDir(i), side = vec2(-dir.y, dir.x);
    float x0 = dot(o.xz, dir), dx = dot(d.xz, dir), z0 = dot(o.xz, side), dz = dot(d.xz, side), y0 = o.y - LENS.y, dy = d.y;
    float ts = 0.0, te = t1;
    // Nothing shines backwards out of the lens.
    float cut = (0.95 - x0) / (abs(dx) < 1e-4 ? (dx < 0.0 ? -1e-4 : 1e-4) : dx);
    if (dx > 0.0) ts = max(cut, 0.0); else te = min(te, cut);
    if (te <= ts) continue;
    float most = dx < 0.0 && span.y > 0.0 ? clamp(s0, ts, te) : te;
    // The beam is a cone. Find where the line of sight comes closest to its axis, measured in widths of the beam.
    vec2 u = 1.0 / beamWidth(0.0);
    float qa = dz * dz * u.x * u.x + dy * dy * u.y * u.y + 3e-4, qb = z0 * dz * u.x * u.x + y0 * dy * u.y * u.y, qc = z0 * z0 * u.x * u.x + y0 * y0 * u.y * u.y;
    float s = 1.0 + 0.1 * x0, m = 0.1 * dx, low = qa * s - qb * m;
    float near = (m * qc - qb * s) / (abs(low) < 1e-6 ? 1e-6 : low);
    if (s + m * near <= 0.0) near = dx < 0.0 ? ts : te;
    near = clamp(near, ts, most);
    float x = x0 + dx * near;
    vec2 w = 1.0 / beamWidth(x);
    float A = dz * dz * w.x * w.x + dy * dy * w.y * w.y + 3e-4;
    float B = z0 * dz * w.x * w.x + y0 * dy * w.y * w.y;
    float C = z0 * z0 * w.x * w.x + y0 * y0 * w.y * w.y;
    float peak = exp(-0.5 * max(C - B * B / A, 0.0));
    if (peak < 1e-4 && (dx < 0.8 || t1 < 20.0)) continue;
    float k = sqrt(0.5 * A), tb = -B / A;
    float all = softStep(k * (te - tb)) - softStep(k * (ts - tb));
    float air = softStep(k * (clamp(s1, ts, te) - tb)) - softStep(k * (clamp(s0, ts, te) - tb));
    float mid = clamp(tb, ts, most);
    x = max(x0 + dx * mid, 0.0);
    vec3 there = o + d * mid;
    float cloud = 0.62 + 0.76 * noise3(there * vec3(0.32, 0.55, 0.32) + vec3(uTime * 0.05, uTime * 0.09, 0.0));
    cloud = mix(1.0, cloud, smoothstep(0.015, 0.5, A));
    float c = -dx;
    float phase = 0.70 / pow(max(1.49 - 1.40 * c, 0.05), 1.5) + 0.16;
    float veil = 0.62 / pow(1.36 - 1.16 * c, 1.5) + 0.16;
    float amount = peak * 0.8862 / k * (uMurk * (all - air) * cloud * smoothstep(4.0, uClear, length(there.xz)) * phase + uDust * air * veil) * w.x * w.y * (dx < 0.0 ? 1.0 : smoothstep(0.55, 1.4, x));
    vec3 here = amount * exp(-uFade * (max(x - 5.0, 0.0) + max(mid - (s1 - s0), 0.0)));
    // Far off the beam has widened: that softens the point it seems to run to.
    if (dx > 0.8 && t1 > 20.0) {
      float far = min(t1, 36.0), fx = x0 + dx * far;
      vec2 u = 1.0 / beamWidth(fx), e = vec2(z0 + dz * far, y0 + dy * far) * u;
      vec3 end = exp(-0.5 * dot(e, e)) * 26.0 * uMurk * u.x * u.y * phase * exp(-uFade * (fx + far - 10.0));
      here = max(here, end);
    }
    sum += here;
  }
  return max(sum, 0.0) * uLampTint * uLamp;
}

/** The glow around the lantern itself: light that left through the prisms in every direction. */
float glowAlong(vec3 o, vec3 d, float t0, float t1) {
  vec3 q = o - LENS;
  float b = dot(q, d), h = sqrt(max(dot(q, q) - b * b, 0.0) + 5.0);
  return max(atan((t1 + b) / h) - atan((t0 + b) / h), 0.0) / h;
}
`;

/** Everything outside the glass is seen through this. */
export const WATER = /* glsl */ `
uniform vec3 uDeep;
uniform vec3 uDusk;
uniform float uGlow;
uniform vec4 uRing;
uniform vec3 uMoon;

vec3 throughWater(vec3 colour, vec3 p) {
  vec3 v = p - cameraPosition;
  float t = length(v);
  vec3 d = v / t;
  vec2 span = roomSpan(cameraPosition, d);
  float a = min(span.x, t), b = min(span.y, t);
  float wet = t - (b - a);
  vec3 pass = exp(-uFade * wet);
  vec3 water = mix(uDeep, uDusk, smoothstep(-0.75, 0.45, d.y));
  colour = colour * pass + water * (1.0 - exp(-uFade * wet * 1.35));
  float halo = glowAlong(cameraPosition, d, 0.0, a) + glowAlong(cameraPosition, d, b, max(t, b));
  colour += halo * uLampTint * uLamp * uMurk * 0.62 * exp(-uFade * (6.0 + min(wet, 18.0)));
  colour += beamsAlong(cameraPosition, d, t, span);
  return colour;
}

/** Lamps out there would lose their red within a few metres. The eye forgives it if they keep some. */
vec3 carried(vec3 glow, vec3 p) {
  return glow * exp(vec3(0.074, 0.0135, 0.0095) * length(p - cameraPosition));
}

/** The lattice of the lantern room throws its shadow on whatever is close outside. */
float barShadow(vec3 p) {
  float r = length(p.xz);
  if (r > 15.0) return 1.0;
  float y = LENS.y + (p.y - LENS.y) * 5.0 / r, h = (y - 0.8) / 3.22;
  float az = atan(-p.z, p.x) * 57.29578;
  vec2 l = abs(fract(vec2(az - h * 30.0, az + h * 30.0) / 30.0 + 0.5) - 0.5) * 2.032;
  float soft = 0.03 + 0.055 * max(r - 5.0, 0.0);
  vec2 bars = 1.0 - smoothstep(0.028, 0.028 + soft, l) ;
  float dark = 0.05 / (0.05 + 0.6 * soft);
  float sill = smoothstep(-0.02 - soft * 0.4, 0.02 + soft * 0.4, h);
  return (1.0 - max(bars.x, bars.y) * dark) * mix(0.35, 1.0, sill);
}

/** Light arriving at a surface under water. */
vec3 lampUnderWater(vec3 p, vec3 n) {
  vec3 q = LENS - p;
  float r2 = dot(q, q), r = sqrt(r2);
  vec3 l = q / r;
  float facing = clamp(dot(n, l) * 0.85 + 0.15, 0.0, 1.0);
  // Direct light, and what the water has scattered round the corner.
  // It falls off slowly, because murky water passes light on from particle to particle.
  vec3 sum = vec3(facing * facing * 3.3 / (r + 4.5)) + vec3(0.30, 0.62, 0.60) * 0.30 / (r + 9.0);
  for (int i = 0; i < 4; i++) {
    vec2 dir = beamDir(i);
    float x = dot(p.xz, dir);
    if (x < 0.0) continue;
    vec2 w = 1.0 / beamWidth(x);
    vec2 off = vec2(dot(p.xz, vec2(-dir.y, dir.x)), p.y - LENS.y) * w;
    // The water scatters a wide soft skirt of light round the beam.
    vec2 skirt = vec2(dot(p.xz, vec2(-dir.y, dir.x)), p.y - LENS.y) / (0.9 + 0.21 * x);
    float g = exp(-0.5 * dot(off, off)) + 0.17 * exp(-0.5 * dot(skirt, skirt)) * smoothstep(6.0, 16.0, x);
    sum += g * 4.2 * w.x * w.y * clamp(-dot(n.xz, dir) * 0.8 + 0.2, 0.0, 1.0);
  }
  return sum * uLampTint * uLamp * exp(-uFade * max(r - 5.0, 0.0));
}
`;

export const PERTURB = /* glsl */ `
vec3 perturb(vec3 n, vec3 p, vec2 uv, vec2 slope) {
  vec3 dx = dFdx(p), dy = dFdy(p);
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 a = cross(dy, n), b = cross(n, dx);
  vec3 t = a * ux.x + b * uy.x, s = a * ux.y + b * uy.y;
  float k = inversesqrt(max(max(dot(t, t), dot(s, s)), 1e-20));
  return normalize(n + (t * slope.x + s * slope.y) * k);
}
`;

/** Reflections: the room as it looks from its middle, once lit and once dark. */
export const REFLECT = /* glsl */ `
uniform samplerCube uEnvLit;
uniform samplerCube uEnvDark;
uniform float uEnvMix;
uniform float uEnvLod;
const vec3 ENV_AT = vec3(0.0, 2.3, 0.0);

/** Bends a direction so that reflections sit on the walls instead of at infinity. */
vec3 onWalls(vec3 p, vec3 r) {
  float a = dot(r.xz, r.xz) + 1e-5, b = dot(p.xz, r.xz), c = dot(p.xz, p.xz) - 24.0;
  float t = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
  float ty = ((r.y > 0.0 ? 5.6 : 0.0) - p.y) / (abs(r.y) < 1e-4 ? 1e-4 : r.y);
  t = min(t, ty > 0.0 ? ty : 1e5);
  return p + r * t - ENV_AT;
}
vec3 room(vec3 p, vec3 r, float rough) {
  vec3 q = onWalls(p, r);
  float lod = uEnvLod * rough * (2.0 - rough);
  return mix(textureLod(uEnvDark, q, lod).rgb, textureLod(uEnvLit, q, lod).rgb, uEnvMix);
}
vec3 gloss(vec3 f0, float rough, float nv) {
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a + r.zw;
  return f0 * ab.x + ab.y;
}
`;
