export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

/** Stars, moon, aurora and a ray-marched cloud sea with "tomorrow" approaching over it. */
export const SKY_FRAGMENT = /* glsl */ `
#define FLASHES 12
varying vec3 vDir;
uniform sampler2D uNoise;
uniform float uTime, uScroll, uFront, uNewYear, uHeat;
uniform vec3 uMoonDir;
uniform vec4 uFlashPos[FLASHES];
uniform vec3 uFlashColor[FLASHES];

float hash(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}

vec3 aurora(vec3 d) {
  if (d.y < 0.02) return vec3(0.0);
  vec3 sum = vec3(0.0);
  float jitter = hash(vec3(gl_FragCoord.xy, 1.0));
  for (int i = 0; i < 16; i++) {
    float f = (float(i) + jitter) / 16.0;
    vec2 p = d.xz / (d.y + 0.10) * (1.0 + f * 0.75);
    vec2 w = textureLod(uNoise, p * 0.022 + vec2(uTime * 0.0011, 0.0), 1.0).rg;
    float n = textureLod(uNoise, p * vec2(0.035, 0.018) + w * 0.55 + vec2(0.0, uTime * 0.0016), 0.5).g;
    float curtain = exp(-abs(n - 0.5) * 42.0);
    float rays = 0.55 + 0.9 * textureLod(uNoise, p * vec2(0.42, 0.10) + w * 1.4 + uTime * 0.004, 1.0).b;
    float fall = smoothstep(0.0, 0.08, f) * exp(-f * 3.1);
    vec3 c = mix(vec3(0.10, 1.0, 0.52), vec3(0.45, 0.22, 1.0), smoothstep(0.10, 0.75, f));
    c = mix(c, mix(vec3(1.0, 0.44, 0.13), vec3(0.95, 0.10, 0.42), smoothstep(0.0, 0.5, f)), uNewYear * 0.97);
    sum += c * curtain * rays * fall;
  }
  return sum * 0.135 * smoothstep(0.02, 0.24, d.y) * (1.0 + uNewYear * 0.9);
}

const float TOP = -52.0, BOTTOM = -150.0;

float cloudHeight(vec2 p, float lod) {
  float a = textureLod(uNoise, p * 0.00040, max(0.0, lod - 1.5) + 2.0).r;
  vec2 w = p + (a - 0.5) * 220.0;
  // Folding noise at its middle turns valleys into creases and hills into round billows.
  float b = abs(textureLod(uNoise, w * 0.00078 + 0.31, max(lod - 0.5, 3.0)).g * 2.0 - 1.0);
  float c = abs(textureLod(uNoise, w * 0.0019 - 0.17, max(lod, 3.0)).g * 2.0 - 1.0);
  float e = textureLod(uNoise, w * 0.0052, max(lod + 1.0, 2.0)).b;
  float h = smoothstep(0.25, 0.80, a) * 0.60 + min(sqrt(b * 1.6), 1.1) * 0.27 + min(sqrt(c * 1.6), 1.1) * 0.15 + (e - 0.5) * 0.16 - 0.14;
  return mix(BOTTOM, TOP, clamp(h, 0.0, 1.0));
}

vec3 horizonColor(vec3 d) {
  float stern = smoothstep(0.1, 1.0, -normalize(vec3(d.x, 0.0, d.z)).z);
  vec3 base = mix(vec3(0.010, 0.021, 0.050), vec3(0.022, 0.042, 0.080), stern);
  float near = exp(-uFront * 0.00055);
  float flicker = 0.75 + 0.25 * sin(uTime * 5.3 + sin(uTime * 3.1) * 2.0) * sin(uTime * 2.3 + d.x * 9.0);
  base += vec3(1.0, 0.42, 0.13) * stern * stern * (0.036 + 0.42 * near) * flicker;
  return mix(base, vec3(0.115, 0.046, 0.056), uNewYear * 0.8);
}

void main() {
  vec3 d = normalize(vDir);
  vec3 col;
  vec3 hz = horizonColor(d);
  vec3 cam = vec3(cameraPosition.x, cameraPosition.y, cameraPosition.z);

  if (d.y > -0.004) {
    float up = max(d.y, 0.0);
    vec3 zenith = mix(vec3(0.0022, 0.0045, 0.014), vec3(0.016, 0.006, 0.020), uNewYear);
    col = mix(hz, zenith, 1.0 - exp(-up * 6.5));
    float band = exp(-pow(dot(d, normalize(vec3(0.55, 0.35, 0.62))) * 3.2, 2.0));
    float dust = textureLod(uNoise, d.xy * 0.6 + d.z * 0.3, 0.0).r;
    col += vec3(0.020, 0.022, 0.036) * band * dust * dust * 1.6;
    col += aurora(d);
    float m = dot(d, uMoonDir);
    col += vec3(0.32, 0.38, 0.50) * (0.26 * pow(max(m, 0.0), 1400.0) + 0.09 * pow(max(m, 0.0), 60.0));
    for (int i = 0; i < FLASHES; i++) {
      vec3 v = uFlashPos[i].xyz - cam;
      float l = length(v);
      float a = max(dot(d, v / l), 0.0);
      col += uFlashColor[i] * uFlashPos[i].w * 0.014 * pow(a, 14.0 + l * 0.02);
    }
  } else {
    // March through soft billows, then light the average point they were seen at.
    float t0 = (TOP + 6.0 - cam.y) / d.y, t1 = (BOTTOM - cam.y) / d.y;
    const int STEPS = 30;
    float dt = (t1 - t0) / float(STEPS);
    float t = t0 + dt * hash(vec3(gl_FragCoord.xy, 3.0));
    float lod = clamp(log2(t0 * 0.0045), 0.0, 6.0);
    float alpha = 0.0, depth = 0.0, sun = 0.0, high = 0.0;
    for (int i = 0; i < STEPS; i++) {
      vec3 s = cam + d * t;
      vec2 sq = vec2(s.x, s.z + uScroll);
      float dens = smoothstep(-3.0, 17.0, cloudHeight(sq, lod) - s.y);
      if (dens > 0.01) {
        float a = (1.0 - exp(-dens * min(dt, 30.0) * 0.16)) * (1.0 - alpha);
        float above = cloudHeight(sq + uMoonDir.xz * 34.0, lod) - (s.y + uMoonDir.y * 34.0);
        sun += a * exp(-max(above + 5.0, 0.0) * 0.075) * (1.0 - 0.45 * dens);
        high += a * clamp((s.y - BOTTOM) / (TOP - BOTTOM), 0.0, 1.0);
        depth += a * t;
        alpha += a;
        if (alpha > 0.985) break;
      }
      t += dt;
    }
    depth += (1.0 - alpha) * t1; // whatever is left is the glow at the very bottom
    alpha = 1.0;
    float b = depth;
    float moon = sun;
    vec3 p = cam + d * b;
    vec2 q = vec2(p.x, p.z + uScroll);
    vec3 n = vec3(0.0, 1.0, 0.0);
    col = vec3(0.36, 0.44, 0.60) * moon * (0.35 + 0.65 * high) * 0.92;
    col += vec3(0.012, 0.024, 0.040) * (0.4 + 1.5 * high * high) + vec3(0.0, 0.020, 0.013) * high * high;
    // Towns under the clouds, still in the old year.
    float town = smoothstep(0.60, 0.78, textureLod(uNoise, q * 0.00095 + 0.6, 1.0).g);
    float thin = 1.0 - smoothstep(0.05, 0.55, high);
    col += vec3(1.0, 0.50, 0.17) * town * (0.03 + 0.42 * thin * thin);
    // Midnight itself: a bright seam, and everything behind it already belongs to the new year.
    float behind = -(p.z + uFront);
    float past = smoothstep(-20.0, 160.0, behind);
    float seam = exp(-abs(behind) * 0.012);
    float spark = textureLod(uNoise, q * 0.004 + vec2(uTime * 0.05, uTime * 0.02), 1.0).b;
    col += vec3(1.0, 0.60, 0.22) * seam * (0.4 + 2.6 * spark * spark) * uHeat;
    vec3 gold = vec3(0.52, 0.20, 0.12) * (0.25 + 0.75 * moon + 0.35 * high) + vec3(0.30, 0.06, 0.12) * (1.0 - high);
    col = mix(col, col * 0.8 + gold * (0.28 + 0.12 * spark), past * max(uNewYear, 0.55 * uHeat));
    for (int i = 0; i < FLASHES; i++) {
      vec3 v = uFlashPos[i].xyz - p;
      float r2 = dot(v, v);
      float lam = 0.45 + 0.55 * abs(dot(n, v * inversesqrt(r2)));
      col += uFlashColor[i] * uFlashPos[i].w * lam * (0.35 + high) * 1500.0 / (2600.0 + r2);
    }
    float haze = 1.0 - exp(-b * 0.00085);
    col = mix(col, hz, haze);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export const FIREWORK_VERTEX = /* glsl */ `
