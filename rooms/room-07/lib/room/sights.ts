import * as THREE from "three";
import { BEAMS, NOISE, WATER } from "./glsl.ts";
import { fbm, indexed, noise, paint, seaMaterial, seabed } from "./land.ts";
import type { Assets } from "./load.ts";
import { build, lathe, merge, pipe, type Point } from "./shapes.ts";
import { clamp, dice, polar, uniforms } from "./shared.ts";

type RGB = [number, number, number];
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const tone = (g: THREE.BufferGeometry, c: RGB, a = 0) => paint(indexed(g), () => [c[0], c[1], c[2], a]);
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: RGB, a = 0, turn = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (turn) g.rotateY(turn);
  g.translate(x, y, z);
  return tone(g, c, a);
};

// ---------------------------------------------------------------- the wreck

const LONG = 22;
const DEEP = 8.4;
const WIDE = 4.1;

function hullPoint(s: number, v: number, side: number): THREE.Vector3 {
  // s: -1 stern .. 1 bow, v: 0 keel .. 1 rail
  const end = s > 0 ? (1 - s ** 2.3) ** 0.85 : (1 - (-s) ** 4) ** 0.8;
  const full = s > 0 ? 3.4 - 2.3 * s ** 1.5 : 3.4 - 1.9 * (-s) ** 3;
  const half = WIDE * end * (1 - (1 - v) ** full) + 0.03;
  const sheer = 1.5 * Math.abs(s) ** 2.4;
  return v3(s * LONG + (s > 0.7 ? (s - 0.7) * 7 * v : 0) - (s < -0.8 ? (-s - 0.8) * 6 * v : 0), v * (DEEP + sheer), side * half);
}

