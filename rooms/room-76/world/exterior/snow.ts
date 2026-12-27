// Soft snow in three depths. Flakes are placed by the vertex shader inside fixed
// boxes around the suite; only the accumulated fall and wind come from the CPU,
// so gravity can let go without any flake jumping.
import * as THREE from 'three';
import { LOG_F, LOG_FPARS, LOG_V, LOG_VPARS } from './glsl';
import type { Shared } from './shared';
import { mulberry32 } from './util';

export function createSnow(shared: Shared) {
  const fall = { value: 0 };
  const wind = { value: 0 };
  const rnd = mulberry32(1225);
  const layers: { n: number; min: [number, number, number]; size: [number, number, number]; flake: [number, number]; alpha: number }[] = [
    // close about the balcony and windows
    { n: 1100, min: [-8, -1.5, -11], size: [16, 8, 9], flake: [0.010, 0.022], alpha: 0.85 },
    { n: 2600, min: [-16, -10, -24], size: [32, 24, 36], flake: [0.022, 0.048], alpha: 0.72 },
    { n: 5200, min: [-55, -45, -95], size: [110, 75, 135], flake: [0.05, 0.11], alpha: 0.46 },
  ];
  const points = layers.map((l, li) => {
    const pos = new Float32Array(l.n * 3);
    const seed = new Float32Array(l.n * 4);
    for (let i = 0; i < l.n; i++) {
      pos.set([rnd(), rnd(), rnd()], i * 3);
      seed.set([rnd(), rnd(), rnd(), Math.pow(rnd(), 1.6)], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: shared.uTime,
        uUnwrap: shared.uUnwrap,
        uGravity: shared.uGravity,
        uLamps: shared.uLamps,
        uFlash: shared.uFlash,
        uViewport: shared.uViewport,
        uFall: fall,
        uWind: wind,
        uMin: { value: new THREE.Vector3(...l.min) },
        uSize: { value: new THREE.Vector3(...l.size) },
        uFlake: { value: new THREE.Vector2(...l.flake) },
        uAlpha: { value: l.alpha },
      },
      vertexShader: /* glsl */ `
        ${LOG_VPARS}
        attribute vec4 aSeed;
        uniform float uTime, uUnwrap, uGravity, uLamps, uFall, uWind, uAlpha;
        uniform vec3 uMin, uSize, uFlash;
        uniform vec2 uFlake, uViewport;
        varying vec4 vCol;
        varying float vSoft;
        void main() {
          float spd = 0.62 + aSeed.x * 0.75;
          vec3 p = position * uSize;
          p.x += uWind * (0.6 + 0.8 * aSeed.y) + sin(uTime * (0.45 + aSeed.z * 0.7) + aSeed.x * 40.0) * (0.30 + 0.25 * aSeed.y);
          p.y -= uFall * spd;
          p.z += cos(uTime * (0.35 + aSeed.y * 0.6) + aSeed.z * 31.0) * 0.34 + uWind * 0.18 * aSeed.z;
          // weightless: slow eddies instead of falling
          p += uGravity * vec3(sin(uTime * 0.31 + aSeed.y * 23.0), sin(uTime * 0.23 + aSeed.x * 17.0), cos(uTime * 0.27 + aSeed.z * 19.0)) * 1.1;
          p = uMin + mod(p, uSize);
          vec3 rel = (p - uMin) / uSize;
          float edge = smoothstep(0.0, 0.06, min(rel.y, 1.0 - rel.y)) * smoothstep(0.0, 0.04, min(rel.x, 1.0 - rel.x)) * smoothstep(0.0, 0.04, min(rel.z, 1.0 - rel.z));
          // none indoors while the suite is closed; they drift in as it opens
          bool indoors = abs(p.x) < 5.25 && p.z > -4.25 && p.z < 4.25 && p.y > -0.3 && p.y < 3.95;
          float vis = indoors ? smoothstep(0.18, 0.85, uUnwrap) * step(aSeed.z, 0.2 + 0.8 * uUnwrap) : 1.0;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float dist = -mv.z;
          if (vis <= 0.001 || dist < 0.12) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
          gl_Position = projectionMatrix * mv;
          float metres = mix(uFlake.x, uFlake.y, aSeed.w);
          float px = metres * projectionMatrix[1][1] * uViewport.y * 0.5 / dist;
          gl_PointSize = clamp(px * 1.5, 1.5, 26.0);
          // out of focus when right before the eyes
          vSoft = smoothstep(2.4, 0.5, dist);
          float a = uAlpha * vis * edge * clamp(px, 0.35, 1.0) * (1.0 - vSoft * 0.62) * smoothstep(0.12, 0.55, dist);
          vec3 col = vec3(0.46, 0.55, 0.76);
          // warm light from the windows and the fairy lights
          float byWindow = exp(-max(-4.2 - p.z, 0.0) * 0.8) * step(abs(p.x), 5.6) * step(p.z, -4.0) * step(-0.2, p.y) * step(p.y, 3.6);
          col += vec3(0.75, 0.42, 0.17) * byWindow * (0.35 + 0.65 * uLamps);
          col += uFlash * 0.55;
          col *= 0.86 + 0.3 * sin(uTime * 2.0 + aSeed.x * 60.0) * aSeed.y;
          vCol = vec4(col, a);
          ${LOG_V}
        }`,
      fragmentShader: /* glsl */ `
        ${LOG_FPARS}
        varying vec4 vCol;
        varying float vSoft;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0;
          float r = length(q);
          float a = smoothstep(1.0, mix(0.15, 0.55, vSoft), r) * vCol.a;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vCol.rgb, a);
          ${LOG_F}
        }`,
      transparent: true,
      depthWrite: false,
    });
    const p = new THREE.Points(g, mat);
    p.name = `snow${li}`;
    p.frustumCulled = false;
    p.renderOrder = -4;
    return p;
  });
  return {
    points,
    update(dt: number, t: number, gravity: number) {
      const g = THREE.MathUtils.smoothstep(gravity, 0, 0.85);
      fall.value += dt * THREE.MathUtils.lerp(0.62, -0.2, g);
      wind.value += dt * (0.22 + 0.18 * Math.sin(t * 0.11) + 0.08 * Math.sin(t * 0.37)) * (1 - 0.7 * g);
    },
  };
}
