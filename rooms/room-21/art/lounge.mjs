import {
  V,
  PI,
  tau,
  sin,
  cos,
  abs,
  pow,
  sqrt,
  clamp,
  lerp,
  rnd,
  tint,
  mat,
  place,
  world,
  patch,
  box,
  ball,
  ellipsoid,
  cylinder,
  rod,
  torus,
  tube,
  lathe,
  outline,
  molding,
  samples,
  lamp,
} from "./mesh.mjs";
import {
  walnut,
  teak,
  walnutV,
  rosewood,
  ebony,
  chocolate,
  oak,
  brass,
  gold,
  patina,
  chrome,
  black,
  ink,
  cream,
  porcelain,
  sand,
  linen,
  snow,
  teal,
  petrol,
  marine,
  copper,
  ochre,
  cord,
  amber,
  glow,
  pearl,
  shade,
  red,
  marble,
} from "./materials.mjs";
import { pillow } from "./softgoods.mjs";

function loungeChair() {
  const velvet = mat("#d35827", 0.5, 0, 4);
  const welt = mat("#e89f4f", 0.58, 0, 3, 0, 0.4);
  cylinder([0, 0.058, 0], 0.411, 0.077, rosewood, 48, 0.025);
  torus([0, 0.069, 0], 0.41, 0.014, brass);
  lathe(
    [0, 0, 0],
    [
      [0.376, 0.092],
      [0.304, 0.111],
      [0.227, 0.167],
      [0.216, 0.228],
      [0.386, 0.267],
      [0.507, 0.281],
    ],
    brass,
    48,
  );
  lathe(
    [0, 0, 0],
    [
      [0.007, 0.226],
      [0.409, 0.229],
      [0.521, 0.246],
      [0.61, 0.315],
      [0.647, 0.382],
      [0.659, 0.448],
      [0.63, 0.483],
      [0.13, 0.493],
    ],
    copper,
    64,
  );
  torus([0, 0.32, 0], 0.61, 0.008, welt, 64);
  const bend = (a, v, bulge = 0) => {
    const top = 0.779 + 0.596 * pow(0.5 + 0.5 * cos(a * 1.445), 1.89) + 0.047 * cos(a * 3.1);
    const high = 0.31 + (top - 0.31) * v;
    const r = 0.676 + 0.077 * v + bulge;
    return V(r * sin(a), high, -r * 0.885 * cos(a) - 0.079 * v);
  };
  const start = -2.13,
    end = 2.13;
  const ribs = 13;
  const turn = (i, u) => lerp(start, end, (i + u) / ribs);
  for (let i = 0; i < ribs; i++) {
    const cover = tint(velvet, 0.9 + 0.073 * cos(i * 5.139));
    patch(
      cover,
      12,
      14,
      (u, v) => {
        const a = turn(i, u);
        const loft = pow(Math.max(0, sin(u * PI)), 0.38);
        const radius =
          -0.075 -
          loft * 0.109 * pow(Math.max(0, sin(PI * (v * 0.944 + 0.056))), 0.31) +
          0.047 * cos(PI * v);
        const p = bend(a, v, radius);
        p.y += 0.019 * loft * v ** 6;
        return p;
      },
      { density: 1.48 },
    );
    patch(copper, 6, 7, (u, v) => bend(turn(i, u), v, 0.017 + 0.04 * sin(PI * u) * sin(PI * v)), {
      flip: true,
      density: 0.85,
    });
    patch(
      cover,
      9,
      8,
      (u, v) => {
        const p = bend(turn(i, u), 1, lerp(-0.127, 0.019, v));
        p.y += 0.047 * sin(v * PI) + 0.018 * pow(Math.max(0, sin(PI * u)), 0.38) * (1 - v);
        return p;
      },
      { density: 1.1 },
    );
  }
  for (const a of [start, end]) {
    const round = (u, v) => {
      const p = bend(a + 0.109 * Math.sign(a) * sin(PI * u) * v, 1, lerp(-0.127, 0.019, u));
      p.y += 0.047 * sin(u * PI) * Math.sqrt(Math.max(0, 1 - v * v));
      return p;
    };
    patch(velvet, 16, 9, round, { flip: a > 0 });
    tube(
      samples(15, (t) => round(0.089 + 0.862 * t, 0.85)),
      0.009,
      welt,
      6,
    );

    patch(
      velvet,
      10,
      14,
      (u, v) => {
        let depth = lerp(-0.075 + 0.047 * cos(PI * v), 0.017, u);
        return bend(a + 0.109 * Math.sign(a) * sin(PI * u), v, depth);
      },
      { flip: a < 0 },
    );
  }
  for (const r of [-0.114, 0.012]) {
    tube(
      samples(101, (t) => bend(lerp(start, end, t), 1, r).add(V(0, 0.025, 0))),
      0.009,
      welt,
      6,
    );
  }

  const seat = (u, v) => {
    const h = (v - 0.5) * PI,
      r = pow(Math.max(0, cos(h)), 0.45);
    return V(
      r * 0.59 * sin(tau * u),
      0.503 + Math.sign(h) * pow(abs(sin(h)), 0.55) * 0.119,
      0.097 + r * 0.582 * cos(tau * u),
    );
  };
  patch(velvet, 52, 20, seat, { loopU: true, density: 1.26 });
  for (const y of [0.281, 0.723])
    tube(
      samples(63, (u) => seat(u, y)),
      0.008,
      welt,
      6,
      { closed: true },
    );
  pillow(
    [0.014, 0.824, -0.241],
    [0.045, -PI / 2, 0.37],
    0.728,
    0.51,
    0.276,
    mat("#134649", 0.53, 0, 4),
    cord,
    36,
    0.53,
  );
}