function wreck(assets: Assets): THREE.Group {
  const rust: RGB = [0.36, 0.17, 0.09];
  const black: RGB = [0.13, 0.11, 0.10];
  const pale: RGB = [0.42, 0.38, 0.31];
  const plates: THREE.BufferGeometry[] = [];
  const solid: THREE.BufferGeometry[] = [];
  const nu = 74;
  const nv = 16;
  for (const side of [-1, 1]) {
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        const p = hullPoint((i / nu) * 1.996 - 0.998, j / nv, side);
        // Plates sag between the frames.
        p.z += side * 0.05 * Math.sin((i / nu) * 74 * Math.PI) * Math.sin((j / nv) * 9);
        position.push(p.x, p.y, p.z);
        uv.push(p.x * 0.45, p.y * 0.45 + (side > 0 ? 50 : 0));
      }
    const w = nv + 1;
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const a = i * w + j;
        if (side > 0) index.push(a, a + w, a + w + 1, a, a + w + 1, a + 1);
        else index.push(a, a + w + 1, a + w, a, a + 1, a + w + 1);
      }
    plates.push(paint(build(position, null, uv, index), (x, y) => {
      const boot = y < 3.2 ? 1 : 0;
      const wound = Math.exp(-(((x - 5) / 4.2) ** 2 + ((y - 4) / 2.6) ** 2)) + 0.75 * Math.exp(-(((x + 11) / 3) ** 2 + ((y - 6) / 2) ** 2));
      const c = boot ? rust : black;
      return [c[0], c[1], c[2], clamp(0.62 + wound * 0.75, 0, 1.25)];
    }));
  }
  // Frames that show where the plating has gone.
  for (let i = -17; i <= 17; i++) {
    const s = i / 18;
    const ring = [-1, 1].map((side) => Array.from({ length: 12 }, (_, j) => { const p = hullPoint(s, j / 11, side); p.z -= side * 0.14; return p; }));
    for (const r of ring) solid.push(tone(pipe(r, 0.075, 5), rust));
  }
  const deckY = (s: number) => DEEP * 0.86 + 1.5 * Math.abs(s) ** 2.4;
  {
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= 60; i++) {
      const s = (i / 60) * 1.94 - 0.97;
      const p = hullPoint(s, 0.86, 1);
      for (const k of [-1, -0.33, 0.33, 1]) {
        position.push(p.x, deckY(s) + (fbm(p.x * 0.4, k) - 0.5) * 0.25, p.z * k);
        uv.push(p.x * 0.45, p.z * k * 0.45 + 20);
      }
    }
    for (let i = 0; i < 60; i++) for (let k = 0; k < 3; k++) { const a = i * 4 + k; index.push(a, a + 1, a + 5, a, a + 5, a + 4); }
    plates.push(paint(build(position, null, uv, index), (x) => [0.24, 0.17, 0.12, 0.6 + 0.6 * Math.exp(-(((x - 5) / 4) ** 2))]));
  }
  const top = deckY(0);
  // Bridge, funnel, hatches.
  solid.push(box(6.2, 2.5, 5.6, 2.4, top + 1.2, 0, pale), box(4.4, 2.3, 4.6, 2.9, top + 3.55, 0, pale), box(5.4, 0.16, 7.6, 2.9, top + 2.45, 0, rust), box(5.0, 0.18, 5.4, 2.9, top + 4.75, 0, rust), box(1.4, 1.1, 7.8, 4.3, top + 2.95, 0, rust));
  for (let i = -2; i <= 2; i++) {
    solid.push(box(0.12, 0.8, 0.62, 5.12, top + 3.75, i * 0.86, [0.01, 0.01, 0.012]));
    for (const side of [-1, 1]) solid.push(box(0.6, 0.6, 0.08, 2.4 + i * 1.1, top + 1.35, side * 2.79, [0.012, 0.012, 0.014]));
  }
  const funnel = lathe([[1.15, 0], [1.12, 0.5], [1.02, 0.6], [1.0, 5.2], [1.1, 5.3], [1.1, 5.55], [0.96, 5.6], [0.92, 4.8], [0.9, 2]], 28, 0.5);
  funnel.rotateZ(0.16);
  funnel.translate(-3.6, top + 0.8, 0.1);
  solid.push(paint(funnel, (_x, y) => (y > top + 4.2 && y < top + 5.3 ? [0.5, 0.42, 0.30, 0] : [0.34, 0.12, 0.07, 0])));
  for (const [x, z] of [[-1.6, 1.7], [-1.6, -1.7], [-5.8, 1.9], [-5.8, -1.9]]) {
    const cowl = pipe([v3(x, top, z), v3(x, top + 1.5, z), v3(x + 0.12, top + 1.95, z), v3(x + 0.6, top + 2.15, z)], (t) => 0.24 + 0.2 * t ** 3, 12);
    solid.push(tone(cowl, rust));
  }
  for (const x of [9.5, 14, -9.5, -14]) solid.push(box(3.2, 0.75, 3.4, x, deckY(x / LONG) + 0.3, 0, rust), box(2.8, 0.1, 3.0, x, deckY(x / LONG) + 0.7, 0, [0.03, 0.025, 0.02]));
  // Masts with their gear hanging.
  const mast = (x: number, h: number, lean: number) => {
    const y = deckY(x / LONG);
    const tip = v3(x + lean, y + h, 0.2);
    const parts = [pipe([v3(x, y - 1, 0), v3(x + lean * 0.4, y + h * 0.5, 0.05), tip], (t) => 0.26 - 0.13 * t, 10)];
    const at = (t: number) => v3(x + lean * t, y + h * t, 0.1 * t);
    parts.push(pipe([at(0.66).add(v3(0, 0, -1.8)), at(0.66), at(0.67).add(v3(0, 0, 1.8))], 0.09, 6));
    for (const [dx, dy, dz] of [[5.2, 0.56, 1.4], [4.8, 0.42, -1.6], [-4.8, 0.36, 1.0]] as const) parts.push(pipe([at(0.10), at(0.10).add(v3(dx * 0.5, h * dy * 0.5, dz * 0.5)), at(0.10).add(v3(dx, h * dy, dz))], 0.085, 6));
    for (const [dx, dz] of [[4.6, 3.3], [4.6, -3.3], [-4.6, 3.3], [-4.6, -3.3], [9, 0]] as const) {
      const foot = v3(x + dx, deckY((x + dx) / LONG) + 0.8, dz * 0.9);
      const line = [0, 0.25, 0.5, 0.75, 1].map((t) => { const p = at(0.94).lerp(foot, t); p.y -= Math.sin(t * Math.PI) * 0.5; return p; });
      parts.push(pipe(line, 0.028, 4));
    }
    for (const p of parts) solid.push(tone(p, [0.26, 0.15, 0.09]));
  };
  mast(11.8, 12.5, -0.9);
  mast(-11.8, 10.5, 0.7);
  // Rails, davits, and one boat that never got away.
  for (const side of [-1, 1]) {
    for (const h of [0.5, 1.0]) {
      const line = Array.from({ length: 40 }, (_, i) => { const p = hullPoint((i / 39) * 1.9 - 0.95, 1, side); p.y += h - 0.05 + (noise(i * 0.7, h * 9 + side) - 0.5) * 0.2; return p; });
      solid.push(tone(pipe(line, 0.035, 5), rust));
    }
    for (let i = 0; i < 40; i++) {
      const p = hullPoint((i / 39) * 1.9 - 0.95, 1, side);
      if (noise(i * 3.3, side * 7) < 0.25) continue;
      solid.push(tone(pipe([p, p.clone().add(v3(0, 1.0, 0))], 0.03, 4), rust));
    }
    for (const x of [-7.5, -4.9]) solid.push(tone(pipe([v3(x, top, side * 3.5), v3(x, top + 2.1, side * 3.6), v3(x, top + 2.7, side * 4.0), v3(x, top + 2.6, side * 4.7)], 0.075, 7), rust));
  }
  const boat: THREE.BufferGeometry = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  boat.scale(2.0, 0.75, 0.68);
  boat.rotateX(0.35);
  boat.rotateZ(-0.22);
  boat.translate(-6.1, top + 1.5, 4.7);
  solid.push(tone(boat, pale));
  // Portholes along the side.
  for (const side of [-1, 1])
    for (let i = -13; i <= 14; i++) {
      const s = i / 17;
      const p = hullPoint(s, 0.72, side);
      const ring = new THREE.TorusGeometry(0.21, 0.045, 6, 16);
      ring.translate(p.x, p.y, p.z + side * 0.03);
      solid.push(tone(ring, [0.3, 0.27, 0.16]));
      const dark = new THREE.CircleGeometry(0.2, 16);
      if (side < 0) dark.rotateY(Math.PI);
      dark.translate(p.x, p.y, p.z + side * 0.05);
      solid.push(tone(dark, [0.004, 0.004, 0.005]));
    }
  const group = new THREE.Group();
  const map = assets.texture("tex/rock_c");
  const detail = assets.texture("tex/rock_n");
  group.add(new THREE.Mesh(merge(plates), seaMaterial({ map, detail, wrap: 0.5, bump: 1.3, colour: [4.2, 3.9, 3.7], silt: 0.55, crust: 0.8, holes: 0.47, double: true, shine: 0.1, lift: 2.2, glow: [0.02, 0.2, 0.16] })));
  group.add(new THREE.Mesh(merge(solid), seaMaterial({ map, detail, wrap: 0.9, bump: 1.2, colour: [4.2, 3.9, 3.7], silt: 0.6, crust: 0.8, shine: 0.1, lift: 2.2, glow: [0.02, 0.2, 0.16] })));

  // Rust runs down and hardens into icicles.
  const drip = tone(lathe([[0.0, -1], [0.03, -0.92], [0.05, -0.6], [0.085, -0.2], [0.10, 0]], 6, 2), [0.42, 0.17, 0.06]);
  const roll = dice(12);
  const drips = new THREE.InstancedMesh(drip, seaMaterial({ map, detail, wrap: 1.2, colour: [4, 3.6, 3.4], crust: 0.4 }), 260);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 260; i++) {
    const side = roll() < 0.5 ? -1 : 1;
    const p = hullPoint(roll() * 1.9 - 0.95, roll() < 0.6 ? 0.985 : 0.5 + 0.4 * roll(), side);
    const s = 0.4 + 1.5 * roll() ** 2;
    m.compose(p.add(v3(0, 0, side * 0.05)), new THREE.Quaternion(), v3(0.8 + s * 0.4, s, 0.8 + s * 0.4));
    drips.setMatrixAt(i, m);
  }
  group.add(drips);
  const at = polar(37, 61);
  group.position.set(at.x, seabed(at.x, at.z) - 1.2, at.z);
  group.rotation.set(0.24, 0.40, 0.07, "YXZ");
  for (const c of group.children) c.frustumCulled = false;
  return group;
}

