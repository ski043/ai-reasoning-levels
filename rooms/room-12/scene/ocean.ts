// The sea outside the window. Everything here lives at z < -3.5.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { NOISE_GLSL, U, WATER_GLSL, WINDOW } from "./shared";
import { seeded } from "./textures";

const rnd = seeded(404);
const range = (a: number, b: number) => a + (b - a) * rnd();

function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Height of the sea floor. Right below the window it falls away into a trench. */
export function floorHeight(x: number, z: number) {
  const bumps =
    Math.sin(x * 0.53 + z * 0.21) * 0.45 + Math.sin(z * 0.71 - x * 0.33) * 0.35 + Math.sin(x * 1.7 + z * 1.3) * 0.12;
  let y = -2.3 + bumps;
  y += smooth(9, 22, Math.abs(x)) * 3.4 + smooth(-24, -48, z) * 3.2;
  const edge = 9.5 + Math.sin(z * 0.6) * 1.4;
  const trench = smooth(edge, edge - 4, Math.abs(x)) * smooth(-3.7, -5.4, z) * smooth(-21 + Math.sin(x * 0.5) * 2, -15, z);
  return y - trench * 24;
}

const bed = {
  uniforms: () => ({ uTime: U.time, uLamp: U.lamp, uGlow: U.glow }),
  vertex: /* glsl */ `
    attribute float tip;
    uniform float uTime;
    uniform float uSway;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vTip;
    varying float vSeed;
    void main() {
      vec3 p = position;
      vec3 n = normal;
      mat4 m = modelMatrix;
      #ifdef USE_INSTANCING
        m = modelMatrix * instanceMatrix;
      #endif
      vec4 world = m * vec4(p, 1.0);
      vSeed = fract(m[3].x * 3.17 + m[3].z * 7.91);
      world.x += sin(uTime * 0.8 + world.z * 1.7 + world.y * 1.3 + vSeed * 6.0) * uSway * tip * tip;
      world.z += cos(uTime * 0.6 + world.x * 1.3 + vSeed * 4.0) * uSway * tip * tip * 0.7;
      vWorld = world.xyz;
      vNormal = normalize(mat3(m) * n);
      vTip = tip;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragment: /* glsl */ `
    uniform float uTime;
    uniform float uLamp;
    uniform float uGlow;
    uniform vec3 uColor;
    uniform vec3 uTipColor;
    uniform float uTipGlow;
    uniform float uSpots;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vTip;
    varying float vSeed;
    ${NOISE_GLSL}
    ${WATER_GLSL}
    void main() {
      vec3 n = normalize(vNormal);
      if (!gl_FrontFacing) n = -n;
      float grain = fbm3(vWorld * 2.3);
      vec3 base = uColor * (0.45 + grain);
      vec3 toWindow = vec3(0.0, 1.9, -3.4) - vWorld;
      float d2 = dot(toWindow, toWindow);
      vec3 spill = vec3(1.0, 0.58, 0.27) * uLamp * 7.0 / (3.0 + d2 * 0.5) * (0.2 + 0.8 * max(dot(n, normalize(toWindow)), 0.0));
      vec3 sky = vec3(0.028, 0.11, 0.21) * (0.3 + 0.7 * max(n.y, 0.0));
      vec3 color = base * (spill + sky * (1.6 - uLamp * 0.8));
      // living specks on the rock
      float cell = vnoise(vWorld * 7.0);
      float speck = smoothstep(0.79, 0.92, cell) * smoothstep(0.55, 0.75, vnoise(vWorld * 1.1));
      color += vec3(0.02, 0.55, 0.45) * speck * uSpots * uGlow * (0.6 + 0.4 * sin(uTime * 1.3 + cell * 60.0));
      float pulse = 0.65 + 0.35 * sin(uTime * 1.7 + vSeed * 12.0 - vTip * 5.0);
      color += uTipColor * pow(vTip, 4.0) * uTipGlow * pulse * uGlow;
      gl_FragColor = vec4(underwater(color, vWorld, 0.05), 1.0);
    }`,
};

export function seaMaterial(
  color: number,
  { tip = 0x000000, tipGlow = 0, sway = 0, spots = 0, side = THREE.FrontSide as THREE.Side } = {},
) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...bed.uniforms(),
      uColor: { value: new THREE.Color(color) },
      uTipColor: { value: new THREE.Color(tip) },
      uTipGlow: { value: tipGlow },
      uSway: { value: sway },
      uSpots: { value: spots },
    },
    vertexShader: bed.vertex,
    fragmentShader: bed.fragment,
    side,
  });
}

function withTip(geometry: THREE.BufferGeometry, tip: (y: number) => number) {
  const position = geometry.attributes.position;
  const data = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) data[i] = tip(position.getY(i));
  geometry.setAttribute("tip", new THREE.BufferAttribute(data, 1));
  return geometry;
}

function instances(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: THREE.Matrix4[],
) {
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.frustumCulled = false;
  return mesh;
}

function placed(x: number, y: number, z: number, scale: THREE.Vector3 | number, ry = rnd() * 7, rx = 0, rz = 0) {
  const s = typeof scale === "number" ? new THREE.Vector3(scale, scale, scale) : scale;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    s,
  );
}

/** Somewhere on the floor that is not over the trench. */
function onFloor(x0: number, x1: number, z0: number, z1: number): [number, number, number] {
  for (let i = 0; i < 40; i++) {
    const x = range(x0, x1);
    const z = range(z0, z1);
    const y = floorHeight(x, z);
    if (y > -3.6) return [x, y, z];
  }
  return [x0, floorHeight(x0, z0), z0];
}

function terrain() {
  const geometry = new THREE.PlaneGeometry(90, 62, 220, 170);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0, -34.6);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, floorHeight(p.getX(i), p.getZ(i)));
  geometry.computeVertexNormals();
  return new THREE.Mesh(withTip(geometry, () => 0), seaMaterial(0x3a4d52, { spots: 0.55 }));
}

function rockGeometry(seed: number) {
  const geometry = new THREE.IcosahedronGeometry(1, 4);
  const p = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k =
      1 +
      0.22 * Math.sin(v.x * 3.1 + seed) * Math.sin(v.y * 2.7 + seed * 2) +
      0.14 * Math.sin(v.z * 5.3 + v.x * 4.1 + seed) +
      0.07 * Math.sin(v.y * 11 + v.z * 9);
    v.multiplyScalar(k);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return withTip(geometry, () => 0);
}

function branchGeometry(depth: number, spread: number) {
  const parts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, length: number, radius: number, level: number) => {
    const to = from.clone().addScaledVector(dir, length);
    const g = new THREE.CylinderGeometry(radius * 0.7, radius, length, 5, 2, true);
    g.translate(0, length / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    g.translate(from.x, from.y, from.z);
    parts.push(g);
    if (level <= 0) {
      const bud = new THREE.IcosahedronGeometry(radius * 1.9, 0);
      bud.translate(to.x, to.y, to.z);
      parts.push(bud.index ? bud : mergeIndexed(bud));
      return;
    }
    const n = rnd() < 0.3 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      // fans spread mostly in one plane
      const next = dir
        .clone()
        .add(new THREE.Vector3((i - (n - 1) / 2) * spread + range(-0.2, 0.2), range(0.05, 0.5), range(-0.16, 0.16)))
        .normalize();
      grow(to, next, length * range(0.68, 0.85), radius * 0.68, level - 1);
    }
  };
  grow(new THREE.Vector3(), up, 0.36, 0.045, depth);
  const merged = mergeGeometries(parts.map((g) => (g.index ? g : mergeIndexed(g))))!;
  merged.computeBoundingBox();
  const top = merged.boundingBox!.max.y;
  return withTip(merged, (y) => Math.max(0, y / top));
}

function mergeIndexed(g: THREE.BufferGeometry) {
  g.setIndex([...Array(g.attributes.position.count).keys()]);
  return g;
}

function corals() {
  const group = new THREE.Group();
  const palette: [number, number, number][] = [
    [0x5a1c3c, 0xff3f8e, 1.6],
    [0x123f48, 0x2bf5d0, 1.5],
    [0x4a2a10, 0xffa53d, 1.2],
    [0x27205a, 0x8f7bff, 1.8],
  ];
  palette.forEach(([color, tip, glow], k) => {
    const matrices: THREE.Matrix4[] = [];
    for (let i = 0; i < 20; i++) {
      const side = rnd() < 0.5 ? -1 : 1;
      const [x, y, z] =
        i < 11 ? onFloor(side * 5.5, side * 14, -5, -20) : onFloor(-16, 16, -19, -34);
      matrices.push(placed(x, y - 0.05, z, range(0.6, 1.5), range(-0.6, 0.6)));
    }
    group.add(
      instances(
        branchGeometry(4, 0.5 + k * 0.08),
        seaMaterial(color, { tip, tipGlow: glow, sway: 0.06, side: THREE.DoubleSide }),
        matrices,
      ),
    );
  });
  return group;
}

function tubeWorms() {
  const tube = new THREE.CylinderGeometry(0.045, 0.06, 1, 7, 6, true);
  tube.translate(0, 0.5, 0);
  withTip(tube, (y) => y * 0.55);
  const plumeParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 26; i++) {
    const g = new THREE.ConeGeometry(0.012, 0.28, 4, 1, true);
    g.translate(0, 0.14, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(range(-0.7, 0.7), 0, range(-0.7, 0.7))));
    g.translate(0, 0.98, 0);
    plumeParts.push(g);
  }
  const plume = withTip(mergeGeometries(plumeParts)!, (y) => y - 0.1);
  const matrices: THREE.Matrix4[] = [];
  for (const [cx, cz] of [[-6.6, -9], [6.8, -12], [-5.5, -18.5], [3.5, -22], [8.5, -7]]) {
    for (let i = 0; i < 22; i++) {
      const x = cx + range(-1, 1);
      const z = cz + range(-1, 1);
      const y = floorHeight(x, z);
      if (y < -4) continue;
      matrices.push(placed(x, y - 0.1, z, new THREE.Vector3(1, range(0.6, 1.7), 1), rnd() * 7, range(-0.2, 0.2), range(-0.2, 0.2)));
    }
  }
  const group = new THREE.Group();
  group.add(instances(tube, seaMaterial(0x9a9384, { sway: 0.07 }), matrices));
  group.add(
    instances(plume, seaMaterial(0xb0141c, { tip: 0xff2a1e, tipGlow: 0.5, sway: 0.09, side: THREE.DoubleSide }), matrices),
  );
  return group;
}

function anemoneGeometry(tentacles: number) {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < tentacles; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 0.55;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(Math.cos(a) * r * 0.45, 0, Math.sin(a) * r * 0.45),
      new THREE.Vector3(Math.cos(a) * r, 0.5, Math.sin(a) * r),
      new THREE.Vector3(Math.cos(a) * r * 1.6 + range(-0.15, 0.15), range(0.65, 1.05), Math.sin(a) * r * 1.6 + range(-0.15, 0.15)),
    );
    parts.push(new THREE.TubeGeometry(curve, 8, 0.028, 5, false));
  }
  const merged = mergeGeometries(parts)!;
  return withTip(merged, (y) => Math.max(0, y));
}

/** A ledge of rock and anemones right below the glass, lit by our own lamps. */
function sill() {
  const group = new THREE.Group();
  const rocks: THREE.Matrix4[] = [];
  for (let i = 0; i < 16; i++) {
    const x = -1.9 + (i / 15) * 3.8 + range(-0.1, 0.1);
    rocks.push(placed(x, 0.16 + Math.pow(Math.abs(x) / 1.9, 2) * 0.55 + range(-0.08, 0.04), -3.88, new THREE.Vector3(0.27, 0.22, 0.17)));
  }
  group.add(instances(rockGeometry(2), seaMaterial(0x4a5a58, { spots: 1.4 }), rocks));
  const geometry = anemoneGeometry(40);
  const make = (color: number, tip: number, spots: [number, number][]) => {
    group.add(
      instances(
        geometry,
        seaMaterial(color, { tip, tipGlow: 1.4, sway: 0.05 }),
        spots.map(([x, s]) => placed(x, 0.32 + Math.pow(Math.abs(x) / 1.9, 2) * 0.55, -3.88, s)),
      ),
    );
  };
  make(0x6a2a20, 0xff6a3d, [[-1.05, 0.3], [0.95, 0.22]]);
  make(0x14505a, 0x35f0ff, [[-0.62, 0.17], [1.28, 0.28]]);
  make(0x45205a, 0xd56bff, [[-1.45, 0.2], [0.55, 0.14]]);
  return group;
}

function landmarks() {
  const group = new THREE.Group();
  const rockA = rockGeometry(1);
  const rockB = rockGeometry(7);
  for (const geometry of [rockA, rockB]) {
    const matrices: THREE.Matrix4[] = [];
    for (let i = 0; i < 90; i++) {
      const side = rnd() < 0.5 ? -1 : 1;
      const [x, y, z] = i < 45 ? onFloor(side * 5, side * 20, -4.6, -26) : onFloor(-30, 30, -20, -50);
      const s = Math.pow(rnd(), 3) * 1.6 + 0.2;
      matrices.push(placed(x, y, z, new THREE.Vector3(s, s * range(0.5, 1.4), s)));
    }
    group.add(instances(geometry, seaMaterial(0x35464c, { spots: 0.8 }), matrices));
  }
  // great stacks of rock at the edges of the view
  const stacks: THREE.Matrix4[] = [];
  for (const [x, z, h] of [[-12, -13, 4.5], [13, -17, 6], [-17, -30, 8], [19, -34, 7]]) {
    for (let i = 0; i < 5; i++) {
      stacks.push(placed(x + range(-0.4, 0.4), -2 + i * h * 0.22, z + range(-0.4, 0.4), new THREE.Vector3(2.1 - i * 0.3, h * 0.19, 2.1 - i * 0.3)));
    }
  }
  group.add(instances(rockB, seaMaterial(0x2c3c46, { spots: 1.2 }), stacks));

  // the ribs of an old wreck and its anchor
  const wood = seaMaterial(0x3a2c22, { spots: 1.0, side: THREE.DoubleSide });
  const wreck = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    for (const side of [-1, 1]) {
      const h = 2.6 - Math.abs(i - 4) * 0.28 + range(-0.5, 0.2);
      const curve = new THREE.CubicBezierCurve3(
        new THREE.Vector3(i * 0.85, 0, 0),
        new THREE.Vector3(i * 0.85, 0.1, side * 1.5),
        new THREE.Vector3(i * 0.85, h * 0.6, side * 1.9),
        new THREE.Vector3(i * 0.85 + range(-0.2, 0.2), h, side * range(1.3, 1.9)),
      );
      wreck.add(new THREE.Mesh(withTip(new THREE.TubeGeometry(curve, 12, 0.11, 6), () => 0), wood));
    }
  }
  const keel = withTip(new THREE.CylinderGeometry(0.18, 0.18, 8, 8).rotateZ(Math.PI / 2).translate(3.4, 0, 0), () => 0);
  const mast = withTip(new THREE.CylinderGeometry(0.1, 0.2, 7, 8).rotateZ(0.75).translate(2.2, 2.4, 0.3), () => 0);
  wreck.add(new THREE.Mesh(keel, wood), new THREE.Mesh(mast, wood));
  wreck.position.set(3.5, floorHeight(7, -27) + 0.1, -27);
  wreck.rotation.set(0.12, 0.35, -0.06);
  group.add(wreck);

  const iron = seaMaterial(0x2a3234, { spots: 0.7 });
  const anchor = new THREE.Group();
  anchor.add(
    new THREE.Mesh(withTip(new THREE.CylinderGeometry(0.09, 0.09, 2.2, 8).translate(0, 1.1, 0), () => 0), iron),
    new THREE.Mesh(withTip(new THREE.TorusGeometry(0.75, 0.1, 8, 24, Math.PI).rotateZ(Math.PI).translate(0, 0.75, 0), () => 0), iron),
    new THREE.Mesh(withTip(new THREE.CylinderGeometry(0.07, 0.07, 1.1, 8).rotateZ(Math.PI / 2).translate(0, 1.85, 0), () => 0), iron),
    new THREE.Mesh(withTip(new THREE.TorusGeometry(0.22, 0.05, 8, 24).translate(0, 2.4, 0), () => 0), iron),
  );
  anchor.position.set(-10.2, floorHeight(-10.2, -10) - 0.3, -10);
  anchor.rotation.set(-0.2, 0.6, 0.45);
  group.add(anchor);
  return group;
}

// ------------------------------------------------------------------ particles

function points(count: number, place: (i: number) => [number, number, number], material: THREE.ShaderMaterial) {
  const position = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    position.set(place(i), i * 3);
    seed[i] = rnd();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const mesh = new THREE.Points(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

const dotFragment = /* glsl */ `
  varying vec3 vColor;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.0, r);
    gl_FragColor = vec4(vColor * a * a, 1.0);
  }`;

export const pixelRatio = { value: 1 };
export const viewportHeight = { value: 900 };

function particleMaterial(vertex: string, uniforms: Record<string, { value: unknown }> = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.time, uLamp: U.lamp, uGlow: U.glow, uPing: U.ping, uFlee: U.flee, uHeight: viewportHeight, ...uniforms },
    vertexShader: /* glsl */ `
      attribute float seed;
      uniform float uTime;
      uniform float uLamp;
      uniform float uGlow;
      uniform float uPing;
      uniform float uFlee;
      uniform float uHeight;
      varying vec3 vColor;
      ${NOISE_GLSL}
      ${WATER_GLSL}
      ${vertex}`,
    fragmentShader: dotFragment,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
}

/** "Marine snow": the slow fall of crumbs from the world above. */
function snow() {
  return points(
    5200,
    (i) => [range(-13, 13), range(-6, 10), i < 2200 ? range(-9, -3.62) : range(-28, -3.62)],
    particleMaterial(/* glsl */ `
      void main() {
        vec3 p = position;
        float speed = 0.05 + seed * 0.09;
        p.y = mod(p.y - uTime * speed + 6.0, 16.0) - 6.0;
        p.x += sin(uTime * 0.21 + seed * 40.0 + p.y) * 0.25;
        p.z += cos(uTime * 0.17 + seed * 23.0) * 0.12;
        p.z = min(p.z, -3.6);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min((0.012 + seed * seed * 0.028) * uHeight / -mv.z, 14.0);
        vec3 toWindow = vec3(0.0, 1.9, -3.4) - p;
        float near = 1.0 / (1.0 + dot(toWindow, toWindow) * 0.12);
        vec3 light = vec3(0.04, 0.11, 0.17) + vec3(0.9, 0.55, 0.28) * near * uLamp * 0.85;
        vColor = light * (0.5 + seed) * (1.0 - waterFog(p, 0.05));
      }`),
  );
}

function plankton() {
  return points(
    1800,
    () => [range(-18, 18), range(-7, 11), -3.8 - Math.pow(rnd(), 1.4) * 34],
    particleMaterial(/* glsl */ `
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.13 + seed * 50.0) * 0.5;
        p.y += sin(uTime * 0.19 + seed * 31.0) * 0.4;
        p.z = min(p.z, -3.65);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float wink = pow(max(sin(uTime * (0.3 + seed * 0.7) + seed * 80.0), 0.0), 18.0);
        float ring = exp(-pow((distance(p, vec3(0.0, 1.9, -3.4)) - uPing) * 0.7, 2.0));
        float flash = wink * 0.9 * (1.0 - uFlee) + ring * 4.0;
        gl_PointSize = min((0.018 + seed * 0.02 + ring * 0.05) * uHeight / -mv.z, 18.0);
        vec3 color = mix(vec3(0.05, 0.9, 0.75), vec3(0.15, 0.4, 1.0), step(0.6, seed));
        color = mix(color, vec3(0.5, 1.0, 0.4), step(0.92, seed));
        vColor = color * (0.05 * uGlow * (1.0 - uFlee) + flash * mix(1.0, 0.75, uLamp)) * (1.0 - waterFog(p, 0.04));
      }`),
  );
}

function ventSmoke() {
  const [x, z] = [-8.5, -15.5];
  const base = floorHeight(x, z);
  const group = new THREE.Group();
  const chimney = new THREE.LatheGeometry(
    [[1.1, 0], [0.75, 0.5], [0.45, 1.3], [0.5, 1.6], [0.27, 2.4], [0.34, 2.6], [0.18, 2.62]].map(([r, y]) => new THREE.Vector2(r, y)),
    14,
  );
  const mesh = new THREE.Mesh(withTip(chimney, (y) => (y / 2.62) * 0.85), seaMaterial(0x2c2622, { tip: 0xff5a14, tipGlow: 1.6, spots: 0.4, side: THREE.DoubleSide }));
  mesh.position.set(x, base - 0.1, z);
  group.add(mesh);
  group.add(
    points(
      500,
      () => [x + range(-0.12, 0.12), base + 2.5, z + range(-0.12, 0.12)],
      particleMaterial(/* glsl */ `
        void main() {
          float age = fract(uTime * 0.09 + seed);
          vec3 p = position;
          p.y += age * 7.0;
          p.x += sin(age * 9.0 + seed * 30.0 + uTime * 0.4) * age * 0.9;
          p.z += cos(age * 7.0 + seed * 20.0) * age * 0.7;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min((0.14 + age * 0.55) * uHeight / -mv.z, 60.0);
          vec3 color = mix(vec3(0.3, 0.09, 0.02), vec3(0.015, 0.035, 0.05), smoothstep(0.0, 0.35, age));
          vColor = color * (1.0 - age) * 0.5 * (1.0 - waterFog(p, 0.04));
        }`),
    ),
  );
  return group;
}

/** Tall sea pens: strings of soft lights rising from the floor. */
function seaPens() {
  const spots: [number, number, number, number][] = [];
  for (let i = 0; i < 46; i++) {
    const side = rnd() < 0.5 ? -1 : 1;
    const [x, y, z] = i < 26 ? onFloor(side * 6, side * 15, -6, -22) : onFloor(-20, 20, -20, -36);
    spots.push([x, y, z, range(1, 3.4)]);
  }
  const beads = 30;
  const mesh = points(
    spots.length * beads,
    (i) => {
      const [x, y, z, h] = spots[Math.floor(i / beads)];
      return [x, y + ((i % beads) / beads) * h, z];
    },
    particleMaterial(/* glsl */ `
      void main() {
        vec3 p = position;
        float key = hash13(vec3(floor(position.x * 10.0), floor(position.z * 10.0), 1.0));
        float h = fract(float(gl_VertexID) / 30.0);
        p.x += sin(uTime * 0.6 + key * 20.0 + h * 2.4) * h * h * 0.55;
        p.x += (mod(float(gl_VertexID), 2.0) - 0.5) * 0.22 * sin(h * 3.14);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(0.075 * uHeight / -mv.z, 24.0);
        float run = 0.35 + 0.65 * pow(max(sin(h * 7.0 - uTime * 1.6 + key * 30.0), 0.0), 3.0);
        vec3 color = key < 0.5 ? vec3(0.04, 0.8, 0.7) : (key < 0.8 ? vec3(0.45, 0.2, 1.0) : vec3(1.0, 0.45, 0.12));
        vColor = color * run * uGlow * 0.55 * (1.0 - uFlee * 0.92) * (1.0 - waterFog(p, 0.045));
      }`),
  );
  return mesh;
}

/** The ring of sound that leaves the window when the button is pressed. */
function pingShell() {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 64, 40),
    new THREE.ShaderMaterial({
      uniforms: { uPing: U.ping },
      vertexShader: /* glsl */ `
        uniform float uPing;
        varying vec3 vWorld;
        varying vec3 vNormal;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vNormal = normal;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uPing;
        varying vec3 vWorld;
        varying vec3 vNormal;
        void main() {
          if (vWorld.z > -3.6) discard;
          float rim = pow(1.0 - abs(dot(normalize(vWorld - cameraPosition), normalize(vNormal))), 3.0);
          float fade = exp(-uPing * 0.09) * smoothstep(0.0, 1.5, uPing);
          gl_FragColor = vec4(vec3(0.1, 0.8, 0.9) * rim * fade * 0.55, 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    }),
  );
  mesh.position.copy(WINDOW.center);
  mesh.frustumCulled = false;
  return mesh;
}

