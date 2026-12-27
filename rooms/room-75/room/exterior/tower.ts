/** The tower itself and its balcony high above the square. */
import * as THREE from "three";
import type { BuildContext } from "../context";
import { Batch, box, compound, cyl, extrude, lathe, rbox, rod, sphere, torus } from "../geom";
import { BALCONY, GROUND_Y, SUITE } from "../layout";
import { canvas, fbm, glow, toTexture } from "../textures";
import { mulberry32, range, smoothstep } from "../util/random";
import { sky } from "./shared";

const { halfW: W, halfD: D, wall: T } = SUITE;

export function buildTower(ctx: BuildContext) {
  const { scene, mats } = ctx;
  const b = new Batch();
  const outerW = W + T;
  const outerD = D + T;

  // Shaft down to the square, with cornices and corner pilasters.
  const height = -GROUND_Y - 0.3;
  b.add(mats.stoneDark, box(outerW * 2, height, outerD * 2), { p: [0, -0.3 - height / 2, 0], uv: 2.6 });
  for (const y of [-0.3, -7, -15, -24]) {
    b.add(mats.stone, box(outerW * 2 + 0.5, 0.45, outerD * 2 + 0.5), { p: [0, y - 0.22, 0], uv: 2 });
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.add(mats.stone, box(0.6, height, 0.6), { p: [sx * outerW, -0.3 - height / 2, sz * outerD], uv: 1.4 });
      b.add(mats.stone, box(0.42, 4.6, 0.42), { p: [sx * outerW, 2.2, sz * outerD], uv: 1.4 });
      b.add(mats.stone, cyl(0, 0.34, 0.9, 4), { p: [sx * outerW, 4.95, sz * outerD], r: [0, Math.PI / 4, 0], uv: 1 });
    }
  }

  // Steep slate roof, snowed over, with the belfry spire.
  const eave = 4.3;
  const ridge = 7.5;
  const overhang = outerW + 0.3;
  const slope = Math.hypot(ridge - eave, overhang);
  const pitch = Math.atan2(ridge - eave, overhang);
  for (const side of [-1, 1]) {
    b.add(mats.snow, box(slope, 0.12, outerD * 2 + 0.5), {
      p: [(side * overhang) / 2, (eave + ridge) / 2, 0],
      r: [0, 0, -side * pitch],
      uv: 3,
    });
    b.add(mats.iron, box(slope + 0.05, 0.1, 0.1), {
      p: [(side * overhang) / 2, (eave + ridge) / 2 - 0.08, -outerD - 0.3],
      r: [0, 0, -side * pitch],
    });
  }
  const gableCap = new THREE.Shape();
  gableCap.moveTo(-outerW, 4.15);
  gableCap.lineTo(0, 5.78);
  gableCap.lineTo(outerW, 4.15);
  gableCap.lineTo(outerW, 4.36);
  gableCap.lineTo(0, 7.4);
  gableCap.lineTo(-outerW, 4.36);
  gableCap.closePath();
  for (const z of [-outerD + 0.06, outerD - 0.06]) b.add(mats.stoneDark, extrude(gableCap, 0.1), { p: [0, 0, z], uv: 2 });
  b.add(mats.stone, cyl(0.75, 0.85, 1.5, 8), { p: [0, 7.7, 0], uv: 1 });
  b.add(mats.snow, cyl(0, 0.95, 3.4, 8), { p: [0, 10.1, 0], uv: 2 });
  b.add(mats.brassAged, cyl(0.03, 0.03, 1.2, 8), { p: [0, 12.3, 0] });
  b.add(mats.gold, sphere(0.14, 16, 12), { p: [0, 11.95, 0] });
  b.add(mats.gold, box(0.9, 0.05, 0.02), { p: [0, 12.75, 0] });
  b.add(mats.gold, cyl(0, 0.09, 0.24, 8), { p: [0.55, 12.75, 0], r: [0, 0, -Math.PI / 2] });
  b.build(scene);

  buildIcicles(ctx);
  buildTowerWindows(ctx);
  buildBalcony(ctx);
}

