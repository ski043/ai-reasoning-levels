import * as T from "three";
import { Craft, cos, sin, pi, tau, painted, type Point, type Surface } from "./craft";
import { ebony, gold, honey, ivory, walnut, rosewood, pine, red, panel } from "./carriage";
import { pillow } from "./bed";
import { gift } from "./christmas";
import { type Fabrics } from "./textiles";

export const button: Point = [1.318, 0.955, 1.258];
export const toggle: Point = [0.907, 0.929, 1.136];

function table(b: Craft, f: Fabrics) {
  b.group(1.305, 0, 1.189, 0, () => {
    b.shadow(0, 0.021, 0, 1.83, 1.83);
    b.cyl(0, 0.093, 0, 0.254, 0.404, 0.133, rosewood, f.grain);
    b.cyl(0, 0.153, 0, 0.291, 0.292, 0.041, gold, "gold");
    b.cyl(0, 0.428, 0, 0.145, 0.202, 0.523, walnut, f.grain);
    for (const h of [0.176, 0.223, 0.553, 0.605]) b.ring(0, h, 0, h < 0.5 ? 0.205 : 0.146, 0.026, gold);
    b.cyl(0, 0.671, 0, 0.598, 0.33, 0.186, rosewood, f.grain, 64);
    b.cyl(0, 0.759, 0, 0.633, 0.633, 0.109, walnut, f.oak, 72);
    b.cyl(0, 0.814, 0, 0.571, 0.571, 0.005, 0x144e49, f.velvet, 72);
    for (const [y, r, w] of [
      [0.819, 0.615, 0.018],
      [0.818, 0.572, 0.008],
      [0.817, 0.536, 0.002],
      [0.713, 0.631, 0.009],
    ])
      b.ring(0, y, 0, r, w, gold);
  });

  const [x, , z] = button;
  b.group(x, 0.818, z, -0.529, () => {
    b.shadow(0, 0.002, 0, 0.755, 0.716, 0.98);
    b.cyl(0, 0.028, 0, 0.226, 0.232, 0.052, 0x371519, "polish", 64);
    b.cyl(0, 0.066, 0, 0.193, 0.223, 0.064, gold, "gold", 64);
    b.ring(0, 0.031, 0, 0.23, 0.007, honey);
    b.cyl(0, 0.093, 0, 0.176, 0.182, 0.028, 0x251313, "polish", 64);
    b.ring(0, 0.104, 0, 0.17, 0.01, honey);
    b.ring(0, 0.107, 0, 0.154, 0.008, 0xff5720, "light");
    for (let i = 0; i < 8; i++) {
      const a = (tau * i) / 8;
      b.ball(0.201 * sin(a), 0.081, 0.201 * cos(a), 0.012, 0.009, 0.012, honey, "gold");
    }
  });
  const [tx, , tz] = toggle;
  const icon = painted(
    96,
    96,
    (c) => {
      c.strokeStyle = "#ffdfa0";
      c.lineWidth = 6;
      c.beginPath();
      c.arc(48, 40, 20, 0, tau);
      c.stroke();
      c.fillStyle = "#ffdfa0";
      c.fillRect(37, 63, 22, 6);
      c.fillRect(40, 72, 16, 5);
      for (let i = -3; i <= 3; i++) {
        const a = i * 0.645;
        c.beginPath();
        c.moveTo(48 - sin(a) * 28, 40 - cos(a) * 28);
        c.lineTo(48 - sin(a) * 37, 40 - cos(a) * 37);
        c.stroke();
      }
    },
    "light",
  );
  b.group(tx, 0.815, tz, -0.43, () => {
    b.shadow(0, 0.003, 0, 0.59, 0.65, 0.94);
    b.box(0, 0.039, 0, 0.284, 0.072, 0.391, gold, "gold", 0.023);
    b.box(0, 0.074, 0, 0.259, 0.01, 0.359, 0x2a1918, "polish", 0.005);
    b.face(0, 0.08, 0.11, 0.115, 0.115, 0xffffff, icon, 0, -pi / 2);
    b.cyl(0, 0.089, -0.038, 0.072, 0.091, 0.025, gold, "gold");
    b.cyl(0, 0.107, -0.038, 0.057, 0.064, 0.024, ebony);
    for (const s of [-1, 1])
      for (const t of [-1, 1]) b.ball(0.102 * s, 0.079, 0.151 * t, 0.009, 0.005, 0.009, honey, "gold");
  });
}

function trunk(b: Craft, f: Fabrics, w: number, d: number, h: number, c: number, m: Surface) {
  b.box(0, h * 0.47, 0, w, h * 0.94, d, c, m, 0.065);
  b.box(0, h * 0.759, 0, w + 0.016, 0.073, d + 0.019, c, "polish", 0.021);
  for (const s of [-1, 1]) {
    b.box(s * w * 0.28, h * 0.48, 0, 0.081, h * 0.98, d + 0.036, rosewood, f.grain, 0.015);
    b.box(s * w * 0.28, h * 0.712, d * 0.5 + 0.023, 0.111, 0.117, 0.037, gold, "gold", 0.014);
    b.box(s * w * 0.28, h * 0.712, d * 0.5 + 0.044, 0.069, 0.081, 0.012, ebony);
    for (const t of [-1, 1]) {
      b.box(
        s * (w * 0.5 - 0.085),
        h * 0.859,
        t * (d * 0.5 - 0.066),
        0.184,
        0.097,
        0.144,
        gold,
        "gold",
        0.028,
      );
      b.box(s * (w * 0.5 - 0.085), 0.053, t * (d * 0.5 - 0.066), 0.184, 0.098, 0.144, gold, "gold", 0.028);
    }
  }
  b.pipe(
    [
      [-0.119, h * 0.445, d * 0.5],
      [-0.102, h * 0.467, d * 0.5 + 0.067],
      [0.092, h * 0.467, d * 0.5 + 0.067],
      [0.119, h * 0.445, d * 0.5],
    ],
    0.024,
    ebony,
    "polish",
  );
}