/** Where she sleeps. Barely a smudge from the room; the telescope finds her. */
function sleeper() {
  const group = new THREE.Group();
  const rings = 120;
  const sides = 16;
  // curled nose to tail, like the one woven into the rug
  const spine = (u: number) => {
    const a = -2.5 + u * 5.0;
    const r = 2.9 - u * 0.5;
    return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0);
  };
  const girth = (u: number) => 1.15 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.1 + u * 0.9)), 0.75) * (1 - u * 0.45) + 0.09;

  const positions: number[] = [];
  const index: number[] = [];
  const lights: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const u = i / rings;
    const centre = spine(u);
    const tangent = spine(Math.min(1, u + 0.01)).sub(spine(Math.max(0, u - 0.01))).normalize();
    const out = new THREE.Vector3(tangent.y, -tangent.x, 0);
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const v = centre.clone().addScaledVector(out, Math.cos(a) * girth(u));
      v.z += Math.sin(a) * girth(u) * 0.8;
      positions.push(v.x, v.y, v.z);
    }
    if (i < rings)
      for (let j = 0; j < sides; j++) {
        const a = i * sides + j;
        const b = i * sides + ((j + 1) % sides);
        index.push(a, a + sides, b, b, a + sides, b + sides);
      }
    if (i % 3 === 1 && i > 6) {
      // two rows of the little lamps along her flank
      for (const [side, lift] of [[0.62, 0.78], [-0.05, 1.0]]) {
        const v = centre.clone().addScaledVector(out, side * girth(u));
        lights.push(v.x, v.y, v.z + lift * girth(u) * 0.8 + 0.05);
      }
    }
  }
  // flukes
  const tip = spine(1);
  const along = spine(1).sub(spine(0.97)).normalize();
  const across = new THREE.Vector3(along.y, -along.x, 0);
  const at = (f: number, w: number) => tip.clone().addScaledVector(along, f).addScaledVector(across, w);
  const base = positions.length / 3;
  for (const v of [at(-0.1, 0), at(1.3, 1.15), at(0.7, 0), at(1.3, -1.15)]) positions.push(v.x, v.y, v.z);
  index.push(base, base + 1, base + 2, base, base + 2, base + 3);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // 0 from across the room, 1 when something brings her closer
  const uniforms = { uTime: U.time, uGlow: U.glow, uClear: { value: 0 } };
  const body = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorld;
        varying vec3 vNormal;
        void main() {
          vec3 p = position * (1.0 + 0.018 * sin(uTime * 0.52));
          vec4 world = modelMatrix * vec4(p, 1.0);
          vWorld = world.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uGlow;
        uniform float uClear;
        varying vec3 vWorld;
        varying vec3 vNormal;
        ${WATER_GLSL}
        void main() {
          vec3 n = normalize(vNormal);
          float facing = abs(dot(n, normalize(cameraPosition - vWorld)));
          float breath = 0.5 + 0.5 * sin(uTime * 0.52);
          vec3 color = vec3(0.004, 0.016, 0.03) + vec3(0.0, 0.01, 0.016) * max(n.y, 0.0);
          color += vec3(0.04, 0.34, 0.46) * pow(1.0 - facing, 1.6) * (0.5 + breath * 0.4) * uGlow;
          vec3 sea = waterColor(normalize(vWorld - cameraPosition));
          gl_FragColor = vec4(mix(sea, underwater(color, vWorld, 0.011), 0.22 + 0.78 * uClear), 1.0);
        }`,
    }),
  );
  const lamps = new THREE.BufferGeometry();
  lamps.setAttribute("position", new THREE.Float32BufferAttribute(lights, 3));
  const glints = new THREE.Points(
    lamps,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uHeight: viewportHeight },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uHeight;
        uniform float uGlow;
        uniform float uClear;
        varying float vPulse;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position * (1.0 + 0.018 * sin(uTime * 0.52)), 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = 0.3 * uHeight / -mv.z;
          // a slow wave of light runs along her as she breathes
          float wave = 0.5 + 0.5 * sin(uTime * 0.52 - (atan(position.y, position.x) + 2.5) * 1.1);
          vPulse = (0.35 + wave * wave * wave * 1.7) * uGlow * (0.14 + 0.86 * uClear);
        }`,
      fragmentShader: /* glsl */ `
        varying float vPulse;
        void main() {
          float a = smoothstep(1.0, 0.0, length(gl_PointCoord - 0.5) * 2.0);
          gl_FragColor = vec4(vec3(0.25, 0.9, 0.8) * a * a * vPulse, 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  body.frustumCulled = glints.frustumCulled = false;
  group.add(body, glints);
  group.position.set(10.2, 1.3, -31);
  group.lookAt(-0.35, 4.5, -2.55);
  return { group, clear: uniforms.uClear };
}

export function createOcean() {
  const group = new THREE.Group();
  const water = new THREE.Mesh(
    new THREE.SphereGeometry(95, 40, 24),
    new THREE.ShaderMaterial({
      uniforms: { uTime: U.time },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorld;
        ${NOISE_GLSL}
        ${WATER_GLSL}
        void main() {
          vec3 dir = normalize(vWorld - cameraPosition);
          float murk = fbm3(dir * 3.0 + vec3(uTime * 0.012, 0.0, uTime * 0.007));
          gl_FragColor = vec4(waterColor(dir) * (0.55 + murk * 0.9), 1.0);
        }`,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  water.renderOrder = -10;
  const ping = pingShell();
  ping.visible = false;
  const asleep = sleeper();
  group.add(water, terrain(), corals(), tubeWorms(), sill(), landmarks(), snow(), plankton(), ventSmoke(), seaPens(), ping, asleep.group);
  return {
    group,
    sleeper: asleep.group,
    /** Field of view in degrees: the narrower, the better she can be made out. */
    focus(fov: number) {
      asleep.clear.value = smooth(56, 34, fov);
    },
    update() {
      const r = U.ping.value;
      ping.visible = r > 0 && r < 45;
      ping.scale.setScalar(Math.max(r, 0.01));
    },
  };
}
