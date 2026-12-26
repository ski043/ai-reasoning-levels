import * as T from "three";
import { paint, random } from "./art";
import {
  type V,
  type Finish,
  type Paint,
  Studio,
  surface,
  brass,
  bronze,
  gold,
  pearl,
  glow,
  enamel,
  tau,
  sin,
  cos,
} from "./studio";

const pi = Math.PI,
  ink = 0x15141a;
const rand = random(3114);
const pow = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p;

function cushion(s: Studio, p: V, size: V, material: Paint, piping: Paint, rot: V) {
  s.at(
    p,
    0,
    () => {
      const point = (u: number, v: number): V => {
        const angle = u * tau,
          latitude = (v - 0.5) * pi;
        const a = pow(cos(angle), 0.44) * pow(cos(latitude), 0.64);
        const b = pow(sin(angle), 0.44) * pow(cos(latitude), 0.64);
        const c = pow(sin(latitude), 0.72);
        const tuck = 0.069 * (sin(a * 24 + b * 31) + cos(a * 19 - b * 25)) * Math.max(a * a, b * b);
        return [size[0] * 0.5 * a, size[1] * 0.5 * c * (1 + tuck + 0.16 * a * a * b * b), size[2] * 0.5 * b];
      };
      s.add(surface(64, 26, point), material, [0, 0, 0]);
      s.line(
        Array.from({ length: 40 }, (_, i) => point(i / 40, 0.5)),
        0.009,
        piping,
        80,
        true,
      );
    },
    rot,
  );
}

