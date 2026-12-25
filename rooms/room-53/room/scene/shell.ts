// Walls, floor, ceiling, window, door, beams, curtains and the chandelier.

import { DOOR, HALF_D, HALF_W, HEIGHT, SWITCH, WINDOW, WINDOW_SEAT } from "../layout.ts";
import { candle, fairyString, sag, type Context } from "./context.ts";
import { bow, garland, wreath } from "./foliage.ts";
import { range, type V3 } from "./geo.ts";

const WAINSCOT = 1.02;
const HOLE = {
  x0: WINDOW.x - WINDOW.width / 2,
  x1: WINDOW.x + WINDOW.width / 2,
  y0: WINDOW.y - WINDOW.height / 2,
  y1: WINDOW.y + WINDOW.height / 2,
};

/** A rectangle on a wall in wall coordinates (x along the wall, y up). */
function panel(ctx: Context, material: string, x0: number, x1: number, y0: number, y1: number, density: number) {
  if (x1 - x0 < 0.001 || y1 - y0 < 0.001) return;
  ctx.b.grid(material, [x0, x1], [y0, y1], (x, y) => [x, y, 0], x1 - x0, y1 - y0, {
    normal: () => [0, 0, 1],
    density,
    uvOffset: [x0 + 10, y0],
  });
}

/** Skirting, raised panels, chair rail and cornice along one stretch. */
function joinery(ctx: Context, x0: number, x1: number) {
  const { b } = ctx;
  const length = x1 - x0;
  if (length < 0.05) return;
  const mid = (x0 + x1) / 2;
  b.box("trim", [length, 0.13, 0.03], { at: [mid, 0.065, 0.015], faces: "XxYZ", density: 0.7 });
  b.box("trim", [length, 0.05, 0.045], { at: [mid, WAINSCOT, 0.022], faces: "XxYyZ", radius: 0.012 });
  const count = Math.max(1, Math.round(length / 0.62));
  const w = length / count;
  for (let i = 0; i < count; i++) {
    b.box("wainscot", [w - 0.13, 0.66, 0.022], {
      at: [x0 + w * (i + 0.5), 0.56, 0.008],
      faces: "XxYyZ",
      radius: 0.014,
      density: 0.9,
      uvOffset: [i * 0.37, i * 0.71],
    });
  }
}

function cornice(ctx: Context, length: number) {
  ctx.b.box("trim", [length, 0.085, 0.07], {
    at: [0, HEIGHT - 0.042, 0.035],
    faces: "yZ",
    radius: 0.02,
    density: 0.5,
  });
}

function walls(ctx: Context) {
  const { b } = ctx;

  // north (the window wall); wall x = world x
  b.group({ at: [0, 0, -HALF_D] }, () => {
    panel(ctx, "wainscot", -HALF_W, HOLE.x0, 0, WAINSCOT, 0.9);
    panel(ctx, "wainscot", HOLE.x1, HALF_W, 0, WAINSCOT, 0.9);
    panel(ctx, "wainscot", HOLE.x0, HOLE.x1, 0, HOLE.y0, 0.5);
    panel(ctx, "wallpaper", -HALF_W, HOLE.x0, WAINSCOT, HEIGHT, 1);
    panel(ctx, "wallpaper", HOLE.x1, HALF_W, WAINSCOT, HEIGHT, 1);
    panel(ctx, "wallpaper", HOLE.x0, HOLE.x1, HOLE.y1, HEIGHT, 1);
    joinery(ctx, -HALF_W, -WINDOW_SEAT.halfWidth);
    joinery(ctx, WINDOW_SEAT.halfWidth, HALF_W);
    cornice(ctx, HALF_W * 2);
  });

  // south; wall x = -world x
  b.group({ at: [0, 0, HALF_D], rot: [0, Math.PI, 0] }, () => {
    panel(ctx, "wainscot", -HALF_W, HALF_W, 0, WAINSCOT, 0.8);
    panel(ctx, "wallpaper", -HALF_W, HALF_W, WAINSCOT, HEIGHT, 0.85);
    b.object("cutaway_south", [0, 0, 0], () => {
      const door = -DOOR.x;
      joinery(ctx, -HALF_W, door - DOOR.width / 2 - 0.06);
      joinery(ctx, door + DOOR.width / 2 + 0.06, HALF_W);
      cornice(ctx, HALF_W * 2);
    });
  });

  // east; wall x = world z
  b.group({ at: [HALF_W, 0, 0], rot: [0, -Math.PI / 2, 0] }, () => {
    panel(ctx, "wainscot", -HALF_D, HALF_D, 0, WAINSCOT, 0.8);
    panel(ctx, "wallpaper", -HALF_D, HALF_D, WAINSCOT, HEIGHT, 0.85);
    joinery(ctx, -HALF_D, HALF_D);
    cornice(ctx, HALF_D * 2);
  });

  // west; wall x = -world z
  b.group({ at: [-HALF_W, 0, 0], rot: [0, Math.PI / 2, 0] }, () => {
    panel(ctx, "wainscot", -HALF_D, HALF_D, 0, WAINSCOT, 0.8);
    panel(ctx, "wallpaper", -HALF_D, HALF_D, WAINSCOT, HEIGHT, 0.85);
    joinery(ctx, -HALF_D, -0.6); // north of the chimney breast (wall x = -z)
    joinery(ctx, 1.5, HALF_D);
    cornice(ctx, HALF_D * 2);
  });
}

