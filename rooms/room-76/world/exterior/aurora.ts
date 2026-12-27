// Aurora curtains that unfurl while the room is unwrapped. Each curtain is a
// strip in direction space: long along its azimuth, tall towards the zenith.
import * as THREE from 'three';
import { FAR_PLANE, FAR_PLANE_FRAG, HASH } from './glsl';
import type { Shared } from './shared';

interface Ribbon {
  az: number; span: number; el: number; height: number;
  amp: number; freq: number; speed: number; phase: number; tilt: number;
  delay: number; power: number;
  a: [number, number, number]; b: [number, number, number]; c: [number, number, number];
}

const GREEN: [number, number, number] = [0.05, 0.95, 0.38];
const TEAL: [number, number, number] = [0.02, 0.62, 0.72];
const VIOLET: [number, number, number] = [0.46, 0.12, 0.95];
const ROSE: [number, number, number] = [0.85, 0.10, 0.55];
const GOLD: [number, number, number] = [1.0, 0.60, 0.10];

const RIBBONS: Ribbon[] = [
  { az: -105, span: 190, el: 17, height: 30, amp: 6, freq: 8, speed: 0.20, phase: 0.0, tilt: 0.22, delay: 0.00, power: 0.75, a: GREEN, b: TEAL, c: VIOLET },
  { az: -40, span: 150, el: 29, height: 36, amp: 9, freq: 6, speed: 0.16, phase: 2.1, tilt: -0.3, delay: 0.10, power: 0.55, a: GOLD, b: ROSE, c: VIOLET },
  { az: 30, span: 210, el: 44, height: 34, amp: 8, freq: 9, speed: 0.13, phase: 4.0, tilt: 0.4, delay: 0.18, power: 0.66, a: GREEN, b: GREEN, c: TEAL },
  { az: 130, span: 175, el: 24, height: 33, amp: 7, freq: 7, speed: 0.18, phase: 1.2, tilt: -0.2, delay: 0.24, power: 0.60, a: TEAL, b: VIOLET, c: ROSE },
  { az: -170, span: 240, el: 57, height: 34, amp: 11, freq: 5, speed: 0.11, phase: 5.2, tilt: 0.55, delay: 0.30, power: 0.50, a: GREEN, b: GOLD, c: ROSE },
  { az: 60, span: 200, el: 68, height: 30, amp: 10, freq: 7, speed: 0.15, phase: 3.3, tilt: -0.8, delay: 0.38, power: 0.42, a: VIOLET, b: TEAL, c: GREEN },
];

