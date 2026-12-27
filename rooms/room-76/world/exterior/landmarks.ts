// The things a guest will look for through the telescope: a sunburst crowned
// tower, the river bridges, a turning Ferris wheel, the cathedral, the great
// tree on the clock square and the tower that counts down in its windows.
import * as THREE from 'three';
import { CATHEDRAL, CITY_YAW, CLOCK, COUNTDOWN, FERRIS, GROUND_Y, riverHalf, riverZ, SUNBURST } from './constants';
import type { LightDot, Tier } from './cityLayout';
import { HASH, HAZE, LOG_F, LOG_FPARS, LOG_V, LOG_VPARS, SKY } from './glsl';
import { PULSE } from './city';
import type { Shared } from './shared';
import { M, stoneMaterial } from './stone';
import { Builder, mulberry32 } from './util';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const compose = (x: number, y: number, z: number, q: THREE.Quaternion = new THREE.Quaternion(), s: THREE.Vector3 = V(1, 1, 1)) =>
  new THREE.Matrix4().compose(V(x, y, z), q, s);
const yawQ = (a: number) => new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), a);

function stoneMesh(b: Builder, mat: THREE.Material, name: string, x: number, z: number, yaw: number) {
  const mesh = new THREE.Mesh(b.build(), mat);
  mesh.name = name;
  mesh.position.set(x, GROUND_Y, z);
  mesh.rotation.y = yaw;
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return mesh;
}

// ------------------------------------------------------------- sunburst tower

const SUN_YAW = Math.atan2(-SUNBURST.x, -SUNBURST.z);

export function sunburstTiers(): Tier[] {
  const t = (y0: number, w: number, h: number, seed: number, accent: number): Tier => ({
    x: SUNBURST.x, z: SUNBURST.z, y0, w, h, d: w, rot: SUN_YAW, seed, style: 1, lit: 0.42,
    accent: [0.9, 0.86, 0.75, accent],
  });
  return [t(0, 32, 96, 11.1, 0.12), t(96, 25, 52, 12.3, 0.3), t(148, 19, SUNBURST.h - 172, 13.7, 0.9)];
}

function sunburstCrown(shared: Shared) {
  const b = new Builder();
  let y = SUNBURST.h - 24;
  let w = 17.5;
  for (let level = 0; level < 6; level++) {
    const r = w / 2;
    for (let f = 0; f < 4; f++) {
      const a = (f * Math.PI) / 2;
      const s = Math.sin(a), c = Math.cos(a);
      const q = yawQ(a);
      // vaulted arch plate with a steel rim
      b.add(new THREE.CircleGeometry(r, 28, 0, Math.PI), compose(s * r, y + 2.6, c * r, q), M.steel);
      b.add(new THREE.TorusGeometry(r, 0.28, 6, 32, Math.PI), compose(s * (r + 0.1), y + 2.6, c * (r + 0.1), q), M.gold);
      // triangular windows fanning out
      const n = 7 - Math.floor(level / 2);
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5) / n) * Math.PI;
        const tri = new THREE.Shape();
        const half = (Math.PI / n) * 0.27;
        tri.moveTo(Math.cos(t - half) * r * 0.42, Math.sin(t - half) * r * 0.42);
        tri.lineTo(Math.cos(t) * r * 0.90, Math.sin(t) * r * 0.90);
        tri.lineTo(Math.cos(t + half) * r * 0.42, Math.sin(t + half) * r * 0.42);
        tri.closePath();
        b.add(new THREE.ShapeGeometry(tri), compose(s * (r + 0.14), y + 2.6, c * (r + 0.14), q), M.glow, 1.3 + i * 0.07);
      }
    }
    b.block(0, y, 0, w - 0.1, 2.6, w - 0.1, M.steel);
    y += 2.6 + r * 0.42;
    b.block(0, y - r * 0.42, 0, w * 0.72, r * 0.42, w * 0.72, M.steel);
    w *= 0.8;
  }
  b.add(new THREE.ConeGeometry(w * 0.6, 14, 4), compose(0, y + 7, 0, yawQ(Math.PI / 4)), M.steel);
  b.add(new THREE.CylinderGeometry(0.1, 0.55, 22, 6), compose(0, y + 24, 0), M.steel);
  b.add(new THREE.SphereGeometry(0.7, 8, 6), compose(0, y + 14, 0), M.glow, 2);
  return stoneMesh(b, stoneMaterial(shared, [SUNBURST.h - 24, SUNBURST.h - 10, SUNBURST.h], 0.75), 'sunburst-crown', SUNBURST.x, SUNBURST.z, SUN_YAW);
}

