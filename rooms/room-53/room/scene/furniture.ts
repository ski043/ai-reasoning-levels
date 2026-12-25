// Bed, armchair, tables, desk, rug, shelves and pictures.

import { ARMCHAIR, BED, BUTTON, CALENDAR, DESK, GLOBE, HALF_D, HALF_W, TABLE } from "../layout.ts";
import { candle, type Context } from "./context.ts";
import { range, type V3 } from "./geo.ts";
import { pillow } from "./shell.ts";

function turnedLeg(ctx: Context, material: string, at: V3, height: number, r: number) {
  ctx.b.lathe(
    material,
    [
      [r * 0.55, 0],
      [r * 0.9, height * 0.06],
      [r * 0.5, height * 0.14],
      [r, height * 0.45],
      [r * 0.6, height * 0.72],
      [r * 1.05, height * 0.78],
      [r * 0.9, height],
    ],
    12,
    { at, chart: false },
  );
}

function rug(ctx: Context) {
  // round: the texture is painted to the circle inside its square
  ctx.b.disc("rug", 1, 72, 0, 1, { at: [TABLE.x, 0.012, TABLE.z + 0.12], scale: [1.72, 1, 1.5], density: 1.35 });
  ctx.b.lathe("rug", [[1, 0.012], [1.004, 0]], 72, { at: [TABLE.x, 0, TABLE.z + 0.12], scale: [1.72, 1, 1.5], chart: false });
}

/** Draped cover: `profile` is its cross-section in (z, y), swept along x. */
function drape(
  ctx: Context,
  material: string,
  x0: number,
  x1: number,
  z: number,
  width: number,
  top: number,
  hang: number,
  seed: number,
) {
  const half = width / 2;
  const r = 0.07;
  const side = top - hang;
  const lengths = [side - r, (Math.PI / 2) * r, width - 2 * r, (Math.PI / 2) * r, side - r];
  const total = lengths.reduce((a, b) => a + b, 0);
  const profile = (s: number): [number, number, number, number] => {
    // returns z, y and the outward direction (nz, ny)
    let d = s;
    if (d <= lengths[0]) return [-half, hang + d, -1, 0];
    d -= lengths[0];
    if (d <= lengths[1]) {
      const a = d / r;
      return [-half + r - Math.cos(a) * r, top - r + Math.sin(a) * r, -Math.cos(a), Math.sin(a)];
    }
    d -= lengths[1];
    if (d <= lengths[2]) return [-half + r + d, top, 0, 1];
    d -= lengths[2];
    if (d <= lengths[3]) {
      const a = d / r;
      return [half - r + Math.sin(a) * r, top - r + Math.cos(a) * r, Math.sin(a), Math.cos(a)];
    }
    d -= lengths[3];
    return [half, top - r - d, 1, 0];
  };
  const ss = [
    ...range(0, lengths[0], 3),
    ...range(lengths[0], lengths[0] + lengths[1], 4).slice(1),
    ...range(lengths[0] + lengths[1], total - lengths[3] - lengths[4], 18).slice(1),
    ...range(total - lengths[3] - lengths[4], total - lengths[4], 4).slice(1),
    ...range(total - lengths[4], total, 3).slice(1),
  ];
  const wrinkle = (x: number, s: number) =>
    Math.sin(x * 9 + s * 4 + seed) * Math.sin(s * 7 - x * 3 + seed * 2) * 0.011 +
    Math.sin(x * 23 + s * 13 + seed) * 0.0035;
  ctx.b.grid(
    material,
    ss,
    range(x0, x1, 20),
    (s, x) => {
      const [pz, py, nz, ny] = profile(s);
      // none where the flap turns into the corner, or the surface folds back on itself
      const hem = Math.sin(x * 13 + seed) * 0.018 * Math.max(0, 1 - s / lengths[0], 1 - (total - s) / lengths[4]);
      const w = wrinkle(x, s);
      return [x, py + ny * w + hem, z + pz + nz * (w + hem * 0.4)];
    },
    total,
    x1 - x0,
    { density: 1.1 },
  );
  // turned ends
  for (const [x, dir] of [[x0, -1], [x1, 1]] as const) {
    ctx.b.grid(
      material,
      ss,
      [0, 1],
      (s, v) => {
        const [pz, py] = profile(s);
        const w = wrinkle(x, s);
        return v ? [x, py + w * 0.5, z + pz] : [x - dir * 0.001, hang, z + pz * 0.985];
      },
      total,
      top - hang,
      { flip: dir > 0, density: 0.6, normal: () => [dir, 0, 0] },
    );
  }
}