function readingLight() {
  cylinder([3.26, 0.035, -1.69], 0.344, 0.07, rosewood, 48, 0.018);
  cylinder([3.26, 0.085, -1.69], 0.287, 0.05, brass, 48, 0.019);
  const path = samples(40, (t) => {
    const a = t * PI;
    return V(2.841 + 0.419 * cos(a), 2.326 + 0.399 * sin(a), -1.69 - 0.107 * t);
  });
  path.unshift(V(3.26, 0.107, -1.69));
  tube(path, 0.026, brass, 12);
  for (const h of [0.114, 0.171, 1.91, 2.3]) {
    cylinder([3.26, h, -1.69], 0.045, 0.064, patina, 24, 0.009);
  }
  place([2.422, 2.034, -1.797], [0, 0, 0], () => {
    cylinder([0, 0.264, 0], 0.059, 0.126, patina, 32, 0.013);
    cylinder([0, 0.227, 0], 0.083, 0.072, brass, 36, 0.012);
    // Knife-pleated parchment with a brass binding.
    patch(
      shade,
      128,
      5,
      (u, v, i) => {
        const r = 0.359 - v * 0.102 + 0.018 * (i % 2);
        return V(sin(u * tau) * r, lerp(-0.197, 0.204, v), cos(u * tau) * r);
      },
      {
        loopU: true,
        color: (u, v, i) =>
          shade.color.clone().multiplyScalar((0.63 + 0.49 * sin(v * PI)) * (i % 2 ? 1 : 0.65)),
      },
    );
    torus([0, 0.207, 0], 0.268, 0.012, brass, 64);
    torus([0, -0.2, 0], 0.37, 0.013, brass, 64);
    cylinder([0, -0.19, 0], 0.362, 0.011, glow, 52);
    for (let i = 0; i < 3; i++) {
      const a = (i * tau) / 3;
      rod([0, 0.202, 0], [sin(a) * 0.263, 0.202, cos(a) * 0.263], 0.009, brass);
    }
    lamp([0, -0.087, 0], [0.87, 0.474, 0.224], 0.208, [0, -0.087, 0], 0.16);
  });
}

function rug() {
  const carpet = mat("#e8c796", 0.91, 0, 11, 0, 1.14);
  place([0.94, 0.016, -0.149], [0, 0, 0], () => {
    patch(
      carpet,
      128,
      2,
      (u, v) => {
        const radius = Math.max(0.00001, 2.185 * v);
        return V(radius * sin(tau * u), 0, radius * cos(tau * u));
      },
      {
        flip: true,
        loopU: true,
        uv: (u, v) => [v * sin(tau * u), v * cos(tau * u)],
        normal: () => V(0, 1, 0),
      },
    );
    torus([0, -0.007, 0], 2.18, 0.011, petrol, 128, 7, { density: 0.3 });
  });
}

function tea() {
  place([-0.226, 0, -0.151], [0, -0.35, 0], () => {
    lathe(
      [0, 0, 0],
      [
        [0.001, 0.0],
        [0.072, 0.0],
        [0.124, 0.015],
        [0.135, 0.025],
        [0.131, 0.029],
        [0.083, 0.018],
        [0.001, 0.019],
      ],
      porcelain,
      48,
    );
    torus([0, 0.028, 0], 0.132, 0.002, gold);
    lathe(
      [0, 0.019, 0],
      [
        [0.001, 0],
        [0.038, 0],
        [0.043, 0.006],
        [0.046, 0.014],
        [0.068, 0.032],
        [0.078, 0.054],
        [0.084, 0.1],
        [0.082, 0.103],
        [0.077, 0.102],
        [0.074, 0.066],
        [0.068, 0.046],
        [0.057, 0.028],
        [0.036, 0.018],
        [0.001, 0.018],
      ],
      porcelain,
      48,
    );
    torus([0, 0.121, 0], 0.081, 0.0026, brass);
    torus([0, 0.108, 0], 0.083, 0.0015, brass);
    tube(
      samples(19, (t) => V(-0.071 - 0.051 * sin(PI * t), 0.074 + 0.033 * cos(PI * t), 0)),
      0.008,
      porcelain,
      8,
    );
    cylinder([0, 0.105, 0], 0.078, 0.003, mat("#683219", 0.13, 0.15), 40);
    torus([0, 0.108, 0], 0.073, 0.002, ochre);
  });
}

