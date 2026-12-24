import { keepsakes } from "./keepsakes";
import * as T from "three";
import {
  Blocks,
  material,
  WOOD,
  DECK,
  LAMP,
  GOLD,
  LIT,
  SOFT,
  RED,
  shade,
  glow,
  randomSource,
  type Shader,
  type Uniforms,
  type XYZ,
} from "./blocks";

const ink = 0x112339,
  shadow = 0x0a1629,
  blue = 0x234460,
  steel = 0x38617a,
  edge = 0x54849a;
const walnut = 0x643124,
  cedar = 0x9b4c2d,
  oak = 0xc07540,
  honey = 0xe59449,
  brass = 0xd28a3c,
  gold = 0xffc867;
const ivory = 0xffebc7,
  linen = 0xe9e4d6,
  mint = 0x49f3de;
let rnd = randomSource(233);
const pick = (colors: number[]) => colors[Math.floor(rnd() * colors.length)];
const trim = [0x73422c, 0xa36b37, 0xf1b765, 0x6e3828];

function architecture(b: Blocks) {
  b.add(0, -0.12, 0.58, 10.2, 0.19, 7.6, shadow);
  // Staggered teak floor boards, pegs and brass perimeter inlays.
  for (let i = -15; i <= 15; i++) {
    const x = i * 0.32;
    let z = -3;
    for (let j = 0; z < 4.3; j++) {
      const end = Math.min(4.45, z + (j === 0 ? 0.7 + ((i + 15) % 3) * 0.84 : 2.49));
      b.fill(x - 0.158, -0.08, z + 0.005, x + 0.158, 0, end - 0.004, shade(0x9a5341, 0.83 + rnd() * 0.29), DECK);
      for (const side of [-1, 1]) b.add(x + side * 0.106, 0.001, z + 0.058, 0.025, 0.004, 0.025, walnut);
      z = end;
    }
  }
  for (const side of [-1, 1]) {
    b.add(4.83 * side, 2.18, 0.6, 0.12, 4.6, 7.4, ink);
    for (let i = 0; i < 14; i++) {
      const z = -2.74 + 0.523 * i;
      b.add(4.76 * side, 2.21, z, 0.12, 4.42, 0.511, shade(blue, 0.8 + rnd() * 0.3));
      b.add(4.66 * side, 0.56, z, 0.12, 1.07, 0.51, walnut, WOOD);
    }
    for (const y of [0.17, 1.14, 3.68, 4.02]) {
      b.add(side * 4.63, y, 0.57, 0.23, 0.17, 7.24, y === 1.14 ? cedar : ink);
      b.add(side * 4.5, y + 0.018, 0.57, 0.06, 0.047, 7.24, brass, GOLD);
    }
    for (let i = 0; i <= 4; i++) {
      const z = -2.87 + i * 1.74;
      b.add(4.56 * side, 2.22, z, 0.27, 4.45, 0.21, ink);
      b.add(4.41 * side, 2.19, z, 0.07, 4.3, 0.098, steel);
      for (let j = 0; j < 7; j++) b.add((4.38 - j * 0.13) * side, 3.53 + j * 0.13, z, 0.17, 0.62, 0.26, blue);
    }
    for (let i = 0; i < 3; i++) {
      const x = (3.03 + i * 0.48) * side;
      b.add(x, 4.12, 0.61, 0.21, 0.2, 7.25, i === 0 ? brass : steel, GOLD);
      for (let j = 0; j < 6; j++) b.add(x, 4.12, -2.6 + j * 1.34, 0.264, 0.29, 0.13, ink);
    }
    for (const z of [-2.51, 3.75]) {
      b.add(side * 2.16, 0.007, z, 4.32, 0.012, 0.04, brass, GOLD);
      b.add(side * 2.16, 0.006, z + 0.12, 4.32, 0.011, 0.024, brass, GOLD);
    }
  }
  b.add(0, 4.5, 0.55, 9.72, 0.18, 7.25, ink);
  for (let i = -9; i <= 9; i++) b.add(i * 0.49, 4.41, 0.55, 0.47, 0.12, 7.24, shade(walnut, 0.88 + 0.2 * rnd()), DECK);
  for (let i = 0; i < 5; i++) {
    b.add(0, 4.29, -2.82 + 1.68 * i, 9.25, 0.19, 0.19, ink);
    b.add(0, 4.182, -2.82 + 1.68 * i, 9.2, 0.04, 0.063, brass, GOLD);
  }
  for (const z of [-1.94, 1.35, 3.38]) {
    b.add(0, 4.18, z, 2.47, 0.24, 0.69, ink);
    b.add(0, 4.04, z, 2.23, 0.12, 0.55, brass, GOLD);
    b.add(0, 3.963, z, 1.92, 0.11, 0.41, 0xffdf96, LAMP);
    for (let i = -4; i <= 4; i++) b.add(i * 0.22, 3.893, z, 0.036, 0.063, 0.5, walnut);
  }
  b.add(0, 2.2, 4.26, 9.65, 4.5, 0.18, ink);
  for (let i = -8; i <= 8; i++) {
    b.add(i * 0.56, 2.17, 4.16, 0.541, 4.37, 0.11, shade(blue, 0.89 + rnd() * 0.22));
    b.add(i * 0.56, 0.64, 4.062, 0.543, 1.28, 0.13, walnut, WOOD);
  }
  for (const y of [0.16, 1.28, 3.4, 3.95]) {
    b.add(0, y, 3.992, 9.28, 0.19, 0.14, ink);
    b.add(0, y, 3.91, 9.3, 0.047, 0.04, brass, GOLD);
  }
}