function bed(ctx: Context) {
  const { b } = ctx;
  const { x0, x1, z0, z1 } = BED;
  const zc = (z0 + z1) / 2;
  const width = z1 - z0;
  const length = x1 - x0;
  // frame
  for (const z of [z0 + 0.04, z1 - 0.04]) {
    b.box("trim", [length - 0.1, 0.18, 0.07], { at: [(x0 + x1) / 2, 0.26, z], radius: 0.02 });
  }
  b.box("trim", [length - 0.1, 0.05, width - 0.1], { at: [(x0 + x1) / 2, 0.21, zc], faces: "yXx", chart: false });
  // headboard with a gentle arch
  b.box("wainscot", [0.07, 0.9, width], { at: [x1 - 0.04, 0.68, zc], radius: 0.02 });
  b.tube(
    "trim",
    [
      [x1 - 0.04, 1.14, z0 + 0.02],
      [x1 - 0.04, 1.3, z0 + width * 0.25],
      [x1 - 0.04, 1.37, zc],
      [x1 - 0.04, 1.3, z1 - width * 0.25],
      [x1 - 0.04, 1.14, z1 - 0.02],
    ],
    0.042,
    30,
    10,
    { caps: true, density: 1 },
  );
  b.grid(
    "wainscot",
    range(0, 1, 20),
    [0, 1],
    (u, v) => [x1 - 0.075, 1.12 + v * Math.sin(u * Math.PI) * 0.25, z0 + 0.02 + u * (width - 0.04)],
    width,
    0.25,
    { normal: () => [-1, 0, 0] },
  );
  for (const z of [z0 + 0.03, z1 - 0.03]) {
    b.box("trim", [0.11, 1.2, 0.11], { at: [x1 - 0.06, 0.6, z], radius: 0.02 });
    b.sphere("brass", 0.062, 14, 10, { at: [x1 - 0.06, 1.25, z], chart: false });
    b.box("trim", [0.11, 0.66, 0.11], { at: [x0 + 0.04, 0.33, z], radius: 0.02 });
    b.sphere("brass", 0.05, 14, 10, { at: [x0 + 0.04, 0.71, z], chart: false });
  }
  b.box("wainscot", [0.05, 0.36, width - 0.14], { at: [x0 + 0.04, 0.36, zc], radius: 0.016 });
  b.box("trim", [0.075, 0.06, width - 0.1], { at: [x0 + 0.04, 0.56, zc], radius: 0.022 });
  // mattress and covers
  b.box("linen", [length - 0.14, 0.22, width - 0.12], {
    at: [(x0 + x1) / 2 - 0.01, 0.42, zc],
    radius: 0.07,
    density: 0.7,
  });
  drape(ctx, "plaid", x0 + 0.1, x1 - 0.62, zc, width + 0.02, 0.565, 0.24, 1.3);
  drape(ctx, "linen", x1 - 0.66, x1 - 0.5, zc, width + 0.035, 0.6, 0.32, 4.1);
  drape(ctx, "knit", x0 + 0.2, x0 + 0.62, zc, width + 0.075, 0.597, 0.34, 7.7);

  const pz = [zc - 0.4, zc + 0.4];
  pz.forEach((z, i) => {
    const at: V3 = [x1 - 0.23, 0.78, z];
    b.object(`pillow_bed_${i}`, at, () => pillow(ctx, "linen", 0.68, 0.46, 0.2, at, [-0.12, -Math.PI / 2 + (i ? -0.05 : 0.07), 0.0]));
  });
  const red: V3 = [x1 - 0.42, 0.72, zc - 0.1];
  b.object("pillow_bed_red", red, () => pillow(ctx, "velvetRed", 0.36, 0.34, 0.14, red, [-0.3, -Math.PI / 2 + 0.2, 0.1]));
}

function lamp(ctx: Context, at: V3) {
  const { b, lights } = ctx;
  const [x, y, z] = at;
  b.lathe("brass", [[0.11, 0], [0.11, 0.015], [0.04, 0.035], [0.022, 0.1], [0.05, 0.15], [0.02, 0.2], [0.012, 0.31]], 18, {
    at,
    chart: false,
  });
  const profile: [number, number][] = [[0.17, 0.26], [0.105, 0.47]];
  b.lathe("shade", profile, 28, { at, density: 1.4 });
  b.lathe("shade", [...profile].reverse().map(([r, h]) => [r - 0.004, h] as [number, number]), 28, { at, density: 1 });
  b.sphere("bulbGlass", 0.03, 10, 8, { at: [x, y + 0.35, z], chart: false });
  for (const h of [0.263, 0.467]) {
    const rr = h < 0.3 ? 0.17 : 0.107;
    b.tube(
      "rope",
      range(0, Math.PI * 2, 14).slice(0, 14).map((a) => [x + Math.cos(a) * rr, y + h, z + Math.sin(a) * rr] as V3),
      0.005,
      30,
      5,
      { closed: true, chart: false },
    );
  }
  lights.push({ type: "sphere", group: 1, pos: [x, y + 0.355, z], radius: 0.035, color: [1.15, 0.68, 0.32] });
}

