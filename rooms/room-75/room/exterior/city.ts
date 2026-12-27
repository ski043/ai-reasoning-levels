/** The old town below the tower: roofs, lit windows, streets, river, landmarks. */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { BuildContext } from "../context";
import { GROUND_Y } from "../layout";
import { glow } from "../textures";
import { mulberry32, range, smoothstep } from "../util/random";
import { FOG, HASH, moonUniform, sky } from "./shared";

/** The land rises into hills north of the river, so the town fills the window. */
export function groundHeight(x: number, z: number): number {
  const north = smoothstep(150, 560, -z) * 44;
  const sides = smoothstep(230, 640, Math.abs(x)) * 30;
  const south = smoothstep(220, 640, z) * 22;
  const rolling = (Math.sin(x * 0.019 + 1.3) * Math.cos(z * 0.016) + Math.sin(x * 0.007 - z * 0.011)) * 3.2;
  return GROUND_Y + north + sides + south + rolling * smoothstep(90, 230, Math.hypot(x, z));
}

const riverCentre = (x: number) => -82 + Math.sin(x * 0.011) * 13 + Math.sin(x * 0.027) * 4;
const RIVER_HALF = 14;

const WALL_VERTEX = /* glsl */ `
  attribute float aSeed;
  varying vec3 vLocal;
  varying vec3 vNormalO;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  varying float vSeed;
  void main() {
    vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vLocal = position * size;
    vNormalO = normal;
    vNormalW = normalize(mat3(instanceMatrix) * normal);
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vSeed = aSeed;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const WALL_FRAGMENT = /* glsl */ `
  uniform vec3 uMoon;
  varying vec3 vLocal;
  varying vec3 vNormalO;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  varying float vSeed;
  ${HASH}
  ${FOG}
  void main() {
    float side = abs(vNormalO.x) > 0.5 ? 1.0 : 0.0;
    float u = side > 0.5 ? vLocal.z : vLocal.x;
    float face = side * 2.0 + step(0.0, vNormalO.x + vNormalO.z);

    float tone = fract(vSeed * 7.31);
    vec3 plaster = tone < 0.33 ? vec3(0.10, 0.075, 0.07) : tone < 0.66 ? vec3(0.068, 0.072, 0.095) : vec3(0.095, 0.08, 0.058);
    float moon = max(dot(vNormalW, uMoon), 0.0);
    vec3 light = vec3(0.34, 0.42, 0.66) + vec3(0.45, 0.55, 0.85) * moon + uFlash * (0.5 + moon);
    vec3 col = plaster * light;
    // street light washing up the lower storeys
    col += vec3(0.09, 0.042, 0.012) * exp(-vLocal.y * 0.34);

    vec2 grid = vec2(u / 1.7 + 50.0 + vSeed * 17.0, vLocal.y / 2.5 + 0.12);
    vec2 cell = floor(grid);
    vec2 f = fract(grid);
    float r = hash21(cell + face * 31.7 + vSeed * 113.0);
    float lit = step(0.66 + 0.2 * fract(vSeed * 3.7), r);
    vec3 warm = r > 0.93 ? vec3(1.0, 0.86, 0.62) : r > 0.8 ? vec3(1.0, 0.55, 0.2) : vec3(1.0, 0.66, 0.3);
    if (r > 0.992) warm = vec3(0.45, 0.62, 1.0);
    float glowAmt = 0.55 + fract(r * 57.0) * 0.85;

    vec2 fw = fwidth(grid);
    float detail = 1.0 - smoothstep(0.28, 0.75, max(fw.x, fw.y));
    vec2 aa = clamp(fw, vec2(0.002), vec2(0.2));
    float win = smoothstep(0.28 - aa.x, 0.28 + aa.x, f.x) * (1.0 - smoothstep(0.72 - aa.x, 0.72 + aa.x, f.x))
              * smoothstep(0.26 - aa.y, 0.26 + aa.y, f.y) * (1.0 - smoothstep(0.76 - aa.y, 0.76 + aa.y, f.y));
    float bars = 1.0 - 0.55 * (1.0 - step(0.035, abs(f.x - 0.5))) - 0.4 * (1.0 - step(0.025, abs(f.y - 0.55)));
    vec3 pane = mix(vec3(0.012, 0.018, 0.04) + uFlash * 0.06, warm * glowAmt * bars * 1.35, lit);
    vec3 detailed = mix(col, pane, win);
    // far away, average the facade instead of shimmering
    vec3 average = col * 0.78 + vec3(1.0, 0.62, 0.27) * 0.072;
    col = mix(average, detailed, detail);
    gl_FragColor = vec4(withFog(col, vWorld), 1.0);
  }`;

const ROOF_FRAGMENT = /* glsl */ `
  uniform vec3 uMoon;
  varying vec3 vLocal;
  varying vec3 vNormalO;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  varying float vSeed;
  ${HASH}
  ${FOG}
  void main() {
    float moon = max(dot(vNormalW, uMoon), 0.0);
    float up = vNormalO.y;
    vec3 col;
    if (up > 0.2) {
      float patchy = vnoise(vWorld.xz * 0.45 + vSeed * 40.0);
      // fresh snow everywhere, only thinner in places
      float cover = 0.6 + 0.4 * smoothstep(0.15, 0.7, patchy + fract(vSeed * 5.0) * 0.3);
      vec3 slate = vec3(0.022, 0.026, 0.044);
      vec3 snow = vec3(0.115, 0.15, 0.245);
      col = mix(slate, snow, cover) * (0.75 + moon * 1.0) + uFlash * (0.05 + cover * 0.14);
      float tiles = step(0.55, fract(vLocal.y * 2.6));
      col *= 1.0 - tiles * (1.0 - cover) * 0.25;
    } else {
      col = vec3(0.05, 0.04, 0.045) * (0.7 + moon) + uFlash * 0.03;
      // a lone attic window in the gable
      vec2 g = vec2(abs(vNormalO.z) > 0.5 ? vLocal.x : vLocal.z, vLocal.y);
      if (abs(g.x) < 0.45 && g.y > 0.45 && g.y < 1.25 && fract(vSeed * 11.0) > 0.55) col = vec3(1.1, 0.68, 0.3);
    }
    gl_FragColor = vec4(withFog(col, vWorld), 1.0);
  }`;

/** A gabled roof on a unit footprint, ridge along Z. */
function roofGeometry() {
  const o = 0.54;
  const quad = (a: number[], b: number[], c: number[], d: number[]) => [...a, ...b, ...c, ...a, ...c, ...d];
  const v = [
    // the two slopes, wound so that their normals point up and out
    ...quad([-o, -0.04, o], [0, 1, o], [0, 1, -o], [-o, -0.04, -o]),
    ...quad([0, 1, o], [o, -0.04, o], [o, -0.04, -o], [0, 1, -o]),
    -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 0.96, 0.5,
    0.5, 0, -0.5, -0.5, 0, -0.5, 0, 0.96, -0.5,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

function cityMaterial(fragmentShader: string, side: THREE.Side = THREE.FrontSide) {
  return new THREE.ShaderMaterial({
    vertexShader: WALL_VERTEX,
    fragmentShader,
    side,
    uniforms: { uFlash: sky.flash, uMoon: moonUniform },
  });
}

interface Block {
  x: number;
  z: number;
  y: number;
  w: number;
  d: number;
  h: number;
  seed: number;
}

function planTown(): Block[] {
  const rand = mulberry32(2027);
  const blocks: Block[] = [];
  const reserved = (x: number, z: number, r: number) =>
    // the hotel square, the cathedral close, the fairground
    (Math.abs(x) < 17 + r && Math.abs(z) < 17 + r) ||
    Math.hypot(x + 42, z + 172) < 34 + r ||
    Math.hypot(x - 30, z + 126) < 24 + r ||
    Math.abs(z - riverCentre(x)) < RIVER_HALF + 5 + r;

  const rings: { step: number; inner: number; outer: number; fill: number }[] = [
    { step: 10.5, inner: 0, outer: 130, fill: 0.93 },
    { step: 13.5, inner: 130, outer: 280, fill: 0.86 },
    { step: 22, inner: 280, outer: 560, fill: 0.55 },
  ];
  for (const ring of rings) {
    for (let gx = -ring.outer; gx <= ring.outer; gx += ring.step) {
      for (let gz = -ring.outer; gz <= ring.outer; gz += ring.step) {
        const far = Math.max(Math.abs(gx), Math.abs(gz));
        if (far < ring.inner || rand() > ring.fill) continue;
        // behind the hotel the town thins out sooner
        if (gz > 240 && rand() < 0.6) continue;
        const x = gx + range(rand, -1.6, 1.6);
        const z = gz + range(rand, -1.6, 1.6);
        const w = range(rand, 0.5, 0.82) * ring.step;
        const d = range(rand, 0.5, 0.82) * ring.step;
        if (reserved(x, z, Math.max(w, d) / 2)) continue;
        const tall = rand() < 0.07;
        const h = tall ? range(rand, 13, 19) : range(rand, 5, 11);
        blocks.push({ x, z, w, d, h, y: groundHeight(x, z) - 0.8, seed: rand() });
      }
    }
  }
  return blocks;
}

export interface Town {
  /** Rooftop points that fireworks can be launched from. */
  launchSites: THREE.Vector3[];
}

export function buildCity(ctx: BuildContext): Town {
  const { scene } = ctx;
  const root = new THREE.Group();
  scene.add(root);
  const blocks = planTown();

  const walls = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const roofs = roofGeometry();
  const wallSeeds = new Float32Array(blocks.length);
  const wallMesh = new THREE.InstancedMesh(walls, cityMaterial(WALL_FRAGMENT), blocks.length);
  const roofMesh = new THREE.InstancedMesh(roofs, cityMaterial(ROOF_FRAGMENT, THREE.DoubleSide), blocks.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const rand = mulberry32(99);
  const chimneys: THREE.Matrix4[] = [];
  blocks.forEach((b, i) => {
    wallSeeds[i] = b.seed;
    m.compose(new THREE.Vector3(b.x, b.y, b.z), q.identity(), new THREE.Vector3(b.w, b.h, b.d));
    wallMesh.setMatrixAt(i, m);
    // ridge along the longer side
    const along = b.w > b.d;
    q.setFromAxisAngle(up, along ? Math.PI / 2 : 0);
    const roofH = range(rand, 1.8, 4.2);
    m.compose(
      new THREE.Vector3(b.x, b.y + b.h, b.z),
      q,
      new THREE.Vector3(along ? b.d : b.w, roofH, along ? b.w : b.d),
    );
    roofMesh.setMatrixAt(i, m);
    if (Math.hypot(b.x, b.z) < 140 && rand() < 0.7) {
      const cx = b.x + (rand() - 0.5) * b.w * 0.5;
      const cz = b.z + (rand() - 0.5) * b.d * 0.5;
      chimneys.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(cx, b.y + b.h, cz),
          new THREE.Quaternion(),
          new THREE.Vector3(0.7, roofH + 0.5, 0.7),
        ),
      );
    }
  });
  walls.setAttribute("aSeed", new THREE.InstancedBufferAttribute(wallSeeds, 1));
  roofs.setAttribute("aSeed", new THREE.InstancedBufferAttribute(wallSeeds, 1));
  wallMesh.frustumCulled = roofMesh.frustumCulled = false;
  root.add(wallMesh, roofMesh);

  // chimneys: a brick stack and, on each, a little cushion of snow
  const stacks = (geometry: THREE.BufferGeometry, color: number) => {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ color }), chimneys.length);
    chimneys.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.frustumCulled = false;
    root.add(mesh);
  };
  stacks(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), 0x32232a);
  stacks(new THREE.BoxGeometry(1.25, 0.07, 1.25).translate(0, 1.02, 0), 0x5b6a94);

  buildGround(root);
  buildRiver(root);
  buildLights(ctx, root, blocks);
  buildCathedral(root);
  buildBridge(root);
  buildFerrisWheel(ctx, root);

  const launchSites = blocks
    .filter((b) => b.z < -35 && b.z > -300 && Math.abs(b.x) < 130)
    .map((b) => new THREE.Vector3(b.x, b.y + b.h + 2, b.z));
  return { launchSites };
}

function buildGround(root: THREE.Group) {
  const geometry = new THREE.PlaneGeometry(1700, 1700, 170, 170).rotateX(-Math.PI / 2);
  const pos = geometry.getAttribute("position");
  for (let i = 0; i < pos.count; i++) pos.setY(i, groundHeight(pos.getX(i), pos.getZ(i)) - 0.6);
  const ground = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { uFlash: sky.flash },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vWorld;
        ${HASH}
        ${FOG}
        void main() {
          vec2 p = vWorld.xz;
          float n = vnoise(p * 0.08) * 0.6 + vnoise(p * 0.45) * 0.4;
          vec3 col = vec3(0.028, 0.040, 0.078) * (0.65 + n * 0.8) + uFlash * 0.07;
          // lamplight pooling along the lanes
          vec2 g = abs(fract((p + vec2(5.25)) / 10.5) - 0.5) * 10.5;
          float lane = exp(-pow(min(g.x, g.y) * 0.55, 2.0)) * (1.0 - smoothstep(130.0, 240.0, length(p)));
          col += vec3(0.09, 0.043, 0.012) * lane * (0.5 + vnoise(p * 0.19));
          // the square at the foot of the tower
          float square = 1.0 - smoothstep(14.0, 19.0, max(abs(p.x), abs(p.y)));
          col += vec3(0.16, 0.085, 0.028) * square * (0.55 + vnoise(p * 0.6) * 0.5);
          gl_FragColor = vec4(withFog(col, vWorld), 1.0);
        }`,
    }),
  );
  ground.frustumCulled = false;
  root.add(ground);
}

