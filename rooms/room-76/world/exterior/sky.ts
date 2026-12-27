// Sky dome, stars and moon. All of them are centred on the camera and pinned to
// the far plane, so they never clip and never show parallax.
import * as THREE from 'three';
import { dirFromAzEl, MOON_DIR, MOON_RADIUS } from './constants';
import { CLOUDS, f, FAR_PLANE, FAR_PLANE_FRAG, HASH, SKY } from './glsl';
import type { Shared } from './shared';
import { mulberry32 } from './util';

const MW_A = dirFromAzEl(-38, 6);
const MW_N = new THREE.Vector3().crossVectors(MW_A, dirFromAzEl(95, 66)).normalize();
const MW_B = new THREE.Vector3().crossVectors(MW_N, MW_A).normalize();
const vec = (v: THREE.Vector3) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`;

function createDome(shared: Shared) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uNoise: shared.uNoise,
      uTime: shared.uTime,
      uUnwrap: shared.uUnwrap,
      uFlash: shared.uFlash,
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        ${FAR_PLANE}
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uUnwrap;
      uniform vec3 uFlash;
      varying vec3 vDir;
      ${HASH}
      ${SKY}
      ${CLOUDS}
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = skyGradient(d);

        // milky way: a faint river of light with dark dust lanes
        float lat = dot(d, ${vec(MW_N)});
        float lon = atan(dot(d, ${vec(MW_B)}), dot(d, ${vec(MW_A)}));
        if (abs(lat) < 0.45 && d.y > 0.0) {
          vec2 muv = vec2(lon * 0.62, lat * 1.7);
          float n1 = texture2D(uNoise, muv).r;
          float n2 = texture2D(uNoise, muv * 3.3 + n1 * 0.35).g;
          float grain = texture2D(uNoise, muv * 17.0).b;
          float wid = 0.10 + 0.07 * n1;
          float band = exp(-lat * lat / (wid * wid));
          float dust = smoothstep(0.46, 0.72, n2) * exp(-pow(abs((lat + 0.025 * sin(lon * 4.0)) / 0.055), 2.0));
          float dens = band * (0.18 + 1.5 * n1 * n2 + 0.55 * pow(grain, 3.0)) * (1.0 - 0.8 * dust);
          vec3 tint = mix(vec3(0.010, 0.016, 0.038), vec3(0.034, 0.024, 0.030), smoothstep(0.35, 0.8, n1));
          col += tint * dens * smoothstep(0.05, 0.4, d.y) * (1.0 + uUnwrap * 1.6);
        }

        // the sky itself wakes up during the surprise
        if (uUnwrap > 0.001) {
          float up = smoothstep(0.02, 0.5, d.y);
          vec2 auv = d.xz / (d.y + 0.35) * 0.19 + vec2(uTime * 0.004, 0.0);
          float an = texture2D(uNoise, auv).g;
          vec3 ac = mix(vec3(0.002, 0.030, 0.020), vec3(0.020, 0.004, 0.040), texture2D(uNoise, auv * 0.7 + 0.4).r);
          col += ac * up * (0.4 + an * 1.2) * uUnwrap;
        }

        // thin drifting cloud, lit by the city from below and the moon beyond
        float c = cloudCover(d, uTime);
        if (c > 0.001) {
          float m = max(dot(d, MOON_DIR), 0.0);
          vec3 cc = mix(vec3(0.020, 0.036, 0.080), vec3(0.100, 0.055, 0.075), exp(-max(d.y, 0.0) * 9.0));
          cc += vec3(0.20, 0.23, 0.32) * pow(m, 34.0) + vec3(0.04, 0.05, 0.08) * pow(m, 5.0);
          cc += uFlash * 0.09 * exp(-d.y * 2.0);
          col = mix(col, cc, c * 0.78);
        }

        col += uFlash * 0.016 * exp(-max(d.y, 0.0) * 4.0);
        // below the horizon the haze carries on, a touch darker
        col *= mix(1.0, 0.75, smoothstep(0.0, -0.25, d.y));
        col *= 1.0 + (hash12(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.045;
        gl_FragColor = vec4(col, 1.0);
        ${FAR_PLANE_FRAG}
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  return mesh;
}

function createStars(shared: Shared) {
  const rnd = mulberry32(2027);
  const N = 9000;
  const pos = new Float32Array(N * 3);
  const data = new Float32Array(N * 4);
  const v = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const inBand = i > 6200;
    if (inBand) {
      const lon = rnd() * Math.PI * 2;
      const g = Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(rnd() * Math.PI * 2);
      const lat = g * 0.09;
      v.copy(MW_A).multiplyScalar(Math.cos(lon)).addScaledVector(MW_B, Math.sin(lon)).multiplyScalar(Math.cos(lat)).addScaledVector(MW_N, Math.sin(lat));
    } else {
      const y = rnd() * 1.02 - 0.02;
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      v.set(Math.cos(a) * r, y, Math.sin(a) * r);
    }
    v.normalize();
    pos.set([v.x, v.y, v.z], i * 3);
    // power law brightness: a handful of jewels, thousands of dust grains
    const m = Math.pow(rnd(), inBand ? 16 : 9);
    const size = inBand ? 1.2 + m * 1.6 : 1.35 + m * 4.2;
    const bright = inBand ? 0.07 + m * 0.6 : 0.12 + m * 2.6 + rnd() * 0.12;
    data.set([size, rnd(), rnd(), bright], i * 4);
  }
  // a dozen named beacons, placed where the windows look
  const jewels: [number, number, number, number][] = [
    [-9, 9.5, 3.2, 0.8], [6, 12, 2.6, 0.2], [-30, 17, 3.6, 0.15], [41, 19, 2.8, 0.75],
    [14, 27, 3.0, 0.4], [-52, 33, 3.4, 0.9], [68, 29, 2.4, 0.1], [-16, 44, 3.0, 0.55],
    [120, 38, 3.1, 0.3], [-115, 27, 2.9, 0.7], [178, 52, 3.3, 0.2], [24, 61, 2.7, 0.6],
  ];
  jewels.forEach((j, i) => {
    const d = dirFromAzEl(j[0], j[1]);
    pos.set([d.x, d.y, d.z], i * 3);
    data.set([5.5 + j[2], j[3], rnd(), j[2]], i * 4);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aStar', new THREE.BufferAttribute(data, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uNoise: shared.uNoise, uTime: shared.uTime, uUnwrap: shared.uUnwrap, uViewport: shared.uViewport },
    vertexShader: /* glsl */ `
      attribute vec4 aStar;
      uniform float uTime, uUnwrap;
      uniform vec2 uViewport;
      varying vec3 vCol;
      varying float vSpike;
      ${CLOUDS}
      void main() {
        vec3 d = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
        ${FAR_PLANE}
        float ph = aStar.z * 61.7;
        float tw = 0.80 + 0.20 * sin(uTime * (1.4 + aStar.z * 3.1) + ph) * sin(uTime * 0.73 + ph * 1.7)
                 + 0.14 * sin(uTime * (7.0 + aStar.z * 5.0) + ph * 3.0) * (1.0 - smoothstep(0.05, 0.4, d.y));
        float ext = smoothstep(0.02, 0.24, d.y);
        float cov = 1.0 - 0.85 * cloudCover(d, uTime);
        float wake = 1.0 + uUnwrap * 1.7;
        vec3 tint = mix(vec3(0.62, 0.74, 1.0), vec3(1.0, 0.84, 0.62), aStar.y);
        vCol = tint * aStar.w * tw * ext * cov * wake;
        float px = aStar.x * clamp(uViewport.y / 900.0, 0.8, 2.0) * (1.0 + uUnwrap * 0.3);
        vSpike = smoothstep(4.0, 7.5, aStar.x);
        gl_PointSize = max(px * (1.0 + vSpike * 1.6), 1.4);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      varying float vSpike;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(q, q);
        float k = 1.0 + vSpike * 1.6;
        float core = exp(-r2 * 3.6 * k * k);
        vec2 a = abs(q);
        float spikes = (exp(-a.y * 22.0) * max(1.0 - a.x, 0.0) + exp(-a.x * 22.0) * max(1.0 - a.y, 0.0)) * vSpike * 0.55;
        float glow = exp(-r2 * 7.0) * 0.12 * vSpike;
        gl_FragColor = vec4(vCol * (core + spikes * spikes + spikes * 0.35 + glow), 1.0);
        ${FAR_PLANE_FRAG}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(g, mat);
  points.name = 'stars';
  points.frustumCulled = false;
  points.renderOrder = -40;
  return points;
}

