import * as T from "three";
import {
  V,
  group,
  box,
  cyl,
  ball,
  line,
  ring,
  hoop,
  mesh,
  glow,
  shade,
  seed,
  pi,
  tau,
  type Mat,
  type Parent,
} from "./craft";
import { collection } from "./curios";
import type { Finish } from "./finishes";

function rounded(w: number, h: number, r: number) {
  const a = w / 2,
    b = h / 2,
    p = new T.Shape();
  p.moveTo(a - r, b);
  p.lineTo(-a + r, b);
  p.absarc(-a + r, b - r, r, pi / 2, pi, false);
  p.lineTo(-a, -b + r);
  p.absarc(-a + r, -b + r, r, pi, 1.5 * pi, false);
  p.lineTo(a - r, -b);
  p.absarc(a - r, -b + r, r, 1.5 * pi, tau, false);
  p.lineTo(a, b - r);
  p.absarc(a - r, b - r, r, 0, pi / 2, false);
  return p;
}

function frame(p: Parent, m: Mat, w: number, h: number, r: number, width: number, depth: number, z: number) {
  const outside = rounded(w + width * 2, h + width * 2, r + width);
  outside.holes.push(rounded(w, h, r));
  const g = new T.ExtrudeGeometry(outside, { depth, bevelEnabled: false, curveSegments: 26 });
  const a = g.getAttribute("position"),
    uv = g.getAttribute("uv");
  for (let i = 0; i < a.count; i++) uv.setXY(i, a.getX(i) * 0.17, a.getY(i) * 0.18 + a.getZ(i));
  mesh(p, g, m, 0, 0, z);
}

function port(p: Parent, f: Finish, width: number, w: number, h: number, r: number) {
  const g = group(p, 0, 2.65, 0);
  const shell = rounded(width + 0.08, 5.4, 0.01);
  shell.holes.push(rounded(w, h, r));
  const geo = new T.ExtrudeGeometry(shell, { depth: 0.35, bevelEnabled: false, curveSegments: 28 });
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.18, uv.getY(i) * 0.22);
  mesh(g, geo, f.walnut, 0, 0, -0.36);
  const trim = (m: Mat, d: number, t: number, depth: number, z: number) =>
    frame(g, m, w + 2 * d, h + 2 * d, r + d, t, depth, z);
  trim(f.iron, -0.025, 0.24, 0.25, -0.26);
  trim(f.brass, -0.018, 0.045, 0.29, -0.24);
  trim(f.dark, 0.027, 0.196, 0.215, -0.092);
  trim(f.brass, 0.042, 0.019, 0.055, 0.113);
  trim(f.wood, 0.061, 0.137, 0.06, 0.127);
  trim(f.pale, 0.192, 0.02, 0.048, 0.146);
  trim(f.black, 0.211, 0.081, 0.077, 0.018);
  trim(f.led, 0.248, 0.026, 0.029, 0.09);
  trim(f.wood, 0.292, 0.34, 0.046, 0.027);
  trim(f.brass, 0.355, 0.012, 0.019, 0.066);
  trim(f.brass, 0.387, 0.006, 0.019, 0.066);
  for (const v of [-1, 1]) {
    for (let i = 0; i < 13; i++) {
      const p = (i / 12 - 0.5) * (w - r * 2);
      ball(g, f.brass, 0.017, 0.017, 0.009, p, v * (h / 2 + 0.123), 0.188, 8);
    }
    for (const u of [-1, 1])
      for (let j = 1; j <= 6; j++) {
        const a = (j * pi) / 14;
        ball(
          g,
          f.brass,
          0.017,
          0.017,
          0.009,
          u * (w / 2 - r + (r + 0.123) * Math.sin(a)),
          v * (h / 2 - r + (r + 0.123) * Math.cos(a)),
          0.188,
          8,
        );
      }
  }
}