/** A little brass wall lamp; `yaw` turns it to face into the room. */
function sconce(ctx: Context, at: V3, yaw: number, power = 1) {
  const { b, lights } = ctx;
  const [x, y, z] = at;
  const ox = Math.sin(yaw);
  const oz = Math.cos(yaw);
  const out = (d: number, h: number): V3 => [x + ox * d, y + h, z + oz * d];
  b.lathe("brass", [[0.055, 0], [0.05, 0.012], [0.02, 0.022], [0.001, 0.026]], 16, {
    at,
    // (Euler XYZ: only a z turn after the x turn points the plate out of any wall)
    rot: [Math.PI / 2, 0, -yaw],
    chart: false,
  });
  b.tube("brass", [out(0.015, 0), out(0.08, -0.035), out(0.14, -0.015), out(0.15, 0.04)], 0.007, 14, 6, { chart: false });
  const foot = out(0.15, 0.04);
  b.cylinder("brass", 0.022, 0.012, 0.022, 10, { at: foot, chart: false });
  const profile: [number, number][] = [[0.085, 0.045], [0.05, 0.155]];
  b.lathe("shade", profile, 20, { at: foot, density: 1.2 });
  b.lathe("shade", [...profile].reverse().map(([r, h]) => [r - 0.003, h] as [number, number]), 20, { at: foot, density: 1 });
  b.sphere("bulbGlass", 0.018, 8, 6, { at: out(0.15, 0.135), chart: false });
  lights.push({ type: "sphere", group: 1, pos: out(0.15, 0.14), radius: 0.025, color: [0.62 * power, 0.37 * power, 0.17 * power] });
}

function nightstands(ctx: Context) {
  const { b } = ctx;
  const x = HALF_W - 0.28;
  for (const [i, z] of [BED.z0 - 0.27, BED.z1 + 0.27].entries()) {
    b.box("wainscot", [0.46, 0.4, 0.44], { at: [x, 0.36, z], radius: 0.014 });
    b.box("trim", [0.52, 0.035, 0.5], { at: [x, 0.577, z], radius: 0.012 });
    b.box("trim", [0.02, 0.14, 0.34], { at: [x - 0.235, 0.45, z], radius: 0.008 });
    b.sphere("brass", 0.018, 10, 8, { at: [x - 0.256, 0.45, z], chart: false });
    for (const dx of [-0.19, 0.19]) {
      for (const dz of [-0.18, 0.18]) turnedLeg(ctx, "trim", [x + dx, 0, z + dz], 0.17, 0.026);
    }
    lamp(ctx, [x + 0.06, 0.594, z]);
    if (i === 0) {
      const at: V3 = [x - 0.12, 0.64, z + 0.05];
      b.object("books", at, () => {
        ["leatherBlue", "leatherRed", "leatherGreen"].forEach((m, k) => {
          const y = 0.615 + k * 0.04;
          const yaw = [0.15, -0.2, 0.08][k];
          b.box(m, [0.15, 0.038, 0.21], { at: [x - 0.12, y, z + 0.05], rot: [0, yaw, 0], radius: 0.006, chart: false });
          b.box("paper", [0.146, 0.028, 0.19], { at: [x - 0.128, y, z + 0.05], rot: [0, yaw, 0], radius: 0.002, chart: false });
        });
      });
    } else {
      const at: V3 = [x - 0.13, 0.65, z - 0.03];
      b.object("mug", at, () => mug(ctx, [x - 0.13, 0.595, z - 0.03], "ceramicRed"));
    }
  }
}

export function mug(ctx: Context, at: V3, material: string) {
  const { b, rand } = ctx;
  const [x, y, z] = at;
  b.lathe(material, [[0.001, 0], [0.036, 0.002], [0.042, 0.09], [0.037, 0.093], [0.035, 0.015]], 20, { at, chart: false });
  b.disc("cocoa", 0.0355, 20, 0.08, 1, { at, chart: false });
  b.tube(material, [[x + 0.038, y + 0.075, z], [x + 0.07, y + 0.066, z], [x + 0.066, y + 0.03, z], [x + 0.037, y + 0.022, z]], 0.006, 12, 6, { chart: false });
  for (let i = 0; i < 3; i++) {
    b.box("ceramicWhite", [0.014, 0.012, 0.014], {
      at: [x + rand.range(-0.015, 0.015), y + 0.085, z + rand.range(-0.015, 0.015)],
      rot: [0, rand.range(0, 3), rand.range(-0.3, 0.3)],
      radius: 0.004,
      chart: false,
    });
  }
}