function createMoon(shared: Shared, moon: THREE.Texture) {
  const HALO = 6;
  const right = new THREE.Vector3().crossVectors(MOON_DIR, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, MOON_DIR).normalize();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMoon: { value: moon }, uNoise: shared.uNoise, uTime: shared.uTime },
    vertexShader: /* glsl */ `
      varying vec2 vQ;
      varying vec3 vDir;
      void main() {
        vQ = position.xy * ${f(HALO)};
        vec3 d = ${vec(MOON_DIR)} + (${vec(right)} * position.x + ${vec(up)} * position.y) * ${f(Math.tan(MOON_RADIUS) * HALO)};
        vDir = d;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
        ${FAR_PLANE}
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMoon;
      uniform float uTime;
      varying vec2 vQ;
      varying vec3 vDir;
      ${CLOUDS}
      void main() {
        float r = length(vQ);
        float fw = fwidth(r) * 1.2;
        float disc = 1.0 - smoothstep(1.0 - fw, 1.0 + fw, r);
        vec3 d = normalize(vDir);
        float cl = cloudCover(d, uTime);
        float e = max(r - 1.0, 0.0);
        vec3 halo = (vec3(0.060, 0.082, 0.140) * exp(-e * 3.4) + vec3(0.016, 0.024, 0.048) * exp(-e * 0.85))
                  * (1.0 - smoothstep(${f(HALO - 1.5)}, ${f(HALO)}, r)) * (1.0 + cl * 1.8);
        vec3 tex = texture2D(uMoon, vQ * 0.5 + 0.5).rgb;
        vec3 face = tex * vec3(1.20, 1.17, 1.10) * (1.0 - cl * 0.5);
        // the night side is transparent to the sky, so there is no dark rim; coverage
        // follows the smooth sphere so that dark craters never turn see-through
        vec3 sn = vec3(vQ, sqrt(max(1.0 - r * r, 0.0)));
        float day = smoothstep(-0.02, 0.24, dot(sn, normalize(vec3(-0.52, 0.22, 0.80))));
        float cover = disc * day * (1.0 - cl * 0.35);
        gl_FragColor = vec4(face * disc + halo * (1.0 - cover), cover);
        ${FAR_PLANE_FRAG}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.name = 'moon';
  mesh.frustumCulled = false;
  mesh.renderOrder = -39;
  return mesh;
}

export function createSky(shared: Shared, moon: THREE.Texture) {
  return [createDome(shared), createStars(shared), createMoon(shared, moon)];
}
