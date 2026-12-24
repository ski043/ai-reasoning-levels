import * as T from "three";
import {
  ball,
  basic,
  box,
  cylinder,
  group,
  mesh,
  Parent,
  randomSequence,
  TAU,
  torus,
  tube,
  vec,
} from "./forms";
import { contact, lamp } from "./cabin";
import { Finishes } from "./finishes";

function cushion(p: Parent, mat: T.Material, trim: T.Material, w: number, h: number, d: number) {
  const g = group(p);
  const shape = new T.SphereGeometry(1, 60, 34);
  const pos = shape.attributes.position;
  function at(x: number, y: number, z: number) {
    const power = (n: number, f: number) => Math.sign(n) * Math.pow(Math.abs(n), f);
    const a = power(x, 0.44),
      b = power(y, 0.49),
      c = power(z, 0.67);
    const crease =
      0.08 * Math.cos(a * 21 + b * 3) * Math.pow(Math.abs(b), 5) +
      0.077 * Math.sin(b * 18 + a) * Math.pow(Math.abs(a), 5);
    return vec(
      a * w * 0.5 * (1 + 0.066 * b * b),
      b * h * 0.5 * (1 + 0.11 * a * a),
      c * d * 0.5 * (1 + crease) + 0.04 * Math.sin(5 * a) * b * b,
    );
  }
  for (let i = 0; i < pos.count; i++) {
    const pt = at(pos.getX(i), pos.getY(i), pos.getZ(i));
    pos.setXYZ(i, pt.x, pt.y, pt.z);
  }
  shape.computeVertexNormals();
  mesh(g, shape, mat);
  const seam = Array.from({ length: 64 }, (_, i) =>
    at(Math.sin((i * TAU) / 64), Math.cos((i * TAU) / 64), 0),
  );
  tube(g, trim, seam, 0.012, true, 84);
  return g;
}

function bed(p: Parent, m: Finishes, map: T.Texture) {
  const g = group(p, -2.82, 0, 0.13);
  contact(g, map, 0, 0.02, 6.41, 5.4, 1);
  contact(g, map, 1.05, 0.06, 3.71, 4.87, 0.9);
  box(g, m.deep, 0, 0.14, 0, 3.69, 0.25, 2.89, 0.119);
  box(g, m.strip, 0, 0.257, 0, 3.763, 0.044, 2.965, 0.021);
  box(g, m.walnut, 0, 0.395, 0, 3.93, 0.277, 3.124, 0.119);
  box(g, m.gold, 0, 0.507, 0, 3.921, 0.038, 3.124, 0.018);
  box(g, m.pearl, 0, 0.703, 0, 3.74, 0.382, 2.919, 0.207, 5);
  box(g, m.mahogany, -1.898, 1.094, 0, 0.284, 2.187, 3.51, 0.138);
  box(g, m.gold, -1.74, 1.119, 0, 0.109, 1.958, 3.32, 0.051);
  for (let i = 0; i < 10; i++) {
    box(g, m.velvet, -1.657, 1.28, -1.41 + i * 0.313, 0.204, 1.48, 0.311, 0.1, 5);
  }
  for (const dir of [-1, 1]) {
    const a = cushion(g, m.cream, m.piping, 1.36, 0.99, 0.51);
    a.position.set(-1.19, 1.29, dir * 0.745);
    a.rotation.order = "YXZ";
    a.rotation.set(-0.48, Math.PI / 2 + dir * 0.11, dir * 0.062);
    const b = cushion(g, m.pearl, m.cream, 1.19, 0.82, 0.46);
    b.position.set(-0.81, 1.17, dir * 0.701);
    b.rotation.order = "YXZ";
    b.rotation.set(-0.73, Math.PI / 2 - dir * 0.17, dir * 0.03);
    const c = cushion(g, m.aqua, m.piping, 0.705, 0.69, 0.29);
    c.position.set(-0.46, 1.23, dir * 0.66);
    c.rotation.order = "YXZ";
    c.rotation.set(-0.45, Math.PI / 2 + dir * 0.23, dir * 0.12);
  }
  const pillow = cushion(g, m.ochre, m.piping, 0.86, 0.44, 0.31);
  pillow.position.set(-0.163, 1.158, -0.04);
  pillow.rotation.order = "YXZ";
  pillow.rotation.set(-0.32, 1.62, 0.02);
  // The duvet turns down at the edges and falls over the sides of the mattress.
  function drape(mat: T.Material, left: number, right: number, height: number, quilt = false) {
    const seg = quilt ? 78 : 44,
      rows = 116;
    const geo = new T.PlaneGeometry(1, 1, seg, rows);
    const pos = geo.attributes.position;
    const cl = [];
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= seg; i++) {
        const v = j / rows,
          u = i / seg;
        let x = left + (right - left) * u;
        let z = (v - 0.5) * 3.95;
        const k = Math.abs(z);
        const side = Math.max(0, k - 1.43),
          end = Math.max(0, x - 1.756);
        const off = Math.max(side, end);
        const stitch =
          Math.pow(Math.cos(z * 10.25 + x * 7.4), 22) + Math.pow(Math.cos(z * 10.25 - x * 7.4), 22);
        const folds =
          0.018 * Math.sin(x * 11 + z * 3) +
          0.015 * Math.cos(z * 9 + x * 7) +
          0.008 * Math.cos(x * 21 + z * 7);
        const y = height - Math.sqrt(0.022 + off * off) + 0.148 + folds - (quilt ? 0.011 * stitch : 0);
        x -= end * 0.72 - 0.023 * Math.sin(z * 12) * end - (height - 1) * 0.64;
        z = Math.sign(z) * (k - side * 0.735 + 0.024 * side * Math.sin(12 * x + z) + (height - 1) * 0.72);
        pos.setXYZ(j * (seg + 1) + i, x, y, z);
        const ao = 1 - off * 0.75 - (quilt ? 0.095 * stitch : 0);
        cl.push(ao, ao, ao);
      }
    const finish = mat.clone() as T.MeshStandardMaterial;
    finish.vertexColors = true;
    finish.side = T.DoubleSide;
    geo.setAttribute("color", new T.Float32BufferAttribute(cl, 3));
    geo.computeVertexNormals();
    mesh(g, geo, finish);
  }
  drape(m.cream, -0.67, 1.52, 1.02);
  drape(m.velvet, 0.67, 2.473, 1.074, true);
  for (const x of [0.7, 0.759, 1.52, 1.578]) drape(m.piping, x, x + 0.027, 1.084);
  const fold = box(g, m.pearl, 0.215, 1.002, 0, 0.505, 0.19, 3.206, 0.093, 5);
  fold.rotation.y = 0.017;
  for (const dir of [-1, 1]) {
    const a = group(g, -1.367, 0, 2.078 * dir);
    contact(a, map, 0, 0, 1.86, 1.64);
    cylinder(a, m.deep, 0, 0.12, 0, 0.377, 0.22);
    cylinder(a, m.walnut, 0, 0.46, 0, 0.436, 0.685, 0.419);
    for (const y of [0.159, 0.396, 0.72, 0.785]) torus(a, m.gold, 0, y, 0, 0.431, 0.014, true);
    cylinder(a, m.enamel, 0, 0.819, 0, 0.494, 0.094);
    torus(a, m.gold, 0, 0.866, 0, 0.477, 0.018, true);
    lamp(a, m, map, 0, 0.87, 0, 1.09);
  }
}