function armchair(ctx: Context) {
  const { b } = ctx;
  b.object("armchair", [ARMCHAIR.x, 0.45, ARMCHAIR.z], () => {
    b.group({ at: [ARMCHAIR.x, 0, ARMCHAIR.z], rot: [0, ARMCHAIR.yaw, 0] }, () => {
      // local +z is the direction the chair faces
      b.box("velvetGreen", [0.76, 0.2, 0.72], { at: [0, 0.3, 0], radius: 0.05, segments: 4 });
      b.box("velvetGreen", [0.6, 0.13, 0.62], { at: [0, 0.45, 0.04], radius: 0.058, segments: 5 });
      b.box("velvetGreen", [0.74, 0.8, 0.18], { at: [0, 0.79, -0.31], rot: [-0.14, 0, 0], radius: 0.085, segments: 5 });
      b.box("velvetGreen", [0.56, 0.52, 0.09], { at: [0, 0.82, -0.215], rot: [-0.14, 0, 0], radius: 0.045, segments: 5 });
      for (const s of [-1, 1]) {
        b.box("velvetGreen", [0.12, 0.46, 0.27], { at: [s * 0.36, 0.95, -0.22], rot: [-0.14, s * 0.22, 0], radius: 0.055, segments: 3 });
        b.box("velvetGreen", [0.12, 0.3, 0.68], { at: [s * 0.385, 0.46, 0.02], radius: 0.035 });
        b.tube("velvetGreen", [[s * 0.405, 0.625, -0.24], [s * 0.405, 0.625, 0.34]], 0.082, 4, 14, { caps: true });
        b.disc("brass", 0.02, 10, 0, 1, { at: [s * 0.405, 0.625, 0.423], rot: [Math.PI / 2, 0, 0], chart: false });
        for (const z of [-0.29, 0.3]) turnedLeg(ctx, "trim", [s * 0.32, 0, z], 0.21, 0.034);
      }
      for (let i = 0; i < 13; i++) {
        b.sphere("brass", 0.009, 6, 5, { at: [-0.36 + i * 0.06, 0.235, 0.362], chart: false });
      }
      // a knitted throw over the arm nearest the room
      b.group({ at: [-0.41, 0, 0], rot: [0, Math.PI / 2, 0] }, () => {
        drape(ctx, "knit", -0.14, 0.12, 0, 0.19, 0.716, 0.42, 2.2);
      });
    });
  });
  const c = Math.cos(ARMCHAIR.yaw);
  const s = Math.sin(ARMCHAIR.yaw);
  const local = (x: number, y: number, z: number): V3 => [ARMCHAIR.x + x * c + z * s, y, ARMCHAIR.z - x * s + z * c];
  const at = local(0.05, 0.69, -0.14);
  b.object("pillow_chair", at, () => pillow(ctx, "plaid", 0.38, 0.36, 0.14, at, [-0.25, ARMCHAIR.yaw, 0.12]));
}

function santasSnack(ctx: Context) {
  const { b, rand } = ctx;
  const x = -1.72;
  const z = 1.86;
  b.lathe("trim", [[0.001, 0.56], [0.25, 0.56], [0.262, 0.575], [0.25, 0.592], [0.001, 0.594]], 28, { at: [x, 0, z] });
  turnedLeg(ctx, "trim", [x, 0.07, z], 0.49, 0.045);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    b.tube("trim", [[x, 0.12, z], [x + Math.cos(a) * 0.12, 0.08, z + Math.sin(a) * 0.12], [x + Math.cos(a) * 0.19, 0.012, z + Math.sin(a) * 0.19]], 0.018, 8, 6, { caps: true, chart: false });
  }
  const y = 0.595;
  b.lathe("ceramicWhite", [[0.001, 0.004], [0.075, 0.005], [0.105, 0.018], [0.11, 0.018], [0.08, 0.002], [0.001, 0]].reverse() as [number, number][], 26, { at: [x + 0.05, y, z - 0.04], chart: false });
  const cx = x + 0.05;
  const cz = z - 0.04;
  b.object("cookies", [cx, y + 0.02, cz], () => {
    for (const [dx, dy, dz] of [[-0.035, 0.012, 0.012], [0.035, 0.012, 0.015], [0, 0.028, -0.022]]) {
      b.sphere("cookie", 0.036, 14, 6, { at: [cx + dx, y + dy, cz + dz], scale: [1, 0.24, 1], chart: false });
      for (let i = 0; i < 6; i++) {
        b.sphere("chocolate", 0.005, 5, 4, {
          at: [cx + dx + rand.range(-0.022, 0.022), y + dy + 0.008, cz + dz + rand.range(-0.022, 0.022)],
          chart: false,
        });
      }
    }
  });
  b.object("milk", [x - 0.12, y + 0.06, z - 0.02], () => {
    b.cylinder("milk", 0.03, 0.035, 0.12, 16, { at: [x - 0.12, y + 0.06, z - 0.02], chart: false });
  });
  b.object("carrot", [x, y + 0.02, z + 0.12], () => {
    b.tube("carrot", [[x - 0.09, y + 0.016, z + 0.11], [x + 0.09, y + 0.012, z + 0.14]], (t) => 0.018 * (1 - t) + 0.002, 8, 8, { caps: true, chart: false });
    for (let i = 0; i < 4; i++) {
      b.tube("feltGreen", [[x - 0.095, y + 0.018, z + 0.11], [x - 0.14, y + 0.03 + i * 0.006, z + 0.09 + i * 0.015]], 0.003, 4, 4, { chart: false });
    }
  });
  b.quad("santaNote", 0.13, 0.1, { at: [x - 0.06, y + 0.003, z + 0.03], rot: [-Math.PI / 2, 0, 0.35], density: 3 });
}

