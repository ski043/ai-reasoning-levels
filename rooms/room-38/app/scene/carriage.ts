import * as T from "three";
import { Craft, pi, tau, cos, sin, painted, surface, type Point, type Surface } from "./craft";
import { star, type Fabrics } from "./textiles";

export const gold = 0xe7ac55,
  honey = 0xfbd582,
  walnut = 0x955332,
  rosewood = 0x68371f,
  ebony = 0x32191c,
  pine = 0x104745;
export const ivory = 0xffe9be,
  red = 0xb31623;
export const signs = (text: string, w = 512, size = 98) =>
  painted(
    w,
    160,
    (c) => {
      c.fillStyle = "#162d2a";
      c.fillRect(0, 0, w, 160);
      c.lineWidth = 5;
      c.strokeStyle = "#dfbc78";
      c.strokeRect(7, 7, w - 14, 146);
      c.font = "bold " + size + "px Georgia,serif";
      c.fillStyle = "#ffdd8c";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(text, w / 2, 84);
    },
    "polish",
  );

export function panel(
  b: Craft,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  core: number,
  map: Surface,
  border = gold,
) {
  b.box(x, y, z, w, h, 0.055, ebony, "plain", 0.026);
  b.box(x, y, z + 0.03, w - 0.066, h - 0.074, 0.044, border, "gold", 0.018);
  b.box(x, y, z + 0.052, w - 0.096, h - 0.104, 0.044, core, map, 0.02);
}
function opening(
  b: Craft,
  w: number,
  h: number,
  rad: number,
  z: number,
  t: number,
  d: number,
  c: number,
  m: Surface,
) {
  function outline(p: T.Path, off: number) {
    const r = rad + off,
      x = w / 2 - rad,
      y = h / 2 - rad;
    p.moveTo(-x, y + r);
    p.lineTo(x, y + r);
    p.absarc(x, y, r, pi / 2, 0, true);
    p.lineTo(x + r, -y);
    p.absarc(x, -y, r, 0, -pi / 2, true);
    p.lineTo(-x, -y - r);
    p.absarc(-x, -y, r, -pi / 2, -pi, true);
    p.lineTo(-x - r, y);
    p.absarc(-x, y, r, pi, pi / 2, true);
    p.closePath();
  }
  const out = new T.Shape(),
    hole = new T.Path();
  outline(out, t);
  outline(hole, 0);
  out.holes.push(hole);
  const shape = new T.ExtrudeGeometry(out, {
    depth: d,
    bevelSegments: 2,
    bevelSize: 0.009,
    bevelThickness: 0.009,
    curveSegments: 12,
  });
  b.put(shape, c, m, 0, 0, z);
}