function buildIcicles(ctx: BuildContext) {
  const rand = mulberry32(3);
  const ice = new THREE.MeshStandardMaterial({
    color: 0xbcd6ff,
    roughness: 0.08,
    metalness: 0.3,
    transparent: true,
    opacity: 0.6,
    emissive: 0x0a1630,
  });
  const cone = new THREE.ConeGeometry(1, 1, 6).rotateX(Math.PI).translate(0, -0.5, 0);
  const spots: THREE.Matrix4[] = [];
  const add = (x: number, y: number, z: number) => {
    const len = range(rand, 0.07, 0.34) * (rand() < 0.08 ? 1.8 : 1);
    spots.push(
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion(),
        new THREE.Vector3(range(rand, 0.012, 0.028), len, range(rand, 0.012, 0.028)),
      ),
    );
  };
  for (let z = -D - T - 0.2; z < D; z += range(rand, 0.05, 0.14)) add(W + T + 0.28, 4.24, z);
  for (let x = -W - T; x < W + T; x += range(rand, 0.09, 0.3)) add(x, -0.55, -D - T - 0.24);
  const mesh = new THREE.InstancedMesh(cone, ice, spots.length);
  spots.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.frustumCulled = false;
  ctx.scene.add(mesh);
}

/** Little lit windows down the shaft, seen when leaning over the rail. */
function buildTowerWindows(ctx: BuildContext) {
  const rand = mulberry32(14);
  const lit = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 0.95, 0.36) });
  const dark = new THREE.MeshBasicMaterial({ color: 0x0b1024 });
  const pane = new THREE.PlaneGeometry(0.55, 1.05);
  const add = (x: number, y: number, z: number, ry: number) => {
    const w = new THREE.Mesh(pane, rand() < 0.42 ? lit : dark);
    w.position.set(x, y, z);
    w.rotation.y = ry;
    ctx.scene.add(w);
  };
  for (let floor = 0; floor < 7; floor++) {
    const y = -3.4 - floor * 4.1;
    for (const x of [-3.2, 0, 3.2]) add(x, y, -D - T - 0.012, Math.PI);
    for (const z of [-2.6, 0.2, 2.8]) add(W + T + 0.012, y, z, Math.PI / 2);
  }
}

