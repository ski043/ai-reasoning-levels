// The stone fireplace on the west wall and everything on its mantel.

import { FIREPLACE, HALF_W, HEIGHT } from "../layout.ts";
import { candle, type Context } from "./context.ts";
import { garland, wreath } from "./foliage.ts";
import type { V3 } from "./geo.ts";

const FRONT = -HALF_W + FIREPLACE.depth; // x of the chimney breast's face
const ZC = FIREPLACE.z;
const Z0 = ZC - FIREPLACE.width / 2;
const Z1 = ZC + FIREPLACE.width / 2;
const OPEN = { z0: ZC - 0.52, z1: ZC + 0.52, y0: 0.09, y1: 0.93 };
const MANTEL_Y = 1.45;

function breast(ctx: Context) {
  const { b, rand } = ctx;
  // mortar core: front face around the opening, then the two sides
  // (u runs towards -z so that the face looks towards +x)
  const face = (za: number, zb: number, y0: number, y1: number) =>
    b.grid("mortar", [-zb, -za], [y0, y1], (u, y) => [FRONT, y, -u], zb - za, y1 - y0, {
      normal: () => [1, 0, 0],
      density: 0.45,
    });
  face(Z0, OPEN.z0, 0, HEIGHT);
  face(OPEN.z1, Z1, 0, HEIGHT);
  face(OPEN.z0, OPEN.z1, OPEN.y1, HEIGHT);
  face(OPEN.z0, OPEN.z1, 0, OPEN.y0);
  b.grid("mortar", [-HALF_W, FRONT], [0, HEIGHT], (x, y) => [x, y, Z1], FIREPLACE.depth, HEIGHT, {
    normal: () => [0, 0, 1],
    density: 0.45,
  });
  b.grid("mortar", [-FRONT, HALF_W], [0, HEIGHT], (u, y) => [-u, y, Z0], FIREPLACE.depth, HEIGHT, {
    normal: () => [0, 0, -1],
    density: 0.45,
  });

  // individual stones, laid in courses
  const stone = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => {
    if (sx < 0.05 || sy < 0.05 || sz < 0.05) return;
    const material = rand.pick(["stoneA", "stoneA", "stoneB", "stoneC"]);
    b.box(material, [sx, sy, sz], {
      at: [cx, cy, cz],
      rot: [rand.range(-0.012, 0.012), rand.range(-0.012, 0.012), rand.range(-0.012, 0.012)],
      radius: 0.028,
      density: 0.85,
      uvOffset: [rand.range(0, 4), rand.range(0, 4)],
    });
  };
  const course = (z0: number, z1: number, y: number, h: number) => {
    let z = z0;
    while (z < z1 - 0.01) {
      let w = rand.range(0.2, 0.46);
      if (z1 - (z + w) < 0.16) w = z1 - z;
      const d = rand.range(0.055, 0.095);
      stone(FRONT + d / 2 - 0.028, y + h / 2, z + w / 2, d, h - 0.022, w - 0.022);
      z += w;
    }
  };
  let y = 0.08;
  while (y < HEIGHT - 0.01) {
    let h = rand.range(0.16, 0.25);
    if (y < OPEN.y1 && y + h > OPEN.y1 - 0.08) h = OPEN.y1 - y;
    if (HEIGHT - (y + h) < 0.12) h = HEIGHT - y;
    if (y < OPEN.y1 - 0.01) {
      course(Z0, OPEN.z0, y, h);
      course(OPEN.z1, Z1, y, h);
    } else {
      course(Z0, Z1, y, h);
    }
    // the sides of the breast
    for (const [z, sign] of [[Z0, -1], [Z1, 1]] as const) {
      const split = rand.range(0.4, 0.6);
      let x = -HALF_W;
      for (const w of [FIREPLACE.depth * split, FIREPLACE.depth * (1 - split)]) {
        const d = rand.range(0.04, 0.06);
        stone(x + w / 2, y + h / 2, z + sign * (d / 2 - 0.022), w - 0.02, h - 0.022, d);
        x += w;
      }
    }
    y += h;
  }
  // lintel
  b.box("stoneC", [0.14, 0.17, OPEN.z1 - OPEN.z0 + 0.24], {
    at: [FRONT + 0.035, OPEN.y1 + 0.07, ZC],
    radius: 0.035,
    density: 1,
  });
}