function floorAndCeiling(ctx: Context) {
  const { b } = ctx;
  b.quad("floor", HALF_W * 2, HALF_D * 2, { rot: [-Math.PI / 2, 0, 0], density: 1.25 });
  b.quad("ceiling", HALF_W * 2, HALF_D * 2, {
    at: [0, HEIGHT, 0],
    rot: [Math.PI / 2, 0, 0],
    density: 0.55,
  });
  b.object("cutaway_top", [0, HEIGHT, 0], () => {
    for (const z of [-1.95, 0.05, 2.05]) {
      b.box("beam", [HALF_W * 2, 0.17, 0.2], {
        at: [0, HEIGHT - 0.085, z],
        faces: "yZz",
        radius: 0.022,
        density: 0.6,
      });
      // iron straps
      for (const x of [-2.4, 0, 2.4]) {
        b.box("iron", [0.06, 0.182, 0.212], { at: [x, HEIGHT - 0.085, z], chart: false, faces: "XxyZz" });
      }
      // fairy lights slung along each beam
      const pts: V3[] = [];
      for (let x = -3.45; x < 3.3; x += 1.14) {
        pts.push(...sag([x, HEIGHT - 0.18, z + 0.112], [x + 1.14, HEIGHT - 0.18, z + 0.112], 0.07, 8).slice(0, 7));
      }
      fairyString(ctx, pts, { power: 0.0032 });
    }
  });
}

function windowUnit(ctx: Context) {
  const { b } = ctx;
  const zi = -HALF_D;
  const zo = WINDOW.outerZ;
  const depth = zi - zo;
  const { x0, x1, y0, y1 } = HOLE;
  // the reveal through the thickness of the wall
  b.grid("trim", [x0, x1], [zi, zo], (x, z) => [x, y0, z], x1 - x0, depth, { normal: () => [0, 1, 0] });
  b.grid("trim", [x0, x1], [zo, zi], (x, z) => [x, y1, z], x1 - x0, depth, { normal: () => [0, -1, 0] });
  b.grid("trim", [zi, zo], [y0, y1], (z, y) => [x0, y, z], depth, y1 - y0, { normal: () => [1, 0, 0] });
  b.grid("trim", [zo, zi], [y0, y1], (z, y) => [x1, y, z], depth, y1 - y0, { normal: () => [-1, 0, 0] });
  // architrave
  b.box("trim", [x1 - x0 + 0.2, 0.09, 0.035], { at: [0, y1 + 0.045, zi + 0.017], radius: 0.014 });
  for (const x of [x0 - 0.05, x1 + 0.05]) {
    b.box("trim", [0.09, y1 - y0 + 0.02, 0.035], { at: [x, (y0 + y1) / 2, zi + 0.017], radius: 0.014 });
  }
  b.box("trim", [x1 - x0 + 0.24, 0.05, 0.2], { at: [0, y0 - 0.012, zi + 0.02], radius: 0.018 });
  // sashes and glazing bars just in front of the pane
  const bar = (w: number, h: number, x: number, y: number) =>
    b.box("trim", [w, h, 0.055], { at: [x, y, zo + 0.03], radius: 0.012, density: 0.9 });
  bar(x1 - x0, 0.075, 0, y0 + 0.037);
  bar(x1 - x0, 0.075, 0, y1 - 0.037);
  bar(0.075, y1 - y0, x0 + 0.037, WINDOW.y);
  bar(0.075, y1 - y0, x1 - 0.037, WINDOW.y);
  bar(0.06, y1 - y0, 0, WINDOW.y);
  bar(x1 - x0, 0.045, 0, y1 - 0.42);
  bar(0.028, 0.42, (x0 + 0) / 2, y1 - 0.21);
  bar(0.028, 0.42, (x1 + 0) / 2, y1 - 0.21);
  b.box("brass", [0.028, 0.075, 0.008], { at: [0, 1.42, zo + 0.062], radius: 0.003, chart: false });
  b.tube("brass", [[0, 1.435, zo + 0.064], [0, 1.437, zo + 0.084], [0.012, 1.405, zo + 0.086], [0.03, 1.37, zo + 0.08]], 0.0055, 10, 6, { caps: true, chart: false });
}