function bed(s: Studio, wood: Finish, cloth: T.Texture) {
  const linen: Finish = { color: 0xfff7eb, map: cloth, repeat: [4, 4] };
  const blue: Finish = { color: 0x167275, map: cloth, gloss: 0.18, repeat: [3, 3] };
  const copper: Finish = { color: 0xda6b37, map: cloth, gloss: 0.24 };
  s.at([-2.96, 0, -0.31], 0, () => {
    s.shadow([0, 0.027, 0], 4.9, 4.12);
    s.shadow([0.59, 0.028, 0], 3.96, 3.84);
    s.box([0, 0.135, 0], [2.65, 0.24, 2.67], ink, 0.058);
    s.box([0, 0.237, 0], [2.78, 0.071, 2.78], brass, 0.032);
    s.box([0, 0.347, 0], [2.87, 0.196, 2.84], wood, 0.078);
    s.box([0, 0.425, 0], [2.86, 0.036, 2.86], gold, 0.016);
    s.box([0, 0.575, 0], [2.76, 0.29, 2.743], linen, 0.14);
    // Scalloped panels at the head of the bed.
    for (let i = -5; i <= 5; i++) {
      const z = i * 0.291,
        h = 1.64 + 0.58 * cos(i * 0.265);
      s.box([-1.337, h / 2, z], [0.17, h, 0.329], brass, 0.084);
      s.box([-1.265, h / 2, z], [0.224, h - 0.074, 0.289], blue, 0.106);
      s.ball([-1.26, h - 0.096, z], [0.095, 0.176, 0.139], blue);
      s.line(
        [
          [-1.253, h - 0.055, z - 0.14],
          [-1.25, h + 0.069, z],
          [-1.253, h - 0.055, z + 0.14],
        ],
        0.016,
        brass,
      );
    }
    // Rounded folds over the mattress and a quilted, corded runner.
    function duvet(u: number, v: number): V {
      const a = u * 1.98 - 0.84,
        b = (v - 0.5) * 3.53;
      const side = Math.abs(b),
        sx = Math.max(0, a - 0.925),
        sz = Math.max(0, side - 1.205);
      const ripple =
        0.014 * sin(b * 5.2 + sin(a * 5)) + 0.009 * sin(a * 11 - b * 7) + 0.006 * sin(b * 24 + sin(a * 9));
      const fold = 0.083 * Math.exp(-(((a + 0.51) / 0.18) ** 2));
      const top = 0.799 + fold + ripple + 0.016 * cos(a * 5) * cos(b * 4);
      const dropX = Math.sqrt(0.006 + sx * sx) * 0.19,
        dropZ = Math.sqrt(0.007 + sz * sz);
      return [
        a,
        top - dropZ * 0.922 - dropX + 0.094 + sz * 0.052 * sin(a * 23),
        Math.sign(b) * (Math.min(side, 1.205) + 0.265 * Math.tanh(sz * 6.7) + 0.024 * sz * sin(a * 24)),
      ];
    }
    const wrapped = (u: number, v: number): V => {
      const a = u * 3.04 - 1.204,
        tail = Math.max(0, a - 1.18);
      const [, y, z] = duvet((Math.min(a, 1.23) + 0.84) / 1.98, v);
      return [
        Math.min(1.18, a) + 0.308 * Math.tanh(tail * 5.75) + 0.019 * tail * sin(v * 49),
        y - 0.765 * tail + 0.018 * tail * sin(v * 56) + Math.max(0, 0.66 - y) * tail * 0.7,
        z,
      ];
    };
    s.add(surface(85, 96, wrapped), linen, [0, 0, 0]);
    for (const a of [0.064, 0.078])
      s.line(
        Array.from({ length: 70 }, (_, j) => wrapped(a, j / 69)),
        0.013,
        0xbe9354,
        85,
      );
    const quilt = (u: number, v: number): V => {
      const [x, y, z] = wrapped(0.529 + 0.25 * u, v);
      return [x, y + 0.032 + 0.008 * sin(u * 9 * pi) ** 2 + 0.006 * sin(v * 31 * pi) ** 2, z * 1.026];
    };
    s.add(surface(42, 114, quilt), blue, [0, 0, 0]);
    for (const a of [0, 0.047, 0.083, 0.92, 0.95, 1]) {
      s.line(
        Array.from({ length: 85 }, (_, j) => quilt(a, j / 84)),
        a === 1 || a === 0 ? 0.012 : 0.007,
        0xd7af64,
        96,
      );
    }
    for (let j = 0; j < 56; j++) {
      const [x, y, z] = quilt(j / 55, 0);
      s.rod([x, y, z], [x + 0.02 * sin(j), y - 0.07 - rand() * 0.066, z - 0.026], 0.007, 0xd3b275);
    }
    for (const side of [-1, 1]) {
      cushion(s, [-0.956, 1.066, side * 0.637], [0.974, 0.367, 1.23], linen, 0xe9d3b2, [
        0,
        0,
        -1.18 + side * 0.036,
      ]);
      cushion(s, [-0.727, 0.982, side * 0.642], [0.823, 0.322, 1.18], linen, 0xf5e6d4, [
        0.056 * side,
        0.024,
        -0.87,
      ]);
      cushion(s, [-0.425, 1.057, side * 0.596], [0.655, 0.232, 0.69], blue, 0xcf9843, [
        0.09 * side,
        -0.07 * side,
        -1.22,
      ]);
    }
    cushion(s, [-0.208, 1.021, 0], [0.383, 0.266, 0.847], copper, 0xf6bc67, [0, 0.04, -0.84]);
  });
  for (const z of [-2.16, 1.55]) {
    s.at([-3.72, 0, z], 0, () => {
      s.shadow([0, 0.005, 0], 1.72, 1.26);
      s.box([-0.074, 0.316, 0], [0.81, 0.578, 0.699], wood, 0.048);
      s.box([0.338, 0.326, 0], [0.046, 0.515, 0.63], enamel, 0.016);
      for (const h of [0.212, 0.454]) {
        s.box([0.367, h, 0], [0.026, 0.218, 0.575], wood, 0.012);
        s.ball([0.403, h, 0], [0.046, 0.036, 0.036], gold);
      }
      s.box([-0.064, 0.618, 0], [0.889, 0.057, 0.756], brass, 0.023);
      s.box([-0.064, 0.665, 0], [0.91, 0.069, 0.782], enamel, 0.027);
      lamp(s, [0, 0.7, 0], 1);
    });
  }
}

