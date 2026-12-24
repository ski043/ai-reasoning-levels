import * as T from "three";
import {
  ball,
  basic,
  box,
  canvasMap,
  cylinder,
  glow,
  group,
  mesh,
  Parent,
  randomSequence,
  TAU,
  torus,
  tube,
  vec,
} from "./forms";
import { gallery } from "./gallery";
import { carpet, Finishes } from "./finishes";

export function contact(
  p: Parent,
  map: T.Texture,
  x: number,
  z: number,
  w: number,
  d: number,
  opacity = 0.94,
  y = 0.028,
) {
  const mat = new T.MeshBasicMaterial({
    color: 0x090309,
    transparent: true,
    map,
    opacity,
    depthWrite: false,
  });
  mesh(p, new T.PlaneGeometry(w, d), mat, x, y, z).rotation.x = -Math.PI / 2;
}
export function lamp(p: Parent, m: Finishes, map: T.Texture, x: number, y: number, z: number, scale = 1) {
  const g = group(p, x, y, z);
  g.scale.setScalar(scale);
  cylinder(g, m.steel, 0, 0.042, 0, 0.23, 0.084);
  torus(g, m.gold, 0, 0.085, 0, 0.209, 0.022, true);
  cylinder(g, m.gold, 0, 0.29, 0, 0.063, 0.46, 0.108);
  ball(g, m.copper, 0, 0.3, 0, 0.128, 0.144, 0.128);
  cylinder(g, m.rim, 0, 0.46, 0, 0.17, 0.055, 0.096);
  cylinder(g, m.deep, 0, 0.51, 0, 0.265, 0.05, 0.237);
  const geo = new T.CylinderGeometry(0.245, 0.28, 0.566, 96, 1);
  const attr = geo.attributes.position;
  for (let i = 0; i < attr.count; i++) {
    const a = Math.atan2(attr.getX(i), attr.getZ(i));
    const k = 1 + Math.cos(a * 48) * 0.003;
    attr.setXYZ(i, attr.getX(i) * k, attr.getY(i), attr.getZ(i) * k);
  }
  mesh(g, geo, m.lamps, 0, 0.804, 0);
  for (let i = 0; i < 24; i++) {
    const a = (i * TAU) / 24;
    cylinder(g, m.rim, 0.248 * Math.cos(a), 0.798, 0.248 * Math.sin(a), 0.003, 0.556, 0.003, 6);
  }
  torus(g, m.gold, 0, 0.54, 0, 0.282, 0.022, true);
  torus(g, m.gold, 0, 1.065, 0, 0.246, 0.021, true);
  cylinder(g, m.gold, 0, 1.1, 0, 0.185, 0.063, 0.26);
  ball(g, m.gold, 0, 1.158, 0, 0.052);
  glow(g, map, 0xff902d, 0, 0.8, 0.34, 2.45, 0.7);
}

function windowWall(p: Parent, m: Finishes) {
  const center = 2.41,
    z = -3.26;
  const count = 192;
  function point(i: number, t: number, depth = 0) {
    const a = (TAU * i) / count;
    const f = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.78);
    return vec(f(Math.cos(a)) * (4.57 + t), center + f(Math.sin(a)) * (2.005 + t), z + depth);
  }
  const outline = new T.Shape();
  outline.moveTo(-5.32, 0);
  outline.lineTo(5.32, 0);
  outline.lineTo(5.32, 4.9);
  outline.lineTo(-5.32, 4.9);
  outline.closePath();
  const hole = new T.Path();
  for (let i = 0; i < count; i++) {
    const v = point(-i, 0.02);
    if (i === 0) hole.moveTo(v.x, v.y);
    else hole.lineTo(v.x, v.y);
  }
  hole.closePath();
  outline.holes.push(hole);
  mesh(p, new T.ShapeGeometry(outline), m.enamel, 0, 0, z - 0.08);
  function band(mat: T.Material, inner: number, outer: number, d1: number, d2: number) {
    const pts = [],
      indices = [],
      uv = [];
    for (let i = 0; i <= count; i++) {
      pts.push(...point(i, inner, d1).toArray(), ...point(i, outer, d2).toArray());
      uv.push((i / count) * 7, 0, (i / count) * 7, 1);
      const j = i * 2;
      if (i < count) indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    mesh(p, geo, mat);
  }
  band(m.steel, -0.05, -0.042, -0.27, 0.025);
  band(m.rim, -0.042, -0.015, 0.025, 0.06);
  band(m.deep, -0.015, 0.011, 0.06, 0.092);
  band(m.strip, 0.011, 0.033, 0.092, 0.095);
  band(m.gold, 0.033, 0.09, 0.095, 0.165);
  band(m.copper, 0.09, 0.22, 0.165, 0.186);
  band(m.gold, 0.22, 0.267, 0.186, 0.171);
  band(m.mahogany, 0.267, 0.34, 0.171, 0.066);
  band(m.rim, 0.34, 0.362, 0.066, 0.095);
  band(m.steel, 0.362, 0.45, 0.095, -0.08);
  for (let i = 0; i < count; i += 3) {
    const pos = point(i, 0.156, 0.189);
    ball(p, m.steel, pos.x, pos.y, pos.z, 0.042, 0.042, 0.014, 10);
    cylinder(p, m.rim, pos.x, pos.y, pos.z + 0.012, 0.029, 0.032, 0.029, 6).rotation.x = Math.PI / 2;
  }

  // A low guard rail and its curved returns frame the base of the glass.
  for (const x of [-3.92, -2.62, -1.31, 0, 1.31, 2.62, 3.92]) {
    cylinder(p, m.gold, x, 0.38, -2.88, 0.026, 0.68);
    cylinder(p, m.copper, x, 0.14, -2.88, 0.06, 0.24, 0.114);
    ball(p, m.gold, x, 0.72, -2.88, 0.052);
  }
  for (const y of [0.57, 0.72]) {
    tube(
      p,
      y > 0.6 ? m.gold : m.steel,
      [vec(-4.28, y, -3.1), vec(-4.12, y, -2.88), vec(0, y, -2.88), vec(4.12, y, -2.88), vec(4.28, y, -3.1)],
      y > 0.6 ? 0.037 : 0.018,
    );
  }
  box(p, m.mahogany, 0, 0.105, -3, 9.75, 0.21, 0.54, 0.052);
  box(p, m.strip, 0, 0.092, -2.72, 9.48, 0.029, 0.022);
}

