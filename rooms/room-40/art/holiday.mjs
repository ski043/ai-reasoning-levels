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
  mahogany,
  oak,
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
  path,
  light,
  halo,
} from "./studio.mjs";

const rnd = noise(8890);
const pick = (items) => items[Math.floor(rnd(0, items.length))];
const detail = { density: 19, shadow: false };
const tiny = { tiny: true, shadow: false };
const red = mat("bc101d", { metal: 0.29, spec: 0.94 });
const scarlet = mat("ef3028", { metal: 0.42, spec: 0.99 });
const gold = mat("ffc45a", { metal: 0.79, spec: 1 });
const ivory = mat("ffeed1", { metal: 0.16, spec: 0.87 });
const teal = mat("017067", { metal: 0.59, spec: 0.98 });
const velvet = fabric("b7141d", { spec: -0.49 });
const silk = mat("ffcb61", { metal: 0.57, spec: 0.64 });
const needle = mat("173f34", { spec: 0.03, density: 25 });
const pine = mat("ffffff", { tex: "sprig", spec: 0.05, density: 13, shadow: false });
const lightMat = mat("ffe4a2", { emit: 4.5, shadow: false });
const starMat = mat("ffd070", { metal: 0.48, spec: 0.91, emit: 1.26 });
const printed = mat("ffffff", { tex: "wrap" });
const stripes = mat("ffffff", { tex: "stripe" });
const tartan = mat("ffffff", { tex: "plaid" });

function bulb(p, s = 1) {
  const { x, y, z } = p;
  orb(x, y, z, 0.0145 * s, lightMat, 7, tiny);
  halo(x, y, z, rnd(0.219, 0.34) * s, "ffac3c", rnd(0.91, 1.33), 2);
}
function bauble(p, s, m) {
  const { x, y, z } = p;
  orb(x, y, z, s, m, s > 0.062 ? 20 : 12, { density: 49 });
  cyl(x, y + 0.997 * s, z, s * 0.28, s * 0.38, brass, 7, 0, tiny);
  if (s > 0.044) rod([x, y + s * 1.16, z], [x, y + s * 1.85, z], 0.0036, silk, 4, tiny);
  if (s > 0.067 && rnd() < 0.39) {
    for (const j of [-1, 1]) ring(x, y + j * s * 0.131, z, s * 0.99, s * 0.025, silk, 16, tiny);
  }
}
function star(size, material) {
  for (let i = 0; i < 10; i++) {
    const a = (i * pi) / 5,
      b = ((i + 1) * pi) / 5;
    const A = (i % 2 ? 0.416 : 1) * size,
      B = (i % 2 ? 1 : 0.416) * size;
    for (let side of [1, -1]) {
      grid(
        material,
        1,
        1,
        [size * 0.8, size],
        (u, t) =>
          v(
            t * mix(sin(a) * A, sin(b) * B, u),
            t * mix(cos(a) * A, cos(b) * B, u),
            side * (1 - t) * size * 0.32,
          ),
        { flip: side < 0, density: 24 },
      );
    }
  }
}
function bow(x, y, z, w, angle, m = velvet) {
  group([x, y, z], [0, 0, angle], () => {
    for (const s of [-1, 1]) {
      const loop = (u, t) => {
        const a = u * pi;
        return v(
          s * w * (0.019 + 0.493 * sin(a)),
          w * ((t - 0.5) * (0.123 + 0.349 * sin(a)) + 0.138 * sin(a) + 0.023 * cos(3 * pi * t) * sin(a)),
          w * (0.133 * cos(a) * sin(a) + 0.022 * sin(t * pi * 3)),
        );
      };
      grid(m, 16, 7, [w, w * 0.5], loop, { flip: s < 0, density: 29, shadow: false });
      for (let a of [0, 1])
        cord(
          path(16, (t) => loop(t, a)),
          w * 0.0081,
          silk,
          5,
          tiny,
        );
      const ribbon = (u, t) => {
        const x = s * w * (0.307 * t + 0.092 * sin(4 * t)) + (u - 0.5) * w * 0.182;
        return v(
          x,
          w * (-t * 0.644 + 0.096 * (1 - abs(u * 2 - 1)) * t ** 6),
          w * (-0.056 + 0.044 * sin(8 * t) + 0.034 * sin(pi * u * 2)),
        );
      };
      grid(m, 8, 12, [w * 0.2, w * 0.71], ribbon, { flip: true, shadow: false });
      for (let a of [0, 1])
        cord(
          path(18, (t) => ribbon(a, t)),
          w * 0.0085,
          silk,
          5,
          tiny,
        );
    }
    box(0, 0, w * 0.043, w * 0.179, w * 0.168, w * 0.153, m, w * 0.048, { shadow: false });
  });
}
function gift(x, y, z, w, h, d, a, paper, ribbon) {
  group([x, y, z], [0, a, 0], () => {
    box(0, h * 0.48, 0, w, h * 0.953, d, paper, 0.013);
    box(0, h * 0.941, 0, w + 0.029, h * 0.159, d + 0.029, paper, 0.012);
    for (let dir of [-1, 1]) {
      box(dir * (w * 0.5 + 0.004), h * 0.5, 0, 0.01, h, d * 0.147, ribbon, 0.003, detail);
      box(0, h * 0.5, dir * (d * 0.5 + 0.005), w * 0.136, h, 0.01, ribbon, 0.003, detail);
      box(dir * (w * 0.5 + 0.022), h * 0.937, 0, 0.009, h * 0.159, d * 0.148, ribbon, 0.003, detail);
      box(0, h * 0.937, dir * (d * 0.5 + 0.021), w * 0.137, h * 0.159, 0.009, ribbon, 0.003, detail);
    }
    box(0, h * 1.026, 0, w + 0.029, 0.009, d * 0.146, ribbon, 0.003, detail);
    box(0, h * 1.028, 0, w * 0.136, 0.012, d + 0.027, ribbon, 0.003, detail);
    for (let i = 0; i < 5; i++) {
      const a = i * 2.399963;
      grid(
        ribbon,
        14,
        2,
        [w * 0.46, d * 0.09],
        (u, b) => {
          const p = 0.24 * w * sin(u * pi),
            q = (b - 0.5) * d * 0.102;
          return v(
            p * cos(a) - q * sin(a),
            h * 1.028 + w * (0.094 - 0.084 * cos(tau * u) + 0.073 * sin(tau * u)),
            p * sin(a) + q * cos(a),
          );
        },
        { shadow: false, density: 23 },
      );
    }
    ball(0, h * 1.043, 0, w * 0.065, w * 0.072, w * 0.063, ribbon, 9, detail);
  });
}

