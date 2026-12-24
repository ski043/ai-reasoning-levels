import {
  V,
  PI,
  tau,
  sin,
  cos,
  abs,
  pow,
  sign,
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
  marble,
} from "./materials.mjs";

const front = -3.15,
  back = 4.15,
  W = 3.9,
  H = 3.76;

// The seal, gilded retaining bands, countersunk bolts and continuous
// illuminated reveal follow one curve around the pressure glass.
function observationWindow() {
  place([0, 1.865, front], [0, 0, 0], () => {
    const edge = outline(6.56, 2.83, 1.17, 40);
    const layer = (m, points, opt) => molding([0, 0, 0], edge, points, m, opt);
    layer(black, [
      [0.022, -0.24],
      [0, -0.19],
      [0, -0.125],
      [0.008, -0.108],
      [0.037, -0.1],
    ]);
    layer(brass, [
      [0.005, -0.125],
      [0.006, -0.098],
      [0.012, -0.078],
      [0.025, -0.068],
      [0.045, -0.062],
    ]);
    layer(ink, [
      [0.037, -0.063],
      [0.045, -0.046],
      [0.058, -0.037],
      [0.087, -0.022],
      [0.11, -0.019],
    ]);
    layer(gold, [
      [0.076, -0.03],
      [0.08, -0.015],
      [0.087, -0.009],
      [0.094, -0.009],
      [0.102, -0.02],
    ]);
    layer(patina, [
      [0.1, -0.022],
      [0.145, 0.012],
      [0.175, 0.021],
      [0.2, 0.022],
    ]);
    layer(brass, [
      [0.162, 0.017],
      [0.174, 0.033],
      [0.19, 0.044],
      [0.21, 0.044],
      [0.224, 0.029],
      [0.24, 0.011],
    ]);
    layer(rosewood, [
      [0.219, 0.03],
      [0.238, 0.044],
      [0.258, 0.048],
      [0.284, 0.019],
      [0.29, -0.04],
      [0.29, -0.057],
    ]);
    layer(amber, [
      [0.289, -0.034],
      [0.292, -0.021],
      [0.316, -0.021],
      [0.32, -0.043],
    ]);
    layer(teak, [
      [0.311, -0.055],
      [0.32, -0.006],
      [0.335, 0.017],
      [0.36, 0.033],
      [0.39, 0.04],
      [0.41, 0.038],
    ]);
    layer(gold, [
      [0.38, 0.039],
      [0.386, 0.045],
      [0.396, 0.045],
      [0.4, 0.037],
    ]);
    layer(walnut, [
      [0.4, 0.038],
      [0.423, 0.035],
      [0.439, 0.032],
    ]);
    // Fill the four corners and the space around the outline to the bulkhead.
    patch(
      walnutV,
      edge.length - 1,
      1,
      (u, v, i) => {
        const { x, y, nx, ny, sx, sy } = edge[i];
        return v ? V(sx * W, sy * 1.91, 0.031) : V(x + nx * 0.438, y + ny * 0.438, 0.031);
      },
      { loopU: true, normal: () => V(0, 0, 1), density: 0.7 },
    );
    let arc = 0;
    const lengths = edge.map((e, i) => {
      if (i)
        arc += Math.hypot(
          e.x + 0.134 * e.nx - edge[i - 1].x - 0.134 * edge[i - 1].nx,
          e.y + 0.134 * e.ny - edge[i - 1].y - 0.134 * edge[i - 1].ny,
        );
      return arc;
    });
    for (let n = 0; n < 58; n++) {
      const at = (arc * (n + 0.5)) / 58,
        i = lengths.findIndex((x) => x >= at),
        a = edge[i - 1],
        b = edge[i],
        t = (at - lengths[i - 1]) / (lengths[i] - lengths[i - 1]);
      const x = lerp(a.x + 0.134 * a.nx, b.x + 0.134 * b.nx, t),
        y = lerp(a.y + 0.134 * a.ny, b.y + 0.134 * b.ny, t);
      ellipsoid([x, y, 0.012], [0.012, 0.012, 0.008], gold, 10, 6, { density: 0.24 });
    }
  });
  for (const sx of [-1, 1]) {
    // Recessed, vertically reeded corner pilasters.
    place([sx * 3.715, 0, -2.97], [0, -sx * PI * 0.25, 0], () => {
      box([0, 1.87, -0.045], [0.61, 3.74, 0.115], rosewood, 0.025);
      for (let i = -5; i <= 5; i++) {
        box([i * 0.049, 1.89, 0.014], [0.035, 3.42, 0.052], tint(walnutV, 1 + 0.19 * sin(i * 4)), 0.012, {
          density: 0.32,
        });
      }
      for (const x of [-0.293, 0.293]) rod([x, 0.14, 0.02], [x, 3.58, 0.02], 0.019, brass, 10);
      for (const y of [0.16, 3.56]) box([0, y, 0.02], [0.61, 0.06, 0.068], brass, 0.008);
    });
  }
}