export function furnishings(b: Craft, f: Fabrics) {
  table(b, f);
  // The reclining nook and luggage are behind the initial camera.
  b.group(-2.63, 0, 3.116, pi / 2, () => {
    b.shadow(0, 0.018, 0, 4.2, 2.46);
    b.box(0, 0.286, 0, 3.53, 0.53, 1.22, walnut, f.oak, 0.042);
    for (let i = -1; i <= 1; i++) {
      panel(b, i * 1.112, 0.3, 0.591, 1.071, 0.42, rosewood, f.oak);
      b.ball(i * 1.112, 0.303, 0.703, 0.039, 0.039, 0.039, gold, "gold");
      b.box(i * 1.134, 0.668, 0, 1.125, 0.251, 1.183, 0x8f2725, f.velvet, 0.115);
      b.box(i * 1.134, 1.067, -0.43, 1.131, 0.954, 0.346, 0x922126, f.velvet, 0.155);
      for (let j = -1; j <= 1; j++)
        b.ball(i * 1.134 + 0.312 * j, 1.173, -0.274, 0.036, 0.036, 0.026, gold, "gold");
    }
    for (const s of [-1, 1]) {
      b.box(s * 1.67, 0.864, 0, 0.251, 0.611, 1.23, 0x8b2020, f.velvet, 0.108);
      pillow(b, s * 1.111, 1.147, 0.004, 0.755, 0.726, 0.327, -s * 0.486, -0.26, 0x216660, f.jacquard, honey);
    }
    pillow(b, -0.411, 1.11, -0.049, 0.715, 0.68, 0.26, -0.31, -0.27, 0xffffff, f.plaid);
    b.box(0, 0.565, 0.607, 3.49, 0.019, 0.017, gold, "gold");
  });
  b.group(2.77, 0, 3.809, -pi / 2, () => {
    b.shadow(0, 0.025, 0, 3.747, 2.212);
    b.box(0, 0.36, 0, 2.432, 0.635, 1.014, walnut, f.grain, 0.03);
    for (let i = -1; i <= 1; i++) panel(b, i * 0.766, 0.362, 0.501, 0.722, 0.546, rosewood, f.oak);
    b.box(0, 0.697, 0, 2.486, 0.085, 1.073, rosewood, f.oak, 0.032);
    b.box(0, 0.716, 0, 2.508, 0.018, 1.091, gold, "gold");
    b.group(-0.479, 0.741, 0, -0.055, () => trunk(b, f, 1.204, 0.836, 0.672, 0x833b28, f.grain));
    b.group(-0.427, 1.397, 0.023, 0.114, () => trunk(b, f, 1.037, 0.709, 0.389, pine, f.velvet));
    gift(b, 0.619, 0.031, 0.663, 0.628, 0.591, 0.151, red, honey, f.plaid, 0.742);
    gift(b, 0.653, 0.253, 0.517, 0.242, 0.351, -0.083, ivory, red, f.jacquard, 1.365);
    b.box(0, 2.153, -0.157, 2.481, 0.069, 0.663, walnut, f.oak, 0.022);
    for (const s of [-1, 1])
      b.pipe(
        [
          [s * 1.09, 1.867, -0.476],
          [s * 1.09, 2.113, 0.107],
          [s * 1.09, 2.336, 0.136],
          [s * 1.09, 2.421, -0.444],
        ],
        0.034,
        gold,
        "gold",
      );
    b.rail([-1.09, 2.287, 0.146], [1.09, 2.287, 0.146], 0.023, gold, "gold");
    for (let i = 0; i < 19; i++) {
      const x = -1.012 + i * 0.081;
      const h = 0.311 + 0.135 * sin(i * 19.1) ** 2;
      b.box(
        x,
        2.193 + h / 2,
        -0.155,
        0.078,
        h,
        0.319,
        [pine, red, walnut, ebony, 0x936625][i % 5],
        f.velvet,
        0.008,
      );
      for (const y of [2.231, 2.252, 2.164 + h]) b.box(x, y, 0.006, 0.076, 0.011, 0.011, gold, "gold");
    }
  });
}

export function switches(b: Craft, scene: T.Scene) {
  const key = new Craft(b.uniforms);
  key.cyl(0, 0, 0, 0.143, 0.144, 0.076, 0xe0000b, "glass", 64);
  key.ball(0, 0.037, 0, 0.144, 0.039, 0.144, 0xf70005, "glass");
  key.ring(0, 0.025, 0, 0.144, 0.003, 0xff270e, "light");
  key.glow(0, 0.057, 0, 0.689, 0xff1104);
  const press = key.finish();
  press.position.set(...button);
  scene.add(press);
  const lever = new Craft(b.uniforms);
  lever.ball(0, 0, 0, 0.053, 0.053, 0.053, gold, "gold");
  lever.cyl(0, 0.073, 0, 0.026, 0.022, 0.133, honey, "gold");
  lever.cyl(0, 0.157, 0, 0.048, 0.036, 0.093, ivory, "polish");
  lever.ball(0, 0.201, 0, 0.048, 0.022, 0.048, ivory, "polish");
  const flip = lever.finish();
  flip.position.set(...toggle);
  flip.position.z -= 0.034;
  flip.position.x += 0.021;
  scene.add(flip);
  return (since: number) => {
    flip.rotation.set(0.71 - 1.46 * b.uniforms.lights.value, -0.43, 0, "YXZ");
    press.position.y = button[1] - 0.048 * Math.max(0, 1 - Math.abs(since - 0.241) * 4);
  };
}
