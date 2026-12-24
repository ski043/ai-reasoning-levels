import {
  V,
  PI,
  tau,
  sin,
  cos,
  abs,
  exp,
  pow,
  sign,
  sqrt,
  clamp,
  spow,
  rnd,
  lerp,
  mat,
  tint,
  patch,
  box,
  tube,
  samples,
  place,
  rod,
} from "./mesh.mjs";
import { cord, linen, cream, snow, petrol, teal, brass, gold, ochre, sand, marine } from "./materials.mjs";

// A pillow is two stuffed panels pinched to the same undulating welt. Local
// X is the direction of the face, Z the width. Wrinkles gather at the seam.
export function pillow(pos, rot, w, h, d, fabric, welt = cord, quality = 28, crease = 1) {
  const phase = rnd() * tau;
  place(pos, rot, () => {
    const form = (u, v, s) => {
      const a = u * 2 - 1,
        b = v * 2 - 1;
      const tension = Math.max(0, (1 - a * a) * (1 - b * b));
      const across =
        sin(21 * a + 5 * b + phase) + 0.38 * sin(44 * a - 14 * b) + 0.55 * sin(6 * b - 9 * a + phase);
      const fold =
        (0.52 * sin(33 * a + 9 * b + phase) + 0.25 * sin(61 * a - 17 * b)) * pow(abs(b), 3) +
        (0.46 * sin(26 * b - 4 * a) + 0.21 * cos(54 * b + 13 * a + phase)) * pow(abs(a), 3);
      const fill = pow(tension, 0.42);
      const x =
        s * d * 0.5 * fill * (1 + crease * (0.16 * fold + 0.021 * across)) +
        0.005 * across +
        0.014 * sin(b * 4 - 2 * a + phase);
      const y =
        b * h * 0.5 * (1 - 0.058 * a * a - 0.02 * cos(a * 7 + phase)) +
        0.013 * sin(phase + 4 * a) * cos(4 * b) +
        0.005 * crease * sin(19 * a - 4 * b) * pow(abs(b), 3);
      const z =
        -a * w * 0.5 * (1 - 0.047 * b * b - 0.011 * cos(7 * b + phase)) +
        0.012 * sin(4 * b + phase) * cos(a * 3);
      return V(x, y, z);
    };
    const rows = Math.ceil((quality * h) / w);
    patch(fabric, quality, rows, (u, v) => form(u, v, 1), { density: 1.24 });
    patch(fabric, Math.ceil(quality * 0.6), Math.ceil(rows * 0.6), (u, v) => form(u, v, -1), {
      flip: true,
      density: 0.63,
    });
    const path = [
      ...samples(quality, (t) => form(t, 0, 0)),
      ...samples(rows, (t) => form(1, t, 0)).slice(1),
      ...samples(quality, (t) => form(1 - t, 1, 0)).slice(1),
      ...samples(rows, (t) => form(0, 1 - t, 0)).slice(1),
    ];
    tube(path, 0.006, welt, 6, { closed: true, density: 0.32, axis: V(1, 0, 0) });
  });
}

// Arc length along a draping cloth, beginning on the flat top of the bed.
function fall(s, edge, bend) {
  const t = (s - edge) / bend;
  if (t < 0) return [s, 0];
  const a = Math.min(t, PI / 2);
  return [edge + bend * sin(a), bend * (1 - cos(a) + Math.max(0, t - PI / 2))];
}

