import { clamp, type Bounds, type Point } from './geometry';

const GAP = 12, EDGE = 6;
/** Room for the round grip above an item, which must stay reachable. */
const GRIP = 32;

/**
 * Where a bar goes that belongs to something on the stage: below it, else above, else beside it. Never on top of it:
 * null when there is no room at all.
 */
export function placeBar(b: Bounds, bar: { w: number; h: number }, stage: { w: number; h: number }, grips: boolean): Point | null {
  if (b.x1 < 0 || b.y1 < 0 || b.x0 > stage.w || b.y0 > stage.h) return null;
  const x = clamp((b.x0 + b.x1) / 2 - bar.w / 2, EDGE, Math.max(EDGE, stage.w - bar.w - EDGE)), y = clamp((b.y0 + b.y1) / 2 - bar.h / 2, EDGE, Math.max(EDGE, stage.h - bar.h - EDGE));
  const above = GAP + (grips ? GRIP : 0);
  // The grip goes below when there is no room for it above.
  const below = GAP + (grips && b.y0 < GRIP ? GRIP : 0);
  if (b.y1 + below + bar.h + EDGE <= stage.h) return { x, y: Math.max(EDGE, b.y1 + below) };
  if (b.y0 - above - bar.h >= EDGE) return { x, y: Math.min(stage.h - bar.h - EDGE, b.y0 - above - bar.h) };
  if (b.x1 + GAP + bar.w + EDGE <= stage.w) return { x: b.x1 + GAP, y };
  if (b.x0 - GAP - bar.w >= EDGE) return { x: b.x0 - GAP - bar.w, y };
  return null;
}
