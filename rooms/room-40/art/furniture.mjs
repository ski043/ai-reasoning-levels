import {
  pi,
  tau,
  sin,
  cos,
  abs,
  pow,
  sqrt,
  min,
  max,
  mix,
  clamp,
  v,
  grid,
  group,
  mat,
  wood,
  brass,
  gilt,
  bronze,
  black,
  mahogany,
  oak,
  walnut,
  enamel,
  fabric,
  noise,
  box,
  cord,
  ring,
  rod,
  lathe,
  ball,
  orb,
  cyl,
  panel,
  rect,
  path,
  light,
  halo,
  steam,
} from "./studio.mjs";

const detail = { density: 24, shadow: false };
const satin = mat("dfab56", { metal: 0.35, spec: 0.49 });
const ivory = fabric("fff0cf", { scale: [2, 2], spec: -0.31 });
const pine = fabric("175048", { spec: -0.36 });
const plaid = mat("ffffff", { tex: "plaid", spec: -0.22 });
const cherry = fabric("b0222b", { spec: -0.32 });
const nordic = mat("ffffff", { tex: "nordic", spec: -0.17 });
const porcelain = mat("ffedcb", { spec: 0.47 });
const leather = mat("882322", { tex: "cloth", spec: 0.32 });
const rnd = noise(57);
export function pillow(pos, rot, w, h, d, m, trim, embroider = false) {
  group(pos, rot, () => {
    const point = (u, t, face = 1) => {
      const x = u * 2 - 1,
        y = t * 2 - 1;
      const k = max(0, (1 - x * x) * (1 - y * y)),
        p = pow(k, 0.32);
      const folds =
        (0.7 * cos(x * 25 + y * 3.7) + sin(x * 38 + y * 5) + sin(y * 29 - x * 3)) * 0.014 * (1 - k);
      const pinch = 0.54 + 0.46 * p;
      const Z = d * (0.05 + 0.47 * p) + folds * pinch * 0.52;
      return v(
        w * 0.5 * x * (1 - 0.084 * y ** 6) + 0.007 * sin(y * 6),
        h * 0.5 * y * (1 - 0.104 * x ** 6) + 0.006 * cos(x * 9),
        face * Z,
      );
    };
    for (const s of [1, -1])
      grid(m, 28, 24, [1.2 * w, 1.2 * h], (u, t) => point(u, t, s), { flip: s < 0, density: 65 });
    const outline = (u, t) => {
      const p = point(u, t);
      return [p.x, p.y, 0];
    };
    const pts = [
      ...path(18, (t) => outline(t, 0)),
      ...path(18, (t) => outline(1, t)).slice(1),
      ...path(18, (t) => outline(1 - t, 1)).slice(1),
      ...path(18, (t) => outline(0, 1 - t)).slice(1),
    ];
    cord(pts, 0.0115, trim, 6, detail);
    for (let edge = 0; edge < 4; edge++) {
      const pt = (t, sign) =>
        [
          () => point(t, 0, sign),
          () => point(1, t, sign),
          () => point(1 - t, 1, sign),
          () => point(0, 1 - t, sign),
        ][edge]();
      grid(m, 24, 1, [edge % 2 ? h : w, 0.021], (u, y) => pt(u, 2 * y - 1), { density: 25 });
      if (trim === satin || m === ivory)
        cord(
          path(28, (t) =>
            [
              () => point(0.045 + t * 0.91, 0.055),
              () => point(0.955, 0.055 + t * 0.89),
              () => point(0.955 - t * 0.91, 0.945),
              () => point(0.045, 0.945 - t * 0.89),
            ][edge](),
          ),
          0.0055,
          trim,
          5,
          detail,
        );
    }
    if (embroider) {
      const at = (a, r, shift = 0) => {
        const X = cos(a) * r - sin(a) * shift,
          Y = sin(a) * r + cos(a) * shift;
        const p = point(0.5 + X / w, 0.5 + Y / h);
        p.z += 0.0025;
        return p;
      };
      const R = 0.333 * min(w, h);
      for (let i = 0; i < 8; i++) {
        const a = (i * pi) / 4;
        cord(
          path(9, (t) => at(a, R * t)),
          0.006,
          trim,
          6,
          detail,
        );
        for (let s of [-1, 1])
          for (let b of [0.46, 0.68])
            cord(
              path(5, (t) => at(a, (b + t * 0.19) * R, t * 0.16 * R * s)),
              0.0048,
              trim,
              5,
              detail,
            );
        const p = at(a, R);
        orb(p.x, p.y, p.z, 0.0095, trim, 6, detail);
      }
      orb(0, 0, d * 0.51, 0.017, satin, 12, detail);
    }
  });
}
function bed() {
  group([-2.894, 0, -1.359], [0, pi / 2, 0], () => {
    // In local coordinates the foot of the bed is in the +Z direction.
    const w = 2.11,
      length = 2.3;
    for (let side of [-1, 1])
      for (let end of [0.12, 2.188]) {
        const x = side * 0.965;
        lathe(
          x,
          0,
          end,
          [
            [0.088, 0.001],
            [0.094, 0.039],
            [0.055, 0.069],
            [0.068, 0.127],
            [0.107, 0.175],
            [0.093, 0.27],
          ],
          mahogany,
        );
        ring(x, 0.043, end, 0.08, 0.012, brass, 16, detail);
      }
    box(0, 0.295, 1.16, w + 0.038, 0.329, length, mahogany, 0.054);
    box(0, 0.426, 1.162, w + 0.057, 0.079, length + 0.036, oak, 0.027);
    box(0, 0.468, 1.162, w + 0.03, 0.017, length + 0.01, brass, 0.006);
    box(0, 0.292, length + 0.023, w - 0.096, 0.204, 0.029, enamel, 0.021);
    rect(0, 0.292, length + 0.042, w - 0.125, 0.205, 0.009, brass, detail);
    for (let i = -3; i <= 3; i++)
      ball(i * 0.245, 0.287, length + 0.052, 0.011, 0.012, 0.006, brass, 10, detail);
    // Arched, shell-like channel tufting.
    box(0, 0.956, -0.022, 2.23, 1.255, 0.181, mahogany, 0.086);
    box(0, 1.019, 0.058, 2.125, 1.013, 0.13, pine, 0.064);
    const top = (x) => 1.47 + 0.15 * cos((x * pi) / 2.17) ** 2;
    for (let i = -6; i <= 6; i++) {
      const x = i * 0.158;
      const h = top(x) - 0.496;
      box(
        x,
        h / 2 + 0.496,
        0.134,
        0.157,
        h,
        0.152,
        mat(i % 2 ? "155249" : "185044", { tex: "cloth", spec: -0.42, scale: [0.74, 3] }),
        0.071,
        { segs: 4 },
      );
      if (i % 2) ball(x, 1.235, 0.21, 0.015, 0.015, 0.008, bronze, 12);
    }
    for (const [r, m, y, z] of [
      [0.064, walnut, 0.026, 0.141],
      [0.017, brass, 0.008, 0.203],
      [0.016, gilt, 0.072, 0.177],
    ])
      cord(
        path(44, (t) => v((t - 0.5) * 2.18, top((t - 0.5) * 2.18) + y, z)),
        r,
        m,
        12,
      );
    for (const s of [-1, 1]) {
      box(1.093 * s, 0.839, 0.085, 0.139, 1.532, 0.165, walnut, 0.037);
      rod([s * 1.093, 0.15, 0.176], [s * 1.093, 1.58, 0.176], 0.013, gilt);
      ball(s * 1.093, 1.638, 0.086, 0.069, 0.093, 0.069, brass);
      for (let y of [0.34, 1.46, 1.56]) cyl(1.093 * s, y, 0.085, 0.109, 0.048, brass, 20, 0.011);
    }
    box(0, 0.61, 1.234, 2.061, 0.291, 2.133, ivory, 0.13, { segs: 6 });
    const quiltPoint = (u, t) => {
      const a = u * 2 - 1;
      const k = clamp((abs(a) - 0.816) / 0.184);
      const end = clamp((t - 0.894) / 0.106);
      const R = (k * pi) / 2;
      const x = Math.sign(a) * (min(abs(a), 0.816) * 1.22 + 0.127 * sin(R));
      const z = 0.23 + min(t, 0.894) * 2.179 + 0.16 * sin((end * pi) / 2);
      const puff = (1 - 0.42 * k) * (0.039 * pow(abs(sin(u * pi * 9) * sin(t * pi * 7)), 0.48));
      const y =
        0.803 -
        0.323 * k * k -
        0.218 * end * end +
        0.021 * cos(a * 11 + t * 4) +
        0.013 * sin(t * 24 + a * 4) +
        0.006 * cos(u * 73 - t * 2) +
        puff;
      return v(x, y, z);
    };
    grid(fabric("fff4dc", { scale: [6, 6], spec: -0.19 }), 90, 70, [2.71, 2.42], quiltPoint, {
      flip: true,
      density: 65,
    });
    for (let i of [0, 1])
      cord(
        path(78, (t) => quiltPoint(i, t)),
        0.014,
        ivory,
        7,
        detail,
      );
    // Feather pillows and jewel-coloured accent cushions.
    for (let s of [-1, 1]) {
      pillow(
        [0.494 * s, 1.056, 0.397],
        [-0.355, s * -0.026, s * -0.03],
        0.993,
        0.635,
        0.316,
        ivory,
        fabric("ddbb84"),
      );
      pillow([0.478 * s, 1.009, 0.605], [-0.546, s * -0.054, s * 0.056], 0.877, 0.54, 0.289, ivory, ivory);
      pillow(
        [0.526 * s, 1.011, 0.763],
        [-0.425, -s * 0.119, -s * 0.071],
        0.538,
        0.506,
        0.211,
        plaid,
        satin,
      );
    }
    pillow([-0.016, 0.984, 0.872], [-0.41, 0.025, -0.025], 0.621, 0.418, 0.211, cherry, satin, true);
    const fold = (u, t) => {
      const p = quiltPoint(u, 0.404 + 0.137 * t);
      p.y += 0.031 + 0.072 * sin(pi * pow(t, 0.64)) + 0.008 * sin(33 * u);
      p.z += 0.015 * sin(u * 17);
      return p;
    };
    grid(ivory, 68, 18, [2.5, 0.36], fold, { flip: true });
    for (let t of [0, 0.2, 1])
      cord(
        path(75, (s) => fold(s, t)),
        t === 0.2 ? 0.003 : 0.012,
        t === 0.2 ? satin : ivory,
        7,
        detail,
      );
    // A folded Fair Isle quilt with a softly draped, tasselled edge.
    const runner = (u, t) => {
      const a = u * 2 - 1,
        hang = clamp((abs(a) - 0.749) / 0.251);
      const k = clamp((t - 0.756) / 0.244);
      const x =
        Math.sign(a) *
        (min(abs(a), 0.749) * 1.396 + 0.154 * sin((hang * pi) / 2) + 0.023 * hang * cos(t * 26));
      const z =
        1.314 +
        min(0.756, t) * 1.18 +
        0.169 * sin((k * pi) / 2) +
        0.042 * cos(5 * u) +
        0.017 * sin(22 * u + t);
      const lift =
        0.129 * pow(1 - t, 5) +
        0.028 * sin(t * pi) +
        0.018 * cos(t * 16 + u * 4) +
        0.019 * cos(a * 9 + t) +
        0.009 * sin(u * 47 - t * 2);
      const y = 0.899 + lift - 0.458 * pow(hang, 1.53) - (0.293 - 0.111 * hang) * pow(k, 1.84);
      return { p: v(x, y, z), uv: [u * 2.24, 1 - t] };
    };
    grid(nordic, 88, 36, [3.06, 1.32], runner, { flip: true, density: 63 });
    for (let a of [0, 1]) {
      const border = path(96, (t) => runner(t, a).p);
      cord(border, a ? 0.017 : 0.029, a ? cherry : ivory, 8);
      cord(
        path(36, (t) => runner(a, t).p),
        0.012,
        cherry,
        6,
        detail,
      );
    }
    for (let i = 0; i <= 52; i++) {
      const p = runner(i / 52, 1).p;
      cord(
        [
          p,
          p.clone().add(v(0, -0.022, 0.013)),
          p.clone().add(v(rnd(-0.007, 0.007), rnd(-0.084, -0.055), 0.017)),
        ],
        0.0065,
        ivory,
        5,
        detail,
      );
    }
  });
}