function deck() {
  box([0, -0.08, 0.5], [7.82, 0.14, 7.34], chocolate, 0, { faces: [4], density: 0.28 });
  const oakFloor = mat("#a5623b", 0.32, 0, 2);
  for (let i = 0; i < 40; i++) {
    const x = -W + 0.0975 + i * 0.195;
    let z = front;
    for (let k = 0; z < back - 0.0001; k++) {
      const end = Math.min(back, z + (k === 0 ? 0.63 + ((i * 1.247) % 2.2) : 2.35 + rnd() * 0.61));
      box(
        [x, -0.023, (z + end) / 2],
        [0.193, 0.046, end - z - 0.002],
        tint(oakFloor, 0.66 + rnd() * 0.52),
        0.002,
        { faces: [4], density: 1.38, uv: (u, v, i, j, p) => [p.x + x, p.z + z] },
      );
      z = end;
    }
  }
  // Brass perimeter inlays, like the margins on a ship's deck.
  for (let i = 0; i < 2; i++) {
    const path = outline(7.31 - i * 0.116, 6.79 - i * 0.116, 0.74 - i * 0.058, 18);
    tube(
      path.map((p) => V(p.x, 0.002, p.y + 0.5)),
      i ? 0.004 : 0.008,
      brass,
      6,
      { closed: true, axis: V(0, 1, 0), density: 0.21 },
    );
  }
  for (const side of [-1, 1]) {
    place([side * W, 0, 0.5], [0, (-side * PI) / 2, 0], () => {
      box([0, 1.88, -0.09], [7.35, 3.76, 0.16], ebony, 0, { faces: [0], density: 0.6 });
      for (let i = 0; i < 10; i++) {
        const x = -3.285 + i * 0.73;
        box([x, 1.66, 0.015], [0.721, 3.17, 0.05], tint(walnutV, 0.91 + 0.08 * cos(i * 13)), 0.009, {
          faces: [0],
          density: 1,
        });
        if (i) box([x - 0.365, 1.73, 0.035], [0.005, 3.09, 0.012], brass, 0, { faces: [0] });
      }
      box([0, 0.089, 0.059], [7.3, 0.178, 0.14], rosewood, 0.017);
      rod([-3.65, 0.171, 0.123], [3.65, 0.171, 0.123], 0.012, brass);
      // An arched transition between wall and ceiling.
      const curve = (t, d) =>
        V(0, H - 0.68 + (0.64 + d) * sin((t * PI) / 2), 0.68 - (0.64 + d) * cos((t * PI) / 2));
      patch(rosewood, 1, 24, (u, v) => curve(v, 0.002).add(V(7.3 * (u - 0.5), 0, 0)));
      for (let j = 0; j <= 12; j++) {
        const p = curve(j / 12, -0.006);
        rod([3.65, p.y, p.z], [-3.65, p.y, p.z], 0.009, j === 0 || j === 12 ? brass : walnut, 8, 0, {
          density: 0.26,
        });
      }
      box([0, 3.065, 0.11], [7.32, 0.102, 0.155], rosewood, 0.028);
      box([0, 3.088, 0.188], [7.31, 0.022, 0.014], gold, 0.004);
      box([0, 3.116, 0.142], [7.31, 0.017, 0.058], amber, 0.005);
      lamp([-3.13, 3.16, 0.124], [0.145, 0.071, 0.026], 0.04, [3.2, 3.16, 0.124], 0.79);
      for (let j = -2; j <= 2; j++) {
        const x = j * 1.38;
        const path = samples(26, (t) => curve(t, -0.032).add(V(x, 0, 0)));
        tube(path, 0.041, walnut, 10);
        tube(
          path.map((p) => p.add(V(0.045, 0, 0))),
          0.009,
          brass,
          7,
        );
      }
    });
  }
  // Shadow gap and a long elliptical coffering over the cabin.
  box([0, H - 0.01, 0.5], [7.89, 0.06, 7.36], rosewood, 0, { faces: [5], density: 0.58 });
  for (let i = -8; i <= 8; i++)
    box([i * 0.38, H - 0.046, 0.5], [0.372, 0.042, 7.32], tint(walnutV, 0.82 + rnd() * 0.25), 0.008, {
      faces: [5],
      density: 0.74,
    });
  place([0, H - 0.072, 0.44], [PI / 2, 0, 0], () => {
    const shape = outline(4.6, 5.38, 2.23, 32);
    molding(
      [0, 0, 0],
      shape,
      [
        [-0.12, 0],
        [-0.11, 0.042],
        [-0.052, 0.074],
        [0, 0.078],
        [0.032, 0.064],
        [0.06, 0.018],
        [0.066, -0.01],
      ],
      rosewood,
    );
    molding(
      [0, 0, 0],
      shape,
      [
        [-0.014, 0.078],
        [-0.006, 0.085],
        [0.014, 0.085],
        [0.02, 0.07],
      ],
      brass,
    );
    molding(
      [0, 0, 0],
      shape,
      [
        [-0.135, -0.009],
        [-0.134, 0.034],
        [-0.114, 0.046],
        [-0.094, 0.04],
      ],
      shade,
    );
    const small = outline(4.12, 4.9, 2, 32);
    molding(
      [0, 0, 0],
      small,
      [
        [-0.015, -0.02],
        [-0.012, 0.01],
        [0.008, 0.01],
        [0.017, -0.008],
      ],
      brass,
    );
  });
  const c = [0, H - 0.1, 0.44];
  cylinder(c, 1.03, 0.11, rosewood, 84, 0.025);
  torus([0, H - 0.154, 0.44], 0.978, 0.023, brass, 80);
  cylinder([0, H - 0.157, 0.44], 0.884, 0.05, cream, 72, 0.015);
  torus([0, H - 0.186, 0.44], 0.79, 0.014, gold, 72);
  for (let i = 0; i < 48; i++) {
    const t = (tau * i) / 48;
    rod(
      [sin(t) * 0.401, H - 0.185, 0.44 + cos(t) * 0.401],
      [sin(t) * 0.746, H - 0.185, 0.44 + cos(t) * 0.746],
      0.006,
      brass,
      6,
      0,
      { density: 0.16 },
    );
  }
  cylinder([0, H - 0.207, 0.44], 0.428, 0.13, brass, 64, 0.036);
  ellipsoid([0, H - 0.243, 0.44], [0.374, 0.118, 0.374], shade, 56, 16);
  torus([0, H - 0.334, 0.44], 0.228, 0.009, brass);
  ball([0, H - 0.36, 0.44], 0.044, brass);
  lamp([0, 3.31, 0.44], [1.46, 0.94, 0.56], 0.28, [0, 3.31, 0.44], 0.024);
}

