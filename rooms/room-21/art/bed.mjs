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
  mat,
  tint,
  rnd,
  patch,
  place,
  box,
  lathe,
  cylinder,
  ellipsoid,
  ball,
  rod,
  tube,
  torus,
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
} from "./materials.mjs";
import { pillow, duvet } from "./softgoods.mjs";

function headboard() {
  // The fluted shell rises behind the pillows. Alternating channels pick up
  // a graduated sheen as the guest moves past the bed.
  const baseY = 0.53;
  const curve = (angle, r, x = 0) => V(x - 0.003, baseY + 1.62 * cos(angle) * r, 1.525 * sin(angle) * r);
  patch(rosewood, 80, 1, (u, v) => curve((u - 0.5) * PI, v * 1.075, 0.007), { flip: true, density: 0.72 });
  box([-0.014, 0.338, 0], [0.255, 0.676, 3.16], rosewood, 0.06);
  for (const [r, x, b, m] of [
    [1.091, -0.024, 0.024, amber],
    [1.064, 0.016, 0.031, brass],
    [1.033, 0.043, 0.031, walnut],
    [1.017, 0.057, 0.01, gold],
  ]) {
    tube(
      samples(96, (u) => curve((u - 0.5) * PI, r, x)),
      b,
      m,
      10,
      { axis: V(1, 0, 0) },
    );
  }
  for (let i = 0; i < 17; i++) {
    const left = (i * PI) / 17 - PI / 2,
      step = PI / 17;
    patch(
      tint(petrol, 1 + 0.155 * cos(i * 6.1)),
      10,
      12,
      (u, v) => {
        const t = left + u * step,
          r = 0.11 + 0.89 * v;
        const bulge = pow(sin(PI * u), 0.5) * pow(sin(PI * (v * 0.921 + 0.078)), 0.31);
        return curve(t, r + 0.015 * bulge, 0.081 + 0.117 * bulge - 0.024 * pow(v, 8));
      },
      { flip: true, density: 1.15 },
    );
    if (i > 0)
      tube(
        samples(12, (v) => curve(left, 0.12 + 0.88 * v, 0.095 - 0.022 * v ** 8)),
        0.006,
        cord,
        6,
        { density: 0.31 },
      );
  }
  for (const s of [-1, 1]) {
    const p = curve(s * 0.87, 1.14, -0.08);
    lamp(p, [0.116, 0.066, 0.018], 0.12, curve(s * 0.26, 1.15, -0.08), 2.8);
  }
}