function buildRiver(root: THREE.Group) {
  const segments = 160;
  const positions: number[] = [];
  const side: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const x = -600 + (i / segments) * 1200;
    const c = riverCentre(x);
    const y = groundHeight(x, c) + 2.6;
    positions.push(x, y, c - RIVER_HALF, x, y, c + RIVER_HALF);
    side.push(0, 1);
    if (i < segments) {
      const k = i * 2;
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aSide", new THREE.Float32BufferAttribute(side, 1));
  geometry.setIndex(index);
  const water = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uFlash: sky.flash, uTime: sky.time },
      vertexShader: /* glsl */ `
        attribute float aSide;
        varying vec3 vWorld;
        varying float vSide;
        void main() {
          vSide = aSide;
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorld;
        varying float vSide;
        ${HASH}
        ${FOG}
        void main() {
          vec2 p = vWorld.xz;
          float ripple = vnoise(vec2(p.x * 0.35, p.y * 1.7 + uTime * 0.9)) - 0.5;
          vec3 col = vec3(0.006, 0.014, 0.036) + vec3(0.02, 0.03, 0.06) * (ripple + 0.5);
          // long broken reflections of the embankment lamps
          float lane = (p.x + ripple * 2.4) / 9.0;
          float column = 1.0 - smoothstep(0.05, 0.22, abs(fract(lane) - 0.5));
          float pick = hash21(vec2(floor(lane), 3.0));
          float broken = smoothstep(0.35, 0.75, vnoise(vec2(p.x * 0.6, p.y * 0.9 - uTime * 0.7)));
          float fade = max(1.0 - vSide * 1.1, 0.0) + max(vSide * 1.1 - 0.1, 0.0) * 0.6;
          vec3 lamp = pick > 0.8 ? vec3(0.5, 0.7, 1.0) : pick > 0.7 ? vec3(1.0, 0.3, 0.35) : vec3(1.0, 0.6, 0.22);
          col += lamp * column * broken * fade * step(0.25, pick) * 0.55;
          col += uFlash * (0.1 + broken * 0.35 + max(ripple, 0.0) * 0.5);
          gl_FragColor = vec4(withFog(col, vWorld), 1.0);
        }`,
    }),
  );
  water.frustumCulled = false;
  root.add(water);
}