/** A puffy cushion facing +z, `w` x `h`, `t` thick. */
export function pillow(ctx: Context, material: string, w: number, h: number, t: number, at: V3, rot: V3 = [0, 0, 0]) {
  const s = [-1, -0.97, -0.88, -0.7, -0.4, 0, 0.4, 0.7, 0.88, 0.97, 1];
  for (const side of [1, -1]) {
    ctx.b.grid(
      material,
      s,
      s,
      (u, v) => {
        const f = Math.sqrt(Math.max(0, (1 - u ** 4) * (1 - v ** 4)));
        return [
          (u * w * (0.9 + 0.1 * v * v)) / 2,
          (v * h * (0.9 + 0.1 * u * u)) / 2,
          (side * t * f) / 2,
        ];
      },
      w,
      h,
      { at, rot, flip: side < 0, density: 1.2 },
    );
  }
}

function windowSeat(ctx: Context) {
  const { b } = ctx;
  const { halfWidth, depth, height } = WINDOW_SEAT;
  const z = -HALF_D + depth / 2;
  b.box("wainscot", [halfWidth * 2, height - 0.1, depth], {
    at: [0, (height - 0.1) / 2, z],
    faces: "XxYZ",
    radius: 0.012,
    density: 0.8,
  });
  for (let i = 0; i < 4; i++) {
    const w = (halfWidth * 2) / 4;
    b.box("wainscot", [w - 0.12, height - 0.22, 0.02], {
      at: [-halfWidth + w * (i + 0.5), (height - 0.1) / 2, -HALF_D + depth + 0.005],
      faces: "XxYyZ",
      radius: 0.012,
      uvOffset: [i * 0.41, 0.2],
    });
  }
  b.box("velvetRed", [halfWidth * 2 - 0.02, 0.11, depth - 0.01], {
    at: [0, height - 0.045, z],
    radius: 0.05,
    segments: 6,
  });
  const cushion = (name: string, material: string, x: number, yaw: number, tilt: number, size: number) => {
    const at: V3 = [x, height + 0.01 + size / 2, -HALF_D + 0.13];
    b.object(name, at, () => pillow(ctx, material, size, size, size * 0.34, at, [tilt, yaw, 0]));
  };
  cushion("pillow_window_a", "plaid", -1.16, 0.38, -0.2, 0.36);
  cushion("pillow_window_b", "knit", -0.82, 0.14, -0.24, 0.3);
  cushion("pillow_window_c", "velvetGreen", 1.14, -0.36, -0.2, 0.36);
}