function lamp(s: Studio, p: V, k: number) {
  s.at(p, 0, () => {
    s.shadow([0, 0.002, 0], 0.74 * k, 0.74 * k);
    s.cyl([0, 0.025, 0], 0.186 * k, 0.05, brass, 0.18 * k);
    s.lathe(
      [0, 0, 0],
      [
        [0.174, 0.05],
        [0.121, 0.075],
        [0.068, 0.14],
        [0.093, 0.23],
        [0.058, 0.34],
        [0.032, 0.36],
        [0.03, 0.58],
      ].map((pair) => pair.map((v) => v * k)),
      enamel,
    );
    for (const y of [0.08, 0.32, 0.37, 0.5])
      s.torus([0, y * k, 0], (y === 0.08 ? 0.123 : y === 0.32 ? 0.068 : 0.039) * k, 0.012, gold);
    const shade = surface(128, 12, (u, v) => {
      const a = tau * u,
        r = (0.31 - v * 0.094 + 0.014 * cos(a * 48)) * k;
      return [r * cos(a), (0.45 + 0.343 * v) * k, r * sin(a)];
    });
    s.add(shade, pearl, [0, 0, 0]);
    for (const [h, r] of [
      [0.45, 0.31],
      [0.793, 0.216],
    ])
      s.torus([0, h * k, 0], r * k, 0.014, brass);
    s.ball([0, 0.546 * k, 0], [0.119 * k, 0.135 * k, 0.119 * k], glow);
    s.halo([0.04, 0.59 * k, 0.04], 2.65 * k, 0xff822e, 0.66);
  });
}

function chair(s: Studio, p: V, angle: number, cloth: T.Texture) {
  const velvet: Finish = { color: 0xd25b31, map: cloth, gloss: 0.22, repeat: [2, 2] };
  const seam = 0xe69354;
  s.at(p, angle, () => {
    s.shadow([0, 0.026, 0], 2.5, 2.2);
    s.cyl([0, 0.105, 0], 0.467, 0.204, bronze, 0.546);
    s.torus([0, 0.169, 0], 0.524, 0.026, gold);
    s.cyl([0, 0.269, 0], 0.593, 0.221, velvet, 0.68);
    s.torus([0, 0.365, 0], 0.653, 0.018, seam);
    s.ball([0, 0.417, 0.052], [0.625, 0.164, 0.625], velvet);
    s.torus([0, 0.474, 0.058], 0.598, 0.01, seam);
    const side = (u: number, v: number): V => {
      const a = (u - 0.5) * 4.08;
      const d = 0.657 + 0.118 * cos(v * tau) + 0.056 * sin(v * tau);
      const y = 0.24 + (0.67 + 0.36 * cos(a)) * (0.5 + 0.5 * sin(v * tau));
      return [d * sin(a), y, -d * cos(a)];
    };
    s.add(surface(88, 34, side), velvet, [0, 0, 0]);
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20 - 0.5) * 4.09;
      const h = 0.881 + 0.343 * cos(a);
      const x = sin(a),
        z = -cos(a);
      s.ball(
        [0.626 * x, 0.5 * (h + 0.344), 0.626 * z],
        [0.104, (h - 0.275) * 0.537, 0.135],
        velvet,
        [0, -a, 0],
        16,
      );
      if (i === 0 || i === 20)
        s.ball(
          [0.659 * x, 0.5 * (h + 0.34), 0.659 * z],
          [0.119, (h - 0.267) * 0.524, 0.113],
          velvet,
          [0, -a, 0],
          16,
        );
    }
    s.line(
      Array.from({ length: 62 }, (_, j) => side(j / 61, 0.25)),
      0.015,
      seam,
      72,
    );
    cushion(
      s,
      [0.116, 0.735, -0.247],
      [0.585, 0.22, 0.54],
      { color: 0xf9c683, map: cloth },
      0xf3ce92,
      [1.19, 0.24, -0.066],
    );
  });
}