// ---------------------------------------------------------------- black smokers

function vents(assets: Assets): THREE.Group {
  const group = new THREE.Group();
  const roll = dice(31);
  const stacks: THREE.BufferGeometry[] = [];
  const mouths: THREE.Vector3[] = [];
  for (const [b, r, h, w] of [[3, 24, 8.6, 0.95], [8.5, 22.5, 6.2, 0.75], [11, 26, 10.2, 1.05], [-2.5, 27, 5.4, 0.7], [14, 23, 4.2, 0.6]] as const) {
    const at = polar(r, b);
    const y0 = seabed(at.x, at.z) - 0.4;
    const outline: Point[] = [];
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      outline.push([w * (1.9 * (1 - t) ** 3 + 0.55 + 0.35 * noise(t * 9 + b, 4) - 0.16 * t), h * t]);
    }
    outline.push([w * 0.3, h * 1.01], [w * 0.22, h * 0.93]);
    const g = lathe(outline, 26, 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const f = 0.72 + 0.65 * fbm(x * 1.4 + b * 3, y * 0.9, z * 1.4);
      p.setXYZ(i, x * f + Math.sin(y * 0.5 + b) * 0.22, y, z * f + Math.cos(y * 0.43 + b) * 0.2);
    }
    g.computeVertexNormals();
    paint(g, (_x, y) => [1, 0.94, 0.86, clamp(y / h)]);
    g.translate(at.x, y0, at.z);
    stacks.push(g);
    mouths.push(v3(at.x + Math.sin(h * 0.5 + b) * 0.22, y0 + h, at.z + Math.cos(h * 0.43 + b) * 0.2));
  }
  const mesh = new THREE.Mesh(merge(stacks), seaMaterial({ map: assets.texture("tex/rock_c"), detail: assets.texture("tex/rock_n"), wrap: 0.55, colour: [1.5, 1.35, 1.25], silt: 0.35, crust: 0.6, bump: 1.6, lift: 0.6, define: "HOT" }));
  mesh.frustumCulled = false;
  group.add(mesh);

  const n = 170;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const from = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const m = mouths[i % mouths.length];
    from.set([m.x, m.y - 0.1, m.z, roll()], i * 4);
  }
  g.setAttribute("from", new THREE.InstancedBufferAttribute(from, 4));
  g.instanceCount = n;
  const smoke = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: "smoke",
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec4 from;
      varying vec2 vUv;
      varying vec3 vPos;
      varying float vAge;
      varying float vSeed;
      uniform float uTime;
      void main() {
        vSeed = from.w;
        float age = fract(from.w * 7.31 + uTime * (0.030 + 0.012 * fract(from.w * 91.0)));
        vAge = age;
        vec3 p = from.xyz;
        p.y += 13.0 * pow(age, 0.82);
        p.x += sin(age * 5.0 + uTime * 0.21 + from.w * 5.0) * age * 1.3 + age * age * 3.0;
        p.z += cos(age * 4.0 + uTime * 0.17 + from.w * 9.0) * age * 1.2;
        float size = 0.28 + 2.6 * pow(age, 0.8);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float a = from.w * 40.0 + uTime * 0.12;
        vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy;
        vUv = position.xy;
        vPos = p + (right * q.x + up * q.y) * size;
        gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vPos;
      varying float vAge;
      varying float vSeed;
      ${NOISE}
      ${BEAMS}
      ${WATER}
      void main() {
        float r = length(vUv);
        float body = fbm2(vUv * 1.7 + vSeed * 60.0 + vec2(0.0, uTime * 0.05));
        float a = smoothstep(1.0, 0.15, r + (body - 0.5) * 1.1) * smoothstep(0.0, 0.05, vAge) * pow(1.0 - vAge, 1.3) * 0.55;
        if (a < 0.004) discard;
        vec3 n = normalize(vec3(vUv, 0.6));
        vec3 c = vec3(0.34, 0.33, 0.31) * (lampUnderWater(vPos, normalize(LENS - vPos)) * (0.5 + 0.5 * n.y + 0.4 * body) + uDusk * 2.0);
        c += carried(vec3(1.0, 0.24, 0.04) * exp(-vAge * 15.0) * 0.8 * (0.3 + body), vPos);
        gl_FragColor = vec4(throughWater(c, vPos) * a, a);
      }
    `,
    uniforms: uniforms({}),
  }));
  smoke.frustumCulled = false;
  smoke.renderOrder = 8;
  group.add(smoke);
  return group;
}

// ---------------------------------------------------------------- the hotel, far off

const round = (cx: number, cy: number, rx: number, ry: number, from = 0, to = 1, n = 28): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (from + (to - from) * (i / n)) * Math.PI * 2;
    return [cx + rx * Math.sin(a), cy + ry * Math.cos(a)];
  });
const LETTERS: Record<string, [number, number][][]> = {
  H: [[[0, 0], [0, 1]], [[0.62, 0], [0.62, 1]], [[0, 0.5], [0.62, 0.5]]],
  O: [round(0.31, 0.5, 0.34, 0.5)],
  T: [[[-0.02, 1], [0.64, 1]], [[0.31, 1], [0.31, 0]]],
  E: [[[0.6, 0], [0.02, 0], [0.02, 1], [0.6, 1]], [[0.02, 0.5], [0.48, 0.5]]],
  L: [[[0.04, 1], [0.04, 0], [0.6, 0]]],
};
/** What a wall of the hotel is part of. */
const TOWER = 0;
const GANGWAY = 1;
const BOARD = 2;
const CABIN = 3;
/** The sign: where its last letter stands, how tall a letter is, and how far apart they are. High enough to be read over the railing. */
const SIGN = { foot: 8.3, tall: 2.25, step: 2.85 };
const SIGN_TOP = SIGN.foot + 4 * SIGN.step + SIGN.tall;

function hotel(): THREE.Group {
  const group = new THREE.Group();
  const walls: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  /** `hub` is what the windows are arranged around: middle x and z, radius, height of the rim. */
  const wall = (g: THREE.BufferGeometry, part: number, hub: [number, number, number, number] = [0, 0, 1, 0]) => {
    tone(g, [1, 1, 1], part);
    const { count } = g.attributes.position;
    g.setAttribute("hub", new THREE.BufferAttribute(new Float32Array(Array.from({ length: count }, () => hub).flat()), 4));
    walls.push(g);
  };
  const turned = (outline: Point[], x: number, z: number, segments: number) => lathe(outline, segments, 0.4).translate(x, 0, z);
  // A grand hotel of its time, stepped like a wedding cake, with a palm court under glass on top.
  wall(turned([[11, -3], [11, 0.4], [10.2, 0.6], [10.2, 6.6], [10.6, 6.8], [10.6, 7.3], [8, 7.4], [8, 14.4], [8.4, 14.6], [8.4, 15.1], [5.8, 15.2], [5.8, 21.2], [6.2, 21.4], [6.2, 21.9], [4.2, 22]], 0, 0, 96), TOWER);
  const dome: Point[] = [];
  for (let i = 0; i <= 14; i++) dome.push([4.1 * Math.cos((i / 14) * 1.5), 22 + 4.6 * Math.sin((i / 14) * 1.5)]);
  wall(turned(dome, 0, 0, 64), TOWER);
  // The other rooms. Each belongs to somebody else, and none is like its neighbour.
  const cabins: [number, number][] = [];
  for (const s of [-1, 1])
    for (let i = 0; i < 6; i++) {
      const a = s * (0.55 + i * 0.36);
      const r = 17 + i * 5.2;
      const x = Math.sin(a) * r;
      const z = 6 - Math.cos(a) * 3 + i * 2.2;
      const w = 3.7 - i * 0.28;
      const y = 0.9 + 0.8 * Math.sin(i * 2.1 + s);
      const outline: Point[] = [[w * 1.04, -5], [w * 1.04, y - 0.8], [w * 1.12, y - 0.5], [w * 1.12, y]];
      for (let k = 0; k <= 14; k++) outline.push([w * Math.cos((k / 14) * 1.56), y + w * 1.05 * Math.sin((k / 14) * 1.56)]);
      wall(turned(outline, x, z, 48), CABIN, [x, z, w, y]);
      const [px, pz] = i === 0 ? [s * 9, 1] : cabins[cabins.length - 1];
      cabins.push([x, z]);
      wall(pipe([0, 0.33, 0.66, 1].map((t) => v3(px + (x - px) * t, 0.2 + y * 0.3, pz + (z - pz) * t)), 1.0, 20), GANGWAY);
    }
  wall(new THREE.BoxGeometry(3.8, SIGN_TOP - SIGN.foot + 2.4, 0.5).translate(0, (SIGN_TOP + SIGN.foot) / 2, 10.9), BOARD);
  const neon = (points: THREE.Vector3[], r: number, c: RGB, sides = 8) => glow.push(tone(pipe(points, r, sides), c));
  // The sign faces the lighthouse.
  [..."HOTEL"].forEach((ch, i) => {
    for (const stroke of LETTERS[ch]) neon(stroke.map(([x, y]) => v3((x - 0.31) * SIGN.tall * 1.12, SIGN.foot + (4 - i) * SIGN.step + y * SIGN.tall, 11.45)), 0.13, [1, 0.075, 0.05], 10);
  });
  const [low, high] = [SIGN.foot - 0.9, SIGN_TOP + 0.9];
  neon([v3(-1.7, high, 11.25), v3(-1.7, low, 11.25), v3(1.7, low, 11.25), v3(1.7, high, 11.25), v3(-1.7, high, 11.25)], 0.06, [0.16, 0.62, 0.74]);
  for (const [r, y] of [[10.7, 7.05], [8.5, 14.85], [6.3, 21.65]]) neon(Array.from({ length: 97 }, (_, i) => v3(r * Math.cos((i / 96) * 6.2832), y, r * Math.sin((i / 96) * 6.2832))), 0.07, [0.62, 0.36, 0.14]);
  neon([v3(0, 26.6, 0), v3(0, 33, 0)], 0.07, [0.3, 0.42, 0.46]);

  const material = (neon: boolean) => new THREE.ShaderMaterial({
    name: "hotel",
    defines: neon ? { NEON: "" } : {},
    vertexShader: /* glsl */ `
      attribute vec4 paint;
      varying vec3 vPos; varying vec3 vNor; varying vec2 vUv; varying vec4 vPaint; varying vec3 vOwn; varying vec3 vFace;
      #ifndef NEON
        attribute vec4 hub;
        varying vec4 vHub;
      #endif
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        vPos = p.xyz; vOwn = position; vFace = normal; vNor = mat3(modelMatrix) * normal; vUv = uv; vPaint = paint;
        #ifndef NEON
          vHub = hub;
        #endif
        gl_Position = projectionMatrix * viewMatrix * p;
      }
    `,
    fragmentShader: neon ? /* glsl */ `
      varying vec3 vPos; varying vec3 vNor; varying vec4 vPaint; varying vec3 vOwn;
      ${NOISE}
      ${BEAMS}
      ${WATER}
      void main() {
        vec3 v = cameraPosition - vPos;
        float t = length(v), core = pow(abs(dot(normalize(vNor), v / t)), 3.0);
        float buzz = 0.9 + 0.1 * sin(uTime * 23.0 + vPos.y) * step(0.93, noise2(vec2(uTime * 1.7, floor((vOwn.y - ${(SIGN.foot - 0.3).toFixed(2)}) / ${SIGN.step.toFixed(2)}))));
        // Glowing gas: coloured at the edge of the tube, nearly white in the middle.
        vec3 c = vPaint.rgb * 3.4 + vec3(1.0, 0.80, 0.70) * max(vPaint.r, vPaint.b) * core * 1.1;
        gl_FragColor = vec4(c * buzz * exp(-t * vec3(0.0165, 0.0170, 0.0185)), 1.0);
      }
    ` : /* glsl */ `
      varying vec3 vPos; varying vec3 vNor; varying vec2 vUv; varying vec4 vPaint; varying vec3 vOwn; varying vec3 vFace; varying vec4 vHub;
      ${NOISE}
      ${BEAMS}
      ${WATER}
      const float TURN = 6.2831853;

      /** A tall window with a round head, in a cell of 0..1. */
      float pane(vec2 f, float head) {
        float body = length(vec2((f.x - 0.5) / 0.29, max(f.y - head, 0.0) / (0.90 - head)));
        float p = smoothstep(1.05, 0.95, body) * smoothstep(0.12, 0.16, f.y);
        return p * (1.0 - 0.8 * smoothstep(0.034, 0.016, abs(f.x - 0.5))) * (1.0 - 0.8 * smoothstep(0.030, 0.014, abs(f.y - head)));
      }
      /** Light of the room behind it. Now and then somebody walks past, or goes to bed. */
      float lodger(vec2 cell, vec2 f) {
        float who = hash12(cell + 3.0);
        float lit = step(0.27, who) * (0.55 + 0.6 * hash12(cell + 9.0));
        lit *= mix(1.0, step(0.35, noise2(vec2(uTime * 0.05 + who * 90.0, cell.x))), step(0.72, who));
        float x = f.x - 0.5 - 0.5 * sin(uTime * 0.23 * (0.5 + who) + who * 40.0);
        float body = smoothstep(0.085, 0.06, abs(x)) * step(f.y, 0.50) + smoothstep(0.062, 0.045, length(vec2(x, (f.y - 0.56) * 0.9)));
        return lit * (1.0 - 0.78 * min(body, 1.0) * step(0.6, hash12(cell + 21.0)));
      }

      void main() {
        vec3 n = normalize(vNor), glow = vec3(0.0), stone = vec3(0.34, 0.33, 0.29);
        float t = length(vPos - cameraPosition), y = vOwn.y;
        // Lights carry further than the shapes they stand on.
        vec3 pass = exp(-t * vec3(0.0165, 0.0170, 0.0185));
        vec2 rel = vOwn.xz - vHub.xy;
        float around = atan(rel.y, rel.x) / TURN + 0.5;
        if (vPaint.a < 0.5 && y > 22.02) {
          // The palm court.
          float v = (y - 22.0) / 4.6, u = around * 9.0, id = floor(u);
          vec2 p = vec2((fract(u) - 0.5) * 2.6, (v - 0.34 - 0.24 * hash11(id + 2.0)) * 4.6);
          p.x += 0.35 * (hash11(id + 7.0) - 0.5);
          float a = atan(p.y, p.x), reach = 1.25 * (0.35 + 0.65 * pow(abs(cos(a * 3.5 + id)), 0.7)) * (0.86 + 0.14 * sin(a * 40.0));
          float palm = smoothstep(0.08, -0.05, length(p * vec2(1.0, 1.25) + vec2(0.0, 0.22 * p.x * p.x)) - reach);
          palm = max(palm, smoothstep(0.10, 0.05, abs(p.x + 0.12 * sin(p.y * 1.7))) * step(p.y, 0.0));
          palm = max(palm, smoothstep(-0.06, 0.06, fbm2(vec2(around * 70.0, y * 2.6)) - 0.30 - v * 1.25));
          float rib = max(smoothstep(0.055, 0.030, abs(fract(around * 18.0 + 0.5) - 0.5)), max(smoothstep(0.022, 0.012, abs(v - 0.36)), smoothstep(0.022, 0.012, abs(v - 0.68))));
          vec3 light = mix(vec3(1.0, 0.62, 0.27), vec3(0.80, 0.84, 0.50), 0.35 + 0.3 * v) * (0.95 - 0.45 * v);
          glow = mix(light, vec3(0.03, 0.075, 0.03), palm * 0.93) * (1.0 - rib) * 0.75;
          stone *= 0.4;
        } else if (vPaint.a < 0.5) {
          // Three storeys to each step, and windows only where there is a wall.
          vec3 z = y > 15.15 ? vec3(15.2, 21.2, 22.0) : y > 7.35 ? vec3(7.4, 14.4, 32.0) : vec3(0.6, 6.6, 42.0);
          float upright = step(abs(vFace.y), 0.5) * step(z.x, y) * step(y, z.y);
          vec2 grid = vec2(around * z.z, (y - z.x) / (z.y - z.x) * 3.0), f = fract(grid), cell = floor(grid) + z.xx;
          vec3 warm = mix(vec3(1.0, 0.44, 0.12), vec3(1.0, 0.68, 0.34), hash12(cell + 5.0));
          float light = pane(f, grid.y > 2.0 ? 0.62 : 0.70) * lodger(cell, f) * upright;
          glow = warm * light * (0.8 + 0.5 * f.y) * 1.15;
          // Pilasters, sills, and lamps at the foot of every step that wash the wall above them.
          float pilaster = smoothstep(0.36, 0.44, abs(f.x - 0.5)), sill = smoothstep(0.07, 0.03, f.y);
          stone *= 0.72 + 0.4 * pilaster + 0.3 * sill;
          float wash = exp(-(y - z.x) * 0.42) * (0.35 + 0.65 * pilaster) * upright + 0.05;
          glow += vec3(0.95, 0.50, 0.19) * wash * 0.24;
        } else if (vPaint.a < 1.5) {
          // Gangways with portholes on both sides.
          float side = min(abs(vUv.y - 1.45), abs(vUv.y - 4.83));
          float d = length(vec2((fract(vUv.x * 0.6) - 0.5) / 0.6, side));
          glow = vec3(1.0, 0.60, 0.26) * smoothstep(0.36, 0.30, d) * 0.9;
        } else if (vPaint.a < 2.5) {
          // The board behind the sign catches its light.
          stone = vec3(0.05, 0.09, 0.09);
          float red = 0.0;
          for (int i = 0; i < 5; i++) { vec2 d = (vOwn.xy - vec2(0.0, ${(SIGN.foot + SIGN.tall / 2).toFixed(2)} + float(i) * ${SIGN.step.toFixed(2)})) * vec2(1.0, 0.8); red += exp(-dot(d, d) * 0.55); }
          glow = (vec3(0.44, 0.030, 0.018) * red + vec3(0.012, 0.05, 0.06)) * 0.30 * step(0.5, vFace.z);
        } else {
          // Somebody's room.
          float who = hash12(vHub.xy * 3.1), w = vHub.z, up = y - vHub.w;
          vec3 tint = who < 0.2 ? vec3(1.0, 0.50, 0.16) : who < 0.36 ? vec3(0.20, 0.85, 0.62) : who < 0.52 ? vec3(0.62, 0.30, 1.0) : who < 0.68 ? vec3(1.0, 0.26, 0.38) : who < 0.84 ? vec3(0.28, 0.58, 1.0) : vec3(0.95, 0.80, 0.42);
          if (up > 0.02) {
            float lat = asin(clamp(up / (w * 1.05), 0.0, 1.0)), n_ = 7.0, x = (fract(around * n_ + who) - 0.5) / n_ * TURN * w * cos(lat);
            float d = length(vec2(x, (lat - 0.62) * w));
            float big = 0.30 * w, glass = smoothstep(big, big - 0.09, d);
            float bars = max(smoothstep(0.075, 0.04, abs(x)), smoothstep(0.075, 0.04, abs((lat - 0.62) * w)));
            float busy = 0.65 + 0.35 * noise2(vec2(x * 2.0 + who * 60.0, lat * 6.0 + uTime * 0.12));
            glow = tint * glass * (1.0 - 0.8 * bars) * busy * 0.95 + tint * smoothstep(big + 0.5, big, d) * 0.035;
            float crown = smoothstep(1.32, 1.36, lat);
            glow += tint * crown * 0.7;
            stone *= 0.7 + 0.5 * smoothstep(0.10, 0.04, abs(d - big - 0.05));
          } else {
            float cols = floor(w * TURN / 1.5), x = (fract(around * cols) - 0.5) / cols * TURN * w;
            glow = tint * smoothstep(0.30, 0.24, length(vec2(x, up + 1.25))) * 0.7;
          }
        }
        vec3 lit = stone * (lampUnderWater(vPos, n) + uDusk * 2.0 + uMoon * (0.6 + 0.4 * n.y));
        gl_FragColor = vec4(throughWater(lit, vPos) + glow * pass, 1.0);
      }
    `,
    uniforms: uniforms({}),
  });
  group.add(new THREE.Mesh(merge(walls), material(false)), new THREE.Mesh(merge(glow), material(true)));
  // Its light hangs in the water round it, and that of the sign in front of it.
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(150, 84), new THREE.ShaderMaterial({
    name: "haze",
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        vec2 q = vUv * vec2(1.0, 1.25);
        q.y += 0.12;
        float a = exp(-dot(q, q) * 7.0) + 0.5 * exp(-dot(q * vec2(0.75, 2.4), q * vec2(0.75, 2.4)) * 5.0);
        vec2 m = vec2(vUv.x * 75.0, vUv.y * 42.0 + 14.0 - ${((SIGN_TOP + SIGN.foot) / 2).toFixed(2)});
        m.y = max(abs(m.y) - ${((SIGN_TOP - SIGN.foot) / 2 - 0.4).toFixed(2)}, 0.0);
        gl_FragColor = vec4((vec3(0.0165, 0.0105, 0.0062) * a + vec3(0.045, 0.0042, 0.0025) * exp(-dot(m, m) * 0.075)) * smoothstep(1.0, 0.5, length(vUv)), 1.0);
      }
    `,
  }));
  haze.position.set(0, 14, 13);
  haze.renderOrder = 7;
  group.add(haze);
  const at = polar(84, 120);
  group.position.set(at.x, seabed(at.x, at.z) + 1.5, at.z);
  group.rotation.y = Math.atan2(-at.x, -at.z);
  for (const c of group.children) c.frustumCulled = false;
  return group;
}

