// World layout in metres, Y up. The guest looks towards -Z to see the view.

export type Quality = "low" | "medium" | "high";

export const EYE_HEIGHT = 1.62;

export const ROOM = { minX: -3.6, maxX: 3.6, minZ: -3.4, maxZ: 3.4, height: 3.3, wall: 0.3 } as const;

/** Openings in the window wall (z = -3.4 inside, z = -3.7 outside). */
export const DOOR = { minX: -0.85, maxX: 0.85, maxY: 2.75 } as const;
export const SIDE_WINDOW = { minX: 1.55, maxX: 2.85, minY: 0.45, maxY: 2.75 } as const;

export const BALCONY = { minX: -2.6, maxX: 2.6, minZ: -5.6, maxZ: -3.7, floorY: -0.02, railing: 1.05 } as const;

/** The snow globe that everything stands in. */
export const GLOBE = { x: 0, y: 1, z: -10, radius: 36, groundY: -9, groundRadius: 34.6 } as const;

/** Top of the giant table that the globe stands on. */
export const TABLE_Y = -12;

/** Places of the cat's head centre. */
export const CAT_HEAD_ASLEEP = [3, 3, -82] as const;
export const CAT_HEAD_CURIOUS = [0, 3, -57] as const;
