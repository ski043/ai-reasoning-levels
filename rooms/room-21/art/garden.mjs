import { mkdirSync } from "node:fs";
import { Color } from "three";
import {
  V,
  PI,
  tau,
  sin,
  cos,
  abs,
  exp,
  pow,
  sqrt,
  clamp,
  lerp,
  rnd,
  spow,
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
  randomStream,
  saveReef,
} from "./mesh.mjs";
mkdirSync(".work", { recursive: true });
mkdirSync("public/art", { recursive: true });
const rand = randomStream(42);
const choose = (a) => a[Math.floor(rand() * a.length)];
const wave = (x, y, z) =>
  0.55 * sin(3.4 * x + 2.2 * y - 3.6 * z) +
  0.3 * sin(5.1 * x - 7.3 * y + 3.4 * z) +
  0.15 * cos(13.9 * x + 8.3 * y - 5.3 * z);
const material = (c, k = 0) => mat(c, 0, 0, k);
const ground = (x, z) =>
  -0.426 +
  0.055 * (z + 4) +
  0.111 * sin(x * 0.7 + z * 0.83) +
  0.22 * sin(z * 0.4 - x * 0.36) +
  0.077 * wave(x * 0.6, 0, z * 0.3);
const bottom = material("#9aac95", 1);
patch(bottom, 84, 56, (u, v) => {
  const x = (u - 0.5) * (22 + 50 * v),
    z = -3.24 - v * 46;
  return V(x, ground(x, z), z);
});

function boulder(x, y, z, w, h, d, level = 0, colour) {
  const rock = material(
    colour ?? choose(["#224557", "#1a3e4e", "#265060", "#1f4f54", "#153e44", "#1b434b"]),
  );
  const seed = rand() * 12;
  const near = abs(x) < 7 && z > -15;
  const m = level === 2 ? 22 : near ? 16 : 11,
    n = level === 2 ? 14 : near ? 10 : 7;
  const lumps = (u, v) => {
    const phi = u * tau,
      a = (v - 0.5) * (PI - 0.0001);
    const t = spow(cos(a), 0.71),
      b = spow(sin(a), 0.77);
    const nx = t * sin(phi),
      nz = t * cos(phi);
    const k = 1 + 0.115 * wave(nx, b + seed, nz) + 0.028 * t * sin(5 * phi + seed + 8 * b);
    return V(
      x + w * (nx * k + 0.091 * b),
      y + h * (b * k + 0.08 * sin(seed + 3 * b + 5 * nx)),
      z + d * nz * k,
    );
  };
  patch(rock, m, n, lumps, {
    loopU: true,
    uv: (u, v) => [v, 0],
    color: (u, v, i, j, p) =>
      rock.color.clone().multiplyScalar(0.38 + 0.76 * v + 0.22 * wave(p.x, p.y, p.z)),
  });
}

// Pillars and shoals recede in several planes, with an open sand channel.
for (const s of [-1, 1]) {
  for (let i = 0; i < 44; i++) {
    const z = -23 - rand() * 25,
      x = s * (8 + rand() * 26);
    const h = 1.4 + rand() * 7.1 * clamp(abs(x) / (abs(z) * 0.54));
    boulder(x, h * 0.19 - 4, z, 1.67 + rand() * 3.1, h, 2.7, 1, "#17324a");
  }
  for (let i = 0; i < 29; i++) {
    const z = -9 - rand() * 20,
      x = s * (2.5 + abs(z) * (0.25 + rand() * 0.43));
    const h = 1.52 + rand() * 2.26 * (1 + clamp((-z - 17) / 13));
    boulder(x, -1.53, z, 1.16 + rand() * 1.87, h, 2.31, 1);
    boulder(x + s * 0.45, 0.317 * h - 1.4, z + 0.15, 0.54 + rand(), 1.12 * h, 1.573, 1);
  }
  for (let i = 0; i < 24; i++) {
    const z = -4.7 - rand() * 11,
      x = s * (2.56 + 0.51 * abs(z) + rand() * 3.4);
    boulder(x, -0.2, z, 1.29 + rand(), 0.77 + rand() * 1.65, 1.274, 1);
  }
}
for (let i = 0; i < 94; i++) {
  const z = -6 - rand() * 23,
    scale = 0.178 + rand() * 0.736,
    x = (rand() - 0.5) * (9 - z * 0.92);
  boulder(x, ground(x, z) - 0.15, z, 1.14 * scale, scale * (0.38 + rand() * 0.54), scale * 0.91);
}