/** Points that never shrink below a pixel or two. */
function lampPoints(positions: number[], colors: number[], sizes: number[]) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new THREE.Float32BufferAttribute(sizes, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: { uScale: sky.scale },
    vertexShader: /* glsl */ `
      attribute float aSize;
      uniform float uScale;
      varying vec3 vColor;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float size = aSize * uScale / -mv.z;
        vColor = color * min(1.0, size / 2.2 + 0.25) * exp(-pow(-mv.z * 0.0014, 1.4));
        gl_PointSize = max(size, 2.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(vColor * (a * 0.6 + smoothstep(0.18, 0.0, d)), 1.0);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

function buildLights(ctx: BuildContext, root: THREE.Group, blocks: Block[]) {
  const rand = mulberry32(55);
  const positions: number[] = [];
  const colors: number[] = [];
  const sizes: number[] = [];
  const add = (x: number, y: number, z: number, color: [number, number, number], size: number) => {
    positions.push(x, y, z);
    colors.push(...color);
    sizes.push(size);
  };
  // lanes
  for (let k = 0; k < 2600; k++) {
    const x = Math.round(range(rand, -26, 26)) * 10.5 + range(rand, -1, 1) + 5.25;
    const z = range(rand, -290, 250);
    const swap = rand() < 0.5;
    const px = swap ? z : x;
    const pz = swap ? x : z;
    if (Math.abs(px) < 16 && Math.abs(pz) < 16) continue;
    if (Math.abs(pz - riverCentre(px)) < RIVER_HALF + 1) continue;
    add(px, groundHeight(px, pz) + 3.4, pz, rand() < 0.92 ? [1.3, 0.72, 0.26] : [0.7, 0.82, 1.25], range(rand, 0.6, 1.1));
  }
  // embankments
  for (let x = -520; x <= 520; x += 9) {
    for (const s of [-1, 1]) {
      const z = riverCentre(x) + s * (RIVER_HALF + 1.5);
      add(x, groundHeight(x, riverCentre(x)) + 5.4, z, [1.5, 0.9, 0.36], 1.15);
    }
  }
  // the square below, ringed with lamps and a lit tree
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    add(Math.cos(a) * 14.5, GROUND_Y + 3.2, Math.sin(a) * 14.5, [1.5, 0.85, 0.3], 0.75);
  }
  for (let i = 0; i < 260; i++) {
    const f = rand();
    const a = rand() * Math.PI * 2;
    const r = (1 - f) * 3.4 + 0.15;
    const color = [
      [1.6, 0.9, 0.3],
      [1.5, 0.2, 0.2],
      [0.3, 1.2, 0.6],
      [0.4, 0.6, 1.6],
    ][Math.floor(rand() * 4)] as [number, number, number];
    add(-6 + Math.cos(a) * r, GROUND_Y + 1 + f * 9, -12.5 + Math.sin(a) * r, color, 0.3);
  }
  add(-6, GROUND_Y + 10.6, -12.5, [3, 2.2, 0.9], 1.4);
  // far hills
  for (let k = 0; k < 1500; k++) {
    const a = rand() * Math.PI * 2;
    const r = range(rand, 260, 660);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    add(x, groundHeight(x, z) + range(rand, 2, 6), z, rand() < 0.85 ? [1.2, 0.66, 0.24] : [0.75, 0.85, 1.2], range(rand, 0.8, 2.1));
  }
  // a red warning lamp on a few tall roofs
  for (const b of blocks) {
    if (b.h > 17 && rand() < 0.5) add(b.x, b.y + b.h + 4.6, b.z, [1.8, 0.1, 0.08], 0.8);
  }
  root.add(lampPoints(positions, colors, sizes));

  // a few late cars
  const carPositions: number[] = [];
  const carColors: number[] = [];
  const carSizes: number[] = [];
  const cars = Array.from({ length: 34 }, () => ({
    lane: Math.round(range(rand, -14, 14)) * 10.5 + 5.25,
    along: rand() < 0.6,
    speed: range(rand, 5, 11) * (rand() < 0.5 ? -1 : 1),
    phase: range(rand, 0, 300),
  }));
  for (const car of cars) {
    carPositions.push(0, -100, 0);
    carColors.push(...(car.speed > 0 ? [1.6, 0.12, 0.08] : [1.5, 1.4, 1.1]));
    carSizes.push(0.55);
  }
  const traffic = lampPoints(carPositions, carColors, carSizes);
  root.add(traffic);
  const pos = traffic.geometry.getAttribute("position") as THREE.BufferAttribute;
  ctx.updaters.push(({ t }) => {
    cars.forEach((car, i) => {
      const s = ((((car.phase + t * car.speed) % 300) + 300) % 300) - 150;
      let x = car.along ? car.lane : s;
      let z = car.along ? s - 40 : car.lane - 60;
      const onSquare = Math.abs(x) < 16 && Math.abs(z) < 16;
      if (onSquare || Math.abs(z - riverCentre(x)) < RIVER_HALF) {
        x = 0;
        z = 0;
        pos.setXYZ(i, x, -200, z);
      } else {
        pos.setXYZ(i, x, groundHeight(x, z) + 1, z);
      }
    });
    pos.needsUpdate = true;
  });
}

/** Floodlit stone: brighter at the foot, with the fog of the town. */
function floodlit(base: THREE.ColorRepresentation, glowColor: THREE.ColorRepresentation, footY: number, reach: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uFlash: sky.flash,
      uMoon: moonUniform,
      uBase: { value: new THREE.Color(base) },
      uGlow: { value: new THREE.Color(glowColor) },
      uFoot: { value: footY },
      uReach: { value: reach },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormalW;
      void main() {
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uMoon, uBase, uGlow;
      uniform float uFoot, uReach;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      ${HASH}
      ${FOG}
      void main() {
        float moon = max(dot(vNormalW, uMoon), 0.0);
        float flood = exp(-max(vWorld.y - uFoot, 0.0) / uReach);
        float courses = 0.86 + 0.14 * step(0.14, fract(vWorld.y * 0.9)) + (vnoise(vWorld.xy * 1.3) - 0.5) * 0.22;
        vec3 col = uBase * (0.5 + moon * 1.4) + uGlow * flood * (0.45 + 0.55 * abs(vNormalW.z) + 0.2 * abs(vNormalW.x)) * courses + uFlash * uBase * 2.0;
        gl_FragColor = vec4(withFog(col, vWorld), 1.0);
      }`,
  });
}