function armchair(p: Parent, m: Finishes, map: T.Texture, x: number, z: number, angle: number) {
  const g = group(p, x, 0, z);
  g.rotation.y = angle;
  contact(g, map, 0, 0.07, 3.5, 3);
  cylinder(g, m.deep, 0, 0.114, 0, 0.657, 0.21, 0.727);
  cylinder(g, m.gold, 0, 0.228, 0, 0.743, 0.112, 0.701);
  cylinder(g, m.velvet, 0, 0.375, 0, 0.87, 0.231, 0.754);
  torus(g, m.piping, 0, 0.41, 0, 0.829, 0.019, true);
  const path = [];
  for (let i = 0; i <= 19; i++) {
    const a = (i / 19) * 4.44 - 2.22;
    const x = Math.sin(a) * 0.778,
      z = -Math.cos(a) * 0.759;
    const y = 1.07 + 0.462 * Math.cos(a * 0.96);
    const s = box(g, m.velvet, x, (0.39 + y) / 2, z, 0.312, y - 0.39, 0.354, 0.143, 4);
    s.rotation.y = -a;
    path.push(vec(x, y - 0.029, z));
  }
  tube(g, m.piping, path, 0.022, false, 78);
  ball(g, m.aqua, 0, 0.576, 0.094, 0.76, 0.212, 0.744, 44);
  torus(g, m.piping, 0, 0.577, 0.095, 0.746, 0.011, true);
  const pad = cushion(g, m.ochre, m.piping, 0.729, 0.694, 0.321);
  pad.position.set(-0.127, 1.008, -0.273);
  pad.rotation.set(-0.344, 0.247, -0.18);
  for (let i = 0; i < 2; i++) {
    const j = i ? 1 : -1;
    ball(g, m.velvet, j * 0.648, 0.505, 0.483, 0.164, 0.126, 0.088);
    ball(g, m.gold, j * 0.648, 0.813, 0.534, 0.048);
  }
}

