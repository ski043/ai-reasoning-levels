import * as T from "three";
import { basic, group, Kit, Parent, PI, rng, TAU, V } from "./craft";
import type { Textiles } from "./textiles";

export function drape(
  k: Kit,
  p: Parent,
  f: Textiles,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  pull: number,
) {
  const g = group(p, x, y, z);
  const shape = (u: number, v: number, offset = 0) => {
    const gather = Math.exp(-(((v - 0.69) * 6) ** 2));
    return V(
      (u - 0.5) * w * (1 - 0.64 * gather) + gather * pull + 0.037 * Math.cos(v * 5 + u * 6),
      (1 - v) * h + 0.042 * Math.cos(u * 33) * v,
      Math.sin(u * 36 + v * 0.7) * (0.073 - 0.025 * gather) +
        Math.cos(u * 68 - v * 2) * 0.024 +
        Math.sin(v * PI * 2) * 0.083 +
        offset,
    );
  };
  const geo = new T.PlaneGeometry(1, 1, 70, 32),
    pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const v = shape(pos.getX(i) + 0.5, 0.5 - pos.getY(i));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  f.velvet.side = T.DoubleSide;
  k.mesh(g, geo, f.velvet);
  for (const u of [0.025, 0.975]) {
    k.tube(
      g,
      k.gold,
      Array.from({ length: 33 }, (_, i) => shape(u, i / 32, 0.011)),
      0.014,
      42,
    );
  }
  for (const v of [0.675, 0.69, 0.705]) {
    k.tube(
      g,
      k.gold,
      Array.from({ length: 10 }, (_, i) =>
        V(
          (i / 9 - 0.5) * w * 0.48 + pull,
          h * (1 - v) - Math.sin((i / 9) * PI) * 0.04,
          0.11 * Math.sin((i / 9) * PI) + 0.005,
        ),
      ),
      0.023,
    );
  }
  const dx = pull - Math.sign(pull) * 0.16;
  k.tube(
    g,
    k.gold,
    [V(pull, 0.31 * h, 0.079), V(dx, 0.31 * h - 0.13, 0.16), V(dx, 0.31 * h - 0.28, 0.18)],
    0.021,
  );
  k.ball(g, k.gold, dx, 0.31 * h - 0.28, 0.18, 0.048);
  k.cyl(g, k.gold, dx, 0.31 * h - 0.4, 0.18, 0.073, 0.19, 0.025);
}

export function swag(k: Kit, p: Parent, points: T.Vector3[], size = 0.1, lit = true) {
  const random = rng(37561 + points.length),
    path = new T.CatmullRomCurve3(points);
  const n = Math.ceil(path.getLength() / 0.025);
  k.tube(p, 0x0c2f22, points, size * 0.56, Math.ceil(n / 3), 6);
  const red = new T.MeshPhongMaterial({ color: 0xcc152b, specular: 0xffccaa, shininess: 52 });
  const xyz: number[] = [],
    colors: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = path.getPointAt(i / n),
      dir = path.getTangentAt(i / n);
    const side = V(0, 0, 1).cross(dir).normalize(),
      front = dir.clone().cross(side).normalize();
    for (let j = 0; j < 9; j++) {
      const angle = (j / 9) * TAU + i * 0.58;
      const leaf = side.clone().multiplyScalar(Math.cos(angle)).addScaledVector(front, Math.sin(angle));
      const end = a
        .clone()
        .addScaledVector(leaf, size * (0.86 + random() * 0.6))
        .addScaledVector(dir, size * (0.18 + random() * 1.4));
      const root = a.clone().addScaledVector(leaf, size * 0.2);
      const c = new T.Color([0x1b5a38, 0x19462e, 0x2b6336, 0x225435, 0x0f301f][~~(random() * 5)]);
      for (const v of [root, end, root.clone().addScaledVector(dir, size * 0.65)]) {
        xyz.push(v.x, v.y, v.z);
        colors.push(c.r, c.g, c.b);
      }
    }
    if (i % 7 === 0) {
      const q = a
        .clone()
        .addScaledVector(front, size * 1.08)
        .addScaledVector(side, size * (random() - 0.5));
      const r = size * (0.32 + random() * 0.23);
      k.ball(p, i % 3 ? red : k.gold, q.x, q.y, q.z, r);
    }
    if (i % 6 === 0 && lit) {
      const q = a
        .clone()
        .addScaledVector(front, size * 1.21)
        .addScaledVector(side, size * (random() - 0.5) * 1.32);
      k.ball(p, k.bright, q.x, q.y, q.z, 0.021);
      if (i % 12 === 0) k.halo(p, q.x, q.y, q.z + 0.02, 0xff9c36, 0.3, 0.65);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  k.mesh(p, geo, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }));
}
export function star(k: Kit, p: Parent, m: T.Material, x: number, y: number, z: number, r: number) {
  const shape = new T.Shape();
  for (let i = 0; i <= 10; i++) {
    const a = (i * PI) / 5,
      s = i % 2 ? 0.45 * r : r;
    if (i) shape.lineTo(Math.sin(a) * s, Math.cos(a) * s);
    else shape.moveTo(0, r);
  }
  return k.mesh(
    p,
    new T.ExtrudeGeometry(shape, { depth: 0.014, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 }),
    m,
    x,
    y,
    z,
  );
}