function firebox(ctx: Context) {
  const { b, rand, lights } = ctx;
  const back = -HALF_W + 0.04;
  const { z0, z1, y0, y1 } = OPEN;
  const w = z1 - z0;
  const d = FRONT - back;
  b.grid("soot", [-z1, -z0], [y0, y1], (u, y) => [back, y, -u], w, y1 - y0, { normal: () => [1, 0, 0] });
  b.grid("soot", [back, FRONT], [y0, y1], (x, y) => [x, y, z0], d, y1 - y0, { normal: () => [0, 0, 1] });
  b.grid("soot", [-FRONT, -back], [y0, y1], (u, y) => [-u, y, z1], d, y1 - y0, { normal: () => [0, 0, -1] });
  b.grid("soot", [back, FRONT], [z0, z1], (x, z) => [x, y1, z], d, w, { normal: () => [0, -1, 0] });
  b.grid("soot", [back, FRONT], [-z1, -z0], (x, u) => [x, y0, -u], d, w, { normal: () => [0, 1, 0] });

  // hearth slab
  b.box("stoneB", [FIREPLACE.depth + 0.36, 0.085, FIREPLACE.width + 0.24], {
    at: [-HALF_W + (FIREPLACE.depth + 0.36) / 2, 0.042, ZC],
    faces: "XyYzZ",
    radius: 0.02,
  });

  // grate and andirons
  for (let i = 0; i < 6; i++) {
    b.box("iron", [0.3, 0.014, 0.016], { at: [back + 0.21, 0.135, ZC - 0.25 + i * 0.1], chart: false });
  }
  for (const z of [ZC - 0.3, ZC + 0.3]) {
    b.box("iron", [0.34, 0.02, 0.022], { at: [back + 0.21, 0.125, z], chart: false });
    b.box("iron", [0.022, 0.25, 0.022], { at: [back + 0.37, 0.22, z], chart: false });
    b.sphere("brass", 0.03, 10, 8, { at: [back + 0.37, 0.36, z], chart: false });
  }

  const log = (at: V3, length: number, radius: number, yaw: number, roll: number) => {
    b.group({ at, rot: [0, yaw, roll] }, () => {
      b.cylinder("bark", radius, radius * 0.92, length, 11, {
        rot: [Math.PI / 2, 0, 0],
        chart: false,
        capMaterial: "logEnd",
        capTop: false,
        capBottom: false,
      });
      for (const s of [-1, 1]) {
        b.disc("logEnd", radius * (s > 0 ? 0.92 : 1), 11, 0, s as 1 | -1, {
          at: [0, 0, (s * length) / 2],
          rot: [Math.PI / 2, 0, 0],
          density: 2,
        });
      }
    });
  };
  log([back + 0.16, 0.19, ZC], 0.62, 0.055, 0.07, 0);
  log([back + 0.28, 0.19, ZC + 0.03], 0.55, 0.048, -0.12, 0);
  log([back + 0.22, 0.28, ZC - 0.02], 0.5, 0.045, 0.3, 0.06);
  // embers
  for (let i = 0; i < 60; i++) {
    b.sphere("soot", rand.range(0.012, 0.028), 6, 4, {
      at: [back + rand.range(0.08, 0.36), 0.105, ZC + rand.range(-0.34, 0.34)],
      chart: false,
    });
  }

  // the fire itself, as light
  for (const [dx, dz, power] of [[0.24, -0.17, 0.55], [0.22, 0.02, 0.8], [0.25, 0.18, 0.55], [0.4, 0, 0.5]]) {
    lights.push({
      type: "sphere",
      group: 2,
      pos: [back + dx, 0.36, ZC + dz],
      radius: 0.08,
      color: [power * 1.25, power * 0.5, power * 0.13],
    });
  }

  // tool stand and log basket
  const bx = -HALF_W + 0.36;
  const bz = Z1 + 0.32;
  b.lathe("twig", [[0.16, 0], [0.2, 0.05], [0.23, 0.3], [0.235, 0.33], [0.21, 0.32]], 20, { at: [bx, 0, bz], chart: false });
  for (let i = 0; i < 7; i++) {
    log(
      [bx + Math.cos(i * 1.7) * 0.09, 0.3 + (i % 3) * 0.05, bz + Math.sin(i * 1.7) * 0.09],
      0.36,
      0.04,
      i * 0.9,
      0.15 * Math.sin(i),
    );
  }
}

