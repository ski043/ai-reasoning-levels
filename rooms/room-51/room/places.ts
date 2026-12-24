import { type Pose, pose } from "./walker";

/** Where the guest stands at the start: in front of the door, with the whole room ahead. */
export const HERO = pose(0.95, 1.62, 3.72, -0.12, 1.5, -2.6);

/** The best place to look at each thing. */
export const PLACES: Record<string, Pose> = {
  bed: pose(-0.75, 1.85, 0.55, -2.7, 0.75, -1.95),
  seat: pose(0.75, 1.5, -0.35, -0.05, 0.55, -2.95),
  window: pose(0.46, 1.6, -1.72, 0.2, 1.72, -5),
  stamps: pose(-2.35, 1.95, -0.75, -3.05, 2.08, -3.2),
  desk: pose(-1.25, 1.78, 1.0, -3.55, 1.02, 0.98),
  /** The desk with the register open: the panel covers the right side, so step back until all drawers fit beside it. */
  register: pose(-0.7, 1.78, 0.98, -3.55, 1.0, 0.98),
  tree: pose(-1.85, 1.85, 0.8, -3.5, 2.32, -0.3),
  notice: pose(-1.75, 2.1, 1.3, -4, 2.4, 1.3),
  keys: pose(-2.3, 2.3, 1.25, -3.95, 2.45, -0.05),
  bath: pose(1.0, 1.95, -0.15, 2.75, 1.05, -2.0),
  cards: pose(2.5, 2.45, -0.55, 3.3, 1.55, -3.0),
  watch: pose(1.62, 1.9, -0.86, 2.85, 2.38, -3.1),
  stove: pose(1.35, 1.3, 0.05, 3.3, 0.95, 0.1),
  mantel: pose(1.65, 2.15, 0.35, 3.85, 2.42, 0.2),
  ring: pose(2.75, 2.38, 1.15, 3.71, 2.5, 0.7),
  stockings: pose(2.1, 1.75, 1.95, 3.45, 1.68, 0.95),
  chandelier: pose(0.55, 1.45, 2.45, 0, 2.62, 0.4),
  mouse: pose(1.28, 1.2, 2.25, 1.95, 0.52, 1.2),
  chair: pose(1.15, 1.65, 1.6, 2.85, 0.75, 2.85),
  cane: pose(-1.8, 1.62, 2.2, -3.45, 1.82, 3.65),
  postcard: pose(2.02, 1.85, 2.12, 2.2, 1.92, 4.2),
  luggage: pose(-0.75, 1.6, 2.1, -2.05, 0.8, 3.6),
  door: pose(0, 1.62, 1.75, 0, 1.18, 4.2),
  switch: pose(-1.35, 1.68, -1.35, -2.15, 1.55, -3.2),
  button: pose(1.15, 1.72, -1.15, 2.05, 1.82, -3.2),
};