function buildBalcony(ctx: BuildContext) {
  const { scene, mats } = ctx;
  const { x0, x1, z0, z1 } = BALCONY;
  const b = new Batch();

  // Stone deck, wrapping the north-east corner.
  b.add(mats.stone, box(x1 - x0, 0.26, z1 - z0), { p: [(x0 + x1) / 2, -0.14, (z0 + z1) / 2], uv: 1.3 });
  b.add(mats.stone, box(0.4, 0.26, -D - T - z0), { p: [x0 - 0.2, -0.14, (z0 - D - T) / 2], uv: 1.3 });
  for (const z of [z0 + 0.3, -4.4, -2.2, 0, z1 - 0.25]) {
    b.add(mats.stoneDark, box(2.1, 0.22, 0.28), { p: [W + T + 1.05, -0.38, z], uv: 1 });
    b.add(mats.stoneDark, box(1.3, 0.34, 0.24), { p: [W + T + 0.6, -0.66, z], uv: 1 });
    b.add(mats.stoneDark, box(0.55, 0.4, 0.2), { p: [W + T + 0.24, -1.02, z], uv: 1 });
  }

  // Wrought-iron railing.
  const rail = (ax: number, az: number, bx: number, bz: number) => {
    const length = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(bx - ax, bz - az);
    const mid: [number, number, number] = [(ax + bx) / 2, 0, (az + bz) / 2];
    const part = compound(b, mid, yaw);
    part(mats.iron, box(0.07, 0.045, length), { p: [0, 1.06, 0] });
    part(mats.brassAged, cyl(0.022, 0.022, length, 10), { p: [0, 1.105, 0], r: [Math.PI / 2, 0, 0] });
    part(mats.iron, box(0.03, 0.025, length), { p: [0, 0.88, 0] });
    part(mats.iron, box(0.03, 0.025, length), { p: [0, 0.14, 0] });
    part(mats.snow, rbox(0.06, 0.035, length - 0.05, 0.015), { p: [0, 1.135, 0], uv: 1 });
    const count = Math.round(length / 0.13);
    for (let i = 0; i <= count; i++) {
      const z = -length / 2 + (i / count) * length;
      part(mats.iron, box(0.016, 0.9, 0.016), { p: [0, 0.6, z] });
      if (i % 4 === 2) {
        part(mats.iron, torus(0.11, 0.01, 6, 24), { p: [0, 0.52, z], r: [0, Math.PI / 2, 0] });
        part(mats.brassAged, sphere(0.026, 8, 6), { p: [0, 0.97, z] });
      }
    }
  };
  const post = (x: number, z: number) => {
    b.add(mats.iron, box(0.085, 1.16, 0.085), { p: [x, 0.58, z] });
    b.add(mats.brassAged, sphere(0.062, 16, 12), { p: [x, 1.2, z] });
  };
  const e = x1 - 0.07;
  const n = z0 + 0.07;
  const s = z1 - 0.07;
  rail(e, n, e, s);
  rail(x0 - 0.33, n, e, n);
  rail(x0, s, e, s);
  rail(x0 - 0.33, n, x0 - 0.33, -D - T - 0.03);
  for (const [px, pz] of [
    [e, n],
    [e, s],
    [e, -2.85],
    [x0 - 0.33, n],
    [x0 - 0.33, -D - T - 0.05],
    [x0 + 0.02, s],
  ]) {
    post(px, pz);
  }

  // Bistro table and two chairs.
  const tx = 7.12;
  const tz = -0.42;
  b.add(mats.iron, cyl(0.33, 0.33, 0.025, 40), { p: [tx, 0.72, tz] });
  b.add(mats.snow, cyl(0.29, 0.31, 0.018, 32), { p: [tx + 0.015, 0.74, tz], uv: 1 });
  b.add(mats.iron, cyl(0.028, 0.028, 0.72, 10), { p: [tx, 0.36, tz] });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    b.add(mats.iron, rod([tx, 0.12, tz], [tx + Math.cos(a) * 0.28, 0.01, tz + Math.sin(a) * 0.28], 0.016));
  }
  for (const [cx, cz, yaw] of [
    [tx - 0.05, tz - 0.62, 0.1],
    [tx - 0.62, tz + 0.12, 1.75],
  ]) {
    const chair = compound(b, [cx, 0, cz], yaw);
    chair(mats.iron, cyl(0.2, 0.2, 0.025, 24), { p: [0, 0.45, 0] });
    chair(mats.velvetRed, cyl(0.18, 0.19, 0.035, 24), { p: [0, 0.475, 0] });
    for (const lx of [-0.13, 0.13]) {
      for (const lz of [-0.13, 0.13]) chair(mats.iron, cyl(0.012, 0.012, 0.45, 8), { p: [lx, 0.225, lz], r: [lz * 0.5, 0, -lx * 0.5] });
      chair(mats.iron, cyl(0.012, 0.012, 0.42, 8), { p: [lx * 1.15, 0.66, -0.17], r: [-0.12, 0, 0] });
    }
    chair(mats.iron, torus(0.15, 0.012, 6, 28, Math.PI), { p: [0, 0.86, -0.2] });
    chair(mats.iron, torus(0.075, 0.008, 6, 24), { p: [0, 0.72, -0.19] });
  }
  ctx.obstacles.push({ x0: tx - 0.36, x1: tx + 0.36, z0: tz - 0.36, z1: tz + 0.36 });
  ctx.obstacles.push({ x0: tx - 0.82, x1: tx - 0.42, z0: tz - 0.1, z1: tz + 0.34 });
  ctx.obstacles.push({ x0: tx - 0.25, x1: tx + 0.15, z0: tz - 0.82, z1: tz - 0.42 });

  // A little fir in a tub, dressed for the night.
  const fx = 7.4;
  const fz = 0.38;
  b.add(mats.walnutDark, cyl(0.21, 0.17, 0.32, 18), { p: [fx, 0.16, fz] });
  b.add(mats.brassAged, torus(0.205, 0.012, 6, 36), { p: [fx, 0.29, fz], r: [Math.PI / 2, 0, 0] });
  const needle = new THREE.MeshStandardMaterial({ color: 0x0d3324, roughness: 0.95 });
  for (let i = 0; i < 4; i++) {
    const r = 0.34 - i * 0.065;
    b.add(needle, cyl(0, r, 0.42, 14), { p: [fx, 0.55 + i * 0.22, fz] });
    b.add(mats.snow, cyl(0, r * 0.62, 0.15, 14), { p: [fx, 0.66 + i * 0.22, fz], uv: 1 });
  }
  b.add(mats.gold, extrude(star(0.075, 0.033), 0.02), { p: [fx, 1.5, fz], r: [0, Math.PI / 2, 0] });
  ctx.obstacles.push({ x0: fx - 0.3, x1: fx + 0.3, z0: fz - 0.3, z1: fz + 0.3 });

  // Snow drifted against the railing.
  const rand = mulberry32(44);
  const drift = sphere(1, 24, 12);
  const points = drift.getAttribute("position");
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i);
    const z = points.getZ(i);
    const a = Math.atan2(z, x);
    const lump = 1 + 0.2 * Math.sin(3 * a + 1.3) + 0.13 * Math.sin(5 * a + 0.4);
    points.setXYZ(i, x * lump, points.getY(i), z * lump);
  }
  drift.computeVertexNormals();
  const addDrift = (x: number, z: number, sx: number, sz: number, h: number) =>
    b.add(mats.snow, drift, { p: [x, -h * 0.45, z], s: [sx, h, sz], r: [0, range(rand, -0.25, 0.25), 0], uv: 1 });
  for (let z = z0 + 0.4; z < z1 - 0.3; z += range(rand, 0.3, 0.5)) {
    addDrift(x1 - 0.14, z, range(rand, 0.1, 0.17), range(rand, 0.25, 0.42), range(rand, 0.05, 0.1));
  }
  for (let x = x0; x < x1 - 0.3; x += range(rand, 0.3, 0.5)) {
    addDrift(x, z0 + 0.14, range(rand, 0.25, 0.42), range(rand, 0.09, 0.16), range(rand, 0.05, 0.11));
  }
  b.build(scene);

  buildDeckSnow(ctx);
  buildLanterns(ctx);
  buildFairyLights(ctx, e, n, s);
  buildTelescopeStand(ctx);
}