export function createAurora(shared: Shared) {
  const grid = new THREE.PlaneGeometry(1, 1, 240, 10).translate(0.5, 0.5, 0);
  const meshes = RIBBONS.map((r, i) => {
    const rad = THREE.MathUtils.degToRad;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: shared.uTime,
        uNoise: shared.uNoise,
        uUnwrap: shared.uUnwrap,
        uShape: { value: new THREE.Vector4(rad(r.az), rad(r.span), rad(r.el), rad(r.height)) },
        uWave: { value: new THREE.Vector4(rad(r.amp), r.freq, r.speed, r.phase) },
        uMisc: { value: new THREE.Vector4(r.tilt, r.delay, r.power, i * 0.173) },
        uA: { value: new THREE.Vector3(...r.a) },
        uB: { value: new THREE.Vector3(...r.b) },
        uC: { value: new THREE.Vector3(...r.c) },
      },
      vertexShader: /* glsl */ `
        uniform float uTime, uUnwrap;
        uniform vec4 uShape, uWave, uMisc;
        varying vec2 vUv;
        varying float vEl;
        void main() {
          float u = position.x, v = position.y;
          vUv = vec2(u, v);
          float t = uTime * uWave.z;
          float wave = sin(u * uWave.y + t + uWave.w) + 0.45 * sin(u * uWave.y * 2.3 - t * 1.7 + uWave.w * 2.0)
                     + 0.22 * sin(u * uWave.y * 5.1 + t * 2.3);
          float progress = smoothstep(0.0, 1.0, (uUnwrap - uMisc.y) / (1.0 - uMisc.y * 0.9));
          float el = uShape.z + wave * uWave.x + v * uShape.w * (0.35 + 0.65 * progress);
          // the curtains lean towards the zenith but never cross it, where the strips
          // would pinch into a single point; they crown it instead
          const float KNEE = 0.92, ROOM = 0.46;
          if (el > KNEE) el = KNEE + ROOM * (1.0 - exp(-(el - KNEE) / ROOM));
          float a = uShape.x + uShape.y * u + v * uMisc.x + sin(u * uWave.y * 1.6 - t * 1.3) * 0.09 * (0.4 + v);
          vec3 d = vec3(sin(a) * cos(el), sin(el), -cos(a) * cos(el));
          vEl = d.y;
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
          ${FAR_PLANE}
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uTime, uUnwrap;
        uniform vec4 uShape, uMisc;
        uniform vec3 uA, uB, uC;
        varying vec2 vUv;
        varying float vEl;
        ${HASH}
        void main() {
          float u = vUv.x, v = vUv.y;
          float len = uShape.y;
          float progress = smoothstep(0.0, 1.0, (uUnwrap - uMisc.y) / (1.0 - uMisc.y * 0.9));
          if (progress <= 0.001) discard;
          // folds drifting along the curtain and fine vertical rays
          float x = u * len;
          float folds = texture2D(uNoise, vec2(x * 0.19 + uTime * 0.006 + uMisc.w, 0.31)).r;
          float rays = texture2D(uNoise, vec2(x * 0.95 - uTime * 0.011 + uMisc.w, 0.63 + v * 0.03)).g;
          float fine = texture2D(uNoise, vec2(x * 3.6 + uTime * 0.017, 0.11 + v * 0.02)).g;
          float ray = smoothstep(0.25, 0.85, rays) * (0.55 + 0.9 * fine);
          float hemAt = 0.10 + (folds - 0.5) * 0.10;
          float hem = exp(-pow(abs((v - hemAt) / (v < hemAt ? 0.035 : 0.11)), 2.0));
          float veil = smoothstep(hemAt - 0.04, hemAt + 0.06, v) * pow(max(1.0 - v, 0.0), 1.5);
          float inten = (hem * (0.55 + 0.75 * ray) + veil * (0.16 + 1.15 * ray)) * (0.35 + 1.15 * smoothstep(0.2, 0.8, folds));
          float ends = smoothstep(0.0, 0.16, u) * smoothstep(1.0, 0.84, u);
          float reveal = smoothstep(u - 0.14, u, progress * 1.15);
          float edge = reveal * smoothstep(u - 0.02, u - 0.14, progress * 1.15 - 0.14);
          vec3 col = mix(uA, uB, smoothstep(0.14, 0.48, v + (folds - 0.5) * 0.3));
          col = mix(col, uC, smoothstep(0.46, 0.85, v));
          col += vec3(1.0, 0.72, 0.28) * smoothstep(0.62, 0.9, texture2D(uNoise, vec2(x * 0.42 - uTime * 0.02, 0.87)).r) * 0.35 * (1.0 - v);
          // the travelling front of the unfurl glows gold
          col += vec3(1.4, 0.95, 0.35) * (reveal - edge) * (1.0 - progress);
          float horizon = smoothstep(0.02, 0.2, vEl);
          float shimmer = 0.86 + 0.14 * sin(uTime * 2.3 + x * 9.0 + v * 4.0);
          vec3 outc = col * inten * ends * reveal * horizon * uMisc.z * shimmer * min(progress * 1.6, 1.0);
          outc *= 1.0 + (hash12(gl_FragCoord.xy) - 0.5) * 0.08;
          gl_FragColor = vec4(outc, 1.0);
          ${FAR_PLANE_FRAG}
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(grid, mat);
    mesh.name = `aurora${i}`;
    mesh.frustumCulled = false;
    mesh.renderOrder = -35;
    mesh.visible = false;
    return mesh;
  });
  return {
    meshes,
    update(unwrap: number) {
      for (let i = 0; i < meshes.length; i++) meshes[i].visible = unwrap > RIBBONS[i].delay + 0.001;
    },
  };
}