function frame(b: Blocks) {
  b.add(0, 4.18, -3.12, 9.7, 0.94, 0.35, blue);
  b.add(0, 0.17, -3.12, 9.7, 0.55, 0.35, blue);
  for (const s of [-1, 1]) b.add(4.44 * s, 2.11, -3.12, 0.83, 4.24, 0.35, blue);
  // A stepped pressure seal with copper, brass and an inner luminous gasket.
  const ring = (width: number, low: number, high: number, depth: number, thick: number, color: number, mat: number) => {
    for (const y of [low, high]) b.add(0, y, depth, (width - 0.45) * 2, thick, 0.23, color, mat);
    for (const s of [-1, 1]) {
      b.add(width * s, (low + high) / 2, depth, thick, high - low - 0.9, 0.23, color, mat);
      for (const sign of [1, -1])
        for (let i = 0; i < 6; i++) {
          const x = width - 0.45 + i * 0.09;
          const y = (sign === 1 ? low : high) + sign * i * 0.09;
          b.add(s * x, y, depth, thick + 0.028, thick + 0.028, 0.23, color, mat);
        }
    }
  };
  ring(4.16, 0.27, 3.887, -2.85, 0.52, ink, 0);
  ring(4.158, 0.269, 3.889, -2.688, 0.345, steel, 0);
  ring(4.18, 0.243, 3.915, -2.58, 0.21, 0x734430, GOLD);
  ring(4.22, 0.2, 3.96, -2.55, 0.09, brass, GOLD);
  ring(4.052, 0.367, 3.785, -2.604, 0.144, gold, GOLD);
  ring(3.99, 0.426, 3.726, -2.68, 0.09, ink, 0);
  ring(3.936, 0.48, 3.672, -2.73, 0.063, 0x63ded9, LIT);
  ring(3.91, 0.514, 3.638, -2.85, 0.053, 0x1a6480, 0);
  for (let i = -8; i <= 8; i++) {
    for (const y of [0.252, 3.91]) {
      b.add(i * 0.433, y, -2.442, 0.079, 0.079, 0.07, ink);
      b.add(i * 0.433, y + 0.012, -2.403, 0.043, 0.043, 0.033, 0xeda455, GOLD);
    }
  }
  for (const s of [1, -1]) {
    b.add(s * 4.45, 2.1, -2.73, 0.44, 4.27, 0.48, ink);
    b.add(s * 4.48, 2.08, -2.46, 0.225, 4.27, 0.24, brass, GOLD);
    for (let i = 0; i < 8; i++) {
      b.add(s * 4.16, 0.62 + i * 0.42, -2.42, 0.085, 0.085, 0.067, edge);
      b.add(s * 4.48, 0.42 + i * 0.5, -2.43, 0.29, 0.084, 0.32, walnut);
    }
    b.add(s * 4.26, 2.07, -2.44, 0.17, 1.17, 0.19, shadow);
    b.add(s * 4.26, 2.07, -2.331, 0.09, 0.96, 0.07, 0xffcd72, LAMP);
    for (let j = -2; j <= 2; j++) b.add(s * 4.26, 2.07 + j * 0.16, -2.28, 0.158, 0.027, 0.051, walnut);
  }
  b.add(0, 0.181, -2.61, 8.6, 0.32, 0.62, ink);
  b.add(0, 0.353, -2.616, 8.64, 0.09, 0.63, cedar, WOOD);
  b.add(0, 0.284, -2.285, 8.4, 0.042, 0.05, brass, GOLD);
  b.add(0, 0.112, -2.29, 7.45, 0.057, 0.034, 0x52eae6, LIT);
  for (let j = -10; j <= 10; j++) b.add(j * 0.347, 0.115, -2.257, 0.044, 0.16, 0.05, ink);
  // Suspended ventilation panel.
  b.add(0, 4.092, -2.343, 2.1, 0.36, 0.62, ink);
  b.add(0, 4.03, -2.022, 1.87, 0.19, 0.06, steel);
  for (let i = -9; i <= 9; i++) b.add(i * 0.09, 4.03, -1.979, 0.045, 0.116, 0.05, shadow);
  for (const s of [-1, 1]) {
    b.add(s * 2.37, 4.04, -2.396, 2.18, 0.23, 0.45, ink);
    b.add(s * 2.37, 3.96, -2.158, 1.94, 0.109, 0.12, 0xffcb75, LAMP);
    for (let j = -1; j <= 1; j++) b.add(s * 2.37 + j * 0.53, 3.96, -2.08, 0.062, 0.16, 0.07, walnut);
  }
}