function star(outer: number, inner: number) {
  const s = new THREE.Shape();
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? inner : outer;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}

/**
 * A dusting over the whole deck, deeper toward the railing, with the prints of
 * someone small who has already been out to look.
 */
function buildDeckSnow(ctx: BuildContext) {
  const { x1, z0, z1 } = BALCONY;
  const x0 = BALCONY.x0 - 0.33;
  const width = x1 - x0;
  const depth = z1 - z0;
  const perMetre = 96;
  const [c, g] = canvas(Math.round(width * perMetre), Math.round(depth * perMetre));
  const drifts = fbm(31, 4, 5);
  const grain = fbm(57, 64, 2);

  const walk = new THREE.CatmullRomCurve3(
    [
      [5.75, -1.9],
      [6.1, -2.45],
      [6.35, -3.1],
      [6.55, -3.8],
      [6.5, -4.5],
      [6.2, -5.1],
      [5.75, -5.45],
      [5.35, -5.6],
    ].map(([x, z]) => new THREE.Vector3(x, 0, z)),
  );
  const prints = Array.from({ length: 18 }, (_, i) => {
    const t = i / 17;
    const p = walk.getPoint(t);
    const along = walk.getTangent(t);
    const side = i % 2 ? 0.075 : -0.075;
    return { x: p.x - along.z * side, z: p.z + along.x * side, dx: along.x, dz: along.z };
  });

  const image = g.createImageData(c.width, c.height);
  for (let py = 0; py < c.height; py++) {
    const z = z0 + py / perMetre;
    for (let px = 0; px < c.width; px++) {
      const x = x0 + px / perMetre;
      if (x < BALCONY.x0 && z > -(SUITE.halfD + SUITE.wall)) continue; // inside the tower wall
      const edge = Math.max(0, Math.min(x1 - x, z - z0, z1 - z));
      const n = drifts((x / 3) % 1, (((z / 3) % 1) + 1) % 1);
      let cover = smoothstep(0.42, 0.66, n + 0.42 * Math.exp(-edge * 3.4));
      let shade = 0.86 + grain(((x * 2) % 1), ((((z * 2) % 1) + 1) % 1)) * 0.2;
      for (const print of prints) {
        const ox = x - print.x;
        const oz = z - print.z;
        if (ox * ox + oz * oz > 0.03) continue;
        const along = ox * print.dx + oz * print.dz;
        const across = ox * print.dz - oz * print.dx;
        const sole = ((along - 0.028) / 0.075) ** 2 + (across / 0.045) ** 2;
        const heel = ((along + 0.078) / 0.036) ** 2 + (across / 0.034) ** 2;
        if (sole < 1 || heel < 1) {
          cover = Math.min(cover, 0.28);
          shade *= 0.55;
        }
      }
      const i = (py * c.width + px) * 4;
      image.data[i] = 196 * shade;
      image.data[i + 1] = 208 * shade;
      image.data[i + 2] = 236 * shade;
      image.data[i + 3] = cover * 238;
    }
  }
  g.putImageData(image, 0, 0);

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      map: toTexture(c, { repeat: false }),
      transparent: true,
      depthWrite: false,
      roughness: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    }),
  );
  mesh.position.set((x0 + x1) / 2, 0.004, (z0 + z1) / 2);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  ctx.scene.add(mesh);
}

