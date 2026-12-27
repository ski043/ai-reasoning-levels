/** Glass, fire, snow, fireworks, paper and smoke: everything that is see-through or glows. */
import { placing } from "./world";
import { LIGHTS, NOISE, REFLECTIONS, SQUASH } from "./common";

const AIR = /* glsl */ `
uniform vec3 uEye;
uniform float uTime, uHaze;
uniform vec3 uHazeColor;
float clear(vec3 spot) { return exp(-length(uEye - spot) * uHaze); }
`;

// --- glass ------------------------------------------------------------------------

export const domeVertex = /* glsl */ `
layout(location = 0) in vec3 aWay;
uniform mat4 uView;
uniform vec4 uDome;
out vec3 vSpot;
out vec3 vNormal;
void main() {
  vNormal = aWay;
  vSpot = uDome.xyz + aWay * uDome.w;
  gl_Position = uView * vec4(vSpot, 1.0);
}
`;

export const domeFragment = /* glsl */ `
in vec3 vSpot;
in vec3 vNormal;
out vec4 color;
uniform mat4 uParent;   // leads from this world to the table on which its globe stands
uniform bool uWithin;   // seen from inside
uniform float uGround;
${AIR}
${LIGHTS}
${NOISE}
${SQUASH}
${REFLECTIONS}
void main() {
  vec3 v = normalize(uEye - vSpot), n = normalize(vNormal);
  float nv = dot(n, v);
  float side = nv < 0.0 ? -1.0 : 1.0;
  nv = abs(nv);
  float grazing = pow(1.0 - nv, 5.0);
  if (uWithin) {
    // ice flowers climb up the glass from where it meets the snow
    float up = vSpot.y - uGround;
    float a = atan(vNormal.x, vNormal.z);
    vec2 q = vec2(a * 9.0, up);
    float ice = cloud(q * 1.5) * 1.5 + cloud(q * 6.0) * 0.6 - up * 0.52;
    ice = smoothstep(0.55, 1.5, ice) * 0.62;
    vec3 seen = textureLod(uYardView, reflect(-v, -n), 1.5).rgb * (0.03 + 0.6 * grazing);
    vec3 cold = vec3(0.70, 0.80, 1.0) * (0.035 + uLamp * 0.22) + uFlash * 0.4;
    color = vec4(squash(seen + cold * ice), ice + 0.4 * grazing);
    return;
  }
  vec3 p = (uParent * vec4(vSpot, 1.0)).xyz;
  vec3 r = reflect(-normalize(mat3(uParent) * v), normalize(mat3(uParent) * n) * side);
  float f = 0.045 + 0.95 * grazing;
  vec3 seen = surroundings(p, r, 0.05);
  vec3 lamps = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    vec3 l = uBulb[k].xyz - p;
    float d = length(l), size = uBulb[k].w / d;
    float apart = sqrt(max(2.0 - 2.0 * dot(r, l / d), 0.0));
    lamps += (smoothstep(size * 1.25 + 0.006, size * 0.8, apart) * 34.0 + exp(-apart * 16.0) * 0.8) * vec3(1.0, 0.82, 0.58);
  }
  float rim = pow(1.0 - nv, 2.2);
  vec3 cold = vec3(0.50, 0.66, 0.95) * rim * (0.05 + 0.13 * uLamp);
  float share = side < 0.0 ? 0.35 : 1.0;
  vec3 result = (seen * f + lamps * uLamp * f + cold) * share;
  color = vec4(squash(result), clamp(f * 0.9 + rim * 0.10, 0.0, 1.0) * share);
}
`;