export function architecture(p: Parent, f: Finish) {
  const rnd = seed(412);
  box(p, f.dark, 12.1, 0.15, 11.7, 0, -0.08, 1.65);
  const woods = [0xffdfc3, 0xf7dbc7, 0xd8bca6, 0xedceb9].map(f.timber);
  for (let i = 0; i < 42; i++) {
    const x = -6 + ((i + 0.5) * 12) / 42;
    for (let j = -1; j < 4; j++) {
      const m = woods[Math.floor(rnd() * woods.length)];
      const center = -2.46 + j * 3.1 + (i % 3) * 1.03;
      const front = Math.max(-4.01, center - 1.545),
        back = Math.min(7.31, center + 1.545);
      if (back <= front) continue;
      const o = box(p, m, 12 / 42 - 0.005, 0.088, back - front, x, -0.044, (front + back) / 2, 0.004, 1);
      const uv = o.geometry.getAttribute("uv");
      const offset = rnd();
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 0.14 + offset, uv.getY(k));
    }
  }
  // Skylight and strip ceiling
  const lid = group(p, 0, 5.3, 0.8);
  lid.rotation.x = pi / 2;
  const ceiling = new T.Shape([
    new T.Vector2(-6.08, -4.94),
    new T.Vector2(6.08, -4.94),
    new T.Vector2(6.08, 6.58),
    new T.Vector2(-6.08, 6.58),
  ]);
  const round = new T.Path();
  round.absarc(0, 0, 2.24, 0, tau, true);
  ceiling.holes.push(round);
  mesh(
    lid,
    new T.ExtrudeGeometry(ceiling, { depth: 0.12, bevelEnabled: false, curveSegments: 70 }),
    f.walnut,
    0,
    0,
    -0.11,
  );
  for (let j = -24; j <= 24; j++) {
    const x = j * 0.25,
      gap = Math.sqrt(Math.max(0, 2.3 * 2.3 - x * x));
    for (const side of [-1, 1]) {
      const end = side === 1 ? 6.64 : 4.89;
      box(lid, f.wood, 0.19, end - gap, 0.087, x, side * (end + gap) * 0.5, 0.036, 0.023, 1);
    }
  }
  for (const [i, r] of [2.24, 2.32, 2.39, 2.44, 2.53].entries())
    ring(lid, [f.iron, f.brass, f.led, f.dark, f.brass][i], r, [0.1, 0.043, 0.036, 0.05, 0.029][i], 0, 0, 0.12);
  for (const sign of [-1, 1]) {
    for (const dx of [5.08, 5.82]) {
      box(p, f.dark, 0.42, 0.15, 11.4, dx * sign, 5.17, 1.65, 0.06);
      box(p, f.led, 0.046, 0.041, 11.4, (dx - 0.13) * sign, 5.084, 1.65);
    }
    box(p, f.brass, 0.021, 0.008, 11.2, sign * 5.18, 0.002, 1.65);
    box(p, f.brass, 0.009, 0.008, 11.2, sign * 5.12, 0.002, 1.65);
  }
  port(group(p, 0, 0, -4), f, 12, 11.04, 4.27, 1.78);
  for (const side of [-1, 1]) {
    const wall = group(p, 6 * side, 0, 1.65, (-side * pi) / 2);
    if (side === 1) port(wall, f, 11.31, 6.9, 3.94, 1.97);
    else {
      relief(wall, f);
      box(wall, f.walnut, 11.4, 5.32, 0.3, 0, 2.65, -0.15);
      for (let i = -32; i <= 32; i++) {
        box(wall, f.wood, 0.135, 5.16, 0.099, i * 0.174, 2.65, 0.031, 0.019, 1);
        if (i % 4 === 0) box(wall, f.brass, 0.015, 5.16, 0.02, i * 0.174 + 0.088, 2.65, 0.047);
      }
    }
    for (const end of [-1, 1]) {
      const column = group(wall, 5.38 * end, 0, 0.055);
      box(column, f.dark, 0.69, 5.32, 0.35, 0, 2.65, 0, 0.16);
      for (let j = -2; j <= 2; j++)
        box(column, j === 0 ? f.led : f.brass, 0.019, 5.3, 0.03, j * 0.08, 2.65, 0.174);
      for (const y of [0.36, 0.445, 4.82, 4.905]) box(column, f.brass, 0.71, 0.03, 0.37, 0, y, 0, 0.014);
    }
    box(wall, f.dark, 11.3, 0.26, 0.22, 0, 0.13, 0.105, 0.024);
    box(wall, f.brass, 11.3, 0.025, 0.26, 0, 0.248, 0.106);
    box(wall, f.led, 11.3, 0.019, 0.23, 0, 0.077, 0.108);
  }
  for (let i = 0; i < 2; i++) box(p, f.brass, 11, 0.009, i ? 0.022 : 0.008, 0, 0.003, -3.38 - i * 0.05);
  box(p, f.dark, 11.85, 0.35, 0.4, 0, 0.18, -3.84, 0.05);
  box(p, f.brass, 11.85, 0.024, 0.37, 0, 0.127, -3.798);
  box(p, f.led, 10.02, 0.025, 0.32, 0, 0.078, -3.815);
  // Round rug with a raised edge
  shade(p, f.shadow, 0, 0.006, 0.86, 8.2, 8.2, 0.63);
  cyl(p, f.wool, 3.43, 0.024, 0, 0.021, 0.86, 3.43, 128);
  hoop(p, f.seam, 3.425, 0.014, 0, 0.03, 0.86);
  backWall(p, f);
}