function fan(c, scale, rot, col, tip, depth = 4) {
  const branch = material(col, 2);
  const top = new Color(tip);
  // Recursive fans with alternately forked and stunted branches.
  place(c, [0.11, rot, 0.15 * (rand() - 0.5)], () => {
    function sprout(origin, a, length, thick, remaining, zdir) {
      const endA = a + (rand() - 0.5) * 0.53;
      const path = samples(4, (t, i) => {
        const phi = lerp(a, endA, t) + 0.087 * sin(t * tau * 1.211 + a * 28);
        return origin
          .clone()
          .add(
            V(
              length * t * sin(phi),
              length * t * cos(phi),
              t * length * zdir + 0.017 * t * sin(6 * t + a * 8),
            ),
          );
      });
      const start = origin.y;
      tube(path, (t) => thick * (1 - (remaining ? 0.286 : 0.723) * t), branch, 4, {
        uv: (u, v) => [0.36 * clamp((start + v * length) / scale), 0],
        color: (u, v) =>
          branch.color
            .clone()
            .lerp(
              top,
              clamp(0.18 + (0.45 * (start + v * length)) / scale + (remaining === 0 ? 0.33 * v : 0)),
            ),
      });
      if (remaining === 0) return;
      const next = endA * 0.72;
      for (let k = 0; k < 2; k++) {
        const spread = (k === 0 ? -1 : 1) * (0.218 + rand() * 0.54);
        const l = length * (0.657 + rand() * 0.195);
        sprout(
          path[4],
          next + spread,
          l,
          thick * 0.768,
          remaining - 1,
          clamp(zdir + (rand() - 0.5) * 0.83, -0.68, 0.68),
        );
      }
      if (remaining > 1 && rand() < 0.46)
        sprout(
          path[2],
          next + (rand() - 0.5) * 0.26,
          length * 0.662,
          thick * 0.64,
          remaining - 1,
          (rand() - 0.5) * 1.06,
        );
    }
    for (let i = -1; i <= 1; i++) {
      sprout(
        V(0, 0, 0),
        i * 0.805,
        scale * (i === 0 ? 0.34 : 0.331),
        0.043 * scale,
        depth,
        (rand() - 0.5) * 0.56,
      );
    }
  });
}

function lettuce(c, size, color) {
  const plate = material(color, 3);
  const trim = new Color("#f8d686");
  for (let i = 0; i < 5; i++) {
    const phase = rand() * tau;
    const r = size * (0.39 + rand() * 0.48);
    place(
      c.clone().add(V(cos(phase) * size * 0.376, i * 0.17 * size, sin(phase) * size * 0.45)),
      [(rand() - 0.5) * 0.38, phase, (rand() - 0.5) * 0.47],
      () => {
        patch(
          plate,
          21,
          4,
          (u, v) => {
            const a = tau * u,
              k = 0.007 + sin(v * 1.875);
            const lip = 0.096 * sin(a * 8 + 0.44) + 0.086 * sin(a * 5) + 0.17 * sin(a * 3);
            const out = r * k * (1 + lip);
            return V(
              sin(a) * out,
              r * (-0.21 + 0.49 * k * k + 0.052 * sin(7 * a) * k + 0.13 * v + lip * 0.31),
              cos(a) * out,
            );
          },
          {
            loopU: true,
            flip: true,
            uv: (u, v) => [v * 0.13, 0],
            color: (u, v) =>
              plate.color
                .clone()
                .multiplyScalar(0.38 + 0.76 * v)
                .lerp(trim, v === 1 ? 0.7 : 0),
          },
        );
      },
    );
  }
}