export const glassVertex = (bones: number) => /* glsl */ `
${placing(bones)}
layout(location = 0) in vec4 aPlace;
layout(location = 1) in vec4 aNormal;
layout(location = 2) in vec4 aTint;
layout(location = 3) in vec2 aUv;
out vec3 vSpot;
out vec3 vNormal;
out vec3 vTint;
out vec2 vUv;
void main() {
  int bone = int(aPlace.w + 0.5);
  vec4 q = uBone[bone * 2], move = uBone[bone * 2 + 1];
  vSpot = turn(q, (aPlace.xyz / 65535.0 * uExtent + uOrigin) * move.w) + move.xyz;
  vNormal = turn(q, aNormal.xyz);
  vTint = aTint.rgb / 255.0;
  vTint *= vTint * (vTint * 0.305306 + 0.682171) + 0.012523;
  vUv = aUv * 16.0;
  gl_Position = uView * vec4(vSpot, 1.0);
}
`;

export const glassFragment = /* glsl */ `
in vec3 vSpot;
in vec3 vNormal;
in vec3 vTint;
in vec2 vUv;
out vec4 color;
uniform bool uPane;
${AIR}
${LIGHTS}
${NOISE}
${SQUASH}
${REFLECTIONS}

/** Ice flowers: feathers that grow from the corners of every pane, most of all from the lower ones. */
float frost(vec2 uv) {
  vec2 id = floor(uv), cell = fract(uv);
  float seed = hash(id + 3.7);
  vec2 side = vec2(min(cell.x, 1.0 - cell.x), cell.y);
  vec2 q = uv * vec2(5.0, 6.0) + seed * 31.0;
  float bend = cloud(q) - 0.5;
  float feather = 1.0 - abs(2.0 * noise(vec2(q.x * 3.0 + bend * 6.0, q.y * 3.4 - bend * 5.0)) - 1.0);
  float grown = 0.13 + 0.17 * seed * seed;
  float corner = smoothstep(grown, grown * 0.2, length(side * vec2(1.0, 0.8)) + bend * 0.30);
  float edge = smoothstep(0.075, 0.0, min(side.x, min(cell.y * 0.7, (1.0 - cell.y) * 1.6)) + bend * 0.10);
  return max(corner, edge * 0.8) * (0.30 + 0.70 * pow(feather, 2.2));
}

void main() {
  vec3 v = normalize(uEye - vSpot), n = normalize(vNormal);
  if (dot(n, v) < 0.0) n = -n;
  float nv = max(dot(n, v), 0.001);
  float grazing = pow(1.0 - nv, 5.0);
  vec3 r = reflect(-v, n);
  vec3 result;
  float solid;
  if (uPane) {
    float ice = frost(vUv);
    float f = 0.055 + 0.9 * grazing;
    vec3 near = vec3(0.30, 0.26, 0.22) * uLamp + uFire * 0.012 + uFlash * 0.35 + vec3(0.020, 0.028, 0.050);
    result = surroundings(vSpot + n * 0.05, r, 0.08) * f + vec3(0.86, 0.93, 1.0) * near * ice;
    solid = clamp(ice * 0.78 + f * 0.8, 0.0, 1.0);
  } else {
    vec3 soft = textureLod(uRoomView, n, 5.0).rgb;
    bool ice = vTint.b > 0.95 && vTint.r < 0.9, liquid = !ice && min(vTint.r, vTint.b) < 0.95;
    float f = 0.04 + 0.96 * grazing;
    vec3 lamps = vec3(0.0);
    for (int k = 0; k < BULBS - 1; k++) {
      vec3 l = uBulb[k].xyz - vSpot;
      float d = length(l);
      lamps += pow(max(dot(r, l / d), 0.0), 900.0) * vec3(1.0, 0.84, 0.62) * 14.0;
    }
    if (liquid) {
      vec3 bent = surroundings(vSpot, refract(-v, n, 0.76), 0.25);
      float fizz = step(0.988, hash(floor(vec3(vSpot.x, vSpot.y - uTime * 0.012, vSpot.z) * 900.0)));
      result = vTint * (bent * 0.75 + soft * 0.45) + vTint * fizz * soft * 2.0 + lamps * uLamp * f;
      solid = 0.80;
    } else if (ice) {
      vec3 bent = surroundings(vSpot, refract(-v, n, 0.80), 0.12);
      float rim = pow(1.0 - nv, 2.0);
      result = vTint * bent * 0.55 + surroundings(vSpot, r, 0.08) * (f + 0.10) + vTint * (0.03 + 0.16 * uLamp) * (0.25 + rim) + lamps * uLamp * 0.3;
      solid = 0.55 + 0.4 * rim;
    } else {
      float rim = pow(1.0 - nv, 3.0);
      result = surroundings(vSpot, r, 0.05) * f + soft * rim * 0.55 + lamps * uLamp * 0.4;
      solid = clamp(f * 0.7 + rim * 0.30, 0.03, 1.0);
    }
  }
  float seen = clear(vSpot);
  color = vec4(squash(result) * seen, solid * seen);
}
`;

