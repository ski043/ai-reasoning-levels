// Shared state while the room is being built: geometry, lights for the baker
// and anchor points where the engine adds living things (flames, bulbs).

import { Builder, rng, type Rng, type V3 } from "./geo.ts";

/** 0 = always on (moon, tree, candles), 1 = light switch, 2 = fire. */
export type LightGroup = 0 | 1 | 2;

export type Light =
  | {
      type: "sphere";
      group: LightGroup;
      pos: V3;
      radius: number;
      /** Radiant intensity (RGB). */
      color: V3;
      /** 0 = shines everywhere, 1 = only downwards. */
      down?: number;
    }
  | {
      type: "sun";
      group: LightGroup;
      /** Unit vector from a surface towards the light. */
      dir: V3;
      /** Irradiance on a surface facing the light. */
      color: V3;
      /** Angular radius in radians. */
      spread: number;
    };

export type Anchors = {
  /** Fairy-light bulbs: position and colour index. */
  bulbs: { p: V3; c: number }[];
  /** Candle flames. */
  flames: { p: V3; size: number; electric: boolean }[];
};

export type Context = {
  b: Builder;
  lights: Light[];
  anchors: Anchors;
  rand: Rng;
};

export function createContext(): Context {
  return {
    b: new Builder(),
    lights: [],
    anchors: { bulbs: [], flames: [] },
    rand: rng(53),
  };
}

/** A lit candle standing with its base at `at`. */
export function candle(
  ctx: Context,
  at: V3,
  height: number,
  radius: number,
  options: { material?: string; light?: number; electric?: boolean; down?: number } = {},
): void {
  const { b } = ctx;
  b.cylinder(options.material ?? "wax", radius, radius * 0.94, height, 10, {
    at: [at[0], at[1] + height / 2, at[2]],
    chart: false,
    capBottom: false,
  });
  b.cylinder("lacquerBlack", 0.0025, 0.002, 0.014, 5, {
    at: [at[0], at[1] + height + 0.007, at[2]],
    chart: false,
  });
  const flame: V3 = [at[0], at[1] + height + 0.03, at[2]];
  ctx.anchors.flames.push({ p: flame, size: radius * 1.9, electric: !!options.electric });
  const power = options.light ?? 0.05;
  if (power > 0) {
    ctx.lights.push({
      type: "sphere",
      group: options.electric ? 1 : 0,
      pos: [flame[0], flame[1] + 0.012, flame[2]],
      radius: 0.02,
      color: options.electric
        ? [power, power * 0.64, power * 0.33]
        : [power, power * 0.55, power * 0.22],
      down: options.down ?? (options.electric ? 0.55 : 0),
    });
  }
}

/** A string of fairy lights hanging along the given points. */
export function fairyString(
  ctx: Context,
  points: V3[],
  options: { wire?: boolean; power?: number; hues?: number[] } = {},
): void {
  const hues = options.hues ?? [0];
  const power = options.power ?? 0.006;
  points.forEach((p, i) => {
    const c = hues[i % hues.length];
    ctx.anchors.bulbs.push({ p, c });
    ctx.lights.push({
      type: "sphere",
      group: 0,
      pos: p,
      radius: 0.012,
      color: bulbColor(c, power),
    });
  });
  if (options.wire !== false && points.length > 1) {
    ctx.b.tube("lacquerBlack", points, 0.0022, points.length * 3, 3, { chart: false });
  }
}

/** Warm white, red, green, blue, amber: matched by the engine's bulb colours. */
export function bulbColor(c: number, power: number): V3 {
  const table: V3[] = [
    [1.0, 0.62, 0.28],
    [1.0, 0.12, 0.07],
    [0.16, 1.0, 0.3],
    [0.16, 0.35, 1.0],
    [1.0, 0.42, 0.05],
  ];
  const t = table[c % table.length];
  return [t[0] * power, t[1] * power, t[2] * power];
}

/** Points on a sagging curve from a to b. */
export function sag(a: V3, b: V3, drop: number, count: number): V3[] {
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t - drop * 4 * t * (1 - t),
      a[2] + (b[2] - a[2]) * t,
    ] as V3;
  });
}
