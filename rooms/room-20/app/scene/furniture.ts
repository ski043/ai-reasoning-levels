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
  lathe,
  rod,
  surface,
  seed,
  pi,
  tau,
  type Mat,
  type Parent,
} from "./craft";
import type { Finish } from "./finishes";

const { sin, cos, pow, abs } = Math;
const signed = (n: number, a: number) => Math.sign(n) * pow(abs(n), a);

function cushion(
  p: Parent,
  m: Mat,
  piping: Mat,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  tilt: number,
  turn: number,
) {
  const o = group(p, x, y, z, turn);
  o.rotation.order = "YXZ";
  o.rotation.x = tilt;
  const point = (u: number, v: number) => {
    const a = u * tau,
      b = (v - 0.5) * pi,
      lat = signed(cos(b), 0.63);
    const x = signed(sin(a), 0.39) * lat,
      y = signed(cos(a), 0.39) * lat;
    const ripples = 0.024 * sin(18 * x + y * 5) * cos(14 * y) + 0.018 * sin(35 * y - x * 8);
    return V(
      w * 0.5 * x * (1 - 0.054 * cos((y * pi) / 2)),
      h * 0.5 * y * (1 - 0.092 * cos((x * pi) / 2)),
      d * (0.5 * signed(sin(b), 0.66) + ripples),
    );
  };
  const shape = surface(64, 24, point);
  mesh(o, shape, m);
  line(
    o,
    piping,
    Array.from({ length: 80 }, (_, i) => point(i / 80, 0.5)),
    0.009,
    true,
    100,
  );
  return o;
}