function buildLanterns(ctx: BuildContext) {
  const { scene, mats } = ctx;
  const b = new Batch();
  const glassMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.35, 0.5), transparent: true, opacity: 0.85 });
  const spots: [number, number, number][] = [
    [W + T + 0.17, 2.4, -0.62],
    [W + T + 0.17, 2.4, -3.38],
  ];
  const sprites: THREE.SpriteMaterial[] = [];
  const map = glow();
  for (const [x, y, z] of spots) {
    b.add(mats.iron, box(0.18, 0.028, 0.028), { p: [x - 0.08, y + 0.2, z] });
    b.add(mats.iron, cyl(0.02, 0.085, 0.07, 6), { p: [x, y + 0.14, z] });
    b.add(mats.iron, cyl(0.06, 0.045, 0.03, 6), { p: [x, y - 0.11, z] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.add(mats.iron, box(0.008, 0.22, 0.008), { p: [x + Math.cos(a) * 0.063, y, z + Math.sin(a) * 0.063] });
    }
    b.add(glassMat, cyl(0.055, 0.042, 0.19, 6), { p: [x, y, z] });
    const material = new THREE.SpriteMaterial({ map, color: 0xffa640, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    const sprite = new THREE.Sprite(material);
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(0.75);
    scene.add(sprite);
    sprites.push(material);
  }
  b.build(scene, { cast: false });
  const light = new THREE.PointLight(0xffa552, 3.4, 7, 1.8);
  light.position.set(W + T + 0.5, 2.3, -1.6);
  scene.add(light);
  ctx.updaters.push(({ t }) => {
    const f = 1 + Math.sin(t * 9.1) * 0.05 + Math.sin(t * 23.7) * 0.04;
    light.intensity = 3.4 * f;
    for (const s of sprites) s.opacity = 0.5 * f;
  });
}

function buildFairyLights(ctx: BuildContext, east: number, north: number, south: number) {
  const positions: number[] = [];
  const colors: number[] = [];
  const string = (ax: number, az: number, bx: number, bz: number) => {
    const length = Math.hypot(bx - ax, bz - az);
    const swags = Math.max(1, Math.round(length / 0.9));
    const points: [number, number, number][] = [];
    const bulbs = swags * 9;
    for (let i = 0; i <= bulbs; i++) {
      const t = i / bulbs;
      const sag = Math.abs(Math.sin(t * swags * Math.PI)) * 0.13;
      const p: [number, number, number] = [ax + (bx - ax) * t, 1.03 - sag, az + (bz - az) * t];
      points.push(p);
      positions.push(p[0], p[1] - 0.012, p[2]);
      colors.push(...(i % 3 === 0 ? [2.6, 1.6, 0.7] : [2.2, 1.2, 0.42]));
    }
    const wire = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p))),
      new THREE.LineBasicMaterial({ color: 0x14140f }),
    );
    ctx.scene.add(wire);
  };
  string(east + 0.04, north, east + 0.04, south);
  string(5.0, north - 0.04, east, north - 0.04);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: { uScale: sky.scale, uTime: sky.time },
    vertexShader: /* glsl */ `
      uniform float uScale, uTime;
      varying vec3 vColor;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float twinkle = 0.82 + 0.18 * sin(uTime * 2.6 + position.x * 31.0 + position.z * 47.0);
        vColor = color * twinkle;
        gl_PointSize = max(0.055 * uScale / -mv.z, 2.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vColor * (smoothstep(0.5, 0.0, d) * 0.35 + smoothstep(0.2, 0.08, d)), 1.0);
      }`,
  });
  ctx.scene.add(new THREE.Points(geometry, material));
}

