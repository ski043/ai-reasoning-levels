import * as THREE from "three";
import { BEAMS, NOISE, WATER } from "./glsl.ts";
import { paint } from "./land.ts";
import { build, lathe, merge, type Point } from "./shapes.ts";
import { pointScale } from "./sights.ts";
import { dice, uniforms } from "./shared.ts";

/** Runs faster while the fish are frightened. */
const swim = { value: 40 };
const scare = { value: 0 };

const quad = () => {
  const g = new THREE.InstancedBufferGeometry();
  return g;
};

// ---------------------------------------------------------------- marine snow and plankton

const SNOW_VERTEX = /* glsl */ `
attribute float seed;
uniform float uScale;
uniform float uAlive;
varying vec3 vTone;
varying float vHard;
${NOISE}
${BEAMS}
${WATER}
void main() {
  vec3 box = uAlive > 0.5 ? vec3(30.0, 13.0, 30.0) : vec3(36.0, 17.0, 36.0);
  vec3 drift = vec3(uTime * 0.055, -uTime * (0.045 + 0.05 * seed) * (1.0 - uAlive), uTime * 0.031);
  vec3 p = (fract(position + drift / box) - 0.5) * box + vec3(0.0, 1.8, 0.0);
  p += 0.13 * sin(uTime * vec3(0.41, 0.33, 0.37) + seed * vec3(41.0, 67.0, 23.0));
  float r = length(p.xz);
  float gust = exp(-pow((r - uRing.x) * 0.55, 2.0)) * uRing.y;
  p.xz += p.xz / max(r, 0.1) * gust * 1.5;
  p.y += gust * (seed - 0.5) * 1.2;
  r = length(p.xz);
  // Not inside the tower.
  float open = p.y > 6.6 ? 1.0 : smoothstep(5.12, 5.3, r);
  vec4 v = viewMatrix * vec4(p, 1.0);
  float d = length(v.xyz);
  float size = uAlive > 0.5 ? 0.020 + 0.018 * seed : 0.007 + 0.030 * pow(seed, 7.0);
  float px = size * uScale / max(-v.z, 0.05);
  gl_PointSize = clamp(px, 1.7, 22.0) * open;
  // Smaller than a pixel: keep the pixel, but let it fade.
  float dim = min(px / 1.7, 1.0);
  vHard = clamp(px / 9.0, 0.0, 1.0);
  vec3 light;
  if (uAlive > 0.5) {
    float beat = pow(0.5 + 0.5 * sin(uTime * (0.5 + 1.3 * fract(seed * 17.0)) + seed * 300.0), 5.0);
    vec3 tone = mix(vec3(0.05, 0.75, 1.0), vec3(0.15, 1.0, 0.55), step(0.75, fract(seed * 31.0)));
    light = tone * (uGlow * beat * 0.9 + gust * gust * 7.0) * exp(-uFade * d * 0.8);
  } else {
    light = lampUnderWater(p, normalize(LENS - p)) * 0.42 + uDusk * 1.6;
    light *= exp(-uFade * max(d - 2.0, 0.0));
  }
  vTone = light * dim * dim;
  gl_Position = open < 0.01 || d < 0.3 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * v;
}
`;

const SNOW_FRAGMENT = /* glsl */ `
varying vec3 vTone;
varying float vHard;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = mix(exp(-r * r * 3.0), smoothstep(1.0, 0.55, r) * 0.8, vHard);
  gl_FragColor = vec4(vTone * a * smoothstep(1.0, 0.8, r), 1.0);
}
`;

function drifting(count: number, alive: boolean): THREE.Points {
  const roll = dice(alive ? 71 : 19);
  const g = new THREE.BufferGeometry();
  const p = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    p.set([roll(), roll(), roll()], i * 3);
    seed[i] = roll();
  }
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  g.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    name: alive ? "plankton" : "snow",
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: SNOW_VERTEX,
    fragmentShader: SNOW_FRAGMENT,
    uniforms: uniforms({ uScale: pointScale, uAlive: { value: alive ? 1 : 0 } }),
  }));
  points.frustumCulled = false;
  points.renderOrder = 9;
  return points;
}