function centreTable(ctx: Context) {
  const { b } = ctx;
  const { x, z, height: h, radius: r } = TABLE;
  b.lathe("trim", [[0.001, h - 0.055], [r - 0.03, h - 0.055], [r, h - 0.03], [r - 0.006, h - 0.008], [r - 0.025, h], [0.001, h]], 48, {
    at: [x, 0, z],
    sharp: false,
    density: 1.3,
  });
  b.lathe("wainscot", [[0.11, 0.1], [0.14, 0.14], [0.07, 0.2], [0.05, 0.28], [0.095, 0.42], [0.06, 0.6], [0.055, 0.66], [0.16, h - 0.055]], 22, {
    at: [x, 0, z],
  });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    b.tube("trim", [[x + dx * 0.05, 0.2, z + dz * 0.05], [x + dx * 0.2, 0.11, z + dz * 0.2], [x + dx * 0.34, 0.03, z + dz * 0.34]], (t) => 0.04 - 0.012 * t, 12, 9, { caps: true, chart: false });
  }
  // a red cloth under the globe
  b.disc("velvetRed", 0.34, 40, h + 0.002, 1, { at: [GLOBE.x, 0, GLOBE.z], density: 1.8 });
  b.tube(
    "rope",
    range(0, Math.PI * 2, 20).slice(0, 20).map((a) => [GLOBE.x + Math.cos(a) * 0.34, h + 0.004, GLOBE.z + Math.sin(a) * 0.34] as V3),
    0.0045,
    64,
    5,
    { closed: true, chart: false },
  );
  // the globe's turned base
  const g: V3 = [GLOBE.x, h + 0.002, GLOBE.z];
  b.lathe("wainscot", [[0.001, 0], [0.2, 0], [0.205, 0.018], [0.18, 0.03], [0.165, 0.052], [0.175, 0.07], [0.145, 0.092], [0.118, 0.09], [0.001, 0.05]], 40, {
    at: g,
    density: 1.6,
  });
  for (const [rr, yy] of [[0.146, 0.091], [0.167, 0.053]]) {
    b.tube("brass", range(0, Math.PI * 2, 20).slice(0, 20).map((a) => [g[0] + Math.cos(a) * rr, g[1] + yy, g[2] + Math.sin(a) * rr] as V3), 0.0075, 60, 6, { closed: true, chart: false });
  }

  // the red button on its brass plinth
  const bp: V3 = [BUTTON.x, BUTTON.y, BUTTON.z];
  b.lathe("brass", [[0.001, 0], [0.1, 0], [0.1, 0.012], [0.082, 0.02], [0.082, 0.045], [0.068, 0.052], [0.058, 0.052]], 36, { at: bp, chart: false, sharp: true });
  b.disc("lacquerBlack", 0.06, 36, 0.05, 1, { at: bp, chart: false });
  b.object("button_cap", [bp[0], bp[1] + 0.06, bp[2]], () => {
    b.lathe("buttonRed", [[0.052, 0.05], [0.052, 0.068], [0.048, 0.082], [0.036, 0.093], [0.018, 0.1], [0.001, 0.102]], 36, { at: bp, chart: false });
  });
  // the plea, engraved
  b.group({ at: [BUTTON.x, BUTTON.y + 0.022, BUTTON.z + 0.145], rot: [-0.85, 0, 0] }, () => {
    b.box("brass", [0.19, 0.062, 0.006], { at: [0, 0, -0.004], radius: 0.002, chart: false });
    b.quad("plaqueButton", 0.182, 0.055, { density: 4 });
  });
  // a welcome card, standing
  b.group({ at: [TABLE.x - 0.33, TABLE.height + 0.072, TABLE.z + 0.24], rot: [0, -0.32, 0] }, () => {
    b.object("note_card", [0, 0, 0], () => {
      b.group({ rot: [-0.24, 0, 0] }, () => {
        b.quad("noteCard", 0.19, 0.14, { at: [0, 0, 0.002], density: 4 });
        b.quad("paper", 0.19, 0.14, { rot: [0, Math.PI, 0], chart: false });
      });
    });
  });
}