function planter(b: Blocks, x: number, y: number, z: number, scale = 1, leaves = 12) {
  const p = (i: number, j: number, k: number, w: number, h: number, d: number, c: number, m = 0) =>
    b.add(x + scale * i, y + scale * j, z + scale * k, w * scale, h * scale, d * scale, c, m);
  p(0, 0.2, 0, 0.46, 0.4, 0.46, 0xc15636);
  p(0, 0.39, 0, 0.56, 0.11, 0.56, 0xee8751);
  p(0, 0.315, 0, 0.5, 0.038, 0.5, gold, GOLD);
  p(0, 0.44, 0, 0.43, 0.03, 0.43, walnut);
  for (let i = 0; i < leaves; i++) {
    const dir = i * 2.4;
    const len = 5 + Math.floor(rnd() * 6);
    const c = pick([0x148974, 0x39ae79, 0x41c086, 0x5fb966, 0x1c8673]);
    const radius = 0.23 + rnd() * 0.42;
    for (let j = 0; j < len; j++) {
      const t = j / len;
      const w = 0.086 + 0.105 * Math.sin(Math.PI * t);
      const k = radius * Math.pow(t, 1.25);
      p(
        Math.cos(dir) * k,
        0.49 + (1.28 * t - 1.37 * radius * t * t) * len * 0.133,
        Math.sin(dir) * k,
        w,
        0.16,
        w,
        shade(c, 0.72 + t * 0.56),
      );
    }
  }
}

function hangingPlants(b: Blocks) {
  for (const side of [-1, 1]) {
    const x = side * 3.76,
      z = -2.08;
    for (const s of [-1, 1]) b.add(x + s * 0.22, 3.95, z, 0.023, 0.68, 0.023, brass, GOLD);
    b.add(x, 3.63, z, 0.54, 0.27, 0.49, 0x984e30, WOOD);
    b.add(x, 3.53, z, 0.56, 0.056, 0.53, brass, GOLD);
    for (let k = 0; k < 10; k++) {
      const c = pick([0x158667, 0x229771, 0x51b875, 0x379857]);
      const X = x + rnd() * 0.74 - 0.37,
        Z = z + rnd() * 0.48 - 0.23;
      const h = 3 + Math.floor(rnd() * 10);
      for (let j = 0; j < h; j++) {
        const u = X + Math.sin(j * 0.8) * 0.077;
        const y = 3.81 - j * 0.092;
        b.add(u, y, Z, 0.053, 0.126, 0.055, 0x196052);
        if (j % 3 !== 1)
          b.add(u + (j % 2 ? 0.071 : -0.071), y - 0.055, Z, 0.166, 0.118, 0.137, shade(c, 0.83 + rnd() * 0.48));
      }
    }
  }
}

function rug(b: Blocks) {
  const x = 0.44,
    z = 1.24;
  b.add(x, 0.015, z, 2.68, 0.029, 4.15, 0x733039, SOFT);
  const unit = 0.074;
  const a = [0xba4535, 0xf39955, 0x842a32, 0x16324a, 0x236275, 0xeb8e4f, 0x8c3335];
  for (let i = 0; i < a.length; i++) {
    const off = i * unit * 0.52;
    b.add(x, 0.031 + i * 0.0016, z, 2.65 - off * 2, 0.005, 4.09 - off * 2, a[i], SOFT);
  }
  for (let i = -16; i <= 16; i++) {
    for (const s of [-1, 1]) {
      b.add(x + i * 0.078, 0.019, z + 2.11 * s, 0.052, 0.019, 0.127, i % 2 ? ivory : honey, SOFT);
      if (i % 2 === 0) b.add(x + i * unit, 0.052, z + s * 1.912, 0.066, 0.012, 0.066, 0xffc375, SOFT);
    }
  }
  for (let j = -24; j <= 24; j += 2)
    for (const s of [-1, 1]) b.add(x + s * 1.191, 0.052, z + j * unit, 0.067, 0.013, 0.067, honey, SOFT);
  const colors = [
    gold,
    0xf6bb77,
    0xd44935,
    0x2b7270,
    0x173950,
    0x114454,
    0x3b8a80,
    0xf4b979,
    0xca5235,
    0x8c3335,
    0xed8b52,
    0x8c3335,
  ];
  for (let i = -13; i <= 13; i++)
    for (let j = -23; j <= 23; j++) {
      const dist = Math.abs(i) + Math.abs(((j + 36) % 24) - 12);
      const c = colors[dist] || colors[24 - dist] || 0x8c3335;
      if (c !== 0x8c3335) b.add(x + i * unit, 0.051, z + j * unit, unit, 0.012, unit, c, SOFT);
    }
}

