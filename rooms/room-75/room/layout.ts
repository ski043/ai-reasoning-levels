/** Dimensions of the suite, in metres. North (the great clock) is -Z. */
export const SUITE = {
  halfW: 5,
  halfD: 4.2,
  eave: 4.2,
  ridge: 5.8,
  wall: 0.3,
} as const;

export const CLOCK = { x: 0, y: 2.85, z: -4.2, r: 2.05 } as const;

/** French doors in the east wall. */
export const DOORS = { z0: -2.9, z1: -1.1, height: 3.0 } as const;

export const BALCONY = { x0: 5.3, x1: 7.9, z0: -6.6, z1: 0.9 } as const;

export const EYE = 1.62;

export const SPAWN = { x: 0.45, z: 3.15, yaw: 0, pitch: 0.06 } as const;

export const GROUND_Y = -34;

/** Height of the sloped ceiling above a given x. */
export const ceilingAt = (x: number) =>
  SUITE.ridge - (SUITE.ridge - SUITE.eave) * (Math.abs(x) / SUITE.halfW);