function frontDesk(ctx: Context) {
  const { b } = ctx;
  const { x, z, width: w, depth: d, height: h } = DESK;
  b.box("wainscot", [w, 0.045, d], { at: [x, h - 0.022, z], radius: 0.012 });
  b.box("trim", [w - 0.1, 0.11, d - 0.08], { at: [x, h - 0.1, z], radius: 0.008 });
  b.box("wainscot", [w * 0.55, 0.075, 0.02], { at: [x, h - 0.1, z + d / 2 - 0.035], radius: 0.006 });
  b.sphere("brass", 0.016, 10, 8, { at: [x, h - 0.1, z + d / 2 - 0.015], chart: false });
  for (const dx of [-w / 2 + 0.07, w / 2 - 0.07]) {
    for (const dz of [-d / 2 + 0.07, d / 2 - 0.07]) turnedLeg(ctx, "trim", [x + dx, 0, z + dz], h - 0.15, 0.033);
  }

  // rotary telephone
  const tx = x - 0.3;
  const tz = z - 0.06;
  b.object("phone", [tx, h + 0.07, tz], () => {
    b.group({ at: [tx, h, tz], rot: [0, 0.3, 0] }, () => {
      b.box("lacquerBlack", [0.24, 0.05, 0.19], { at: [0, 0.028, 0], radius: 0.022 });
      b.box("lacquerBlack", [0.2, 0.075, 0.12], { at: [0, 0.075, -0.02], rot: [0.22, 0, 0], radius: 0.035 });
      b.disc("dial", 0.055, 32, 0, 1, { at: [0, 0.106, 0.045], rot: [0.62, 0, 0], density: 4 });
      for (const s of [-1, 1]) b.cylinder("brass", 0.012, 0.012, 0.035, 8, { at: [s * 0.062, 0.122, -0.04], chart: false });
      b.tube("lacquerBlack", [[-0.105, 0.155, -0.04], [-0.05, 0.19, -0.04], [0.05, 0.19, -0.04], [0.105, 0.155, -0.04]], 0.017, 18, 9, { chart: false });
      for (const s of [-1, 1]) {
        b.cylinder("lacquerBlack", 0.033, 0.026, 0.045, 14, { at: [s * 0.11, 0.152, -0.04], rot: [0, 0, s * 0.35], chart: false });
      }
    });
  });

  // guest book, lying open
  const bx = x + 0.06;
  const bz = z + 0.05;
  b.object("guestbook", [bx, h + 0.04, bz], () => {
    b.group({ at: [bx, h, bz], rot: [0, -0.06, 0] }, () => {
      b.box("leatherRed", [0.44, 0.016, 0.31], { at: [0, 0.008, 0], radius: 0.005 });
      for (const s of [-1, 1]) {
        b.grid(
          "pages",
          range(0, 0.205, 10),
          [0.14, -0.14],
          (u, v) => [s > 0 ? u : u - 0.205, 0.02 + Math.pow(Math.sin(((s > 0 ? u : 0.205 - u) / 0.205) * Math.PI * 0.86), 0.6) * 0.024, v],
          0.205,
          0.28,
          { density: 3.5 },
        );
      }
      b.box("paper", [0.405, 0.018, 0.282], { at: [0, 0.022, 0], radius: 0.004, faces: "XxZz", chart: false });
      b.tube("ribbonRed", [[0.004, 0.048, -0.14], [0.008, 0.046, 0.05], [0.014, 0.036, 0.165], [0.018, 0.004, 0.19]], 0.004, 14, 4, { chart: false });
    });
    // a quill, ready
    b.tube("ceramicWhite", [[bx + 0.16, h + 0.052, bz + 0.1], [bx + 0.25, h + 0.09, bz - 0.02], [bx + 0.3, h + 0.17, bz - 0.1]], 0.0035, 10, 5, { chart: false });
    b.sphere("ceramicWhite", 0.05, 10, 8, { at: [bx + 0.285, h + 0.145, bz - 0.075], scale: [0.16, 1.15, 0.42], rot: [-0.7, 0, -0.55], chart: false });
  });
  b.cylinder("lacquerBlack", 0.028, 0.032, 0.05, 14, { at: [x + 0.37, h + 0.025, z - 0.14], chart: false });

  // service bell
  const sx = x + 0.37;
  const sz = z + 0.12;
  b.object("bell", [sx, h + 0.04, sz], () => {
    b.cylinder("trim", 0.055, 0.058, 0.012, 24, { at: [sx, h + 0.006, sz], chart: false });
    b.lathe("brass", [[0.05, 0.012], [0.048, 0.03], [0.036, 0.047], [0.018, 0.056], [0.001, 0.058]], 24, { at: [sx, h, sz], chart: false });
    b.cylinder("silver", 0.006, 0.006, 0.016, 8, { at: [sx, h + 0.064, sz], chart: false });
    b.sphere("silver", 0.011, 10, 8, { at: [sx, h + 0.074, sz], chart: false });
  });

  // sign and candle
  b.group({ at: [x + 0.02, h + 0.032, z - 0.2], rot: [-0.12, 0, 0] }, () => {
    b.box("brass", [0.27, 0.066, 0.012], { at: [0, 0, -0.008], radius: 0.003, chart: false });
    b.quad("deskSign", 0.26, 0.058, { at: [0, 0, -0.001], density: 3.5 });
  });
  b.cylinder("brass", 0.045, 0.052, 0.012, 16, { at: [x - 0.42, h + 0.006, z + 0.16], chart: false });
  candle(ctx, [x - 0.42, h + 0.012, z + 0.16], 0.14, 0.022, { light: 0.085 });

  // the wall calendar above (its face shows the real availability)
  const { x: cx, y: cy, z: cz, width: cw, height: ch } = CALENDAR;
  b.box("trim", [cw + 0.07, ch + 0.07, 0.022], { at: [cx, cy, cz - 0.006], radius: 0.008, faces: "XxYyZ" });
  b.quad("calendarFace", cw, ch, { at: [cx, cy, cz + 0.007], density: 2.6 });
  b.sphere("brass", 0.014, 8, 6, { at: [cx, cy + ch / 2 + 0.055, cz + 0.01], chart: false });
  b.tube("rope", [[cx - 0.14, cy + ch / 2 + 0.02, cz], [cx, cy + ch / 2 + 0.055, cz + 0.008], [cx + 0.14, cy + ch / 2 + 0.02, cz]], 0.003, 8, 4, { chart: false });
}