function windowFrame(b: Craft, f: Fabrics, w: number, h: number, front: boolean) {
  const rad = front ? 0.52 : 0.32;
  opening(b, w, h, rad, -0.17, 0.285, 0.21, 0x4f2319, "polish");
  opening(b, w + 0.06, h + 0.06, rad + 0.03, 0, 0.147, 0.094, walnut, "polish");
  opening(b, w + 0.09, h + 0.09, rad + 0.045, 0.074, 0.023, 0.04, gold, "gold");
  opening(b, w + 0.29, h + 0.29, rad + 0.145, 0.08, 0.02, 0.036, honey, "gold");
  opening(b, w - 0.04, h - 0.04, rad - 0.02, -0.103, 0.028, 0.145, 0xb4894b, "gold");
  for (const side of [-1, 1]) {
    const x = side * w * 0.328;
    b.box(x, 0, -0.065, 0.058, h, 0.104, ebony);
    b.box(x, 0, -0.01, 0.023, h, 0.015, gold, "gold");
    for (const y of [-1, 1]) b.box(x, y * (h * 0.5 - 0.069), 0.006, 0.084, 0.14, 0.026, gold, "gold", 0.012);
  }
  b.box(0, -h * 0.5 - 0.096, 0.137, w + 0.54, 0.105, 0.355, walnut, f.oak, 0.029);
  b.box(0, -h * 0.5 - 0.096, 0.317, w + 0.5, 0.018, 0.012, gold, "gold");
}
function curtains(b: Craft, f: Fabrics, w: number, y: number, height: number, rich: boolean) {
  b.rail([-w - 0.21, y + 0.03, 0.305], [w + 0.21, y + 0.03, 0.305], 0.034, gold, "gold");
  for (const side of [-1, 1]) {
    b.ball(side * (w + 0.25), y + 0.03, 0.305, 0.083, 0.083, 0.083, honey, "gold");
    for (let i = 0; i < 9; i++)
      b.ring(side * (w + 0.14 - i * 0.094), y, 0.307, 0.06, 0.012, gold, "gold", true);
    const pt = (u: number, v: number, plus = 0): Point => {
      const fold = cos(tau * (u * 6 + 0.2 * sin(6 * v + u * 9)));
      const tie = Math.pow(Math.abs(v - 0.676), 1.48);
      const len = 0.285 + tie * 1.57;
      return [
        side * (w + 0.235 - u * len - 0.047 * sin(10 * v) + fold * 0.021),
        y - v * height - 0.042 * (0.8 + 0.2 * fold) * v,
        0.375 + sin(pi * u) * 0.125 + (0.044 + tie * 0.1) * fold + plus + 0.032 * sin(v * 21) * v,
      ];
    };
    b.put(surface(96, 42, pt), rich ? 0x9b0e25 : 0x153b3d, f.velvet);
    for (const u of [0.94, 0.98]) {
      b.pipe(
        Array.from({ length: 36 }, (_, i) => pt(u, i / 35, 0.014)),
        u > 0.95 ? 0.013 : 0.006,
        honey,
        "gold",
      );
    }
    for (const offset of [0, 0.014, 0.028]) {
      b.pipe(
        Array.from({ length: 22 }, (_, i) => {
          const p = pt(i / 21, 0.666 + offset - (0.023 * i) / 21);
          return [p[0], p[1], 0.539 + sin((pi * i) / 21) * 0.048];
        }),
        0.021,
        gold,
        "gold",
      );
    }
    b.pipe(
      [
        [side * (w - 0.05), y - height * 0.67, 0.564],
        [side * (w - 0.14), y - height * 0.73, 0.589],
        [side * (w - 0.12), y - height * 0.79, 0.592],
      ],
      0.025,
      gold,
      "gold",
    );
    b.ball(side * (w - 0.12), y - height * 0.795, 0.592, 0.055, 0.061, 0.055, honey, "gold");
    b.cyl(side * (w - 0.12), y - height * 0.84, 0.592, 0.035, 0.077, 0.19, gold, "gold");
  }
}

export function lamp(b: Craft, f: Fabrics, x: number, y: number, z: number, wall = false) {
  b.group(x, y, z, 0, () => {
    if (wall) {
      b.box(0, -0.26, -0.27, 0.19, 0.42, 0.053, gold, "gold", 0.024);
      b.pipe(
        [
          [0, -0.36, -0.255],
          [0, -0.36, -0.06],
          [0, -0.28, 0],
          [0, -0.14, 0],
        ],
        0.038,
        gold,
        "gold",
      );
    } else {
      b.cyl(0, -0.765, 0, 0.143, 0.195, 0.09, gold, "gold");
      b.cyl(0, -0.703, 0, 0.079, 0.142, 0.055, 0xffcc72, "gold");
      b.cyl(0, -0.47, 0, 0.031, 0.049, 0.48, gold, "gold");
      b.ball(0, -0.455, 0, 0.101, 0.175, 0.101, 0x134641, "polish");
    }
    for (const dy of [-0.63, -0.29, -0.24, -0.18]) {
      if (!wall || dy > -0.4) b.cyl(0, dy, 0, 0.061, 0.06, 0.035, honey, "gold");
    }
    b.cyl(0, 0, 0, 0.193, 0.31, 0.415, ivory, f.plisse, 64);
    for (const i of [-1, 1]) b.ring(0, i * 0.209, 0, i > 0 ? 0.193 : 0.31, 0.016, gold);
    b.ball(0, 0.236, 0, 0.046, 0.071, 0.046, gold, "gold");
    b.glow(0, 0.01, 0.05, 1.96, 0x975117, true);
    b.glow(0, -0.1, 0.26, 0.94, 0x743208, true);
  });
}

