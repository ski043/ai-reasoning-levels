// The stone viaduct across the valley and the little steam train that crosses
// it with its windows lit.

import * as THREE from "three";
import { Bin, GLSL_FOG, GLSL_SKY, RAIL, rng, type Uniforms } from "./common.ts";
import { PUFF_FRAGMENT, GLSL_POINT_PX, createGlows, trackViewport, type Glow } from "./particles.ts";
import { at, box, cyl, ball } from "./shapes.ts";
import { Builder, KIND, solidMaterial, type RGB } from "./solid.ts";

const SPEED = 10.5;
const LOOP = 520;
const PHASE = 186;
const headX = (t: number) => ((((t * SPEED + PHASE) % LOOP) + LOOP) % LOOP) - 240;
const SCALE = 1.2;
const CHIMNEY = { x: -1.25 * SCALE, y: 3.75 * SCALE };

/** Added into the village's builder: it never moves. */
export function buildViaduct(b: Builder, glows: Glow[]): void {
  const top = RAIL.deck;
  const bottom = -12;
  const shape = new THREE.Shape();
  shape.moveTo(-232, bottom);
  shape.lineTo(232, bottom);
  shape.lineTo(232, top);
  shape.lineTo(-232, top);
  const spring = top - 4.7;
  for (let x = -225; x <= 217; x += 10.4) {
    const hole = new THREE.Path();
    hole.moveTo(x, bottom + 0.2);
    hole.lineTo(x, spring);
    hole.absarc(x + 3.9, spring, 3.9, Math.PI, 0, true);
    hole.lineTo(x + 7.8, bottom + 0.2);
    hole.lineTo(x, bottom + 0.2);
    shape.holes.push(hole);
  }
  const arches = new THREE.ExtrudeGeometry(shape, { depth: 3.4, bevelEnabled: false, curveSegments: 7 });
  b.add(arches, at(0, 0, RAIL.z - 2.4), { color: 0x8c7b6c });
  b.add(box(464, 0.3, 4.0), at(0, top - 0.42, RAIL.z - 0.7), { color: 0x6a5b50 });
  b.add(box(464, 0.42, 0.4), at(0, top + 0.02, RAIL.z + 1.15), { color: 0xdde8f6, kind: KIND.snow });
  b.add(box(464, 0.14, 0.14), at(0, top + 0.55, RAIL.z + 1.15), { color: 0x14181c });
  for (let x = -228; x <= 228; x += 5.2) b.add(box(0.12, 0.55, 0.12), at(x, top + 0.3, RAIL.z + 1.15), { color: 0x14181c });
  for (let x = -225 - 1.3; x <= 228; x += 31.2) {
    b.add(box(0.3, 0.3, 0.3), at(x, top + 0.85, RAIL.z + 1.2), { color: 0x000000, emit: [2.6, 1.3, 0.35] });
    glows.push({ x, y: top + 0.85, z: RAIL.z + 1.5, color: [0.5, 0.25, 0.07], size: 1.8, core: 0 });
  }
}

export type Train = {
  group: THREE.Group;
  steam: THREE.Points;
  update(t: number): void;
};