function bed(b: Blocks) {
  // Bed faces into the cabin. Stepped layers round the mattress and rolled duvet.
  for (const x of [-3.93, -0.95])
    for (const z of [-1.12, 0.76]) {
      b.add(x, 0.21, z, 0.23, 0.42, 0.24, walnut, WOOD);
      b.add(x, 0.116, z, 0.25, 0.07, 0.26, brass, GOLD);
    }
  b.add(-2.52, 0.359, -0.18, 3.7, 0.26, 2.36, walnut, WOOD);
  b.add(-2.52, 0.375, -0.18, 3.723, 0.037, 2.4, brass, GOLD);
  b.add(-2.52, 0.511, -0.18, 3.63, 0.07, 2.32, cedar, WOOD);
  b.add(-2.52, 0.616, -0.18, 3.54, 0.24, 2.25, linen, SOFT);
  b.add(-2.52, 0.729, -0.18, 3.44, 0.077, 2.17, ivory, SOFT);
  b.add(-4.23, 1.02, -0.18, 0.24, 1.52, 2.53, walnut, WOOD);
  b.add(-4.11, 1.23, -0.18, 0.13, 0.86, 2.26, 0x236076, SOFT);
  for (let i = -3; i <= 3; i++) b.add(-4.046, 1.23, -0.18 + 0.29 * i, 0.05, 0.72, 0.253, 0x337a82, SOFT);
  b.add(-4.21, 1.8, -0.18, 0.34, 0.087, 2.67, honey, WOOD);
  for (const s of [-1, 1]) {
    b.add(-4.214, 1.01, -0.18 + 1.26 * s, 0.27, 1.79, 0.19, cedar, WOOD);
    b.add(-4.214, 1.92, -0.18 + 1.26 * s, 0.22, 0.12, 0.23, brass, GOLD);
  }
  const pillow = (x: number, z: number, y: number, w: number, d: number, h: number, c: number) => {
    for (let j = 0; j < 4; j++) {
      b.add(
        x - j * 0.024,
        y + j * h * 0.2,
        z,
        w - 0.064 * j,
        h * (0.54 - j * 0.077),
        d - 0.062 * j,
        shade(c, 0.93 + j * 0.022),
        SOFT,
      );
    }
  };
  for (const z of [-0.75, 0.39]) {
    pillow(-3.59, z, 0.96, 1, 1.04, 0.65, 0xffead9);
    pillow(-3.02, z, 0.954, 0.82, 1.015, 0.46, 0xfff3de);
  }
  pillow(-2.68, -0.83, 0.926, 0.77, 0.9, 0.42, 0xfff9ea);
  pillow(-2.64, 0.22, 0.912, 0.68, 0.89, 0.35, 0xf6f2e1);
  pillow(-3.17, -0.195, 1.22, 0.61, 0.74, 0.47, 0xdd6a38);
  const teal = 0x117783,
    sea = 0x17959a;
  b.add(-1.52, 0.676, -0.18, 1.699, 0.316, 2.33, teal, SOFT);
  b.add(-1.51, 0.82, -0.18, 1.633, 0.157, 2.277, sea, SOFT);
  b.add(-1.54, 0.901, -0.18, 1.462, 0.049, 2.197, 0x2199a0, SOFT);
  b.add(-2.37, 0.894, -0.18, 0.42, 0.157, 2.211, 0xc7eeeb, SOFT);
  b.add(-2.39, 0.978, -0.18, 0.317, 0.064, 2.13, 0xf7f1d8, SOFT);
  b.add(-2.18, 0.921, -0.18, 0.042, 0.096, 2.21, 0x4eaaa7, SOFT);
  for (const j of [-1, 1]) {
    b.add(-1.46, 0.558, -0.18 + 1.164 * j, 1.64, 0.412, 0.093, 0x147283, SOFT);
    b.add(-1.46, 0.603, -0.18 + 1.218 * j, 1.64, 0.048, 0.024, 0xffbf64, SOFT);
  }
  // Woven diamond runner folded over the foot of the bed.
  const bands = [
    0x164661, 0x40bcad, 0xf9ca74, 0x19415d, 0x16566f, 0x16566f, 0x16566f, 0x16566f, 0xf9ca74, 0x42bdad, 0x15334c,
  ];
  for (let i = 0; i < bands.length; i++) {
    const x = -1.48 + i * 0.056,
      c = bands[i];
    b.add(x, 0.933, -0.18, 0.0565, 0.029, 2.232, c, SOFT);
    for (const sign of [-1, 1]) {
      b.add(x, 0.808, -0.18 + 1.147 * sign, 0.0565, 0.223, 0.09, c, SOFT);
      b.add(x, 0.557, -0.18 + 1.228 * sign, 0.0565, 0.311, 0.094, c, SOFT);
    }
  }
  for (let j = -5; j <= 5; j++)
    for (let i = -2; i <= 2; i++) {
      const z = -0.18 + j * 0.193;
      b.add(
        -1.193 + i * 0.043,
        0.954,
        z,
        0.043,
        0.015,
        0.046 * (3 - Math.abs(i)),
        Math.abs(i) === 2 ? 0x57c9af : 0xf3c67b,
        SOFT,
      );
    }
  for (let i = -10; i <= 10; i++) {
    const z = -0.18 + i * 0.105;
    const c = i % 2 === 0 ? 0x197889 : 0x1c8490;
    b.add(-0.699, 0.69, z, 0.11, 0.384, 0.103, c, SOFT);
    b.add(-0.631, 0.591, z, 0.038, 0.054, 0.106, 0x67d6be, SOFT);
    b.add(-0.626, 0.526, z, 0.044, 0.024, 0.106, 0xffbe65, SOFT);
  }
}