function bed(p: Parent, f: Finish) {
  const base = group(p, -3.37, 0, 0.49);
  shade(base, f.shadow, 0, 0.043, 0, 7.07, 5.72, 0.99);
  shade(base, f.shadow, 0, 0.044, 0, 5.94, 4.86, 0.91);
  box(base, f.dark, 4.2, 0.35, 3.27, 0, 0.2, 0, 0.14);
  box(base, f.led, 4.27, 0.066, 3.35, 0, 0.27, 0, 0.032);
  box(base, f.walnut, 4.91, 0.3, 3.89, 0, 0.43, 0, 0.14, 4);
  box(base, f.brass, 4.927, 0.03, 3.9, 0, 0.46, 0, 0.014, 2);
  box(base, f.velvet, 4.77, 0.41, 3.77, 0, 0.623, 0, 0.17, 4);
  box(base, f.seam, 4.59, 0.43, 3.54, 0, 0.857, 0, 0.187, 5);
  box(base, f.linen, 4.62, 0.38, 3.569, 0, 0.924, 0, 0.177, 5);
  // Fan of padded velvet staves, set into a curved brass-edged headboard.
  for (let k = -13; k <= 13; k++) {
    const z = k * 0.193,
      t = k / 13;
    const y = 2.64 - 0.88 * t * t;
    box(base, f.deep, 0.33, y, 0.205, -2.29, y * 0.5, z, 0.089, 3);
    box(base, f.velvet, 0.27, y - 0.15, 0.188, -2.135, y * 0.5, z, 0.084, 3);
  }
  for (const m of [f.brass, f.led]) {
    const pts = [];
    for (let k = -20; k <= 20; k++)
      pts.push(V(m === f.brass ? -2.14 : -2.34, 2.612 - 0.88 * (k / 20) ** 2, (2.56 * k) / 20));
    line(base, m, pts, m === f.brass ? 0.036 : 0.048);
  }
  // Draped coverlet. The surface curls over the sides and gathers along the hem.
  function cover(u: number, v: number) {
    const a = Math.abs(v * 2 - 1),
      s = Math.sign(v - 0.5);
    const edge = Math.max(0, (a - 0.766) / 0.234);
    const across = (1.7 * Math.min(1, a / 0.766) + 0.267 * sin(edge * pi * 0.562)) * s;
    const end = Math.max(0, (u - 0.882) / 0.118);
    const x = -0.94 + Math.min(1, u / 0.882) * 3.1 + 0.328 * sin(end * 1.73);
    const wrinkles =
      0.026 * sin(v * 23 + x * 2.1) * sin(3 * x - 11 * v) +
      0.016 * cos(v * 45 + x * 0.79) +
      0.008 * sin(v * 68 - x * 8);
    const valance = 0.058 * sin(x * 9 + v * 3) + 0.048 * cos(x * 13 - 7 * v) + 0.017 * sin(29 * x + v);
    const y =
      1.243 +
      wrinkles -
      0.081 * (v * 2 - 1) ** 2 -
      0.441 * edge ** 1.69 -
      0.406 * end ** 1.56 +
      0.266 * end * edge +
      0.072 * cos(v * 12 + 2) * edge;
    return V(
      x + end * (0.054 * sin(v * 40) + 0.025 * sin(v * 18)) + 0.036 * sin(v * 15) * Math.max(0, 1 - u * 6),
      y,
      across + s * edge * valance,
    );
  }
  mesh(base, surface(96, 116, cover), f.linen);
  const flap = (u: number, v: number) => {
    const b = cover(u * 0.197, v);
    b.y += 0.024 + 0.093 * sin(u * pi) ** 0.49;
    b.x += 0.066 * sin(v * 11) + 0.052 * cos(v * 17) * u;
    b.z *= 1.011;
    return b;
  };
  mesh(base, surface(25, 96, flap), f.cream);
  for (const u of [0.92, 0.951])
    line(
      base,
      f.seam,
      Array.from({ length: 90 }, (_, j) => flap(u, j / 89)),
      0.006,
    );
  const runner = (u: number, v: number) => {
    const t = v * 2 - 1,
      b = cover(0.531 + u * 0.28 + 0.044 * t, v);
    b.y += 0.062 + 0.025 * cos(10 * u - v * 4) + 0.011 * cos(24 * u + v * 10) + 0.011 * sin(v * 44 + 4 * u);
    b.z *= 1 + 0.034 * Math.max(0, (Math.abs(t) - 0.766) / 0.234) ** 2;
    b.x += 0.037 * sin(v * 8);
    return b;
  };
  mesh(base, surface(49, 106, runner), f.ocean);
  for (const u of [0.005, 0.044, 0.064, 0.93, 0.947, 0.995]) {
    const pts = Array.from({ length: 99 }, (_, j) => runner(u, j / 98));
    line(base, u === 0.005 || u === 0.995 ? f.velvet : f.gold, pts, 0.008, false, 128, 5);
  }
  const rng = seed(534);
  for (const v of [0, 1])
    for (let i = 0; i < 49; i++) {
      const pt = runner(i / 48, v);
      rod(
        base,
        i % 5 ? f.ocean : f.gold,
        pt,
        pt.clone().add(V(0.024 * (rng() - 0.5), -0.08 - 0.072 * rng(), 0.034 * (v * 2 - 1))),
        0.009,
        0.005,
        4,
      );
    }
  for (const side of [-1, 1]) {
    shade(base, f.shadow, -1.29, 1.121, side * 0.846, 2.44, 2.54, 0.76);
    cushion(base, f.cream, f.seam, 1.69, 1.08, 0.58, -1.739, 1.4, side * 0.832, -0.31, pi / 2 + 0.06 * side);
    cushion(
      base,
      f.linen,
      f.cream,
      1.51,
      0.916,
      0.52,
      -1.354,
      1.35,
      side * 0.814,
      -0.43,
      pi / 2 - 0.085 * side,
    );
    const pillow = cushion(
      base,
      f.ocean,
      f.gold,
      0.81,
      0.729,
      0.32,
      -0.965,
      1.37,
      side * 0.928,
      -0.28,
      pi / 2 - side * 0.18,
    );
    pillow.rotation.z = side * 0.14;
    for (const r of [0.145, 0.169]) {
      const ornament = ring(pillow, f.gold, r, 0.006, 0, 0, 0.16);
      ornament.scale.x = 1.07;
    }
    ball(pillow, f.gold, 0.039, 0.039, 0.019, 0, 0, 0.156, 16);
  }
  const roll = cyl(base, f.orange, 0.181, 1.18, -0.72, 1.36, 0);
  roll.rotation.x = pi / 2;
  for (const side of [-1, 1]) {
    ring(base, f.gold, 0.179, 0.009, -0.72, 1.36, side * 0.554);
    ball(base, f.gold, 0.17, 0.17, 0.078, -0.72, 1.36, side * 0.583);
  }
  for (const z of [-2.343, 2.343]) {
    const t = group(base, -1.62, 0, z);
    shade(t, f.shadow, 0, 0.018, 0, 1.65, 1.65);
    cyl(t, f.walnut, 0.476, 0.8, 0, 0.48, 0, 0.391);
    cyl(t, f.brass, 0.407, 0.11, 0, 0.142, 0);
    cyl(t, f.brass, 0.51, 0.055, 0, 0.899, 0);
    cyl(t, f.marble, 0.495, 0.059, 0, 0.949, 0);
    lamp(t, f, 0, 0.975, 0);
  }
}

