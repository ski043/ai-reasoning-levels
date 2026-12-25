import { Craft, cos, sin, pi, tau, pow, abs, surface, painted, type Point, type Surface } from "./craft";
import { ivory, walnut, rosewood, honey, gold, ebony, lamp, panel } from "./carriage";
import { star, type Fabrics } from "./textiles";

export function pillow(
  b: Craft,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  angle: number,
  tilt: number,
  c: number,
  m: Surface,
  trim = ivory,
) {
  b.group(
    x,
    y,
    z,
    angle,
    () => {
      const pt = (u: number, v: number, side: number): Point => {
        const a = u * 2 - 1,
          t = v * 2 - 1,
          edge = (1 - a * a) * (1 - t * t);
        const puff = pow(Math.max(0, edge), 0.41);
        const pleat =
          (0.055 * sin(u * 37) + 0.06 * sin(u * 19 + v * 4)) * pow(t, 6) +
          0.058 * cos(v * 33 + u * 7) * pow(a, 6);
        return [
          a * w * 0.5 * (1 - 0.046 * t * t + 0.014 * sin(v * 14)),
          -t * h * 0.5 * (1 - 0.073 * a * a + 0.021 * sin(u * 11)),
          d * 0.5 * (puff * side + pleat * 1.12 + 0.094 * cos(u * 6 + v)),
        ];
      };
      for (const side of [1, -1])
        b.put(
          surface(40, 32, (u, v) => pt(u, v, side)),
          c,
          m,
        );
      const rim: Point[] = [];
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 24; i++) {
          const t = i / 24;
          rim.push(
            pt(
              j === 0 ? t : j === 1 ? 1 : j === 2 ? 1 - t : 0,
              j === 0 ? 0 : j === 1 ? t : j === 2 ? 1 : 1 - t,
              0,
            ),
          );
        }
      b.pipe(rim, 0.009, trim, "plain", true, 138);
    },
    tilt,
    0.062 * cos(z * 28),
  );
}

function print() {
  return painted(832, 512, (c) => {
    c.fillStyle = "#fce5b7";
    c.fillRect(0, 0, 832, 512);
    c.translate(16, 16);
    c.fillStyle = "#083a49";
    c.fillRect(0, 0, 800, 480);
    c.fillStyle = "#f8b369";
    c.beginPath();
    c.arc(480, 236, 122, 0, tau);
    c.fill();
    for (let i = 0; i < 3; i++) {
      c.fillStyle = ["#5e9693", "#276060", "#092a33"][i];
      c.beginPath();
      c.moveTo(0, 480);
      for (let j = 0; j < 16; j++) c.lineTo(j * 58, 240 + i * 84 + sin(i + j * 1.33) * 56 + sin(j * 2) * 33);
      c.lineTo(800, 480);
      c.closePath();
      c.fill();
    }
    c.fillStyle = "#eec781";
    for (let i = 0; i < 31; i++) star(c, (i * 167) % 800, 109 + ((i * 58) % 90), i % 8 ? 2 : 8, 4);
    c.fillStyle = "#fdecca";
    c.font = "52px Georgia";
    c.textAlign = "center";
    c.fillText("N O R T H S T A R", 400, 76);
    for (let i = 0; i < 22; i++) {
      const x = i * 37 + 8,
        h = 85 + sin(i * 2.7) * 77;
      c.fillStyle = "#071e29";
      c.beginPath();
      c.moveTo(x - 37, 480);
      c.lineTo(x, 480 - h);
      c.lineTo(x + 41, 480);
      c.fill();
    }
  });
}