function cat(parent: T.Scene, shader: Shader) {
  const body = new Blocks(),
    head = new Blocks(),
    tail = new Blocks();
  const orange = 0xf88732,
    cream = 0xffe3aa,
    stripe = 0xa74720,
    dark = 0x392337;
  body.add(-0.11, 0.165, -0.037, 0.59, 0.29, 0.385, orange, SOFT);
  body.add(-0.11, 0.27, -0.037, 0.475, 0.169, 0.32, orange, SOFT);
  for (let i = 0; i < 3; i++) body.add(-0.273 + 0.119 * i, 0.326, -0.05, 0.048, 0.069, 0.31, stripe);
  body.add(0.09, 0.058, 0.169, 0.38, 0.109, 0.161, cream);
  head.add(0, 0.03, 0, 0.403, 0.311, 0.334, orange);
  head.add(0, 0.034, 0, 0.462, 0.218, 0.313, orange);
  for (const s of [-1, 1]) {
    head.add(s * 0.138, 0.213, -0.018, 0.122, 0.155, 0.125, orange);
    head.add(s * 0.157, 0.295, -0.018, 0.085, 0.055, 0.125, stripe);
    head.add(s * 0.14, 0.221, 0.05, 0.067, 0.074, 0.026, 0xff947c);
    head.add(s * 0.088, 0.052, 0.174, 0.081, 0.027, 0.029, dark);
    head.add(s * 0.136, 0.078, 0.173, 0.028, 0.027, 0.029, dark);
    head.add(s * 0.076, -0.033, 0.179, 0.134, 0.093, 0.047, cream);
    for (let j = 0; j < 2; j++) head.add(s * 0.193, -0.015 - j * 0.041, 0.207, 0.102, 0.012, 0.011, 0xfff3df);
  }
  for (let i = -1; i <= 1; i++) head.add(0.071 * i, 0.16, 0.141, 0.033, 0.074, 0.061, stripe);
  head.add(0, 0.013, 0.21, 0.054, 0.036, 0.03, 0xb14a42);
  tail.add(-0.155, 0.02, 0, 0.41, 0.115, 0.114, orange);
  for (let i = 0; i < 3; i++) tail.add(-0.314 + i * 0.092, 0.02, 0, 0.051, 0.121, 0.121, stripe);
  tail.add(0.085, 0.039, 0, 0.118, 0.117, 0.11, cream);
  const pos: XYZ = [-1.729, 0.94, 0.155];
  const kit = body.build(parent, shader, ...pos, 0.36);
  const face = head.build(kit, shader, 0.145, 0.19, 0.151, 0.07);
  const tip = tail.build(kit, shader, -0.129, 0.058, 0.22, -0.29);
  const love = new Blocks();
  ["0110110", "1111111", "1111111", "0111110", "0011100", "0001000"].forEach((row, i) => {
    [...row].forEach((px, j) => {
      if (px === "1") love.add((j - 3) * 0.03, -i * 0.03, 0, 0.031, 0.031, 0.029, 0xff6171, LIT);
    });
  });
  const heart = love.build(kit, shader, 0.031, 0.755, 0.168);
  return (t: number, pet: number) => {
    heart.visible = pet < 2.9;
    heart.position.y = 0.712 + pet * 0.093 + Math.sin(pet * 6) * 0.031;
    heart.scale.setScalar(0.001 + T.MathUtils.smoothstep(pet, 0, 0.27) - T.MathUtils.smoothstep(pet, 2.23, 2.87));
    const awake = 1 - T.MathUtils.smoothstep(pet, 2, 3);
    kit.scale.y = 1 + 0.048 * Math.sin(t * 2.6);
    face.position.y = 0.18 + awake * 0.13;
    face.rotation.z = -0.1 + awake * 0.23 * Math.cos(5 * pet);
    tip.rotation.y = -0.29 + 0.16 * Math.sin(t * 1.9 + awake * pet * 5);
  };
}

function table(b: Blocks, x: number, y: number, z: number, w: number, h: number, d: number) {
  for (const s of [-1, 1])
    for (const a of [-1, 1]) {
      b.add(x + s * (w / 2 - 0.126), y + h / 2, z + a * (d / 2 - 0.115), 0.138, h, 0.141, walnut, WOOD);
      b.add(x + s * (w / 2 - 0.126), y + 0.101, z + a * (d / 2 - 0.115), 0.154, 0.06, 0.165, brass, GOLD);
    }
  b.add(x, y + h - 0.171, z, w - 0.087, 0.231, d - 0.076, walnut, WOOD);
  b.add(x, y + h - 0.11, z, w - 0.01, 0.051, d + 0.014, brass, GOLD);
  b.add(x, y + h - 0.041, z, w, 0.082, d, oak, WOOD);
}

function lamp(b: Blocks, x: number, y: number, z: number) {
  b.add(x, y + 0.04, z, 0.415, 0.078, 0.404, walnut);
  b.add(x, y + 0.09, z, 0.328, 0.062, 0.336, brass, GOLD);
  b.add(x, y + 0.31, z, 0.106, 0.43, 0.103, brass, GOLD);
  b.add(x, y + 0.365, z, 0.2, 0.081, 0.203, walnut);
  for (let j = 0; j < 5; j++) {
    const d = 0.599 - j * 0.059;
    b.add(x, y + 0.456 + j * 0.088, z, d, 0.09, d, j === 0 ? 0xffae48 : j === 4 ? 0xffce65 : 0xffdf8b, LAMP);
  }
  b.add(x, y + 0.899, z, 0.128, 0.09, 0.13, brass, GOLD);
}

