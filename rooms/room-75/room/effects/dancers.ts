/**
 * What the room remembers: the clockmaker and Elsa, mid-waltz, drawn in gold
 * dust. Only visible while time stands still.
 */
import * as THREE from "three";
import type { BuildContext } from "../context";
import { sky } from "../exterior/shared";
import { mulberry32 } from "../util/random";

export const DANCE_AT = new THREE.Vector3(-0.35, 0, -2.2);

type V = [number, number, number];

export interface Dancers {
  appear(): void;
  dissolve(): void;
}

function cloud() {
  const rand = mulberry32(1931);
  const points: number[] = [];
  const data: number[] = []; // seed, size, tone

  const push = (x: number, y: number, z: number, size = 1, tone = 0.5) => {
    points.push(x, y, z);
    data.push(rand(), size, tone);
  };

  /** Points on the skin of a tapered limb. */
  const limb = (a: V, b: V, ra: number, rb: number, n: number, tone = 0.5) => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const axis = vb.clone().sub(va);
    const u = new THREE.Vector3(1, 0, 0);
    if (Math.abs(axis.clone().normalize().dot(u)) > 0.9) u.set(0, 0, 1);
    u.cross(axis).normalize();
    const v = axis.clone().normalize().cross(u);
    for (let i = 0; i < n; i++) {
      const t = rand();
      const ang = rand() * Math.PI * 2;
      const r = (ra + (rb - ra) * t) * (rand() < 0.86 ? 1 : Math.sqrt(rand()));
      const p = va.clone().addScaledVector(axis, t).addScaledVector(u, Math.cos(ang) * r).addScaledVector(v, Math.sin(ang) * r);
      push(p.x, p.y, p.z, 1, tone);
    }
  };
  const ball = (c: V, r: number, n: number, tone = 0.6, squash = 1) => {
    for (let i = 0; i < n; i++) {
      const z = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - z * z);
      push(c[0] + Math.cos(a) * s * r, c[1] + z * r * squash, c[2] + Math.sin(a) * s * r, 1, tone);
    }
  };

  // Anton, leading.
  ball([-0.2, 1.68, 0.0], 0.1, 320, 0.55, 1.15);
  ball([-0.21, 1.745, 0.0], 0.096, 140, 0.25, 0.7); // hair
  limb([-0.2, 1.58, 0], [-0.2, 1.5, 0], 0.045, 0.05, 40);
  limb([-0.2, 1.49, -0.2], [-0.2, 1.49, 0.2], 0.07, 0.07, 160); // shoulders
  limb([-0.21, 1.5, 0], [-0.19, 1.06, 0], 0.17, 0.12, 620, 0.35);
  limb([-0.19, 1.08, 0], [-0.2, 0.96, 0], 0.125, 0.14, 130, 0.35);
  // coat tails swinging out with the turn
  for (let i = 0; i < 320; i++) {
    const t = rand();
    const w = rand() - 0.5;
    push(-0.27 - t * t * 0.26, 1.04 - t * 0.5, w * (0.22 + t * 0.18), 0.9, 0.3);
  }
  limb([-0.21, 0.98, -0.1], [-0.31, 0.55, -0.13], 0.082, 0.062, 210, 0.3);
  limb([-0.31, 0.55, -0.13], [-0.42, 0.08, -0.14], 0.06, 0.044, 170, 0.3);
  limb([-0.42, 0.05, -0.14], [-0.3, 0.035, -0.14], 0.042, 0.032, 60, 0.2);
  limb([-0.18, 0.98, 0.1], [0.02, 0.57, 0.11], 0.082, 0.062, 210, 0.3);
  limb([0.02, 0.57, 0.11], [-0.02, 0.09, 0.12], 0.06, 0.044, 170, 0.3);
  limb([-0.02, 0.05, 0.12], [0.11, 0.035, 0.12], 0.042, 0.032, 60, 0.2);
  // his right arm around her back
  limb([-0.19, 1.47, 0.2], [0.02, 1.24, 0.31], 0.064, 0.048, 150, 0.45);
  limb([0.02, 1.24, 0.31], [0.29, 1.23, 0.1], 0.046, 0.03, 140, 0.45);
  ball([0.31, 1.23, 0.08], 0.035, 50, 0.85);
  // his left arm raised, holding her hand
  limb([-0.19, 1.47, -0.2], [-0.19, 1.3, -0.44], 0.064, 0.048, 150, 0.45);
  limb([-0.19, 1.3, -0.44], [0.0, 1.52, -0.46], 0.046, 0.03, 140, 0.45);
  ball([0.02, 1.54, -0.455], 0.038, 90, 0.95);

  // Elsa, turning.
  ball([0.22, 1.58, 0.03], 0.095, 320, 0.75, 1.15);
  ball([0.3, 1.62, 0.03], 0.075, 200, 0.4); // the bun
  ball([0.25, 1.64, 0.02], 0.09, 150, 0.4, 0.75);
  limb([0.22, 1.5, 0.02], [0.2, 1.43, 0.01], 0.036, 0.042, 30, 0.75);
  limb([0.2, 1.42, -0.14], [0.2, 1.42, 0.14], 0.05, 0.05, 110, 0.75);
  limb([0.2, 1.42, 0], [0.17, 1.07, 0], 0.125, 0.085, 420, 0.7);
  limb([0.2, 1.4, -0.13], [0.13, 1.28, -0.34], 0.042, 0.032, 100, 0.75);
  limb([0.13, 1.28, -0.34], [0.03, 1.5, -0.45], 0.03, 0.022, 100, 0.8);
  limb([0.2, 1.4, 0.13], [0.07, 1.32, 0.3], 0.042, 0.032, 100, 0.75);
  limb([0.07, 1.32, 0.3], [-0.13, 1.49, 0.19], 0.03, 0.022, 100, 0.8);

  // Her gown, flaring with the spin and lifted on the trailing side.
  for (let i = 0; i < 5200; i++) {
    const h = Math.pow(rand(), 0.72); // 0 at the waist, 1 at the hem
    const a = rand() * Math.PI * 2;
    const fold = Math.sin(a * 9 + h * 7) * 0.045 * h + Math.sin(a * 4 - h * 5) * 0.035 * h;
    const swirl = a + h * h * 0.9;
    const trail = Math.max(0, Math.cos(a - 0.3));
    const radius = 0.09 + Math.pow(h, 0.82) * (0.46 + trail * 0.28) + fold;
    const y = 1.07 - h * (1.04 - trail * trail * 0.24 * h);
    push(0.17 + Math.cos(swirl) * radius * 1.02, y, Math.sin(swirl) * radius, h > 0.93 ? 1.3 : 0.85, h > 0.93 ? 0.95 : 0.55 + fold * 3);
  }

  // Ribbons of where they have just been.
  for (let ribbon = 0; ribbon < 5; ribbon++) {
    const radius = 0.72 + ribbon * 0.13;
    const phase = ribbon * 1.9;
    const height = ribbon < 3 ? 0.04 + ribbon * 0.1 : 0.75 + ribbon * 0.2;
    for (let i = 0; i < 420; i++) {
      const t = Math.pow(rand(), 1.6);
      const a = phase + t * 3.4;
      const spread = 0.015 + t * 0.07;
      push(
        Math.cos(a) * radius + (rand() - 0.5) * spread,
        height + Math.sin(t * 3 + ribbon) * 0.08 + (rand() - 0.5) * spread,
        Math.sin(a) * radius + (rand() - 0.5) * spread,
        0.75 * (1 - t * 0.6),
        0.6,
      );
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute("aData", new THREE.Float32BufferAttribute(data, 3));
  return g;
}

export function buildDancers(ctx: BuildContext): Dancers {
  const appear = { value: 0 };
  const dissolve = { value: 0 };
  const real = { value: 0 };
  const points = new THREE.Points(
    cloud(),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uAppear: appear, uDissolve: dissolve, uReal: real, uScale: sky.scale },
      vertexShader: /* glsl */ `
        attribute vec3 aData;
        uniform float uAppear, uDissolve, uReal, uScale;
        varying vec3 vColor;
        void main() {
          vec3 p = position;
          float s = aData.x;
          p += vec3(sin(uReal * 1.7 + s * 40.0), sin(uReal * 1.3 + s * 71.0), cos(uReal * 1.5 + s * 53.0)) * 0.004;
          // they gather from the floor upward, out of a loose drift of dust
          float arrive = smoothstep(0.0, 1.0, uAppear * 2.2 - p.y * 0.45 - s * 0.55);
          vec3 loose = vec3(sin(s * 91.0), fract(s * 17.0) * 0.8 - 0.2, cos(s * 57.0)) * 0.7;
          p += loose * (1.0 - arrive);
          // and leave as sparks rising
          float go = smoothstep(0.0, 1.0, uDissolve * 1.8 - s * 0.8);
          float a = go * (2.0 + s * 3.0);
          p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz * (1.0 + go * 0.6);
          p.y += go * (0.6 + s * 2.4);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float twinkle = step(0.965, fract(s * 13.0 + uReal * 0.23)) * 1.8;
          vec3 gold = mix(vec3(0.85, 0.42, 0.1), vec3(1.0, 0.86, 0.55), aData.z);
          vColor = gold * (0.42 + twinkle) * arrive * (1.0 - go);
          float px = (0.011 + 0.006 * fract(s * 7.0)) * aData.y * uScale / -mv.z;
          vColor *= min(1.0, px / 1.5);
          gl_PointSize = clamp(px, 1.5, 14.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(vColor * smoothstep(0.5, 0.05, d), 1.0);
        }`,
    }),
  );
  points.position.copy(DANCE_AT);
  points.rotation.y = 0.45;
  points.visible = false;
  points.frustumCulled = false;
  points.renderOrder = 6;
  ctx.scene.add(points);

  const light = new THREE.PointLight(0xffc46a, 0, 6, 1.7);
  light.position.copy(DANCE_AT).add(new THREE.Vector3(0, 1.2, 0.3));
  ctx.scene.add(light);

  let target = 0;
  let going = false;
  ctx.updaters.push(({ dt, rt }) => {
    real.value = rt;
    if (target && appear.value < 1) appear.value = Math.min(1, appear.value + dt / 3.2);
    if (going) {
      dissolve.value = Math.min(1, dissolve.value + dt / 2.6);
      if (dissolve.value >= 1) {
        going = false;
        points.visible = false;
        appear.value = 0;
      }
    }
    light.intensity = appear.value * (1 - dissolve.value) * 2.6;
  });

  return {
    appear() {
      target = 1;
      going = false;
      appear.value = 0;
      dissolve.value = 0;
      points.visible = true;
    },
    dissolve() {
      if (!points.visible) return;
      target = 0;
      going = true;
    },
  };
}