function nightstand(x, z) {
  group([x, 0, z], [0, pi / 2, 0], () => {
    for (let i of [-1, 1]) for (let j of [-1, 1]) cyl(i * 0.331, 0.1, j * 0.259, 0.054, 0.2, mahogany, 14);
    box(0, 0.378, 0, 0.811, 0.562, 0.671, walnut, 0.029);
    for (let y of [0.252, 0.508]) {
      box(0, y, 0.355, 0.716, 0.216, 0.045, mahogany, 0.019);
      rect(0, y, 0.382, 0.629, 0.157, 0.008, brass, detail);
      ball(0, y, 0.405, 0.048, 0.04, 0.035, brass);
    }
    box(0, 0.669, 0, 0.873, 0.067, 0.717, brass, 0.022);
    box(0, 0.719, 0, 0.912, 0.082, 0.763, oak, 0.026);
    lamp(0.104, 0.76, -0.105);
    book(-0.174, 0.779, 0.146, 0.235, 0.041, 0.306, -0.16, enamel);
    book(-0.156, 0.817, 0.177, 0.181, 0.036, 0.247, 0.059, cherry);
  });
}
export function book(x, y, z, w, h, d, a, m) {
  group([x, y, z], [0, a, 0], () => {
    box(0, 0, 0, w - 0.01, h * 0.79, d - 0.025, "e5c691", 0.005, detail);
    for (let s of [-1, 1]) box(0, s * h * 0.438, 0, w, 0.008, d, m, 0.003, detail);
    box(-w / 2, 0, 0, 0.021, h, d, m, 0.01, detail);
    for (let s of [-1, 1]) box(-w / 2, 0, d * 0.34 * s, 0.024, h + 0.004, 0.009, brass, 0.004, detail);
  });
}
function lamp(x, y, z) {
  group([x, y, z], [0, 0, 0], () => {
    lathe(
      0,
      0,
      0,
      [
        [0.13, 0.008],
        [0.145, 0.027],
        [0.122, 0.047],
        [0.077, 0.067],
        [0.044, 0.141],
        [0.063, 0.171],
        [0.027, 0.221],
        [0.022, 0.443],
        [0.085, 0.454],
      ],
      brass,
      26,
    );
    ball(0, 0.211, 0, 0.074, 0.104, 0.074, enamel);
    for (let y of [0.055, 0.296, 0.427]) ring(0, y, 0, y === 0.055 ? 0.093 : 0.045, 0.011, gilt, 18);
    const m = mat("ffda93", { emit: -1.21, tex: "cloth", spec: 0.04, shadow: false });
    grid(m, 96, 2, [1.46, 0.294], (u, t) => {
      const r = mix(0.247, 0.158, t) + 0.009 * cos(48 * pi * 2 * u);
      return v(cos(tau * u) * r, 0.386 + 0.304 * t, -sin(tau * u) * r);
    });
    for (let [r, h] of [
      [0.244, 0.389],
      [0.156, 0.691],
    ])
      ring(0, h, 0, r, 0.012, brass, 36, detail);
    light(0, 0.53, 0, "ffaf4e", 0.64, 0.19, 1, 1.1);
    halo(0, 0.54, 0, 1.36, "ffaa49", 0.44, 1);
  });
}
export function furniture() {
  bed();
  desk();
  lounge();
  nightstand(-2.537, -2.973);
  nightstand(-2.537, 0.265);
}

