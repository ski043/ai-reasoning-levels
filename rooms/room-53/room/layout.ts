// Where everything is. Metres. +x is east, +y is up, -z is north (the window).
// Shared by the lightmap baker (Node) and the browser engine, so keep this file
// free of imports and browser APIs.

export const HALF_W = 3.6; // interior spans x in [-HALF_W, HALF_W]
export const HALF_D = 3.1; // interior spans z in [-HALF_D, HALF_D]
export const HEIGHT = 3.2;
export const EYE = 1.62;

export const WINDOW = {
  x: 0,
  y: 1.6, // centre height
  width: 2.5,
  height: 1.66,
  z: -HALF_D, // inner face of the north wall
  outerZ: -HALF_D - 0.32, // the glass pane, set back in the reveal
} as const;

export const DOOR = { x: -1.7, width: 1.05, height: 2.3 } as const; // south wall

export const FIREPLACE = { z: -0.45, width: 1.9, depth: 0.5 } as const; // west wall

export const TABLE = { x: 0.1, z: -0.5, height: 0.76, radius: 0.52 } as const;

export const GLOBE = {
  radius: 0.24,
  x: TABLE.x - 0.05,
  y: TABLE.height + 0.09 + 0.215, // centre of the glass sphere
  z: TABLE.z - 0.08,
} as const;

/** The room inside the snow globe is the room itself at this scale. */
export const MINI_SCALE = 1 / 22;

/** Point of the room that sits at the centre of the snow globe. */
export const ROOM_CENTER = { x: 0, y: 1.6, z: 0 } as const;

export const BUTTON = { x: TABLE.x + 0.32, y: TABLE.height, z: TABLE.z + 0.2 } as const;

export const DESK = { x: -2.62, z: -2.76, width: 1.0, depth: 0.55, height: 0.78 } as const;
export const CALENDAR = { x: -2.62, y: 1.72, z: -HALF_D + 0.02, width: 0.5, height: 0.66 } as const;
export const SWITCH = { x: -2.12, y: 1.32, z: -HALF_D + 0.02 } as const;

export const TREE = { x: 2.62, z: -2.2, height: 2.6, radius: 0.8 } as const;
export const BED = { x0: 1.45, x1: HALF_W - 0.02, z0: 0.05, z1: 1.85 } as const;
export const ARMCHAIR = { x: -2.3, z: 1.15, yaw: -2.68 } as const; // faces the fire
export const CAT = { x: -2.35, z: 0.05 } as const; // on the rug before the fire
export const WINDOW_SEAT = { halfWidth: 1.45, depth: 0.52, height: 0.48 } as const;

export const SPAWN = { x: 0.55, z: 2.55, yaw: 0.1, pitch: -0.1 } as const;

export type Collider =
  | { kind: "circle"; x: number; z: number; r: number }
  | { kind: "rect"; x0: number; x1: number; z0: number; z1: number };

/** Furniture the guest cannot walk through (the walker adds its own radius). */
export const COLLIDERS: Collider[] = [
  { kind: "circle", x: TABLE.x, z: TABLE.z, r: TABLE.radius + 0.02 },
  { kind: "rect", x0: BED.x0 - 0.05, x1: HALF_W, z0: BED.z0, z1: BED.z1 },
  { kind: "rect", x0: 3.0, x1: HALF_W, z0: -0.5, z1: BED.z0 }, // nightstand
  { kind: "rect", x0: 3.0, x1: HALF_W, z0: BED.z1, z1: 2.4 }, // nightstand
  { kind: "circle", x: TREE.x, z: TREE.z, r: TREE.radius },
  { kind: "rect", x0: 1.55, x1: HALF_W, z0: -HALF_D, z1: -2.3 }, // presents
  { kind: "rect", x0: -HALF_W, x1: -HALF_W + FIREPLACE.depth + 0.25, z0: FIREPLACE.z - 1.05, z1: FIREPLACE.z + 1.05 },
  { kind: "circle", x: ARMCHAIR.x, z: ARMCHAIR.z, r: 0.5 },
  // the desk, the curtain and the window seat, as one run along the north wall
  { kind: "rect", x0: DESK.x - DESK.width / 2, x1: WINDOW_SEAT.halfWidth, z0: -HALF_D, z1: DESK.z + DESK.depth / 2 },
  { kind: "rect", x0: 1.45, x1: 3.05, z0: HALF_D - 0.3, z1: HALF_D }, // bookshelf
  { kind: "rect", x0: -1.15, x1: -0.65, z0: HALF_D - 0.2, z1: HALF_D }, // hat on its peg
  { kind: "circle", x: -1.72, z: 1.86, r: 0.27 }, // Santa's snack table
];

/**
 * What floats when the room is shaken: object name prefix, how high, how much
 * it tumbles. The baker reads it too, so that no shadow stays where one of
 * these has left.
 */
export const FLOATERS: [prefix: string, height: [number, number], spin: number][] = [
  ["present_", [0.5, 1.4], 1.6],
  ["pillow_", [0.45, 1.1], 1.3],
  ["bauble_", [0.15, 0.6], 0.6],
  ["books", [0.7, 1.2], 2.2],
  ["mug", [0.6, 1.0], 1.4],
  ["cookies", [0.7, 1.1], 1.8],
  ["milk", [0.8, 1.3], 2.0],
  ["carrot", [0.9, 1.4], 3.0],
  ["musicbox", [0.25, 0.45], 0.7],
  ["phone", [0.5, 0.8], 0.9],
  ["guestbook", [0.55, 0.85], 0.7],
  ["bell", [0.8, 1.2], 2.4],
  ["note_card", [0.08, 0.12], 0.3],
  ["cutaway_santahat", [0.3, 0.6], 2.0],
  ["armchair", [0.16, 0.2], 0.12],
  ["cat", [0.75, 0.85], 0.35],
  ["star", [0.06, 0.1], 0.25],
];