function backWall(p: Parent, f: Finish) {
  const wall = group(p, 0, 0, 7.3, pi);
  box(wall, f.walnut, 12.2, 5.4, 0.3, 0, 2.65, -0.15);
  for (let i = -32; i <= 32; i++) {
    box(wall, f.wood, 0.137, 5.3, 0.1, i * 0.18, 2.65, 0.03, 0.021, 1);
  }
  box(wall, f.dark, 12, 0.22, 0.25, 0, 0.11, 0.13, 0.05);
  const doors = group(wall, 0, 1.87, 0.13);
  box(doors, f.iron, 3.07, 4.37, 0.23, 0, -0.31, 0, 0.115);
  frame(doors, f.brass, 2.98, 4.27, 0.28, 0.035, 0.04, 0.102);
  frame(doors, f.led, 3.2, 4.48, 0.37, 0.02, 0.04, 0.013);
  for (const side of [-1, 1]) {
    box(doors, f.deep, 1.37, 3.89, 0.09, side * 0.704, 0, 0.127, 0.038);
    box(doors, f.brass, 0.024, 3.86, 0.023, side * 1.294, 0, 0.172);
    box(doors, f.brass, 0.024, 3.86, 0.023, side * 0.11, 0, 0.172);
    cyl(doors, f.brass, 0.037, 0.87, side * 0.26, -0.52, 0.271);
    for (const y of [-0.9, -0.14]) box(doors, f.patina, 0.06, 0.06, 0.11, side * 0.26, y, 0.219, 0.014);
    for (let j = 0; j < 6; j++) {
      line(
        doors,
        f.brass,
        [
          V(side * 0.11, 0.75 + j * 0.08, 0.18),
          V(side * 0.57, 0.48 + j * 0.09, 0.182),
          V(side * 1.29, 0.41 + j * 0.105, 0.18),
        ],
        0.008,
      );
    }
    const unit = group(wall, side * 3.62, 0, 0.18);
    box(unit, f.dark, 3.24, 4.26, 0.29, 0, 2.2, 0, 0.14);
    box(unit, f.deep, 3.06, 4.1, 0.09, 0, 2.2, 0.114, 0.045);
    for (const h of [0.21, 1.21, 2.23, 3.21, 4.19]) {
      box(unit, f.walnut, 3.1, 0.095, 0.59, 0, h, 0.35, 0.035);
      box(unit, f.brass, 3.09, 0.016, 0.02, 0, h, 0.645);
      box(unit, f.led, 2.97, 0.017, 0.034, 0, h - 0.05, 0.547);
    }
    for (let j = -1; j <= 1; j += 2) {
      cyl(unit, f.brass, 0.027, 4.1, j * 1.46, 2.2, 0.568);
      for (const r of [0.236, 0.201, 0.132]) ring(unit, f.brass, r, 0.012, j * 0.86, 3.56, 0.33);
      box(unit, f.marble, 0.49, 0.065, 0.29, j * 0.86, 3.29, 0.34, 0.03);
    }
    collection(unit, f, side);
    ball(unit, f.gold, 0.237, 0.237, 0.237, 0, 3.51, 0.39);
    hoop(unit, f.brass, 0.223, 0.034, 0, 3.306, 0.39);
    const rng = seed(side + 5);
    const covers = [f.orange, f.cream, f.patina, f.velvet, f.walnut, f.deep];
    for (const y of [0.26, 2.28]) {
      for (let j = -10; j <= 10; j++) {
        if (j === 4 || j === 5) continue;
        const h = 0.41 + 0.32 * rng();
        const q = group(unit, j * 0.125, y, 0.4);
        if (j === 6) q.rotation.z = 0.23;
        box(q, covers[Math.floor(rng() * covers.length)], 0.116, h, 0.36, 0, h / 2, 0, 0.012, 1);
        for (const b of [0.076, h - 0.11]) box(q, f.brass, 0.112, 0.013, 0.012, 0, b, 0.18);
      }
    }
  }
  for (let i = 0; i < 3; i++) ring(doors, f.brass, 0.31 + i * 0.033, 0.009, 0, 1.2, 0.189);
  const front = group(doors, 0, 1.2, 0.19);
  for (const sign of [-1, 1])
    line(
      front,
      f.pale,
      [
        V(0, -0.09),
        V(0.11 * sign, 0.01),
        V(0.23 * sign, 0.085),
        V(0.108 * sign, 0.065),
        V(0.064 * sign, 0.105),
        V(0, 0.057),
      ],
      0.013,
    );
  line(front, f.pale, [V(0, -0.09), V(-0.013, -0.145), V(0.018, -0.245)], 0.008);
}