#define BURSTS 28
attribute vec3 aDir;
attribute vec4 aRand; // speed, phase, trail lag, burst index
uniform vec4 uOrigin[BURSTS]; // xyz, age (negative while the rocket climbs)
uniform vec3 uColorA[BURSTS], uColorB[BURSTS];
uniform vec4 uShape[BURSTS]; // radius, life, kind, seed
uniform float uPixel;
varying vec3 vColor;
void main() {
  int b = int(aRand.w + 0.5);
  float age = uOrigin[b].w, life = uShape[b].y, kind = uShape[b].z;
  vec3 origin = uOrigin[b].xyz;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = 0.0;
  vColor = vec3(0.0);
  if (age > life || age < -1.0) return;
  float bright, size = 1.0;
  vec3 p;
  if (age < 0.0) {
    if (aRand.y > 0.16) return;
    float k = clamp(1.0 + age - aRand.y * 1.6, 0.0, 1.0);
    k = 1.0 - (1.0 - k) * (1.0 - k);
    p = origin - vec3(sin(k * 3.0 + uShape[b].w) * 2.0, (1.0 - k) * uShape[b].x * 2.6, 0.0);
    bright = (1.0 - aRand.y * 6.0) * 0.9;
    vColor = vec3(1.0, 0.72, 0.38) * bright;
  } else {
    float t = max(age - aRand.z * (kind > 1.5 && kind < 2.5 ? 0.34 : 0.13), 0.0);
    vec3 dir = aDir;
    float speed = mix(0.90, 1.0, aRand.x);
    if (kind < 0.5) speed = mix(0.72, 1.0, aRand.x);
    if (kind > 0.5 && kind < 1.5) { // ring with a heart
      if (aRand.y > 0.32) dir = normalize(vec3(aDir.x, aDir.y * 0.05, aDir.z));
      else speed *= 0.42;
      float c = cos(uShape[b].w), s = sin(uShape[b].w);
      dir.yz = mat2(c, s, -s, c) * dir.yz;
    }
    if (kind > 2.5 && aRand.y > 0.5) speed *= 0.5;
    float drag = kind > 1.5 && kind < 2.5 ? 1.5 : 2.4;
    p = origin + dir * uShape[b].x * speed * (1.0 - exp(-drag * t));
    p.y -= uShape[b].x * (kind > 1.5 && kind < 2.5 ? 0.115 : 0.05) * t * t;
    float f = clamp(age / life, 0.0, 1.0);
    bright = pow(1.0 - f, 1.5) * (1.0 - aRand.z * 0.75);
    if (kind > 2.5) bright *= 0.35 + 1.5 * step(0.55, fract(sin(aRand.y * 91.0 + floor(age * 16.0) * 7.7) * 43758.5));
    vColor = mix(uColorA[b], uColorB[b], smoothstep(0.15, 0.6, f + (aRand.y - 0.5) * 0.25)) * bright;
    vColor += vec3(1.0) * exp(-age * 9.0) * 1.2;
    size = 1.0 - aRand.z * 0.4;
  }
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = uPixel * size * uShape[b].x * 0.030 / max(-mv.z, 1.0);
  gl_PointSize = clamp(px, 1.6, 26.0);
  vColor *= min(1.0, px / 1.6) * 2.5;
}`;

export const FIREWORK_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float a = 1.0 - r;
  gl_FragColor = vec4(vColor * a * (0.5 + a), 1.0);
}`;

