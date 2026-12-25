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
  random,
  choose,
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
} from "./studio.mjs";

const wall = mat("ffffff", { tex: "wall", meters: [1.18, 1.18] });
const marble = mat("ffdb9b", { spec: 0.33, emit: -1.32, shadow: false });
const shade = mat("ffe2a4", { spec: 0.32, emit: -1.8, shadow: false });
const ribWood = wood("703220", [4, 1], { density: 30 });
const postWood = wood("8a4327", [2.65, 0.58], { rotate: true });
const beamWood = wood("a45029", [3, 0.55]);
const tiny = { density: 22, shadow: false };
const ceilingY = (x) => 2.66 + 1.08 * sqrt(max(0, 1 - (x / 3.04) ** 2));
const archY = (x) => 2.56 + 0.78 * sqrt(max(0, 1 - (x / 2.74) ** 2));
const archX = 2.66;
const curtain = fabric("981225", { spec: -0.38 });
const silk = fabric("efab42", { spec: 0.42, metal: 0.24 });

function floor() {
  for (let i = 0; i < 27; i++) {
    const w = 6.08 / 27,
      x = (i - 13) * w;
    let start = -4.62;
    for (let j = 0; start < 4.6; j++) {
      const end = min(4.62, start + (j === 0 ? random(0.45, 3) : random(2.1, 3.6)));
      const surface = wood(
        choose(["a96237", "a35732", "985231", "b16a3e", "9f5832", "a35932"]),
        [(end - start) / 2, 0.44],
        { rotate: true, offset: [random(), random()], spec: 0.49, density: 60 },
      );
      box(x, -0.049, (end + start) / 2, w - 0.001, 0.098, end - start - 0.002, surface, 0.006, {
        faces: [4, 0, 2, 3],
        shadow: false,
        density: 72,
      });
      start = end;
    }
  }
  box(0, -0.11, 0, 6.09, 0.08, 9.27, "26141a", 0, { density: 7 });
  // Woven runner, piping and knotted ends.
  const x = 0.24,
    w = 1.63,
    d = 6.17,
    z = 0.03;
  box(x, 0.013, z, w, 0.024, d, mat("781629", { spec: -0.2 }), 0.01, { density: 17 });
  grid(
    mat("fff4e0", { tex: "rug", spec: -0.12 }),
    1,
    1,
    [w, d],
    (u, t) => v(x + (u - 0.5) * w, 0.026, z + (0.5 - t) * d),
    { density: 57 },
  );
  for (const sign of [-1, 1]) {
    rod(
      [x + (sign * w) / 2, 0.024, z - d / 2],
      [x + (sign * w) / 2, 0.024, z + d / 2],
      0.007,
      "de9a4d",
      6,
      tiny,
    );
    for (let i = 0; i < 62; i++) {
      const X = x + mix(-w * 0.49, w * 0.49, i / 61),
        Z = z + (sign * d) / 2;
      cord(
        [
          [X, 0.019, Z - sign * 0.005],
          [X, 0.015, Z + sign * 0.044],
          [X + random(-0.01, 0.01), 0.009, Z + sign * random(0.07, 0.11)],
        ],
        0.0085,
        "ecd19a",
        5,
        tiny,
      );
    }
  }
}
function ceiling() {
  const liner = mat("ffffff", { tex: "ceiling", scale: [4.2, 5.65] });
  const arc = (a) => [3.04 * sin(a), 2.66 + 1.08 * cos(a)];
  grid(
    liner,
    64,
    1,
    [6.8, 9.22],
    (u, t) => {
      const a = pi * (u - 0.5),
        [x, y] = arc(a);
      return { p: v(x, y, 9.22 * (t - 0.5)), n: v(-sin(a) / 3.04, -cos(a) / 1.08, 0).normalize() };
    },
    { density: 38 },
  );
  for (let i = -6; i <= 6; i++) {
    const a = (pi * i) / 14,
      [x, y] = arc(a);
    const tangent = v(3.04 * cos(a), -1.08 * sin(a), 0).normalize();
    const normal = v(tangent.y, -tangent.x, 0);
    for (const d of [-1, 1]) {
      const p = v(x, y, 0)
        .addScaledVector(tangent, d * 0.025)
        .addScaledVector(normal, 0.009);
      rod([p.x, p.y, -4.59], [p.x, p.y, 4.59], 0.008, brass, 6, tiny);
    }
  }
  for (const z of [-4.49, -2.8, 0.12, 2.33, 4.48]) {
    const rib = (off, thick, m, r) => {
      const nodes = path(56, (s) => {
        const a = pi * (s - 0.5);
        return v((3.04 - thick) * sin(a), 2.66 + (1.08 - thick) * cos(a), z + off);
      });
      cord(nodes, r, m, 10, { density: 33 });
    };
    rib(0, 0.05, ribWood, 0.118);
    for (const d of [-1, 1]) {
      rib(d * 0.103, 0.065, bronze, 0.03);
      rib(d * 0.067, 0.135, brass, 0.013);
    }
    rib(0, 0.155, brass, 0.018);
    for (const s of [-1, 1]) {
      box(s * 2.965, 2.67, z, 0.21, 0.25, 0.34, walnut, 0.029);
      for (const y of [2.57, 2.75]) box(s * 2.944, y, z, 0.24, 0.043, 0.365, brass, 0.015);
      ball(s * 2.829, 2.65, z, 0.035, 0.064, 0.063, gilt);
    }
  }
  for (const z of [-1.169, 2.72]) lantern(z);
}