function buildCathedral(root: THREE.Group) {
  const x = -42;
  const z = -172;
  const y = groundHeight(x, z);
  const stoneMat = floodlit(0x1b1d2b, 0x8a5c28, y, 22);
  const roofMat = floodlit(0x1a2c3a, 0x1c2e30, y + 24, 16);
  const parts: THREE.BufferGeometry[] = [];
  const roofsParts: THREE.BufferGeometry[] = [];
  const addBox = (w: number, h: number, d: number, px: number, py: number, pz: number) =>
    parts.push(new THREE.BoxGeometry(w, h, d).translate(x + px, y + py + h / 2, z + pz));
  const addCone = (r: number, h: number, px: number, py: number, pz: number, sides = 4) =>
    roofsParts.push(
      new THREE.ConeGeometry(r, h, sides, 1)
        .rotateY(Math.PI / 4)
        .translate(x + px, y + py + h / 2, z + pz)
        .toNonIndexed(),
    );
  addBox(20, 24, 40, 0, 0, -12);
  addBox(40, 20, 12, 0, 0, -20);
  for (const s of [-1, 1]) {
    addBox(8, 36, 8, s * 9, 0, 10);
    addCone(5.6, 19, s * 9, 36, 10);
    for (const dx of [-3.4, 3.4]) {
      for (const dz of [-3.4, 3.4]) addCone(0.9, 5, s * 9 + dx, 36, 10 + dz);
    }
  }
  for (let k = -3; k <= 3; k++) {
    for (const s of [-1, 1]) {
      addBox(1.6, 18, 2.4, s * 11.2, 0, -12 + k * 6);
      addCone(1.2, 5, s * 11.2, 18, -12 + k * 6);
    }
  }
  addBox(20, 6, 0.5, 0, 24, 7.8);
  const nave = new THREE.BufferGeometry();
  const nv = [-10, 24, -32, -10, 24, 8, 0, 35, 8, -10, 24, -32, 0, 35, 8, 0, 35, -32, 10, 24, 8, 10, 24, -32, 0, 35, -32, 10, 24, 8, 0, 35, -32, 0, 35, 8, -10, 24, 8, 10, 24, 8, 0, 35, 8];
  nave.setAttribute("position", new THREE.Float32BufferAttribute(nv, 3));
  nave.translate(x, y, z);
  nave.computeVertexNormals();
  addCone(2.4, 16, 0, 33, -20, 8);

  root.add(new THREE.Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed()))!, stoneMat));
  const roofs = mergeGeometries(
    roofsParts.map((p) => {
      p.deleteAttribute("uv");
      return p;
    }),
  )!;
  roofs.computeVertexNormals();
  root.add(new THREE.Mesh(roofs, roofMat));
  root.add(new THREE.Mesh(nave, roofMat));

  // rose window and lancets facing the hotel
  const rose = new THREE.Mesh(new THREE.CircleGeometry(3.4, 40), new THREE.MeshBasicMaterial({ map: roseWindow() }));
  rose.position.set(x, y + 18, z + 8.15);
  root.add(rose);
  const glass = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.15, 0.45) });
  const lancet = new THREE.Shape();
  lancet.moveTo(-0.6, 0);
  lancet.lineTo(0.6, 0);
  lancet.lineTo(0.6, 3.4);
  lancet.quadraticCurveTo(0.55, 4.6, 0, 5);
  lancet.quadraticCurveTo(-0.55, 4.6, -0.6, 3.4);
  const lancetGeometry = new THREE.ShapeGeometry(lancet, 10);
  const spots: [number, number, number][] = [
    [-9, 9, 14.05],
    [-9, 24, 14.05],
    [9, 9, 14.05],
    [9, 24, 14.05],
    [-3.4, 3, 8.15],
    [0, 3, 8.15],
    [3.4, 3, 8.15],
    [-16, 6, -13.95],
    [16, 6, -13.95],
  ];
  for (const [px, py, pz] of spots) {
    const m = new THREE.Mesh(lancetGeometry, glass);
    m.position.set(x + px, y + py, z + pz);
    root.add(m);
  }
}