function lamp(p: Parent, f: Finish, x: number, y: number, z: number) {
  const o = group(p, x, y, z);
  lathe(o, f.brass, [
    [0, 0],
    [0.194, 0],
    [0.21, 0.047],
    [0.19, 0.079],
    [0.114, 0.08],
    [0.054, 0.134],
    [0.03, 0.47],
    [0.124, 0.522],
    [0, 0.522],
  ]);
  ball(o, f.bulb, 0.273, 0.28, 0.273, 0, 0.707, 0);
  hoop(o, f.brass, 0.27, 0.013, 0, 0.673, 0);
  glow(o, f.halo, 0, 0.74, 0, 1.8, 0xffa953, 0.64);
}

function lounge(p: Parent, f: Finish) {
  const base = group(p, 4.49, 0, 0.33, -pi / 2 - 0.26);
  shade(base, f.shadow, 0, 0.012, 0.05, 6.73, 3.8, 0.97);
  shade(base, f.shadow, 0, 0.015, 0.15, 5.97, 3.4, 0.91);
  box(base, f.walnut, 4.69, 0.33, 1.77, 0, 0.217, 0, 0.16);
  box(base, f.brass, 4.82, 0.087, 1.88, 0, 0.276, 0, 0.042);
  box(base, f.velvet, 4.96, 0.38, 1.98, 0, 0.471, 0, 0.19, 5);
  for (let j = -1; j <= 1; j++) box(base, f.ocean, 1.514, 0.273, 1.5, j * 1.508, 0.713, 0.106, 0.134, 5);
  const path = (t: number) => {
    const n = Math.max(0, abs(t) - 0.593) / 0.407;
    const a = n * pi * 0.56;
    return V(
      Math.sign(t) * (Math.min(abs(t) / 0.593, 1) * 1.484 + 0.86 * sin(a)),
      0,
      -0.85 + 0.93 * (1 - cos(a)),
    );
  };
  for (let i = -15; i <= 15; i++) {
    const pt = path(i / 15),
      angle = Math.sign(i) * Math.max(0, (abs(i) / 15 - 0.593) / 0.407) * -pi * 0.56;
    const h = 1.34 + 0.36 * cos((i * pi) / 30);
    const y = h / 2 + 0.09;
    const o = box(base, f.velvet, 0.415, h - 0.21, 0.45, pt.x, y, pt.z, 0.188, 4);
    o.rotation.y = angle;
  }
  const rail = Array.from({ length: 65 }, (_, i) => {
    const v = path(i / 32 - 1);
    v.y = 1.308 + 0.36 * sin((pi * i) / 64);
    return v;
  });
  line(base, f.brass, rail, 0.02);
  for (const side of [-1, 1]) {
    box(base, f.velvet, 0.432, 0.762, 1.173, side * 2.266, 0.893, 0.368, 0.21, 4);
    const o = cushion(
      base,
      side === 1 ? f.cream : f.orange,
      f.gold,
      0.855,
      0.837,
      0.338,
      side * 1.494,
      1.155,
      -0.135,
      -0.285,
      -0.29 * side,
    );
    o.rotation.z = -side * 0.19;
    const b = cushion(
      base,
      side === 1 ? f.gold : f.cream,
      f.seam,
      0.65,
      0.65,
      0.293,
      side * 1.02,
      1.076,
      0.066,
      -0.211,
      0.035,
    );
    b.rotation.z = side * 0.193;
  }
  cushion(base, f.ocean, f.gold, 0.995, 0.58, 0.367, 0, 1.073, -0.158, -0.371, 0);
}