function hull(p: Parent, m: Finishes) {
  box(p, m.floor, 0, -0.105, 1.44, 10.6, 0.21, 9.9);
  box(p, m.mahogany, 0, 4.95, 1.44, 10.6, 0.28, 9.9);
  for (const dir of [-1, 1]) {
    const side = group(p, dir * 5.18, 0, -3.28);
    side.rotation.y = (-dir * Math.PI) / 2;
    box(side, m.mahogany, dir * 4.86, 2.4, -0.09, 9.82, 4.98, 0.215);
    for (let i = 0; i < 6; i++) {
      const x = dir * (i + 0.5) * 1.61;
      box(side, m.wall, x, 2.42, 0.04, 1.53, 4.43, 0.12, 0.058);
      for (const j of [-1, 1]) {
        box(side, m.gold, x + j * 0.696, 2.42, 0.101, 0.018, 4.08, 0.015);
        box(side, m.gold, x, 2.42 + j * 2.04, 0.101, 1.394, 0.014, 0.015);
      }
      const a = dir * i * 1.61;
      box(side, m.walnut, a, 2.45, 0.141, 0.175, 4.93, 0.24, 0.061);
      box(side, m.copper, a, 2.45, 0.263, 0.066, 4.93, 0.02);
    }
    for (const h of [0.2, 1.06, 3.86, 4.54]) {
      box(side, m.mahogany, 4.8 * dir, h, 0.168, 9.76, 0.17, 0.24, 0.03);
      box(side, m.gold, 4.8 * dir, h + 0.04, 0.292, 9.74, 0.018, 0.02);
      if (h < 0.5 || h > 4) box(side, m.strip, 4.8 * dir, h - 0.086, 0.224, 9.73, 0.031, 0.04);
    }
    box(p, m.mahogany, dir * 4.92, 3.02, -3, 0.39, 6, 0.56, 0.12);
    for (let i = 0; i < 5; i++) {
      box(p, m.gold, dir * (4.8 + i * 0.064), 2.47, -2.72, 0.022, 4.53, 0.07);
    }
  }
  for (let i = 0; i < 6; i++) {
    const z = -2.75 + i * 1.68;
    box(p, m.walnut, 0, 4.8, z, 10.32, 0.177, 0.265, 0.061);
    box(p, m.gold, 0, 4.7, z, 10.27, 0.03, 0.067);
    for (const d of [-1, 1]) {
      ball(p, m.gold, d * 4.985, 3.095, z, 0.161, 0.086, 0.161);
      tube(
        p,
        m.mahogany,
        [vec(d * 4.985, 3.1, z), vec(d * 4.87, 3.96, z), vec(d * 4.3, 4.57, z), vec(d * 3.6, 4.76, z)],
        0.14,
      );
      tube(
        p,
        m.gold,
        [vec(d * 4.852, 3.11, z), vec(d * 4.776, 3.88, z), vec(d * 4.27, 4.45, z), vec(d * 3.61, 4.63, z)],
        0.031,
      );
    }
  }
  for (const [r, h, mat] of [
    [2.9, 0.13, m.mahogany],
    [2.82, 0.16, m.gold],
    [2.72, 0.18, m.strip],
    [2.65, 0.205, m.steel],
    [2.55, 0.218, m.enamel],
    [2.44, 0.23, m.gold],
    [2.4, 0.24, m.enamel],
    [1.22, 0.26, m.gold],
    [1.16, 0.27, m.mahogany],
    [0.7, 0.28, m.gold],
    [0.66, 0.29, m.lamps],
  ] as const) {
    cylinder(p, mat, 0, 4.77 - h * 0.5, 0.82, r, h, r, 96);
  }
  for (let i = 0; i < 32; i++) {
    const a = (i * TAU) / 32;
    box(p, m.gold, Math.sin(a) * 1.82, 4.52, 0.82 + Math.cos(a) * 1.82, 0.018, 0.027, 1.25).rotation.y = a;
  }
}