// ---------------------------------------------------------------- fish

/** A fish one metre long that looks along +x. paint.a runs from the nose to the tail, paint.r marks fins. */
function fish(): THREE.BufferGeometry {
  const outline: Point[] = [[0.0, 0.5], [0.05, 0.47], [0.10, 0.40], [0.145, 0.27], [0.155, 0.12], [0.135, -0.05], [0.085, -0.22], [0.04, -0.34], [0.032, -0.38]];
  const body = lathe(outline.map(([r, y]) => [r, y] as Point).reverse(), 10, 2);
  body.rotateZ(-Math.PI / 2);
  body.scale(1, 1, 0.42);
  body.computeVertexNormals();
  const fin = (points: number[][], fold: number) => {
    const position: number[] = [];
    for (const [x, y] of points) position.push(x, y, fold * Math.abs(y));
    const index: number[] = [];
    for (let i = 1; i < points.length - 1; i++) index.push(0, i, i + 1);
    return paint(build(position, null, null, index), (x) => [0, 1, 1, 0.5 - x]);
  };
  return merge([
    paint(body, (x) => [1, 1, 1, 0.5 - x]),
    fin([[-0.36, 0], [-0.52, 0.17], [-0.56, 0.16], [-0.47, 0.02], [-0.47, -0.02], [-0.56, -0.16], [-0.52, -0.17]], 0),
    fin([[0.14, 0.135], [0.02, 0.235], [-0.06, 0.21], [-0.12, 0.10]], 0),
    fin([[-0.06, -0.12], [-0.13, -0.19], [-0.18, -0.17], [-0.2, -0.08]], 0),
    fin([[0.16, -0.05], [0.04, -0.15], [0.02, -0.11], [0.08, -0.05]], 0.7),
  ]);
}