function curtains(ctx: Context) {
  const { b } = ctx;
  const top = 2.7;
  const tie = 1.18;
  for (const side of [-1, 1]) {
    const width = (y: number) => {
      const t = y > tie ? (y - tie) / (top - tie) : (tie - y) / tie;
      return y > tie ? 0.2 + 0.38 * Math.pow(t, 0.65) : 0.2 + 0.2 * Math.pow(t, 0.5);
    };
    const outer = 1.86;
    b.grid(
      "curtain",
      range(0, 1, 42),
      [0.03, 0.3, 0.6, 0.85, 1.02, 1.12, tie, 1.24, 1.36, 1.55, 1.8, 2.1, 2.4, top],
      (u, y) => {
        const w = width(y);
        const gather = 1 - Math.min(1, Math.abs(y - tie) * 2.6);
        const amp = 0.052 * (1 - 0.55 * gather);
        return [
          side * (outer - u * w),
          y,
          -HALF_D + 0.13 + Math.sin(u * Math.PI * 9 + side) * amp + Math.sin(u * Math.PI * 4.3 + y * 1.7) * 0.012,
        ];
      },
      1.0,
      top,
      { flip: side > 0, density: 0.75 },
    );
    b.tube(
      "rope",
      [
        [side * 1.9, tie + 0.04, -HALF_D + 0.02],
        [side * 1.8, tie - 0.01, -HALF_D + 0.22],
        [side * 1.64, tie - 0.03, -HALF_D + 0.21],
        [side * 1.68, tie + 0.03, -HALF_D + 0.04],
      ],
      0.016,
      18,
      7,
      { chart: false },
    );
    b.cylinder("rope", 0.035, 0.012, 0.1, 9, { at: [side * 1.78, tie - 0.09, -HALF_D + 0.22], chart: false });
    b.sphere("brass", 0.036, 12, 8, { at: [side * 2.02, top + 0.04, -HALF_D + 0.13], chart: false });
  }
  b.cylinder("brass", 0.017, 0.017, 4.0, 10, {
    at: [0, top + 0.04, -HALF_D + 0.13],
    rot: [0, 0, Math.PI / 2],
    chart: false,
  });
}

function windowGarland(ctx: Context) {
  const pts: V3[] = [
    [-1.82, 2.6, -HALF_D + 0.2],
    [-1.3, 2.74, -HALF_D + 0.22],
    [-0.65, 2.56, -HALF_D + 0.2],
    [0, 2.74, -HALF_D + 0.22],
    [0.65, 2.56, -HALF_D + 0.2],
    [1.3, 2.74, -HALF_D + 0.22],
    [1.82, 2.6, -HALF_D + 0.2],
  ];
  const curve = garland(ctx, pts, { thickness: 0.11, density: 120 });
  const lights: V3[] = [];
  for (let i = 0; i < 38; i++) {
    const p = curve.getPointAt(i / 37);
    lights.push([p.x, p.y + Math.sin(i * 2.4) * 0.07, p.z + 0.075 + Math.cos(i * 2.4) * 0.025]);
  }
  fairyString(ctx, lights, { power: 0.005, wire: false });
  for (const x of [-1.3, 0, 1.3]) bow(ctx, "ribbonRed", [x, 2.74, -HALF_D + 0.34], 0.13);
}

function door(ctx: Context) {
  const { b } = ctx;
  const { width: w, height: h } = DOOR;
  b.object("cutaway_door", [DOOR.x, 0, HALF_D], () => b.group({ at: [DOOR.x, 0, HALF_D], rot: [0, Math.PI, 0] }, () => {
    b.box("trim", [w, h, 0.05], { at: [0, h / 2, 0.022], faces: "XxYZ", radius: 0.006, density: 0.9 });
    for (const x of [-(w / 2 + 0.05), w / 2 + 0.05]) {
      b.box("wainscot", [0.11, h + 0.1, 0.085], { at: [x, (h + 0.1) / 2, 0.04], faces: "XxYZ", radius: 0.022 });
    }
    b.box("wainscot", [w + 0.32, 0.14, 0.095], { at: [0, h + 0.09, 0.045], radius: 0.026 });
    for (const [y, ph] of [[0.55, 0.72], [1.55, 0.98]]) {
      for (const x of [-0.24, 0.24]) {
        b.box("wainscot", [0.36, ph, 0.03], { at: [x, y, 0.047], faces: "XxYyZ", radius: 0.02 });
      }
    }
    b.sphere("brass", 0.04, 14, 10, { at: [w / 2 - 0.12, 1.02, 0.11], chart: false });
    b.cylinder("brass", 0.016, 0.016, 0.07, 9, { at: [w / 2 - 0.12, 1.02, 0.075], rot: [Math.PI / 2, 0, 0], chart: false });
    b.box("brass", [0.06, 0.16, 0.012], { at: [w / 2 - 0.12, 0.99, 0.052], chart: false, radius: 0.004 });
    b.quad("plaque53", 0.2, 0.12, { at: [0, 2.09, 0.066], density: 3 });
    wreath(ctx, [0, 1.62, 0.07], 0.2);
  }));
}