function nightstand(b: Blocks, parent: T.Scene, shader: Shader, u: Uniforms) {
  table(b, -3.071, 0, -1.92, 1.71, 1.135, 0.974);
  b.add(-3.071, 0.469, -1.919, 1.07, 0.581, 0.76, walnut, WOOD);
  for (let j = 0; j < 2; j++) {
    b.add(-3.071, 0.361 + j * 0.26, -1.51, 0.977, 0.232, 0.131, cedar, WOOD);
    b.add(-3.071, 0.361 + j * 0.26, -1.414, 0.21, 0.059, 0.091, brass, GOLD);
  }
  lamp(b, -3.17, 1.135, -1.82);
  glow(parent, u, [-3.17, 1.805, -1.52], 2.35, 0xff8014, 0.83);
  // The light switch is on the room-facing side of the lamp base.
  b.add(-2.44, 1.316, -1.535, 0.364, 0.355, 0.211, ink);
  b.add(-2.44, 1.325, -1.425, 0.299, 0.302, 0.046, brass, GOLD);
  b.add(-2.44, 1.325, -1.396, 0.159, 0.233, 0.037, shadow);
  const toggle = new Blocks();
  toggle.add(0, 0, 0.041, 0.14, 0.209, 0.08, ivory);
  toggle.add(0, 0.055, 0.088, 0.086, 0.024, 0.02, 0x45ebcd, LIT);
  const switchMesh = toggle.build(parent, shader, -2.44, 1.325, -1.364);
  planter(b, -3.745, 1.135, -1.865, 0.645);
  return switchMesh;
}

function desk(b: Blocks, parent: T.Scene, shader: Shader, u: Uniforms) {
  table(b, 3.018, 0, -1.665, 2.46, 0.97, 1.22);
  for (let i = 0; i < 3; i++) {
    b.add(3.639, 0.292 + i * 0.206, -1.676, 0.875, 0.194, 1.072, cedar, WOOD);
    b.add(3.639, 0.292 + i * 0.206, -1.109, 0.221, 0.063, 0.118, brass, GOLD);
  }
  // Phosphor chart display and scan line.
  const terminal = new Blocks();
  terminal.add(0, 0.056, 0, 0.708, 0.11, 0.5, ink);
  terminal.add(0, 0.529, -0.072, 1.138, 0.883, 0.617, 0x436173);
  terminal.add(0, 0.529, 0.089, 1.176, 0.827, 0.347, 0x6a868c);
  terminal.add(0, 0.542, 0.264, 1.053, 0.757, 0.061, ink);
  terminal.add(-0.06, 0.53, 0.304, 0.825, 0.684, 0.035, 0x062535, LIT);
  for (let i = -3; i <= 3; i++) {
    terminal.add(-0.06 + i * 0.11, 0.53, 0.326, 0.006, 0.66, 0.011, 0x12565a, LIT);
    terminal.add(-0.06, 0.53 + i * 0.108, 0.326, 0.82, 0.006, 0.011, 0x12565a, LIT);
  }
  for (const r of [0.141, 0.277]) {
    for (let i = 0; i < 92; i++) {
      const a = (i / 92) * Math.PI * 2;
      terminal.add(-0.06 + r * Math.sin(a), 0.53 + r * Math.cos(a), 0.338, 0.018, 0.018, 0.012, 0x39a79a, LIT);
    }
  }
  for (const [x, y] of [
    [0.07, 0.69],
    [-0.151, 0.457],
    [0.147, 0.43],
    [-0.231, 0.423],
    [-0.166, 0.732],
  ]) {
    terminal.add(x, y, 0.348, 0.043, 0.046, 0.011, 0xafff9e, LIT);
  }
  for (let j = 0; j < 3; j++) {
    terminal.add(0.44, 0.297 + j * 0.137, 0.32, 0.089, 0.089, 0.07, brass, GOLD);
    terminal.add(0.44, 0.718 + j * 0.05, 0.32, 0.073, 0.024, 0.08, [mint, 0xb2f488, 0xff8d44][j], LIT);
  }
  terminal.add(0.09, 1.005, -0.1, 0.62, 0.068, 0.314, ink);
  terminal.add(-0.469, 1.112, -0.157, 0.052, 0.388, 0.061, brass, GOLD);
  terminal.add(-0.469, 1.31, -0.157, 0.079, 0.079, 0.079, 0xff8564, LIT);
  const crt = terminal.build(parent, shader, 2.429, 0.97, -1.749, -0.39);
  const scan = new Blocks();
  scan.add(0, 0.135, 0, 0.021, 0.27, 0.013, mint, LIT);
  const scanner = scan.build(crt, shader, -0.06, 0.53, 0.354);
  glow(parent, u, [2.23, 1.494, -1.44], 1.31, mint, 0.26, false);
  const keys = new Blocks();
  keys.add(0, 0.033, 0, 0.874, 0.066, 0.258, ink);
  for (let i = -5; i <= 5; i++)
    for (let j = 0; j < 3; j++)
      keys.add(i * 0.073, 0.072, (j - 1) * 0.074, 0.056, 0.039, 0.059, i === 5 ? 0xcf5739 : j === 0 ? steel : ivory);
  keys.build(parent, shader, 2.214, 0.97, -1.162, -0.21);
  lamp(b, 3.353, 0.975, -1.746);
  glow(parent, u, [3.363, 1.649, -1.46], 1.92, 0xff9a22, 0.74);
  // Coffee and logs.
  for (let j = 0; j < 3; j++) {
    b.add(3.78, 1.018 + j * 0.091, -1.43, 0.493, 0.08, 0.394, [0x247a7f, 0xb5482c, 0x344263][j]);
    b.add(3.78, 1.018 + j * 0.091, -1.221, 0.433, 0.053, 0.047, linen);
  }
  b.add(2.96, 1.114, -1.278, 0.196, 0.252, 0.203, ivory);
  b.add(2.96, 1.238, -1.278, 0.158, 0.012, 0.162, 0x411e20);
  b.add(3.088, 1.128, -1.28, 0.108, 0.116, 0.088, ivory);
  b.add(2.96, 1.114, -1.17, 0.125, 0.065, 0.024, 0x318082);
  planter(b, 4.07, 0.97, -1.872, 0.966);
  planter(b, 1.547, 0.404, -2.613, 0.72);
  planter(b, -1.97, 0.404, -2.624, 0.53);
  return scanner;
}