function switchboard() {
  // Instrument housing. The moving parts are separate runtime meshes.
  box([0, 0.025, 0], [0.492, 0.05, 0.286], ebony, 0.021, { bevel: 3 });
  box([0, 0.066, 0], [0.477, 0.074, 0.275], brass, 0.027, { bevel: 3 });
  box([0, 0.104, 0], [0.439, 0.023, 0.243], ink, 0.011);
  const path = outline(0.41, 0.216, 0.026, 6);
  tube(
    path.map((p) => V(p.x, 0.117, p.y)),
    0.0035,
    brass,
    6,
    { closed: true, density: 0.23 },
  );
  for (const x of [-0.187, 0.187])
    for (const z of [-0.088, 0.088]) {
      cylinder([x, 0.117, z], 0.007, 0.005, gold, 10);
    }
  cylinder([0.092, 0.126, 0], 0.093, 0.021, patina, 48, 0.005);
  torus([0.092, 0.136, 0], 0.084, 0.009, brass, 54);
  cylinder([0.092, 0.139, 0], 0.078, 0.012, black, 48);
  cylinder([-0.106, 0.129, 0], 0.053, 0.022, brass, 40, 0.006);
  cylinder([-0.106, 0.142, 0], 0.042, 0.013, black, 40, 0.004);
  for (const x of [-0.133, -0.123, -0.113, -0.103, -0.093, -0.083, -0.073])
    rod([x, 0.117, -0.083], [x, 0.117, -0.067], 0.002, gold, 6);
}

function coralTable() {
  place([1.32, 0, -0.113], [0, -0.241, 0], () => {
    cylinder([0, 0.054, 0], 0.359, 0.076, rosewood, 64, 0.021);
    torus([0, 0.06, 0], 0.359, 0.009, gold, 64);
    lathe(
      [0, 0, 0],
      [
        [0.351, 0.08],
        [0.319, 0.114],
        [0.217, 0.14],
        [0.137, 0.205],
        [0.106, 0.26],
        [0.098, 0.405],
        [0.132, 0.469],
        [0.242, 0.503],
        [0.418, 0.518],
        [0.421, 0.57],
      ],
      brass,
      64,
    );
    for (let i = 0; i < 22; i++) {
      const a = (tau * i) / 22;
      rod(
        [0.119 * sin(a), 0.205, 0.119 * cos(a)],
        [0.119 * sin(a), 0.467, 0.119 * cos(a)],
        0.016,
        walnut,
        8,
        0,
        { density: 0.28 },
      );
    }
    cylinder([0, 0.542, 0], 0.569, 0.056, rosewood, 80, 0.022);
    cylinder([0, 0.594, 0], 0.598, 0.067, teak, 80, 0.022);
    torus([0, 0.582, 0], 0.597, 0.012, brass, 92);
    cylinder([0, 0.629, 0], 0.549, 0.014, mat("#713b29", 0.31, 0.07, 1), 84, 0.004);
    for (const r of [0.531, 0.508]) torus([0, 0.638, 0], r, 0.0046, brass, 84, 6);
    for (let i = 0; i < 32; i++) {
      const a = (tau * i) / 32;
      const r = i % 4 === 0 ? 0.471 : 0.498;
      rod([sin(a) * r, 0.638, cos(a) * r], [sin(a) * 0.505, 0.638, cos(a) * 0.505], 0.002, brass, 5);
    }
    place([0, 0.639, 0], [0, 0, 0], tea);
    place([0.055, 0.638, 0.19], [0, 0, 0], switchboard);
    place([0.122, 0.638, -0.181], [0, 0.32, 0], () => {
      for (let i = 0; i < 2; i++)
        place([0.022 * i, 0.026 + i * 0.053, 0], [0, 0.17 * i, 0], () => {
          box([0, 0, 0], [0.211, 0.052, 0.279], i === 0 ? copper : marine, 0.008);
          box([0.007, 0, 0], [0.204, 0.039, 0.268], cream, 0.003);
          for (const z of [-0.09, 0.09]) box([-0.105, 0, z], [0.005, 0.046, 0.009], brass, 0.002);
          if (i) {
            torus([0, 0.027, 0], 0.056, 0.0025, gold, 36, 5);
            for (let j = 0; j < 11; j++) {
              const a = (tau * j) / 11;
              rod(
                [0.017 * sin(a), 0.027, 0.017 * cos(a)],
                [0.041 * sin(a), 0.027, 0.041 * cos(a)],
                0.0019,
                brass,
                5,
              );
            }
          }
        });
    });
  });
}

rug();
place([2.413, 0, -1.508], [0, -0.799, 0], loungeChair);
readingLight();
coralTable();