function table(s: Studio, p: V) {
  s.at(p, 0, () => {
    s.shadow([0, 0.027, 0], 1.72, 1.3);
    s.lathe(
      [0, 0, 0],
      [
        [0, 0.026],
        [0.363, 0.026],
        [0.35, 0.064],
        [0.148, 0.11],
        [0.089, 0.186],
        [0.07, 0.51],
        [0.221, 0.62],
      ],
      brass,
    );
    s.cyl([0, 0.628, 0], 0.501, 0.062, enamel);
    s.torus([0, 0.65, 0], 0.501, 0.017, brass);
    s.torus([0, 0.66, 0], 0.455, 0.005, gold);
    s.at([0.131, 0.66, -0.165], 0, () => {
      s.lathe(
        [0, 0, 0],
        [
          [0, 0],
          [0.123, 0],
          [0.161, 0.26],
          [0.159, 0.287],
          [0.146, 0.287],
          [0.137, 0.232],
          [0, 0.232],
        ],
        gold,
      );
      s.cyl([0, 0.237, 0], 0.149, 0.011, 0x82969a);
      for (let i = 0; i < 14; i++)
        s.box([rand() * 0.223 - 0.103, 0.257, rand() * 0.19 - 0.096], [0.047, 0.048, 0.042], 0xccddde, 0.006, [
          rand(),
          rand(),
          rand(),
        ]);
      for (const j of [-1, 1]) s.torus([j * 0.159, 0.217, 0], 0.036, 0.008, brass, [0, 0, 0]);
      s.at(
        [0, 0.168, 0],
        0,
        () => {
          s.lathe(
            [0, 0, 0],
            [
              [0.071, 0],
              [0.071, 0.243],
              [0.061, 0.28],
              [0.028, 0.318],
              [0.024, 0.43],
            ],
            { color: 0x143d21, gloss: 1 },
          );
          s.cyl([0, 0.411, 0], 0.028, 0.157, brass, 0.026);
          s.cyl([0, 0.481, 0], 0.034, 0.048, gold, 0.033);
          s.cyl([0, 0.176, 0], 0.072, 0.102, 0xffda92);
        },
        [-0.19, 0, -0.36],
      );
    });
    for (const [x, z] of [
      [-0.236, -0.075],
      [-0.087, 0.244],
    ]) {
      s.cyl([x, 0.668, z], 0.069, 0.009, gold);
      s.cyl([x, 0.754, z], 0.009, 0.173, brass);
      s.lathe(
        [x, 0.829, z],
        [
          [0.009, 0],
          [0.029, 0.018],
          [0.041, 0.06],
          [0.047, 0.179],
          [0.048, 0.195],
        ],
        { color: 0xfcb848, glow: 0.93, gloss: 0.8 },
      );
      s.torus([x, 1.024, z], 0.048, 0.004, pearl);
      s.halo([x, 0.942, z], 0.326, 0xffc353, 0.27);
    }
  });
}