/** A taxi that shuttles between the hotel and wherever its guests want to go. */
export class Taxi {
  readonly group = new THREE.Group();
  private readonly path = new THREE.CatmullRomCurve3([polar(70, 122, 3), polar(48, 108, 5), polar(30, 98, 7), polar(24, 60, 9), polar(33, 20, 8), polar(52, 355, 6), polar(75, 350, 4), polar(90, 20, 3), polar(95, 70, 2), polar(84, 104, 1)], true, "catmullrom", 0.6);

  constructor() {
    const parts = [
      tone(lathe([[0, -1.7], [0.3, -1.6], [0.52, -1.1], [0.6, 0], [0.52, 1.1], [0.3, 1.5], [0, 1.6]], 20, 2), [0.95, 0.68, 0.12]),
      tone(lathe([[0.62, -0.16], [0.66, 0], [0.62, 0.16]], 20, 2), [0.1, 0.1, 0.1]),
      box(0.5, 1.9, 0.06, 0, -1.6, 0, [0.95, 0.68, 0.12]), box(0.06, 1.0, 1.3, 0, -1.6, 0, [0.95, 0.68, 0.12]),
      box(0.5, 0.9, 0.42, 0.52, 0.1, 0, [0.9, 0.62, 0.1]),
    ];
    const body = merge(parts);
    body.rotateZ(-Math.PI / 2);
    this.group.add(new THREE.Mesh(body, seaMaterial({ colour: [1, 1, 1], crust: 0, silt: 0, shine: 0.5 })));
    const lamps = new THREE.BufferGeometry();
    lamps.setAttribute("position", new THREE.Float32BufferAttribute([1.7, -0.2, 0.25, 1.7, -0.2, -0.25, 0.3, 0.32, 0, -1.9, 0, 0], 3));
    lamps.setAttribute("tone", new THREE.Float32BufferAttribute([1, 0.92, 0.7, 1, 0.92, 0.7, 1, 0.7, 0.3, 1, 0.08, 0.05], 3));
    lamps.setAttribute("size", new THREE.Float32BufferAttribute([1.5, 1.5, 0.8, 0.7], 1));
    const m = new THREE.Points(lamps, sparkMaterial());
    m.frustumCulled = false;
    this.group.add(m);
  }