function stocking(ctx: Context, name: string, z: number, material: string, scale: number) {
  const { b } = ctx;
  const x = FRONT + 0.235;
  const top: V3 = [x, MANTEL_Y - 0.075, z];
  b.object(name, top, () => {
    b.group({ at: top, scale }, () => {
      b.tube("rope", [[-0.02, 0.02, 0], [0, -0.04, 0]], 0.004, 3, 4, { chart: false });
      // leg, ankle and foot, flattened like real felt
      b.group({ scale: [0.55, 1, 1] }, () => {
        b.tube(
          material,
          [[0, -0.07, 0], [0, -0.22, 0], [0, -0.34, 0.01], [0, -0.41, 0.07], [0, -0.425, 0.15]],
          (t) => 0.072 - 0.012 * Math.sin(t * Math.PI),
          18,
          14,
          { caps: true, density: 1.2 },
        );
      });
      b.cylinder("fur", 0.058, 0.062, 0.085, 14, { at: [0, -0.075, 0], scale: [0.8, 1, 1.35], chart: false });
      b.sphere("fur", 0.028, 8, 6, { at: [0.02, -0.425, 0.175], chart: false });
      b.sphere("fur", 0.035, 8, 6, { at: [0.022, -0.34, 0.005], scale: [0.45, 1, 1], chart: false });
    });
  });
}