export const globes = [
  [-4.41, -1.89, 3.12, 0.29],
  [-3.87, -1.67, 3.77, 0.215],
  [-4.03, -2.2, 2.51, 0.185],
  [4.51, -1.7, 3.24, 0.275],
  [4.12, -2.06, 3.89, 0.18],
];
export function pendants(p: Parent, f: Finish) {
  // Suspended hand-blown globes, in graduated sizes
  for (const [x, z, y, r] of globes) {
    cyl(p, f.patina, 0.016, 5.3 - y, x, (5.3 + y) * 0.5, z);
    cyl(p, f.brass, 0.083, 0.12, x, 5.16, z);
    cyl(p, f.brass, 0.055, 0.215, x, y + r + 0.062, z);
    ball(p, f.brass, r * 0.56, 0.09, r * 0.56, x, y + r * 0.88, z);
    ball(p, f.bulb, r, r * 1.04, r, x, y, z);
    hoop(p, f.brass, r * 1.01, 0.017, x, y, z);
    for (let i = 0; i < 8; i++) {
      const a = (tau * i) / 8;
      const pts = [];
      for (let j = 0; j <= 12; j++) {
        const t = (j * pi) / 12,
          d = Math.sin(t) * r * 1.01;
        pts.push(V(x + d * Math.cos(a), y + Math.cos(t) * r * 1.05, z + d * Math.sin(a)));
      }
      line(p, f.brass, pts, 0.0045, false, 16, 4);
    }
    ball(p, f.brass, 0.045, 0.054, 0.045, x, y - r * 1.04, z);
    glow(p, f.halo, x, y, z, r * 7.6, 0xff8c32, 0.61);
  }
}

// A school of hammered brass fish ascends above the headboard.
function relief(wall: Parent, f: Finish) {
  const o = group(wall, 1.1, 3.62, 0.192);
  for (const r of [0.58, 0.625, 0.792]) ring(o, r === 0.625 ? f.pale : f.brass, r, r === 0.625 ? 0.017 : 0.009);
  for (let i = 0; i < 38; i++) {
    const a = (tau * i) / 38;
    const x = Math.cos(a),
      y = Math.sin(a);
    const h = i % 2 ? 0.067 : 0.126;
    const b = box(o, f.brass, h, 0.014, 0.016, (0.68 + h / 2) * x, (0.68 + h / 2) * y, 0);
    b.rotation.z = a;
  }
  const rnd = seed(200);
  for (let i = 0; i < 28; i++) {
    const t = i / 27,
      u = rnd() - 0.5;
    const x = (t - 0.5) * 6.41 + 0.36 * u;
    const y = Math.sin(0.89 * x) * 0.42 + u * (0.46 + 0.6 * t);
    const fish = group(o, x, y, 0.118 + rnd() * 0.088);
    fish.rotation.z = 0.27 * Math.cos(0.89 * x) + rnd() * 0.16;
    const s = (0.55 + rnd() * 0.58) * (0.69 + Math.abs(u) * 0.6);
    fish.scale.setScalar(s);
    const m = i % 4 ? f.brass : f.marble;
    ball(fish, m, 0.198, 0.064, 0.029, 0, 0, 0, 16);
    const outline = new T.Shape();
    outline.moveTo(-0.119, 0);
    outline.lineTo(-0.286, 0.115);
    outline.lineTo(-0.25, 0);
    outline.lineTo(-0.286, -0.115);
    outline.closePath();
    mesh(
      fish,
      new T.ExtrudeGeometry(outline, {
        depth: 0.012,
        bevelThickness: 0.008,
        bevelSize: 0.005,
        bevelSegments: 2,
      }),
      m,
    );
    ball(fish, f.patina, 0.011, 0.011, 0.005, 0.134, 0.014, 0.022, 8);
  }
}