function schools(): THREE.Mesh {
  const roll = dice(5);
  const g = quad();
  const shape = fish();
  g.setIndex(shape.index);
  for (const k of ["position", "normal", "paint"]) g.setAttribute(k, shape.attributes[k]);
  // school, how many, size, spread, breed
  const groups: [number, number, number, number][] = [
    [96, 0.17, 0.85, 0], [70, 0.15, 0.7, 0], [34, 0.24, 1.3, 1], [46, 0.13, 0.9, 2], [4, 1.05, 2.8, 3],
  ];
  const who: number[] = [];
  const how: number[] = [];
  groups.forEach(([n, size, spread, breed], s) => {
    for (let i = 0; i < n; i++) {
      who.push(s, (roll() + roll() - 1) * spread * 1.5, (roll() + roll() - 1) * spread * 0.75, (roll() + roll() - 1) * spread);
      how.push(size * (0.75 + 0.5 * roll()), roll(), breed, 0);
    }
  });
  g.setAttribute("who", new THREE.InstancedBufferAttribute(new Float32Array(who), 4));
  g.setAttribute("how", new THREE.InstancedBufferAttribute(new Float32Array(how), 4));
  g.instanceCount = who.length / 4;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: "fish",
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 paint;
      attribute vec4 who;
      attribute vec4 how;
      varying vec3 vPos;
      varying vec3 vNor;
      varying vec3 vOwn;
      varying vec4 vPaint;
      varying vec2 vHow;
      uniform float uSwim;
      uniform float uScare;
      vec3 path(float s, float t) {
        float d = s < 0.5 ? 1.0 : s < 1.5 ? -1.0 : s < 2.5 ? 1.0 : s < 3.5 ? -1.0 : 1.0;
        float a = d * t * (0.085 - 0.012 * s) + s * 2.3;
        float r = 8.6 + s * 0.9 + 1.7 * sin(a * 2.0 + s * 4.0) + 0.9 * sin(t * 0.17 + s);
        float y = 1.9 + 1.2 * sin(a * 3.0 + s * 2.0) + 0.8 * sin(t * 0.11 + s * 5.0);
        if (s > 3.5) { r = 11.5 + 2.0 * sin(a * 2.0); y = 0.6 + 1.4 * sin(a * 1.7); }
        return vec3(r * cos(a), y, -r * sin(a));
      }
      vec3 where(float t) {
        float seed = how.y;
        vec3 c = path(who.x, t - who.y * 1.1);
        vec3 out_ = normalize(vec3(c.x, 0.0, c.z));
        vec3 w = vec3(sin(t * 0.7 + seed * 40.0), sin(t * 0.55 + seed * 70.0), cos(t * 0.62 + seed * 55.0)) * 0.22;
        float wild = 1.0 + uScare * (1.4 + 2.2 * seed);
        c += out_ * (who.w * wild + w.x + uScare * (2.0 + 3.5 * seed)) + vec3(0.0, who.z * wild + w.y, 0.0);
        c += normalize(cross(out_, vec3(0.0, 1.0, 0.0))) * (w.z + uScare * (seed - 0.5) * 6.0);
        // Never through the glass or the rail.
        float r = length(c.xz);
        c.xz *= max(r, 6.6 + who.w * 0.12) / r;
        return c;
      }
      void main() {
        float t = uSwim;
        vec3 at = where(t), ahead = where(t + 0.08);
        vec3 x = normalize(ahead - at + 1e-5), z = normalize(cross(x, vec3(0.0, 1.0, 0.0))), y = cross(z, x);
        vec3 p = position;
        float s = paint.a, beat = how.z > 2.5 ? 2.2 : 11.0;
        p.z += sin(s * 5.0 - t * beat - how.y * 30.0) * (0.015 + 0.085 * s * s);
        if (how.z > 2.5) p.y *= 1.25;
        if (how.z > 0.5 && how.z < 1.5) p.y *= 1.5;
        vOwn = p;
        p *= how.x;
        vPos = at + x * p.x + y * p.y + z * p.z;
        vNor = x * normal.x + y * normal.y + z * normal.z;
        vPaint = paint;
        vHow = how.yz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      varying vec3 vNor;
      varying vec3 vOwn;
      varying vec4 vPaint;
      varying vec2 vHow;
      ${NOISE}
      ${BEAMS}
      ${WATER}
      void main() {
        vec3 n = normalize(vNor), v = normalize(cameraPosition - vPos);
        if (dot(n, v) < 0.0) n = -n;
        float breed = vHow.y, s = vPaint.a, back = smoothstep(-0.05, 0.09, vOwn.y);
        vec3 base; float shine;
        if (breed < 0.5) { base = mix(vec3(0.30, 0.34, 0.34), vec3(0.04, 0.08, 0.10), back); shine = 2.0; }
        else if (breed < 1.5) { base = mix(vec3(0.95, 0.42, 0.07), vec3(0.85, 0.24, 0.03), back) * (abs(fract(s * 2.6 + 0.12) - 0.5) < 0.09 ? vec3(1.1, 2.0, 7.0) : vec3(1.0)); shine = 0.5; }
        else if (breed < 2.5) { base = mix(vec3(0.70, 0.50, 0.62), vec3(0.34, 0.10, 0.28), back); shine = 1.6; }
        else { float spots = smoothstep(0.55, 0.68, noise2(vOwn.xy * 17.0)); base = mix(vec3(0.13, 0.17, 0.20), vec3(0.30, 0.30, 0.26), spots * 0.7); shine = 0.4; }
        if (vPaint.r < 0.5) base *= vec3(0.55, 0.5, 0.45);
        float eye = length((vOwn.xy - vec2(0.375, 0.022)) * vec2(1.0, 1.0));
        base = mix(vec3(0.004), mix(vec3(0.7, 0.65, 0.4), base, smoothstep(0.022, 0.027, eye)), smoothstep(0.013, 0.017, eye));
        vec3 light = lampUnderWater(vPos, n);
        vec3 h = normalize(normalize(LENS - vPos) + v);
        vec3 colour = base * (light * 1.15 + uDusk * 2.5) + light * shine * pow(max(dot(n, h), 0.0), 22.0) * (0.6 + 0.6 * noise2(vOwn.xy * 60.0));
        // A row of lights along the flank, for the dark.
        float row = smoothstep(0.018, 0.0, abs(vOwn.y + 0.035)) * smoothstep(0.35, 0.05, abs(fract(s * 14.0) - 0.5)) * vPaint.r * step(0.16, s) * step(s, 0.8);
        colour += (breed > 1.5 && breed < 2.5 ? vec3(0.9, 0.2, 0.75) : vec3(0.08, 0.75, 1.0)) * row * uGlow * 1.5;
        gl_FragColor = vec4(throughWater(colour, vPos), 1.0);
      }
    `,
    uniforms: uniforms({ uSwim: swim, uScare: scare }),
  }));
  m.frustumCulled = false;
  return m;
}

// ---------------------------------------------------------------- jellyfish

/** paint: kind (0 bell, 1 tentacle, 2 frilled arm), angle round the bell, unused, distance from the crown or rim. */
function jelly(): THREE.BufferGeometry {
  const bell: Point[] = [];
  for (let i = 0; i <= 12; i++) { const a = (i / 12) * 1.72; bell.push([Math.sin(a) * 1.0, Math.cos(a) * 0.78]); }
  const dome = lathe(bell.slice().reverse(), 32, 3);
  const parts = [paint(dome, (x, y, z) => [0, Math.atan2(z, x), 0, Math.min(1, Math.acos(Math.min(1, Math.max(-1, y / 0.78))) / 1.72)])];
  const strip = (a: number, r: number, length: number, w: number, kind: number, n: number) => {
    const position: number[] = [];
    const index: number[] = [];
    const run: number[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const ruffle = kind === 2 ? Math.sin(t * 34 + a) * 0.06 * (1 - t) : 0;
      const half = w * (kind === 2 ? Math.sin(Math.min(1, t * 1.15 + 0.12) * Math.PI) * (1 - t * 0.3) : 1 - t * 0.6);
      const side = new THREE.Vector2(-Math.sin(a), Math.cos(a));
      for (const s of [-1, 1]) {
        position.push(Math.cos(a) * (r + ruffle) + side.x * half * s, -0.10 - length * t, Math.sin(a) * (r + ruffle) + side.y * half * s);
        run.push(t);
      }
      if (i < n) { const c = i * 2; index.push(c, c + 1, c + 3, c, c + 3, c + 2); }
    }
    return paint(build(position, null, null, index), (_x, _y, _z, i) => [kind, a, 0, run[i]]);
  };
  const roll = dice(8);
  for (let i = 0; i < 18; i++) parts.push(strip((i / 18) * Math.PI * 2, 0.95, 2.4 + 2.2 * roll(), 0.016, 1, 14));
  for (let i = 0; i < 4; i++) parts.push(strip((i / 4) * Math.PI * 2 + 0.4, 0.16, 1.7 + 0.5 * roll(), 0.16, 2, 18));
  return merge(parts);
}

function jellies(): THREE.Mesh {
  const roll = dice(44);
  const g = quad();
  const shape = jelly();
  g.setIndex(shape.index);
  for (const k of ["position", "normal", "paint"]) g.setAttribute(k, shape.attributes[k]);
  const n = 22;
  const who = new Float32Array(n * 4);
  const tone = new Float32Array(n * 3);
  const tones = [[0.10, 0.62, 1.0], [0.45, 0.30, 1.0], [1.0, 0.32, 0.55], [0.12, 0.95, 0.80], [1.0, 0.60, 0.22]];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (roll() - 0.5) * 0.3;
    const r = 7.6 + 9 * roll() ** 1.4;
    who.set([a, r, 0.2 + 5.2 * roll(), 0.16 + 0.34 * roll() ** 1.6 * (r > 9 ? 1.7 : 1)], i * 4);
    tone.set(tones[Math.floor(roll() * tones.length)], i * 3);
  }
  g.setAttribute("who", new THREE.InstancedBufferAttribute(who, 4));
  g.setAttribute("tone", new THREE.InstancedBufferAttribute(tone, 3));
  g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: "jellyfish",
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec4 paint;
      attribute vec4 who;
      attribute vec3 tone;
      varying vec3 vPos;
      varying vec3 vNor;
      varying vec4 vPaint;
      varying vec3 vTone;
      varying float vBeat;
      uniform float uTime;
      uniform vec4 uRing;
      void main() {
        float own = who.x * 7.0 + who.y;
        float rate = 0.62 / (0.6 + who.w), t = uTime * rate + own;
        float push = pow(0.5 + 0.5 * sin(t * 3.0), 2.0);
        vec3 p = position;
        float s = paint.a;
        if (paint.r < 0.5) {
          // The rim draws in, the crown rises.
          p.xz *= 1.0 - 0.30 * push * s * s;
          p.y += push * 0.12 * (1.0 - s) - 0.10 * push * s;
        } else {
          p.xz *= 1.0 - 0.30 * push * exp(-s * 2.5);
          float lag = t * 3.0 - s * 4.5;
          p.x += sin(lag * 0.5 + paint.g * 2.0) * 0.34 * s + sin(t * 0.8 - s * 3.0) * 0.5 * s * s;
          p.z += cos(lag * 0.43 + paint.g * 3.0) * 0.34 * s + cos(t * 0.6 - s * 2.6) * 0.5 * s * s;
          p.y += 0.16 * sin(lag) * s;
        }
        float a = who.x + uTime * 0.0052 * (who.w > 0.3 ? 1.0 : -1.0);
        float r = who.y + 0.6 * sin(uTime * 0.05 + own);
        float gust = exp(-pow((r - uRing.x) * 0.3, 2.0)) * uRing.y;
        r += gust * 1.3;
        vec3 at = vec3(r * cos(a), who.z + 1.1 * sin(uTime * 0.043 + own) + (push - 0.4) * 0.16 * who.w, -r * sin(a));
        float tilt = 0.32 * sin(uTime * 0.07 + own) + gust * 0.8;
        p.xy = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * p.xy;
        vec3 n = normal;
        n.xy = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * n.xy;
        vPos = at + p * who.w;
        vNor = n;
        vPaint = paint;
        vTone = tone;
        vBeat = push;
        gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      varying vec3 vNor;
      varying vec4 vPaint;
      varying vec3 vTone;
      varying float vBeat;
      ${NOISE}
      ${BEAMS}
      ${WATER}
      void main() {
        vec3 v = cameraPosition - vPos;
        float d = length(v);
        v /= d;
        float s = vPaint.a, body, glow;
        if (vPaint.r < 0.5) {
          float rim = pow(1.0 - abs(dot(normalize(vNor), v)), 1.7);
          float canal = pow(0.5 + 0.5 * cos(vPaint.g * 16.0), 14.0) * smoothstep(0.1, 0.5, s);
          float hem = smoothstep(0.86, 1.0, s);
          float heart = exp(-s * s * 9.0);
          float clover = smoothstep(0.55, 0.9, 0.5 + 0.5 * cos(vPaint.g * 4.0)) * smoothstep(0.16, 0.28, s) * smoothstep(0.5, 0.38, s);
          body = 0.05 + 0.34 * rim + 0.10 * canal + 0.22 * hem + 0.18 * clover;
          glow = 0.10 + 0.75 * rim + 0.6 * canal + 1.7 * hem * (0.6 + 0.4 * sin(vPaint.g * 32.0)) + 0.9 * heart + 1.1 * clover;
        } else if (vPaint.r < 1.5) {
          body = 0.20 * (1.0 - s);
          glow = (0.9 + 1.4 * smoothstep(0.75, 1.0, sin(s * 26.0 - uTime * 1.6 + vPaint.g))) * (1.0 - s) * 0.75;
        } else {
          body = 0.22 * (1.0 - s) * (0.6 + 0.4 * noise2(vec2(vPaint.g * 9.0, s * 30.0)));
          glow = 0.65 * (1.0 - s);
        }
        vec3 light = lampUnderWater(vPos, normalize(LENS - vPos));
        vec3 pass = exp(-uFade * max(d - 1.0, 0.0) * 0.75);
        vec3 pale = mix(vec3(0.62, 0.68, 0.72), vTone, 0.55);
        vec3 colour = pale * body * light * 1.15 + vTone * glow * (0.035 + 0.30 * uGlow) * (0.65 + 0.35 * vBeat);
        colour = colour * pass;
        float cover = clamp(body * 0.55, 0.0, 0.6) * exp(-d * 0.02);
        gl_FragColor = vec4(colour, cover);
      }
    `,
    uniforms: uniforms({}),
  }));
  m.frustumCulled = false;
  m.renderOrder = 10;
  return m;
}