/** The brass telescope at the far corner. Looking through it is handled by the player. */
export const TELESCOPE = { x: 7.3, z: -5.95, eye: 1.42 };

function buildTelescopeStand(ctx: BuildContext) {
  const { scene, mats } = ctx;
  const b = new Batch();
  const { x, z, eye } = TELESCOPE;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.2;
    b.add(mats.walnut, rod([x + Math.cos(a) * 0.3, 0, z + Math.sin(a) * 0.3], [x, eye - 0.16, z], 0.018));
  }
  b.add(mats.brass, cyl(0.035, 0.035, 0.14, 14), { p: [x, eye - 0.1, z] });
  const dir = new THREE.Vector3(-0.32, 0.1, -1).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const body = lathe(
    [
      [0, -0.34],
      [0.028, -0.34],
      [0.034, -0.2],
      [0.045, -0.19],
      [0.05, 0.28],
      [0.062, 0.3],
      [0.062, 0.4],
      [0.05, 0.4],
    ],
    24,
  );
  b.add(mats.brass, body, { p: [x, eye, z], q });
  b.add(mats.iron, torus(0.052, 0.01, 6, 24), { p: [x + dir.x * 0.05, eye + dir.y * 0.05, z + dir.z * 0.05], q: q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)) });
  b.add(mats.leather, cyl(0.022, 0.026, 0.06, 14), { p: [x - dir.x * 0.36, eye - dir.y * 0.36, z - dir.z * 0.36], q });
  b.build(scene);
  ctx.obstacles.push({ x0: x - 0.24, x1: x + 0.24, z0: z - 0.24, z1: z + 0.24 });
}