function sponge(c, size, col, tip) {
  const outer = material(col, 4);
  const lip = new Color(tip);
  for (let i = 0; i < 6; i++) {
    const a = (i * tau) / 6;
    const h = size * (0.65 + 0.48 * rand()),
      r = h * (0.134 + 0.081 * rand());
    const twist = 0.33 + rand() * 0.29;
    const center = c.clone().add(V(sin(a) * r * 1.8, 0, cos(a) * r * 1.8));
    place(center, [cos(a) * twist, 0, -sin(a) * twist], () => {
      const profile = [
        [0.57, -0.41],
        [0.947, 0.22],
        [1.12, 0.69],
        [0.919, 0.943],
        [0.98, 0.986],
        [0.78, 1],
        [0.647, 0.946],
        [0.58, 0.715],
        [0.001, 0.544],
      ];
      lathe(
        [0, 0, 0],
        profile.map(([rr, y]) => [r * rr, h * y]),
        outer,
        15,
        {
          uv: (u, v, i, j) => [profile[j][1] * 0.144, 0],
          warp: (p, u, v, i, j) => {
            p.y += 0.029 * h * sin(u * tau * 3) * profile[j][1];
            return p;
          },
          color: (u, v, i, j) =>
            outer.color
              .clone()
              .multiplyScalar([0.14, 0.43, 0.86, 0.97, 1, 1, 0.65, 0.11, 0.02][j])
              .lerp(lip, [0, 0, 0, 0.17, 0.7, 0.89, 0.28, 0, 0][j]),
        },
      );
    });
  }
}
function fronds(c, height, n = 8, kelp = false) {
  const green = material(
    choose(kelp ? ["#126368", "#167067", "#235e54"] : ["#3ca076", "#659544", "#299369", "#31948b"]),
    5,
  );
  for (let k = 0; k < n; k++) {
    const a = rand() * tau,
      phase = rand() * tau;
    const length = height * (0.46 + 0.54 * rand()),
      width = (kelp ? 0.16 : 0.086) * (0.58 + rand() * 0.38);
    const angle = rand() * (kelp ? 0.346 : 0.907);
    const lean = 0.7 + rand() * 0.62;
    const points = kelp ? 16 : 8;
    patch(
      green,
      2,
      points,
      (u, v) => {
        const t = v * angle;
        const wave = sin(v * 11 + phase) * 0.143;
        const x = v * sin(t) * length + v * wave * lean + v * v * 0.14 * sin(phase);
        const w =
          width * pow(sin(PI * (v * 0.991 + 0.008)), 0.43) * (1 + 0.26 * sin(v * 34 + k)) * (1 - 0.34 * v);
        const z = (2 * u - 1) * w;
        const theta = a + wave * 3.64 + v * 1.29;
        return V(
          c.x + x * sin(a) + z * cos(theta),
          c.y + v * length * cos(t * 0.62) - abs(z) * 0.41,
          c.z + x * cos(a) - z * sin(theta),
        );
      },
      {
        uv: (u, v) => [(kelp ? 1 : 0.43) * v * v, 0],
        color: (u, v) =>
          green.color.clone().multiplyScalar((0.15 + 1.16 * v) * (0.64 + 0.58 * sin(PI * u))),
      },
    );
  }
}