function palm(s: Studio, p: V, size: number) {
  s.at(p, 0, () => {
    const k = size;
    s.shadow([0, 0.006, 0], 1.49 * k, 1.38 * k);
    s.lathe(
      [0, 0, 0],
      [
        [0, 0],
        [0.235, 0],
        [0.29, 0.12],
        [0.346, 0.629],
        [0.324, 0.668],
        [0, 0.668],
      ].map((pair) => pair.map((v) => v * k)),
      enamel,
    );
    for (const [r, y] of [
      [0.26, 0.048],
      [0.292, 0.116],
      [0.337, 0.592],
      [0.339, 0.65],
    ])
      s.torus([0, y * k, 0], r * k, 0.014 * k, gold);
    s.disk([0, 0.67 * k, 0], 0.316 * k, 0x281b17);
    for (let j = 0; j < 24; j++) {
      const a = j * 2.4;
      const len = k * (1.06 + rand() * 1.13),
        stretch = (0.44 + 0.81 * rand()) * k;
      const start: V = [rand() * 0.23 - 0.12, k * 0.653, rand() * 0.23 - 0.12];
      const leaf = (u: number, v: number): V => {
        const spread =
          Math.pow(Math.max(0, sin(u * pi)), 0.64) * (0.132 + 0.067 * cos(u * 4 + j)) * (v - 0.5) * 2.4 * k;
        const x = u * u * stretch;
        const y =
          u * len -
          (0.21 + (0.37 * stretch) / k) * u ** 3 * k -
          0.309 * Math.abs(spread) +
          0.021 * sin(u * 43 + j) * Math.abs(v - 0.5);
        return [start[0] + x * sin(a) + spread * cos(a), start[1] + y, start[2] + x * cos(a) - spread * sin(a)];
      };
      s.add(surface(28, 4, leaf), [0x2b7452, 0x477a42, 0x456941, 0x23634a, 0x467f5c][j % 5], [0, 0, 0]);
      s.line(
        Array.from({ length: 14 }, (_, i) => leaf(i / 13, 0.5)),
        0.006,
        0x98a259,
        17,
      );
    }
  });
}

function art() {
  return paint(512, 768, (c) => {
    c.fillStyle = "#153b45";
    c.fillRect(0, 0, 512, 768);
    c.lineWidth = 3;
    c.strokeStyle = "#f6bd67";
    for (let i = 0; i < 3; i++) c.strokeRect(19 + i * 8, 19 + i * 8, 474 - i * 16, 730 - i * 16);
    c.beginPath();
    c.arc(256, 286, 142, 0, tau);
    c.fillStyle = "#df8a41";
    c.fill();
    for (let i = 0; i < 32; i++) {
      c.beginPath();
      c.moveTo(256, 286);
      c.lineTo(256 + 185 * cos((i * tau) / 32), 286 + 185 * sin((i * tau) / 32));
      c.stroke();
    }
    for (let i = 0; i < 12; i++) {
      c.beginPath();
      c.moveTo(47, 721);
      c.lineTo(47, 373 + i * 23);
      c.bezierCurveTo(223, 281 + i * 32, 236, 467 + i * 25, 465, 310 + i * 29);
      c.lineTo(465, 721);
      c.closePath();
      c.fillStyle = i % 2 ? "#176069" : "#0c3541";
      c.fill();
      c.stroke();
    }
    c.font = "italic 56px Georgia, serif";
    c.textAlign = "center";
    c.fillStyle = "#ffcb7f";
    c.fillText("Minuit", 256, 693);
  });
}

export const horn: V = [3.87, 1.66, 1.21];