function entry(p: Parent, m: Finishes, map: T.Texture) {
  const rear = group(p, 0, 0, 6.29);
  rear.rotation.y = Math.PI;
  box(rear, m.wall, 0, 2.4, -0.125, 10.5, 4.86, 0.27);
  box(rear, m.mahogany, 0, 2, 0.08, 3.14, 4.23, 0.22, 0.11);
  box(rear, m.gold, 0, 2, 0.19, 2.86, 4.05, 0.147, 0.064);
  box(rear, m.deep, 0, 1.96, 0.257, 2.71, 3.94, 0.106, 0.051);
  for (const d of [-1, 1]) {
    box(rear, m.walnut, d * 0.64, 1.89, 0.314, 1.26, 3.76, 0.11, 0.044);
    box(rear, m.gold, d * 0.16, 1.28, 0.428, 0.035, 0.65, 0.095, 0.017);
    const shelves = group(rear, d * 3.56, 0, 0.05);
    box(shelves, m.mahogany, 0, 1.91, 0, 2.6, 3.82, 0.33, 0.08);
    box(shelves, m.enamel, 0, 2.16, 0.189, 2.38, 3.1, 0.054);
    const rand = randomSequence(d + 3);
    for (let i = 0; i < 4; i++) {
      const h = 0.68 + i * 0.767;
      box(shelves, m.walnut, 0, h, 0.317, 2.56, 0.138, 0.55, 0.043);
      box(shelves, m.gold, 0, h, 0.596, 2.51, 0.027, 0.017);
      box(shelves, m.strip, 0, h - 0.081, 0.475, 2.43, 0.018, 0.03);
      for (let j = 0; j < (i === 2 ? 0 : i === 1 ? 8 : 13); j++) {
        const x = -0.91 + j * 0.145;
        const height = rand() * 0.224 + 0.297;
        box(
          shelves,
          [m.copper, m.velvet, m.ochre, m.cream, m.mahogany][Math.floor(rand() * 5)],
          x,
          h + 0.07 + height / 2,
          0.38,
          0.121,
          height,
          0.296,
        );
        box(shelves, m.gold, x, h + 0.172, 0.532, 0.121, 0.017, 0.008);
      }
    }
    lamp(shelves, m, map, 0.02, 2.29, 0.42, 0.53);
    torus(shelves, m.gold, 0.65, 2.53, 0.406, 0.226, 0.027);
    ball(shelves, m.rim, -0.72, 2.48, 0.38, 0.195);
  }
  const plate = canvasMap(512, 512, (c) => {
    c.fillStyle = "#0c3139";
    c.fillRect(0, 0, 512, 512);
    c.fillStyle = "#fbda9b";
    c.font = "206px Georgia,serif";
    c.textAlign = "center";
    c.fillText("18", 256, 302);
    c.font = "24px sans-serif";
    c.fillText("M A N T A   S U I T E", 256, 369);
    c.strokeStyle = "#eac184";
    c.lineWidth = 3;
    c.beginPath();
    c.arc(256, 256, 224, 0, TAU);
    c.stroke();
  });
  mesh(rear, new T.CircleGeometry(0.648, 72), new T.MeshBasicMaterial({ map: plate }), 0, 2.57, 0.4);
  torus(rear, m.gold, 0, 2.57, 0.4, 0.67, 0.067);
  for (const dir of [-1, 1]) {
    box(rear, m.walnut, dir * 1.84, 1.97, 0.186, 0.23, 4.43, 0.204, 0.068);
    lamp(rear, m, map, dir * 1.84, 1.92, 0.418, 0.75);
  }
}

export function cabin(p: Parent, m: Finishes, map: T.Texture) {
  windowWall(p, m);
  hull(p, m);
  entry(p, m, map);
  gallery(p, m);
  const rug = carpet();
  mesh(p, new T.CircleGeometry(2.06, 96), rug, 0.38, 0.021, 0.86).rotation.x = -Math.PI / 2;
  cylinder(p, m.deep, 0.38, 0.009, 0.86, 2.063, 0.021, 2.066, 96);
  torus(p, m.piping, 0.38, 0.018, 0.86, 2.058, 0.01, true);
}