function roseWindow() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#1a0f08";
  g.fillRect(0, 0, 256, 256);
  g.translate(128, 128);
  const colors = ["#ffb347", "#d9463c", "#4b7bd9", "#ffd477", "#7a4bc4", "#3fae8a"];
  for (let ring = 0; ring < 3; ring++) {
    const n = [8, 16, 24][ring];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      g.fillStyle = colors[(i + ring * 2) % colors.length];
      g.beginPath();
      g.arc(0, 0, 40 + ring * 34 + 28, a + 0.03, a + (Math.PI * 2) / n - 0.03);
      g.arc(0, 0, 36 + ring * 34, a + (Math.PI * 2) / n - 0.03, a + 0.03, true);
      g.fill();
    }
  }
  g.fillStyle = "#ffe2a0";
  g.beginPath();
  g.arc(0, 0, 26, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildBridge(root: THREE.Group) {
  const x = 6;
  const c = riverCentre(x);
  const y = groundHeight(x, c) + 2.6;
  const mat = floodlit(0x14151f, 0x5a3a18, y, 5);
  const parts: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(7, 0.9, RIVER_HALF * 2 + 8).translate(x, y + 4, c),
  ];
  for (const s of [-1, 1]) {
    parts.push(new THREE.BoxGeometry(0.3, 1.1, RIVER_HALF * 2 + 8).translate(x + s * 3.5, y + 4.9, c));
    for (const offset of [-9.6, 0, 9.6]) {
      parts.push(new THREE.TorusGeometry(4.6, 0.5, 6, 24, Math.PI).rotateY(Math.PI / 2).translate(x + s * 3.2, y - 0.6, c + offset));
    }
  }
  for (const offset of [-14.4, -4.8, 4.8, 14.4]) parts.push(new THREE.BoxGeometry(7, 5, 1.2).translate(x, y + 1.5, c + offset));
  root.add(new THREE.Mesh(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!, mat));
  const positions: number[] = [];
  const colors: number[] = [];
  const sizes: number[] = [];
  for (let dz = -RIVER_HALF - 2; dz <= RIVER_HALF + 2; dz += 5.3) {
    for (const s of [-1, 1]) {
      positions.push(x + s * 3.5, y + 7.4, c + dz);
      colors.push(1.7, 1.05, 0.4);
      sizes.push(1.1);
    }
  }
  root.add(lampPoints(positions, colors, sizes));
}