export const GRADE_FRAGMENT = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uTime, uFlash, uExposure;
varying vec2 vUv;
vec3 aces(vec3 c) {
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
}
void main() {
  vec2 c = vUv - 0.5;
  vec3 col = texture2D(tDiffuse, vUv).rgb;
  col += vec3(1.0, 0.72, 0.36) * uFlash;
  col *= uExposure * (1.0 - 0.62 * smoothstep(0.12, 0.75, dot(c, c) * 1.6));
  col = aces(col);
  col = mix(col * 12.92, 1.055 * pow(max(col, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
  float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(col + g * 0.018, 1.0);
}`;

/** The dome itself: the half-resolution sky above, with crisp stars and moon on top. */
export const DOME_FRAGMENT = /* glsl */ `
varying vec3 vDir;
uniform sampler2D uNoise, uSkyMap;
uniform vec2 uResolution;
uniform float uTime, uNewYear;
uniform vec3 uMoonDir;
float hash(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}
float stars(vec3 d, float scale, float density) {
  vec3 p = d * scale, c = floor(p);
  float h = hash(c);
  if (h > density) return 0.0;
  vec3 o = vec3(hash(c + 7.1), hash(c + 3.7), hash(c + 9.2)) * 0.6 + 0.2;
  float r = length(fract(p) - o);
  float tw = 0.75 + 0.25 * sin(uTime * (1.0 + h * 90.0) + h * 900.0);
  return smoothstep(0.17, 0.0, r) * tw * (0.25 + 3.0 * fract(h * 977.0) * fract(h * 977.0));
}

void main() {
  vec3 d = normalize(vDir);
  vec3 col = texture2D(uSkyMap, gl_FragCoord.xy / uResolution).rgb;
  if (d.y > 0.0) {
    float band = exp(-pow(dot(d, normalize(vec3(0.55, 0.35, 0.62))) * 3.2, 2.0));
    float st = stars(d, 120.0, 0.055 + band * 0.05) + stars(d, 210.0, 0.05 + band * 0.12) * 0.55;
    col += vec3(0.85, 0.92, 1.0) * st * smoothstep(0.02, 0.22, d.y) * 1.5;
    float m = dot(d, uMoonDir);
    vec3 side = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
    vec2 mp = vec2(dot(d, side), dot(d, cross(side, uMoonDir)));
    float maria = textureLod(uNoise, mp * 4.2 + 0.43, 2.5).r;
    float crater = textureLod(uNoise, mp * 11.0, 1.0).b;
    vec3 face = vec3(0.98, 0.94, 0.84) * (0.10 + 0.52 * smoothstep(0.32, 0.62, maria) + 0.14 * (crater - 0.5));
    col = mix(col, face, smoothstep(0.99968, 0.99973, m));
  }
  gl_FragColor = vec4(col, 1.0);
}`;