function plant(p: Parent, f: Finish, x: number, z: number, k: number) {
  const b = group(p, x, 0, z);
  b.scale.setScalar(k);
  shade(b, f.shadow, 0, 0.012, 0, 1.55, 1.55);
  lathe(b, f.ceramic, [
    [0, 0],
    [0.25, 0],
    [0.31, 0.07],
    [0.39, 0.47],
    [0.38, 0.63],
    [0.31, 0.76],
    [0.31, 0.82],
    [0.266, 0.82],
    [0.266, 0.73],
  ]);
  hoop(b, f.brass, 0.304, 0.019, 0, 0.813);
  cyl(b, f.dark, 0.287, 0.048, 0, 0.771);
  const rng = seed(72);
  const variants = [f.jade, f.ceramic, f.deep];
  for (let i = 0; i < 21; i++) {
    const a = i * 2.4,
      r = 0.34 + rng() * 0.66,
      h = 0.76 + rng() * 1.33;
    const p = group(b, 0.097 * sin(a), 0.74, 0.097 * cos(a), a);
    const curve = (v: number) => V(0.103 * sin(5 * v), v * h * (1.64 - 0.76 * v), r * v * v);
    const g = surface(6, 18, (u, v) => {
      const pt = curve(v),
        width = 0.21 * (u * 2 - 1) * sin(v * pi) ** 0.64;
      pt.x += width;
      pt.y += abs(width) * 0.38;
      pt.z += 0.064 * (0.5 - u) + 0.018 * sin(36 * v) * abs(width) * 4;
      return pt;
    });
    const leaf = variants[i % 3];
    leaf.side = T.DoubleSide;
    mesh(p, g, leaf);
    line(
      p,
      f.jade,
      Array.from({ length: 16 }, (_, j) => curve(j / 15)),
      0.011,
      false,
      16,
      4,
    );
  }
}

export function furniture(p: Parent, f: Finish) {
  bed(p, f);
  lounge(p, f);
  plant(p, f, 5.16, -2.99, 1.14);
  plant(p, f, -5.16, -3.04, 1.04);
  plant(p, f, -5.02, 5.86, 1.27);
  plant(p, f, 5.03, 5.88, 1.44);
}