function lantern(z) {
  group([0, 3.7, z], [0, 0, 0], () => {
    cyl(0, -0.03, 0, 0.314, 0.088, mahogany, 36, 0.02);
    ring(0, -0.071, 0, 0.27, 0.022, brass);
    ring(0, -0.077, 0, 0.18, 0.015, brass);
    lathe(
      0,
      0,
      0,
      [
        [0.1, -0.08],
        [0.1, -0.13],
        [0.055, -0.18],
        [0.04, -0.34],
        [0.12, -0.38],
        [0.19, -0.41],
      ],
      brass,
      24,
    );
    const profile = [
      [0, -0.846],
      [0.137, -0.825],
      [0.242, -0.786],
      [0.317, -0.719],
      [0.352, -0.639],
      [0.348, -0.559],
      [0.298, -0.493],
      [0.2, -0.454],
      [0.1, -0.452],
    ];
    lathe(0, 0, 0, profile, shade, 48);
    for (let i = 0; i < 10; i++) {
      const a = (tau * i) / 10;
      cord(
        profile.slice(1).map(([r, y]) => [cos(a) * (r + 0.003), y, sin(a) * (r + 0.003)]),
        0.009,
        brass,
        6,
        tiny,
      );
      if (i % 2 === 0)
        rod(
          [cos(a) * 0.2, -0.09, sin(a) * 0.2],
          [cos(a) * 0.288, -0.497, sin(a) * 0.288],
          0.008,
          brass,
          6,
          tiny,
        );
    }
    for (const [h, r, b] of [
      [-0.45, 0.181, 0.024],
      [-0.481, 0.276, 0.025],
      [-0.58, 0.348, 0.013],
      [-0.62, 0.354, 0.014],
      [-0.816, 0.186, 0.022],
      [-0.841, 0.13, 0.016],
    ]) {
      ring(0, h, 0, r, b, brass, 40, tiny);
    }
    ball(0, -0.854, 0, 0.109, 0.04, 0.109, brass);
    ball(0, -0.9, 0, 0.043, 0.066, 0.043, gilt);
    light(0, -0.673, 0, "ffd294", z < 0 ? 4.3 : 3.5, 0.36, 1, 1.6);
    halo(0, -0.64, 0, 2.06, "ffb24c", 0.42, 1);
  });
}