function tree() {
  group([1.762, 0, -2.427], [0, -0.18, 0], () => {
    cyl(0, 0.316, 0, 0.135, 0.605, mahogany);
    lathe(
      0,
      0,
      0,
      [
        [0.328, 0.028],
        [0.49, 0.386],
        [0.44, 0.438],
      ],
      wood("b05a31"),
      26,
    );
    for (const [y, r] of [
      [0.113, 0.376],
      [0.351, 0.483],
    ])
      ring(0, y, 0, r, 0.022, brass);
    const base = 0.511,
      top = 2.875;
    const radius = (t) => (1 - 0.945 * t) ** 0.798 * 0.959;
    const at = (a, r, y) => v(sin(a) * r, y, cos(a) * r);
    const beads = noise(431);
    const baubles = Array.from({ length: 88 }, (_, i) => {
      const t = (i + beads(0.03, 0.89)) / 91,
        a = i * 2.4 + 0.053 * cos(i * 2.59);
      const p = at(a, radius(t) + beads(-0.019, 0.048), mix(0.57, 2.737, t));
      const s = beads(0.048, 0.097) * (1 - 0.37 * t);
      return { p, s, a };
    });
    // Bend branch tips inward wherever an ornament hangs. This keeps the
    // needle cards clear of the polished faces even at the nearest viewpoint.
    const trim = (p) => {
      for (const q of baubles) {
        const d = p.distanceTo(q.p);
        if (d >= q.s + 0.11) continue;
        const weight = 1 - d / (q.s + 0.11);
        const k = 0.198 * weight * weight;
        p.x -= sin(q.a) * k;
        p.z -= cos(q.a) * k;
      }
      return p;
    };
    // The crown consists of irregular whorls with swept boughs, each made of
    // several bent, overlapping sprays of hand-drawn needles.
    for (let j = 0; j < 12; j++) {
      const t = j / 12;
      const r = radius(t),
        y = mix(base, top, t);
      const len = min(0.61, (top - y) * 1.16);
      const n = Math.floor(7 + r * 12);
      const phase = rnd(0, tau);
      const core = (u, b) => {
        const a = tau * u,
          edge = cos(a * n + phase) + 0.37 * sin(a * n * 2.1 + phase);
        const k = (1 - b) * (0.88 + 0.081 * edge) + 0.061;
        return trim(at(a, r * k, y + 0.067 * edge * (1 - b) * sqrt(r) + b * len));
      };
      grid(
        mat(pick(["123431", "194534", "174234", "14392e"]), { spec: 0.059 }),
        n * 5,
        5,
        [5.5 * r, r + 0.24],
        core,
        { density: 23 },
      );
      grid(needle, n * 5, 1, [4 * r, r], (u, k) => core(u, 0).lerp(v(0, y - 0.057, 0), k), {
        flip: true,
        density: 11,
      });
      for (let i = 0; i < n; i++) {
        const a = (tau * i) / n + phase + rnd(-0.092, 0.092);
        const D = r * rnd(0.986, 1.142);
        const dy = rnd(-0.084, 0.036) * sqrt(r);
        for (let branch = -1; branch <= 1; branch++) {
          const side = a + branch * rnd(0.214, 0.38);
          const b = branch === 0 ? 1 : rnd(0.86, 1.036),
            wide = rnd(0.35, 0.53) * (r + 0.38);
          const tilt = rnd(-0.042, 0.07) * sqrt(r),
            l = len * rnd(0.54, 0.72);
          const arch = rnd(0.08, 0.17) * sqrt(r);
          const atPoint = (u, t) => {
            const k = t * (0.76 - 0.45 * t) + 0.327;
            const rr = D * mix(0.192, b, t);
            const p = at(side, rr, y + dy + l * (1 - t) - arch * sin(t * pi) + tilt * t * t);
            const s = (u - 0.5) * wide * (0.76 + k);
            p.x += s * cos(side);
            p.z -= s * sin(side);
            p.y -= abs(u - 0.5) * 0.187 * r;
            return p;
          };
          const leaf = { ...pine, color: pick(["e0f4db", "d8ebd4", "fffee7", "dde1c5", "fffde4"]) };
          grid(leaf, 4, 6, [wide, D], (u, t) => trim(atPoint(u, t)), {
            flip: true,
            density: 14,
            shadow: false,
          });
          if (branch === 0)
            grid(
              leaf,
              4,
              5,
              [wide, D],
              (u, t) => {
                const p = atPoint(u, t);
                p.y += 0.045 - 0.183 * t * t;
                p.x += 0.064 * sin(side);
                p.z += 0.064 * cos(side);
                return trim(p);
              },
              { flip: true, density: 15, shadow: false },
            );
        }
      }
    }

    const spiral = (t, off = 0) => {
      const a = t * 6.29 * tau + 0.33;
      return trim(at(a, radius(t) + 0.021 + off, mix(base + 0.079, top - 0.07, t) - 0.061 * sin(3 * a)));
    };
    cord(
      path(290, (t) => spiral(t)),
      0.006,
      "9b6722",
      5,
      tiny,
    );
    for (let i = 0; i < 140; i++) bulb(spiral(i / 140, 0.011), rnd(0.79, 1.18));
    for (const { p, s, a } of baubles) {
      bauble(p, s, pick([red, red, scarlet, gold, gold, ivory, teal]));
      cord(
        [
          [p.x, p.y + s, p.z],
          [p.x, p.y + s * 1.61, p.z],
          [p.x - sin(a) * 0.141, p.y + s * 1.966, p.z - cos(a) * 0.141],
        ],
        0.0035,
        bronze,
        5,
        tiny,
      );
    }
    for (let i = 0; i < 18; i++) {
      const a = i * 2.41 + 0.57,
        t = i / 21 + 0.048;
      const p = at(a, radius(t) + 0.056, mix(0.636, 2.802, t));
      group(p.toArray(), [0, a, rnd(-0.44, 0.44)], () => {
        if (i % 3 === 0) {
          const k = 1 - t * 0.56;
          const pts = [
            [0, -0.15 * k, 0],
            [0, 0, 0],
            ...path(10, (u) => [k * (0.044 - 0.044 * cos(u * pi)), k * 0.048 * sin(u * pi), 0]).slice(1),
            [0.088 * k, -0.034 * k, 0],
          ];
          cord(pts, k * 0.012, mat("ffffff", { tex: "stripe", scale: [1.6, 2.6] }), 7, detail);
        } else star(0.077 * (1 - 0.28 * t), i % 3 === 1 ? silk : gilt);
      });
    }
    group([0, 2.925, 0], [0, -0.109, 0], () => star(0.241, starMat));
    halo(0, 2.939, 0.036, 1.111, "ffb039", 0.93, 0);
    halo(0, 2.939, 0.046, 0.491, "ffe7a2", 0.91, 0);
    light(0, 2.937, 0.024, "ffaf3b", 0.29, 0.202, 0, 0);
    for (let i = 0; i < 9; i++) {
      const t = (i + 0.1) / 9,
        a = 2.4 * i;
      const p = at(a, radius(t) + 0.095, 0.659 + t * 2.277);
      light(p.x, p.y, p.z, "ff9b37", 0.097, 0.23, 0, 0);
    }
    light(0.17, 1.37, 0.29, "ff9734", 0.514, 0.65, 0, 0);
  });
  gift(1.277, 0.006, -1.708, 0.517, 0.527, 0.453, -0.267, printed, silk);
  gift(1.799, 0.01, -1.432, 0.614, 0.357, 0.555, 0.25, tartan, silk);
  gift(1.753, 0.381, -1.493, 0.346, 0.22, 0.345, -0.33, stripes, red);
  gift(0.994, 0.009, -1.478, 0.283, 0.267, 0.267, 0.195, teal, silk);
  gift(2.403, 0.004, -1.65, 0.49, 0.676, 0.473, -0.05, scarlet, silk);
  gift(0.915, 0.004, -2.217, 0.51, 0.328, 0.451, 0.244, stripes, red);
}