// ------------------------------------------------------------------- bridges

interface Bridge { x: number; z: number; yaw: number; len: number; grand: boolean }

function bridgeList(): Bridge[] {
  const out: Bridge[] = [{ x: -187, z: riverZ(-187), yaw: Math.atan2(-413, -910), len: 2 * riverHalf(-187) + 34, grand: true }];
  for (const x of [44, 470, -520, 920]) {
    const slope = (riverZ(x + 5) - riverZ(x - 5)) / 10;
    out.push({ x, z: riverZ(x), yaw: -Math.atan(slope), len: 2 * riverHalf(x) * Math.sqrt(1 + slope * slope) + 24, grand: false });
  }
  return out;
}

function bridges(shared: Shared, lights: LightDot[]) {
  const meshes: THREE.Mesh[] = [];
  const mat = stoneMaterial(shared, [0, 8], 0.55);
  for (const br of bridgeList()) {
    const b = new Builder();
    const W = br.grand ? 30 : 15;
    const L = br.len;
    b.box(-W / 2, 6.2, -L / 2, W / 2, 8, L / 2, M.stone);
    b.box(-W / 2, 8, -L / 2, -W / 2 + 0.8, 9.2, L / 2, M.stone);
    b.box(W / 2 - 0.8, 8, -L / 2, W / 2, 9.2, L / 2, M.stone);
    const spans = br.grand ? 3 : 4;
    const span = (L - 16) / spans;
    for (let i = 0; i <= spans; i++) b.box(-W / 2 - 1, 0, -L / 2 + 8 + i * span - 2, W / 2 + 1, 6.4, -L / 2 + 8 + i * span + 2, M.stone);
    for (let i = 0; i < spans; i++) {
      const zc = -L / 2 + 8 + (i + 0.5) * span;
      for (const side of [-1, 1]) {
        const arc = new THREE.TorusGeometry((span - 4) / 2, 0.6, 5, 24, Math.PI);
        b.add(arc, compose(side * (W / 2 - 0.3), 0.3, zc, yawQ(Math.PI / 2), V(1, 5.6 / ((span - 4) / 2), 1)), M.gold);
      }
    }
    if (br.grand) {
      for (const end of [-1, 1])
        for (const side of [-1, 1]) {
          const x = side * (W / 2), z = end * (L / 2 - 8);
          b.block(x, 0, z, 6, 22, 6, M.stone);
          b.block(x, 22, z, 7, 1.2, 7, M.gold);
          b.block(x, 23.2, z, 4, 5, 4, M.stone);
          b.add(new THREE.ConeGeometry(3.2, 7, 4), compose(x, 31.7, z, yawQ(Math.PI / 4)), M.copper);
          b.add(new THREE.SphereGeometry(1.2, 10, 8), compose(x, 35.8, z), M.glow, 3);
        }
    }
    const mesh = stoneMesh(b, mat, 'bridge', br.x, br.z, br.yaw);
    meshes.push(mesh);
    const c = Math.cos(br.yaw), s = Math.sin(br.yaw);
    for (let t = -L / 2; t <= L / 2; t += br.grand ? 6 : 9) {
      for (const side of [-1, 1]) {
        const lx = side * (W / 2 - 0.4);
        const x = br.x + c * lx + s * t, z = br.z - s * lx + c * t;
        lights.push({ x, y: GROUND_Y + 11.5, z, r: 3.2, g: 2.2, b: 0.9, size: 1.3, twinkle: 0.1 });
        // a garland of bulbs along the deck edge, sagging between posts
        lights.push({ x: x + s * 3, y: GROUND_Y + 6.4 - Math.abs(Math.sin(t * 0.5)) * 1.2, z: z + c * 3, r: 2.0, g: 1.3, b: 0.5, size: 0.7, twinkle: 0.3 });
      }
    }
  }
  return meshes;
}

// -------------------------------------------------------------- ferris wheel