export function controls(p: Parent, f: Finish) {
  const table = group(p, 2.214, 0.031, 1.376, -0.369);
  shade(table, f.shadow, 0, 0.012, 0, 2.78, 2.78, 0.89);
  cyl(table, f.patina, 0.54, 0.074, 0, 0.048, 0, 0.609);
  lathe(table, f.brass, [
    [0, 0.079],
    [0.53, 0.079],
    [0.52, 0.116],
    [0.32, 0.167],
    [0.29, 0.719],
    [0.48, 0.765],
  ]);
  for (let i = 0; i < 32; i++) {
    const a = (tau * i) / 32;
    cyl(table, f.walnut, 0.025, 0.614, 0.317 * sin(a), 0.445, 0.317 * cos(a), 0.028, 8);
  }
  cyl(table, f.brass, 0.913, 0.132, 0, 0.795, 0, 0.79, 72);
  cyl(table, f.deep, 0.884, 0.046, 0, 0.871, 0, 0.884, 80);
  hoop(table, f.brass, 0.811, 0.008, 0, 0.894);
  hoop(table, f.brass, 0.776, 0.005, 0, 0.894);
  const control = group(table, 0, 0.908, 0.209);
  control.rotation.x = 0.24;
  box(control, f.brass, 1.015, 0.194, 0.42, 0, 0.058, 0, 0.075, 4);
  box(control, f.iron, 0.964, 0.058, 0.379, 0, 0.146, 0, 0.027, 3);
  for (const i of [-1, 1])
    for (const j of [-1, 1]) ball(control, f.pale, 0.013, 0.009, 0.013, i * 0.422, 0.175, j * 0.135, 10);
  cyl(control, f.brass, 0.175, 0.054, 0.221, 0.19);
  cyl(control, f.black, 0.151, 0.041, 0.221, 0.217);
  const red = new T.MeshStandardMaterial({
    color: 0xd80910,
    emissive: 0xf50004,
    emissiveIntensity: 0.8,
    roughness: 0.24,
    metalness: 0.12,
  });
  const button = group(control, 0.221, 0.241, 0);
  cyl(button, red, 0.129, 0.077, 0, 0.022);
  ball(button, red, 0.13, 0.057, 0.13, 0, 0.059);
  hoop(button, f.patina, 0.127, 0.007, 0, -0.007);
  const light = glow(button, f.halo, 0, 0.117, 0, 0.67, 0xff1404, 0.46);
  box(control, f.brass, 0.271, 0.049, 0.287, -0.228, 0.189, 0, 0.021);
  box(control, f.black, 0.242, 0.055, 0.262, -0.228, 0.202, 0, 0.026);
  const toggle = group(control, -0.228, 0.242, 0);
  box(toggle, f.marble, 0.194, 0.072, 0.224, 0, 0, 0, 0.029);
  box(toggle, f.led, 0.1, 0.012, 0.021, 0, 0.035, -0.062, 0.004);
  const v = group(table, -0.296, 0.898, -0.34);
  lathe(v, f.marble, [
    [0, 0],
    [0.095, 0],
    [0.13, 0.083],
    [0.127, 0.187],
    [0.065, 0.28],
    [0.051, 0.359],
    [0.072, 0.39],
    [0.05, 0.39],
  ]);
  hoop(v, f.brass, 0.062, 0.011, 0, 0.39);
  // Sprigs of golden sea plumes on the table.
  for (let j = 0; j < 7; j++) {
    const a = (tau * j) / 7,
      h = 0.63 + 0.167 * sin(j * 5);
    const tip = V(0.258 * cos(a), h, 0.17 * sin(a));
    line(v, f.jade, [V(0, 0.34, 0), V(0.048 * cos(a), 0.52, 0.061 * sin(a)), tip], 0.006);
    for (let i = 0; i < 6; i++) {
      const b = (tau * i) / 6;
      const petal = ball(
        v,
        j % 2 ? f.orange : f.gold,
        0.044,
        0.094,
        0.024,
        tip.x + 0.063 * cos(b),
        h + 0.017,
        tip.z + 0.063 * sin(b),
        12,
      );
      petal.rotation.order = "YXZ";
      petal.rotation.y = pi / 2 - b;
      petal.rotation.x = 0.86;
    }
    ball(v, f.gold, 0.043, 0.044, 0.043, tip.x, h + 0.052, tip.z, 12);
  }
  cyl(table, f.patina, 0.176, 0.028, 0.266, 0.915, -0.303);
  cyl(table, f.bulb, 0.124, 0.227, 0.266, 1.041, -0.303);
  hoop(table, f.brass, 0.125, 0.011, 0.266, 1.147, -0.303);
  glow(table, f.halo, 0.266, 1.16, -0.303, 0.896, 0xff9c3b, 0.51);
  return { button, toggle, light };
}