  update(time: number) {
    const t = (time / 95) % 1;
    const p = this.path.getPointAt(t);
    const q = this.path.getPointAt((t + 0.004) % 1);
    this.group.position.copy(p);
    this.group.rotation.set(0, Math.atan2(-(q.z - p.z), q.x - p.x), 0);
  }
}

/** Points of light that keep their colour through the water. */
export function sparkMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "spark",
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 tone; attribute float size;
      varying vec3 vTone;
      uniform vec3 uFade; uniform float uScale;
      void main() {
        vec4 p = viewMatrix * modelMatrix * vec4(position, 1.0);
        float d = length(p.xyz);
        vTone = tone * exp(-uFade * d * 0.5);
        gl_PointSize = clamp(size * uScale / max(-p.z, 0.1), 2.0, 160.0);
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vTone;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-r * r * 26.0) * 5.0 + exp(-r * r * 5.0) * 0.35;
        gl_FragColor = vec4(vTone * a * smoothstep(1.0, 0.7, r), 1.0);
      }
    `,
    uniforms: uniforms({ uScale: pointScale }),
  });
}

/** Pixels per metre at one metre distance; kept up to date by the engine. */
export const pointScale = { value: 600 };

export function sights(assets: Assets): THREE.Group {
  const group = new THREE.Group();
  group.add(wreck(assets), vents(assets), hotel());
  return group;
}