const colors = [
  ["#cb232b", "#ff8661"],
  ["#e95816", "#ffb029"],
  ["#be365e", "#fc99a3"],
  ["#df4b12", "#ffa939"],
  ["#d82039", "#ff6953"],
];
const leafColors = ["#70aba5", "#bd6349", "#6c8f55", "#507b53", "#8f4451"];
const spongeColors = [
  ["#6c3c9e", "#ba83e7"],
  ["#168f89", "#5bfff6"],
  ["#e47520", "#fee878"],
  ["#ad2362", "#ff97d6"],
];
function bed(x, y, z, w, h, d, detail) {
  boulder(x, y, z, w, h, d, detail);
  for (let i = 0; i < (detail === 2 ? 5 : 3); i++) {
    const angle = rand() * tau;
    const p = V(x + w * 0.68 * sin(angle), y + h * 0.55, z + d * 0.68 * cos(angle));
    boulder(p.x, p.y, p.z, w * 0.46, h * (0.36 + rand() * 0.34), d * 0.54, 1);
    p.y += h * 0.27;
    if (detail === 2) {
      const r = rand();
      if (r < 0.33) lettuce(p, 0.22 + rand() * 0.26, choose(leafColors));
      else if (r < 0.56) sponge(p, 0.19 + rand() * 0.26, ...choose(spongeColors));
      else fronds(p, 0.32 + rand() * 0.44, 5);
    } else if (i === 0) fronds(p, 0.87, 7);
  }
}

for (const s of [-1, 1]) {
  for (let i = 0; i < 9; i++) {
    const z = -6.76 - rand() * 6.2,
      x = s * (2.28 + (-z - 5) * 0.46 + rand() * 1.22);
    const h = 0.61 + rand() * 0.679;
    bed(x, -0.53, z, 1.12, h, 0.94, 1);
    if (i < 4) fan(V(x, h - 0.68, z), 0.94 + rand() * 0.62, rand() * 2, ...choose(colors), 3);
    if (i % 3 === 0) fronds(V(x, h - 0.71, z), 1.19 + rand() * 0.43, 6, true);
  }
  for (let i = 0; i < 5; i++) {
    const z = -4.31 - rand() * 1.82,
      x = s * (3.77 + rand() * 1.26),
      h = 0.93 + rand() * 1.37;
    bed(x, -0.54, z, 0.917, h, 0.744, 1);
    fronds(V(x, 0, z), 1.3 + rand() * 1.96, 8, true);
  }
}
const clusters = [
  [-3.72, -0.34, -5.69, 1.05, 1.61, 0.78],
  [-2.82, -0.426, -5.18, 0.85, 1.057, 0.76],
  [-2.03, -0.41, -4.51, 0.81, 0.946, 0.714],
  [-1.42, -0.44, -5.636, 0.796, 0.555, 0.73],
  [-0.729, -0.48, -4.436, 0.89, 0.71, 0.76],
  [0.139, -0.49, -4.392, 0.674, 0.589, 0.79],
  [0.893, -0.48, -4.987, 0.613, 0.653, 0.69],
  [1.72, -0.49, -4.29, 0.79, 0.908, 0.67],
  [2.53, -0.366, -4.81, 0.832, 1.214, 0.701],
  [3.14, -0.39, -5.39, 0.968, 1.366, 0.72],
];
for (const cluster of clusters) bed(...cluster, 2);