// --- fire -------------------------------------------------------------------------

export const FLAMES = 8;
export const flameVertex = /* glsl */ `
uniform mat4 uView;
uniform vec4 uFlame[${FLAMES}];  // where it stands, and how high it is
${AIR}
out vec2 vUv;
flat out float vSeed;
flat out float vHigh;
out float vClear;
void main() {
  vec4 f = uFlame[gl_InstanceID];
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec3 away = uEye - f.xyz;
  vec3 right = normalize(vec3(away.z, 0.0, -away.x));
  vUv = c;
  vSeed = float(gl_InstanceID);
  vHigh = f.w;
  vec3 spot = f.xyz + right * (c.x - 0.5) * f.w * 0.9 + vec3(0.0, c.y * f.w, 0.0);
  vClear = clear(spot);
  gl_Position = uView * vec4(spot, 1.0);
}
`;

export const flameFragment = /* glsl */ `
in vec2 vUv;
flat in float vSeed;
flat in float vHigh;
in float vClear;
out vec4 color;
uniform vec3 uFire;
uniform float uTime;
${NOISE}
${SQUASH}
void main() {
  float t = uTime + vSeed * 17.3;
  vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
  vec3 c;
  if (vHigh < 0.12) {  // a candle
    p.x += (cloud(vec2(t * 1.7, vSeed)) - 0.5) * 0.5 * p.y;
    float y = clamp(p.y * 1.25, 0.0, 1.0);
    float w = 0.46 * sqrt(y) * pow(1.0 - y, 0.62);
    float body = smoothstep(w, w * 0.2, abs(p.x));
    float halo = exp(-length((p - vec2(0.0, 0.34)) * vec2(1.0, 1.3)) * 5.0);
    c = mix(vec3(1.0, 0.36, 0.05), vec3(1.0, 0.80, 0.42), smoothstep(0.0, 0.5, body)) * body * 5.0;
    c = mix(c, vec3(0.10, 0.20, 0.75) * body, smoothstep(0.16, 0.0, y) * 0.8);
    c += vec3(1.0, 0.45, 0.12) * halo * 0.5;
    c *= smoothstep(1.0, 0.7, abs(vUv.x * 2.0 - 1.0)) * smoothstep(1.0, 0.8, vUv.y);
  } else {
    float strength = clamp(uFire.r * 0.42, 0.0, 1.5);
    p.x += (cloud(vec2(p.y * 1.6 - t * 1.3, vSeed * 7.7)) - 0.48) * 1.3 * p.y;
    float n = cloud(vec2(p.x * 1.6 + vSeed * 5.1, p.y * 1.5 - t * 1.25));
    float m = noise(vec2(p.x * 5.0 - vSeed * 3.0, p.y * 3.6 - t * 2.9));
    float w = 0.80 * pow(max(1.0 - p.y, 0.0), 0.75) * smoothstep(-0.10, 0.22, p.y);
    float heat = smoothstep(w, w * 0.15, abs(p.x)) * (0.40 + 1.15 * n) - p.y * (1.05 - 0.45 * strength) + 0.28 * m - 0.02;
    heat = clamp(heat * 1.35, 0.0, 1.0) * smoothstep(1.0, 0.72, abs(vUv.x * 2.0 - 1.0)) * smoothstep(0.0, 0.10, vUv.y);
    c = vec3(1.0, 0.20, 0.018) * heat * 1.5 + vec3(1.0, 0.50, 0.10) * heat * heat * 2.4 + vec3(1.0, 0.82, 0.50) * pow(heat, 4.0) * 2.6;
    c *= 0.7 + 0.5 * strength;
  }
  color = vec4(squash(c) * vClear, 0.0);
}
`;