export function bed(b: Craft, f: Fabrics) {
  const mid = -1.12;
  b.shadow(-2.04, 0.021, mid, 4.35, 4.71, 0.99);
  b.shadow(-2.064, 0.022, mid, 3.86, 4.34, 0.9);
  b.box(-2.051, 0.237, mid, 2.349, 0.435, 2.703, rosewood, f.grain, 0.061);
  b.box(-2.08, 0.446, mid, 2.587, 0.191, 2.828, walnut, f.oak, 0.065);
  b.box(-2.08, 0.477, mid, 2.6, 0.032, 2.837, gold, "gold", 0.015);
  b.box(-2.06, 0.632, mid, 2.569, 0.283, 2.833, ivory, f.velvet, 0.128);
  b.group(-3.19, 0, mid, pi / 2, () => {
    panel(b, 0, 1.085, 0.011, 3.15, 1.161, walnut, f.oak);
    for (let i = -4; i <= 4; i++) {
      b.box(i * 0.321, 1.092, 0.151, 0.32, 0.967, 0.185, 0x175054, "polish", 0.085);
      for (const y of [0.86, 1.29]) b.ball(i * 0.321, y, 0.241, 0.021, 0.021, 0.011, gold, "gold");
    }
    for (const end of [-1, 1]) {
      b.cyl(1.5 * end, 0.94, 0.119, 0.049, 0.061, 1.465, gold, "gold");
      b.ball(1.5 * end, 1.679, 0.119, 0.079, 0.095, 0.079, gold, "gold");
    }
    b.rail([-1.501, 1.619, 0.164], [1.501, 1.619, 0.164], 0.034, gold, "gold");
    b.box(0, 2.293, -0.045, 1.993, 1.167, 0.137, rosewood, f.oak, 0.034);
    panel(b, 0, 2.293, 0.026, 1.916, 1.097, ebony, "plain");
    b.face(0, 2.293, 0.128, 1.745, 0.93, 0xffffff, print());
  });

  // Rounded folds wrap the mattress. A raised seam and the frayed edges of the
  // tartan follow the same surface so they remain attached from any viewpoint.
  function blanket(u: number, v: number, layer: number): Point {
    const a = Math.max(0, (u - 0.82) / 0.18),
      t = 2 * v - 1,
      q = Math.max(0, (abs(t) - 0.838) / 0.162);
    const base = -3.033 + Math.min(u, 0.82) * 2.53;
    const x = base + 0.258 * sin(a * pi * 0.51) + 0.018 * sin(12 * t) * a + 0.011 * sin(37 * t) * a;
    const z =
      mid +
      Math.max(-0.838, Math.min(0.838, t)) * 1.535 +
      Math.sign(t) * (0.216 * sin(q * 1.63) + 0.026 * cos(31 * u) * q);
    const ridges =
      0.014 * sin(39 * u + sin(v * 12) * 2) + 0.011 * sin(61 * v + sin(8 * u)) + 0.008 * sin(u * 57 - v * 27);
    const border = layer === 1 ? 0.067 * pow(abs(sin(14 * u) * sin(34 * v)), 0.46) : 0;
    return [
      x + layer * a * 0.035,
      0.842 -
        0.361 * a ** 1.95 -
        0.343 * q ** 1.87 +
        0.186 * a * q +
        ridges +
        0.013 * cos(u * 12 + t * 19) +
        layer * 0.04 +
        border,
      z + Math.sign(t) * q * layer * 0.027,
    ];
  }
  b.put(
    surface(108, 128, (u, v) => blanket(u, v, 0)),
    0xfff9ec,
    f.velvet,
  );
  b.put(
    surface(96, 132, (u, v) => blanket(0.34 + 0.66 * u, v, 1)),
    0x15585c,
    f.jacquard,
  );
  const runner = (u: number, v: number): Point => {
    const [x, y, z] = blanket(0.57 + u * 0.438 + sin(v * 17) * 0.005, v, 2);
    return [x, y + 0.09 + 0.03 * sin(v * 39 + cos(u * 9)) + 0.018 * sin(u * 21 + v * 9) - 0.115 * u ** 7, z];
  };
  b.put(surface(68, 137, runner), 0xffffff, f.plaid);
  for (const u of [0.012, 0.035, 0.963, 0.985]) {
    b.pipe(
      Array.from({ length: 111 }, (_, i) => {
        const [x, y, z] = runner(u, i / 110);
        return [x, y + 0.007, z];
      }),
      0.008,
      honey,
    );
  }
  for (let i = 0; i < 62; i++)
    for (const v of [0, 1]) {
      const [x, y, z] = runner(i / 62, v);
      b.rail(
        [x, y, z],
        [x + 0.022 * sin(i * 14), y - 0.099 + 0.019 * cos(i * 19), z + (v - 0.5) * 0.043],
        0.007,
        i % 3 ? honey : 0xcb4947,
      );
    }
  b.put(
    surface(40, 114, (u, v) => {
      const [x, y, z] = blanket(0.267 + 0.137 * u, v, 0);
      return [
        x,
        y + 0.104 + 0.056 * pow(Math.max(0, sin(u * pi)), 0.35) + 0.015 * cos(37 * v),
        z + (v - 0.5) * 0.107,
      ];
    }),
    0xfff5e1,
    f.velvet,
  );
  for (let i = -1; i <= 1; i++) {
    const z = mid + i * 0.84;
    b.shadow(-2.46, 0.922, z, 1.51, 1.39);
    pillow(b, -2.72, 1.194, z, 1.002, 0.82, 0.388, pi / 2 + i * 0.099, -0.28, 0xfff8eb, f.velvet);
  }
  for (const side of [-1, 1]) {
    pillow(
      b,
      -2.365,
      1.17,
      mid + side * 0.813,
      0.794,
      0.723,
      0.355,
      pi / 2 + side * 0.253,
      -0.28,
      0xffffff,
      f.plaid,
      honey,
    );
    pillow(
      b,
      -2.383,
      1.15,
      mid + side * 0.282,
      0.704,
      0.64,
      0.389,
      pi / 2 - side * 0.099,
      -0.45,
      0xfff5df,
      f.velvet,
    );
  }
  const embroidery = painted(512, 256, (c) => {
    c.fillStyle = "#990f1d";
    c.fillRect(0, 0, 512, 256);
    c.strokeStyle = "#f5c97b";
    c.lineWidth = 3;
    c.strokeRect(16, 16, 480, 224);
    c.fillStyle = "#ffdfa0";
    c.beginPath();
    c.arc(256, 128, 46, 0, tau);
    c.stroke();
    star(c, 256, 128, 69, 4, 0.219);
    star(c, 256, 128, 39, 8, 0.36);
    for (const s of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        const x = 256 + (131 - j * 11) * s;
        c.fillRect(x - 43, 112 + j * 14, 86 - j * 16, 7);
      }
    }
    for (let i = 0; i < 30; i++) {
      const x = 37 + 15 * i,
        y = i % 2 ? 37 : 218;
      star(c, x, y, 5, 4, 0.27);
    }
  });
  pillow(b, -2.069, 1.123, mid, 0.907, 0.506, 0.33, pi / 2 - 0.247, -0.28, 0xffffff, embroidery, honey);

  b.box(-2.582, 0.469, -2.912, 0.861, 0.902, 0.594, walnut, f.grain, 0.04);
  b.box(-2.582, 0.943, -2.912, 0.959, 0.088, 0.683, rosewood, f.oak, 0.035);
  b.box(-2.582, 0.963, -2.912, 0.969, 0.022, 0.686, gold, "gold", 0.009);
  b.shadow(-2.49, 0.986, -2.912, 0.71, 0.678);
  lamp(b, f, -2.49, 1.789, -2.913);
  pillow(b, -1.365, 0.924, -3.103, 0.801, 0.641, 0.32, -0.11, -0.209, 0x93202e, f.jacquard, honey);
  pillow(b, -0.877, 0.862, -3.004, 0.593, 0.543, 0.352, 0.16, -0.234, 0xffffff, f.plaid, honey);
  pillow(b, 1.28, 0.9, -3.077, 0.747, 0.626, 0.33, -0.129, -0.281, 0xffffed, f.jacquard, honey);
}