function deskLamp(x, y, z) {
  group([x, y, z], [0, -0.25, 0], () => {
    lathe(
      0,
      0,
      0,
      [
        [0, 0.002],
        [0.178, 0.002],
        [0.182, 0.019],
        [0.171, 0.037],
        [0.112, 0.042],
        [0.1, 0.072],
        [0.081, 0.083],
        [0.047, 0.124],
        [0.035, 0.128],
        [0.031, 0.497],
        [0.069, 0.514],
      ],
      brass,
      30,
    );
    for (const [y, r] of [
      [0.057, 0.117],
      [0.152, 0.045],
      [0.443, 0.048],
    ])
      ring(0, y, 0, r, 0.011, bronze);
    for (let s of [-1, 1]) {
      cord(
        [
          [0, 0.459, 0],
          [s * 0.099, 0.46, 0],
          [s * 0.221, 0.52, 0],
          [s * 0.276, 0.638, 0],
          [s * 0.276, 0.724, 0],
          [s * 0.221, 0.724, 0],
        ],
        0.016,
        brass,
        12,
      );
      orb(s * 0.272, 0.723, 0, 0.033, brass);
      ball(s * 0.246, 0.702, 0.099, 0.017, 0.096, 0.142, brass, 18);
    }
    rod([-0.259, 0.706, 0.077], [0.261, 0.706, 0.077], 0.021, brass);
    grid(
      mat("106b49", { spec: 0.98, metal: 0.18, emit: -0.48 }),
      24,
      20,
      [0.55, 0.6],
      (u, t) => {
        const a = t * pi * 1.094 - 0.142;
        const edge = 0.75 + 0.25 * pow(max(0, 1 - pow(u * 2 - 1, 6)), 0.6);
        const s = v(
          (u - 0.5) * 0.512,
          0.706 + 0.141 * sin(a) * edge - 0.024 * cos(a),
          0.083 + 0.181 * cos(a) * edge,
        );
        return s;
      },
      { flip: true, density: 64, shadow: false },
    );
    for (const a of [0, pi]) {
      rod(
        [-0.248, 0.692 - 0.016 * cos(a), 0.083 + 0.169 * cos(a)],
        [0.248, 0.692 - 0.016 * cos(a), 0.083 + 0.169 * cos(a)],
        0.012,
        brass,
      );
    }
    ball(0, 0.677, 0.083, 0.21, 0.054, 0.138, mat("fff4bf", { emit: -2.17, shadow: false }));
    for (let i = 0; i < 10; i++) orb(0.152, 0.635 - i * 0.016, 0.135, 0.009, brass, 7, detail);
    ball(0.152, 0.479, 0.135, 0.016, 0.029, 0.016, brass);
    light(0, 0.606, 0.111, "ffca65", 0.57, 0.132, 1, 0.96);
    halo(0, 0.623, 0.109, 0.873, "ffe09c", 0.306, 1);
  });
}