function painting(ctx: Context, material: string, at: V3, w: number, h: number, yaw: number) {
  const { b } = ctx;
  b.group({ at, rot: [0, yaw, 0] }, () => {
    b.quad(material, w, h, { at: [0, 0, 0.022], density: 1.4 });
    for (const s of [-1, 1]) {
      b.box("gold", [w + 0.09, 0.05, 0.045], { at: [0, s * (h / 2 + 0.022), 0.022], radius: 0.018, chart: false });
      b.box("gold", [0.05, h + 0.09, 0.045], { at: [s * (w / 2 + 0.022), 0, 0.022], radius: 0.018, chart: false });
      for (const t of [-1, 1]) b.sphere("gold", 0.032, 10, 8, { at: [s * (w / 2 + 0.022), t * (h / 2 + 0.022), 0.03], chart: false });
    }
  });
}

function bookshelf(ctx: Context) {
  const { b, rand } = ctx;
  // on the south wall, to the right of the room as you look back at it
  const cx = 2.25;
  const w = 1.5;
  const d = 0.26;
  const z = HALF_D - d / 2;
  b.box("wainscot", [0.045, 1.9, d], { at: [cx - w / 2, 0.95, z], radius: 0.008 });
  b.box("wainscot", [0.045, 1.9, d], { at: [cx + w / 2, 0.95, z], radius: 0.008 });
  b.box("trim", [w + 0.11, 0.06, d + 0.04], { at: [cx, 1.93, z - 0.01], radius: 0.018 });
  b.box("trim", [w, 0.045, 0.012], { at: [cx, 0.98, HALF_D - 0.012], chart: false });
  const colours = ["leatherRed", "leatherGreen", "leatherBlue", "leatherRed", "trim", "velvetRed", "paper"];
  for (const y of [0.1, 0.55, 1.0, 1.45]) {
    b.box("wainscot", [w - 0.045, 0.035, d], { at: [cx, y, z], radius: 0.006 });
    let x = cx - w / 2 + 0.05;
    while (x < cx + w / 2 - 0.09) {
      if (rand.next() < 0.08) {
        x += rand.range(0.06, 0.12);
        continue;
      }
      const bw = rand.range(0.026, 0.055);
      const bh = rand.range(0.22, 0.36);
      const lean = rand.next() < 0.08 ? 0.14 : 0;
      const m = rand.pick(colours);
      b.box(m, [bw, bh, d - 0.07], { at: [x + bw / 2 + lean * bh * 0.5, y + 0.018 + bh / 2, z - 0.01], rot: [0, 0, -lean], radius: 0.006, chart: false });
      b.box("ribbonGold", [bw * 0.92, 0.008, 0.002], { at: [x + bw / 2 + lean * bh * 0.3, y + 0.018 + bh * 0.76, z - 0.01 - (d - 0.07) / 2], rot: [0, 0, -lean], chart: false, faces: "z" });
      x += bw + 0.004 + lean * bh;
    }
  }
  // on top: a small wooden train
  b.group({ at: [cx - 0.3, 1.96, z - 0.01] }, () => {
    for (const [i, m] of ["ceramicRed", "leatherGreen", "leatherBlue"].entries()) {
      const x = i * 0.19;
      b.box(m, [0.14, 0.07, 0.085], { at: [x, 0.065, 0], radius: 0.014, chart: false });
      for (const wx of [-0.045, 0.045]) {
        b.cylinder("beam", 0.025, 0.025, 0.11, 10, { at: [x + wx, 0.028, 0], rot: [Math.PI / 2, 0, 0], chart: false });
      }
    }
    b.cylinder("lacquerBlack", 0.02, 0.028, 0.07, 10, { at: [-0.04, 0.135, 0], chart: false });
    b.box("trim", [0.06, 0.07, 0.08], { at: [0.04, 0.135, 0], radius: 0.01, chart: false });
  });
}