const WHEEL = { x: 30, z: -126, radius: 21 };

export const ferrisHub = () =>
  new THREE.Vector3(WHEEL.x, groundHeight(WHEEL.x, WHEEL.z) + WHEEL.radius + 4, WHEEL.z);

/** A fairground wheel across the river, turning until time stops. */
function buildFerrisWheel(ctx: BuildContext, root: THREE.Group) {
  const { x, z, radius } = WHEEL;
  const hubY = ferrisHub().y;
  const steel = new THREE.MeshBasicMaterial({ color: 0x1a1c2c });
  const wheel = new THREE.Group();
  wheel.position.set(x, hubY, z);
  const spokes: THREE.BufferGeometry[] = [new THREE.TorusGeometry(radius, 0.28, 6, 96), new THREE.TorusGeometry(radius * 0.86, 0.16, 6, 96)];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    spokes.push(new THREE.BoxGeometry(0.16, radius, 0.16).translate(0, radius / 2, 0).rotateZ(a));
  }
  wheel.add(new THREE.Mesh(mergeGeometries(spokes.map((p) => p.toNonIndexed()))!, steel));
  const positions: number[] = [];
  const colors: number[] = [];
  const sizes: number[] = [];
  const hues = [
    [1.8, 0.5, 0.5],
    [1.8, 1.2, 0.4],
    [0.5, 1.6, 1.0],
    [0.5, 0.8, 1.9],
    [1.4, 0.55, 1.6],
  ];
  for (let i = 0; i < 80; i++) {
    const a = (i / 80) * Math.PI * 2;
    positions.push(Math.cos(a) * radius, Math.sin(a) * radius, 0.4);
    colors.push(...hues[Math.floor(i / 5) % hues.length]);
    sizes.push(0.9);
  }
  for (let i = 0; i < 16; i++) {
    for (let k = 3; k < radius * 0.86; k += 2.4) {
      const a = (i / 16) * Math.PI * 2 + Math.PI / 2;
      positions.push(Math.cos(a) * k, Math.sin(a) * k, 0.4);
      colors.push(1.2, 0.85, 0.45);
      sizes.push(0.42);
    }
  }
  wheel.add(lampPoints(positions, colors, sizes));
  root.add(wheel);

  const cabins: THREE.Mesh[] = [];
  const cabinGeometry = new THREE.BoxGeometry(2, 1.8, 1.4);
  for (let i = 0; i < 16; i++) {
    const cabin = new THREE.Mesh(
      cabinGeometry,
      new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...(hues[i % hues.length] as [number, number, number])).multiplyScalar(0.34) }),
    );
    root.add(cabin);
    cabins.push(cabin);
  }
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.8, radius * 1.3, 0.8), steel);
    leg.position.set(x + s * 6, hubY - radius * 0.6, z - 1.4);
    leg.rotation.z = s * 0.46;
    root.add(leg);
  }
  const hubGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glow(), color: 0xffc27a, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  hubGlow.position.set(x, hubY, z + 1);
  hubGlow.scale.setScalar(7);
  root.add(hubGlow);

  ctx.updaters.push(({ t }) => {
    const turn = t * 0.07;
    wheel.rotation.z = turn;
    cabins.forEach((cabin, i) => {
      const a = (i / 16) * Math.PI * 2 + turn;
      cabin.position.set(x + Math.cos(a) * radius, hubY + Math.sin(a) * radius - 1.3, z);
    });
  });
}