function endWall() {
  group([0, 0, -4.59], [0, 0, 0], () => {
    box(0, 0.284, -0.031, 6.08, 0.612, 0.082, walnut);
    for (let i = -3; i <= 3; i++) {
      box(i * 0.813, 0.285, 0.033, 0.751, 0.4, 0.036, mahogany, 0.015);
      rect(i * 0.813, 0.285, 0.056, 0.696, 0.337, 0.009, brass, tiny);
    }
    box(0, 0.581, 0.08, 6.08, 0.131, 0.22, mahogany, 0.024);
    box(0, 0.646, 0.104, 6.08, 0.035, 0.23, brass, 0.01);
    box(0, 0.685, 0.11, 6.08, 0.057, 0.32, oak, 0.018);
    box(0, 0.12, 0.056, 6.08, 0.106, 0.12, bronze, 0.014);
    for (const sign of [-1, 1]) {
      box(sign * 2.847, 1.605, -0.032, 0.38, 2.15, 0.083, postWood);
      box(sign * 2.663, 1.667, 0.042, 0.115, 2.12, 0.127, mahogany, 0.023);
      for (const x of [2.598, 2.7]) rod([sign * x, 0.63, 0.088], [sign * x, 2.719, 0.088], 0.021, brass);
      const x = sign * 1.57,
        top = archY(x);
      box(x, (top + 0.67) / 2, 0, 0.085, top - 0.67, 0.108, postWood, 0.013);
      for (const d of [-1, 1])
        rod([x + d * 0.044, 0.676, 0.06], [x + d * 0.044, top, 0.06], 0.013, brass, 10, tiny);
      for (const y of [0.77, top - 0.112]) {
        box(x, y, 0.021, 0.121, 0.126, 0.13, bronze, 0.01);
        for (let s of [-1, 1]) box(x, y + s * 0.064, 0.026, 0.135, 0.024, 0.138, brass, 0.008);
      }
    }
    // The window is an actual opening. Its crown follows the profile of
    // the barrel roof, with a deep timber reveal and five brass pinstripes.
    grid(beamWood, 90, 1, [6.08, 0.55], (s, t) => {
      const x = 6.08 * (s - 0.5);
      return v(x, mix(abs(x) < archX ? archY(x) : 2.56, ceilingY(x) + 0.02, t), -0.015);
    });
    for (const [dy, dz, r, m] of [
      [0.117, 0.044, 0.142, mahogany],
      [0.182, 0.145, 0.019, gilt],
      [0.073, 0.193, 0.015, brass],
      [0, 0.109, 0.04, oak],
      [-0.027, 0.108, 0.018, gilt],
    ]) {
      cord(
        path(64, (u) => {
          const x = (u - 0.5) * 2 * archX;
          return v(x, archY(x) + dy, dz);
        }),
        r,
        m,
        12,
        { density: 29 },
      );
    }
    for (let d of [-1, 1]) {
      drape(d * 2.69, 1.98, 0.681, 2.832, d, 0.69, 0.194);
      for (let i = 0; i < 3; i++) {
        const y = 1.04 + i * 0.063;
        rod([d * 1.61, y, 0.021], [d * 2.6, y, 0.021], 0.009, brass, 6, tiny);
      }
    }
    light(0, 2.1, -0.52, "78bdff", 3, 0.99, 0, 1.2);
  });
}

function drape(x, tie, bottom, top, side, width, z) {
  const at = (u, t) => {
    const k = t - 0.39;
    const blend = 1 - Math.exp(-k * k * 21);
    const w = width * (0.36 + 0.57 * blend);
    const pleat = sin(u * tau * 5.75 + 0.66 * cos(t * 4)) + 0.23 * sin(u * tau * 12 + 0.4);
    const bend = (0.15 - 0.13 * blend) * side;
    const X = x + side * 0.057 - side * (u - 0.3) * w + bend;
    const y = mix(bottom + 0.04 * sin(u * 17) * pow(1 - t, 5), top, t);
    return v(X, y, z + (0.027 + 0.042 * blend) * pleat + 0.055 * sin(t * pi));
  };
  grid(curtain, 64, 25, [width * 1.54, top - bottom], at, { flip: side === 1, density: 56 });
  for (let j of [0, 1])
    cord(
      path(38, (t) => at(j, t)),
      0.011,
      silk,
      7,
      tiny,
    );
  for (let a of [0.016, 0.037, 0.957, 0.986])
    cord(
      path(67, (u) => at(u, a)),
      0.009,
      silk,
      6,
      tiny,
    );
  const y = mix(bottom, top, 0.386),
    X = x + side * 0.15;
  for (let d of [-1, 0, 1]) {
    const t = 0.39 + d * 0.021;
    cord(
      path(24, (u) =>
        v(
          X + width * 0.205 * cos(pi * u),
          y + 0.04 * d - 0.048 * sin(pi * u),
          z + 0.06 + 0.115 * sin(pi * u),
        ),
      ),
      0.026,
      brass,
      8,
      tiny,
    );
  }
  const end = X - side * width * 0.17;
  cord(
    [
      [X, y - 0.03, z + 0.159],
      [end, y - 0.15, z + 0.178],
      [end - side * 0.03, y - 0.305, z + 0.16],
    ],
    0.015,
    silk,
  );
  orb(end - side * 0.03, y - 0.303, z + 0.16, 0.043, gilt);
  lathe(
    end - side * 0.03,
    y - 0.325,
    z + 0.16,
    [
      [0.064, -0.137],
      [0.026, 0],
    ],
    silk,
    12,
  );
}