// --- snow -------------------------------------------------------------------------

export const snowVertex = /* glsl */ `
layout(location = 0) in vec4 aDice;
uniform mat4 uView;
uniform float uFall, uSwirl, uStorm, uPixels, uAspect, uHeight;
uniform vec2 uPace;  // how much uFall and uSwirl grow while the shutter is open
uniform float uLamp;
uniform vec3 uFlash;
${AIR}
out vec4 vColor;
out vec2 vUv;
const float LOW = -2.75;

/** Where this flake is; also tells how high the sky is above it. */
vec3 flake(float fall, float swirl, out float high) {
  float own = fract(aDice.w * 7.31);
  float h = fract(aDice.z - fall * (0.6 + 0.8 * aDice.w));
  float r = sqrt(aDice.x) * 9.3;
  float a = aDice.y * 6.28318 + swirl * (0.5 + 1.2 * own) * (1.3 - 0.06 * r);
  vec2 p = vec2(sin(a), cos(a)) * r;
  float t = fall * 34.0 + aDice.w * 61.0;
  p += (0.12 + 0.55 * uStorm) * vec2(sin(t), cos(t * 0.83 + 1.0));
  high = 0.6 + sqrt(max(88.0 - dot(p, p), 0.04));
  p.y += 0.85;
  float y = mix(LOW, high, h) + uStorm * 1.6 * sin(a * 2.0 + own * 40.0 + swirl * 0.7);
  return vec3(p.x, clamp(y, LOW, high), p.y);
}

void main() {
  float high, unused;
  vec3 spot = flake(uFall, uSwirl, high), last = flake(uFall - uPace.x, uSwirl - uPace.y, unused);
  if (distance(spot, last) > 0.8) last = spot;
  // it never snows inside the house
  float roof = spot.z > -1.05 ? 5.75 - (spot.z + 1.05) * 0.6667 : 5.75 + (spot.z + 1.05) * 0.4667;
  bool hidden = abs(spot.x) < 4.4 && spot.z > -3.75 && spot.z < 3.62 && spot.y < roof;
  vec4 a = uView * vec4(spot, 1.0), b = uView * vec4(last, 1.0);
  float own = fract(aDice.w * 7.31);
  float size = (0.020 + 0.034 * own * own) * (1.0 + 0.9 * uStorm) * uPixels / a.w;
  float shown = smoothstep(LOW, LOW + 0.5, spot.y) * smoothstep(high, high - 0.9, spot.y) * clear(spot);
  shown *= smoothstep(0.25, 0.9, a.w); // or one right before the eyes would white out half the picture
  if (size < 1.4) { shown *= size * size / 1.96; size = 1.4; }
  if (hidden || shown < 0.004 || a.w < 0.01 || b.w < 0.01) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // a flake that moves fast is drawn as a streak
  vec2 way = (a.xy / a.w - b.xy / b.w) * vec2(uAspect, 1.0) * uHeight * 0.5;
  float far = length(way);
  vec2 along = far > 0.01 ? way / far : vec2(1.0, 0.0), aside = vec2(-along.y, along.x);
  vec2 c = vec2(gl_VertexID & 1, (gl_VertexID & 3) >> 1) * 2.0 - 1.0;
  vec2 move = (along * (c.x * (size + far) * 0.5 - far * 0.5) + aside * c.y * size * 0.5) / (uHeight * 0.5);
  gl_Position = a + vec4(move.x / uAspect, move.y, 0.0, 0.0) * a.w;
  vUv = c;
  vec3 light = vec3(0.085, 0.115, 0.185) + vec3(0.62, 0.58, 0.56) * uLamp + uFlash * 1.1;
  vColor = vec4(light, shown * (0.80 - 0.25 * step(9.0, size)) * mix(1.0, sqrt(size / (size + far)), 0.8));
}
`;