function callButton(b: Blocks, scene: T.Scene, shader: Shader, u: Uniforms) {
  const stand = new Blocks();
  stand.add(0, 0.073, 0, 0.699, 0.113, 0.726, ink);
  stand.add(0, 0.162, 0, 0.617, 0.1, 0.617, brass, GOLD);
  stand.add(0, 0.544, 0, 0.494, 0.693, 0.51, blue);
  for (const s of [-1, 1]) {
    stand.add(s * 0.239, 0.531, 0, 0.066, 0.687, 0.579, ink);
    stand.add(s * 0.205, 0.549, 0.276, 0.04, 0.631, 0.06, brass, GOLD);
  }
  for (let j = 0; j < 6; j++) stand.add(0, 0.412 + j * 0.05, 0.269, 0.26, 0.021, 0.041, shadow);
  stand.add(0, 0.901, 0, 0.744, 0.17, 0.695, steel);
  stand.add(0, 0.825, 0, 0.689, 0.044, 0.682, brass, GOLD);
  stand.add(0, 0.991, 0, 0.766, 0.088, 0.738, shadow);
  for (let i = 0; i < 6; i++) {
    for (let k = 0; k < 3; k++)
      stand.add(-0.35 + i * 0.134 + 0.022 * k, 0.969 + 0.027 * k, 0.381, 0.069, 0.028, 0.032, 0xffb931, GOLD);
  }
  stand.add(0, 1.043, 0, 0.616, 0.079, 0.596, brass, GOLD);
  stand.add(0, 1.094, 0, 0.545, 0.062, 0.534, ink);
  const pedestal = stand.build(scene, shader, 2.015, 0, -0.09, -0.46);
  pedestal.scale.y = 0.913;
  const btn = new Blocks();
  btn.add(0, 0.047, 0, 0.463, 0.12, 0.458, 0xb70919, RED);
  btn.add(0, 0.125, 0, 0.421, 0.067, 0.422, 0xff1122, RED);
  btn.add(0, 0.164, 0, 0.35, 0.03, 0.351, 0xff3433, RED);
  btn.add(-0.073, 0.182, -0.101, 0.11, 0.012, 0.04, 0xff9778, LIT);
  const cap = btn.build(pedestal, shader, 0, 1.125, 0);
  glow(scene, u, [1.956, 1.198, -0.029], 1.17, 0xff2526, 0.39, false);
  return cap;
}

function books(b: Blocks, x: number, y: number, z: number, count: number) {
  for (let i = 0; i < count; i++) {
    const h = 0.287 + rnd() * 0.21;
    b.add(
      x + i * 0.11,
      y + h / 2,
      z,
      0.106,
      h,
      0.3,
      pick([0x348582, 0xa23e25, 0xa46349, 0xd0853b, 0x295379, 0x6d3043]),
    );
    b.add(x + i * 0.11, y + h - 0.084, z + 0.149, 0.085, 0.031, 0.014, gold, GOLD);
  }
}