function greenery(fn, n, thick, closed = false) {
  cord(
    path(n, (u) => fn(u)),
    thick * 0.62,
    needle,
    9,
    { density: 22 },
  );
  const T = (t) => fn(closed ? (t + 1) % 1 : min(1, max(0, t)));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = fn(t);
    const tangent = T(t + 0.002)
      .sub(T(t - 0.002))
      .normalize();
    const basis = v(-tangent.y, tangent.x, 0);
    for (let j = 0; j < 4; j++) {
      const a = (j * pi) / 2 + rnd(-0.4, 0.4);
      const up = basis
        .clone()
        .multiplyScalar(cos(a))
        .add(v(0, 0, sin(a)));
      const across = up.clone().cross(tangent);
      const length = thick * rnd(1.6, 2.59);
      grid(
        { ...pine, color: pick(["d2f2cf", "fffae1", "f4e6c3", "f9f7f3"]) },
        2,
        3,
        [thick * 1.93, length],
        (u, t) =>
          p
            .clone()
            .addScaledVector(up, (0.209 + 0.926 * t + 0.177 * sin(t * pi)) * thick)
            .addScaledVector(tangent, length * (t - 0.4))
            .addScaledVector(across, thick * 1.92 * (u - 0.5)),
        { flip: true, density: 14, shadow: false },
      );
    }
    const q = p.clone();
    q.z += thick * 0.781;
    q.addScaledVector(basis, thick * rnd(-0.69, 0.69));
    if (i % 4 === 1) bauble(q, thick * rnd(0.335, 0.56), pick([red, red, gold]));
    if (i % 2 === 0) bulb(q, 0.82);
    if (i % 13 === 3) light(q.x, q.y, q.z + 0.037, "ff912c", 0.038, 0.124, 0, 0);
  }
}
function garland() {
  const arch = (t) => {
    const x = mix(-2.637, 2.637, t);
    return v(
      x,
      2.629 +
        0.837 * sqrt(max(0, 1 - (x / 2.75) ** 2)) -
        0.189 * abs(sin(tau * t)) -
        0.049 * cos(4 * tau * t),
      -4.334,
    );
  };
  greenery(arch, 97, 0.127);
  for (let t of [0.024, 0.5, 0.976]) {
    const { x, y, z } = arch(t);
    bow(x, y - 0.036, z + 0.153, t === 0.5 ? 0.518 : 0.421, (t - 0.5) * -0.48);
  }
  group([0, 1.817, 4.316], [0, pi, 0], () => {
    const wreath = (t) => v(0.445 * sin(t * tau), 0.445 * cos(t * tau), 0);
    greenery(wreath, 59, 0.144, true);
    bow(0.012, -0.371, 0.17, 0.466, -0.104);
    light(0, 0.124, 0.2, "ffaf4a", 0.17, 0.305, 0, 0);
  });
}
export function holiday() {
  tree();
  garland();
}