function controls() {
  group([2.193, 0.918, -0.467], [0, -0.67, 0], () => {
    box(0, 0.079, 0, 0.852, 0.17, 0.473, mahogany, 0.042);
    box(0, 0.015, 0, 0.897, 0.055, 0.5, bronze, 0.024);
    box(0, 0.157, 0, 0.884, 0.029, 0.493, brass, 0.013);
    box(0, 0.182, 0, 0.827, 0.047, 0.441, enamel, 0.019);
    for (let s of [-1, 1])
      for (let d of [-1, 1]) {
        cyl(s * 0.377, 0.209, d * 0.18, 0.017, 0.009, gilt, 10, 0, detail);
        box(s * 0.376, 0.214, d * 0.18, 0.008, 0.002, 0.018, bronze, 0.001, detail);
      }
    for (let [x, r, label] of [
      [-0.192, 0.164, "call"],
      [0.196, 0.122, "light"],
    ]) {
      cyl(x, 0.219, 0, r, 0.036, brass, 36, 0.008);
      cyl(x, 0.24, 0, r * 0.884, 0.029, black, 36, 0.007);
      ring(x, 0.241, 0, r * 0.932, 0.009, gilt, 32);
      panel(x, 0.093, 0.238, 0.268, 0.069, mat("ffffff", { tex: label, emit: 0.129 }));
      rect(x, 0.093, 0.242, 0.271, 0.076, 0.005, brass, { radius: 0.016, ...detail });
    }
    ring(0.196, 0.254, 0, 0.089, 0.009, brass);
    lathe(
      0.196,
      0.251,
      0,
      [
        [0.071, 0],
        [0.061, 0.022],
        [0.036, 0.046],
      ],
      brass,
      18,
    );
    light(-0.192, 0.321, 0, "ff1805", 0.04, 0.161, 0, 0);
    halo(-0.192, 0.31, 0, 0.536, "ff2412", 0.651, 3);
  });
}
function ticket(x, y, z, a) {
  group([x, y, z], [0, a, 0], () => {
    box(0, 0.01, 0, 0.576, 0.013, 0.502, mat("e6c596"), 0.005, detail);
    grid(mat("ffffff", { tex: "ticket" }), 1, 1, [0.572, 0.499], (u, t) =>
      v((u - 0.5) * 0.572, 0.018, (0.5 - t) * 0.499),
    );
  });
}
function cocoa(x, y, z) {
  group([x, y, z], [0, 0.13, 0], () => {
    lathe(
      0,
      0,
      0,
      [
        [0, 0],
        [0.142, 0.003],
        [0.155, 0.018],
        [0.146, 0.029],
        [0.086, 0.014],
        [0, 0.012],
      ],
      porcelain,
      28,
    );
    ring(0, 0.024, 0, 0.147, 0.004, satin, 27, detail);
    lathe(
      0,
      0,
      0,
      [
        [0.049, 0.011],
        [0.063, 0.023],
        [0.079, 0.044],
        [0.087, 0.11],
        [0.086, 0.175],
        [0.084, 0.186],
        [0.079, 0.186],
        [0.076, 0.151],
        [0.067, 0.093],
      ],
      cherry,
      28,
    );
    ring(0, 0.184, 0, 0.084, 0.005, gilt, 26, detail);
    ring(0, 0.056, 0, 0.078, 0.004, ivory, 26, detail);
    ring(0, 0.067, 0, 0.082, 0.003, ivory, 26, detail);
    cyl(0, 0.159, 0, 0.078, 0.004, mat("71321c", { spec: 0.64 }), 28);
    for (let i = 0; i < 8; i++) {
      const a = (i * tau) / 8;
      ball(0.079 * cos(a), 0.125, 0.079 * sin(a), 0.011, 0.011, 0.011, ivory, 9, detail);
    }
    cord(
      path(16, (t) => v(0.067 + 0.079 * sin(t * pi), 0.115 + 0.054 * cos(t * pi), 0)),
      0.012,
      cherry,
      9,
    );
    for (let i = 0; i < 5; i++) {
      const a = i * 2.3;
      cyl(0.043 * cos(a), 0.167, 0.036 * sin(a), 0.014, 0.026, porcelain, 10, 0.005, detail);
    }
    steam(0, 0.176, 0, 0.209);
  });
}
function key(x, y, z) {
  group([x, y, z], [0, -0.3, 0], () => {
    ring(0.094, 0.021, 0, 0.051, 0.011, brass, 21);
    rod([0.055, 0.02, 0], [-0.174, 0.02, 0], 0.013, brass, 9);
    for (const x of [0.033, -0.163, -0.069]) ball(x, 0.02, 0, 0.006, 0.019, 0.019, gilt, 10, detail);
    for (const x of [-0.139, -0.109]) box(x, 0.021, 0.029, 0.019, 0.019, 0.052, brass, 0.004);
    ring(0.156, 0.02, 0, 0.035, 0.004, gilt, 15);
    group([0.263, 0.019, 0], [0, 0.186, 0], () => {
      box(0, 0.012, 0, 0.183, 0.021, 0.117, bronze, 0.01);
      grid(mat("ffffff", { tex: "number" }), 1, 1, [0.165, 0.099], (u, t) =>
        v((u - 0.5) * 0.164, 0.025, (0.5 - t) * 0.099),
      );
    });
  });
}
function desk() {
  group([2.348, 0, 0.09], [0, -pi / 2, 0], () => {
    const w = 2.614,
      depth = 1.186;
    for (let x of [-1.153, 1.153])
      for (let z of [-0.449, 0.449]) {
        lathe(
          x,
          0,
          z,
          [
            [0.088, 0.004],
            [0.093, 0.071],
            [0.052, 0.105],
            [0.081, 0.537],
            [0.109, 0.604],
            [0.092, 0.684],
            [0.093, 0.813],
          ],
          mahogany,
          12,
        );
        for (const [y, r] of [
          [0.043, 0.089],
          [0.12, 0.063],
          [0.567, 0.098],
          [0.661, 0.103],
        ])
          ring(x, y, z, r, 0.012, brass, 14);
      }
    box(0, 0.719, 0, w - 0.101, 0.234, depth - 0.112, mahogany, 0.025);
    for (let i = -1; i <= 1; i++) {
      const x = i * 0.831;
      box(x, 0.711, 0.562, 0.782, 0.196, 0.053, walnut, 0.017);
      rect(x, 0.711, 0.588, 0.743, 0.161, 0.008, brass, { radius: 0.024, ...detail });
      for (let j of [-1, 1]) ball(x + j * 0.101, 0.739, 0.596, 0.019, 0.023, 0.018, brass, 10);
      cord(
        path(13, (t) =>
          v(x + 0.101 * cos(t * pi), 0.738 - 0.078 * sin(t * pi), 0.606 + 0.026 * sin(t * pi)),
        ),
        0.011,
        brass,
        8,
      );
    }
    box(0, 0.823, 0, w, 0.05, depth, bronze, 0.017);
    box(0, 0.882, 0, w + 0.035, 0.089, depth + 0.043, wood("844627", [1.75, 0.94]), 0.035);
    rod([-1.274, 0.876, 0.614], [1.273, 0.876, 0.614], 0.008, gilt);
    box(0.425, 0.931, 0.112, 1.514, 0.017, 0.801, enamel, 0.008);
    group([0.425, 0.945, 0.112], [-pi / 2, 0, 0], () =>
      rect(0, 0, 0, 1.451, 0.746, 0.004, satin, { radius: 0.044, ...detail }),
    );
    deskLamp(-0.891, 0.927, -0.307);
    book(-0.167, 0.967, -0.336, 0.286, 0.071, 0.331, 0.07, mat("632122", { spec: 0.26 }));
    book(-0.154, 1.028, -0.351, 0.254, 0.048, 0.313, -0.143, enamel);
    cocoa(0.254, 0.947, -0.056);
    ticket(0.679, 0.94, 0.126, 0.16);
    key(0.82, 0.945, -0.276);
    // Fountain pen, with separate cap, nib and pocket clip.
    group([0.272, 0.963, 0.316], [0, -0.62, 0], () => {
      rod([-0.109, 0, 0], [0.126, 0, 0], 0.016, black, 13);
      rod([-0.037, 0, 0], [-0.024, 0, 0], 0.017, gilt, 13);
      rod([0.109, 0, 0], [0.124, 0, 0], 0.018, gilt, 13);
      cord(
        [
          [0.123, 0, 0],
          [0.167, 0, 0],
        ],
        (t) => 0.014 * (1 - t) + 0.001,
        gilt,
        9,
      );
      rod([-0.096, 0.015, 0.004], [-0.049, 0.018, 0.004], 0.004, gilt, 7);
    });
  });
  controls();
}
function lounge() {
  group([-1.125, 0, -3.674], [0, 0.428, 0], () => {
    for (const x of [-0.416, 0.416])
      for (const z of [-0.346, 0.346]) {
        lathe(
          x,
          0,
          z,
          [
            [0.049, 0.011],
            [0.069, 0.043],
            [0.044, 0.099],
            [0.064, 0.241],
            [0.082, 0.26],
          ],
          walnut,
          13,
        );
        ring(x, 0.036, z, 0.064, 0.009, brass, 14);
      }
    box(0, 0.262, 0, 1.091, 0.197, 0.923, mahogany, 0.084);
    box(0, 0.375, 0, 1.085, 0.21, 0.986, leather, 0.103);
    box(0, 0.503, 0.025, 0.839, 0.19, 0.893, leather, 0.093);
    group([0, 0.881, -0.364], [-0.185, 0, 0], () => {
      box(0, 0, 0, 1.142, 0.966, 0.236, leather, 0.118, { segs: 6 });
      for (let i = -4; i <= 4; i++) {
        const x = i * 0.102;
        box(x, -0.027, 0.118, 0.101, 0.836 - 0.148 * (i / 4) ** 4, 0.111, leather, 0.049, { segs: 3 });
      }
      rect(0, 0, 0.117, 1.047, 0.912, 0.009, satin, { radius: 0.141 });
    });
    for (const x of [-0.477, 0.477]) {
      box(x, 0.576, 0.021, 0.209, 0.537, 0.925, leather, 0.098, { segs: 4 });
      box(x, 0.815, 0.007, 0.242, 0.18, 1.013, leather, 0.089, { segs: 5 });
      rect(x, 0.612, 0.485, 0.161, 0.392, 0.006, satin, { radius: 0.056 });
      for (let z of [-0.419, 0.424]) ball(x, 0.815, z, 0.124, 0.103, 0.089, leather, 16);
    }
    pillow([0.063, 0.816, -0.055], [-0.298, -0.154, -0.167], 0.51, 0.444, 0.16, plaid, ivory);
  });
  group([0.078, 0, -3.635], [0, 0, 0], () => {
    lathe(
      0,
      0,
      0,
      [
        [0, 0.004],
        [0.312, 0.004],
        [0.319, 0.049],
        [0.157, 0.092],
        [0.116, 0.159],
        [0.047, 0.227],
        [0.061, 0.492],
        [0.117, 0.582],
        [0.274, 0.641],
      ],
      mahogany,
      24,
    );
    for (let [h, r] of [
      [0.069, 0.224],
      [0.188, 0.088],
      [0.495, 0.066],
      [0.565, 0.121],
    ])
      ring(0, h, 0, r, 0.013, brass, 24);
    cyl(0, 0.666, 0, 0.418, 0.072, oak, 40, 0.021);
    ring(0, 0.663, 0, 0.412, 0.012, brass, 36);
    cocoa(-0.151, 0.702, 0.043);
    cyl(0.149, 0.716, 0.09, 0.159, 0.023, porcelain, 28, 0.009);
    for (let i = 0; i < 3; i++) {
      const x = 0.141 + 0.069 * cos(i * 2.094),
        z = 0.1 + 0.069 * sin(i * 2.094);
      cyl(x, 0.737, z, 0.063, 0.023, mat("ce8540"), 15, 0.007);
      for (let j = 0; j < 6; j++)
        ball(
          x + rnd(-0.039, 0.039),
          0.748,
          z + rnd(-0.029, 0.029),
          0.007,
          0.005,
          0.006,
          "572213",
          6,
          detail,
        );
    }
  });
}