function backWall(b: Blocks, scene: T.Scene, shader: Shader, u: Uniforms) {
  const wall = new Blocks();
  // Watertight entry hatch and wheel.
  wall.add(0, 1.599, 0, 2.485, 3.198, 0.195, shadow);
  wall.add(0, 1.55, 0.119, 2.33, 3.1, 0.17, brass, GOLD);
  wall.add(0, 1.52, 0.185, 2.213, 3.044, 0.19, ink);
  wall.add(0, 1.47, 0.294, 2.038, 2.939, 0.136, steel);
  wall.add(0, 1.46, 0.37, 1.864, 2.712, 0.06, blue);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    wall.add(0.452 * Math.sin(a), 1.36 + 0.452 * Math.cos(a), 0.47, 0.187, 0.171, 0.131, brass, GOLD);
  }
  for (const s of [-1, 1]) {
    wall.add(0.856 * s, 1.54, 0.409, 0.064, 2.46, 0.082, ink);
    for (let i = 0; i < 7; i++) wall.add(s * 0.861, 0.44 + i * 0.34, 0.461, 0.084, 0.084, 0.053, edge);
    wall.add(s * 1.36, 1.651, 0.173, 0.17, 3.29, 0.171, brass, GOLD);
  }
  wall.add(0, 1.36, 0.466, 0.137, 0.898, 0.111, cedar);
  wall.add(0, 1.36, 0.461, 0.898, 0.137, 0.111, cedar);
  wall.add(0, 1.36, 0.53, 0.284, 0.284, 0.156, gold, GOLD);
  wall.add(0, 2.42, 0.412, 1.09, 0.591, 0.087, ink);
  const plate = ["0100111", "1100101", "0100111", "0100001", "1110111"];
  plate.forEach((row, j) =>
    [...row].forEach((bit, i) => {
      if (bit === "1") wall.add((i - 3) * 0.081, 2.42 + (2 - j) * 0.081, 0.471, 0.083, 0.083, 0.051, 0xffce79, LAMP);
    }),
  );
  wall.add(0, 3.34, 0.176, 1.74, 0.32, 0.37, shadow);
  wall.add(0, 3.327, 0.399, 1.36, 0.14, 0.126, 0xffd477, LAMP);
  for (const side of [-1, 1]) {
    for (const y of [2.17, 3.018]) wall.add(side * 2.89, y, 0.27, 2.417, 0.111, 0.556, oak, WOOD);

    books(wall, side * 2.89 + 0.258, 2.23, 0.24, 5);

    planter(wall, side * 2.89 - 0.65, 2.235, 0.241, 0.56);
    for (let j = 0; j < 3; j++) {
      wall.add(side * 2.89 + j * 0.22 - 0.31, 2.39, 0.232, 0.16, 0.353, 0.163, 0x389eaa);
      wall.add(side * 2.89 + j * 0.22 - 0.31, 2.59, 0.232, 0.093, 0.056, 0.102, brass, GOLD);
    }
    table(wall, side * 2.893, 0, 0.471, 2.38, 0.78, 0.941);
    wall.add(side * 2.893, 0.448, 0.511, 2.198, 0.604, 0.733, walnut, WOOD);
    for (let j = -1; j <= 1; j++) {
      wall.add(side * 2.893 + 0.69 * j, 0.421, 0.877, 0.66, 0.533, 0.058, cedar, WOOD);
      wall.add(side * 2.893 + 0.69 * j, 0.494, 0.943, 0.144, 0.055, 0.111, gold, GOLD);
    }
  }
  const music = keepsakes(wall, scene, shader, u);
  wall.build(scene, shader, 0, 0, 3.96, Math.PI);
  glow(scene, u, [0, 3.31, 3.45], 2.19, 0xffaa33, 0.5);
  // A pair of framed specimen mosaics.
  for (const side of [-1, 1]) {
    const picture = new Blocks();
    picture.add(0, 0, 0, 2.44, 1.656, 0.135, walnut, WOOD);
    picture.add(0, 0, 0.079, 2.34, 1.553, 0.05, brass, GOLD);
    picture.add(0, 0, 0.121, 2.231, 1.44, 0.042, ivory);
    picture.add(0, 0, 0.15, 2.04, 1.29, 0.04, 0x123450);
    const pattern =
      side > 0
        ? [
            "....##...##....",
            "...###...###...",
            "..##.#...#.##..",
            "..##..###..##..",
            "...#.#...#.#...",
            "...#########...",
            "..#.#######.#..",
            ".#.#.#####.#.#.",
            "..#.#.....#.#..",
            "....#.....#....",
          ]
        : [
            "...............",
            ".......##......",
            "......####.....",
            "......#####..#.",
            "..##########.#.",
            "##############.",
            "..##########.#.",
            ".....#####...#.",
            ".....###.......",
            "...............",
          ];
    pattern.forEach((row, j) =>
      [...row].forEach((v, i) => {
        if (v === "#")
          picture.add((i - 7) * 0.115, (4.5 - j) * 0.115, 0.183, 0.115, 0.115, 0.035, side > 0 ? 0xfa8054 : mint);
      }),
    );
    if (side < 0) {
      picture.add(-0.479, -0.053, 0.209, 0.124, 0.128, 0.041, ink);
      picture.add(-0.501, -0.036, 0.236, 0.047, 0.046, 0.017, ivory);
      for (let j = 0; j < 3; j++) {
        picture.add(-0.79 + 0.124 * j, 0.116 + j * 0.117, 0.19, 0.056, 0.057, 0.038, 0x78eff3);
      }
      for (let j = 0; j < 3; j++) picture.add(-0.169 + j * 0.091, -0.137, 0.208, 0.042, 0.182, 0.032, 0x21617c);
    } else {
      for (const j of [-1, 1]) {
        picture.add(j * 0.228, 0.039, 0.207, 0.098, 0.117, 0.036, ivory);
        picture.add(j * 0.227, 0.012, 0.23, 0.064, 0.061, 0.018, ink);
      }
    }
    picture.build(scene, shader, side * 4.44, 2.43, 0.856, (-side * Math.PI) / 2);
    table(b, side * 3.933, 0, 2.23, 1.1, 0.71, 1.28);
    planter(b, side * 3.94, 0.729, 2.346, 1.35, 18);
  }
  return music;
}

export function cabin(scene: T.Scene, u: Uniforms) {
  rnd = randomSource(233);
  const shader = material(u);
  const b = new Blocks();
  architecture(b);
  frame(b);
  hangingPlants(b);
  rug(b);
  bed(b);
  const petCat = cat(scene, shader);
  const toggle = nightstand(b, scene, shader, u);
  const scan = desk(b, scene, shader, u);
  const cap = callButton(b, scene, shader, u);
  const music = backWall(b, scene, shader, u);
  b.build(scene, shader);
  return (t: number, surprise: number, pet: number, playing: boolean) => {
    toggle.rotation.x = (u.power.value - 0.5) * 1.17;
    scan.rotation.z = -t * 1.96;
    cap.position.y = 1.125 - 0.104 * (1 - T.MathUtils.smoothstep(surprise, 0.13, 0.45));
    petCat(t, pet);
    music(t, playing);
  };
}