export function createTrain(u: Uniforms, bin: Bin): Train {
  const b = new Builder();
  const glows: Glow[] = [];
  const iron = { color: 0x1a1d24 };
  const gold = { color: 0xb8892f, emit: [0.12, 0.07, 0.02] as RGB };
  const lit: RGB = [2.3, 1.2, 0.32];
  const snow = { color: 0xdfe9f6, kind: KIND.snow };
  const s = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
    at(x * SCALE, y * SCALE, z * SCALE, rx, ry, rz, SCALE);
  const wheel = (x: number, r: number) => {
    b.add(cyl(r, r, 2.0, 10), s(x, r, 0, Math.PI / 2, 0, 0), { color: 0x0b0c10 });
    b.add(cyl(r * 0.3, r * 0.3, 2.1, 6), s(x, r, 0, Math.PI / 2, 0, 0), { color: 0x7a201a });
  };

  // locomotive, head at x = 0
  b.add(box(7.4, 0.34, 2.1), s(-3.7, 1.15, 0), { color: 0x6e1914 });
  b.add(cyl(0.92, 0.92, 4.5, 14), s(-2.65, 2.22, 0, 0, 0, Math.PI / 2), { color: 0x1d4a38 });
  b.add(cyl(0.96, 0.96, 0.5, 14), s(-0.55, 2.22, 0, 0, 0, Math.PI / 2), iron);
  for (const x of [-1.9, -3.4, -4.7]) b.add(cyl(0.95, 0.95, 0.12, 14), s(x, 2.22, 0, 0, 0, Math.PI / 2), gold);
  b.add(cyl(0.42, 0.26, 1.0, 10), s(-1.25, 3.5, 0), iron);
  b.add(cyl(0.46, 0.46, 0.14, 10), s(-1.25, 4.02, 0), gold);
  b.add(ball(0.46, 10, 8), s(-3.0, 3.1, 0), gold);
  b.add(box(2.3, 2.5, 2.2), s(-6.0, 2.55, 0), { color: 0x7a1b16 });
  b.add(box(2.7, 0.22, 2.45), s(-6.0, 3.9, 0), iron);
  b.add(box(2.6, 0.16, 2.35), s(-6.0, 4.08, 0), snow);
  b.add(new THREE.PlaneGeometry(1.3, 0.85), s(-6.0, 3.1, 1.24), { color: 0, emit: [4.6, 2.1, 0.55] });
  b.add(new THREE.ConeGeometry(0.95, 1.25, 4), s(0.3, 0.75, 0, 0, 0, -Math.PI / 2), iron);
  b.add(ball(0.24, 8, 6), s(0.05, 3.05, 0), { color: 0, emit: [12, 8.5, 3.6] });
  glows.push({ x: 0.4 * SCALE, y: 3.05 * SCALE, z: 1.0, color: [1.1, 0.75, 0.32], size: 4.2, core: 0 });
  wheel(-1.2, 0.55);
  wheel(-3.0, 0.82);
  wheel(-4.8, 0.82);
  wheel(-6.3, 0.55);
  // tender
  b.add(box(3.0, 1.7, 2.1), s(-9.1, 1.95, 0), { color: 0x1d4a38 });
  b.add(box(2.6, 0.4, 1.8), s(-9.1, 2.95, 0), snow);
  b.add(box(3.05, 0.12, 2.15), s(-9.1, 2.6, 0), gold);
  wheel(-8.2, 0.5);
  wheel(-10.0, 0.5);

  for (let k = 0; k < 6; k++) {
    const x = -14.85 - k * 7.7;
    const body = k % 3 === 1 ? 0x1d4a38 : 0x7a1b16;
    b.add(box(7.1, 2.35, 2.3), s(x, 2.2, 0), { color: body });
    b.add(box(7.15, 0.13, 2.34), s(x, 1.75, 0), gold);
    b.add(cyl(1.2, 1.2, 7.25, 12), at(x * SCALE, 3.3 * SCALE, 0, 0, 0, Math.PI / 2, SCALE * 0.42, SCALE, SCALE), iron);
    b.add(box(6.9, 0.14, 1.5), s(x, 3.86, 0), snow);
    for (let w = 0; w < 6; w++) {
      const seed = w * 0.17 + k;
      const dim = (w * 7 + k * 3) % 11 === 0 ? 0.25 : 1;
      const tone: RGB = [lit[0] * dim, lit[1] * dim * (0.9 + 0.2 * (seed % 0.3)), lit[2] * dim];
      b.add(new THREE.PlaneGeometry(0.72, 0.9), s(x - 2.8 + w * 1.12, 2.55, 1.3), { color: 0, emit: tone });
    }
    for (const dx of [-2.6, -1.4, 1.4, 2.6]) wheel(x + dx, 0.42);
    glows.push({ x: x * SCALE, y: 2.4 * SCALE, z: 2.2, color: [0.085, 0.044, 0.012], size: 6.0, core: 0 });
  }

  const geo = bin.add(b.finish([]));
  const mesh = new THREE.Mesh(geo, bin.add(solidMaterial(u)));
  mesh.frustumCulled = false;
  const group = new THREE.Group();
  group.add(mesh, createGlows(u, bin, glows));
  group.position.set(headX(0), RAIL.deck - 0.05, RAIL.z - 0.3);

  // steam: each puff remembers where the chimney was when it left
  const N = 110;
  const rand = rng(19);
  const par = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) par.set([i / N, rand()], i * 2);
  const sgeo = bin.add(new THREE.BufferGeometry());
  sgeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  sgeo.setAttribute("aPar", new THREE.BufferAttribute(par, 2));
  const smat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uViewH: u.uViewH, uMoonDir: u.uMoonDir },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec2 aPar;
        uniform float uTime;
        uniform float uViewH;
        uniform vec3 uMoonDir;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSeed;
        ${GLSL_POINT_PX}
        ${GLSL_SKY}
        ${GLSL_FOG}
        void main(){
          const float LIFE = 5.5;
          float age = fract(uTime/LIFE + aPar.x)*LIFE;
          float born = uTime - age;
          float x = mod(born*${SPEED.toFixed(3)} + ${PHASE.toFixed(1)}, ${LOOP.toFixed(1)}) - 240.0;
          float f = age/LIFE;
          vec3 p = vec3(
            x + ${CHIMNEY.x.toFixed(3)} + age*0.8 + (aPar.y - 0.5)*age*0.9,
            ${(RAIL.deck + CHIMNEY.y).toFixed(3)} + 2.6*(1.0 - exp(-age*0.9)) + age*0.22 + sin(age*3.0 + aPar.y*9.0)*0.25,
            ${(RAIL.z - 0.3).toFixed(3)} + (aPar.y - 0.5)*age*0.8
          );
          vec4 mv = viewMatrix * vec4(p, 1.0);
          vec3 c = mix(vec3(0.62,0.42,0.30), vec3(0.20,0.28,0.45), smoothstep(0.0, 0.16, f));
          vColor = applyFog(c, p);
          vAlpha = smoothstep(0.0, 0.03, f)*pow(1.0 - f, 1.5)*0.78;
          vSeed = aPar.y;
          gl_PointSize = clamp(pointPx(1.3 + age*0.85, -mv.z), 1.0, 300.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: PUFF_FRAGMENT,
    }),
  );
  const steam = new THREE.Points(sgeo, smat);
  steam.frustumCulled = false;
  steam.renderOrder = 2;
  trackViewport(steam, u);

  return {
    group,
    steam,
    update(t: number) {
      group.position.x = headX(t);
    },
  };
}