function lightSwitch(ctx: Context) {
  const { b } = ctx;
  const { x, y, z } = SWITCH;
  b.box("brass", [0.115, 0.17, 0.014], { at: [x, y, z - 0.012], radius: 0.006, chart: false });
  for (const dy of [-0.065, 0.065]) {
    b.sphere("iron", 0.007, 7, 5, { at: [x, y + dy, z - 0.004], chart: false });
  }
  b.cylinder("brass", 0.022, 0.018, 0.016, 12, { at: [x, y, z], rot: [Math.PI / 2, 0, 0], chart: false });
  b.object("switch_lever", [x, y, z], () => {
    b.tube("brass", [[x, y, z], [x, y, z + 0.05]], (t) => 0.0075 - t * 0.002, 3, 8, { chart: false });
    b.sphere("ceramicWhite", 0.012, 10, 8, { at: [x, y, z + 0.052], chart: false });
  });
}

function chandelier(ctx: Context) {
  const { b, anchors } = ctx;
  const centre: V3 = [0.1, 2.44, -0.45];
  const [cx, cy, cz] = centre;
  b.object("chandelier", [cx, HEIGHT - 0.04, cz], () => {
    const ring: V3[] = range(0, Math.PI * 2, 16)
      .slice(0, 16)
      .map((a) => [cx + Math.cos(a) * 0.42, cy, cz + Math.sin(a) * 0.42]);
    b.tube("iron", ring, 0.019, 48, 8, { closed: true, chart: false });
    b.tube("brass", ring.map((p) => [p[0], p[1] + 0.034, p[2]] as V3), 0.006, 48, 5, { closed: true, chart: false });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.3;
      b.tube(
        "iron",
        [[cx + Math.cos(a) * 0.42, cy, cz + Math.sin(a) * 0.42], [cx, HEIGHT - 0.14, cz]],
        0.006,
        6,
        5,
        { chart: false },
      );
    }
    b.cylinder("iron", 0.008, 0.008, 0.12, 6, { at: [cx, HEIGHT - 0.09, cz], chart: false });
    b.cylinder("iron", 0.09, 0.09, 0.025, 16, { at: [cx, HEIGHT - 0.018, cz], chart: false });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = cx + Math.cos(a) * 0.42;
      const z = cz + Math.sin(a) * 0.42;
      b.cylinder("brass", 0.026, 0.042, 0.022, 10, { at: [x, cy + 0.028, z], chart: false });
      candle(ctx, [x, cy + 0.035, z], 0.12, 0.016, { light: 0.74, electric: true, down: 0.93 });
    }
    // a sprig of mistletoe for whoever stands below
    b.tube("twig", [[cx, cy - 0.02, cz - 0.42], [cx, cy - 0.16, cz - 0.42]], 0.004, 3, 4, { chart: false });
    bow(ctx, "ribbonRed", [cx, cy - 0.04, cz - 0.4], 0.055);
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4;
      const r = 0.015 + (i % 5) * 0.012;
      b.sphere("needleLight", 0.018, 6, 4, {
        at: [cx + Math.cos(a) * r, cy - 0.15 - (i % 7) * 0.012, cz - 0.42 + Math.sin(a) * r],
        scale: [1, 0.3, 0.55],
        rot: [0.5 * Math.sin(i), a, 0.4],
        chart: false,
      });
    }
    for (let i = 0; i < 7; i++) {
      b.sphere("ceramicWhite", 0.008, 6, 5, {
        at: [cx + Math.sin(i * 1.9) * 0.028, cy - 0.17 - (i % 4) * 0.016, cz - 0.42 + Math.cos(i * 1.9) * 0.028],
        chart: false,
      });
    }
  });
  void anchors;
}

export function buildShell(ctx: Context): void {
  walls(ctx);
  floorAndCeiling(ctx);
  windowUnit(ctx);
  windowSeat(ctx);
  curtains(ctx);
  windowGarland(ctx);
  door(ctx);
  lightSwitch(ctx);
  chandelier(ctx);
}