export function duvet() {
  const drop = (x, z) => {
    // Measure distance from the rounded top corner along the diagonal.
    // There is only one hem here, even where the side and foot meet.
    const sx = Math.max(0, x - 2.7),
      sz = Math.max(0, abs(z) - 1.01);
    const along = Math.hypot(sx, sz);
    const nx = along ? sx / along : 0,
      nz = along ? sz / along : 0;
    const [r, d] = fall(along, 0.08, 0.178);
    const ripple =
      0.016 * sin(5 * x + 3.8 * z) +
      0.009 * sin(14 * x + 6 * z + sin(4 * z)) +
      0.004 * cos(24 * x - 7 * z) +
      0.005 * sin(13 * z + 18 * x + sin(14 * x));
    const pleat = 0.5 + 0.5 * cos(18 * x - 1.84 * z + 2 * sin(4 * x + z));
    const side = sin(13 * x + 3 * z) + 0.68 * sin(22 * x + 6 * z);
    const foot = sin(16 * z + 0.9 * cos(4 * z) - 5 * x) + 0.4 * sin(37 * z + 4 * x);
    const skirt = clamp(d * 9),
      corner = 4 * nx * nx * nz * nz;
    const gathered = 0.044 * corner * (1 + 0.51 * cos(22 * Math.atan2(nx, nz)));
    const radius = r + skirt * (0.039 + nx * 0.01 + 0.023 * (nx * foot + nz * side) + gathered);
    const t = exp(-pow((x - 1.04 - 0.08 * cos(4 * z)) / 0.21, 2));
    const height = 0.833 + ripple + 0.023 * pleat * clamp(abs(z) - 0.18) + 0.061 * t;
    const y = height - d * (1 - 0.269 * corner * clamp(d * 2.3)) + 0.021 * skirt * cos(x * 13 + z * 9);
    return V(x - sx + nx * radius, y, sign(z) * (abs(z) - sz + nz * radius));
  };
  const start = (z) => 0.61 + 0.079 * sin(z * 2.8 + 0.23) + 0.056 * cos(z * 5.5);
  const point = (u, v) => {
    const z = lerp(1.685, -1.69, v);
    return drop(lerp(start(z), 3.392 + 0.032 * cos(z * 6), u), z);
  };
  patch(linen, 93, 110, point, { density: 1.45 });
  for (const edge of [0, 1]) {
    tube(
      samples(92, (t) => point(t, edge)),
      0.015,
      linen,
      7,
      { density: 0.4 },
    );
    tube(
      samples(92, (t) => point(edge, t)),
      0.012,
      linen,
      7,
      { density: 0.4 },
    );
  }

  // Generous fold at the head, with a double stitched border.
  function cuff(u, v) {
    const z = lerp(1.584, -1.57, v),
      x = start(z) - 0.12 + 0.57 * u + 0.047 * sin(z * 4.1) * u;
    const p = drop(x, z);
    const roll = sin(PI * u);
    p.y += 0.017 + 0.039 * roll + 0.004 * sin(25 * z + 5 * u) + 0.018 * sin(PI * u);
    p.z += sign(z) * clamp((abs(z) - 1.1) * 6) * 0.049;
    return p;
  }
  patch(snow, 28, 74, cuff, { density: 1.23 });
  for (const t of [0.035, 0.936, 1])
    tube(
      samples(78, (u) => cuff(t, u)),
      t === 1 ? 0.011 : 0.003,
      t === 1 ? snow : cream,
      7,
      { density: 0.32 },
    );
  patch(cream, 1, 74, (u, v) => cuff(1, v).add(V(0.012 * sin(u * PI), -(1 - u) * 0.03, 0)), {
    flip: false,
    density: 0.55,
  });
  for (const v of [0, 1])
    tube(
      samples(28, (t) => cuff(t, v)),
      0.012,
      snow,
      7,
      { density: 0.34 },
    );

  // An embroidered runner follows all the folds and hangs past the duvet.
  const scarf = (u, v) => {
    const z = lerp(1.77, -1.77, v);
    const x = lerp(2.075, 2.795, u) + 0.028 * cos(z * 4 + 0.17) + 0.034 * z + 0.014 * sin(7 * z + u);
    const p = drop(x, z);
    p.z += sign(z) * clamp((abs(z) - 1.08) * 6) * (0.03 + 0.012 * cos(PI * u) + 0.011 * cos(13 * u + z));
    p.y += 0.018 + 0.004 * cos(5 * PI * u - 3 * z) + 0.005 * sin(6 * z - 7 * u) + 0.017 * sin(u * PI);
    return p;
  };
  patch(mat("#176266", 0.58, 0, 6), 38, 104, scarf, { uv: (u, v) => [u, v], density: 1.16 });
  for (const u of [0, 1])
    tube(
      samples(92, (v) => scarf(u, v)),
      0.009,
      teal,
      6,
      { density: 0.26 },
    );
  for (const v of [0, 1]) {
    tube(
      samples(36, (u) => scarf(u, v)),
      0.009,
      cord,
      6,
      { density: 0.28 },
    );
    for (let i = 0; i < 44; i++) {
      const u = (i + 0.5) / 44,
        p = scarf(u, v);
      const phase = rnd() * tau;
      tube(
        samples(4, (t) =>
          p
            .clone()
            .add(
              V(0.008 * sin(phase + 3 * t), -(0.055 + 0.014 * cos(i)) * t, 0.012 * t * cos(phase + 3 * t)),
            ),
        ),
        (t) => 0.0056 - 0.003 * t,
        i % 6 === 0 ? cord : teal,
        4,
        { density: 0.12 },
      );
    }
  }
}