// ---------------------------------------------------------------- a string of lights

/** A siphonophore: one animal, fifteen metres of lanterns. It only shows when the great lamp is out. */
function lanterns(): THREE.Points {
  const n = 420;
  const g = new THREE.BufferGeometry();
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) p.set([i / n, (i * 0.618) % 1, 0], i * 3);
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    name: "siphonophore",
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vTone;
      uniform float uScale;
      ${NOISE}
      ${BEAMS}
      uniform float uGlow;
      void main() {
        float s = position.x, t = uTime * 0.05;
        float a = 2.2 + s * 1.9 + t * 0.55 + 0.10 * sin(s * 11.0 + t * 5.0);
        float r = 8.6 + 1.5 * sin(s * 5.0 + t * 2.0);
        vec3 c = vec3(r * cos(a), 2.6 + 1.6 * sin(s * 7.0 + t * 3.0) + 0.5 * sin(s * 17.0 - t * 4.0), -r * sin(a));
        // Bells sit round the stem, threads hang from it.
        float k = position.y * 6.283 * 5.0, thread = step(0.5, fract(position.y * 7.0));
        c += vec3(cos(k), 0.0, sin(k)) * 0.10 * (1.0 - thread) + vec3(0.0, -thread * position.y * (0.5 + 0.5 * sin(s * 40.0)) * 1.1, 0.0);
        vec4 v = viewMatrix * vec4(c, 1.0);
        float d = length(v.xyz);
        float wave = pow(0.5 + 0.5 * sin(s * 44.0 - uTime * 2.1), 3.0);
        vec3 tone = mix(mix(vec3(0.06, 0.45, 1.0), vec3(0.75, 0.22, 1.0), smoothstep(0.2, 0.8, s)), vec3(1.0, 0.42, 0.14), thread * 0.7);
        vTone = tone * (0.35 + 1.6 * wave) * (0.012 + uGlow) * exp(-uFade * d * 0.55);
        gl_PointSize = clamp((thread > 0.5 ? 0.07 : 0.15) * uScale / max(-v.z, 0.1), 1.5, 60.0);
        gl_Position = projectionMatrix * v;
      }
    `,
    fragmentShader: `varying vec3 vTone; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vTone * (exp(-r * r * 9.0) * 1.6 + exp(-r * r * 2.5) * 0.2) * smoothstep(1.0, 0.7, r), 1.0); }`,
    uniforms: uniforms({ uScale: pointScale }),
  }));
  points.frustumCulled = false;
  points.renderOrder = 9;
  return points;
}

export class Life {
  readonly group = new THREE.Group();

  constructor() {
    this.group.add(drifting(5200, false), drifting(2600, true), schools(), jellies(), lanterns());
  }

  /** 0 calm, 1 in panic. */
  set fright(v: number) {
    scare.value = v;
  }

  update(dt: number) {
    swim.value += dt * (1 + scare.value * 2.6);
  }
}
