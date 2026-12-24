import {
  V,
  PI,
  tau,
  sin,
  cos,
  abs,
  pow,
  clamp,
  lerp,
  rnd,
  tint,
  mat,
  place,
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

const poster = mat("#fffaf0", 0.72, 0, 7);
function print(x, y, artwork, w) {
  place([x, y, 0.095], [0, 0, 0], () => {
    const h = w * 1.5;
    box([0, 0, -0.024], [w + 0.163, h + 0.163, 0.11], ebony, 0.025);
    const shape = outline(w, h, 0.012, 4);
    molding(
      [0, 0, 0],
      shape,
      [
        [0, 0.042],
        [0.008, 0.056],
        [0.016, 0.056],
        [0.027, 0.041],
      ],
      brass,
    );
    molding(
      [0, 0, 0],
      shape,
      [
        [0.024, 0.04],
        [0.043, 0.046],
        [0.062, 0.038],
        [0.067, 0.006],
      ],
      rosewood,
    );
    patch(poster, 1, 1, (u, v) => V(w * (u - 0.5), h * (v - 0.5), 0.044), {
      uv: (u, v) => [u * 0.499 + 0.0005 + artwork * 0.5, 0.998 - v * 0.747],
      density: 1,
    });
    // Picture light with a narrow hood.
    const ly = h * 0.5 + 0.138;
    box([0, ly, 0.118], [0.51, 0.067, 0.103], brass, 0.022);
    box([0, ly - 0.036, 0.119], [0.466, 0.019, 0.076], amber, 0.009);
    for (const x of [-0.16, 0.16]) rod([x, ly, -0.014], [x, ly, 0.095], 0.014, patina);
    lamp([-0.208, ly - 0.088, 0.15], [0.206, 0.149, 0.089], 0.045, [0.208, ly - 0.088, 0.15], 0.42);
  });
}
function potPlant(x, z, h) {
  place([x, 0, z], [0, 0, 0], () => {
    const clay = mat("#184645", 0.25, 0.14);
    lathe(
      [0, 0, 0],
      [
        [0.2, 0],
        [0.232, 0.013],
        [0.232, 0.033],
        [0.196, 0.059],
        [0.203, 0.091],
        [0.268, 0.455],
        [0.274, 0.51],
        [0.302, 0.54],
        [0.302, 0.574],
        [0.264, 0.588],
        [0.254, 0.569],
        [0.254, 0.5],
      ],
      clay,
      52,
    );
    torus([0, 0.545, 0], 0.296, 0.012, brass, 48);
    torus([0, 0.075, 0], 0.203, 0.014, brass, 48);
    cylinder([0, 0.513, 0], 0.269, 0.044, ebony, 36);
    for (let i = 0; i < 18; i++) {
      const a = tau * (i * 0.618);
      const reach = 0.34 + rnd() * 0.41,
        top = h * (0.411 + 0.589 * (1 - i / 18)) * (1 - 0.128 * rnd());
      const start = V(0.053 * sin(a), 0.538, 0.06 * cos(a));
      const blade = tint(mat("#588442", 0.42, 0, 12, 0, 0.71), 0.68 + 0.75 * rnd());
      const width = 0.065 + 0.086 * rnd();
      const shape = (u, v) => {
        const theta = v * v;
        const arc = reach * (0.344 * v + 0.656 * theta);
        const f = clamp((v - 0.19) / 0.81, 0.001, 0.999);
        const wf = width * pow(sin(f * PI), 0.676) * (1 + 0.041 * sin(f * 37 + i));
        const x = (2 * u - 1) * wf;
        const y =
          top * (1.54 * v - 0.63 * theta) -
          0.249 * theta * theta +
          wf * (0.79 - 0.66 * abs(2 * u - 1) + 0.073 * sin(v * 32) * sin(u * 5));
        return start
          .clone()
          .add(V(sin(a) * arc + x * cos(a + 0.48 * v), y, cos(a) * arc - x * sin(a + 0.48 * v)));
      };
      patch(blade, 6, 23, (u, v) => shape(u, v * 0.81 + 0.19), {
        density: 0.54,
        uv: (u, v) => [u, v],
        color: (u, v) => blade.color.clone().multiplyScalar(0.84 + 0.4 * v + 0.22 * abs(2 * u - 1)),
      });
      tube(
        samples(18, (v) => shape(0.5, v)),
        (v) => 0.009 * (1.1 - v),
        tint({ ...blade, pattern: 0 }, 1.62),
        5,
        { density: 0.22 },
      );
    }
  });
}

function serviceBell() {
  const bell = mat("#ffd17e", 0.195, 0.86, 5);
  cylinder([0, 0.023, 0], 0.162, 0.046, ebony, 48, 0.018);
  cylinder([0, 0.052, 0], 0.144, 0.026, brass, 48, 0.011);
  cylinder([0, 0.073, 0], 0.121, 0.032, black, 44, 0.009);
  lathe(
    [0, 0, 0],
    [
      [0.143, 0.082],
      [0.146, 0.093],
      [0.133, 0.105],
      [0.121, 0.128],
      [0.113, 0.149],
      [0.091, 0.173],
      [0.069, 0.188],
      [0.037, 0.2],
      [0.009, 0.202],
    ],
    bell,
    60,
  );
  cylinder([0, 0.216, 0], 0.014, 0.054, patina, 18, 0.005);
  cylinder([0, 0.243, 0], 0.04, 0.016, gold, 28, 0.007);
  place([0, 0.059, 0.248], [-0.32, 0, 0], () => {
    box([0, 0, 0], [0.392, 0.094, 0.022], brass, 0.011);
    patch(poster, 1, 1, (u, v) => V((u - 0.5) * 0.39, (v - 0.5) * 0.072, 0.013), {
      uv: (u, v) => [u, 0.249 - 0.123 * v],
    });
  });
}
const colors = [marine, cream, copper, petrol, teal, rosewood, sand, ochre];
function book(w, h, d, m) {
  box([0, 0, 0], [w, h, d], m, 0.006);
  box([w * 0.019, 0.001, 0], [w * 0.971, h - 0.017, d - 0.021], cream, 0.003);
  for (const s of [-1, 1]) box([-w * 0.49, 0, s * d * 0.321], [0.009, h + 0.002, 0.008], gold, 0.002);
}
function ledger() {
  box([0, 0, 0], [0.537, 0.034, 0.382], marine, 0.016);
  for (const s of [-1, 1]) {
    box([s * 0.127, 0.022, 0], [0.244, 0.026, 0.356], cream, 0.007);
    for (let j = 0; j < 12; j++) {
      const width = j % 5 ? 0.173 : 0.119;
      box([s * 0.127, 0.036, 0.021 * j - 0.12], [width, 0.001, 0.0025], tint(walnut, 0.71), 0, {
        faces: [4],
        density: 0.1,
      });
    }
    box([s * 0.131, 0.036, -0.128], [0.128, 0.001, 0.005], patina, 0, { faces: [4], density: 0.2 });
  }
  const p = V(-0.053, 0.052, 0.162),
    q = V(0.131, 0.052, 0.134);
  rod(p, q, 0.011, black);
  rod(p.clone().lerp(q, 0.76), p.clone().lerp(q, 0.964), 0.012, gold);
  rod(p.clone().add(V(-0.012, 0, 0.002)), p, 0.006, gold);
}
function bankLamp() {
  lathe(
    [0, 0, 0],
    [
      [0, 0],
      [0.163, 0],
      [0.164, 0.024],
      [0.14, 0.031],
      [0.116, 0.061],
      [0.064, 0.073],
      [0.033, 0.133],
      [0.026, 0.453],
    ],
    brass,
    40,
  );
  rod([-0.201, 0.471, 0], [0.201, 0.471, 0], 0.022, patina);
  const shape = (u, v, w) => {
    const a = (v - 0.5) * 1.26 * PI;
    return V(0.435 * (u - 0.5), 0.474 + 0.149 * cos(a) - w * cos(a), 0.127 + 0.147 * sin(a) - w * sin(a));
  };
  const glass = mat("#175436", 0.122, 0.05, 0, 0.34);
  patch(glass, 10, 32, (u, v) => shape(u, v, 0), {
    noShadow: false,
    color: (u, v) =>
      glass.color
        .clone()
        .multiplyScalar((0.6 + 0.4 * pow(sin(u * PI), 0.4)) * (0.57 + 0.72 * pow(sin(v * PI), 2))),
  });
  for (const j of [0, 1])
    tube(
      samples(6, (u) => shape(u, j, 0.003)),
      0.004,
      brass,
      7,
    );
  // Dangling pull chain, ending in a brass drop.
  rod([0.174, 0.463, 0.175], [0.174, 0.221, 0.175], 0.002, brass, 6);
  for (let i = 0; i < 15; i++) ball([0.174, 0.224 + i * 0.013, 0.175], 0.004, gold, 6);
  ellipsoid([0.174, 0.216, 0.175], [0.009, 0.021, 0.009], brass, 10, 8);
  patch(shade, 1, 22, (u, v) => shape(u, v, 0.007), { flip: true });
  for (const s of [-1, 1]) {
    rod([0.201 * s, 0.47, 0], [0.218 * s, 0.476, 0.143], 0.013, brass);
    ball([0.229 * s, 0.47, 0.135], 0.021, brass, 12);
    patch(
      mat("#184b35", 0.29),
      1,
      22,
      (u, v) => {
        const p = shape(0.5 + 0.5 * s, v, 0);
        return V(p.x, lerp(0.473, p.y, u), lerp(0.127, p.z, u));
      },
      { flip: s < 0 },
    );
    tube(
      samples(22, (v) => shape(0.5 + 0.5 * s, v, 0)),
      0.007,
      brass,
      5,
    );
  }
  lamp([-0.11, 0.39, 0.135], [0.757, 0.481, 0.185], 0.065, [0.11, 0.39, 0.135], 0.22);
}

function writingDesk() {
  place([3.9, 0, 1.33], [0, -PI / 2, 0], () => {
    for (const s of [-1, 1]) {
      const x = s * 1.037;
      box([x, 0.457, 0.415], [0.526, 0.694, 0.678], rosewood, 0.044);
      for (let j = 0; j < 3; j++) {
        const y = 0.264 + j * 0.203;
        box([x, y, 0.759], [0.457, 0.185, 0.067], teak, 0.023);
        rod([x - 0.083, y, 0.815], [x + 0.083, y, 0.815], 0.012, brass, 10);
        for (const k of [-1, 1]) rod([x + k * 0.065, y, 0.776], [x + k * 0.065, y, 0.816], 0.011, brass, 8);
      }
      for (const k of [-1, 1]) cylinder([x + k * 0.19, 0.091, 0.676], 0.046, 0.166, brass, 12, 0.008);
      box([x, 1.898, 0.202], [0.67, 2.05, 0.338], rosewood, 0.047);
      box([x, 1.914, 0.384], [0.569, 1.872, 0.04], walnutV, 0.006);
      for (let j = 0; j < 5; j++) {
        const y = 1.031 + 0.435 * j;
        box([x, y, 0.426], [0.639, 0.052, 0.363], teak, 0.012);
        box([x, y, 0.611], [0.64, 0.016, 0.007], brass, 0.002);
        if (j !== 4 && (j + s === 1 || j === 3)) {
          let f = 0;
          while (f < 0.438) {
            const width = 0.039 + 0.042 * rnd(),
              h = 0.21 + rnd() * 0.16;
            const m = colors[Math.floor(rnd() * colors.length)];
            box([x + f - 0.23, y + 0.026 + h / 2, 0.496], [width - 0.004, h, 0.185], m, 0.005, {
              density: 0.54,
            });
            for (let a of [-1, 1])
              box(
                [x + f - 0.23, y + 0.026 + h / 2 + h * 0.32 * a, 0.59],
                [width - 0.004, 0.006, 0.008],
                gold,
                0.001,
              );
            f += width;
          }
        } else if (j === 1) {
          lathe(
            [x, y + 0.026, 0.512],
            [
              [0.032, 0],
              [0.047, 0.012],
              [0.092, 0.114],
              [0.076, 0.176],
              [0.027, 0.209],
              [0.021, 0.258],
              [0.032, 0.281],
            ],
            s > 0 ? teal : porcelain,
            22,
          );
          torus([x, y + 0.306, 0.512], 0.032, 0.004, brass, 24, 5);
        } else if (j < 4) {
          for (let k = 0; k < 3; k++)
            place([x, y + 0.061 + k * 0.065, 0.51], [0, 0.05 * k, 0], () =>
              book(0.26, 0.064, 0.171, colors[(k + j + 1) % 8]),
            );
        }
      }
      box([x, 2.948, 0.339], [0.74, 0.084, 0.57], walnut, 0.026);
      for (const k of [-1, 1])
        rod([x + 0.305 * k, 0.897, 0.595], [x + 0.305 * k, 2.95, 0.595], 0.014, brass, 10);
    }
    box([0, 0.824, 0.469], [2.761, 0.104, 0.899], teak, 0.044);
    box([0, 0.801, 0.922], [2.66, 0.028, 0.012], brass, 0.004);
    box([0, 0.882, 0.537], [1.356, 0.016, 0.696], petrol, 0.007);
    print(0, 1.962, 0, 0.978);
    place([0.345, 0.89, 0.547], [0, -0.055, 0], serviceBell);
    place([-0.233, 0.912, 0.606], [0, -0.206, 0], ledger);
    place([-0.479, 0.89, 0.316], [0, -0.051, 0], bankLamp);
    // Round upholstered stool.
    for (const s of [-1, 1])
      for (const k of [-1, 1]) {
        rod(
          [-0.194 + s * 0.198, 0.011, 1.168 + k * 0.198],
          [-0.194 + s * 0.143, 0.503, 1.168 + k * 0.143],
          0.025,
          brass,
        );
      }
    cylinder([-0.194, 0.461, 1.168], 0.285, 0.067, rosewood, 44, 0.023);
    cylinder([-0.194, 0.541, 1.168], 0.316, 0.154, teal, 54, 0.064);
    torus([-0.194, 0.56, 1.168], 0.312, 0.007, cord, 52);
  });
}

function luggage() {
  place([-2.51, 0, 4.15], [0, PI, 0], () => {
    print(0, 1.92, 1, 1.002);
    place([0, 0, 0.5], [0, 0, 0], () => {
      for (const i of [-1, 1]) {
        const x = i * 0.596;
        for (const b of [-1, 1])
          rod([x, 0.019, b * 0.291], [x, 0.497, -b * 0.291], 0.036, walnut, 14, 0.003);
        ball([x + i * 0.036, 0.26, 0], 0.053, brass);
        rod([-0.59, 0.107, i * 0.178], [0.59, 0.107, i * 0.178], 0.026, patina);
      }
      box([0, 0.514, 0], [1.497, 0.091, 0.753], rosewood, 0.041);
      for (let j = 0; j < 2; j++) {
        const w = j ? 0.882 : 1.255,
          h = j ? 0.245 : 0.333,
          d = j ? 0.525 : 0.66;
        place([j ? 0.095 : 0, j ? 1.024 : 0.732, 0], [0, j ? 0.148 : -0.048, 0], () => {
          box([0, 0, 0], [w, h, d], j ? marine : mat("#9c4722", 0.49, 0, 3), 0.066);
          box([0, 0.059, 0], [w + 0.008, 0.015, d + 0.008], ebony, 0.007);
          for (const s of [-1, 1]) {
            const x = s * (0.278 * w);
            box([x, 0, 0], [0.064, h + 0.012, d + 0.012], chocolate, 0.018);
            box([x, 0.04, d / 2 + 0.012], [0.078, 0.089, 0.022], brass, 0.009);
            box([x, 0.04, d / 2 + 0.024], [0.049, 0.048, 0.012], ebony, 0.005);
            for (const k of [-1, 1]) {
              box(
                [s * (w / 2 - 0.061), k * (h / 2 - 0.036), d / 2 - 0.027],
                [0.109, 0.069, 0.064],
                patina,
                0.022,
              );
            }
          }
          tube(
            samples(16, (t) => V(lerp(-0.135, 0.135, t), -0.036, d / 2 + 0.064 * pow(sin(t * PI), 0.44))),
            0.023,
            ebony,
            8,
          );
        });
      }
    });
  });
}

function bar() {
  place([2.55, 0, 4.15], [0, PI, 0], () => {
    box([0, 0.571, 0.403], [1.94, 0.942, 0.655], rosewood, 0.049);
    for (const s of [-1, 1]) {
      const x = s * 0.477;
      box([x, 0.543, 0.743], [0.898, 0.801, 0.087], walnut, 0.024);
      for (let j = -7; j <= 7; j++)
        box([x + j * 0.055, 0.546, 0.795], [0.044, 0.723, 0.039], teak, 0.013, { density: 0.42 });
      rod([s * 0.099, 0.406, 0.847], [s * 0.099, 0.71, 0.847], 0.016, brass, 10, 0.004);
      for (const k of [-1, 1])
        cylinder([s * 0.833, 0.083, 0.42 + k * 0.25], 0.081, 0.138, brass, 14, 0.012);
    }
    box([0, 1.034, 0.463], [2.04, 0.069, 0.856], marble, 0.031);
    box([0, 0.989, 0.465], [2.021, 0.022, 0.849], brass, 0.008);
    const bottles = [mat("#144538", 0.17, 0.31), mat("#5c2a10", 0.18, 0.29), mat("#08717b", 0.19, 0.34)];
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * 0.172 - 0.539,
        y = 1.072,
        z = 0.459 + (i % 2) * 0.142;
      const h = 0.237 + 0.055 * i;
      lathe(
        [x, y, z],
        [
          [0.058, 0],
          [0.078, 0.012],
          [0.076, h * 0.68],
          [0.067, h * 0.77],
          [0.026, h],
          [0.026, h + 0.087],
          [0.03, h + 0.089],
          [0.03, h + 0.121],
          [0.003, h + 0.126],
        ],
        bottles[i],
        28,
      );
      cylinder([x, y + h + 0.122, z], 0.036, 0.039, brass, 19, 0.004);
      cylinder([x, y + h * 0.38, z], 0.079, 0.089, cream, 26);
      torus([x, y + h * 0.38 + 0.047, z], 0.077, 0.003, brass, 26, 5);
      torus([x, y + h * 0.38 - 0.046, z], 0.077, 0.003, brass, 26, 5);
      ball([x, y + h * 0.38, z + 0.079], 0.025, copper, 12);
    }
    for (let i = 0; i < 2; i++) {
      const c = [0.299 + 0.193 * i, 1.069, 0.643 - 0.076 * i];
      lathe(
        c,
        [
          [0.001, 0],
          [0.072, 0],
          [0.074, 0.01],
          [0.043, 0.021],
          [0.013, 0.031],
          [0.011, 0.116],
          [0.018, 0.14],
          [0.068, 0.17],
          [0.081, 0.226],
          [0.069, 0.277],
          [0.063, 0.277],
          [0.061, 0.265],
          [0.071, 0.23],
          [0.063, 0.183],
          [0.001, 0.156],
        ],
        chrome,
        25,
      );
      torus([c[0], c[1] + 0.278, c[2]], 0.067, 0.004, brass, 24, 6);
    }
    // A convex bezel around a real-time circular mirror.
    place([0, 2.073, 0.092], [PI / 2, 0, 0], () => {
      cylinder([0, 0, 0], 0.804, 0.116, rosewood, 70, 0.033);
      torus([0, 0.047, 0], 0.764, 0.044, brass, 68, 10);
      torus([0, 0.069, 0], 0.696, 0.017, gold, 66);
      for (let i = 0; i < 32; i++)
        ball([0.746 * sin((PI * i) / 16), 0.086, 0.746 * cos((PI * i) / 16)], 0.011, gold, 8);
    });
    box([0, 2.989, 0.166], [1.61, 0.072, 0.349], rosewood, 0.021);
    box([0, 2.945, 0.239], [1.43, 0.019, 0.094], amber, 0.006);
    lamp([-0.7, 2.886, 0.24], [0.161, 0.092, 0.064], 0.052, [0.7, 2.886, 0.24], 0.43);
  });
}
writingDesk();
luggage();
bar();
potPlant(3.29, -0.614, 2.48);
potPlant(-3.402, 2.595, 2.14);