function ferrisWheel(shared: Shared) {
  const { x, z, radius: R, hub } = FERRIS;
  const yaw = Math.atan2(-x, -z);
  const group = new THREE.Group();
  group.name = 'ferris-wheel';
  group.position.set(x, GROUND_Y, z);
  group.rotation.y = yaw;
  const mat = stoneMaterial(shared, [0], 0.4);

  const base = new Builder();
  for (const side of [-1, 1]) {
    for (const leg of [-1, 1]) {
      const from = V(leg * R * 0.52, 0, side * 7);
      const to = V(0, hub, side * 3.2);
      const d = to.clone().sub(from);
      const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
      const mid = from.add(to).multiplyScalar(0.5);
      base.add(new THREE.CylinderGeometry(0.9, 1.3, d.length(), 8), compose(mid.x, mid.y, mid.z, q), M.steel);
    }
  }
  base.block(0, 0, 0, R * 1.3, 2.4, 20, M.stone);
  const baseMesh = new THREE.Mesh(base.build(), mat);
  group.add(baseMesh);

  const wheel = new THREE.Group();
  wheel.position.y = hub;
  const w = new Builder();
  for (const side of [-2.4, 2.4]) {
    w.add(new THREE.TorusGeometry(R, 0.42, 5, 120), compose(0, 0, side), M.steel);
    w.add(new THREE.TorusGeometry(R * 0.68, 0.22, 4, 96), compose(0, 0, side), M.steel);
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const q = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), a);
      w.add(new THREE.BoxGeometry(0.22, R, 0.22), compose(-Math.sin(a) * R * 0.5, Math.cos(a) * R * 0.5, side, q), M.steel);
    }
  }
  w.add(new THREE.CylinderGeometry(3, 3, 8, 16), compose(0, 0, 0, new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2)), M.gold);
  wheel.add(new THREE.Mesh(w.build(), mat));
  group.add(wheel);

  // bulbs on spokes and rim: they turn with the wheel and chase through colours
  const pos: number[] = [], info: number[] = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    for (let k = 1; k <= 13; k++) {
      const r = (k / 13) * R;
      pos.push(-Math.sin(a) * r, Math.cos(a) * r, 2.9);
      info.push(i / 32, k / 13, 0);
    }
  }
  for (let i = 0; i < 200; i++) {
    const a = (i / 200) * Math.PI * 2;
    pos.push(-Math.sin(a) * (R + 0.6), Math.cos(a) * (R + 0.6), 2.9);
    info.push(i / 200, 1.08, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
  const bulbMat = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uViewport: shared.uViewport },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      attribute vec3 aInfo;
      uniform float uTime;
      uniform vec2 uViewport;
      varying vec3 vCol;
      vec3 pal(float h) { return clamp(abs(fract(h + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = 1.5 * projectionMatrix[1][1] * uViewport.y * 0.5 / max(-mv.z, 1.0);
        gl_PointSize = clamp(px, 1.6, 10.0);
        float phase = fract(uTime * 0.06);
        float show = floor(uTime / 12.0);
        float hue = mod(show, 3.0) < 0.5 ? aInfo.x + uTime * 0.08
                  : mod(show, 3.0) < 1.5 ? aInfo.y * 0.8 - uTime * 0.15
                  : floor((aInfo.x + phase) * 4.0) * 0.25;
        float chase = 0.55 + 0.45 * sin((aInfo.z > 0.5 ? aInfo.x * 75.0 : aInfo.y * 22.0 + aInfo.x * 50.0) - uTime * 5.0);
        vec3 c = aInfo.z > 0.5 ? vec3(1.0, 0.72, 0.30) : mix(pal(hue), vec3(1.0), 0.12);
        vCol = c * (0.5 + 2.4 * chase) * clamp(px / 1.6, 0.55, 1.0);
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      varying vec3 vCol;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        gl_FragColor = vec4(vCol * exp(-dot(q, q) * 3.0), 1.0);
        ${LOG_F}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const bulbs = new THREE.Points(g, bulbMat);
  bulbs.frustumCulled = false;
  bulbs.renderOrder = -17;
  wheel.add(bulbs);

  // gondolas always hang upright
  const cab = new Builder();
  cab.block(0, -4.6, 0, 3.4, 2.8, 3.0, M.glow, 0.45);
  cab.block(0, -1.9, 0, 3.9, 0.5, 3.4, M.gold);
  cab.block(0, -5.1, 0, 3.6, 0.55, 3.2, M.dark);
  cab.block(0, -1.5, 0, 0.3, 1.5, 0.3, M.dark);
  const COUNT = 24;
  const cabins = new THREE.InstancedMesh(cab.build(), mat, COUNT);
  cabins.frustumCulled = false;
  group.add(cabins);
  const m = new THREE.Matrix4();
  // instanced matrices are applied before modelMatrix, which the stone shader
  // would ignore, so it gets its own small variant
  const cabMat = mat.clone();
  cabMat.uniforms = mat.uniforms;
  cabMat.vertexShader = mat.vertexShader
    .replace('vec4 wp = modelMatrix * vec4(position, 1.0);', 'vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);')
    .replace('vN = mat3(modelMatrix) * normal;', 'vN = mat3(modelMatrix) * mat3(instanceMatrix) * normal;')
    .replace('vL = position;', 'vL = position + instanceMatrix[3].xyz;');
  cabins.material = cabMat;

  for (const o of [baseMesh, wheel.children[0] as THREE.Mesh, cabins]) {
    o.renderOrder = 2;
    o.frustumCulled = false;
  }

  const update = (t: number) => {
    const a = t * 0.045;
    wheel.rotation.z = a;
    for (let i = 0; i < COUNT; i++) {
      const b = (i / COUNT) * Math.PI * 2 + a;
      m.makeTranslation(-Math.sin(b) * R, hub + Math.cos(b) * R, 0);
      cabins.setMatrixAt(i, m);
    }
    cabins.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return { group, update };
}

// ----------------------------------------------------------------- cathedral

function cathedral(shared: Shared) {
  const b = new Builder();
  const yaw = Math.atan2(-CATHEDRAL.x, -CATHEDRAL.z);
  const rnd = mulberry32(5);
  const roof = (cx: number, y: number, cz: number, w: number, h: number, len: number) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(0, h);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2);
    b.add(g, compose(cx, y, cz), M.copper);
  };
  b.block(0, 0, -12, 26, 34, 60, M.stone);
  roof(0, 34, -12, 27, 16, 60);
  b.block(0, 0, -16, 56, 28, 16, M.stone);
  const transept = new THREE.Matrix4().compose(V(0, 28, -16), yawQ(Math.PI / 2), V(1, 1, 1));
  {
    const s = new THREE.Shape();
    s.moveTo(-8.5, 0);
    s.lineTo(8.5, 0);
    s.lineTo(0, 11);
    s.closePath();
    b.add(new THREE.ExtrudeGeometry(s, { depth: 56, bevelEnabled: false }).translate(0, 0, -28), transept, M.copper);
  }
  for (const sx of [-1, 1]) {
    b.block(sx * 14, 0, 19, 12, 62, 12, M.stone);
    b.block(sx * 14, 62, 19, 13.4, 1.4, 13.4, M.gold);
    b.block(sx * 14, 63.4, 19, 10, 14, 10, M.stone);
    for (let f = 0; f < 4; f++) {
      const a = (f * Math.PI) / 2;
      b.add(new THREE.PlaneGeometry(2.6, 9), compose(sx * 14 + Math.sin(a) * 5.05, 70, 19 + Math.cos(a) * 5.05, yawQ(a)), M.glow, 0.5 + f);
    }
    b.add(new THREE.ConeGeometry(6.6, 38, 8), compose(sx * 14, 96.4, 19, yawQ(Math.PI / 8)), M.copper);
    b.add(new THREE.SphereGeometry(0.9, 8, 6), compose(sx * 14, 116, 19), M.glow, 4);
    for (const cx of [-1, 1])
      for (const cz of [-1, 1]) b.add(new THREE.ConeGeometry(1.1, 11, 4), compose(sx * 14 + cx * 5.6, 69, 19 + cz * 5.6), M.stone);
    for (let y = 8; y < 56; y += 16) b.add(new THREE.PlaneGeometry(2.4, 10), compose(sx * 14, y + 5, 25.05), M.window, rnd() + 0.2);
  }
  for (let i = 0; i < 6; i++) {
    const z = 4 - i * 8.6;
    if (Math.abs(z + 16) < 9) continue;
    for (const sx of [-1, 1]) {
      b.add(new THREE.PlaneGeometry(3.2, 16), compose(sx * 13.05, 16, z, yawQ((sx * Math.PI) / 2)), M.glow, 0.4 + (i % 3) * 0.2);
      b.block(sx * 15.4, 0, z + 4.3, 3.0, 27, 1.6, M.stone);
      b.add(new THREE.ConeGeometry(1.2, 6, 4), compose(sx * 15.4, 30, z + 4.3), M.stone);
    }
  }
  b.block(0, 0, 19.5, 16, 38, 3, M.stone);
  roof(0, 38, 19.5, 16, 9, 3);
  b.add(new THREE.PlaneGeometry(5, 11), compose(0, 6.5, 21.05), M.glow, 1.4);
  b.add(new THREE.TorusGeometry(6.4, 0.55, 8, 48), compose(0, 26.5, 21.1), M.gold);
  const stone = stoneMesh(b, stoneMaterial(shared, [0, 63.4], 0.62), 'cathedral', CATHEDRAL.x, CATHEDRAL.z, yaw);

  const rose = new THREE.Mesh(
    new THREE.CircleGeometry(6.2, 64),
    new THREE.ShaderMaterial({
      uniforms: { uFlash: shared.uFlash, uTime: shared.uTime },
      vertexShader: /* glsl */ `
        ${LOG_VPARS}
        varying vec2 vUv; varying vec3 vW;
        void main() {
          vUv = uv * 2.0 - 1.0;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vW = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
          ${LOG_V}
        }`,
      fragmentShader: /* glsl */ `
        ${LOG_FPARS}
        uniform float uTime;
        varying vec2 vUv; varying vec3 vW;
        ${SKY}
        ${HAZE}
        ${HASH}
        void main() {
          float r = length(vUv), a = atan(vUv.y, vUv.x);
          float petals = step(0.12, abs(sin(a * 8.0))) * step(0.09, abs(r - 0.34)) * step(0.07, abs(r - 0.68)) * step(r, 0.94);
          float h = hash12(floor(vec2(a * 8.0 / 3.14159, r * 3.0)));
          vec3 c = h < 0.3 ? vec3(0.9, 0.08, 0.06) : h < 0.55 ? vec3(0.08, 0.2, 1.0) : h < 0.75 ? vec3(1.0, 0.6, 0.08) : vec3(0.5, 0.08, 0.8);
          vec3 col = mix(vec3(0.02, 0.015, 0.012), c * 1.9, petals);
          col += vec3(1.0, 0.75, 0.3) * exp(-r * r * 60.0) * 2.0;
          col = applyHaze(col, vW);
          gl_FragColor = vec4(col, 1.0);
          ${LOG_F}
        }`,
    }),
  );
  rose.position.set(0, 26.5, 21.3);
  rose.renderOrder = 2;
  stone.add(rose);
  return stone;
}

// ------------------------------------------------------------- the great tree

function greatTree(shared: Shared, lights: LightDot[]) {
  const b = new Builder();
  const rnd = mulberry32(88);
  const x = CLOCK.x - 27, z = CLOCK.z + 34;
  b.add(new THREE.CylinderGeometry(1.2, 1.5, 5, 8), compose(0, 2.5, 0), M.dark);
  for (let i = 0; i < 7; i++) {
    const r = 10.5 * (1 - i / 8.2);
    b.add(new THREE.ConeGeometry(r, 8.2, 14, 1, true).toNonIndexed(), compose(0, 7 + i * 4.2, 0, yawQ(i * 0.7)), M.pine);
  }
  const mesh = stoneMesh(b, stoneMaterial(shared, [0], 0.3), 'great-tree', x, z, 0);
  const palette: [number, number, number][] = [[1, 0.12, 0.08], [1, 0.7, 0.22], [0.2, 0.55, 1], [1, 0.95, 0.85], [0.25, 1, 0.4], [1, 0.7, 0.22]];
  const H = 36;
  for (let i = 0; i < 620; i++) {
    const t = i / 620;
    const y = 4 + t * (H - 5);
    const a = i * 0.317 * Math.PI + rnd() * 0.3;
    const r = 10.9 * (1 - t) * (0.86 + 0.14 * (1 - ((t * 7.5) % 1))) + 0.3;
    const c = i % 23 < 3 ? ([1, 0.75, 0.3] as const) : palette[Math.floor(rnd() * palette.length)];
    lights.push({ x: x + Math.cos(a) * r, y: GROUND_Y + y, z: z + Math.sin(a) * r, r: c[0] * 2.6, g: c[1] * 2.6, b: c[2] * 2.6, size: 0.75, twinkle: 0.6 });
  }
  lights.push({ x, y: GROUND_Y + H + 1.5, z, r: 8, g: 6, b: 2.2, size: 3.4, twinkle: 0.15 });
  return mesh;
}

// ------------------------------------------------------------ countdown tower

const GLYPHS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
};
const DIGIT_COLS = 23;

/** Seven rows of window bits for the given text, centred on 23 columns. */
function writeRows(rows: number[], text: string) {
  rows.fill(0);
  const width = text.length * 6 - 1;
  const off = Math.floor((DIGIT_COLS - width) / 2);
  for (let c = 0; c < text.length; c++) {
    const g = GLYPHS[text[c]];
    if (!g) continue;
    for (let r = 0; r < 7; r++)
      for (let k = 0; k < 5; k++) if (g[r][k] === '1') rows[r] += 2 ** (off + c * 6 + k);
  }
}

function countdownTower(shared: Shared, lights: LightDot[], year: number) {
  const { x, z, w, d, h } = COUNTDOWN;
  const yaw = Math.atan2(-x, -z);
  const rows = [0, 0, 0, 0, 0, 0, 0];
  const uniforms = {
    uRows: { value: rows },
    uMode: { value: 0 },
    uTime: shared.uTime,
    uFlash: shared.uFlash,
  };
  const b = new Builder();
  b.block(0, 0, 0, w, h - 4, d, M.stone);
  for (const sx of [-1, 1]) {
    b.block(sx * (w / 2 + 5), 0, 0, 10, h - 44, d - 4, M.stone);
    b.block(sx * (w / 2 + 12), 0, 0, 6, h - 84, d - 8, M.stone);
  }
  b.block(0, h - 4, 0, w - 6, 4, d - 4, M.stone);
  const facade = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      varying vec3 vW, vL, vN;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vL = position;
        vN = normal;
        gl_Position = projectionMatrix * viewMatrix * wp;
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      // one bit per window column: whole numbers, because exp2() is not exact on the GPU
      uniform highp int uRows[7];
      uniform float uMode, uTime;
      varying vec3 vW, vL, vN;
      ${HASH}
      ${SKY}
      ${HAZE}
      ${PULSE}
      void main() {
        const float H = ${h.toFixed(1)};
        vec3 col;
        if (vN.y > 0.5) col = vec3(0.050, 0.066, 0.110);
        else {
          bool front = vN.z > 0.5;
          float u = abs(vN.x) > 0.5 ? vL.z : vL.x;
          float cw = ${(w / 25).toFixed(4)}, fh = 3.5;
          float cx = (u + ${(w / 2).toFixed(1)}) / cw;
          float cy = (H - 7.0 - vL.y) / fh; // rows counted downwards from the crown
          float dx = max(fwidth(cx), 1e-4), dy = max(fwidth(cy), 1e-4);
          vec2 cell = vec2(floor(cx), floor(cy));
          float cov = pulse(cx, 0.14, 0.72, dx) * pulse(cy, 0.14, 0.70, dy) * step(0.0, cy);
          float h1 = hash12(cell + vec2(u > 0.0 ? 3.0 : 9.0, vN.x * 7.0));
          vec3 warm = mix(vec3(1.0, 0.48, 0.15), vec3(1.0, 0.72, 0.38), fract(h1 * 9.0));
          vec3 win = vec3(0.008, 0.012, 0.024) + warm * step(h1, 0.26) * (0.3 + 0.9 * fract(h1 * 31.0));
          if (front && abs(vL.x) < ${(w / 2).toFixed(1)}) {
            float c = cell.x - 1.0;
            float r = cell.y - 1.0;
            bool band = r >= -1.0 && r <= 7.0;
            if (uMode > 0.5 && band) {
              float on = 0.0;
              if (c >= 0.0 && c < 23.0 && r >= 0.0 && r < 7.0) on = float((uRows[int(r)] >> int(c)) & 1);
              vec3 lit = vec3(1.0, 0.70, 0.24) * 3.4;
              if (uMode > 1.5) {
                float k = fract(c * 0.043 - uTime * 0.6);
                lit = mix(vec3(1.0, 0.68, 0.22), vec3(1.0, 0.92, 0.72), smoothstep(0.7, 1.0, k)) * (3.2 + 1.6 * step(0.86, hash12(cell + floor(uTime * 8.0))));
              }
              win = mix(vec3(0.004, 0.006, 0.014), lit, on);
              cov = mix(cov, pulse(cx, 0.05, 0.90, dx) * pulse(cy, 0.05, 0.90, dy), on);
            }
          }
          vec3 stone = vec3(0.150, 0.125, 0.100) * (vec3(0.09, 0.11, 0.18) + vec3(0.6, 0.28, 0.09) * exp(-max(vL.y, 0.0) / 16.0));
          stone += vec3(1.0, 0.64, 0.24) * 0.11 * (exp(-max(H - 4.0 - vL.y, 0.0) / 4.5) * step(vL.y, H - 4.0) + step(H - 4.0, vL.y) * 1.6);
          stone *= 0.85 + 0.5 * pulse(cx, -0.07, 0.14, dx);
          col = mix(stone, win, clamp(cov, 0.0, 1.0));
        }
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
  });
  const slab = stoneMesh(b, facade, 'countdown-tower', x, z, yaw);

  // a stepped Art Deco summit: three setbacks, gilded coping, ribs and a mast
  const crown = new Builder();
  const steps: [number, number, number, number][] = [
    [w - 14, d - 4, 0, 7], [w - 30, d - 7, 7, 7], [w - 44, d - 10, 14, 6],
  ];
  for (const [sw, sd, y, sh] of steps) {
    crown.block(0, h + y, 0, sw, sh, sd, M.stone);
    crown.block(0, h + y + sh, 0, sw + 1.2, 0.9, sd + 1.2, M.gold);
    for (let u = -sw / 2 + 1.5; u <= sw / 2 - 1.4; u += 3.2) {
      for (const f of [-1, 1]) crown.add(new THREE.PlaneGeometry(1.1, sh - 2), compose(u, h + y + sh / 2, f * (sd / 2 + 0.06), yawQ(f > 0 ? 0 : Math.PI)), M.glow, 0.3 + (u % 3) * 0.1);
    }
  }
  for (const sx of [-1, 1]) {
    crown.block(sx * (w / 2 - 2), h - 30, d / 2 + 0.4, 1.6, 36, 1.2, M.gold);
    crown.add(new THREE.ConeGeometry(1.4, 7, 4), compose(sx * (w / 2 - 2), h + 9.5, d / 2 + 0.4, yawQ(Math.PI / 4)), M.gold);
  }
  crown.add(new THREE.CylinderGeometry(2.4, 4.2, 9, 8), compose(0, h + 25, 0), M.copper);
  crown.add(new THREE.SphereGeometry(2.2, 16, 12), compose(0, h + 31, 0), M.glow, 3);
  crown.add(new THREE.CylinderGeometry(0.15, 0.5, 18, 6), compose(0, h + 41, 0), M.gold);
  const crownMesh = stoneMesh(crown, stoneMaterial(shared, [h, h + 8, h + 15], 0.9), 'countdown-crown', x, z, yaw);
  lights.push({ x, y: GROUND_Y + h + 51, z, r: 5, g: 0.4, b: 0.2, size: 1.6, twinkle: 0.6 });

  let shown = '';
  const update = (story: number) => {
    let text = '';
    let mode = 0;
    if (story >= -10 && story < 0) {
      text = String(Math.min(10, Math.ceil(-story - 1e-4)));
      mode = 1;
    } else if (story >= 0 && story < 100) {
      text = String(year);
      mode = story < 12 ? 2 : 1;
    }
    if (text !== shown) {
      shown = text;
      writeRows(rows, text);
    }
    uniforms.uMode.value = mode;
  };
  return { meshes: [slab, crownMesh], update };
}

export function createLandmarks(shared: Shared, lights: LightDot[], year: number) {
  const ferris = ferrisWheel(shared);
  const countdown = countdownTower(shared, lights, year);
  const objects: THREE.Object3D[] = [
    sunburstCrown(shared),
    ...bridges(shared, lights),
    ferris.group,
    cathedral(shared),
    greatTree(shared, lights),
    ...countdown.meshes,
  ];
  return {
    objects,
    update(t: number, story: number) {
      ferris.update(t);
      countdown.update(story);
    },
  };
}

export { CITY_YAW };