export function shell(root: T.Group, k: Kit, f: Textiles) {
  const W = 4.65,
    D = 5.25;
  k.plane(root, f.floor, 0, 0, 0, W * 2, D * 2, -PI / 2);
  const rug = k.mesh(root, new T.CircleGeometry(2.42, 96), f.rug, -0.27, 0.012, 0.97);
  rug.rotation.x = -PI / 2;
  k.cyl(root, 0x80212a, -0.27, 0.005, 0.97, 2.42, 0.01, 2.42, 96);
  k.ring(root, f.walnut, -0.27, 0.008, 0.97, 2.424, 0.012, PI / 2, TAU, 96);
  for (let i = 0; i < 360; i++) {
    const a = (i * PI) / 180;
    k.box(
      root,
      f.linen,
      2.46 * Math.sin(a) - 0.27,
      0.007,
      2.46 * Math.cos(a) + 0.97,
      0.019,
      0.007,
      0.083 + 0.015 * Math.cos(a * 24),
    ).rotation.y = a;
  }
  function wall(x: number, z: number, angle: number, w: number) {
    const side = group(root, x, 0, z, angle);
    k.box(side, f.wall, 0, 2.62, -0.071, w, 5.27, 0.14);
    k.box(side, f.walnut, 0, 0.59, 0.01, w, 1.18, 0.06);
    for (const [y, d, h, mat] of [
      [0.1, 0.13, 0.2, f.trim],
      [0.23, 0.1, 0.05, f.oak],
      [1.07, 0.1, 0.06, k.gold],
      [1.12, 0.14, 0.11, f.walnut],
      [1.2, 0.15, 0.044, f.oak],
      [3.92, 0.24, 0.18, f.walnut],
      [3.8, 0.15, 0.047, k.gold],
      [4.07, 0.3, 0.13, f.oak],
    ] as const) {
      k.box(side, mat, 0, y, d / 2, w, h, d);
    }
    const count = 10;
    for (let i = 0; i < count; i++) {
      const xx = (i + 0.5 - count / 2) * (w / count);
      k.box(side, f.trim, xx, 0.65, 0.045, w / count - 0.11, 0.68, 0.018);
      k.box(side, f.walnut, xx, 0.65, 0.055, w / count - 0.19, 0.59, 0.03);
      for (const dy of [0.31, 0.99]) k.box(side, f.oak, xx, dy, 0.066, w / count - 0.1, 0.026, 0.024);
      for (const s of [-1, 1])
        k.box(side, f.oak, xx + (s * (w / count - 0.1)) / 2, 0.65, 0.065, 0.026, 0.7, 0.024);
    }
    for (let i = 0; i <= 4; i++) {
      const X = w * (i / 4 - 0.5);
      k.box(side, f.walnut, X, 2.51, 0.086, 0.18, 2.65, 0.177);
      k.box(side, k.brass, X, 2.52, 0.176, 0.022, 2.54, 0.013);
    }
    k.shadow(side, 0, 0.015, 0.04, w * 1.89, 1.2, 0.85);
  }
  wall(-W, 0, PI / 2, D * 2);
  wall(W, 0, -PI / 2, D * 2);
  wall(0, D, PI, W * 2);

  const roof = group(root, 0, 3.98, 0);
  const vault = (u: number, z: number) => V(W * Math.cos(u * PI), 1.28 * Math.sin(u * PI), z);
  const count = 32;
  for (let i = 0; i < count; i++) {
    const a = vault(i / count, 0),
      b = vault((i + 1) / count, 0),
      o = a.clone().lerp(b, 0.5);
    if (Math.abs(i + 0.5 - 16) < 5) {
      if (i % 2 === 1) {
        k.box(roof, f.trim, a.x, a.y, 0, 0.079, 0.083, D * 2);
        k.box(roof, k.brass, a.x, a.y - 0.041, 0, 0.031, 0.018, D * 2);
      }
      continue;
    }
    k.box(roof, i % 2 ? f.walnut : f.trim, o.x, o.y, 0, a.distanceTo(b) + 0.015, 0.105, D * 2).rotation.z =
      Math.atan2(b.y - a.y, b.x - a.x);
  }
  for (const side of [-1, 1]) {
    const a = vault(16 / 32 + (side * 5) / 32, 0);
    k.box(roof, f.trim, a.x, a.y, 0, 0.16, 0.173, 2 * D);
    k.box(roof, k.brass, a.x, a.y - 0.084, 0, 0.06, 0.026, 2 * D);
  }
  for (let z = -D; z <= D; z += D / 2) {
    const pts = Array.from({ length: 33 }, (_, i) => vault(i / 32, z));
    k.tube(roof, f.trim, pts, 0.161, 48, 8);
    k.tube(
      roof,
      k.brass,
      pts.map((v) => v.clone().add(V(0, -0.134, 0))),
      0.035,
      48,
    );
  }
  // The broad arch and brass astragals leave the middle of the view uninterrupted.
  const arch = group(root, 0, 0, -D + 0.1);
  k.box(arch, f.walnut, 0, 0.244, -0.02, W * 2, 0.49, 0.33);
  k.box(arch, f.oak, 0, 0.47, 0.045, W * 2, 0.123, 0.57, 0.037);
  k.box(arch, k.gold, 0, 0.4, 0.262, W * 2, 0.032, 0.035);
  k.box(arch, k.brass, 0, 0.12, 0.15, W * 2, 0.05, 0.035);
  const radius = 3.35,
    y0 = 1.43;
  const shape = new T.Shape();
  shape.moveTo(-W, 3.98);
  shape.lineTo(-W, y0);
  shape.lineTo(-radius, y0);
  shape.absarc(0, y0, radius, PI, 0, true);
  shape.lineTo(W, y0);
  shape.lineTo(W, 3.98);
  for (let i = 0; i <= 64; i++) {
    const q = vault(i / 64, 0);
    shape.lineTo(q.x, 3.98 + q.y);
  }
  k.mesh(
    arch,
    new T.ExtrudeGeometry(shape, { depth: 0.19, bevelEnabled: false, curveSegments: 60 }),
    f.walnut,
    0,
    0,
    -0.105,
  );
  for (const s of [-1, 1]) {
    k.box(arch, f.trim, (s * (radius + W)) / 2, 0.93, 0, W - radius, 1.08, 0.2);
    k.box(arch, f.walnut, s * radius, 1.02, 0.01, 0.24, 1.23, 0.28);
    k.box(arch, k.gold, s * (radius - 0.08), 0.99, 0.143, 0.02, 0.92, 0.02);
    for (const h of [0.62, 1.41, 1.52]) k.box(arch, k.gold, s * radius, h, 0.02, 0.36, 0.075, 0.38);
    drape(k, arch, f, s * 3.56, 0.06, 0.65, 2.02, 3.96, s * 0.29);
    k.rod(arch, k.gold, V(s * 2.35, 4.03, 0.65), V(s * 4.5, 4.03, 0.65), 0.035);
    k.ball(arch, k.gold, s * 2.34, 4.03, 0.65, 0.091);
  }
  for (const [r, t, m] of [
    [3.36, 0.126, f.trim],
    [3.46, 0.036, k.brass],
    [3.28, 0.035, k.gold],
    [3.19, 0.038, f.trim],
    [2.86, 0.032, k.brass],
    [2.82, 0.021, f.trim],
  ] as const) {
    k.ring(arch, m, 0, y0, 0.025, r, t, 0, PI, 88);
  }
  for (let j = 0; j < 25; j++) {
    const a = (PI * j) / 24,
      point = (r: number) => V(Math.cos(a) * r, Math.sin(a) * r + y0, 0.042);
    k.rod(arch, k.brass, point(2.86), point(3.28), 0.019);
    const q = point(3.07);
    k.ball(arch, k.gold, q.x, q.y, 0.07, 0.053, 0.053, 0.034);
  }
  for (const x of [-2.81, -1.57, 1.57, 2.81]) {
    const h = Math.sqrt(2.85 ** 2 - x * x) + y0;
    k.box(arch, f.trim, x, (h + 0.48) / 2, 0, 0.071, h - 0.45, 0.095);
    k.box(arch, k.brass, x, (h + 0.48) / 2, 0.055, 0.017, h - 0.45, 0.025);
  }
  k.box(arch, f.trim, 0, 0.87, 0, radius * 2, 0.057, 0.095);
  k.box(arch, k.brass, 0, 0.87, 0.055, radius * 2, 0.017, 0.021);
  const glass = new T.MeshBasicMaterial({
    color: 0x8adaff,
    blending: T.AdditiveBlending,
    opacity: 0.035,
    transparent: true,
    depthWrite: false,
  });
  k.plane(arch, glass, 0, 2.62, -0.14, 6.75, 4.35);
  const garland = Array.from({ length: 41 }, (_, i) => {
    const a = (i * PI) / 40;
    return V(Math.cos(a) * 3.52, y0 + Math.sin(a) * 3.48, 0.19);
  });
  swag(k, arch, garland, 0.14);
  const stars = basic(0xffd47b);
  for (const x of [-2.47, -2.16, -1.85, -1.22, 1.22, 1.85, 2.16, 2.47]) {
    const y = y0 + Math.sqrt(2.81 ** 2 - x * x),
      drop = 0.27 + Math.cos(x * 15) * 0.16;
    k.rod(arch, k.gold, V(x, y, 0.02), V(x, y - drop, 0.02), 0.006);
    star(k, arch, stars, x, y - drop - 0.076, 0.026, 0.099);
    k.halo(arch, x, y - drop - 0.076, 0.07, 0xffae44, 0.56, 0.5);
  }
  k.shadow(root, 0, 0.018, -5.11, 13, 1.12, 0.9);
}
