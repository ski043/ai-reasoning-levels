import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Kit, Style, flat, lit, outside, random } from "./kit";
import * as art from "./art";

const PI = Math.PI,
  oak = "#643024",
  black = "#291623",
  gold = "#f9bc59",
  brass = "#cb7b39",
  red = "#b41f21";
export const switchAt = [-3.56, 1.41, -3.72] as const;
export const buttonAt = [1.44, 0.692, 0.064] as const;
export function suite(k: Kit) {
  const { box, plane, cyl, add, ball, stick, glow, shade } = k;
  const wood: Style = ["#f7d5b4", 0, art.timber()],
    straw: Style = ["#ebdfbf", 0, art.tatami()];
  const rice = lit("#dea688", art.paper()),
    print: Style = ["#ffffff", 0, art.mural()];
  const silk: Style = ["#ffffff", 0, art.waves("#af1520", "#f477455e")];
  const teal: Style = ["#ffffff", 0, art.waves("#153344", "#62939268")];
  const lamp = lit("#ffffff", art.lantern());
  const r = random(293);
  // Cedar frame and woven floor
  box(black, 0, -0.08, 0.75, 9.7, 0.15, 9.52);
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 4; j++) {
      const x = i * 1.2 - 4.2,
        z = j * 2.375 - 2.8125;
      plane(straw, x, 0.004, z, 1.15, 2.367, 0, -PI / 2);
      if (!j) box(teal, x - 0.6, 0.005, 0.75, 0.054, 0.01, 9.48);
    }
  for (const side of [-1, 1]) {
    if (side < 0) box("#b7704e", side * 4.87, 2.04, 0.75, 0.16, 4.1, 9.52);
    else {
      const wall = new T.Shape();
      wall.moveTo(-5.51, -0.01);
      wall.lineTo(4.01, -0.01);
      wall.lineTo(4.01, 4.09);
      wall.lineTo(-5.51, 4.09);
      wall.closePath();
      const hole = new T.Path();
      hole.absarc(-0.27, 2.191, 1.26, 0, 2 * PI, false);
      wall.holes.push(hole);
      add(
        new T.ExtrudeGeometry(wall, { depth: 0.15, bevelEnabled: false, curveSegments: 48 }),
        "#b7704e",
        4.79,
        0,
        0,
        0,
        PI / 2,
      );
      add(new T.TorusGeometry(1.258, 0.078, 12, 96), oak, 4.76, 2.191, 0.27, 0, PI / 2);
      add(new T.TorusGeometry(1.259, 0.019, 8, 96), gold, 4.685, 2.191, 0.27, 0, PI / 2);
      for (const sign of [-1, 1]) {
        for (const d of [0.78, 0.93]) {
          box(oak, 4.81, 2.191, 0.27 + d * sign, 0.08, 2 * Math.sqrt(1.26 ** 2 - d ** 2), 0.04);
          box(oak, 4.81, 2.191 + d * sign, 0.27, 0.08, 0.04, 2 * Math.sqrt(1.26 ** 2 - d ** 2));
        }
      }
    }
    for (const y of [0.1, 3.55, 3.98]) box(wood, side * 4.74, y, 0.75, 9.5, 0.18, 0.16, 0, PI / 2);
    for (const z of [-3.74, -1.43, 2.08, 5.32]) box(oak, side * 4.71, 2, z, 0.23, 4, 0.22);
    box(black, side * 4.14, 2, -4, 1.37, 4, 0.18);
    plane(rice, side * 4.16, 1.92, -3.89, 1.25, 3.54);
    for (let j = 0; j < 13; j++) box(oak, side * 4.16, 0.23 + j * 0.28, -3.84, 1.26, 0.032, 0.048);
    for (let j = 0; j < 5; j++) box(oak, side * (3.56 + j * 0.297), 1.92, -3.84, 0.035, 3.58, 0.05);
    box(wood, side * 3.56, 1.98, -3.81, 0.23, 4, 0.17);
    box(black, side * 3.56, 0.26, -3.79, 0.248, 0.52, 0.19);
    for (const y of [0.5, 3.45]) box(brass, side * 3.56, y, -3.79, 0.25, 0.051, 0.2);
    // Side windows
    plane(rice, side * 4.77, 2.01, 3.76, 2.94, 2.95, (-side * PI) / 2);
    for (let j = 0; j < 10; j++) {
      box(oak, side * 4.718, 0.53 + j * 0.325, 3.76, 0.11, 0.042, 3);
      box(oak, side * 4.718, 2.01, 2.29 + j * 0.325, 0.11, 2.98, 0.051);
    }
    for (let j = 0; j < 3; j++) box(black, side * 4.68, 1.99, 2.27 + j * 1.49, 0.15, 3.09, 0.096);
    box(wood, side * 4.72, 0.48, 3.76, 3.13, 0.14, 0.18, 0, PI / 2);
  }
  box(black, 0, 4.17, 0.75, 9.8, 0.2, 9.7);
  for (let i = 0; i < 26; i++) box(wood, 0, 4.063, -3.8 + i * 0.368, 9.6, 0.03, 0.362);
  for (let i = 0; i < 7; i++) box(oak, -4.5 + i * 1.5, 3.966, 0.75, 0.135, 0.2, 9.5);
  for (const z of [-3.83, -0.98, 2.11, 5.27]) {
    box(black, 0, 3.77, z, 9.55, 0.29, 0.26);
    box(wood, 0, 3.78, z, 9.55, 0.205, 0.28);
    box(brass, 0, 3.679, z, 9.55, 0.013, 0.288);
  }
  box(black, 0, 3.95, -4, 9.62, 0.45, 0.14);
  box(wood, 0, 0.042, -3.93, 9.58, 0.082, 0.38);
  // Sliding doors, alcove and artwork
  box(black, 0, 2, 5.55, 9.65, 4.14, 0.14);
  for (let j = 0; j < 6; j++) {
    const x = -3.91 + j * 1.565;
    box(j === 2 || j === 3 ? teal : wood, x, 1.94, 5.425, 1.52, 3.49, 0.08);
    for (const y of [0.28, 3.59]) box(brass, x, y, 5.37, 1.48, 0.022, 0.032);
    if (j === 2 || j === 3) {
      cyl(brass, x * 0.41, 1.24, 5.353, 0.086, 0.035, 0.086, 24, 0, PI / 2);
      cyl(black, x * 0.41, 1.24, 5.33, 0.067, 0.034, 0.067, 24, 0, PI / 2);
    } else for (let i = 0; i < 9; i++) box(oak, x + i * 0.16 - 0.64, 1.92, 5.36, 0.054, 3.22, 0.061);
  }
  for (const s of [-1]) {
    const z = 0.14;
    box(black, s * 4.676, 2.22, z, 0.11, 2.15, 3.24);
    box(gold, s * 4.61, 2.22, z, 0.024, 2.043, 3.151);
    plane(print, s * 4.59, 2.22, z, 3.11, 2, (-s * PI) / 2);
  }
  // Open veranda
  for (let j = 0; j < 9; j++)
    box(outside(j % 2 ? "#7f5360" : "#855765", wood[2]), 0, -0.066, -4.135 - j * 0.29, 9.6, 0.1, 0.283);
  box(black, 0, -0.14, -5.28, 9.6, 0.12, 2.64);
  const rail = outside("#823441"),
    snow = outside("#d0e1ff");
  for (const y of [0.16, 0.79]) {
    box(rail, 0, y, -6.52, 9.64, 0.114, 0.127);
    for (const s of [-1, 1]) box(rail, s * 4.67, y, -5.26, 0.13, 0.12, 2.6);
  }
  for (let j = 0; j < 41; j++) box(rail, j * 0.23 - 4.6, 0.46, -6.52, 0.04, 0.58, 0.052);
  box(snow, 0, 0.868, -6.52, 9.66, 0.055, 0.138, 0.023);
  for (const s of [-1, 1]) {
    box(snow, s * 4.67, 0.87, -5.26, 0.141, 0.049, 2.6);
    for (let i = 0; i < 11; i++) box(rail, s * 4.67, 0.46, -4.1 - i * 0.23, 0.05, 0.58, 0.043);
    for (const x of [1.74, 4.66]) {
      box(rail, x * s, 0.48, -6.51, 0.17, 0.98, 0.17);
      box(outside("#262043"), x * s, 0.96, -6.51, 0.23, 0.103, 0.234);
      box(snow, x * s, 1.04, -6.51, 0.246, 0.063, 0.24, 0.03);
    }
    // Hanging paper lanterns and knotted tassels
    const x = 2.92 * s,
      z = -2.7;
    cyl(black, x, 3.53, z, 0.018, 1.1);
    ball(lamp, x, 2.758, z, 0.346, 0.474, 0.346, 0, 0, 0, 48);
    for (const y of [2.331, 3.185]) {
      cyl(black, x, y, z, 0.169, 0.085);
      cyl(gold, x, y, z, 0.172, 0.02);
    }
    cyl(gold, x, 2.243, z, 0.016, 0.104);
    ball(red, x, 2.167, z, 0.043);
    cyl(red, x, 2.038, z, 0.031, 0.228, 0.056);
    cyl(gold, x, 2.12, z, 0.036, 0.026);
    glow("#ff621e", x, 2.76, z + 0.21, 2.21, 0.59);
    glow("#ff7426", x, 2.76, z + 0.36, 0.88, 0.33);
  }
  function floorLamp(x: number, z: number, y: number, scale: number) {
    const w = 0.41 * scale,
      h = 0.82 * scale;
    box(black, x, y + 0.07, z, w + 0.117, 0.14, w + 0.117, 0.023);
    box(lit("#ffcf85"), x, y + 0.14 + h * 0.5, z, w, h, w);
    for (const dx of [-1, 1])
      for (const dz of [-1, 1])
        box(oak, x + (dx * w) / 2, y + 0.14 + h * 0.52, z + (dz * w) / 2, 0.035, h + 0.074, 0.035);
    for (const dy of [0, 0.12, 0.88, 1]) box(black, x, y + 0.14 + h * dy, z, w + 0.048, 0.032, w + 0.048);
    glow("#ff9429", x, y + 0.14 + h * 0.5, z + 0.32, 2.1 * scale, 0.7);
    shade(x, z, w * 2.65, w * 2.65, y + 0.011);
  }
  floorLamp(-3.97, -1.99, 0, 1.05);
  floorLamp(4.13, -1.85, 0, 1.19);
  floorLamp(-4.02, 1.86, 0, 1.18);
  floorLamp(4.01, 3.86, 0, 1.7);
  floorLamp(-2.36, 4.52, 0, 1.38);
  // Quilted futon
  shade(-2.8, 0.1, 5.45, 4.72);
  box(black, -2.91, 0.163, 0.09, 3.45, 0.32, 2.85, 0.078);
  box(wood, -2.91, 0.288, 0.09, 3.62, 0.106, 2.99, 0.038);
  box("#faf0db", -2.9, 0.41, 0.09, 3.42, 0.255, 2.77, 0.115);
  box(wood, -4.53, 0.59, 0.09, 0.136, 1.135, 3, 0.04);
  function quilt(
    mat: Style,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    radius: number,
    angle = 0,
  ) {
    const g = new RoundedBoxGeometry(w, h, d, 9, radius);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = p.getX(i),
        b = p.getZ(i);
      p.setY(
        i,
        p.getY(i) +
          0.018 * Math.cos(b * 7 + a * 2.1) +
          0.012 * Math.cos(a * 14 - b * 4) +
          0.009 * Math.cos(a * 22 + b * 6),
      );
    }
    g.computeVertexNormals();
    add(g, mat, x, y, z, 0, 0, angle);
  }
  quilt("#fff1dc", -2.37, 0.589, 0.09, 2.49, 0.28, 2.835, 0.135);
  quilt("#ffe1c5", -3.4, 0.705, 0.09, 0.49, 0.179, 2.84, 0.078);
  quilt(silk, -1.805, 0.642, 0.09, 0.783, 0.252, 2.88, 0.077);
  for (const x of [-2.145, -2.11, -1.52, -1.485]) quilt(gold, x, 0.656, 0.09, 0.019, 0.24, 2.885, 0.009);
  for (const z of [-0.572, 0.755]) {
    quilt("#fff3e4", -4.06, 0.76, z, 0.761, 0.364, 1.18, 0.153, -0.34);
    quilt(teal, -3.81, 0.95, z, 0.399, 0.546, 0.868, 0.162, -0.46);
    box(gold, -3.616, 1.038, z, 0.022, 0.038, 0.067, 0.009, 0, -0.46);
  }
  // Low lacquer table with two zabuton cushions
  const tx = 1.51,
    tz = -0.422;
  for (const [x, z, a] of [
    [2.97, -0.34, -0.09],
    [1.52, -1.69, 0.073],
  ]) {
    shade(x, z, 1.74, 1.74);
    box(teal, x, 0.125, z, 1, 0.216, 0.969, 0.105, a);
    box(brass, x, 0.121, z, 1.007, 0.009, 0.975, 0.004, a);
    ball(gold, x, 0.234, z, 0.037, 0.009, 0.037);
  }
  shade(tx, tz, 3.4, 2.48, 0.014, 1);
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      box(black, tx + a * 0.799, 0.24, tz + b * 0.453, 0.137, 0.48, 0.139, 0.017);
      box(brass, tx + a * 0.799, 0.075, tz + b * 0.453, 0.14, 0.028, 0.142);
    }
  box(black, tx, 0.47, tz, 2.067, 0.156, 1.39, 0.052);
  box(gold, tx, 0.485, tz, 2.075, 0.021, 1.397, 0.01);
  box(wood, tx, 0.542, tz, 2.026, 0.034, 1.35, 0.014);
  box(silk, tx, 0.564, tz, 0.575, 0.008, 1.342);
  for (const s of [-1, 1]) box(gold, tx + s * 0.264, 0.57, tz, 0.013, 0.005, 1.34);
  // Candle and New Year's sake
  cyl(brass, 0.882, 0.583, -0.726, 0.174, 0.041, 0.12);
  cyl(lit("#ffb558"), 0.882, 0.732, -0.726, 0.114, 0.256);
  ball(lit("#fff6bd"), 0.882, 0.898, -0.726, 0.033, 0.09, 0.033);
  glow("#ff9e39", 0.882, 0.893, -0.697, 0.78, 0.78);
  for (const [x, z, size] of [
    [2.048, -0.714, 0.153],
    [1.893, -0.292, 0.089],
    [2.263, -0.366, 0.088],
  ]) {
    shade(x, z, size * 4, size * 4, 0.565);
    const big = size > 0.1;
    cyl("#ffeacc", x, 0.606, z, size * 0.8, 0.08, size * 0.6);
    if (big) {
      ball("#f9eee2", x, 0.799, z, 0.155, 0.236, 0.155);
      cyl("#fff4e4", x, 1.023, z, 0.061, 0.17, 0.091);
      cyl(gold, x, 1.107, z, 0.071, 0.026);
      cyl(black, x, 1.122, z, 0.045, 0.006);
      cyl(red, x, 0.803, z, 0.157, 0.097);
      cyl(gold, x, 0.803, z, 0.159, 0.009);
    } else {
      cyl("#fff3d4", x, 0.661, z, size * 1.23, 0.106, 0.057);
      cyl(gold, x, 0.712, z, size * 1.25, 0.017);
      cyl("#a86232", x, 0.722, z, 0.097, 0.006);
    }
  }
  cyl(black, 0.889, 0.602, -0.061, 0.193, 0.06, 0.129);
  cyl(gold, 0.889, 0.634, -0.061, 0.191, 0.01);
  for (let i = 0; i < 3; i++) {
    const x = 0.831 + i * 0.067;
    ball(["#ffa328", "#ffb136", "#fc8521"][i], x, 0.698 + i * 0.014, -0.083 + i * 0.033, 0.077, 0.069, 0.073);
    ball("#609237", x + 0.017, 0.764 + i * 0.014, -0.081 + i * 0.033, 0.037, 0.011, 0.017, 0.35);
  }
  for (const [x, z] of [
    [1.893, -0.292],
    [2.263, -0.366],
    [0.882, -0.726],
  ])
    shade(x, z, 0.49, 0.5, 0.568);
  // A brass call button and wall rocker
  const [x, y, z] = buttonAt;
  shade(x, z, 0.632, 0.574, 0.576);
  cyl(black, x, 0.606, z, 0.176, 0.068, 0.188);
  cyl(brass, x, 0.646, z, 0.168, 0.033, 0.178);
  cyl(gold, x, 0.667, z, 0.153, 0.019);
  cyl(flat("#550b21"), x, 0.678, z, 0.128, 0.014);
  const button = new T.Mesh(new T.SphereGeometry(1, 32, 16), new T.MeshBasicMaterial({ color: "#ff1014" }));
  button.scale.set(0.116, 0.071, 0.116);
  button.position.set(x, y, z);
  k.scene.add(button);
  ball(flat("#ff7863"), x - 0.036, 0.748, z + 0.025, 0.032, 0.006, 0.016);
  glow("#ff1d0a", x, y + 0.04, z + 0.028, 0.45, 0.54, false);
  const [sx, sy, sz] = switchAt;
  box(gold, sx, sy, sz, 0.192, 0.305, 0.061, 0.017);
  box(black, sx, sy, sz + 0.028, 0.162, 0.277, 0.04, 0.013);
  box(flat("#fff2bd"), sx, sy, sz + 0.061, 0.092, 0.142, 0.06, 0.009, 0, 0, 0.22);
  box(lit("#ff9943"), sx, sy + 0.102, sz + 0.052, 0.048, 0.011, 0.007);
  // Lacquer cabinet and plum branches
  box(wood, 4.188, 0.431, 0.41, 1.052, 0.835, 2.54, 0.032);
  box(black, 4.188, 0.878, 0.41, 1.13, 0.092, 2.66, 0.025);
  for (let i = 0; i < 3; i++) {
    box(black, 3.648, 0.444, 0.41 + i * 0.8 - 0.8, 0.037, 0.632, 0.754);
    cyl(gold, 3.601, 0.48, 0.41 + i * 0.8 - 0.8, 0.059, 0.08, 0.059, 16, -PI / 2);
  }
  ball("#135564", 4, 0.992, -0.323, 0.245, 0.074, 0.245);
  ball(teal, 4, 1.217, -0.323, 0.278, 0.301, 0.278);
  cyl(teal, 4, 1.492, -0.323, 0.104, 0.269, 0.173);
  cyl(gold, 4, 1.636, -0.323, 0.129, 0.038);
  function blossom(a: [number, number, number], dx: number, dy: number, dz: number, n: number) {
    const b: [number, number, number] = [a[0] + dx, a[1] + dy, a[2] + dz];
    stick(black, a, b, n * 0.0055, n * 0.0045);
    if (n <= 3) {
      for (let j = 0; j < 3; j++) {
        const x = b[0] + r() * 0.113 - 0.055,
          y = b[1] + r() * 0.131 - 0.064,
          z = b[2] + r() * 0.109 - 0.053;
        ball(r() < 0.5 ? "#fd3360" : "#ffa082", x, y, z, 0.04, 0.038, 0.042, 0, 0, 0, 6);
        ball(gold, x - 0.032, y, z + 0.024, 0.012, 0.012, 0.012, 0, 0, 0, 5);
      }
    }
    if (n > 1)
      for (const s of [-1, 1])
        blossom(
          b,
          dx * 0.69 + r() * 0.25 - 0.147,
          dy * 0.75 + r() * 0.154 - 0.061,
          dz * 0.78 + s * r() * 0.242,
          n - 1,
        );
  }
  for (let j = 0; j < 3; j++) blossom([4, 1.51, -0.323], -0.066, 0.293 + r() * 0.168, 0.19 * j - 0.19, 5);
  return button;
}