function gramophone(s: Studio, wood: Finish) {
  s.at([-0.76, 1.034, 0.102], 0, () => {
    s.shadow([0, 0.002, 0], 1.22, 0.82);
    for (const x of [-0.256, 0.256])
      for (const z of [-0.187, 0.187]) {
        s.ball([x, 0.041, z], [0.039, 0.043, 0.039], brass);
      }
    s.box([0, 0.083, 0], [0.674, 0.054, 0.524], bronze, 0.018);
    s.box([0, 0.152, 0], [0.63, 0.14, 0.477], wood, 0.022);
    s.box([0, 0.221, 0], [0.681, 0.042, 0.528], brass, 0.011);
    s.box([0, 0.243, 0], [0.652, 0.021, 0.496], enamel, 0.009);
    s.cyl([-0.028, 0.262, 0], 0.204, 0.019, 0x111111);
    for (let i = 0; i < 17; i++) s.torus([-0.028, 0.272, 0], 0.083 + i * 0.007, 0.001, 0x444347);
    s.cyl([-0.028, 0.274, 0], 0.071, 0.005, 0xb55730);
    s.cyl([-0.028, 0.283, 0], 0.011, 0.019, gold);
    s.line(
      [
        [0.234, 0.251, -0.09],
        [0.247, 0.382, -0.089],
        [0.194, 0.387, -0.053],
        [0.101, 0.312, 0.061],
      ],
      0.012,
      gold,
    );
    s.cyl([0.101, 0.305, 0.063], 0.031, 0.042, bronze, 0.03, 18, [Math.PI / 2, 0, 0]);
    s.line(
      [
        [-0.251, 0.241, -0.171],
        [-0.258, 0.454, -0.163],
        [-0.217, 0.526, -0.147],
        [-0.126, 0.551, -0.11],
      ],
      0.041,
      brass,
    );
    s.at(
      [-0.126, 0.551, -0.11],
      0,
      () => {
        const bell = (u: number, v: number): V => {
          const a = tau * u;
          const d = 0.038 + 0.042 * v + 0.198 * v ** 3 + 0.014 * cos(a * 12) * v ** 5;
          return [cos(a) * d, v * 0.401, sin(a) * d];
        };
        s.add(surface(96, 22, bell), brass, [0, 0, 0]);
        s.line(
          Array.from({ length: 96 }, (_, i) => bell(i / 96, 1)),
          0.009,
          gold,
          128,
          true,
        );
        for (let i = 0; i < 12; i++)
          s.line(
            Array.from({ length: 12 }, (_, j) => bell(i / 12, j / 11)),
            0.004,
            bronze,
            16,
          );
        s.disk([0, 0.027, 0], 0.043, ink);
      },
      [1.12, 0.44, -0.19],
    );
    for (const x of [-0.263, 0.263]) s.ball([x, 0.149, 0.24], [0.028, 0.028, 0.014], gold);
    s.box([0, 0.147, 0.242], [0.204, 0.071, 0.014], brass, 0.006);
    for (let j = 0; j < 12; j++) s.box([-0.076 + j * 0.014, 0.147, 0.251], [0.006, 0.043, 0.005], ink);
    s.rod([0.321, 0.143, 0.054], [0.411, 0.143, 0.054], 0.011, brass);
    s.rod([0.411, 0.143, 0.054], [0.411, 0.063, 0.119], 0.009, brass);
    s.rod([0.411, 0.063, 0.119], [0.501, 0.063, 0.119], 0.019, wood);
  });
}

function bar(s: Studio, wood: Finish) {
  const r = random(345);
  s.at([4.056, 0, 1.97], -pi / 2, () => {
    s.shadow([0, 0.007, 0], 3.9, 1.7);
    s.box([0, 0.472, 0], [3.08, 0.91, 0.71], wood, 0.034);
    s.box([0, 0.947, 0], [3.17, 0.053, 0.81], brass, 0.017);
    s.box([0, 0.999, 0], [3.19, 0.067, 0.83], enamel, 0.024);
    for (let j = -2; j <= 2; j++) {
      const a = j * 0.596;
      s.box([a, 0.5, 0.351], [0.571, 0.704, 0.044], brass, 0.018);
      s.box([a, 0.5, 0.38], [0.535, 0.666, 0.014], wood);
      s.box([a + 0.178, 0.5, 0.432], [0.018, 0.164, 0.063], gold);
    }
    for (const side of [-1, 1]) {
      const x = side * 1.07;
      for (const y of [1.54, 2.06, 2.58, 3.1]) {
        s.box([x, y, -0.146], [0.935, 0.047, 0.391], wood, 0.016);
        s.box([x, y, 0.056], [0.93, 0.029, 0.018], gold);
        s.box([x, y - 0.029, -0.09], [0.827, 0.012, 0.022], glow);
        for (let j = 0; j < 6; j++) {
          const p = x + (j - 2.5) * 0.134;
          if (y > 2.3) {
            const h = 0.223 + r() * 0.183;
            s.box(
              [p, y + 0.02 + h / 2, -0.145],
              [0.108, h, 0.283],
              [0x744636, 0x1b5956, 0x2b393e, 0xbd754a][Math.floor(r() * 4)],
              0.009,
            );
            for (const yy of [0.06, 0.071, h - 0.013]) s.box([p, y + yy, -0.001], [0.104, 0.006, 0.011], brass);
          } else {
            const h = 0.14 + r() * 0.09;
            s.lathe(
              [p, y + 0.023, -0.127],
              [
                [0.048, 0],
                [0.053, h],
                [0.024, h + 0.047],
                [0.02, h + 0.135],
              ],
              { color: r() > 0.5 ? 0x205342 : 0x7a4028, gloss: 0.85 },
              16,
            );
            s.cyl([p, y + 0.104, -0.127], 0.055, 0.068, 0xffdb99, 0.055, 14);
            s.cyl([p, y + 0.16 + h, -0.127], 0.021, 0.037, brass, 0.021, 12);
          }
        }
      }
    }
    s.box([0, 2.22, -0.2], [1.148, 1.664, 0.149], brass, 0.023);
    s.add(new T.PlaneGeometry(1.042, 1.556), { color: 0xffffff, map: art() }, [0, 2.22, -0.119]);
    lamp(s, [1.024, 1.035, 0.104], 0.686);
    gramophone(s, wood);
  });
}