export const snowFragment = /* glsl */ `
in vec4 vColor;
in vec2 vUv;
out vec4 color;
${SQUASH}
void main() {
  float a = vColor.a * smoothstep(1.0, 0.35, length(vUv));
  color = vec4(squash(vColor.rgb) * a, a);
}
`;

// --- fireworks --------------------------------------------------------------------

export const BURSTS = 14;
export const SPARKS = 240, TRAIL = 12;
export const fireworkVertex = /* glsl */ `
layout(location = 0) in vec4 aDice;
uniform mat4 uView;
uniform vec4 uBurst[${BURSTS * 3}];  // place and age; colour and kind; second colour and size
uniform float uPixels, uLargest;
${AIR}
out vec3 vColor;
const float TAU = 6.28318530718;
void main() {
  vec4 b = uBurst[gl_InstanceID * 3], c = uBurst[gl_InstanceID * 3 + 1], d = uBurst[gl_InstanceID * 3 + 2];
  int step_ = gl_VertexID % ${TRAIL};
  float back = float(step_) / float(${TRAIL});
  int number = gl_VertexID / ${TRAIL};
  float share = (float(number) + 0.5) / float(${SPARKS});
  float kind = c.w, age = b.w;
  vec3 spot;
  float bright;
  vec3 shade = mix(c.rgb, d.rgb, step(0.62, aDice.w));
  float size = 0.058;
  if (age < 0.0) {
    // still on its way up, with a crooked golden tail
    float t = age + 1.0 - back * 0.26 - aDice.x * 0.05;
    float up = 1.0 - (1.0 - clamp(t, 0.0, 1.0)) * (1.0 - clamp(t, 0.0, 1.0));
    vec3 start = vec3(b.x * 0.82, -2.6, 0.85 + (b.z - 0.85) * 0.92);
    spot = mix(start, b.xyz, up) + vec3(sin(t * 38.0), 0.0, cos(t * 31.0)) * 0.035;
    bright = number < 6 && t > 0.0 ? 2.6 * (1.0 - back) : 0.0;
    shade = vec3(1.0, 0.62, 0.25);
    size = 0.034;
  } else {
    float late = back * (0.12 + 0.13 * smoothstep(0.0, 0.9, age)); // the tail is short while the sparks are fast
    float t = max(age - late, 0.0);
    float y = share * 2.0 - 1.0, a = float(number) * 2.39996;
    vec3 way = vec3(sqrt(1.0 - y * y) * vec2(sin(a), cos(a)), y).xzy;
    float speed = 1.0, drag = 2.1, drop = 0.40, life = 2.1;
    if (kind > 2.5) {        // a heart, always facing the house
      a = share * TAU;
      vec2 h = vec2(16.0 * pow(sin(a), 3.0), 13.0 * cos(a) - 5.0 * cos(2.0 * a) - 2.0 * cos(3.0 * a) - cos(4.0 * a)) / 15.0;
      vec2 ahead = normalize(b.xz + vec2(0.0, 0.01));
      way = vec3(ahead.y * h.x, h.y, -ahead.x * h.x);
      speed = 0.92; drop = 0.16;
    } else if (kind > 1.5) { // a golden willow
      speed = 0.95 * (0.65 + 0.35 * aDice.y); drag = 1.35; drop = 0.95; life = 3.4;
      shade = mix(vec3(1.0, 0.42, 0.07), vec3(1.0, 0.62, 0.22), aDice.z);
    } else if (kind > 0.5) { // a ring with a heart of another colour
      if (number % 3 > 0) { a = share * TAU; way = vec3(cos(a), sin(a) * 0.45, sin(a)); shade = c.rgb; speed = 1.12; }
      else { speed = 0.45; shade = d.rgb; }
    } else speed = 0.86 + 0.22 * aDice.x;
    float far = (1.0 - exp(-drag * t)) / drag * 3.5;
    spot = b.xyz + way * speed * d.w * far - vec3(0.0, drop * t * t * 0.5, 0.0);
    float left = clamp(1.0 - t / (life * (0.75 + 0.35 * aDice.y)), 0.0, 1.0);
    float twinkle = left < 0.45 ? 0.45 + 0.9 * step(0.45, fract(sin(floor(t * 17.0) * 12.9 + aDice.z * 780.0) * 43758.5)) : 1.0;
    bright = age < late ? 0.0 : (1.0 - back) * left * twinkle * (1.9 + 5.5 * exp(-t * 6.0));
  }
  if (distance(spot, vec3(0.0, 0.6, 0.85)) > 9.35) bright = 0.0;  // it all stays under the glass
  gl_Position = uView * vec4(spot, 1.0);
  size = size * (1.0 - 0.6 * back) * uPixels / gl_Position.w;
  if (size < 1.6) { bright *= size * size / 2.56; size = 1.6; }
  gl_PointSize = min(size, uLargest);
  vColor = shade * bright * clear(spot);
  if (bright <= 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const fireworkFragment = /* glsl */ `
