// Puts the whole room together.

import { buildChristmas } from "./christmas.ts";
import { createContext, type Context } from "./context.ts";
import { buildFireplace } from "./fireplace.ts";
import { buildFurniture } from "./furniture.ts";
import type { V3 } from "./geo.ts";
import { buildShell } from "./shell.ts";

/** Radiance of the night sky, seen by anything with a view out of the window. */
export const SKY: V3 = [0.09, 0.14, 0.3];

export function buildRoom(): Context {
  const ctx = createContext();
  buildShell(ctx);
  buildFireplace(ctx);
  buildFurniture(ctx);
  buildChristmas(ctx);

  // the moon, high outside the window
  const length = Math.hypot(0.24, 0.52, -0.82);
  ctx.lights.push({
    type: "sun",
    group: 0,
    dir: [0.24 / length, 0.52 / length, -0.82 / length],
    color: [0.34, 0.5, 1.0],
    spread: 0.012,
  });
  return ctx;
}