function mantel(ctx: Context) {
  const { b, rand } = ctx;
  const x = FRONT + 0.11;
  b.box("beam", [0.3, 0.095, FIREPLACE.width + 0.3], { at: [x, MANTEL_Y, ZC], radius: 0.018 });
  for (const z of [ZC - 0.82, ZC + 0.82]) {
    b.box("beam", [0.17, 0.2, 0.11], { at: [FRONT + 0.12, MANTEL_Y - 0.14, z], radius: 0.03 });
  }
  const top = MANTEL_Y + 0.048;

  stocking(ctx, "stocking_a", ZC - 0.62, "feltRed", 1);
  stocking(ctx, "stocking_b", ZC, "feltGreen", 1.06);
  stocking(ctx, "stocking_c", ZC + 0.62, "feltRed", 0.82);

  garland(
    ctx,
    [
      [FRONT + 0.2, MANTEL_Y - 0.42, ZC - 1.07],
      [FRONT + 0.25, MANTEL_Y + 0.02, ZC - 1.02],
      [FRONT + 0.27, MANTEL_Y - 0.02, ZC - 0.55],
      [FRONT + 0.27, MANTEL_Y + 0.035, ZC],
      [FRONT + 0.27, MANTEL_Y - 0.02, ZC + 0.55],
      [FRONT + 0.25, MANTEL_Y + 0.02, ZC + 1.02],
      [FRONT + 0.2, MANTEL_Y - 0.42, ZC + 1.07],
    ],
    { thickness: 0.075, density: 125 },
  );

  // candles
  for (const [dz, h, r] of [[-0.88, 0.2, 0.028], [-0.76, 0.13, 0.026], [0.78, 0.16, 0.028], [0.9, 0.24, 0.024]]) {
    b.cylinder("brass", r * 1.55, r * 1.75, 0.014, 14, { at: [x - 0.03, top + 0.007, ZC + dz], chart: false });
    candle(ctx, [x - 0.03, top + 0.014, ZC + dz], h, r, { light: 0.04 });
  }

  // mantel clock, its face toward the room (+x)
  b.group({ at: [x - 0.02, top, ZC], rot: [0, Math.PI / 2, 0] }, () => {
    b.box("trim", [0.3, 0.19, 0.11], { at: [0, 0.095, 0], radius: 0.012 });
    b.cylinder("trim", 0.15, 0.15, 0.11, 28, {
      at: [0, 0.19, 0],
      rot: [Math.PI / 2, 0, 0],
      density: 1.5,
    });
    b.box("trim", [0.36, 0.035, 0.14], { at: [0, 0.018, 0], radius: 0.01 });
    b.disc("clockFace", 0.112, 40, 0, 1, { at: [0, 0.19, 0.057], rot: [Math.PI / 2, 0, 0], density: 3 });
    const bezel: V3[] = Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      return [Math.cos(a) * 0.117, 0.19 + Math.sin(a) * 0.117, 0.058];
    });
    b.tube("brass", bezel, 0.008, 40, 6, { closed: true, chart: false });
    for (const [name, len, width] of [["clock_hour", 0.058, 0.01], ["clock_minute", 0.088, 0.007]] as const) {
      b.object(name, [0, 0.19, 0.064], () => {
        b.box("lacquerBlack", [width, len, 0.003], {
          at: [0, 0.19 + len / 2 - 0.012, name === "clock_hour" ? 0.062 : 0.066],
          chart: false,
        });
      });
    }
    b.sphere("brass", 0.009, 8, 6, { at: [0, 0.19, 0.068], chart: false });
  });

  // music box
  const mz = ZC + 0.47;
  b.object("musicbox", [x, top + 0.05, mz], () => {
    b.box("leatherRed", [0.16, 0.085, 0.22], { at: [x, top + 0.043, mz], radius: 0.014 });
    b.box("brass", [0.165, 0.012, 0.225], { at: [x, top + 0.062, mz], radius: 0.004, chart: false });
    b.box("leatherRed", [0.022, 0.15, 0.22], {
      at: [x - 0.1, top + 0.155, mz],
      rot: [0, 0, 0.25],
      radius: 0.008,
    });
    b.cylinder("brass", 0.012, 0.012, 0.03, 8, { at: [x + 0.085, top + 0.04, mz], rot: [0, 0, Math.PI / 2], chart: false });
  });
  b.object("musicbox_dancer", [x, top + 0.09, mz], () => {
    // a tiny skating figure that turns while the music plays
    b.cylinder("silver", 0.05, 0.05, 0.006, 18, { at: [x, top + 0.09, mz], chart: false });
    b.lathe("ceramicRed", [[0.028, 0], [0.008, 0.045]], 12, { at: [x, top + 0.1, mz], chart: false });
    b.sphere("ceramicWhite", 0.012, 10, 8, { at: [x, top + 0.158, mz], chart: false });
    b.tube("ceramicWhite", [[x, top + 0.136, mz - 0.038], [x, top + 0.142, mz], [x, top + 0.168, mz + 0.034]], 0.0045, 8, 5, { chart: false });
  });

  // two small wooden reindeer
  for (const [dz, s, turn] of [[-0.44, 1, 0.5], [-0.28, 0.75, -0.4]] as const) {
    b.group({ at: [x, top, ZC + dz], rot: [0, turn, 0], scale: s }, () => {
      b.sphere("beam", 0.038, 10, 8, { at: [0, 0.085, 0], scale: [0.8, 0.85, 1.6], chart: false });
      for (const lx of [-0.018, 0.018]) {
        for (const lz of [-0.034, 0.034]) {
          b.cylinder("beam", 0.006, 0.008, 0.075, 6, { at: [lx, 0.037, lz], chart: false });
        }
      }
      b.tube("beam", [[0, 0.09, 0.05], [0, 0.13, 0.075], [0, 0.155, 0.075]], 0.014, 6, 7, { chart: false });
      b.sphere("beam", 0.022, 8, 6, { at: [0, 0.162, 0.09], scale: [0.8, 0.8, 1.3], chart: false });
      b.sphere("buttonRed", 0.007, 6, 5, { at: [0, 0.16, 0.12], chart: false });
      for (const ax of [-1, 1]) {
        b.tube("twig", [[ax * 0.01, 0.175, 0.078], [ax * 0.035, 0.215, 0.068], [ax * 0.03, 0.245, 0.084]], 0.0038, 6, 4, { chart: false });
        b.tube("twig", [[ax * 0.035, 0.215, 0.068], [ax * 0.06, 0.232, 0.066]], 0.003, 3, 4, { chart: false });
      }
    });
  }

  wreath(ctx, [FRONT + 0.085, 2.3, ZC], 0.34, [0, Math.PI / 2, 0]);
  void rand;
}

export function buildFireplace(ctx: Context): void {
  breast(ctx);
  firebox(ctx);
  mantel(ctx);
}