in vec3 vColor;
out vec4 color;
${SQUASH}
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float body = exp(-r * r * 3.2) * smoothstep(1.0, 0.8, r);
  color = vec4(squash(vColor * body * 2.0 + vec3(dot(vColor, vec3(0.14))) * pow(body, 6.0)), 0.0);
}
`;

// --- paper ------------------------------------------------------------------------

export const PAPERS = 900;
export const paperVertex = /* glsl */ `
layout(location = 0) in vec4 aDice;
layout(location = 1) in vec4 aMore;
uniform mat4 uView;
uniform float uAge;
${AIR}
${LIGHTS}
out vec3 vColor;
void main() {
  // blown out of four corners under the ceiling and out of the sun in the middle
  int from = (gl_VertexID >> 2) % 5;
  vec3 start = from == 4 ? vec3(0.0, 2.75, -0.45) : vec3(from < 2 ? -3.2 : 3.2, 3.2, (from & 1) == 0 ? -2.6 : 0.7);
  float t = max(uAge - aMore.w * 0.45 - (from == 4 ? 0.0 : 0.35), 0.0);
  float a = aDice.x * 6.28318;
  vec3 way = vec3(sin(a), 0.25 + aDice.y, cos(a)) * (from == 4 ? 3.0 : 1.4);
  if (from < 4) way += normalize(vec3(-start.x, 0.0, 0.4 - start.z)) * (2.0 + 3.4 * aDice.z);
  float sink = 0.42 + 0.38 * aDice.w;
  vec3 spot = start + way * (1.0 - exp(-2.4 * t)) / 2.4 - vec3(0.0, sink * max(t - 0.15, 0.0), 0.0);
  spot.xz += vec2(sin(t * 1.9 + aMore.x * 20.0), cos(t * 1.6 + aMore.y * 20.0)) * 0.13 * min(t, 1.0);
  spot = vec3(clamp(spot.x, -3.45, 3.45), spot.y, clamp(spot.z, -2.85, 2.85));
  float ceiling = min(3.86, 3.86 - (spot.z - 0.9) * 0.6667);
  spot.y = min(spot.y, ceiling);
  bool lies = spot.y < 0.016;
  spot.y = max(spot.y, 0.016);
  float roll = lies ? aMore.x * 6.0 : t * (3.0 + 5.0 * aMore.x), tip = lies ? 1.5708 : t * (2.0 + 6.0 * aMore.y);
  vec3 u = vec3(cos(roll), 0.0, sin(roll)), w = vec3(-sin(roll) * sin(tip), cos(tip), cos(roll) * sin(tip));
  vec2 c = vec2(gl_VertexID & 1, (gl_VertexID & 3) >> 1) - 0.5;
  float size = (aMore.z > 0.8 ? 0.030 : 0.019) * smoothstep(0.0, 0.08, t) * smoothstep(34.0, 31.0, uAge);
  spot += (u * c.x + w * c.y * (aMore.z > 0.8 ? 0.4 : 1.0)) * size;
  int shade = int(aMore.z * 34.0) % 6;
  vec3 paint = shade == 0 ? vec3(0.80, 0.46, 0.10) : shade == 1 ? vec3(0.56, 0.21, 0.19) : shade == 2 ? vec3(0.20, 0.33, 0.56) : shade == 3 ? vec3(0.88, 0.84, 0.76) : shade == 4 ? vec3(0.66, 0.09, 0.06) : vec3(0.05, 0.21, 0.17);
  vec3 n = normalize(cross(u, w));
  float facing = abs(dot(n, normalize(vec3(0.0, 2.7, -0.45) - spot)));
  vColor = paint * (vec3(1.5, 1.15, 0.78) * uLamp * (0.25 + 0.75 * facing) + vec3(0.05, 0.065, 0.11) + uFlash * (0.3 + 0.7 * abs(n.z)) + uFire * 0.02);
  vColor += paint * pow(abs(sin(roll * 2.0 + tip)), 24.0) * (0.8 * uLamp + 0.25) * (lies ? 0.0 : 1.0);
  gl_Position = uView * vec4(spot, 1.0);
  if (size <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const paperFragment = /* glsl */ `
in vec3 vColor;
out vec4 color;
${SQUASH}
void main() { color = vec4(squash(vColor), 1.0); }
`;

// --- smoke and breath -------------------------------------------------------------

export const PUFFS = 26;
export const smokeVertex = /* glsl */ `
uniform mat4 uView;
uniform vec3 uRight, uUp;
uniform float uLamp;
${AIR}
out vec2 vUv;
flat out float vSeed;
out vec4 vColor;
void main() {
  float k = float(gl_InstanceID);
  float age = fract(uTime * 0.055 + k / float(${PUFFS}));
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) - 0.5;
  float curl = uTime * 0.13 + k * 1.7;
  // it rises, reaches the glass and spreads beneath it
  float up = 1.0 - pow(1.0 - age, 1.7);
  vec3 spot = vec3(-4.02, 6.78, gl_InstanceID % 2 == 0 ? -0.87 : -0.33);
  spot += vec3(up * 0.9 + 0.22 * sin(curl) * age, up * 2.05, 0.35 * age + 0.2 * cos(curl * 0.8) * age);
  float size = 0.28 + 1.5 * age;
  spot += (uRight * c.x + uUp * c.y) * size;
  vUv = c;
  vSeed = k;
  vColor = vec4(vec3(0.045, 0.055, 0.085) + vec3(0.42, 0.37, 0.34) * uLamp, 0.34 * smoothstep(0.0, 0.08, age) * pow(1.0 - age, 1.4) * clear(spot));
  gl_Position = uView * vec4(spot, 1.0);
}
`;

export const smokeFragment = /* glsl */ `
in vec2 vUv;
flat in float vSeed;
in vec4 vColor;
out vec4 color;
uniform float uTime;
${NOISE}
${SQUASH}
void main() {
  float r = length(vUv) * 2.0;
  float body = smoothstep(1.0, 0.15, r + (cloud(vUv * 3.0 + vSeed * 7.0 + uTime * 0.05) - 0.45) * 0.9);
  float a = vColor.a * body;
  color = vec4(squash(vColor.rgb) * a, a);
}
`;