function sideWall(sign) {
  // Local X runs along the wall. The two sides have a different window plan.
  group([sign * 3.04, 0, 0], [0, (-sign * pi) / 2, 0], () => {
    box(0, 0.362, -0.034, 9.19, 0.748, 0.086, wood("794026", [6, 1]));
    for (let i = -5; i <= 5; i++) {
      const x = i * 0.824;
      box(x, 0.36, 0.035, 0.775, 0.51, 0.053, mahogany, 0.018);
      rect(x, 0.36, 0.063, 0.701, 0.417, 0.011, bronze, tiny);
      panel(x, 0.36, 0.066, 0.677, 0.394, wood("86482b"));
    }
    for (const [y, h, z, d, m] of [
      [0.083, 0.161, 0.057, 0.113, mahogany],
      [0.161, 0.038, 0.075, 0.13, bronze],
      [0.668, 0.095, 0.054, 0.154, walnut],
      [0.727, 0.035, 0.064, 0.151, brass],
      [0.776, 0.064, 0.082, 0.219, oak],
      [2.587, 0.18, 0.036, 0.13, mahogany],
      [2.49, 0.038, 0.07, 0.135, brass],
      [2.64, 0.055, 0.053, 0.172, brass],
    ]) {
      box(0, y, z, 9.19, h, d, m, 0.008, { density: 23 });
    }
    const ends =
      sign > 0
        ? [-4.59, -4.2, -2.02, -1.6, 1.36, 1.86, 3.85, 4.59]
        : [-4.59, -3.85, -1.53, -0.98, 0.03, 2.78, 4.22, 4.59];
    for (let i = 0; i < ends.length - 1; i++) {
      const left = ends[i],
        right = ends[i + 1],
        x = (left + right) / 2,
        w = right - left;
      if (i % 2 === 0 || i === 5) {
        box(x, 1.636, -0.037, w, 1.857, 0.083, wall);
        if (w > 0.34) {
          for (const a of [left + 0.031, right - 0.031]) {
            box(a, 1.642, 0.032, 0.076, 1.864, 0.096, postWood, 0.017);
            rod([a, 0.791, 0.085], [a, 2.46, 0.085], 0.009, brass, 6, tiny);
          }
        }
      } else {
        sideWindow(x, w, sign > 0 && i === 3);
      }
    }
    if (sign < 0) {
      // Headboard alcove, moulded frame and gilt rail poster.
      const x = 1.405;
      rect(x, 1.657, 0.012, 2.392, 1.567, 0.014, bronze, { radius: 0.094 });
      box(x, 2.074, 0.042, 1.38, 0.819, 0.093, mahogany, 0.026);
      rect(x, 2.074, 0.102, 1.349, 0.799, 0.036, brass, { radius: 0.041 });
      rect(x, 2.074, 0.106, 1.271, 0.745, 0.014, gilt);
      panel(x, 2.074, 0.108, 1.239, 0.729, mat("ffffff", { tex: "print", spec: 0.11 }));
      for (const a of [x - 1.029, x + 1.029]) sconce(a, 1.965);
    } else {
      sconce(1.61, 1.9);
      sconce(-1.803, 1.964);
    }
  });
}
function sideWindow(x, w, large) {
  const y = 1.637,
    h = 1.77;
  rect(x, y, 0.022, w - 0.012, h, 0.077, mahogany, { radius: 0.129 });
  rect(x, y, 0.055, w - 0.145, h - 0.111, 0.024, brass, { radius: 0.102 });
  rect(x, y, 0.026, w - 0.198, h - 0.17, 0.018, oak, { radius: 0.09 });
  for (let side of [-1, 1]) {
    const xx = x + side * (w / 2 - 0.103);
    box(xx, y, 0.017, 0.125, h, 0.093, postWood, 0.02);
    if (w > 1.6) drape(xx, 1.56, 0.71, 2.563, side, large ? 0.56 : 0.43, 0.183);
  }
  for (let j of [-1, 1]) box(x, y + j * 0.824, 0.011, w, 0.126, 0.09, walnut, 0.01);
  if (w > 1.8) {
    box(x, 2.124, 0.012, w, 0.058, 0.068, walnut, 0.009);
    rod([x - w / 2, 2.103, 0.053], [x + w / 2, 2.103, 0.053], 0.009, gilt, 6, tiny);
    if (!large) box(x, y, 0.016, 0.059, 1.646, 0.07, postWood, 0.009);
    else {
      for (let sign of [-1, 1]) box(x + 0.25 * sign * w, y, 0.017, 0.051, 1.655, 0.07, postWood, 0.012);
    }
  }
  light(x, 1.84, -0.321, "95c3ff", 0.92, 0.55, 0, 0.8);
}
function sconce(x, y) {
  group([x, y, 0.093], [0, 0, 0], () => {
    ball(0, 0, 0, 0.111, 0.236, 0.045, bronze);
    ball(0, 0, 0.031, 0.078, 0.186, 0.039, brass);
    cord(
      [
        [0, -0.079, 0.041],
        [0, -0.116, 0.122],
        [0, -0.09, 0.219],
        [0, -0.026, 0.231],
      ],
      0.024,
      brass,
    );
    lathe(
      0,
      0,
      0.231,
      [
        [0.02, -0.111],
        [0.06, -0.064],
        [0.04, -0.023],
        [0.105, 0.018],
      ],
      brass,
      20,
    );
    lathe(
      0,
      0,
      0.231,
      [
        [0.07, 0.015],
        [0.103, 0.03],
        [0.154, 0.23],
        [0.133, 0.271],
        [0.1, 0.281],
        [0, 0.29],
      ],
      marble,
      24,
    );
    for (const [h, r] of [
      [0.013, 0.092],
      [0.241, 0.153],
      [0.275, 0.122],
    ])
      ring(0, h, 0.231, r, 0.011, brass, 24, tiny);
    for (let j = 0; j < 6; j++) {
      const a = (j * pi) / 3;
      rod(
        [0.09 * cos(a), 0.018, 0.231 + 0.09 * sin(a)],
        [0.154 * cos(a), 0.245, 0.231 + 0.154 * sin(a)],
        0.006,
        brass,
        6,
        tiny,
      );
    }
    light(0, 0.174, 0.231, "ffb35d", 0.464, 0.151, 1, 0.8);
    halo(0, 0.174, 0.231, 1.18, "ffaf44", 0.49, 1);
  });
}
function entry() {
  group([0, 0, 4.59], [0, pi, 0], () => {
    grid(
      wood("823e20", [4, 2]),
      56,
      1,
      [6.08, 3.74],
      (u, t) => v((u - 0.5) * 6.08, t * ceilingY((u - 0.5) * 6.08), 0),
      { density: 30 },
    );
    for (let s of [-1, 1]) {
      const x = s * 1.977;
      panel(x, 1.683, 0.013, 2.03, 1.804, mat("ffffff", { tex: "wall", scale: [1.66, 1.74] }));
      rect(x, 1.68, 0.043, 1.855, 1.616, 0.028, brass, { radius: 0.12 });
      box(x, 0.351, 0.035, 2.06, 0.69, 0.055, mahogany, 0.01);
      box(x, 0.718, 0.066, 2.13, 0.076, 0.136, oak, 0.01);
      sconce(s * 1.28, 1.868);
    }
    box(0, 1.321, 0.043, 1.938, 2.642, 0.109, mahogany, 0.041);
    rect(0, 1.32, 0.095, 1.845, 2.587, 0.032, brass, { radius: 0.123 });
    box(0, 1.305, 0.119, 1.614, 2.557, 0.057, wood("874323", [2, 0.92], { rotate: true }), 0.014);
    for (let s of [-1, 1]) {
      box(s * 0.899, 1.31, 0.142, 0.152, 2.59, 0.143, walnut, 0.023);
      for (let a of [-1, 1])
        rod([s * 0.899 + 0.052 * a, 0.033, 0.2], [s * 0.899 + 0.052 * a, 2.599, 0.2], 0.011, gilt);
    }
    box(0, 2.62, 0.142, 1.956, 0.18, 0.176, oak, 0.024);
    box(0, 2.726, 0.142, 2.05, 0.045, 0.21, brass, 0.013);
    rect(0, 1.814, 0.17, 1.345, 1.219, 0.038, brass, { radius: 0.206 });
    rect(0, 0.65, 0.17, 1.319, 0.868, 0.032, bronze, { radius: 0.134 });
    rect(0, 0.65, 0.173, 1.221, 0.756, 0.012, brass, { radius: 0.102 });
    panel(0, 1.81, 0.173, 1.242, 1.118, enamel);
    rect(0, 1.807, 0.189, 1.261, 1.151, 0.021, bronze, { radius: 0.166 });
    box(0.698, 1.117, 0.179, 0.119, 0.287, 0.063, brass, 0.023);
    ball(0.683, 1.183, 0.248, 0.068, 0.068, 0.083, gilt);
    rod([0.68, 1.18, 0.282], [0.421, 1.18, 0.282], 0.031, brass, 16);
    orb(0.421, 1.18, 0.282, 0.039, gilt);
    box(0, 2.847, 0.147, 0.677, 0.309, 0.12, mahogany, 0.042);
    panel(0, 2.847, 0.223, 0.604, 0.263, mat("ffffff", { tex: "number" }));
    rect(0, 2.847, 0.227, 0.649, 0.287, 0.019, brass, { radius: 0.046 });
  });
}
export function carriage() {
  floor();
  ceiling();
  endWall();
  sideWall(-1);
  sideWall(1);
  entry();
}