function rearWall() {
  place([0, 0, back], [0, PI, 0], () => {
    box([0, 1.87, -0.09], [7.8, 3.82, 0.18], walnutV, 0, { faces: [0] });
    for (let i = -8; i <= 8; i++) {
      const x = i * 0.45;
      box([x, 1.62, 0], [0.435, 3.24, 0.054], tint(teak, 0.74 + 0.16 * rnd()), 0.012, {
        faces: [0, 2, 3],
        density: 0.76,
      });
    }
    for (const y of [0.14, 3.18]) {
      box([0, y, 0.065], [7.8, 0.15, 0.142], rosewood, 0.022);
      box([0, y, 0.14], [7.8, 0.023, 0.012], brass, 0.004);
    }
    // Curved pressure door, with a brass porthole and wheel.
    const edge = outline(1.45, 2.66, 0.48, 18);
    place([0.03, 1.396, 0.128], [0, 0, 0], () => {
      molding(
        [0, 0, 0],
        edge,
        [
          [-0.12, 0.04],
          [-0.1, 0.07],
          [-0.04, 0.104],
          [0, 0.102],
          [0.06, 0.044],
          [0.12, -0.01],
        ],
        brass,
      );
      molding(
        [0, 0, 0],
        edge,
        [
          [-0.12, 0.032],
          [-0.09, 0.072],
          [-0.06, 0.085],
          [-0.043, 0.087],
        ],
        black,
      );
      patch(
        ink,
        edge.length - 1,
        1,
        (u, v, i) => V((edge[i].x - 0.105 * edge[i].nx) * v, (edge[i].y - 0.105 * edge[i].ny) * v, 0.053),
        { loopU: true, normal: () => V(0, 0, 1) },
      );
      molding(
        [0, 0, 0],
        edge,
        [
          [-0.205, 0.045],
          [-0.195, 0.068],
          [-0.179, 0.068],
          [-0.17, 0.045],
        ],
        brass,
      );
      place([0, 0.38, 0.078], [PI / 2, 0, 0], () => {
        cylinder([0, 0, 0], 0.34, 0.075, brass, 64, 0.018);
        cylinder([0, 0.044, 0], 0.281, 0.026, mat("#4ba7be", 0.1, 0.2, 0, 0.68), 64);
        torus([0, 0.07, 0], 0.29, 0.018, gold, 64);
        for (let i = 0; i < 12; i++)
          ball([sin((i * PI) / 6) * 0.318, 0.046, cos((i * PI) / 6) * 0.318], 0.013, patina, 8);
        torus([0, 0.2, 0.83], 0.212, 0.022, brass);
        for (let i = 0; i < 6; i++)
          rod(
            [0, 0.2, 0.83],
            [0.21 * sin((i * PI) / 3), 0.2, 0.83 + 0.21 * cos((i * PI) / 3)],
            0.014,
            gold,
          );
        cylinder([0, 0.12, 0.83], 0.064, 0.22, patina, 28, 0.008);
        cylinder([0, 0.233, 0.83], 0.043, 0.014, brass, 24, 0.005);
      });
    });
    for (const x of [-1.17, 1.17]) {
      box([x, 1.9, 0.085], [0.146, 1.04, 0.15], rosewood, 0.032);
      for (const y of [1.51, 2.29]) cylinder([x, y, 0.193], 0.094, 0.084, brass, 32, 0.014);
      cylinder([x, 1.9, 0.193], 0.078, 0.72, shade, 32);
      for (const s of [-1, 1])
        rod([x + s * 0.069, 1.56, 0.239], [x + s * 0.069, 2.24, 0.239], 0.008, brass);
      lamp([x, 1.62, 0.227], [0.405, 0.23, 0.105], 0.079, [x, 2.18, 0.227], 0.3);
    }
    box([0, 2.96, 0.069], [0.85, 0.244, 0.078], ebony, 0.034);
    box([0, 2.96, 0.113], [0.75, 0.187, 0.021], brass, 0.015);
    // Cabin lettering rendered from our drawn atlas.
    patch(
      mat("#fff1cd", 0.33, 0.3, 7),
      1,
      1,
      (u, v) => V((u - 0.5) * 0.71, 2.96 + (v - 0.5) * 0.17, 0.125),
      { uv: (u, v) => [u, (1 - v) * 0.125] },
    );
  });
}

deck();
observationWindow();
rearWall();