function santaHat(ctx: Context) {
  const { b } = ctx;
  // off the centre line: the camera leaves along it when the red button is pressed
  const at: V3 = [-0.82, 1.66, HALF_D - 0.085];
  // the peg shows above the cloth, so it is clear what holds the hat up
  b.object("cutaway_south", [0, 0, HALF_D], () => {
    b.cylinder("brass", 0.014, 0.014, 0.13, 9, { at: [at[0] + 0.01, at[1] + 0.2, HALF_D - 0.065], rot: [Math.PI / 2, 0, 0], chart: false });
    b.sphere("brass", 0.026, 12, 9, { at: [at[0] + 0.01, at[1] + 0.2, HALF_D - 0.135], chart: false });
  });
  b.object("cutaway_santahat", at, () => {
    b.tube("feltRed", [[at[0], at[1] - 0.06, at[2]], [at[0], at[1] + 0.1, at[2]], [at[0] - 0.06, at[1] + 0.17, at[2]], [at[0] - 0.17, at[1] + 0.05, at[2]]], (t) => 0.12 * Math.pow(1 - t, 0.8) + 0.012, 24, 16, { chart: false, scale: 1 });
    b.tube("fur", range(0, Math.PI * 2, 14).slice(0, 14).map((a) => [at[0] + Math.cos(a) * 0.118, at[1] - 0.065, at[2] + Math.sin(a) * 0.052] as V3), 0.038, 36, 12, { closed: true, chart: false });
    b.sphere("fur", 0.042, 12, 9, { at: [at[0] - 0.175, at[1] + 0.03, at[2]], chart: false });
  });
}

export function buildFurniture(ctx: Context): void {
  rug(ctx);
  bed(ctx);
  nightstands(ctx);
  armchair(ctx);
  sconce(ctx, [-HALF_W, 1.72, 1.55], Math.PI / 2, 1.5);
  // over the reservation desk
  sconce(ctx, [-3.2, 1.72, -HALF_D], 0, 1.2);
  santasSnack(ctx);
  centreTable(ctx);
  frontDesk(ctx);
  painting(ctx, "paintingPorter", [-HALF_W + 0.01, 1.78, -2.2], 0.56, 0.74, Math.PI / 2);
  painting(ctx, "paintingMountain", [HALF_W - 0.01, 1.86, (BED.z0 + BED.z1) / 2], 1.2, 0.74, -Math.PI / 2);
  ctx.b.object("cutaway_south", [0, 0, HALF_D], () => {
    painting(ctx, "paintingRoom", [0.82, 1.68, HALF_D - 0.01], 0.82, 0.6, Math.PI);
    bookshelf(ctx);
    sconce(ctx, [-0.45, 1.78, HALF_D], Math.PI);
    sconce(ctx, [-2.8, 1.75, HALF_D], Math.PI, 1.5);
    sconce(ctx, [1.38, 1.78, HALF_D], Math.PI);
  });
  santaHat(ctx);
}