function plant(p: Parent, m: Finishes, map: T.Texture, x: number, z: number, size: number) {
  const g = group(p, x, 0, z);
  g.scale.setScalar(size);
  contact(g, map, 0, 0, 1.99, 1.99);
  cylinder(g, m.enamel, 0, 0.448, 0, 0.468, 0.832, 0.307);
  torus(g, m.gold, 0, 0.846, 0, 0.47, 0.031, true);
  torus(g, m.gold, 0, 0.059, 0, 0.315, 0.031, true);
  cylinder(g, m.deep, 0, 0.861, 0, 0.446, 0.028);
  const rand = randomSequence(54);
  const greens = [0x25714c, 0x34835a, 0x55965a, 0x186a51].map(
    (color) => new T.MeshStandardMaterial({ color, roughness: 0.48, side: T.DoubleSide }),
  );
  for (let i = 0; i < 24; i++) {
    const a = i * 2.4,
      spread = 0.39 + rand() * 0.84;
    const h = 2.7 - 1.44 * spread + 0.7 * rand();
    const geo = new T.PlaneGeometry(1, 1, 6, 24),
      pos = geo.attributes.position;
    const spine = [];
    for (let j = 0; j <= 24; j++) {
      const v = j / 24;
      const k = Math.sin(Math.max(0, (v - 0.21) / 0.79) * Math.PI) ** 0.69;
      const y = 0.8 + h * Math.sin(v * 1.86);
      const z = spread * v ** 1.6;
      if (j % 4 === 0) spine.push(vec(0, y, z + 0.004));
      for (let l = 0; l <= 6; l++) {
        const u = l / 3 - 1;
        pos.setXYZ(
          j * 7 + l,
          u * k * 0.244,
          y + 0.102 * k * u * u + 0.027 * Math.sin(j * 1.96) * u,
          z - 0.094 * k * u * u,
        );
      }
    }
    geo.computeVertexNormals();
    mesh(g, geo, greens[i % 4]).rotation.y = a;
    tube(g, greens[2], spine, 0.009, false, 12, 4).rotation.y = a;
  }
}

function lounge(p: Parent, m: Finishes, map: T.Texture) {
  armchair(p, m, map, 2.827, -0.85, -0.79);
  armchair(p, m, map, 3.5, 3.44, -2.14);
  plant(p, m, map, 4.04, -1.88, 1.13);
  plant(p, m, map, -4.12, 4.79, 1.25);
  const stand = group(p, 2.52, 0, 2.55);
  contact(stand, map, 0, 0, 2.37, 2.37);
  cylinder(stand, m.gold, 0, 0.089, 0, 0.27, 0.157, 0.375);
  cylinder(stand, m.copper, 0, 0.424, 0, 0.058, 0.666, 0.147);
  cylinder(stand, m.walnut, 0, 0.755, 0, 0.587, 0.098);
  torus(stand, m.rim, 0, 0.771, 0, 0.58, 0.023, true);
  cylinder(stand, m.enamel, 0, 0.809, 0, 0.544, 0.014);
  lamp(stand, m, map, 0.21, 0.819, 0.119, 0.69);
  for (let i = 0; i < 3; i++) {
    const book = group(stand, -0.127, 0.852 + i * 0.081, -0.066);
    book.rotation.y = 0.34 * i;
    box(book, m.cream, 0, 0, 0, 0.304, 0.059, 0.4);
    for (const j of [-1, 1]) box(book, i === 1 ? m.mahogany : m.ochre, 0, j * 0.034, 0, 0.326, 0.012, 0.422);
  }
  const side = group(p, 1.446, 0, -0.981);
  contact(side, map, 0, 0, 1.87, 1.67);
  cylinder(side, m.steel, 0, 0.065, 0, 0.352, 0.115, 0.401);
  cylinder(side, m.gold, 0, 0.388, 0, 0.06, 0.652, 0.127);
  cylinder(side, m.walnut, 0, 0.727, 0, 0.536, 0.104);
  torus(side, m.gold, 0, 0.765, 0, 0.53, 0.021, true);
  lamp(side, m, map, 0.152, 0.781, -0.075, 0.598);
  const tea = group(side, -0.179, 0.785, 0.054);
  cylinder(tea, m.cream, 0, 0.019, 0, 0.16, 0.031, 0.101);
  cylinder(tea, m.pearl, 0, 0.118, 0, 0.101, 0.177, 0.079);
  torus(tea, m.gold, 0, 0.203, 0, 0.099, 0.008, true);
  cylinder(tea, m.mahogany, 0, 0.201, 0, 0.092, 0.004);
  torus(tea, m.pearl, 0.106, 0.123, 0, 0.052, 0.016);
}

export function furniture(p: Parent, m: Finishes, map: T.Texture) {
  bed(p, m, map);
  lounge(p, m, map);
}