function ceiling(b: Craft, f: Fabrics) {
  const curve = (u: number, z: number, r = 1.18): Point => {
    const angle = (Math.max(-1, Math.min(1, u)) * pi) / 2;
    return [Math.sign(u) * 2.18 + sin(angle) * r, 2.93 + cos(angle) * r, z];
  };
  b.face(0, 4.107, 1.12, 4.42, 9.65, 0xfefdf9, f.sky, 0, pi / 2);
  for (const s of [-1, 1]) {
    b.put(
      surface(32, 4, (u, v) => curve((0.00001 + 0.99999 * u) * s, -3.64 + 9.51 * v)),
      0xa76c4e,
      f.grain,
    );
    for (const i of [0.15, 0.27, 0.65, 0.78, 0.92]) {
      const [x, y] = curve(i * s, 0, 1.14);
      b.rail([x, y, -3.6], [x, y, 5.83], 0.021, gold, "gold");
    }
    for (const x of [2.06, 1.97, 1.36]) b.box(s * x, 4.075, 1.13, 0.024, 0.032, 9.53, gold, "gold");
    b.box(2.18 * s, 4.05, 1.13, 0.136, 0.098, 9.53, walnut, f.oak, 0.025);
  }
  for (let z = -3.51; z < 5.99; z += 1.55) {
    for (const dz of [-0.106, 0, 0.106]) {
      const pts: Point[] = [];
      for (let i = -22; i <= 22; i++) if (i) pts.push(curve(i / 22, z + dz, 1.15));
      b.pipe(pts, dz ? 0.018 : 0.09, dz ? gold : rosewood, dz ? "gold" : "polish", false, 78);
    }
  }
  for (const z of [-1.19, 1.93, 5.02]) {
    b.cyl(0, 3.97, z, 0.41, 0.49, 0.11, gold, "gold", 64);
    b.ball(0, 3.927, z, 0.435, 0.142, 0.435, 0xffe0a2, "lamp");
    b.ring(0, 3.91, z, 0.431, 0.035, gold);
    b.ball(0, 3.774, z, 0.076, 0.057, 0.076, gold, "gold");
    b.glow(0, 3.68, z, 2.4, 0xac652d, true);
  }
}

function rear(b: Craft, f: Fabrics) {
  b.group(0, 0, 5.77, pi, () => {
    b.box(0, 2, -0.1, 6.8, 4.28, 0.2, walnut, f.oak);
    for (const s of [-1, 1]) {
      panel(b, s * 2.08, 1.62, 0.03, 1.87, 2.81, 0x155050, f.silk);
      b.box(s * 0.94, 1.58, 0.124, 0.176, 3.16, 0.22, rosewood, f.grain, 0.023);
      b.box(s * 0.936, 1.58, 0.241, 0.035, 3.08, 0.025, gold, "gold");
      b.group(s * 1.65, 2.2, 0.37, 0, () => lamp(b, f, 0, 0, 0, true));
    }
    panel(b, 0, 1.57, 0.01, 1.68, 3.11, walnut, f.grain);
    for (let i = 0; i < 3; i++) panel(b, 0, 0.56 + i * 0.935, 0.107, 1.38, 0.809, rosewood, f.grain);
    b.face(0, 2.443, 0.19, 1.05, 0.325, 0xffffff, signs("SUITE   38", 512, 71));
    b.box(-0.623, 1.22, 0.198, 0.107, 0.37, 0.06, honey, "gold", 0.018);
    b.rail([-0.62, 1.28, 0.21], [-0.62, 1.28, 0.332], 0.036, gold, "gold");
    b.rail([-0.62, 1.28, 0.327], [-0.413, 1.28, 0.327], 0.035, gold, "gold");
    b.ball(-0.62, 1.16, 0.244, 0.028, 0.042, 0.01, ebony);
    const clock = painted(480, 480, (c) => {
      c.translate(240, 240);
      c.fillStyle = "#ffebc6";
      c.fillRect(-240, -240, 480, 480);
      c.fillStyle = "#25171a";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = "38px Georgia";
      for (let i = 0; i < 60; i++) {
        c.rotate(tau / 60);
        c.fillRect(-2, -221, 4, i % 5 ? 10 : 21);
      }
      for (let i = 1; i <= 12; i++) c.fillText(String(i), 173 * sin((i * pi) / 6), -173 * cos((i * pi) / 6));
      c.fillStyle = "#be822d";
      star(c, 0, 0, 112, 8, 0.3);
    });
    b.group(0, 3.525, 0.093, 0, () => {
      b.put(new T.CylinderGeometry(0.34, 0.34, 0.085, 64), gold, "gold", 0, 0, 0, pi / 2);
      b.put(new T.CircleGeometry(0.34, 64), ivory, clock, 0, 0, 0.044);
      b.ring(0, 0, 0.047, 0.34, 0.039, gold, "gold", true);
      b.rail([0, 0, 0.061], [-0.15, 0.099, 0.061], 0.019, ebony);
      b.rail([0, 0, 0.062], [0.19, 0.139, 0.062], 0.013, ebony);
      b.ball(0, 0, 0.076, 0.031, 0.031, 0.015, gold, "gold");
    });
  });
}