function lampTable(z) {
  const x = 0.432;
  place([x, 0, z], [0, 0, 0], () => {
    for (const dx of [-0.227, 0.227])
      for (const dz of [-0.245, 0.245]) {
        rod([dx * 0.94, 0.015, dz * 0.94], [dx, 0.265, dz], 0.026, brass, 12);
        cylinder([dx * 0.94, 0.023, dz * 0.94], 0.04, 0.035, black, 12);
      }
    box([0, 0.388, 0], [0.695, 0.48, 0.737], rosewood, 0.065);
    for (let i = 0; i < 2; i++) {
      box([0.35, 0.308 + 0.186 * i, 0], [0.039, 0.174, 0.637], walnut, 0.018);
      rod([0.383, 0.308 + 0.186 * i, -0.109], [0.383, 0.308 + 0.186 * i, 0.109], 0.014, brass);
    }
    box([0, 0.614, 0], [0.72, 0.054, 0.775], brass, 0.024);
    box([0, 0.654, 0], [0.761, 0.065, 0.806], teak, 0.031);
    place([-0.135, 0.69, 0], [0, 0, 0], () => {
      lathe(
        [0, 0, 0],
        [
          [0.001, 0],
          [0.187, 0],
          [0.192, 0.012],
          [0.191, 0.031],
          [0.173, 0.044],
          [0.125, 0.06],
          [0.094, 0.069],
          [0.059, 0.103],
          [0.043, 0.16],
          [0.039, 0.318],
          [0.047, 0.34],
          [0.089, 0.361],
          [0.103, 0.383],
        ],
        brass,
        46,
      );
      torus([0, 0.051, 0], 0.142, 0.009, rosewood, 44);
      for (const y of [0.164, 0.178, 0.311]) torus([0, y, 0], 0.042, 0.005, patina, 28);
      // Ribbed opal shade.
      patch(
        shade,
        108,
        21,
        (u, v) => {
          const t = PI * (v * 0.87 - 0.37),
            radius = 0.228 * cos(t) * (1 + 0.014 * cos(u * tau * 36));
          return V(radius * sin(u * tau), 0.553 + 0.207 * sin(t), radius * cos(u * tau));
        },
        { loopU: true },
      );
      torus([0, 0.365, 0], 0.099, 0.013, gold);
      cylinder([0, 0.761, 0], 0.047, 0.02, gold, 28, 0.006);
      ball([0, 0.783, 0], 0.018, patina, 14);
    });
    lamp([-0.131, 1.227, 0], [0.651, 0.323, 0.119], 0.158, [-0.131, 1.227, 0], 0.17);
    if (z < 0) {
      for (let i = 0; i < 2; i++)
        place([0.19, 0.715 + i * 0.042, 0.045], [0, i * 0.22 - 0.13, 0], () => {
          box([0, 0, 0], [0.164, 0.041, 0.241], i ? marine : copper, 0.007);
          box([0.005, 0, -0.001], [0.159, 0.029, 0.233], cream, 0.003);
          for (const a of [-1, 1]) box([-0.083, 0, 0.081 * a], [0.004, 0.042, 0.009], gold, 0.001);
        });
    } else {
      cylinder([0.176, 0.703, 0.092], 0.118, 0.029, patina, 34, 0.008);
      lathe(
        [0.176, 0.715, 0.092],
        [
          [0.001, 0],
          [0.049, 0],
          [0.061, 0.051],
          [0.041, 0.135],
          [0.017, 0.152],
          [0.013, 0.18],
          [0.014, 0.203],
        ],
        teal,
        30,
      );
    }
  });
}

place([-3.68, 0, -0.265], [0, 0, 0], () => {
  headboard();
  lampTable(-1.929);
  lampTable(1.929);
  box([1.37, 0.13, 0], [2.72, 0.26, 2.18], ebony, 0.083);
  box([1.378, 0.2, 0], [2.75, 0.041, 2.244], amber, 0.034);
  box([1.417, 0.305, 0], [2.915, 0.162, 2.392], rosewood, 0.064);
  box([1.42, 0.333, 0], [2.923, 0.021, 2.392], brass, 0.009);
  box([1.424, 0.537, 0], [2.87, 0.335, 2.365], cream, 0.116, { bevel: 4 });
  box([1.433, 0.689, 0], [2.868, 0.156, 2.368], linen, 0.076, { bevel: 4 });
  lamp([2.794, 0.125, -1.03], [0.082, 0.039, 0.015], 0.049, [2.794, 0.125, 1.03], 3);
  for (const s of [-1, 1])
    lamp([0.23, 0.12, s * 1.122], [0.049, 0.025, 0.009], 0.041, [2.72, 0.12, s * 1.122], 3);

  duvet();
  for (const s of [-1, 1]) {
    pillow([0.321, 1.087, s * 0.555], [s * 0.059, s * 0.08, 0.294], 1.126, 0.748, 0.425, snow, linen, 40);
    pillow(
      [0.582, 1.026, s * 0.571],
      [s * 0.084, -s * 0.047, 0.449 + s * 0.07],
      1.071,
      0.624,
      0.377,
      linen,
      cream,
      40,
    );
    pillow(
      [0.783, 1.092, s * 0.549],
      [-s * 0.091, s * 0.143, 0.449 - s * 0.078],
      0.677,
      0.579,
      0.312,
      s < 0 ? teal : petrol,
      cord,
      32,
      0.72,
    );
  }
  pillow([1.043, 1.065, 0.035], [0.12, -0.124, 0.21], 0.768, 0.373, 0.284, copper, cord, 34, 0.67);
});
