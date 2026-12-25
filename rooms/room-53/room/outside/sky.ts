// The night sky: gradient, stars, a slow aurora, the great soft moon, thin
// drifting cloud, and (look closely, high up) the curve of the glass that this
// whole world sits inside.

import * as THREE from "three";
import { Bin, DEG, GLSL_NOISE, GLSL_SKY, MOON_RADIUS, type Uniforms } from "./common.ts";

/** Needs GLSL_NOISE. Curtains of light standing above the mountains. */
export const GLSL_AURORA = /* glsl */ `
vec3 aurora(vec3 d, float t){
  float el = asin(clamp(d.y, -1.0, 1.0))*57.2958;
  if (el < 0.5 || el > 44.0) return vec3(0.0);
  float az = atan(d.x, -d.z)*57.2958;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float a = az + fi*41.0;
    // the lower hem wanders and folds
    float hem = 3.6 + fi*3.6
      + 6.0*(noise1(a*0.040 + t*0.030 + fi*11.0) - 0.5)
      + 1.7*sin(a*0.105 - t*0.085 + fi*2.3)
      + 0.7*sin(a*0.31 + t*0.17);
    float centre = exp(-(az + 4.0)*(az + 4.0)/520.0);
    if (i == 0) hem = mix(hem, 3.3 + 1.0*sin(az*0.17 + t*0.13) + 0.6*sin(az*0.43 - t*0.19), centre);
    float h = el - hem;
    if (h < -0.9 || h > 30.0) continue;
    float warp = a + 3.2*noise1(a*0.11 - t*0.09) + h*(noise1(a*0.06 + t*0.025) - 0.5)*0.9;
    float rays = noise1(warp*1.25 + t*0.22)*0.62 + noise1(warp*3.7 - t*0.37)*0.38;
    rays = 0.18 + 1.75*rays*rays;
    float body = smoothstep(-0.8, 0.45, h) * exp(-max(h, 0.0)/(2.2 + 6.5*rays));
    float fold = smoothstep(0.24, 0.72, noise1(a*0.032 - t*0.022 + fi*5.0));
    if (i == 0) fold = mix(fold, 0.95, centre);
    vec3 c = mix(vec3(0.05,0.90,0.40), vec3(0.04,0.42,0.52), smoothstep(0.4, 3.6, h));
    c = mix(c, vec3(0.34,0.09,0.55), smoothstep(3.0, 11.0, h));
    sum += c * body * rays * fold * (i == 0 ? 0.24 : i == 1 ? 0.15 : 0.11);
  }
  return sum;
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform vec3 uMoonDir;
varying vec3 vW;
${GLSL_NOISE}
${GLSL_SKY}
${GLSL_AURORA}

vec3 starLayer(vec3 d, float px, float scale, float density, float gain){
  vec3 cell = floor(d*scale);
  vec3 h = hash33(cell);
  if (h.x > density) return vec3(0.0);
  vec3 s = normalize(cell + 0.2 + 0.6*hash33(cell + 17.3));
  float dist = length(d - s);
  float mag = hash31(cell + 4.2);
  mag = mag*mag*mag;
  float size = 0.0008 + 0.0009*mag;
  float r = max(size, px*0.95);
  float a = smoothstep(r, r*0.15, dist) * min(1.0, size*1.5/r);
  vec3 tint = mix(vec3(0.66,0.80,1.25), vec3(1.25,0.98,0.72), h.y);
  float twinkle = 0.72 + 0.28*sin(uTime*(1.2 + 3.0*h.z) + h.y*40.0);
  return tint * a * (0.16 + mag*2.3) * gain * twinkle;
}

// a soft curved streak of light, as on the shoulder of a glass ball
float glint(vec2 q, vec2 centre, float radius, float from, float to, float width){
  vec2 r = q - centre;
  float th = atan(r.x, r.y);
  float s = (th - from)/(to - from);
  if (s <= 0.0 || s >= 1.0) return 0.0;
  float taper = sin(s*3.14159);
  float x = (length(r) - radius)/(width*(0.18 + 0.82*taper));
  // glassy: a crisp outer edge, fading softly inwards
  float across = x > 0.0 ? exp(-x*x*9.0) : exp(-x*x*0.9);
  return across * smoothstep(0.0, 0.75, taper);
}
float spot(vec2 q, vec2 at, float size){
  vec2 k = (q - at)/size;
  return exp(-pow(dot(k,k), 3.0));
}

void main(){
  vec3 d = normalize(vW - cameraPosition);
  float px = length(fwidth(d));
  float el = asin(clamp(d.y, -1.0, 1.0))*57.2958;
  float az = atan(d.x, -d.z)*57.2958;

  vec3 col = skyGradient(d);
  float toMoon = acos(clamp(dot(d, uMoonDir), -1.0, 1.0));
  float moonR = ${(MOON_RADIUS * DEG).toFixed(6)};
  float veil = 1.0 - 0.75*exp(-toMoon*toMoon*130.0);

  if (d.y > 0.0) {
    vec3 stars = starLayer(d, px, 95.0, 0.055, 1.0) + starLayer(d, px, 210.0, 0.050, 0.28);
    // a faint river of stars
    float bandAt = (el - 24.0 - az*0.32)/9.0;
    float band = exp(-bandAt*bandAt);
    col += vec3(0.010,0.012,0.022) * band * fbm2(vec2(az*0.09, el*0.16));
    stars += starLayer(d, px, 330.0, 0.085, 0.24) * band;
    col += stars * veil * smoothstep(1.0, 7.0, el);
    col += aurora(d, uTime) * (1.0 - 0.7*exp(-toMoon*toMoon*260.0));
  }

  // the moon
  if (toMoon < moonR*7.0) {
    vec3 right = normalize(cross(uMoonDir, vec3(0.0,1.0,0.0)));
    vec3 up = cross(right, uMoonDir);
    vec2 p = vec2(dot(d, right), dot(d, up)) / sin(moonR);
    float r = length(p);
    float aa = px/moonR*1.1;
    float disc = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
    if (disc > 0.0) {
      float maria = smoothstep(0.44, 0.66, fbm2(p*1.9 + vec2(3.1, 7.4)) + 0.10*fbm2(p*6.0));
      float fine = fbm2(p*7.0 + 11.0);
      vec3 m = mix(vec3(1.16,1.11,0.99), vec3(0.42,0.47,0.60), maria);
      m *= 0.86 + 0.28*fine;
      // a few bright young craters
      vec2 c1 = p - vec2(-0.18,-0.55), c2 = p - vec2(0.45,0.18), c3 = p - vec2(-0.52,0.30);
      m += vec3(0.40)*exp(-dot(c1,c1)*140.0) + vec3(0.26)*exp(-dot(c2,c2)*260.0) + vec3(0.22)*exp(-dot(c3,c3)*330.0);
      m += vec3(0.07)*(noise2(vec2(atan(c1.x, c1.y)*7.0, 1.0)) - 0.5)*smoothstep(0.08, 0.2, length(c1))*exp(-length(c1)*2.5);
      m *= 0.80 + 0.20*sqrt(max(1.0 - r*r, 0.0));
      col = mix(col, m*0.98, disc);
    }
    float out_ = max(toMoon - moonR, 0.0);
    col += (vec3(0.13,0.17,0.28)*exp(-out_*95.0) + vec3(0.022,0.034,0.068)*exp(-out_*22.0)) * (1.0 - disc);
  }

  // thin cloud combed out by the wind, silvered where it passes the moon
  if (el > -1.0 && el < 16.0) {
    float c = fbm2(vec2(az*0.055 - uTime*0.012, el*0.55 + az*0.012)) * 0.75 + fbm2(vec2(az*0.19 - uTime*0.03, el*1.5))*0.25;
    float cover = smoothstep(0.50, 0.76, c) * smoothstep(-0.5, 2.5, el) * (1.0 - smoothstep(7.0, 15.0, el));
    float silver = exp(-toMoon*13.0);
    vec3 cloud = vec3(0.014,0.026,0.056) + vec3(0.24,0.28,0.40)*silver*smoothstep(0.5, 0.95, c);
    col = mix(col, cloud, cover*0.55);
  }

  // the snow globe: the reflections of a great curved glass, very faint
  if (el > 8.0) {
    vec2 q = vec2(az, el);
    vec2 c = vec2(3.0, -20.0);
    float g = glint(q, c, 46.0, -0.74, -0.20, 1.7)
            + glint(q, c, 42.4, -0.62, -0.36, 0.55)*0.8
            + glint(q, c, 47.5, 0.42, 0.66, 0.9)*0.5
            + spot(q, vec2(-31.6, 11.6), 0.85)*0.9
            + spot(q, vec2(-33.2, 9.2), 0.40)*0.7
            + spot(q, vec2(29.0, 16.0), 0.55)*0.6;
    // the shoulder of the globe itself, barely there
    g += glint(q, c, 56.0, -1.1, 1.1, 3.2)*0.16;
    col += vec3(0.60,0.77,1.0) * g * 0.062 * smoothstep(8.0, 11.0, el);
  }

  // dither away banding in the dark gradient
  col += (hash21(gl_FragCoord.xy) - 0.5) * 0.0018;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

export function createSky(u: Uniforms, bin: Bin): THREE.Mesh {
  const geo = bin.add(new THREE.SphereGeometry(300, 48, 24));
  const mat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uMoonDir: u.uMoonDir },
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main(){
          vW = position;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader,
    }),
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}