fan(V(-3.15, 0.449, -5.51), 1.322, 0.12, "#db301e", "#ffa35b", 5);
fan(V(-2.066, 0.332, -4.196), 0.711, 0.43, "#fb641e", "#ffc548", 4);
fan(V(-1.23, 0.04, -5.48), 0.597, 0.33, "#d62040", "#fe5979", 3);
fan(V(0.72, 0.127, -4.733), 0.479, -0.23, "#cb3155", "#ff91ac", 3);
fan(V(2.368, 0.52, -4.81), 0.999, -0.13, "#ed3619", "#ff994b", 5);
fan(V(3.38, 0.942, -5.85), 0.95, -0.8, "#e46a13", "#ffd854", 4);
for (const [x, y, z, scale] of [
  [-2.38, 0.492, -4.13, 0.46],
  [-0.512, 0.092, -4.13, 0.305],
  [1.77, 0.333, -4.243, 0.421],
  [2.747, 0.612, -4.27, 0.597],
]) {
  sponge(V(x, y, z), scale, "#2775a2", "#5aeff7");
}
for (let i = 0; i < 23; i++) {
  const x = -3.9 + i * 0.343;
  fronds(V(x, 0.033 + 0.065 * x * x, -4.41 - 0.16 * rand()), 0.345 + rand() * 0.44, 5);
}
for (let i = 0; i < 48; i++) {
  const x = rand() * 26 - 13,
    z = -19 - rand() * 16,
    h = 0.37 + rand() * 1.82;
  boulder(x, -2.16, z, 1.5 + rand() * 2.11, h, 2.48, 1);
}
// Feather kelp curves toward the light. The pinnules meet the animated
// stem at matching weight, so they stay attached in the current.
function feather(x, y, z, h, a) {
  const leaf = material(choose(["#508352", "#367454", "#206f5c", "#299379"]), 5);
  const stem = tint(leaf, 1.42);
  const spine = (t) =>
    V(
      x + 0.167 * sin(7 * t + a) * t + 0.064 * sin(t * 16) * t,
      y + h * t,
      z + 0.163 * t * sin(t * 6.2 + a),
    );
  tube(samples(15, spine), (t) => 0.019 * (1.01 - t), stem, 5, { uv: (u, v) => [v * v, 0] });
  for (let i = 3; i < 15; i++) {
    const at = i / 15,
      root = spine(at),
      s = i % 2 ? 1 : -1;
    const span = (0.176 + 0.329 * sin(at * PI)) * (0.6 + 0.5 * rand());
    const bend = a + 0.721 * rand();
    patch(
      leaf,
      2,
      7,
      (u, v) => {
        const w =
          pow(Math.max(0, sin(v * PI)), 0.59) * (0.076 + 0.017 * sin(22 * v + bend)) * (u - 0.5) * 2;
        return root
          .clone()
          .add(
            V(
              s * v * span * cos(bend) + 0.054 * sin(v * PI),
              span * v * (0.769 + 0.19 * cos(v * 5 + bend)) + w * 0.55,
              s * v * span * sin(bend) + w,
            ),
          );
      },
      {
        uv: (u, v) => [at * at + 0.12 * v, 0],
        color: (u, v) => leaf.color.clone().multiplyScalar(0.63 + 0.41 * v + 0.183 * sin(u * PI)),
      },
    );
  }
}
for (const s of [-1, 1]) {
  for (let i = 0; i < 6; i++)
    feather(
      s * (3.676 + rand() * 0.78),
      0.455,
      -4.7 - rand() * 1.11,
      1.13 + rand() * (i === 0 ? 1.43 : 0.754),
      0.69 * rand(),
    );
  for (let i = 0; i < 6; i++)
    feather(s * (1.66 + rand() * 0.87), 0.02, -5.5 - rand() * 2.33, 0.67 + rand() * 0.61, rand() * 1.44);
}
// Rounded coral colonies in the gaps between the sea fans.
for (let k = 0; k < 19; k++) {
  const x = -3.5 + k * 0.39,
    z = -4.23 - 0.37 * rand();
  const y = 0.19 + 0.052 * x * x - 0.19 * rand();
  const shell = material(choose(["#da7144", "#e59c41", "#70528b", "#df8762", "#568958"]), 6);
  for (let j = 0; j < 9; j++) {
    const r = 0.069 + 0.063 * rand(),
      f = rand() * tau;
    ellipsoid(
      [x + 0.205 * sin(f), y + 0.123 * rand(), z + 0.175 * cos(f)],
      [r * 1.27, r * 0.84, r],
      shell,
      9,
      5,
      { uv: (u, v) => [v * 0.07, 0] },
    );
  }
}
saveReef();