export function carriage(b: Craft, f: Fabrics) {
  for (let i = 0; i < 22; i++) {
    const x = (i - 10.5) * 0.307;
    for (let j = 0; j < 3; j++)
      b.box(
        x,
        -0.061,
        -2.03 + j * 3.16 + (i % 2) * 0.46,
        0.303,
        0.116,
        3.15,
        i % 3 ? 0x9e6442 : 0x875237,
        f.grain,
        0.007,
      );
  }
  b.box(0, -0.141, 1, 6.83, 0.18, 9.75, ebony);
  b.box(0.036, 0.006, 0.95, 1.924, 0.015, 5.9, ebony);
  b.face(0.036, 0.015, 0.95, 1.91, 5.87, 0xffffff, f.runner, 0, -pi / 2);
  for (let i = 0; i < 82; i++)
    for (const end of [-1, 1])
      b.box((i - 39) * 0.023, 0.009, 0.95 + 2.992 * end, 0.012, 0.012, 0.118 + sin(i * 18) * 0.018, 0xe8c694);

  b.group(0, 0, -3.59, 0, () => {
    for (const s of [-1, 1]) {
      b.box(2.905 * s, 2, -0.12, 0.96, 4.24, 0.24, rosewood, f.grain);
      b.box(3.168 * s, 1.71, 0.042, 0.235, 3.42, 0.226, walnut, f.grain, 0.042);
      b.box(3.168 * s, 1.71, 0.163, 0.04, 3.42, 0.015, gold, "gold");
    }
    b.box(0, 3.827, -0.12, 5.19, 0.788, 0.24, rosewood, f.oak);
    b.box(0, 0.302, -0.12, 5.19, 0.625, 0.24, walnut, f.oak);
    b.group(0, 2.03, 0, 0, () => windowFrame(b, f, 4.866, 2.84, true));
    curtains(b, f, 2.538, 3.509, 2.947, true);
    b.box(0, 0.239, 0.366, 4.8, 0.449, 0.74, walnut, f.oak, 0.032);
    for (let i = -2; i <= 2; i++) panel(b, i * 0.93, 0.231, 0.72, 0.891, 0.351, rosewood, f.oak);
    b.box(0, 0.521, 0.522, 4.77, 0.187, 0.72, 0x145858, f.velvet, 0.086);
    b.box(0, 0.523, 0.879, 4.62, 0.014, 0.015, gold, "gold");
    b.shadow(0, 0.018, 0.67, 6.5, 2.44, 0.93);
  });
  for (const side of [-1, 1])
    b.group(3.36 * side, 0, 1.11, (-side * pi) / 2, () => {
      b.box(0, 0.492, -0.098, 9.52, 1, 0.205, walnut, f.oak);
      b.box(0, 3.203, -0.096, 9.52, 0.56, 0.201, rosewood, f.oak);
      for (let i = -4; i <= 4; i++) panel(b, i * 1.02, 0.478, 0.013, 0.93, 0.712, rosewood, f.grain);
      for (const y of [0.104, 0.937, 3.006]) {
        b.box(0, y, 0.066, 9.52, 0.117, 0.16, walnut, f.oak, 0.018);
        b.box(0, y + 0.018, 0.151, 9.54, 0.019, 0.014, gold, "gold");
      }
      const winStart = side === 1 ? -1.28 : -4.05,
        winEnd = side === 1 ? 1.44 : -1.55;
      for (const [a, d] of [
        [-4.76, winStart],
        [winEnd, 4.74],
      ]) {
        const w = d - a;
        b.box(a + w / 2, 1.97, -0.105, w, 2.055, 0.21, 0x175253, f.silk);
        if (w > 1) for (let i = 1; i < w; i++) b.box(a + i, 1.97, 0.02, 0.029, 1.98, 0.03, 0xad794e, "gold");
      }
      const mid = (winStart + winEnd) / 2;
      b.group(mid, 1.987, 0, 0, () => {
        windowFrame(b, f, winEnd - winStart, 1.85, false);
        curtains(b, f, (winEnd - winStart) / 2 + 0.02, 1.033, 1.94, false);
      });
      for (let i = -4.51; i < 4.77; i += 1.52) {
        if (i > winStart - 0.22 && i < winEnd + 0.22) continue;
        b.box(i, 1.955, 0.054, 0.16, 2.06, 0.137, walnut, f.grain, 0.016);
        b.box(i, 1.955, 0.127, 0.02, 2.06, 0.02, gold, "gold");
      }
      if (side < 0) lamp(b, f, 0.294, 2.251, 0.377, true);
      lamp(b, f, side < 0 ? -0.916 : -2.691, 2.251, 0.377, true);
    });
  ceiling(b, f);
  rear(b, f);
}