function lobby(s: Studio, wood: Finish) {
  s.at([0, 0, 4.38], pi, () => {
    s.box([0, 1.322, 0], [2.48, 2.664, 0.196], bronze, 0.045);
    s.box([0, 1.302, 0.095], [2.343, 2.579, 0.044], ink);
    for (const side of [-1, 1]) {
      s.box([side * 0.572, 1.296, 0.129], [1.122, 2.544, 0.058], wood, 0.019);
      for (const y of [0.62, 1.88]) {
        s.box([side * 0.572, y, 0.167], [0.925, 1.046, 0.024], gold);
        s.box([side * 0.572, y, 0.186], [0.898, 1.017, 0.033], enamel, 0.009);
        s.box([side * 0.572, y, 0.209], [0.786, 0.91, 0.022], bronze);
        s.box([side * 0.572, y, 0.227], [0.757, 0.871, 0.027], wood);
      }
      s.box([side * 0.182, 1.29, 0.242], [0.063, 0.739, 0.043], bronze);
      s.rod([side * 0.182, 1.03, 0.314], [side * 0.182, 1.551, 0.314], 0.027, gold);
      for (const h of [1.03, 1.551]) s.rod([side * 0.182, h, 0.248], [side * 0.182, h, 0.314], 0.025, brass);
      s.box([side * 1.91, 1.87, 0.026], [0.311, 1.14, 0.091], bronze, 0.044);
      s.cyl([side * 1.91, 1.86, 0.162], 0.119, 0.821, pearl);
      for (const y of [1.467, 1.516, 2.21, 2.26]) s.cyl([side * 1.91, y, 0.162], 0.133, 0.035, brass);
      s.halo([side * 1.91, 1.86, 0.277], 2.44, 0xff8b2c, 0.61);
    }
  });
  palm(s, [-3.52, 0, 3.51], 1.1);
}

export function furnish(s: Studio, wood: Finish, cloth: T.Texture) {
  bed(s, wood, cloth);
  chair(s, [2.902, 0, -1.811], -0.86, cloth);
  chair(s, [3.05, 0, 0.526], -2.35, cloth);
  table(s, [2.23, 0, -0.692]);
  palm(s, [3.89, 0, -2.642], 1.04);
  s.at([3.875, 0, -1.834], 0, () => {
    s.cyl([0, 0.057, 0], 0.276, 0.083, brass, 0.236);
    s.cyl([0, 0.836, 0], 0.027, 1.55, brass);
    s.ball([0, 1.57, 0], [0.106, 0.087, 0.106], brass);
    lamp(s, [0, 1.44, 0], 1.074);
  });
  lobby(s, wood);
  bar(s, wood);
}
